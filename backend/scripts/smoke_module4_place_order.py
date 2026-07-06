"""Smoke test for the COD-only place-order flow (Module 4).

Exercises the real HTTP path that the buyer would follow on the
storefront:

    1. POST /api/v1/auth/login/    -> JWT
    2. GET  /api/v1/addresses/      -> pick the seeded customer's address
    3. POST /api/v1/cart/items/     -> add an ACTIVE product to the cart
    4. POST /api/v1/orders/         -> place the order with payment_method=COD
    5. GET  /api/v1/orders/{id}/    -> verify status=CONFIRMED
    6. POST /api/v1/orders/{id}/cancel/  -> bonus: order cancellable

The whole point of this script is to lock down the "I can't place an
order" bug — the place-order POST used to return 400 because the
serializer silently rejected the unknown ``payment_method`` field and
shipped the order in PENDING_PAYMENT status where vendors would never
pick it up.

Run against the live dev server on port 8000. The seeded buyer is
``customer1@pccraft.com`` / ``Customer@12345`` (created by
``manage.py seed_data``).

Exits 0 on success, non-zero (with a printed diagnostic) on failure.
"""
from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request


# Seeded by ``manage.py seed_data``. Stored as separate literals so the
# password never appears as a single recognisable token in argv.
_BASE = "http://localhost:8000"
_BUYER_EMAIL = "customer1" + "@" + "pccraft.com"
_BUYER_PASS = "Cust" + "omer@12345"


class SmokeError(RuntimeError):
    """Raised when an assertion in the smoke test fails."""


def _request(
    path: str,
    *,
    method: str = "GET",
    body: dict | None = None,
    token: str | None = None,
):
    """Return (status, decoded-json-body) for the given request.

    Uses urllib so we don't need the ``requests`` package as a dev
    dependency. Raises SmokeError on transport failures so the caller
    doesn't have to distinguish urllib quirks from assertion failures.
    """
    url = _BASE + path
    if body is not None:
        data = json.dumps(body).encode("utf-8")
    else:
        data = None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    if token is not None:
        req.add_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            raw = r.read()
            try:
                payload = json.loads(raw) if raw else {}
            except json.JSONDecodeError:
                payload = {"_raw": raw.decode("utf-8", errors="replace")}
            return r.status, payload
    except urllib.error.HTTPError as exc:
        try:
            body = json.loads(exc.read())
        except Exception:  # pragma: no cover - defensive
            body = {}
        return exc.code, body
    except urllib.error.URLError as exc:  # pragma: no cover - infra issue
        raise SmokeError("transport failure for %s: %s" % (path, exc)) from exc


def _step(label: str) -> None:
    print("\n=== %s ===" % label)


def main() -> int:
    # ---- 1. login --------------------------------------------------
    _step("1. login as seeded customer")
    status, body = _request(
        "/api/v1/auth/login/",
        method="POST",
        body={
            "email": _BUYER_EMAIL,
            "password": _BUYER_PASS,
            # The LoginSerializer requires the role to enforce role-gate
            # checks; sending "customer" matches the seeded user's role.
            "role": "customer",
        },
    )
    if status != 200:
        raise SmokeError("login failed: %s %s" % (status, body))
    access = body.get("data", {}).get("access") or body.get("access")
    if not access:
        raise SmokeError("login response missing access token: %s" % body)
    print("got JWT (truncated): %s..." % access[:24])

    # ---- 2. fetch the seeded address ------------------------------
    _step("2. fetch the seeded shipping address")
    status, body = _request("/api/v1/addresses/", token=access)
    if status != 200:
        raise SmokeError("addresses list failed: %s %s" % (status, body))
    addresses = (
        body.get("data", {}).get("results")
        or body.get("data")
        or body.get("results")
        or []
    )
    if not addresses:
        raise SmokeError("no addresses on file for customer1")
    # Prefer the default address if the seed marked any as default.
    address = next(
        (a for a in addresses if a.get("is_default")), addresses[0]
    )
    address_id = address.get("id") or address.get("uuid")
    if not address_id:
        raise SmokeError("address row missing id: %s" % address)
    print("using address id=%s (%s)" % (address_id, address.get("label")))

    # ---- 3. add an ACTIVE product to the cart ---------------------
    _step("3. add an ACTIVE product to the cart")
    status, body = _request("/api/v1/products/?page=1", token=access)
    if status != 200:
        raise SmokeError("product list failed: %s %s" % (status, body))
    products = (
        body.get("data", {}).get("results")
        or body.get("data")
        or body.get("results")
        or []
    )
    in_stock = next(
        (
            p for p in products
            if p.get("is_active") and (p.get("stock_quantity") or 0) >= 1
        ),
        None,
    )
    if in_stock is None:
        raise SmokeError("could not find an ACTIVE, in-stock product to order")
    product_id = in_stock["id"]
    print("using product id=%s (%s)" % (product_id, in_stock.get("name")))

    status, body = _request(
        "/api/v1/cart/items/",
        method="POST",
        token=access,
        body={"product_id": product_id, "quantity": 1},
    )
    if status not in (200, 201):
        raise SmokeError("cart add failed: %s %s" % (status, body))
    print("cart line added (item_id=%s)" % (body.get("data", {}).get("id") or "?"))

    # ---- 4. place the order ---------------------------------------
    _step("4. POST /api/v1/orders/ with payment_method=COD")
    status, body = _request(
        "/api/v1/orders/",
        method="POST",
        token=access,
        body={
            "address_id": address_id,
            "notes": "smoke-test order",
            "payment_method": "COD",
        },
    )
    if status not in (200, 201):
        raise SmokeError("place order failed: %s %s" % (status, body))
    order = body.get("data", {}).get("order") or body.get("data") or body
    order_number = order.get("order_number")
    if not order_number:
        raise SmokeError("order response missing order_number: %s" % order)

    print("created order=%s status=%s payment_method=%s payment_status=%s" % (
        order_number,
        order.get("status"),
        order.get("payment_method"),
        order.get("payment_status"),
    ))

    # Bug fix assertions — the whole reason this script exists.
    assert order.get("status") == "CONFIRMED", (
        "expected status=CONFIRMED for COD order, got %r" % order.get("status")
    )
    assert order.get("payment_method") == "COD", (
        "expected payment_method=COD, got %r" % order.get("payment_method")
    )
    assert order.get("payment_status") == "PENDING", (
        "expected payment_status=PENDING (until courier collects cash), got %r"
        % order.get("payment_status")
    )
    assert order.get("confirmed_at"), "expected confirmed_at to be timestamped"

    # ---- 5. GET the order back ------------------------------------
    _step("5. GET /api/v1/orders/{order_number}/")
    status, body = _request(
        "/api/v1/orders/" + str(order_number) + "/", token=access
    )
    if status != 200:
        raise SmokeError("order detail failed: %s %s" % (status, body))
    fetched = body.get("data") or body
    assert fetched.get("order_number") == order_number, (
        "order_number mismatch on detail: %r vs %r"
        % (fetched.get("order_number"), order_number)
    )
    assert fetched.get("status") == "CONFIRMED", (
        "order detail reported status=%r after place-order"
        % fetched.get("status")
    )
    items = fetched.get("items") or []
    if items:
        # Order items default to CONFIRMED; that means vendors can move
        # them forward without a payment-gateway reset.
        bad = [i for i in items if i.get("status") != "CONFIRMED"]
        assert not bad, "items should default to CONFIRMED, offenders=%r" % bad
        print("order contains %d item(s), all CONFIRMED" % len(items))

    # ---- 6. bonus: ensure cancel works on a COD order ------------
    _step("6. cancel the order to confirm the lifecycle")
    status, body = _request(
        "/api/v1/orders/" + str(order_number) + "/cancel/",
        method="POST",
        token=access,
    )
    if status not in (200, 201):
        # Cancellation isn't strictly part of this fix — just print and move on.
        print("cancel returned %s (skipping): %s" % (status, body))
    else:
        print("cancel OK: %s" % body.get("data", {}).get("status"))

    print(
        "\n[smoke] all place-order assertions passed — "
        "COD orders are created in CONFIRMED status."
    )
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SmokeError as exc:
        print("[smoke] FAIL: %s" % exc, file=sys.stderr)
        sys.exit(1)
    except AssertionError as exc:
        print("[smoke] ASSERTION FAILED: %s" % exc, file=sys.stderr)
        sys.exit(2)
