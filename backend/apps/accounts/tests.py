from __future__ import annotations

from datetime import timedelta
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.core.management import CommandError, call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts import session_cookie
from apps.accounts.models import CustomUser, UserRole, VendorProfile, VendorStatus
from apps.common.models import AuditLog
from apps.common.security import (
    LoginRateThrottle,
    OTPSendRateThrottle,
    RegisterRateThrottle,
)
from apps.common.testing import API, PASSWORD, ApiTestCase, pdf

AUTH = f"{API}/auth"
NEW_PASSWORD = "An0ther!pw1"


class CustomerAccountTests(ApiTestCase):
    def login(self, user, password=PASSWORD, role="customer"):
        return self.anonymous.post(
            f"{AUTH}/login/", {"email": user.email, "password": password, "role": role},
        )

    def refresh(self, token):
        return self.anonymous.post(f"{AUTH}/token/refresh/", {"refresh": token})

    def test_sign_up_needs_a_confirmed_email(self):
        with self.emails():
            self.ok(self.anonymous.post(f"{AUTH}/register/customer/", {
                "email": "new@example.com", "password": PASSWORD, "confirm_password": PASSWORD,
                "full_name": "New Person", "phone": "01712345678",
                "date_of_birth": "1995-01-01", "accept_terms": True,
            }), 201)
        user = CustomUser.objects.get(email="new@example.com")
        self.fails(self.login(user), 403, "email_not_verified")
        self.fails(self.anonymous.post(
            f"{AUTH}/verify-email/", {"email": user.email, "code": "000000"},
        ), 400)
        self.ok(self.anonymous.post(
            f"{AUTH}/verify-email/", {"email": user.email, "code": self.last_code()},
        ))
        self.ok(self.login(user))

    def test_signing_up_again_cannot_take_over_an_account(self):
        admin = self.make_admin()
        self.fails(self.anonymous.post(f"{AUTH}/register/customer/", {
            "email": admin.email, "password": NEW_PASSWORD, "confirm_password": NEW_PASSWORD,
            "full_name": "Intruder", "phone": "01712345678",
            "date_of_birth": "1995-01-01", "accept_terms": True,
        }), 400)
        admin.refresh_from_db()
        self.assertTrue(admin.check_password(PASSWORD))

    def test_login_refuses_the_wrong_role_and_suspended_users(self):
        user = self.make_user()
        self.fails(self.login(user, role="vendor"), 403, "role_mismatch")
        self.fails(self.login(user, password="wrong"), 401)
        CustomUser.objects.filter(pk=user.pk).update(is_active=False)
        self.fails(self.login(user), 401, "account_disabled")

    def test_repeated_wrong_passwords_lock_the_account(self):
        user = self.make_user()
        for _ in range(6):
            self.login(user, password="wrong")
        self.fails(self.login(user), 423, "account_locked")

    def test_the_lock_opens_after_a_while(self):
        user = self.make_user()
        for _ in range(5):
            self.fails(self.login(user, "wrong"), 401)
        self.assertNotEqual(self.login(user).status_code, 200)
        CustomUser.objects.filter(pk=user.pk).update(
            last_failed_login=timezone.now() - timedelta(minutes=16),
        )
        self.ok(self.login(user))

    def test_rate_limits(self):
        someone, other = self.make_user(), self.make_user()
        with patch.object(LoginRateThrottle, "rate", "2/hour", create=True):
            for _ in range(2):
                self.fails(self.login(someone, "wrong"), 401)
            self.fails(self.login(someone), 429)
            self.ok(self.login(other))  # counted per account
        for throttle, path in (
            (RegisterRateThrottle, "register/customer"), (OTPSendRateThrottle, "resend-otp"),
        ):
            with self.subTest(path), patch.object(throttle, "rate", "1/hour", create=True):
                body = {"email": "x@example.com"}
                self.assertNotEqual(
                    self.anonymous.post(f"{AUTH}/{path}/", body).status_code, 429,
                )
                self.fails(self.anonymous.post(f"{AUTH}/{path}/", body), 429)

    def test_refresh_tokens_work_once(self):
        first = self.ok(self.login(self.make_user()))["refresh"]
        second = self.ok(self.refresh(first))["refresh"]
        self.assertNotEqual(first, second)
        cache.clear()  # half a minute later
        self.fails(self.refresh(first), 401)

    def test_a_lost_reply_does_not_sign_anybody_out(self):
        first = self.ok(self.login(self.make_user()))["refresh"]
        self.ok(self.refresh(first))  # never arrived
        second = self.ok(self.refresh(first))["refresh"]
        self.ok(self.anonymous.post(f"{AUTH}/logout/", {"refresh": second}))
        self.fails(self.refresh(first), 401)

    def test_logout_ends_the_session(self):
        token = self.ok(self.login(self.make_user()))["refresh"]
        self.ok(self.anonymous.post(f"{AUTH}/logout/", {"refresh": token}))
        self.fails(self.refresh(token), 401)
        # Signing out twice, or without a session, is fine too.
        self.ok(self.anonymous.post(f"{AUTH}/logout/", {"refresh": token}))
        self.ok(self.anonymous.post(f"{AUTH}/logout/"))

    def test_changing_the_password_signs_other_devices_out(self):
        user = self.make_user()
        other_device = self.ok(self.login(user))["refresh"]
        fresh = self.ok(self.client_for(user).post(f"{AUTH}/change-password/", {
            "current_password": PASSWORD, "new_password": NEW_PASSWORD,
            "confirm_new_password": NEW_PASSWORD,
        }))["refresh"]
        self.fails(self.refresh(other_device), 401)
        self.ok(self.refresh(fresh))

    def test_password_reset(self):
        user = self.make_user()
        with self.emails():
            self.ok(self.anonymous.post(f"{AUTH}/password/reset/", {"email": user.email}))
            # Same answer for an unknown address, so accounts can't be probed.
            self.ok(self.anonymous.post(f"{AUTH}/password/reset/", {"email": "no@example.com"}))
        self.assertEqual(len(mail.outbox), 1)
        body = {
            "email": user.email, "code": "000000",
            "new_password": NEW_PASSWORD, "confirm_new_password": NEW_PASSWORD,
        }
        self.fails(self.anonymous.post(f"{AUTH}/password/reset/confirm/", body), 400)
        body["code"] = self.last_code()
        self.ok(self.anonymous.post(f"{AUTH}/password/reset/confirm/", body))
        self.fails(self.login(user), 401)
        self.ok(self.login(user, NEW_PASSWORD))


class SessionCookieTests(ApiTestCase):
    """Browsers hold the refresh token in a cookie that scripts can't read."""

    def setUp(self):
        super().setUp()
        self.user = self.make_user()
        self.browser = APIClient()
        self.login = self.browser.post(
            f"{AUTH}/login/", {"email": self.user.email, "password": PASSWORD, "role": "customer"},
        )
        self.cookie = self.login.cookies[session_cookie.NAME]

    def refresh(self, client=None, **extra):
        return (client or self.browser).post(f"{AUTH}/token/refresh/", **extra)

    def test_scripts_and_other_sites_cannot_use_it(self):
        self.assertEqual(self.cookie.value, self.ok(self.login)["refresh"])
        self.assertTrue(self.cookie["httponly"])
        self.assertEqual(self.cookie["samesite"], "Strict")
        self.assertEqual(self.cookie["path"], f"{AUTH}/")
        with self.settings(SESSION_COOKIE_SECURE=True):
            self.assertTrue(self.refresh().cookies[session_cookie.NAME]["secure"])

    def test_refreshing_never_shows_the_new_token(self):
        reply = self.refresh()
        self.assertEqual(set(self.ok(reply)), {"access", "user"})
        self.assertNotEqual(reply.cookies[session_cookie.NAME].value, self.cookie.value)
        self.ok(self.refresh())  # with the new cookie

    def test_a_token_from_the_body_is_answered_in_the_body(self):
        reply = self.refresh(APIClient(), data={"refresh": self.cookie.value})
        self.assertIn("refresh", self.ok(reply))
        self.assertNotIn(session_cookie.NAME, reply.cookies)

    def test_logging_out_ends_the_session_and_removes_the_cookie(self):
        reply = self.browser.post(f"{AUTH}/logout/")
        self.assertEqual(reply.cookies[session_cookie.NAME].value, "")
        self.fails(self.refresh(), 400, "missing_token")
        self.fails(self.refresh(data={"refresh": self.cookie.value}), 401)

    def test_a_useless_cookie_is_removed(self):
        CustomUser.objects.filter(pk=self.user.pk).update(is_active=False)
        reply = self.refresh()
        self.fails(reply, 401, "invalid_token")
        self.assertEqual(reply.cookies[session_cookie.NAME].value, "")

    def test_changing_the_password_replaces_it(self):
        self.browser.credentials(HTTP_AUTHORIZATION=f"Bearer {self.ok(self.login)['access']}")
        reply = self.browser.post(f"{AUTH}/change-password/", {
            "current_password": PASSWORD, "new_password": NEW_PASSWORD,
            "confirm_new_password": NEW_PASSWORD,
        })
        self.ok(reply)
        self.browser.credentials()
        self.ok(self.refresh())

    def test_forms_on_other_sites_cannot_sign_anybody_in(self):
        body = {"email": self.user.email, "password": PASSWORD, "role": "customer"}
        self.fails(APIClient().post(f"{AUTH}/login/", body, format="multipart"), 415)
        self.fails(self.refresh(data={}, format="multipart"), 415)


class VendorAccountTests(ApiTestCase):
    def test_application_from_sign_up_to_public_store(self):
        self.ok(self.anonymous.post(f"{AUTH}/register/vendor/", {
            "email": "shop@example.com", "password": PASSWORD, "confirm_password": PASSWORD,
            "owner_name": "Shop Owner", "phone": "01812345678",
            "business_name": "Shop Ltd", "store_name": "The Shop",
            "trade_license_number": "TL-1", "nid_number": "1234567890",
            "business_address": '{"street": "1 Road", "city": "Dhaka", "district": "Dhaka"}',
            "trade_license_doc": pdf(), "nid_doc": pdf(), "accept_vendor_terms": "true",
        }, format="multipart"), 201)
        vendor = VendorProfile.objects.get(user__email="shop@example.com")
        login = self.ok(self.anonymous.post(f"{AUTH}/login/", {
            "email": "shop@example.com", "password": PASSWORD, "role": "vendor",
        }))
        self.assertEqual(login["user"]["vendor_status"], VendorStatus.PENDING)

        shop, admin = self.client_for(vendor.user), self.client_for(self.make_admin())
        store_url = f"{API}/vendors/{vendor.store_slug}/"
        self.fails(shop.get(f"{API}/vendor/products/"), 403)
        self.fails(self.anonymous.get(store_url), 404)

        with self.emails():
            self.ok(admin.patch(
                f"{API}/admin/vendors/{vendor.pk}/reject/", {"reason": "Licence is unreadable"},
            ))
        self.assertIn("unreadable", mail.outbox[-1].body)
        shop = self.client_for(CustomUser.objects.get(pk=vendor.user_id))
        self.ok(shop.patch(
            f"{AUTH}/vendor/documents/", {"trade_license_doc": pdf()}, format="multipart",
        ))
        with self.emails():
            self.ok(admin.patch(f"{API}/admin/vendors/{vendor.pk}/approve/"))
        shop = self.client_for(CustomUser.objects.get(pk=vendor.user_id))
        self.ok(shop.get(f"{API}/vendor/products/"))
        self.make_product(vendor=vendor, total_sold=3)
        self.make_product(vendor=vendor, total_sold=4)
        profile = self.ok(shop.get(f"{AUTH}/profile/"))
        self.assertEqual(profile["units_sold"], 7)
        self.assertEqual(profile["total_reviews"], 0)
        self.ok(self.anonymous.get(store_url))

    def test_an_admin_can_ask_for_more_information(self):
        admin = self.client_for(self.make_admin())
        vendor = self.make_vendor(status=VendorStatus.PENDING)
        self.make_vendor()
        url = f"{API}/admin/vendors/"
        waiting = [row["store_name"] for row in self.rows(admin.get(f"{url}pending/"))]
        self.assertEqual(waiting, [vendor.store_name])
        self.assertEqual(self.ok(admin.get(f"{url}{vendor.pk}/"))["store_name"], vendor.store_name)
        self.fails(admin.patch(f"{url}{vendor.pk}/request-info/", {"message": " "}), 400)
        with self.emails():
            self.ok(admin.patch(
                f"{url}{vendor.pk}/request-info/", {"message": "Please send page two"},
            ))
        self.assertIn("page two", mail.outbox[-1].body)
        vendor.refresh_from_db()
        self.assertEqual(vendor.status, VendorStatus.INFO_REQUESTED)
        self.ok(admin.patch(f"{url}{vendor.pk}/approve/"))
        self.fails(admin.patch(f"{url}{vendor.pk}/request-info/", {"message": "More"}), 400)
        self.fails(admin.get(f"{url}0/"), 404)

    def test_documents_must_be_pictures_or_pdfs(self):
        script = pdf("licence.pdf")
        script.file.seek(0)
        script.file.write(b"<html><script>alert(1)</script></html>")
        script.seek(0)
        vendor = self.make_vendor(status=VendorStatus.REJECTED)
        self.fails(self.client_for(vendor.user).patch(
            f"{AUTH}/vendor/documents/", {"nid_doc": script}, format="multipart",
        ), 400)


class UserAdministrationTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.boss = self.make_user(UserRole.ADMIN, is_staff=True, is_superuser=True)
        self.helper = self.make_admin()
        self.user = self.make_user()

    def act(self, by, target, action, status=200, **body):
        path = "" if action == "delete" else f"{action}/"
        client, url = self.client_for(by), f"{API}/admin/users/{target.pk}/{path}"
        method = client.delete if action.endswith("delete") else client.patch
        reply = method(url, body, format="json")
        if CustomUser.all_objects.filter(pk=target.pk).exists():
            target.refresh_from_db()
        return self.ok(reply) if status == 200 else self.fails(reply, status)

    def test_suspending_ends_every_session(self):
        login = self.ok(self.anonymous.post(f"{AUTH}/login/", {
            "email": self.user.email, "password": PASSWORD, "role": "customer",
        }))
        self.act(self.helper, self.user, "suspend", reason="Fraud")
        self.assertFalse(self.user.is_active)
        self.fails(self.anonymous.post(f"{AUTH}/token/refresh/", {"refresh": login["refresh"]}), 401)
        browser = APIClient()
        browser.credentials(HTTP_AUTHORIZATION=f"Bearer {login['access']}")
        self.fails(browser.get(f"{AUTH}/profile/"), 401)
        self.act(self.helper, self.user, "activate")
        self.assertTrue(self.user.is_active)
        self.assertEqual(
            list(AuditLog.objects.order_by("timestamp").values_list("action", flat=True)),
            ["user.suspend", "user.activate"],
        )

    def test_nobody_acts_on_themselves_and_only_a_superuser_on_admins(self):
        for action in ("suspend", "delete", "hard-delete"):
            with self.subTest(action):
                self.act(self.boss, self.boss, action, 403)
                self.act(self.helper, self.boss, action, 403)
        self.assertTrue(self.boss.is_active)
        self.act(self.boss, self.helper, "suspend")
        self.assertFalse(self.helper.is_active)

    def test_only_a_superuser_makes_admins(self):
        self.act(self.helper, self.user, "change-role", 403, role="admin")
        self.assertEqual(self.user.role, UserRole.CUSTOMER)
        self.act(self.boss, self.user, "change-role", role="admin")
        self.assertEqual((self.user.role, self.user.is_staff), (UserRole.ADMIN, True))
        # Going back takes the rights away again.
        self.act(self.boss, self.user, "change-role", role="vendor")
        self.assertEqual((self.user.is_staff, self.user.is_superuser), (False, False))
        self.assertEqual(self.user.vendor_profile.status, VendorStatus.INFO_REQUESTED)
        self.act(self.boss, self.user, "change-role", 400, role="king")

    def test_unlocking_a_locked_account(self):
        for _ in range(12):
            self.anonymous.post(f"{AUTH}/login/", {
                "email": self.user.email, "password": "wrong", "role": "customer",
            })
        body = {"email": self.user.email, "password": PASSWORD, "role": "customer"}
        self.assertNotEqual(self.anonymous.post(f"{AUTH}/login/", body).status_code, 200)
        locked = self.rows(self.client_for(self.helper).get(f"{API}/admin/users/?status=locked"))
        self.assertEqual([row["email"] for row in locked], [self.user.email])
        self.act(self.helper, self.user, "unlock")
        self.ok(self.anonymous.post(f"{AUTH}/login/", body))

    def test_an_account_with_orders_is_kept(self):
        self.make_delivered_item(self.user, self.make_product())
        self.act(self.helper, self.user, "delete")
        self.assertFalse(self.user.is_active)
        error = self.act(self.boss, self.user, "hard-delete", 409)
        self.assertEqual([row["model"] for row in error["fields"]["blockers"]], ["Order"])
        empty = self.make_user()
        self.act(self.boss, empty, "hard-delete")
        self.assertFalse(CustomUser.all_objects.filter(pk=empty.pk).exists())

    def test_customers_have_no_access(self):
        self.act(self.user, self.helper, "suspend", 403)
        self.fails(self.client_for(self.user).get(f"{API}/admin/users/"), 403)
        nobody = "00000000-0000-0000-0000-000000000000"
        url = f"{API}/admin/users/{nobody}/suspend/"
        self.fails(self.client_for(self.helper).patch(url), 404)


class SeedDataTests(ApiTestCase):
    @override_settings(DEBUG=True)
    def test_seeding_twice_adds_nothing(self):
        from apps.accounts.management.commands.seed_data import PRODUCTS
        from apps.orders.models import Order
        from apps.products.models import Product
        from apps.reviews.models import Review

        with open("/dev/null", "w") as quiet:
            call_command("seed_data", stdout=quiet)
            before = (Order.objects.count(), Review.objects.count(), CustomUser.objects.count())
            call_command("seed_data", stdout=quiet)
        after = (Order.objects.count(), Review.objects.count(), CustomUser.objects.count())
        self.assertEqual(before, after)
        self.assertEqual(Product.objects.count(), len(PRODUCTS))
        self.ok(self.anonymous.post(f"{AUTH}/login/", {
            "email": "customer1@pccraft.com", "password": "Customer@12345", "role": "customer",
        }))

    @override_settings(DEBUG=False)
    def test_known_passwords_stay_out_of_production(self):
        with self.assertRaises(CommandError):
            call_command("seed_data")
