"""Service layer for the categories app.

Views call only these helpers — no business logic in views, per the
project-wide coding standards.
"""
from __future__ import annotations

import logging
from typing import Any

from django.db import transaction
from django.db.models import Count, Q

from apps.categories.models import Category
from apps.common.audit import log_action
from apps.common.files import delete_files_on_commit

logger = logging.getLogger(__name__)


def nesting_problem(category: Category, parent: Category | None) -> str:
    """Say why ``parent`` can't hold ``category``, or return ``""``.

    The tree is two levels deep: a parent can't have a parent itself, and a
    category with children can't be moved under another one.
    """
    if parent is None:
        return ""
    if parent.pk == category.pk:
        return "A category cannot be its own parent."
    if parent.parent_id is not None:
        return "Categories may only be nested one level deep."
    if Category.all_objects.filter(parent=category).exists():
        return "Move this category's own children away first."
    return ""


def category_tree(request=None) -> list[dict[str, Any]]:
    """The categories on sale as nested dicts, the way admins ordered them.

    Each top-level entry is::

        {
            "id": ..., "name": ..., "slug": ...,
            "icon": ..., "image": ..., "description": ...,
            "display_order": ..., "is_active": ..., "product_count": ...,
            "children": [<same shape>, ...],
        }
    """
    from apps.products.models import Product  # products imports categories

    rows = list(Category.objects.order_by("display_order", "name"))
    counts = dict(
        Product.objects.public()
        .order_by()
        .values("category_id")
        .annotate(n=Count("pk"))
        .values_list("category_id", "n")
    )
    by_parent: dict[Any, list[Category]] = {}
    for row in rows:
        by_parent.setdefault(row.parent_id, []).append(row)

    def url(file) -> str | None:
        if not file:
            return None
        return request.build_absolute_uri(file.url) if request else file.url

    def _serialize(node: Category) -> dict[str, Any]:
        children = [_serialize(c) for c in by_parent.get(node.id, [])]
        return {
            "id": str(node.id),
            "name": node.name,
            "slug": node.slug,
            "description": node.description or "",
            "icon": url(node.icon),
            "image": url(node.image),
            "display_order": node.display_order,
            "is_active": node.is_active,
            "spec_template": node.spec_template or [],
            # Browsing a parent also shows its children's products.
            "product_count": counts.get(node.id, 0)
            + sum(c["product_count"] for c in children),
            "children": children,
        }

    return [_serialize(c) for c in by_parent.get(None, [])]


# ====================================================================
# CategoryAdminService — Module 9 admin category CRUD
# ====================================================================
class CategoryAdminServiceError(Exception):
    """Typed error for admin-category operations. Views read ``exc.http_status``."""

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


class CategoryAdminService:
    """Business-logic for admin category CRUD (Module 9 §9.4).

    * Every action writes an audit-log entry.
    * A category with children can't be deleted (``has_children``): the
      admin moves or deletes them first.
    * The admin tree shows inactive rows too.
    """

    @staticmethod
    def list_categories(*, search: str = "", is_active: str = "", parent: str = "", ordering: str = "display_order"):
        """Return a queryset of :class:`Category` with optional filters.

        Filters by name or slug (case-insensitive) when
        ``search`` is provided, by ``is_active`` when ``is_active``
        is one of ``"true"|"1"|"yes"`` or ``"false"|"0"|"no"``, and
        by the parent category's slug when ``parent`` is given.
        ``ordering`` is restricted to an allow-list; anything else
        falls back to ``("display_order", "name")``.

        Args:
            search: Substring to match against ``name`` (whitespace
                trimmed).
            is_active: Tri-state string filter. ``"true"``, ``"1"``,
                ``"yes"`` filter to active; ``"false"``, ``"0"``,
                ``"no"`` filter to inactive; any other value is
                ignored.
            parent: Optional parent category slug to filter by.
            ordering: One of the allowed orderings: ``display_order``,
                ``-display_order``, ``name``, ``-name``,
                ``created_at``, ``-created_at``.

        Returns:
            A queryset of :class:`Category` rows.
        """
        qs = Category.all_objects.select_related("parent").annotate(
            product_count=Count("products"),
        )
        if search:
            term = search.strip()
            qs = qs.filter(Q(name__icontains=term) | Q(slug__icontains=term))
        if is_active in {"true", "1", "yes"}:
            qs = qs.filter(is_active=True)
        elif is_active in {"false", "0", "no"}:
            qs = qs.filter(is_active=False)
        if parent:
            qs = qs.filter(parent__slug=parent)
        allowed = {"display_order", "-display_order", "name", "-name",
                   "created_at", "-created_at"}
        if ordering in allowed:
            qs = qs.order_by(ordering)
        else:
            qs = qs.order_by("display_order", "name")
        return qs

    @staticmethod
    def get_category_by_slug(slug: str) -> Category:
        """Fetch one category by slug, deleted ones included.

        Only active slugs are unique. When deleted rows share the slug, the
        active row wins, then the one changed last.

        Raises:
            CategoryAdminServiceError: ``not_found`` (HTTP 404).
        """
        category = (
            Category.all_objects
            .select_related("parent")
            .filter(slug=slug)
            .order_by("-is_active", "-updated_at")
            .first()
        )
        if category is None:
            raise CategoryAdminServiceError(
                "not_found",
                "Category not found.",
                fields={"slug": "No category with that slug."},
                http_status=404,
            )
        return category

    @staticmethod
    def tree(*, include_inactive: bool = True):
        """Return a nested list of categories for the admin tree page.

        Output shape::

            [
              {
                "id": ..., "slug": ..., "name": ..., "is_active": ...,
                "children": [
                    {"id": ..., "slug": ..., "name": ..., "is_active": ...},
                    ...
                ],
              },
              ...
            ]
        """
        qs = Category.all_objects.select_related("parent").order_by(
            "display_order", "name",
        )
        if not include_inactive:
            qs = qs.filter(is_active=True)

        by_parent: dict = {}
        for cat in qs:
            key = cat.parent_id or "_root"
            by_parent.setdefault(key, []).append(cat)

        def _node(cat: Category) -> dict:
            return {
                "id": str(cat.id),
                "slug": cat.slug,
                "name": cat.name,
                "is_active": cat.is_active,
                "display_order": cat.display_order,
                "parent": cat.parent_id and str(cat.parent_id),
                "children": [
                    _node(child) for child in by_parent.get(cat.id, [])
                ],
            }

        return [_node(root) for root in by_parent.get("_root", [])]

    @staticmethod
    @transaction.atomic
    def create(*, actor, data: dict, request=None) -> Category:
        """Create a :class:`Category` and audit the action.

        Enforces a single-level nesting: a category whose
        ``parent`` is itself a child of another category is
        rejected with ``code='too_deep'``.

        Args:
            actor: The :class:`CustomUser` performing the action.
            data: Validated category fields. Requires ``name``;
                ``slug`` is optional. Other supported keys:
                ``description``, ``display_order``, ``is_active``,
                ``spec_template``, ``parent``, ``icon``, ``image``.
            request: Optional request object forwarded to the audit
                logger for IP/UA capture.

        Returns:
            The newly created :class:`Category` instance.

        Raises:
            CategoryAdminServiceError: If ``name`` is missing/blank
                (``code='validation_error'``), the supplied ``slug``
                is already in use (``code='slug_taken'``), or the
                new category would exceed the one-level nesting
                limit (``code='too_deep'``).
        """
        name = (data.get("name") or "").strip()
        if not name:
            raise CategoryAdminServiceError(
                "validation_error",
                "Name is required.",
                fields={"name": "This field is required."},
                http_status=400,
            )
        slug = (data.get("slug") or "").strip()
        if slug and Category.all_objects.filter(slug=slug).exists():
            raise CategoryAdminServiceError(
                "slug_taken",
                "Slug already in use.",
                fields={"slug": "Slug already in use."},
                http_status=400,
            )
        parent = data.get("parent")
        if parent is not None and parent.parent_id is not None:
            raise CategoryAdminServiceError(
                "too_deep",
                "Categories may only be nested one level deep.",
                fields={"parent": "Categories may only be nested one level deep."},
                http_status=400,
            )
        category = Category(
            name=name,
            slug=slug,
            description=data.get("description", "") or "",
            display_order=int(data.get("display_order") or 0),
            is_active=bool(data.get("is_active", True)),
            spec_template=data.get("spec_template") or [],
            parent=parent,
            icon=data.get("icon"),
            image=data.get("image"),
        )
        category.save()
        CategoryAdminService._audit(actor, "category.create", category, request=request)
        return category

    @staticmethod
    @transaction.atomic
    def update(*, actor, category: Category, data: dict, request=None) -> Category:
        """Update a :class:`Category` and audit the action.

        Editable fields: ``name``, ``slug``, ``description``,
        ``display_order``, ``is_active``, ``spec_template``,
        ``parent``, ``icon``, ``image``. Enforces single-level
        nesting on the new parent and refuses self-parenting.

        Args:
            actor: The :class:`CustomUser` performing the action.
            category: The :class:`Category` instance to update.
            data: Mapping of field names to new values.
            request: Optional request object forwarded to the audit
                logger.

        Returns:
            The updated :class:`Category` instance.

        Raises:
            CategoryAdminServiceError: If the new ``slug`` is
                already in use by another category
                (``code='slug_taken'``), the new parent is the
                category itself (``code='self_parent'``), or the
                nesting would exceed one level
                (``code='too_deep'``).
        """
        editable = {
            "name", "slug", "description", "display_order",
            "is_active", "spec_template", "parent", "icon", "image",
        }
        if "slug" in data and data["slug"]:
            new_slug = data["slug"].strip()
            if (
                new_slug != category.slug
                and Category.all_objects.filter(slug=new_slug).exists()
            ):
                raise CategoryAdminServiceError(
                    "slug_taken",
                    "Slug already in use.",
                    fields={"slug": "Slug already in use."},
                    http_status=400,
                )
            category.slug = new_slug
        if "parent" in data:
            new_parent = data["parent"]
            problem = nesting_problem(category, new_parent)
            if problem:
                raise CategoryAdminServiceError(
                    "invalid_parent", problem, fields={"parent": problem},
                )
            category.parent = new_parent
        for field in editable - {"slug", "parent"}:
            if field in data:
                setattr(category, field, data[field])
        CategoryAdminService._refuse_active_slug_clash(category)
        category.save()
        CategoryAdminService._audit(actor, "category.update", category, request=request)
        return category

    @staticmethod
    @transaction.atomic
    def soft_delete(*, actor, category: Category, request=None) -> None:
        """Soft-delete a :class:`Category` and audit the action.

        Refuses to delete a category that still has any children;
        the admin must re-parent or remove them first.

        Args:
            actor: The :class:`CustomUser` performing the action.
            category: The :class:`Category` instance to delete.
            request: Optional request object forwarded to the audit
                logger.

        Raises:
            CategoryAdminServiceError: If the category still has
                children (``code='has_children'``,
                ``http_status=400``).
        """
        if Category.all_objects.filter(parent=category).exists():
            raise CategoryAdminServiceError(
                "has_children",
                "Remove or re-parent child categories before deleting this one.",
                http_status=400,
            )
        category.soft_delete()
        CategoryAdminService._audit(actor, "category.soft_delete", category, request=request)

    @staticmethod
    @transaction.atomic
    def hard_delete(*, actor, category: Category, request=None) -> None:
        """Permanently delete a :class:`Category` row.

        Unlike :meth:`soft_delete` this removes the database row and
        its associated media files from disk. It is **destructive** —
        the partial unique constraint on ``(slug,) WHEN is_active``
        (yes — the constraint is conditional on the active flag, see
        :class:`Category.Meta.constraints`) still keeps historical
        archives around, so a hard delete only succeeds when no
        *active* category is using the slug. Any soft-deleted rows
        sharing the slug are removed as part of ``delete()``.

        Safety gates (in order):

        1. Category must already be archived (``is_active=False``). An
           active storefront row should never be permanently removed;
           archive it first via ``soft_delete``.
        2. No child categories may reference it (same rule as
           ``soft_delete`` — re-parent first).
        3. No products may reference it (the ``Product.category`` FK
           uses ``on_delete=PROTECT`` so the DB would otherwise
           raise ``ProtectedError``).

        Args:
            actor: The :class:`CustomUser` performing the action.
            category: The :class:`Category` instance to delete
                permanently.
            request: Optional request object forwarded to the audit
                logger.

        Raises:
            CategoryAdminServiceError: ``code='not_inactive'``
                (HTTP 409) if the category is still active,
                ``code='has_children'`` (HTTP 400) if children still
                reference it, ``code='has_products'`` (HTTP 400) if
                products still reference it.
        """
        if category.is_active:
            raise CategoryAdminServiceError(
                "not_inactive",
                "Archive the category first before deleting it permanently.",
                fields={"is_active": "Category must be archived before a permanent delete."},
                http_status=409,
            )
        if Category.all_objects.filter(parent=category).exists():
            raise CategoryAdminServiceError(
                "has_children",
                "Remove or re-parent child categories before deleting this one.",
                http_status=400,
            )
        from apps.products.models import Product  # products imports this app

        if Product.all_objects.filter(category=category).exists():
            raise CategoryAdminServiceError(
                "has_products",
                "Re-assign or delete products under this category before removing it.",
                http_status=400,
            )

        # Capture identifiers for the audit entry BEFORE the row goes
        # away. ``all_objects.delete()`` cascades to file fields and
        # removes the row — nothing else should hold references past
        # this point.
        snapshot = {
            "id": str(category.id),
            "slug": category.slug,
            "name": category.name,
        }
        delete_files_on_commit((category.icon, category.image))

        # Audit first while we still have row-level context in memory.
        CategoryAdminService._audit(
            actor, "category.hard_delete", category, request=request,
        )
        Category.all_objects.filter(pk=category.pk).delete()
        logger.info(
            "category.hard_delete ok category_id=%s slug=%s actor=%s",
            snapshot["id"],
            snapshot["slug"],
            getattr(actor, "pk", None),
        )

    @staticmethod
    @transaction.atomic
    def restore(*, actor, category: Category, request=None) -> Category:
        """Restore a previously soft-deleted :class:`Category`.

        Re-activates the row and audits the action. No-ops when
        the category is already active.

        Args:
            actor: The :class:`CustomUser` performing the action.
            category: The :class:`Category` instance to restore.
            request: Optional request object forwarded to the audit
                logger.

        Returns:
            The restored :class:`Category` instance.
        """
        if category.is_active:
            return category
        category.is_active = True
        CategoryAdminService._refuse_active_slug_clash(category)
        category.save(update_fields=["is_active", "updated_at"])
        CategoryAdminService._audit(actor, "category.restore", category, request=request)
        return category

    @staticmethod
    def _refuse_active_slug_clash(category: Category) -> None:
        if (
            category.is_active
            and Category.objects.filter(slug=category.slug).exclude(pk=category.pk).exists()
        ):
            raise CategoryAdminServiceError(
                "slug_conflict",
                "Another active category already uses this slug. Change one of them first.",
                fields={"slug": "Slug is in use by another active category."},
                http_status=409,
            )

    @staticmethod
    def _audit(actor, action: str, target, *, request=None):
        log_action(actor=actor, action=action, target=target, request=request)
