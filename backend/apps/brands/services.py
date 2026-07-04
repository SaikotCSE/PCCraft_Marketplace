"""Service layer for the brands app."""
from __future__ import annotations

import logging
from typing import Any

from django.db import models, transaction
from django.utils.text import slugify

from apps.brands.models import Brand

logger = logging.getLogger(__name__)


class BrandServiceError(Exception):
    def __init__(self, code: str, message: str, *, fields: dict | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.fields = fields or {}


class BrandService:
    """Stateless helper — every method is a classmethod-equivalent."""

    # ------------------------------------------------------------------
    # Writes (admin only — enforced at the view layer)
    # ------------------------------------------------------------------
    @classmethod
    @transaction.atomic
    def create(cls, data: dict[str, Any]) -> Brand:
        """Create a new :class:`Brand`.

        Derives the slug from ``data['name']`` if no explicit ``slug``
        is supplied, and refuses creation if the resulting slug is
        already taken.

        Args:
            data: Validated brand fields. May include an optional
                ``slug``; otherwise it is auto-generated from
                ``name``. The ``slug`` key is popped before being
                passed to the model constructor.

        Returns:
            The newly created :class:`Brand` instance.

        Raises:
            BrandServiceError: If the slug is already in use
                (``code='duplicate_slug'``).
        """
        slug = data.pop("slug", None) or slugify(data.get("name", ""))
        if Brand.objects.filter(slug=slug).exists():
            raise BrandServiceError(
                "duplicate_slug",
                "A brand with this slug already exists.",
                fields={"slug": "Already taken."},
            )
        brand = Brand(slug=slug, **data)
        brand.save()
        return brand

    @classmethod
    @transaction.atomic
    def update(cls, brand: Brand, data: dict[str, Any]) -> Brand:
        """Update an existing :class:`Brand` with the supplied fields.

        Supports changing the ``slug`` (with duplicate check) and a
        fixed list of editable attributes: ``name``, ``description``,
        ``website``, ``is_active``, ``is_featured``, ``display_order``,
        ``logo``, and ``banner``.

        Args:
            brand: The :class:`Brand` instance to update.
            data: Mapping of field names to new values. Unknown fields
                are ignored.

        Returns:
            The updated :class:`Brand` instance.

        Raises:
            BrandServiceError: If a new ``slug`` is provided and
                another brand already uses it
                (``code='duplicate_slug'``).
        """
        if "slug" in data and data["slug"]:
            new_slug = data["slug"]
            if (
                Brand.objects.filter(slug=new_slug)
                .exclude(pk=brand.pk)
                .exists()
            ):
                raise BrandServiceError(
                    "duplicate_slug",
                    "A brand with this slug already exists.",
                    fields={"slug": "Already taken."},
                )
            brand.slug = new_slug

        for field in (
            "name",
            "description",
            "website",
            "is_active",
            "is_featured",
            "display_order",
        ):
            if field in data:
                setattr(brand, field, data[field])

        for field in ("logo", "banner"):
            if field in data:
                setattr(brand, field, data[field])

        brand.save()
        return brand

    @classmethod
    def soft_delete(cls, brand: Brand) -> None:
        """Refuse if any products still reference this brand."""
        # Avoid a hard import on the products app so we don't introduce
        # an import cycle (products → brands → products).
        try:
            from apps.products.models import Product
        except Exception:  # pragma: no cover -- products not migrated yet
            Product = None  # type: ignore[assignment]

        if Product is not None and Product.all_objects.filter(brand=brand).exists():
            raise BrandServiceError(
                "has_products",
                "Re-assign or delete products under this brand before removing it.",
            )
        brand.soft_delete()


# ====================================================================
# BrandAdminService — Module 9 admin brand CRUD
# ====================================================================
class BrandAdminServiceError(Exception):
    """Typed error for admin-brand operations. Views read ``exc.http_status``."""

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


class BrandAdminService:
    """Business-logic for admin brand CRUD (Module 9 §9.4).

    Mirrors :class:`BrandService` but every mutation records an audit
    log entry and refuses to operate on brands still referenced by
    products.
    """

    @staticmethod
    def list_brands(*, search: str = "", is_active: str = "", ordering: str = "created_at"):
        """Return a queryset of :class:`Brand` with optional filters.

        Filters by ``name__icontains`` (case-insensitive) when
        ``search`` is provided, and by ``is_active`` when
        ``is_active`` is one of ``"true"|"1"|"yes"`` or
        ``"false"|"0"|"no"``. ``ordering`` is restricted to an
        allow-list; anything else falls back to ``"created_at"``
        (earliest added brand first — the natural ordering the admin
        UI exposes via the ``is_featured`` toggle for prominence).

        Args:
            search: Substring to match against ``name`` (whitespace
                trimmed).
            is_active: Tri-state string filter. ``"true"``, ``"1"``,
                ``"yes"`` filter to active; ``"false"``, ``"0"``,
                ``"no"`` filter to inactive; any other value is
                ignored.
            ordering: One of the allowed orderings:
                ``created_at``, ``-created_at``, ``name``,
                ``-name``.

        Returns:
            A queryset of :class:`Brand` rows.
        """
        qs = Brand.all_objects.all()
        if search:
            qs = qs.filter(name__icontains=search.strip())
        if is_active in {"true", "1", "yes"}:
            qs = qs.filter(is_active=True)
        elif is_active in {"false", "0", "no"}:
            qs = qs.filter(is_active=False)
        allowed = {"created_at", "-created_at", "name", "-name"}
        if ordering in allowed:
            qs = qs.order_by(ordering)
        else:
            qs = qs.order_by("created_at")
        return qs

    @staticmethod
    def get_brand_by_slug(slug: str) -> Brand:
        """Fetch a single :class:`Brand` by its slug.

        Slug uniqueness is enforced via a *partial* unique constraint
        (active rows only — see migration 0002), which means several
        historical/soft-deleted rows can share a slug. To keep the
        admin UI deterministic we resolve the lookup in priority
        order:

            1. The active row with that slug (the public one).
            2. The most recently soft-deleted row (latest ``updated_at``).

        Args:
            slug: The unique slug of the brand.

        Returns:
            The matching :class:`Brand` instance.

        Raises:
            BrandAdminServiceError: If no brand with ``slug`` exists
                (``code='not_found'``, ``http_status=404``).
        """
        qs = Brand.all_objects.filter(slug=slug)
        if not qs.exists():
            raise BrandAdminServiceError(
                "not_found",
                "Brand not found.",
                fields={"slug": "No brand with that slug."},
                http_status=404,
            )
        # Prefer the active row when one exists — that's what the
        # public storefront is using, so the admin should target the
        # same instance for create/update/delete/restore.
        active = qs.filter(is_active=True).first()
        if active is not None:
            return active
        # Multiple soft-deleted rows can share a slug (the partial
        # unique constraint only covers active rows); pick the most
        # recently mutated one so the user acts on the brand they most
        # recently saw in the list.
        return qs.order_by("-updated_at", "-created_at").first()

    @staticmethod
    @transaction.atomic
    def create(*, actor, data: dict, request=None) -> Brand:
        """Create a :class:`Brand` and audit the action.

        Args:
            actor: The :class:`CustomUser` performing the action.
            data: Validated brand fields. Requires ``name``; ``slug``
                is optional. Other supported keys: ``description``,
                ``website``, ``is_featured``, ``is_active``,
                ``display_order``, ``logo``, ``banner``.
            request: Optional request object forwarded to the audit
                logger for IP/UA capture.

        Returns:
            The newly created :class:`Brand` instance.

        Raises:
            BrandAdminServiceError: If ``name`` is missing/blank
                (``code='validation_error'``) or the supplied ``slug``
                is already in use (``code='slug_taken'``).
        """
        name = (data.get("name") or "").strip()
        if not name:
            raise BrandAdminServiceError(
                "validation_error",
                "Name is required.",
                fields={"name": "This field is required."},
                http_status=400,
            )
        slug = (data.get("slug") or "").strip()
        if slug and Brand.all_objects.filter(slug=slug).exists():
            raise BrandAdminServiceError(
                "slug_taken",
                "Slug already in use.",
                fields={"slug": "Slug already in use."},
                http_status=400,
            )
        # ``display_order`` is auto-managed. If the admin didn't supply
        # a value (or explicitly cleared it by sending ``0``) we
        # append the brand to the end of the active set so it shows
        # up last in the storefront directory. Non-zero values are
        # honored verbatim so the admin can still pin a brand to a
        # specific slot.
        raw_order = data.get("display_order", None)
        if raw_order in (None, "", 0) or int(raw_order or 0) <= 0:
            max_order = (
                Brand.all_objects.filter(is_active=True)
                .aggregate(m=models.Max("display_order"))
                .get("m")
            ) or 0
            computed_order = int(max_order) + 1
        else:
            computed_order = int(raw_order)
        brand = Brand(
            name=name,
            slug=slug,
            description=data.get("description", "") or "",
            website=data.get("website", "") or "",
            is_featured=bool(data.get("is_featured", False)),
            is_active=bool(data.get("is_active", True)),
            display_order=computed_order,
            logo=data.get("logo"),
            banner=data.get("banner"),
        )
        brand.save()
        BrandAdminService._audit(actor, "brand.create", brand, request=request)
        return brand

    @staticmethod
    @transaction.atomic
    def update(*, actor, brand: Brand, data: dict, request=None) -> Brand:
        """Update a :class:`Brand` and audit the action.

        Editable fields: ``name``, ``slug``, ``description``,
        ``website``, ``is_featured``, ``is_active``, ``display_order``,
        ``logo``, ``banner``. A new ``slug`` is rejected if another
        brand already uses it.

        Args:
            actor: The :class:`CustomUser` performing the action.
            brand: The :class:`Brand` instance to update.
            data: Mapping of field names to new values.
            request: Optional request object forwarded to the audit
                logger.

        Returns:
            The updated :class:`Brand` instance.

        Raises:
            BrandAdminServiceError: If the new ``slug`` is already in
                use by another brand (``code='slug_taken'``).
        """
        editable = {
            "name", "slug", "description", "website",
            "is_featured", "is_active", "display_order",
            "logo", "banner",
        }
        if "slug" in data and data["slug"]:
            new_slug = data["slug"].strip()
            if (
                new_slug != brand.slug
                and Brand.all_objects.filter(slug=new_slug).exists()
            ):
                raise BrandAdminServiceError(
                    "slug_taken",
                    "Slug already in use.",
                    fields={"slug": "Slug already in use."},
                    http_status=400,
                )
            brand.slug = new_slug
        for field in editable - {"slug"}:
            if field in data:
                setattr(brand, field, data[field])
        brand.save()
        BrandAdminService._audit(actor, "brand.update", brand, request=request)
        return brand

    @staticmethod
    @transaction.atomic
    def soft_delete(*, actor, brand: Brand, request=None) -> None:
        """Soft-delete a :class:`Brand` and audit the action.

        Refuses when products still reference the brand. A missing
        products app (e.g. before migrations) is silently tolerated.

        Args:
            actor: The :class:`CustomUser` performing the action.
            brand: The :class:`Brand` instance to delete.
            request: Optional request object forwarded to the audit
                logger.

        Raises:
            BrandAdminServiceError: If any products still reference
                this brand (``code='has_products'``,
                ``http_status=400``).
        """
        try:
            from apps.products.models import Product
            if Product.all_objects.filter(brand=brand).exists():
                raise BrandAdminServiceError(
                    "has_products",
                    "Re-assign or delete products under this brand before removing it.",
                    http_status=400,
                )
        except BrandAdminServiceError:
            raise
        except Exception:  # pragma: no cover
            pass
        brand.soft_delete()
        BrandAdminService._audit(actor, "brand.soft_delete", brand, request=request)

    @staticmethod
    @transaction.atomic
    def restore(*, actor, brand: Brand, request=None) -> Brand:
        """Restore a previously soft-deleted :class:`Brand`.

        Re-activates the row and audits the action. No-ops when the
        brand is already active.

        When the brand's slug is now claimed by another *active* row
        (the partial unique constraint allows inactive duplicates) we
        surface a ``slug_conflict`` error instead of crashing on the
        DB-level ``IntegrityError`` so the admin can pick a new slug.

        Args:
            actor: The :class:`CustomUser` performing the action.
            brand: The :class:`Brand` instance to restore.
            request: Optional request object forwarded to the audit
                logger.

        Returns:
            The restored :class:`Brand` instance.
        """
        if brand.is_active:
            return brand
        # Defensive slug-conflict guard. Because slug uniqueness is
        # partial (active rows only), two soft-deleted brands can
        # share a slug with a single active one. If we try to
        # reactivate one of them the partial unique index will reject
        # the write. Detect it up front and emit a typed error so the
        # admin UI can show a useful message.
        if (
            Brand.all_objects
            .filter(slug=brand.slug, is_active=True)
            .exclude(pk=brand.pk)
            .exists()
        ):
            raise BrandAdminServiceError(
                "slug_conflict",
                (
                    "Another active brand already uses this slug. "
                    "Change the slug on the archived brand before "
                    "restoring it (or archive the active one)."
                ),
                fields={"slug": "Slug is in use by another active brand."},
                http_status=409,
            )
        brand.is_active = True
        brand.save(update_fields=["is_active", "updated_at"])
        BrandAdminService._audit(actor, "brand.restore", brand, request=request)
        return brand

    @staticmethod
    @transaction.atomic
    def hard_delete(*, actor, brand: Brand, request=None) -> None:
        """Permanently delete a :class:`Brand` row.

        Unlike :meth:`soft_delete` this removes the database row and
        its associated media files from disk. It is **destructive** —
        the partial unique constraint on ``(slug, is_active=True)``
        still keeps historical archives around, so a hard delete only
        succeeds when no *active* brand is using the slug.

        Safety gates (in order):

        1. Brand must already be archived (``is_active=False``). An
           active storefront row should never be permanently removed;
           archive it first via ``soft_delete`` and confirm in the
           admin UI.
        2. No products reference the brand (same rule as soft_delete).

        Args:
            actor: The :class:`CustomUser` performing the action.
            brand: The :class:`Brand` instance to delete permanently.
            request: Optional request object forwarded to the audit
                logger.

        Raises:
            BrandAdminServiceError: ``code='not_inactive'`` (HTTP 409)
                if the brand is still active, ``code='has_products'``
                (HTTP 400) if products still reference it.
        """
        if brand.is_active:
            raise BrandAdminServiceError(
                "not_inactive",
                "Archive the brand first before deleting it permanently.",
                fields={"is_active": "Brand must be archived before a permanent delete."},
                http_status=409,
            )
        try:
            from apps.products.models import Product
            if Product.all_objects.filter(brand=brand).exists():
                raise BrandAdminServiceError(
                    "has_products",
                    "Re-assign or delete products under this brand before removing it.",
                    http_status=400,
                )
        except BrandAdminServiceError:
            raise
        except Exception:  # pragma: no cover — products app missing
            pass

        # Capture identifiers for the audit entry BEFORE the row goes
        # away. ``all_objects.delete()`` cascades to file fields and
        # removes the row — nothing else should hold references past
        # this point.
        snapshot = {
            "id": str(brand.id),
            "slug": brand.slug,
            "name": brand.name,
        }
        # Drop the underlying ImageFieldFile objects so storage cleanup
        # can run even when the row is removed in the same transaction.
        for field_name in ("logo", "banner"):
            file_obj = getattr(brand, field_name, None)
            if not file_obj:
                continue
            try:
                # ``storage`` is the FileSystemStorage configured in
                # settings; ``delete`` silently no-ops if the file is
                # already gone.
                file_obj.storage.delete(file_obj.name)
            except Exception:  # pragma: no cover — best-effort
                logger.exception(
                    "best-effort logo/banner cleanup failed for %s",
                    snapshot["id"],
                )

        # Audit first while we still have row-level context in memory.
        BrandAdminService._audit(
            actor, "brand.hard_delete", brand, request=request,
        )
        Brand.all_objects.filter(pk=brand.pk).delete()
        logger.info(
            "brand.hard_delete ok brand_id=%s slug=%s actor=%s",
            snapshot["id"],
            snapshot["slug"],
            getattr(actor, "pk", None),
        )

    @staticmethod
    def _audit(actor, action: str, target, *, request=None):
        """Best-effort audit log write (see ``AccountService._audit``).

        Args:
            actor: User performing the action (may be ``None``).
            action: Stable action code, e.g. ``"brand.create"``.
            target: Brand instance being acted upon.
            request: Optional Django request for IP / UA capture.
        """
        try:
            from apps.common.audit import log_action  # type: ignore
        except Exception:  # pragma: no cover
            return
        try:
            log_action(
                actor=actor,
                action=action,
                target=target,
                request=request,
            )
        except Exception:  # pragma: no cover
            logger.exception("audit log failed for %s", action)
