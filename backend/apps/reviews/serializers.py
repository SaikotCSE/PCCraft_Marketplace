"""Serializers for the reviews app."""
from __future__ import annotations

from rest_framework import serializers

from apps.accounts.serializers import UserInlineSerializer
from apps.common.validators import ImageValidator
from apps.products.serializers import ProductInlineSerializer
from apps.reviews.models import Review, ReviewHelpful, ReviewImage
from apps.reviews.services import MAX_REVIEW_IMAGES


# ---------------------------------------------------------------------------
# Read shape
# ---------------------------------------------------------------------------
class ReviewImageSerializer(serializers.ModelSerializer):
    """Read shape for a single review image.  Returns an absolute URL."""

    image = serializers.SerializerMethodField()

    class Meta:
        model = ReviewImage
        fields = ("id", "image")
        read_only_fields = fields

    def get_image(self, obj: ReviewImage) -> str | None:
        if not obj.image:
            return None
        request = self.context.get("request")
        url = obj.image.url
        return request.build_absolute_uri(url) if request else url


class ReviewListSerializer(serializers.ModelSerializer):
    """Public listing / detail shape."""

    user = serializers.SerializerMethodField()
    images = ReviewImageSerializer(many=True, read_only=True)
    # Spec token: ``is_helpful_by_me`` -- true iff the requesting user
    # has voted this review as helpful.
    is_helpful_by_me = serializers.SerializerMethodField()

    class Meta:
        model = Review
        fields = (
            "id",
            "user",
            "rating",
            "title",
            "body",
            "is_verified_purchase",
            "helpful_count",
            "images",
            "vendor_reply",
            "vendor_replied_at",
            "vendor_reply_edited_at",
            "created_at",
            "updated_at",
            "is_helpful_by_me",
        )
        read_only_fields = fields

    def get_user(self, obj: Review) -> dict:
        # Drop the user's email unless the requester is the author or an admin.
        request = self.context.get("request")
        user = getattr(request, "user", None)
        is_owner = bool(user and user.is_authenticated and obj.user_id == user.pk)
        is_admin = bool(user and user.is_authenticated and getattr(user, "is_staff", False))
        if is_owner or is_admin:
            return UserInlineSerializer(obj.user, context=self.context).data
        # Minimal public profile.
        return {
            "id": str(obj.user_id),
            "full_name": getattr(obj.user, "full_name", None) or "Anonymous",
            "avatar": _safe_avatar_url(obj.user, request),
        }

    def get_is_helpful_by_me(self, obj: Review) -> bool:
        """Listings load this with the reviews; a single review looks it up."""
        if hasattr(obj, "helpful_by_viewer"):
            return obj.helpful_by_viewer
        user = getattr(self.context.get("request"), "user", None)
        if user is None or not user.is_authenticated:
            return False
        return ReviewHelpful.objects.filter(review=obj, user=user).exists()


class VendorReviewListSerializer(ReviewListSerializer):
    """For the vendor's review screen, which spans all their products."""

    product = ProductInlineSerializer(read_only=True)

    class Meta(ReviewListSerializer.Meta):
        fields = ReviewListSerializer.Meta.fields + ("product", "is_hidden")
        read_only_fields = fields


class AdminReviewListSerializer(VendorReviewListSerializer):
    """For the moderation screen, which spans all vendors."""

    vendor = serializers.SerializerMethodField()

    class Meta(VendorReviewListSerializer.Meta):
        fields = VendorReviewListSerializer.Meta.fields + ("vendor",)
        read_only_fields = fields

    def get_vendor(self, obj: Review) -> dict:
        vendor = obj.product.vendor
        return {
            "id": str(vendor.pk),
            "store_name": vendor.store_name or "",
            "store_slug": vendor.store_slug or "",
        }


# ---------------------------------------------------------------------------
# Write shapes
# ---------------------------------------------------------------------------
class ReviewCreateSerializer(serializers.Serializer):
    """Body of ``POST /products/<slug>/reviews/``, JSON or multipart."""

    rating = serializers.IntegerField(min_value=1, max_value=5)
    title = serializers.CharField(min_length=5, max_length=200)
    body = serializers.CharField(min_length=30, max_length=2000)
    images = serializers.ListField(
        child=serializers.ImageField(validators=[ImageValidator()]),
        max_length=MAX_REVIEW_IMAGES,
        required=False,
    )


class ReviewUpdateSerializer(ReviewCreateSerializer):
    """Body of ``PATCH /reviews/<id>/``. Use with ``partial=True``.

    The rating is accepted so that the service can refuse to change it.
    """


class VendorReplySerializer(serializers.Serializer):
    """Body shape for POST /api/v1/vendor/reviews/{id}/reply/."""

    reply_text = serializers.CharField(
        min_length=10, max_length=1000, trim_whitespace=True
    )


class ReviewModerationSerializer(serializers.Serializer):
    """Body shape for ``PATCH /api/v1/admin/reviews/{id}/moderate/``.

    Spec: ``{is_hidden: true|false}`` -- a single endpoint that toggles
    the admin moderation flag.
    """

    is_hidden = serializers.BooleanField(required=True)


# ---------------------------------------------------------------------------
# Listing / aggregate shapes
# ---------------------------------------------------------------------------
class CanReviewResponseSerializer(serializers.Serializer):
    """Response shape for /products/{slug}/can-review/."""

    can_review = serializers.BooleanField()
    reason = serializers.CharField(allow_null=True, required=False)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _safe_avatar_url(user, request):
    avatar = getattr(user, "avatar", None)
    if not avatar:
        return None
    try:
        url = avatar.url
    except ValueError:
        return None
    return request.build_absolute_uri(url) if request else url
