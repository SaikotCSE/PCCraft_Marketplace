"""Service layer for the products app."""
from __future__ import annotations

import logging
import re
from collections.abc import Iterable
from difflib import get_close_matches
from math import isfinite
from typing import Any

from django.contrib.postgres.search import SearchQuery, SearchRank
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import connections, transaction
from django.db.models import F, ProtectedError, Q, Value
from django.db.models.functions import Coalesce

from apps.accounts.models import VendorProfile
from apps.brands.models import Brand
from apps.categories.models import Category
from apps.common.audit import log_action
from apps.common.validators import ImageValidator
from apps.products.models import (
    PriceHistory,
    Product,
    ProductImage,
    ProductStatus,
)

logger = logging.getLogger(__name__)


class ProductServiceError(Exception):
    def __init__(self, code: str, message: str, *, fields: dict | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields or {}


MAX_PRODUCT_IMAGES = 8


def _clean_specs(category: Category, specs: dict) -> dict:
    """Specs in the types the category's template declares.

    The shop's filters and the compatibility rules read these values, so a
    number has to be a number. Unknown names and values that can't be
    converted are refused; empty values are dropped.
    """
    template = {entry["key"]: entry for entry in category.spec_template or [] if "key" in entry}
    if not template:
        return specs
    unknown = sorted(set(specs) - set(template))
    if unknown:
        raise ProductServiceError(
            "invalid_specs",
            "%s doesn't have these specs: %s." % (category.name, ", ".join(unknown)),
            fields={"specs": unknown},
        )
    cleaned, problems = {}, {}
    for key, value in specs.items():
        if value is None or value == "" or value == []:
            continue
        try:
            cleaned[key] = _convert_spec(template[key].get("type") or "str", value)
        except ValueError as exc:
            problems[key] = str(exc)
    if problems:
        raise ProductServiceError(
            "invalid_specs",
            " ".join(f"{template[key].get('label') or key}: {text}" for key, text in problems.items()),
            fields={f"specs.{key}": [text[0].upper() + text[1:]] for key, text in problems.items()},
        )
    return cleaned


def _convert_spec(kind: str, value: Any) -> Any:
    """``value`` as the template type ``kind``, or a ``ValueError`` for people."""
    if kind in ("int", "float"):
        try:
            number = None if isinstance(value, bool) else float(value)
        except (TypeError, ValueError):
            number = None
        if number is None or not isfinite(number):
            raise ValueError("enter a number.")
        if number.is_integer():
            return int(number)
        if kind == "int":
            raise ValueError("enter a whole number.")
        return number
    if kind == "bool":
        answer = {"true": True, "yes": True, "false": False, "no": False}.get(
            str(value).strip().lower(),
        )
        if answer is None:
            raise ValueError("choose yes or no.")
        return answer
    if kind == "dict":
        if not isinstance(value, dict):
            raise ValueError("enter names and values, like \"2.5 inch: 2\".")
        return value
    if kind == "list[str]":
        parts = value if isinstance(value, list) else str(value).split(",")
        return [text for part in parts if (text := str(part).strip())]
    if isinstance(value, (bool, list, dict)):
        raise ValueError("enter text.")
    return str(value).strip()


class ProductService:
    """Stateless helper for product lifecycle."""

    # ------------------------------------------------------------------
    # Writes
    # ------------------------------------------------------------------
    @classmethod
    @transaction.atomic
    def create(
        cls,
        *,
        vendor: VendorProfile,
        category: Category,
        brand: Brand,
        data: dict[str, Any],
        images: Iterable | None = None,
    ) -> Product:
        """Create a new product owned by ``vendor`` and seed its price history.

        Validates that any ``specs`` keys are declared in
        ``category.spec_template`` (spec §2.7) and that the SKU is
        unique per active vendor product. If ``images`` is provided,
        the first uploaded image is promoted to ``is_primary``.

        Args:
            vendor: Vendor that owns the new product.
            category: Category the product belongs to; supplies
                ``spec_template`` for spec validation.
            brand: Brand attached to the product.
            data: Mapping of product fields, including ``sku``,
                ``name``, ``base_price`` and any other editable
                columns. ``images`` is consumed here and not stored
                on the product itself.
            images: Optional iterable of image uploads to attach.
                The first entry becomes the primary image.

        Returns:
            The freshly persisted :class:`Product`.

        Raises:
            ProductServiceError: With code ``invalid_specs`` (HTTP
                400) if ``data["specs"]`` contains keys absent from
                the category's template, or ``duplicate_sku`` (HTTP
                400) if the SKU is already used by another active
                product of the same vendor.
        """
        data = {**data, "specs": _clean_specs(category, data.get("specs") or {})}

        # Stock-keeping unit uniqueness per vendor (active products only).
        sku = data["sku"]
        if Product.objects.filter(vendor=vendor, sku=sku).exists():
            raise ProductServiceError(
                "duplicate_sku",
                "A product with this SKU already exists for your shop.",
                fields={"sku": "Already used."},
            )

        product = Product(
            vendor=vendor,
            category=category,
            brand=brand,
            **{k: v for k, v in data.items() if k != "images"},
        )
        product.save()
        PriceHistory.objects.create(
            product=product, price=product.effective_price,
        )

        if images:
            cls._add_images(product, images)

        logger.info("products.create ok product_id=%s", product.pk)
        return product

    @classmethod
    @transaction.atomic
    def update(
        cls,
        product: Product,
        *,
        category: Category | None = None,
        brand: Brand | None = None,
        data: dict[str, Any],
    ) -> Product:
        """Apply a partial update to ``product`` from a ``data`` mapping.

        Only keys listed in the editable-field whitelist are copied
        across. If ``category`` is supplied, ``specs`` are revalidated
        against the new category's ``spec_template``. When
        ``base_price`` or ``discounted_price`` change, a new
        :class:`PriceHistory` row is appended so the price-change
        timeline is auditable.

        Args:
            product: The product to mutate.
            category: Optional replacement category. When supplied,
                triggers spec validation against the new template.
            brand: Optional replacement brand.
            data: Mapping of editable fields. Unrecognised keys are
                silently ignored.

        Returns:
            The persisted :class:`Product` with updates applied.

        Raises:
            ProductServiceError: ``invalid_specs`` (HTTP 400) if the
                new specs contain keys not declared by the category,
                or ``duplicate_sku`` (HTTP 400) if the new SKU
                collides with another active product of the same
                vendor.
        """
        # Only an admin may lift a moderation hide.
        if product.status == ProductStatus.HIDDEN and data.get("status", product.status) != product.status:
            raise ProductServiceError(
                "product_hidden",
                "This product was hidden by a moderator. Contact support to restore it.",
                fields={"status": "Hidden by a moderator."},
            )
        if category is not None:
            product.category = category
        if category is not None or "specs" in data:
            data = {**data, "specs": _clean_specs(
                product.category, data.get("specs", product.specs) or {},
            )}
        if brand is not None:
            product.brand = brand

        if "sku" in data and data["sku"] != product.sku:
            if (
                Product.objects.filter(vendor=product.vendor, sku=data["sku"])
                .exclude(pk=product.pk)
                .exists()
            ):
                raise ProductServiceError(
                    "duplicate_sku",
                    "A product with this SKU already exists for your shop.",
                    fields={"sku": "Already used."},
                )

        price_changed = False
        for field in (
            "name",
            "description",
            "short_description",
            "base_price",
            "discounted_price",
            "discount_start",
            "discount_end",
            "sku",
            "stock_quantity",
            "low_stock_threshold",
            "status",
            "weight_kg",
            "dimensions_cm",
            "warranty_months",
            "specs",
        ):
            if field in data:
                if field in {"base_price", "discounted_price"}:
                    price_changed = True
                setattr(product, field, data[field])

        product.save()

        if price_changed:
            PriceHistory.objects.create(
                product=product, price=product.effective_price,
            )
        logger.info("products.update ok product_id=%s", product.pk)
        return product

    @classmethod
    def soft_delete(cls, product: Product) -> None:
        """Soft-delete ``product`` by delegating to the model hook.

        Vendor-initiated soft-delete uses this entry point; admin
        moderation should go through :class:`AdminProductService`
        instead so the audit log is populated.

        Args:
            product: The product to deactivate. Mutated in place.
        """
        product.soft_delete()

    # ------------------------------------------------------------------
    # Image management
    # ------------------------------------------------------------------
    @classmethod
    def _add_images(cls, product: Product, images: Iterable) -> list[ProductImage]:
        """Attach additional images to an existing product.

        The first image becomes the primary one unless the product already
        has one.

        Raises:
            ProductServiceError: ``too_many_images`` above
                ``MAX_PRODUCT_IMAGES``, ``invalid_image`` for a file that is
                too large or isn't a picture.
        """
        images = list(images)
        current = list(product.images.filter(is_active=True))
        if len(current) + len(images) > MAX_PRODUCT_IMAGES:
            raise ProductServiceError(
                "too_many_images",
                "A product can have at most %d images." % MAX_PRODUCT_IMAGES,
                fields={"images": "Limit reached."},
            )
        validate_image = ImageValidator(max_size_mb=8)
        for image in images:
            try:
                validate_image(image)
            except ValidationError as exc:
                message = "%s: %s" % (image.name, " ".join(exc.messages))
                raise ProductServiceError(
                    "invalid_image", message, fields={"images": message},
                ) from exc
        has_primary = any(img.is_primary for img in current)
        next_order = max((img.display_order for img in current), default=-1) + 1
        return [
            ProductImage.objects.create(
                product=product,
                image=image,
                display_order=next_order + idx,
                is_primary=(not has_primary and idx == 0),
            )
            for idx, image in enumerate(images)
        ]

    @classmethod
    @transaction.atomic
    def add_images(cls, product: Product, images: Iterable) -> list[ProductImage]:
        """Attach new images to ``product`` while enforcing the per-product cap.

        Thin transactional wrapper around :meth:`_add_images` used
        by vendor-facing views.

        Args:
            product: Product that will own the new images.
            images: Iterable of image file uploads.

        Returns:
            The list of newly created :class:`ProductImage` rows.

        Raises:
            ProductServiceError: ``too_many_images`` (HTTP 400) if
                the cap defined by :data:`MAX_PRODUCT_IMAGES` would
                be exceeded.
        """
        return cls._add_images(product, images)

    @classmethod
    @transaction.atomic
    def delete_image(cls, product: Product, image_id: str) -> None:
        """Soft-delete a single image and promote a new primary if needed.

        If the deleted image was the primary, the next image by
        ``display_order`` is promoted so the storefront always has a
        hero image.

        Args:
            product: Product that owns the image.
            image_id: Primary key of the :class:`ProductImage` to
                remove.

        Raises:
            ProductServiceError: ``not_found`` (HTTP 404) when no
                image with ``image_id`` exists on the product.
        """
        image = product.images.filter(pk=image_id).first()
        if image is None:
            raise ProductServiceError("not_found", "Image not found.")
        was_primary = image.is_primary
        # Only one image per product may carry the flag, deleted ones included.
        image.is_primary = False
        image.is_active = False
        image.save(update_fields=["is_primary", "is_active", "updated_at"])
        if was_primary:
            first = product.images.filter(is_active=True).order_by("display_order").first()
            if first is not None:
                first.is_primary = True
                first.save(update_fields=["is_primary", "updated_at"])

    @classmethod
    @transaction.atomic
    def reorder_images(cls, product: Product, ordered_ids: list[str]) -> None:
        """Rewrite the ``display_order`` of all active images for ``product``.

        ``ordered_ids`` must list every active image id exactly
        once; partial reorderings are rejected so we never end up
        with two images sharing a ``display_order`` or with rows
        that disappear from the storefront.

        Args:
            product: Product whose images are being reordered.
            ordered_ids: Image ids in the desired order.

        Raises:
            ProductServiceError: ``invalid_ids`` (HTTP 400) when the
                payload does not exactly match the set of active
                image ids.
        """
        ids = [str(i) for i in ordered_ids]
        images = {str(img.pk): img for img in product.images.filter(is_active=True)}
        if set(ids) != set(images.keys()):
            raise ProductServiceError(
                "invalid_ids",
                "Reorder payload must contain exactly the existing image ids.",
            )
        for idx, image_id in enumerate(ids):
            img = images[image_id]
            if img.display_order != idx:
                img.display_order = idx
                img.save(update_fields=["display_order", "updated_at"])

    @classmethod
    @transaction.atomic
    def set_primary_image(cls, product: Product, image_id: str) -> None:
        """Mark ``image_id`` as the primary image for ``product``.

        Any other image currently flagged as primary is demoted in
        the same transaction.

        Args:
            product: Product that owns the images.
            image_id: Primary key of the image to promote.

        Raises:
            ProductServiceError: ``not_found`` (HTTP 404) if no
                matching image exists on the product.
        """
        target = product.images.filter(pk=image_id).first()
        if target is None:
            raise ProductServiceError("not_found", "Image not found.")
        ProductImage.all_objects.filter(product=product, is_primary=True).exclude(
            pk=target.pk,
        ).update(is_primary=False)
        if not target.is_primary:
            target.is_primary = True
            target.save(update_fields=["is_primary", "updated_at"])

# ====================================================================
# AdminProductService — Module 9 admin product moderation
# ====================================================================
class AdminProductServiceError(Exception):
    """Typed error for admin-product operations.

    The corresponding views read ``exc.http_status`` to map the failure
    to a DRF response, so every code MUST carry an explicit HTTP code.
    """

    DEFAULT_HTTP_STATUS = 400

    def __init__(
        self,
        code: str,
        message: str,
        *,
        fields: dict | None = None,
        http_status: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields or {}
        self.http_status = http_status or self.DEFAULT_HTTP_STATUS


class AdminProductService:
    """Business-logic for admin product moderation.

    Per spec §Module 9 (lines 3163-3185):

    * Admins can list / inspect / soft-delete / restore / hard-delete
      any product across all vendors.
    * Moderation actions (hide, restore, status change, delete) all
      require a ``reason`` / ``message`` field for the audit log.
    * Self-service vendor actions are NOT routed through this service
      — see :class:`ProductService` instead.
    """

    @staticmethod
    def list_products(
        *,
        status: str | None = None,
        vendor_id: int | None = None,
        search: str | None = None,
        ordering: str | None = None,
    ):
        """Return a queryset of all products (including drafts + soft-deleted).

        Uses ``Product.all_objects`` so admins can see rows hidden by
        vendors or by previous moderation actions. Filtering /
        ordering matches what the admin UI's filter bar needs.
        """
        qs = Product.all_objects.for_cards()

        archived = Q(is_active=False) | Q(status=ProductStatus.ARCHIVED)
        if status == ProductStatus.ARCHIVED:
            qs = qs.filter(archived)
        elif status:
            qs = qs.filter(is_active=True, status=status)
        if vendor_id:
            qs = qs.filter(vendor_id=vendor_id)
        if search:
            term = search.strip()
            if term:
                qs = qs.filter(
                    Q(name__icontains=term)
                    | Q(sku__icontains=term)
                    | Q(vendor__store_name__icontains=term)
                )
        if ordering:
            # Defensive: only allow ordering on fields that exist on the
            # model to avoid leaking column-name info through 500s.
            allowed = {"created_at", "-created_at", "name", "-name",
                       "base_price", "-base_price", "updated_at", "-updated_at"}
            if ordering in allowed:
                qs = qs.order_by(ordering)
        return qs

    @staticmethod
    def get_product(product_id):
        """Fetch a single product (any status, any vendor) by UUID."""
        try:
            return Product.all_objects.for_cards().get(pk=product_id)
        except Product.DoesNotExist as exc:
            raise AdminProductServiceError(
                "not_found",
                "Product not found.",
                fields={"product_id": "No product with that id."},
                http_status=404,
            ) from exc

    @staticmethod
    def get_product_by_slug(slug: str):
        """Fetch a product (any status, any vendor) by slug.

        Uses ``Product.all_objects`` so admins can inspect drafts and
        soft-deleted rows by slug.

        Args:
            slug: URL slug of the product.

        Returns:
            The matching :class:`Product` with ``vendor``, ``brand``
            and ``category`` eagerly loaded.

        Raises:
            AdminProductServiceError: ``not_found`` (HTTP 404) when
                no product matches the slug.
        """
        try:
            return Product.all_objects.for_cards().get(slug=slug)
        except Product.DoesNotExist as exc:
            raise AdminProductServiceError(
                "not_found",
                "Product not found.",
                fields={"slug": "No product with that slug."},
                http_status=404,
            ) from exc

    @staticmethod
    @transaction.atomic
    def soft_delete(*, actor, product_id, reason: str | None = None):
        """Flip ``is_active=False`` (soft delete). Reason is recorded
        via :class:`apps.common.audit` if available."""
        product = AdminProductService.get_product(product_id)
        if not product.is_active:
            return product  # idempotent
        product.soft_delete()
        AdminProductService._audit(
            actor=actor,
            action="product.soft_delete",
            target=product,
            reason=reason,
        )
        return product

    @staticmethod
    @transaction.atomic
    def hard_delete(*, actor, product_id, reason: str | None = None):
        """Permanently remove a product row. Spec line 3174 mandates
        a hard-delete option distinct from soft-delete."""
        product = AdminProductService.get_product(product_id)
        snapshot = {"id": str(product.pk), "slug": product.slug}
        try:
            product.delete()
        except ProtectedError as exc:
            raise AdminProductServiceError(
                "in_use",
                "Other records still depend on this product. Hide it instead.",
                http_status=409,
            ) from exc
        AdminProductService._audit(
            actor=actor,
            action="product.hard_delete",
            target=None,
            reason=reason,
            snapshot=snapshot,
        )
        return snapshot

    @staticmethod
    @transaction.atomic
    def hide(*, actor, product_id, reason: str | None = None):
        """Set status to HIDDEN. Reason is required for the audit log."""
        product = AdminProductService.get_product(product_id)
        if product.status == ProductStatus.HIDDEN:
            return product
        product.status = ProductStatus.HIDDEN
        product.save(update_fields=["status", "updated_at"])
        AdminProductService._audit(
            actor=actor,
            action="product.hide",
            target=product,
            reason=reason,
        )
        return product

    @staticmethod
    @transaction.atomic
    def restore(*, actor, product_id, reason: str | None = None):
        """Undo a hide or a soft delete, so the product is on sale again."""
        product = AdminProductService.get_product(product_id)
        off_sale = {ProductStatus.HIDDEN, ProductStatus.ARCHIVED}
        if product.is_active and product.status not in off_sale:
            return product
        if (
            not product.is_active
            and Product.objects.filter(vendor=product.vendor, sku=product.sku).exists()
        ):
            raise AdminProductServiceError(
                "duplicate_sku",
                "The vendor has since listed another product with this SKU.",
                fields={"sku": "Already used."},
                http_status=409,
            )
        product.is_active = True
        if product.status in off_sale:
            product.status = ProductStatus.ACTIVE
        product.save(update_fields=["is_active", "status", "updated_at"])
        AdminProductService._audit(
            actor=actor,
            action="product.restore",
            target=product,
            reason=reason,
        )
        return product

    @staticmethod
    @transaction.atomic
    def moderate_status(*, actor, product_id, new_status: str, reason: str | None = None):
        """Set product.status to any :class:`ProductStatus` value."""
        product = AdminProductService.get_product(product_id)
        valid = {choice.value for choice in ProductStatus}
        if new_status not in valid:
            raise AdminProductServiceError(
                "invalid_status",
                "Unknown status: %s" % new_status,
                fields={"status": "Invalid choice."},
                http_status=400,
            )
        previous = product.status
        product.status = new_status
        product.save(update_fields=["status", "updated_at"])
        AdminProductService._audit(
            actor=actor,
            action="product.moderate",
            target=product,
            reason=reason,
            metadata={"from": previous, "to": new_status},
        )
        return product

    @staticmethod
    def _audit(*, actor, action: str, target, reason: str | None = None, snapshot=None, metadata=None):
        log_action(
            actor=actor, action=action, target=target,
            reason=reason, snapshot=snapshot, metadata=metadata,
        )


# ====================================================================
# ProductSearchService — Module 11 faceted search backend
# ====================================================================
class ProductSearchService:
    """Finds products by words; used by the ``search`` filter."""

    @staticmethod
    def match(qs, q: str):
        """Keep the products that match ``q`` and annotate ``_rank``.

        PostgreSQL searches the indexed ``search_vector`` and also looks for
        substrings, which full-text search alone would miss ("3060" in
        "RTX3060Ti"). Other databases only do the substring part.
        """
        substring = (
            Q(name__icontains=q)
            | Q(short_description__icontains=q)
            | Q(sku__icontains=q)
            | Q(brand__name__icontains=q)
            | Q(category__name__icontains=q)
        )
        if connections[qs.db].vendor != "postgresql":
            return qs.annotate(_rank=Value(0)).filter(substring)
        query = SearchQuery(q, search_type="websearch")
        return qs.annotate(
            _rank=Coalesce(SearchRank(F("search_vector"), query), 0.0),
        ).filter(Q(search_vector=query) | substring)

    @classmethod
    def correct(cls, q: str) -> str | None:
        """A better spelling of ``q``, or ``None`` when there isn't one.

        Splits model numbers ("rtx4060" becomes "rtx 4060") and replaces words
        the catalogue doesn't know by the most similar one it does.
        """
        words = q.lower().split()
        known = cls._vocabulary()
        fixed = []
        for word in words:
            parts = re.fullmatch(r"([a-z]{2,})(\d{2,}[a-z]*)", word)
            if parts and parts.group(1) in known:
                fixed += parts.groups()
            elif word.isalpha() and len(word) > 2 and word not in known:
                fixed += get_close_matches(word, known, n=1, cutoff=0.7) or [word]
            else:
                fixed.append(word)
        return " ".join(fixed) if fixed != words else None

    @staticmethod
    def _vocabulary() -> list[str]:
        """Every word in the names of products on sale, their brands and categories."""
        def collect() -> list[str]:
            words = set()
            names = Product.objects.public().values_list("name", "brand__name", "category__name")
            for row in names.iterator():
                words.update(re.findall(r"[a-z]{2,}", " ".join(row).lower()))
            return sorted(words)

        return cache.get_or_set("search:vocabulary", collect, timeout=10 * 60)
