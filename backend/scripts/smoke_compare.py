"""Smoke test for the storefront product-comparison endpoint.

Covers:
    GET /api/v1/products/compare/?ids=<slug>,<slug>...

Run against the live dev server on port 8000. Picks any category that
has at least 3 ACTIVE products and uses the first 3 slugs. Verifies:

    * Happy path → 200 with `products`, `common_rows`, `spec_rows`,
      `field_groups` and ordered columns.
    * 1 item → 400 `validation_error`.
    * 5 items → 400 with the max-items message.
    * Bad slug → 404 `not_found`.

Exits 0 on success, non-zero (with a printed diagnostic) on failure.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict


def _fetch(path: str) -> tuple[int, dict]:
    url = "http://localhost:8000" + path
    req = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as exc:  # noqa: PERF203
        try:
            body = json.loads(exc.read())
        except Exception:  # pragma: no cover - defensive
            body = {}
        return exc.code, body


def _pick_three_slugs() -> list[str]:
    """Walk the public catalog until we find a category with 3+ products."""
    page = 1
    while True:
        _, body = _fetch(f"/api/v1/products/?page={page}")
        data = body.get("data", [])
        items = data if isinstance(data, list) else data.get("results", [])
        if not items:
            break
        by_cat: dict[str, list[str]] = defaultdict(list)
        for p in items:
            cat = p.get("category")
            slug = cat.get("slug") if isinstance(cat, dict) else None
            if slug:
                by_cat[slug].append(p["slug"])
        for slugs in by_cat.values():
            if len(slugs) >= 3:
                return slugs[:3]
        if not isinstance(data, list):
            page += 1
            continue
        break
    raise SystemExit("Could not find a category with 3+ ACTIVE products in the catalog.")


def main() -> int:
    slugs = _pick_three_slugs()
    print(f"[smoke] using slugs={slugs}")

    # --- happy path ----------------------------------------------------
    status, body = _fetch(f"/api/v1/products/compare/?ids={','.join(slugs)}")
    assert status == 200, f"happy path expected 200, got {status}: {body}"
    payload = body["data"]
    assert len(payload["products"]) == 3, payload
    returned_slugs = [p["slug"] for p in payload["products"]]
    assert returned_slugs == slugs, (
        f"order not preserved: sent {slugs}, got {returned_slugs}"
    )
    assert payload["common_rows"], "common_rows should not be empty"
    assert payload["spec_rows"], "spec_rows should not be empty"
    assert payload["field_groups"], "field_groups should not be empty"
    print(f"[smoke] happy path OK — {len(payload['common_rows'])} common rows, "
          f"{len(payload['spec_rows'])} spec rows")

    # --- 1 item → 400 --------------------------------------------------
    status, body = _fetch(f"/api/v1/products/compare/?ids={slugs[0]}")
    assert status == 400, f"1-item expected 400, got {status}: {body}"
    assert body["error"]["code"] == "validation_error"
    print("[smoke] single-item rejection OK")

    # --- 5 items → 400 -------------------------------------------------
    status, body = _fetch(
        f"/api/v1/products/compare/?ids={','.join(slugs + ['fake-slug-x', 'fake-slug-y'])}"
    )
    assert status == 400, f"5-item expected 400, got {status}: {body}"
    assert "4" in body["error"]["message"], body
    print(f"[smoke] max-items rejection OK — {body['error']['message']!r}")

    # --- bad slug → 404 ------------------------------------------------
    status, body = _fetch(
        f"/api/v1/products/compare/?ids={slugs[0]},this-slug-does-not-exist"
    )
    assert status == 404, f"bad-slug expected 404, got {status}: {body}"
    assert body["error"]["code"] == "not_found"
    print("[smoke] bad-slug rejection OK")

    print("[smoke] all compare assertions passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
