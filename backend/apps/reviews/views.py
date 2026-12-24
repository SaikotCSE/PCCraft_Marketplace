"""Views for the reviews app, mounted under ``/api/v1/``.

Public
    GET    /products/<slug>/reviews/            ?ordering= &rating=
    GET    /products/<slug>/rating-breakdown/
    GET    /reviews/<id>/

Customers
    POST   /products/<slug>/reviews/            once the product was delivered
    GET    /reviews/can-review/?product=<slug>  also /products/<slug>/can-review/
    PATCH  /reviews/<id>/                       the author
    DELETE /reviews/<id>/                       the author, or an admin
    POST   /reviews/<id>/helpful/               any signed-in user; toggles

Vendors
    GET    /vendor/reviews/                     ?ordering= &rating= &replied=
    POST   /vendor/reviews/<id>/reply/          add or edit the reply
    DELETE /vendor/reviews/<id>/reply/

Admins
    GET    /admin/reviews/                      ?is_hidden= &rating= &product_id=
                                                &vendor_id= &search= &ordering=
    GET    /admin/reviews/<id>/
    PATCH  /admin/reviews/<id>/moderate/        {"is_hidden": true}
    PATCH  /admin/reviews/<id>/hide/  and  /restore/
    DELETE /admin/reviews/<id>/reply/

Failures are raised as ``ReviewServiceError``; the project's exception
handler turns them into the error envelope.
"""
from __future__ import annotations

from django.db.models import Avg, Count
from rest_framework import status, viewsets
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated

from apps.common.permissions import IsApprovedVendor, IsCustomer
from apps.common.request import query_bool, query_int, query_text, query_uuid
from apps.common.response import api_response
from apps.reviews.models import Review
from apps.reviews.serializers import (
    AdminReviewListSerializer,
    CanReviewResponseSerializer,
    ReviewCreateSerializer,
    ReviewListSerializer,
    ReviewModerationSerializer,
    ReviewUpdateSerializer,
    VendorReplySerializer,
    VendorReviewListSerializer,
)
from apps.reviews.services import ReviewService


class _ReviewViewSet(viewsets.GenericViewSet):
    """Shared plumbing. ``serializer_class`` is the shape reviews are sent in."""

    queryset = Review.objects.none()

    def _page(self, queryset):
        page = self.paginate_queryset(queryset)
        return self.get_paginated_response(self.get_serializer(page, many=True).data)

    def _one(self, review: Review, **kwargs):
        return api_response(data=self.get_serializer(review).data, **kwargs)

    def _validated(self, serializer_class, **kwargs) -> dict:
        serializer = serializer_class(data=self.request.data, **kwargs)
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data


class ProductReviewViewSet(_ReviewViewSet):
    """``/products/<slug>/...``"""

    serializer_class = ReviewListSerializer

    def get_permissions(self):
        if self.action == "create":
            return [IsAuthenticated(), IsCustomer()]
        return [AllowAny()]

    def _product(self):
        return ReviewService.get_product_or_404(self.kwargs["slug"])

    def list(self, request, *args, **kwargs):
        return self._page(ReviewService.list_for_product(
            product=self._product(),
            viewer=request.user,
            ordering=request.query_params.get("ordering"),
            rating=query_int(request, "rating"),
        ))

    def create(self, request, *args, **kwargs):
        review = ReviewService.create_review(
            user=request.user,
            product=self._product(),
            data=self._validated(ReviewCreateSerializer),
        )
        return self._one(review, status=status.HTTP_201_CREATED, message="Review submitted.")

    def can_review(self, request, *args, **kwargs):
        allowed, reason = ReviewService.can_review(request.user, self._product())
        return api_response(
            data=CanReviewResponseSerializer({"can_review": allowed, "reason": reason}).data,
        )

    def rating_breakdown(self, request, *args, **kwargs):
        product = self._product()
        visible = Review.objects.filter(product=product, is_hidden=False)
        counts = dict(
            visible.order_by().values_list("rating").annotate(n=Count("id"))
        )
        return api_response(data={
            "product_id": str(product.pk),
            "total": sum(counts.values()),
            "average": round(float(visible.aggregate(a=Avg("rating"))["a"] or 0), 2),
            "breakdown": {str(stars): counts.get(stars, 0) for stars in range(1, 6)},
        })


class ReviewViewSet(_ReviewViewSet):
    """``/reviews/...``"""

    serializer_class = ReviewListSerializer

    def get_permissions(self):
        if self.action == "retrieve":
            return [AllowAny()]
        if self.action == "can_review":
            return [IsAuthenticated(), IsCustomer()]
        return [IsAuthenticated()]

    def _review(self) -> Review:
        return ReviewService.get_review_or_404(self.kwargs["pk"], self.request.user)

    def retrieve(self, request, *args, **kwargs):
        return self._one(self._review())

    def partial_update(self, request, *args, **kwargs):
        ReviewService.update_review(
            user=request.user,
            review=self._review(),
            data=self._validated(ReviewUpdateSerializer, partial=True),
        )
        # Read it again: the pictures loaded above may have been replaced.
        return self._one(self._review(), message="Review updated.")

    update = partial_update

    def destroy(self, request, *args, **kwargs):
        ReviewService.delete_review(
            user=request.user, review=self._review(), request=request,
        )
        return api_response(message="Review deleted.")

    def helpful(self, request, *args, **kwargs):
        return api_response(
            data=ReviewService.toggle_helpful(user=request.user, review=self._review()),
        )

    def can_review(self, request, *args, **kwargs):
        slug = request.query_params.get("product")
        if not slug:
            raise ValidationError({"product": ["This field is required."]})
        allowed, reason = ReviewService.can_review(
            request.user, ReviewService.get_product_or_404(slug),
        )
        return api_response(
            data=CanReviewResponseSerializer({"can_review": allowed, "reason": reason}).data,
        )


class VendorReviewViewSet(_ReviewViewSet):
    """``/vendor/reviews/...``"""

    permission_classes = (IsAuthenticated, IsApprovedVendor)
    serializer_class = VendorReviewListSerializer

    def list(self, request, *args, **kwargs):
        return self._page(ReviewService.list_for_vendor(
            vendor=request.user.vendor_profile,
            viewer=request.user,
            ordering=request.query_params.get("ordering"),
            rating=query_int(request, "rating"),
            replied=query_bool(request, "replied"),
        ))

    def reply(self, request, *args, **kwargs):
        review = ReviewService.add_vendor_reply(
            vendor=request.user.vendor_profile,
            review_id=self.kwargs["pk"],
            **self._validated(VendorReplySerializer),
        )
        return self._one(review, message="Reply saved.")

    def remove_reply(self, request, *args, **kwargs):
        review = ReviewService.remove_vendor_reply(
            review_id=self.kwargs["pk"], vendor=request.user.vendor_profile,
        )
        return self._one(review, message="Reply removed.")


class AdminReviewViewSet(_ReviewViewSet):
    """``/admin/reviews/...``"""

    permission_classes = (IsAuthenticated, IsAdminUser)
    serializer_class = AdminReviewListSerializer

    def list(self, request, *args, **kwargs):
        return self._page(ReviewService.list_for_admin(
            viewer=request.user,
            ordering=request.query_params.get("ordering"),
            is_hidden=query_bool(request, "is_hidden"),
            rating=query_int(request, "rating"),
            product_id=query_uuid(request, "product_id"),
            vendor_id=query_int(request, "vendor_id"),
            search=query_text(request, "search"),
        ))

    def retrieve(self, request, *args, **kwargs):
        return self._one(ReviewService.get_review_or_404(self.kwargs["pk"], request.user))

    def _set_hidden(self, hidden: bool):
        review = ReviewService.set_hidden(
            review_id=self.kwargs["pk"],
            hidden=hidden,
            actor=self.request.user,
            request=self.request,
        )
        return self._one(review, message="Review hidden." if hidden else "Review restored.")

    def moderate(self, request, *args, **kwargs):
        return self._set_hidden(self._validated(ReviewModerationSerializer)["is_hidden"])

    def hide(self, request, *args, **kwargs):
        return self._set_hidden(True)

    def restore(self, request, *args, **kwargs):
        return self._set_hidden(False)

    def remove_vendor_reply(self, request, *args, **kwargs):
        review = ReviewService.remove_vendor_reply(
            review_id=self.kwargs["pk"], actor=request.user, request=request,
        )
        return self._one(review, message="Vendor reply removed.")
