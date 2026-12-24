"""Service layer for the reviews app -- Module 6.

All write paths live here so the views stay thin and the business rules
hardened by the spec (``can_review`` hard-gate, immutable rating,
race-free helpful counter, single-vendor-reply) are testable in isolation.
"""
from __future__ import annotations

import logging
from collections.abc import Iterable
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Exists, OuterRef, Q
from django.utils import timezone
from rest_framework.exceptions import APIException

from apps.accounts.models import VendorProfile
from apps.common.audit import log_action
from apps.common.files import delete_files_on_commit
from apps.orders.models import OrderItem, OrderItemStatus
from apps.products.models import Product
from apps.reviews.models import Review, ReviewHelpful, ReviewImage

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Errors
# ---------------------------------------------------------------------------
class ReviewServiceError(APIException):
    """An expected failure; the API's exception handler turns it into a response."""

    def __init__(
        self,
        code: str,
        message: str,
        *,
        fields: dict | None = None,
        status: int = 400,
    ) -> None:
        super().__init__(message, code)
        self.default_code = code
        self.status_code = status
        self.fields = fields or {}


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
MAX_REVIEW_IMAGES = 4
"""Spec: ``ReviewImage`` -- max 4 per review."""


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _has_delivered_item(user, product_id) -> bool:
    """Whether the user has received this product."""
    return OrderItem.objects.filter(
        order__user=user,
        product_id=product_id,
        item_status=OrderItemStatus.DELIVERED,
    ).exists()


def recompute_ratings(product_id) -> None:
    """Refresh the stored rating and review count of a product and its store.

    Hidden reviews don't count. The rows are locked first, so two reviews
    saved at once can't each miss the other.
    """
    vendor_id = (
        Product.all_objects.select_for_update()
        .filter(pk=product_id).values_list("vendor_id", flat=True).first()
    )
    visible = Review.objects.filter(is_hidden=False)
    totals = {"rating": Avg("rating"), "reviews": Count("id")}

    product = visible.filter(product_id=product_id).aggregate(**totals)
    Product.all_objects.filter(pk=product_id).update(
        average_rating=product["rating"] or 0, review_count=product["reviews"],
    )

    vendor_row = VendorProfile.objects.filter(pk=vendor_id)
    list(vendor_row.select_for_update().values_list("pk"))
    vendor = visible.filter(product__vendor_id=vendor_id).aggregate(**totals)
    vendor_row.update(
        average_rating=vendor["rating"] or 0, total_reviews=vendor["reviews"],
    )


def _apply_ordering(qs, ordering: str | None):
    field = {
        "oldest": "created_at",
        "helpful": "-helpful_count",
        "rating_high": "-rating",
        "rating_low": "rating",
    }.get(ordering or "", "-created_at")
    return qs.order_by(field, "-created_at", "pk")


def _with_details(qs, viewer=None):
    """Load what a review shows, whatever the page size."""
    qs = qs.select_related("user", "product__vendor").prefetch_related(
        "images", "product__images",
    )
    if viewer is not None and viewer.is_authenticated:
        qs = qs.annotate(helpful_by_viewer=Exists(
            ReviewHelpful.objects.filter(review=OuterRef("pk"), user=viewer)
        ))
    return qs


# ---------------------------------------------------------------------------
# Service
# ---------------------------------------------------------------------------
class ReviewService:
    """Stateless helper for review lifecycle operations."""

    # ------------------------------------------------------------------
    # Eligibility / lookup
    # ------------------------------------------------------------------
    @classmethod
    def can_review(cls, user, product: Product) -> tuple[bool, str | None]:
        """HARD GATE per spec: only customers with a DELIVERED OrderItem
        for the product can review.  If they've already reviewed, they
        can't post a second one.
        """
        if user is None or not user.is_authenticated:
            return False, "Authentication required."
        if Review.objects.filter(product=product, user=user).exists():
            return False, "You have already reviewed this product."
        if not _has_delivered_item(user, product.pk):
            return False, "You can only review products you have purchased and received."
        return True, None

    @classmethod
    def get_product_or_404(cls, slug: str) -> Product:
        """The product with this slug, if shoppers can see it."""
        product = Product.objects.public().filter(slug=slug).first()
        if product is None:
            raise ReviewServiceError("not_found", "Product not found.", status=404)
        return product

    @classmethod
    def get_review_or_404(cls, review_id, viewer=None) -> Review:
        """One review, unless it is hidden from ``viewer``.

        Authors still see their own hidden reviews, and staff see them all.
        """
        review = _with_details(Review.objects.all(), viewer).filter(pk=review_id).first()
        if review is None or (
            review.is_hidden and not (
                viewer and viewer.is_authenticated
                and (viewer.is_staff or review.user_id == viewer.pk)
            )
        ):
            raise ReviewServiceError("not_found", "Review not found.", status=404)
        return review

    # ------------------------------------------------------------------
    # Author CRUD
    # ------------------------------------------------------------------
    @classmethod
    @transaction.atomic
    def create_review(cls, *, user, product: Product, data: dict[str, Any]) -> Review:
        """Publish a review of a product the customer has received."""
        duplicate = ReviewServiceError(
            "duplicate_review", "You have already reviewed this product.", status=409,
        )
        if Review.objects.filter(product=product, user=user).exists():
            raise duplicate
        if not _has_delivered_item(user, product.pk):
            raise ReviewServiceError(
                "not_eligible",
                "You can only review products you have purchased and received.",
                status=403,
            )
        try:
            with transaction.atomic():
                review = Review.objects.create(
                    product=product,
                    user=user,
                    rating=data["rating"],
                    title=data["title"],
                    body=data["body"],
                    is_verified_purchase=True,
                )
        except IntegrityError as exc:
            # Two requests at once: the database lets only one through.
            raise duplicate from exc
        cls._add_images(review, data.get("images", []))
        recompute_ratings(product.pk)
        logger.info("reviews.create ok review_id=%s product_id=%s", review.pk, product.pk)
        return review

    @classmethod
    @transaction.atomic
    def update_review(cls, *, user, review: Review, data: dict[str, Any]) -> Review:
        """Edit the title, the text or the pictures. The rating is final.

        ``images`` replaces the whole set; leave it out to keep the pictures.
        """
        if review.user_id != user.pk:
            raise ReviewServiceError(
                "forbidden", "You can only edit your own review.", status=403,
            )
        if data.get("rating", review.rating) != review.rating:
            raise ReviewServiceError(
                "rating_immutable",
                "Rating cannot be changed after submission.",
                fields={"rating": ["Rating cannot be changed after submission."]},
            )
        review.title = data.get("title", review.title)
        review.body = data.get("body", review.body)
        review.save(update_fields=["title", "body", "updated_at"])
        if "images" in data:
            delete_files_on_commit([row.image for row in review.images.all()])
            review.images.all().delete()
            cls._add_images(review, data["images"])
        return review

    @classmethod
    @transaction.atomic
    def delete_review(cls, *, user, review: Review, request=None) -> None:
        """Delete a review with its pictures and votes: the author, or staff."""
        if review.user_id != user.pk:
            if not user.is_staff:
                raise ReviewServiceError(
                    "forbidden", "You can only delete your own review.", status=403,
                )
            log_action(
                actor=user,
                action="review.delete",
                target=review,
                snapshot={"title": review.title, "body": review.body, "rating": review.rating},
                request=request,
            )
        review_id, product_id = review.pk, review.product_id
        delete_files_on_commit([row.image for row in review.images.all()])
        review.delete()
        recompute_ratings(product_id)
        logger.info("reviews.delete ok review_id=%s", review_id)

    # ------------------------------------------------------------------
    # Helpful vote (race-free)
    # ------------------------------------------------------------------
    @classmethod
    @transaction.atomic
    def toggle_helpful(cls, *, user, review: Review) -> dict[str, Any]:
        """Add the user's "helpful" vote, or take it back.

        The review row is locked, so simultaneous votes are counted one by one.
        """
        Review.objects.select_for_update().get(pk=review.pk)
        removed, _ = ReviewHelpful.objects.filter(review=review, user=user).delete()
        if not removed:
            ReviewHelpful.objects.create(review=review, user=user)
        count = ReviewHelpful.objects.filter(review=review).count()
        Review.objects.filter(pk=review.pk).update(helpful_count=count)
        return {"helpful": not removed, "count": count}

    @staticmethod
    def _lock(review_id) -> Review:
        review = (
            Review.objects.select_for_update(of=("self",))
            .select_related("product").filter(pk=review_id).first()
        )
        if review is None:
            raise ReviewServiceError("not_found", "Review not found.", status=404)
        return review

    # ------------------------------------------------------------------
    # Vendor reply
    # ------------------------------------------------------------------
    @classmethod
    @transaction.atomic
    def add_vendor_reply(cls, *, vendor: VendorProfile, review_id, reply_text: str) -> Review:
        """Reply to a review of the vendor's product, or edit that reply."""
        review = cls._lock(review_id)
        if review.product.vendor_id != vendor.pk:
            raise ReviewServiceError(
                "forbidden", "You can only reply to reviews of your own products.", status=403,
            )
        if review.vendor_reply:
            review.vendor_reply_edited_at = timezone.now()
        else:
            review.vendor_replied_at = timezone.now()
        review.vendor_reply = reply_text
        review.save(update_fields=[
            "vendor_reply", "vendor_replied_at", "vendor_reply_edited_at", "updated_at",
        ])
        return review

    # ------------------------------------------------------------------
    # Admin moderation
    # ------------------------------------------------------------------
    @classmethod
    @transaction.atomic
    def set_hidden(cls, *, review_id, hidden: bool, actor, request=None) -> Review:
        """Hide a review from shoppers and from the ratings, or bring it back."""
        review = cls._lock(review_id)
        if review.is_hidden != hidden:
            review.is_hidden = hidden
            review.save(update_fields=["is_hidden", "updated_at"])
            recompute_ratings(review.product_id)
            log_action(
                actor=actor,
                action="review.hide" if hidden else "review.restore",
                target=review,
                request=request,
            )
        return review

    @classmethod
    @transaction.atomic
    def remove_vendor_reply(cls, *, review_id, vendor=None, actor=None, request=None) -> Review:
        """Remove the reply: ``vendor`` their own, or an admin (``actor``) any."""
        review = cls._lock(review_id)
        if vendor is not None and review.product.vendor_id != vendor.pk:
            raise ReviewServiceError(
                "forbidden", "You can only remove replies on your own products.", status=403,
            )
        if review.vendor_reply:
            if actor is not None:
                log_action(
                    actor=actor,
                    action="review.reply_removed",
                    target=review,
                    snapshot={"vendor_reply": review.vendor_reply},
                    request=request,
                )
            review.vendor_reply = ""
            review.vendor_replied_at = None
            review.vendor_reply_edited_at = None
            review.save(update_fields=[
                "vendor_reply", "vendor_replied_at", "vendor_reply_edited_at", "updated_at",
            ])
        return review

    # ------------------------------------------------------------------
    # Listings
    # ------------------------------------------------------------------
    @classmethod
    def list_for_product(cls, *, product: Product, viewer=None, ordering=None, rating=None):
        """The reviews shoppers see on a product page."""
        qs = Review.objects.filter(product=product, is_hidden=False)
        if rating is not None:
            qs = qs.filter(rating=rating)
        return _apply_ordering(_with_details(qs, viewer), ordering)

    @classmethod
    def list_for_vendor(
        cls, *, vendor: VendorProfile, viewer=None, ordering=None, rating=None, replied=None,
    ):
        """Every review of the vendor's products, hidden ones included."""
        qs = Review.objects.filter(product__vendor=vendor)
        if rating is not None:
            qs = qs.filter(rating=rating)
        if replied is not None:
            qs = qs.exclude(vendor_reply="") if replied else qs.filter(vendor_reply="")
        return _apply_ordering(_with_details(qs, viewer), ordering)

    @classmethod
    def list_for_admin(
        cls,
        *,
        viewer=None,
        ordering=None,
        is_hidden=None,
        rating=None,
        product_id=None,
        vendor_id=None,
        search: str = "",
    ):
        """Every review, for the moderation screen."""
        filters = {
            "is_hidden": is_hidden,
            "rating": rating,
            "product_id": product_id,
            "product__vendor_id": vendor_id,
        }
        qs = Review.objects.filter(**{k: v for k, v in filters.items() if v is not None})
        if search:
            qs = qs.filter(
                Q(title__icontains=search)
                | Q(body__icontains=search)
                | Q(user__full_name__icontains=search)
                | Q(user__email__icontains=search)
                | Q(product__name__icontains=search)
                | Q(product__vendor__store_name__icontains=search)
            )
        return _apply_ordering(_with_details(qs, viewer), ordering)

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------
    @staticmethod
    def _add_images(review: Review, images: Iterable) -> None:
        for image in images:
            ReviewImage.objects.create(review=review, image=image)
