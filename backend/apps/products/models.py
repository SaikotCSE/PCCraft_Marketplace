"""Product models for Module 2 (spec §2.7)."""
from __future__ import annotations

import uuid
from decimal import Decimal

from django.conf import settings
from django.contrib.postgres.search import SearchVector, SearchVectorField
from django.core.files.base import File
from django.core.validators import MinValueValidator
from django.db import connections, models
from django.utils import timezone
from django.utils.text import slugify
from django.utils.translation import gettext_lazy as _

from apps.brands.models import Brand
from apps.categories.models import Category
from apps.common.images import WebImageField
from apps.common.models import ActiveManager, AllObjectsManager, TimeStampedModel
from apps.common.validators import ImageValidator


# --------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------
def _product_image_path(instance: ProductImage, filename: str) -> str:
    return "products/%s/%s" % (uuid.uuid4().hex, filename)


class ProductStatus(models.TextChoices):
    DRAFT = "DRAFT", _("Draft")
    ACTIVE = "ACTIVE", _("Active")
    PAUSED = "PAUSED", _("Paused")
    ARCHIVED = "ARCHIVED", _("Archived")
    HIDDEN = "HIDDEN", _("Hidden")


class StockStatus(models.TextChoices):
    """Computed client-side; stored on each row for fast filtering."""

    IN_STOCK = "IN_STOCK", _("In stock")
    LOW_STOCK = "LOW_STOCK", _("Low stock")
    OUT_OF_STOCK = "OUT_OF_STOCK", _("Out of stock")


class ProductQuerySet(models.QuerySet):
    def public(self) -> ProductQuerySet:
        """What shoppers may see: live products of approved, active vendors."""
        from apps.accounts.models import UserRole, VendorStatus

        return self.filter(
            is_active=True,
            status=ProductStatus.ACTIVE,
            vendor__is_active=True,
            vendor__status=VendorStatus.APPROVED,
            vendor__user__is_active=True,
            vendor__user__role=UserRole.VENDOR,
        )

    def with_effective_price(self) -> ProductQuerySet:
        """Annotate the price shoppers pay now, for filtering and sorting.

        ``effective_price_db`` and ``discount_percent_db`` are the SQL twins
        of :attr:`Product.effective_price` and :attr:`Product.discount_percent`.
        """
        now = timezone.now()
        discounted = models.Q(discounted_price__isnull=False) & (
            models.Q(discount_start__isnull=True) | models.Q(discount_start__lte=now)
        ) & (
            models.Q(discount_end__isnull=True) | models.Q(discount_end__gte=now)
        )
        price = models.DecimalField(max_digits=12, decimal_places=2)
        return self.annotate(
            effective_price_db=models.Case(
                models.When(discounted, then=models.F("discounted_price")),
                default=models.F("base_price"),
                output_field=price,
            ),
        ).annotate(
            discount_percent_db=models.ExpressionWrapper(
                (models.F("base_price") - models.F("effective_price_db"))
                * 100.0 / models.F("base_price"),
                output_field=models.FloatField(),
            ),
        )

    def for_cards(self) -> ProductQuerySet:
        """Load everything a product card shows, whatever the page size."""
        return self.select_related(
            "brand", "category", "category__parent", "vendor", "vendor__user",
        ).prefetch_related("images")


class ActiveProductManager(ActiveManager.from_queryset(ProductQuerySet)):
    """``Product.objects`` -- hides soft-deleted rows."""


class AllProductManager(AllObjectsManager.from_queryset(ProductQuerySet)):
    """``Product.all_objects`` -- every row."""


class Product(TimeStampedModel):
    """Canonical product row.

    Soft-delete via ``is_active`` (TimeStampedModel). Status workflow is
    separate from ``is_active``: ACTIVE+inactive == admin-disabled.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    name = models.CharField(_("name"), max_length=200)
    slug = models.SlugField(
        _("slug"),
        max_length=220,
        unique=True,
        db_index=True,
    )

    brand = models.ForeignKey(
        Brand,
        on_delete=models.PROTECT,
        related_name="products",
        verbose_name=_("brand"),
    )
    category = models.ForeignKey(
        Category,
        on_delete=models.PROTECT,
        related_name="products",
        verbose_name=_("category"),
    )
    vendor = models.ForeignKey(
        "accounts.VendorProfile",
        on_delete=models.PROTECT,
        related_name="products",
        verbose_name=_("vendor"),
    )

    description = models.TextField(_("description"), blank=True)
    short_description = models.CharField(
        _("short description"), max_length=500, blank=True,
    )

    # -- Pricing -----------------------------------------------------
    base_price = models.DecimalField(
        _("base price"),
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    discounted_price = models.DecimalField(
        _("discounted price"),
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
    )
    discount_start = models.DateTimeField(_("discount start"), null=True, blank=True)
    discount_end = models.DateTimeField(_("discount end"), null=True, blank=True)

    # -- Inventory ---------------------------------------------------
    sku = models.CharField(
        _("sku"),
        max_length=80,
        db_index=True,
        help_text=_("Unique per vendor."),
    )
    stock_quantity = models.PositiveIntegerField(_("stock quantity"), default=0)
    low_stock_threshold = models.PositiveIntegerField(
        _("low stock threshold"), default=5,
    )

    # -- Lifecycle ---------------------------------------------------
    status = models.CharField(
        _("status"),
        max_length=16,
        choices=ProductStatus.choices,
        default=ProductStatus.DRAFT,
        db_index=True,
    )
    is_featured = models.BooleanField(_("is featured"), default=False, db_index=True)

    # -- Shipping ----------------------------------------------------
    weight_kg = models.DecimalField(
        _("weight (kg)"),
        max_digits=6,
        decimal_places=2,
        null=True,
        blank=True,
    )
    dimensions_cm = models.JSONField(
        _("dimensions (cm)"),
        null=True,
        blank=True,
        help_text=_("{'l': 0, 'w': 0, 'h': 0}"),
    )

    warranty_months = models.PositiveSmallIntegerField(_("warranty months"), default=0)

    # -- Category-specific structured attributes ---------------------
    specs = models.JSONField(_("specs"), default=dict, blank=True)

    # -- Denormalised counters (updated by reviews / sales signals) --
    average_rating = models.DecimalField(
        max_digits=3, decimal_places=2, default=0,
    )
    review_count = models.PositiveIntegerField(default=0)
    total_sold = models.PositiveIntegerField(default=0)

    # -- Module 11 full-text search -----------------------------------
    # A weighted ``SearchVector`` of name (A) + short_description (B) +
    # description (C). Recomputed in ``Product.save`` via a single
    # ``SearchVector`` update so the GIN index always reflects the
    # latest text. Null when the row has not been indexed yet.
    search_vector = SearchVectorField(null=True, blank=True, editable=False)

    objects = ActiveProductManager()
    all_objects = AllProductManager()

    class Meta:
        verbose_name = _("Product")
        verbose_name_plural = _("Products")
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("status", "is_active")),
            models.Index(fields=("category", "status", "is_active")),
            models.Index(fields=("brand", "status", "is_active")),
            models.Index(fields=("vendor", "status")),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("vendor", "sku"),
                condition=models.Q(is_active=True),
                name="uniq_product_sku_per_vendor",
            ),
        ]

    def __str__(self) -> str:  # pragma: no cover
        return self.name

    # ------------------------------------------------------------------
    # Pricing helpers
    # ------------------------------------------------------------------
    def is_discount_active(self) -> bool:
        """True iff a discounted price is set and its window is open now.

        A missing start or end leaves that side of the window open.
        """
        if self.discounted_price is None:
            return False
        now = timezone.now()
        return (self.discount_start is None or self.discount_start <= now) and (
            self.discount_end is None or now <= self.discount_end
        )

    @property
    def effective_price(self) -> Decimal:
        """Display price honouring the active discount window."""
        return self.discounted_price if self.is_discount_active() else self.base_price

    @property
    def discount_percent(self) -> int:
        """Whole percent off right now; 0 outside the discount window."""
        saved = self.base_price - self.effective_price
        return int(saved / self.base_price * 100) if saved > 0 else 0

    @property
    def is_in_stock(self) -> bool:
        return self.stock_quantity > 0

    # ------------------------------------------------------------------
    # Review aggregate (Module 6 spec -- ``Product.avg_rating``)
    # ------------------------------------------------------------------
    @property
    def avg_rating(self) -> float:
        """Spec: ``Product.avg_rating`` -- average of non-hidden reviews.

        Uses the denormalised ``average_rating`` column that the reviews
        service keeps in sync.  Returns 0.0 when no reviews exist.
        """
        if self.average_rating is None:
            return 0.0
        return float(self.average_rating)

    @property
    def stock_status(self) -> str:
        if self.stock_quantity <= 0:
            return StockStatus.OUT_OF_STOCK
        if self.stock_quantity <= self.low_stock_threshold:
            return StockStatus.LOW_STOCK
        return StockStatus.IN_STOCK

    @property
    def is_on_sale_to_public(self) -> bool:
        """Python twin of :meth:`ProductQuerySet.public`."""
        from apps.accounts.models import UserRole, VendorStatus

        vendor = self.vendor
        return (
            self.is_active
            and self.status == ProductStatus.ACTIVE
            and vendor.is_active
            and vendor.status == VendorStatus.APPROVED
            and vendor.user.is_active
            and vendor.user.role == UserRole.VENDOR
        )

    @property
    def is_purchasable(self) -> bool:
        """On sale to the public, and in stock."""
        return self.is_on_sale_to_public and self.is_in_stock

    @property
    def primary_image_file(self):
        """The thumbnail of the main picture, or ``None``.

        Reads ``images.all()`` so a prefetch is reused; filtering here
        would cost a query per product.
        """
        images = [img for img in self.images.all() if img.is_active and img.image]
        if not images:
            return None
        return min(images, key=lambda img: (not img.is_primary, img.display_order)).small

    # ------------------------------------------------------------------
    # Slug auto-gen with collision handling
    # ------------------------------------------------------------------
    def save(self, *args, **kwargs):
        if not self.slug and self.name:
            base = slugify(self.name) or "product"
            slug = base
            i = 1
            while (
                Product.all_objects.filter(slug=slug)
                .exclude(pk=self.pk)
                .exists()
            ):
                i += 1
                slug = "%s-%d" % (base, i)
            self.slug = slug
        super().save(*args, **kwargs)
        changed = kwargs.get("update_fields")
        if changed is None or {"name", "short_description", "description"} & set(changed):
            self._refresh_search_vector()

    def _refresh_search_vector(self) -> None:
        """Recompute ``search_vector`` in the database (Module 11).

        Only PostgreSQL has full-text search. The test suite may run on
        SQLite, where search falls back to plain substring matching.
        """
        if connections[self._state.db].vendor != "postgresql":
            return
        Product.all_objects.filter(pk=self.pk).update(
            search_vector=(
                SearchVector("name", weight="A")
                + SearchVector("short_description", weight="B")
                + SearchVector("description", weight="C")
            ),
        )


class ProductImage(TimeStampedModel):
    """Image attached to a Product (max 8 enforced in service layer)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="images",
    )
    image = WebImageField(
        _("image"),
        upload_to=_product_image_path,
        validators=[ImageValidator(max_size_mb=8)],
    )
    # For cards and lists, made from ``image``.
    thumbnail = WebImageField(
        _("thumbnail"), upload_to=_product_image_path, max_side=640, blank=True, editable=False,
    )
    alt_text = models.CharField(_("alt text"), max_length=200, blank=True)
    display_order = models.PositiveSmallIntegerField(_("display order"), default=0)
    is_primary = models.BooleanField(_("is primary"), default=False, db_index=True)

    class Meta:
        verbose_name = _("Product image")
        verbose_name_plural = _("Product images")
        ordering = ("display_order", "id")
        indexes = [
            models.Index(fields=("product", "display_order")),
        ]
        constraints = [
            # At most one primary image per product. Enforced in the
            # service layer; this constraint is a defence-in-depth.
            models.UniqueConstraint(
                fields=("product",),
                condition=models.Q(is_primary=True),
                name="uniq_primary_image_per_product",
            ),
        ]

    def __str__(self) -> str:  # pragma: no cover
        return "%s <%s>" % (self.product_id, self.image.name)

    def save(self, *args, **kwargs):
        if self.image and not self.image._committed:  # a new upload
            self.thumbnail = File(self.image.file, self.image.name)
        super().save(*args, **kwargs)

    @property
    def small(self):
        """The thumbnail, or the picture itself if there is none yet."""
        return self.thumbnail or self.image


class PriceHistory(TimeStampedModel):
    """Append-only log of price changes."""

    id = models.BigAutoField(primary_key=True)
    product = models.ForeignKey(
        Product,
        on_delete=models.CASCADE,
        related_name="price_history",
    )
    price = models.DecimalField(max_digits=12, decimal_places=2)
    recorded_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = _("Price history")
        verbose_name_plural = _("Price history")
        ordering = ("-recorded_at",)
        indexes = [
            models.Index(fields=("product", "recorded_at")),
        ]

    def __str__(self) -> str:  # pragma: no cover
        return "%s @ %s" % (self.product_id, self.recorded_at.isoformat())


class StockAlert(models.Model):
    """A customer who wants one email when a sold-out product is back.

    The row is deleted once the email is sent (see ``apps.products.tasks``).
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="stock_alerts",
    )
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="stock_alerts")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Stock alert"
        verbose_name_plural = "Stock alerts"
        ordering = ("created_at",)
        constraints = [
            models.UniqueConstraint(fields=("user", "product"), name="uniq_stock_alert"),
        ]

    def __str__(self) -> str:  # pragma: no cover
        return f"StockAlert<{self.user_id}, {self.product_id}>"
