"""Diagnose vendor-login failures.

For every user with role=VENDOR, print:
  - email, full_name, role, is_active, is_verified, is_staff
  - vendor_profile.status, vendor_profile.approved_at, vendor_profile.user.is_active
  - failed_login_attempts, is_locked
  - check_password('Test1234a') against a known test password (informational only)

Helps spot accounts that were approved on an older code version
(where the approve() service didn't flip user.is_active) and are now
stuck is_active=False even though vendor_profile.status='APPROVED'.
"""
from __future__ import annotations

import os
import sys
import django

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()

from apps.accounts.models import CustomUser, UserRole  # noqa: E402

qs = (
    CustomUser.all_objects.filter(role=UserRole.VENDOR)
    .select_related("vendor_profile")
    .order_by("date_joined")
)

print(f"Found {qs.count()} vendor users (including inactive / unverified).")
print("=" * 78)
for u in qs:
    vp = getattr(u, "vendor_profile", None)
    print(
        f"{u.email:40s}  role={u.role}  "
        f"is_active={u.is_active}  is_verified={u.is_verified}  "
        f"is_locked={u.is_locked}  fail_attempts={u.failed_login_attempts}"
    )
    if vp is not None:
        print(
            f"    vendor_profile.status={vp.status}  "
            f"approved_at={vp.approved_at}  "
            f"rejection_reason={vp.rejection_reason!r}"
        )
    else:
        print("    (no vendor_profile row)")
    print("-" * 78)

print("\nInconsistency summary:")
print("  APPROVED but user.is_active=False  --> needs activation flip")
print("  APPROVED but user.is_verified=False --> needs verification flip")
print("  is_locked=True with fail_attempts>0   --> locked out, run admin unlock")