from __future__ import annotations

from pathlib import Path

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.common.models import AuditLog
from apps.common.testing import API, ApiTestCase, png
from apps.reviews.models import Review, ReviewImage

BODY = {
    "rating": 4,
    "title": "Solid part",
    "body": "Works well in my build, quiet and cool after a month.",
}


class ReviewTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.product = self.make_product()
        self.url = f"{API}/products/{self.product.slug}/reviews/"
        self.author = self.make_user()
        self.customer = self.client_for(self.author)
        self.vendor = self.client_for(self.product.vendor.user)
        self.admin = self.client_for(self.make_admin())
        self.make_delivered_item(self.author, self.product)

    def create(self, **extra) -> str:
        fmt = "multipart" if "images" in extra else "json"
        data = self.ok(self.customer.post(self.url, {**BODY, **extra}, format=fmt), 201)
        return f"{API}/reviews/{data['id']}/"

    def assertRating(self, average, count):
        self.product.refresh_from_db()
        self.assertEqual(
            (float(self.product.average_rating), self.product.review_count), (average, count),
        )

    # -- writing ----------------------------------------------------------
    def test_only_buyers_who_received_the_product_may_review(self):
        stranger = self.client_for(self.make_user())
        self.fails(self.anonymous.post(self.url, BODY), 401)
        self.fails(self.vendor.post(self.url, BODY), 403)
        self.fails(stranger.post(self.url, BODY), 403, "not_eligible")
        can = self.ok(stranger.get(f"{API}/reviews/can-review/?product={self.product.slug}"))
        self.assertFalse(can["can_review"])

    def test_one_review_per_product(self):
        self.create()
        self.assertTrue(Review.objects.get().is_verified_purchase)
        self.fails(self.customer.post(self.url, BODY), 409, "duplicate_review")
        self.assertRating(4.0, 1)

    def test_input_is_checked(self):
        for bad in ({"rating": 6}, {"rating": 0}, {"title": "Hi"}, {"body": "Short"}):
            self.fails(self.customer.post(self.url, {**BODY, **bad}), 400, "validation_error")
        self.fails(self.customer.get(f"{self.url}?rating=abc"), 400)

    def test_pictures_are_checked_and_limited(self):
        fake = SimpleUploadedFile("a.png", b"<svg onload=alert(1)>", "image/png")
        for images in ([fake], [png() for _ in range(5)]):
            self.fails(self.customer.post(
                self.url, {**BODY, "images": images}, format="multipart",
            ), 400)
        self.assertEqual(Review.objects.count(), 0)

    def test_the_author_may_edit_the_words_but_not_the_rating(self):
        url = self.create()
        self.ok(self.customer.patch(url, {"title": "Very solid part"}))
        self.fails(self.customer.patch(url, {"rating": 1}), 400, "rating_immutable")
        self.fails(self.admin.patch(url, {"title": "Not my words"}), 403)

    def test_replaced_pictures_are_deleted_from_storage(self):
        url = self.create(images=[png(), png()])
        files = [Path(settings.MEDIA_ROOT, image.image.name) for image in ReviewImage.objects.all()]
        self.assertTrue(all(file.exists() for file in files))
        self.ok(self.customer.patch(url, {"title": "Pictures stay put"}))
        self.assertEqual(ReviewImage.objects.count(), 2)
        with self.captureOnCommitCallbacks(execute=True):
            self.ok(self.customer.patch(url, {"images": []}, format="json"))
        self.assertFalse(any(file.exists() for file in files))

    def test_deleting_updates_the_rating(self):
        url = self.create()
        self.fails(self.vendor.delete(url), 403)
        self.ok(self.customer.delete(url))
        self.assertRating(0.0, 0)

    def test_a_deleted_review_can_be_written_again(self):
        self.ok(self.customer.delete(self.create()))
        self.create(rating=2)
        self.assertRating(2.0, 1)

    # -- reading ----------------------------------------------------------
    def test_breakdown(self):
        self.create()
        data = self.ok(self.anonymous.get(
            f"{API}/products/{self.product.slug}/rating-breakdown/",
        ))
        self.assertEqual((data["total"], data["average"], data["breakdown"]["4"]), (1, 4.0, 1))

    def test_unknown_product_and_review(self):
        self.fails(self.anonymous.get(f"{API}/products/nope/reviews/"), 404)
        self.fails(self.anonymous.get(
            f"{API}/reviews/00000000-0000-0000-0000-000000000000/",
        ), 404)

    def test_helpful_votes_toggle(self):
        url = self.create()
        voter = self.client_for(self.make_user())
        self.assertEqual(self.ok(voter.post(f"{url}helpful/")), {"helpful": True, "count": 1})
        self.assertTrue(self.rows(voter.get(self.url))[0]["is_helpful_by_me"])
        self.assertFalse(self.rows(self.customer.get(self.url))[0]["is_helpful_by_me"])
        self.assertEqual(self.ok(voter.post(f"{url}helpful/")), {"helpful": False, "count": 0})

    # -- vendors and admins -------------------------------------------------
    def test_vendor_reply(self):
        self.create()
        reply = f"{API}/vendor/reviews/{Review.objects.get().pk}/reply/"
        self.fails(self.vendor.post(reply, {"reply_text": "Thanks"}), 400)
        self.ok(self.vendor.post(reply, {"reply_text": "Thank you for the kind words."}))
        other = self.client_for(self.make_vendor().user)
        self.fails(other.post(reply, {"reply_text": "Buy from my store instead."}), 403)
        row = self.rows(self.vendor.get(f"{API}/vendor/reviews/?replied=true"))[0]
        self.assertEqual(row["product"]["slug"], self.product.slug)

    def test_admins_search_by_store(self):
        self.create()
        search = f"{API}/admin/reviews/?search="
        self.assertEqual(len(self.rows(self.admin.get(search + self.product.vendor.store_name))), 1)
        self.assertEqual(self.rows(self.admin.get(search + "another store")), [])

    def test_hidden_reviews_leave_the_page_and_the_rating(self):
        url = self.create()
        admin_url = f"{API}/admin/reviews/{Review.objects.get().pk}"
        self.fails(self.customer.patch(f"{admin_url}/hide/"), 403)
        self.assertTrue(self.ok(self.admin.patch(f"{admin_url}/hide/"))["is_hidden"])
        self.assertRating(0.0, 0)
        self.assertEqual(self.rows(self.anonymous.get(self.url)), [])
        self.fails(self.anonymous.get(url), 404)
        self.ok(self.customer.get(url))
        self.ok(self.admin.patch(f"{admin_url}/moderate/", {"is_hidden": False}))
        self.assertRating(4.0, 1)
        self.assertEqual(
            sorted(AuditLog.objects.values_list("action", flat=True)),
            ["review.hide", "review.restore"],
        )
