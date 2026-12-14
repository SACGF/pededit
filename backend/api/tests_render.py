"""The render API (#38, api/render.py): SVG of a stored pedigree, of a
read-only link's data, of PED or JSON posted, and PED import.

`RealRendererTests` run the Node program built by `npm -w frontend run build`
(or `build:render`; `npm run check` builds it first) and are skipped when
node or the script is missing. The rest put a small Python program in node's
place, so access rules, limits and failures are tested without Node.
"""

import json
import re
import shutil
import sys
import tempfile
import textwrap
from pathlib import Path

from django.conf import settings
from django.contrib.auth.models import User
from django.core.cache import caches
from django.test import override_settings
from rest_framework.test import APITestCase

from .models import Pedigree, PublishedImage
from .tests import _num_proxies, _rates

DOC = Path(__file__).resolve().parents[2] / "docs" / "pedigree-json-format.md"

NAME = "Wilhelmina Featherstonehaugh"
DATA = {
    "individuals": [
        {"id": "i1", "sex": "male", "affected": False, "sibOrder": 0, "name": "Bartholomew"},
        {"id": "i2", "sex": "female", "affected": False, "sibOrder": 0, "name": NAME},
        {"id": "i3", "sex": "female", "affected": True, "sibOrder": 0, "proband": True},
    ],
    "partnerships": [{"id": "p1", "individual1": "i1", "individual2": "i2"}],
    "parentOf": {"p1": ["i3"]},
    "canvasSettings": {"nodesMoveable": False, "snapToGrid": False, "snapGridSize": 5, "notation": "nsgc2022"},
}

TWO_FAMILIES = "F1 a 0 0 1 1\nF1 b 0 0 2 1\nF1 c a b 1 2\nF2 x 0 0 1 1\nF2 y 0 0 2 2\nF2 z x y 2 1\n"

# A stand-in for node: argv is [--max-old-space-size=N, script, mode, options].
FAKE_NODE = textwrap.dedent(f"""\
    #!{sys.executable}
    import json, os, sys, time
    behaviour = open(os.path.join(os.path.dirname(__file__), "behaviour")).read().strip()
    mode, options = sys.argv[3], sys.argv[4]
    stdin = sys.stdin.read()
    if behaviour == "sleep":
        time.sleep(30)
    if behaviour == "crash":
        sys.stderr.write("TypeError: cannot read " + stdin)
        sys.exit(1)
    if behaviour == "refuse":
        print(json.dumps({{"error": "The PED file has errors.", "issues": [{{"code": "X", "message": "Line 1"}}]}}))
        sys.exit(3)
    if mode == "ped-json":
        family = {json.dumps(DATA)!r}
        print(json.dumps({{"pedigrees": [{{"family": "F1", "pedigree": json.loads(family)}},
                                         {{"family": "F2", "pedigree": json.loads(family)}}], "warnings": []}}))
    else:
        sys.stdout.write('<svg xmlns="http://www.w3.org/2000/svg" data-mode="' + mode + '"></svg>')
""")


class FakeRendererCase(APITestCase):
    CLIENT = {"HTTP_X_FORWARDED_FOR": "203.0.113.5", "HTTP_X_FORWARDED_PROTO": "https"}

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.dir = Path(tempfile.mkdtemp())
        cls.node = cls.dir / "node"
        cls.node.write_text(FAKE_NODE)
        cls.node.chmod(0o755)
        cls.script = cls.dir / "render.mjs"
        cls.script.write_text("")
        cls.fake = override_settings(RENDER_NODE=str(cls.node), RENDER_SCRIPT=str(cls.script))
        cls.fake.enable()

    @classmethod
    def tearDownClass(cls):
        cls.fake.disable()
        shutil.rmtree(cls.dir)
        super().tearDownClass()

    def setUp(self):
        self.behave("ok")
        caches["throttle"].clear()
        self.owner = User.objects.create_user("owner@example.com", email="owner@example.com")
        self.other = User.objects.create_user("other@example.com", email="other@example.com")

    def behave(self, behaviour):
        (self.dir / "behaviour").write_text(behaviour)

    def stored(self, owner=None):
        return Pedigree.objects.create(owner=owner, title="T", data=DATA).pk


class StoredSvgAccessTests(FakeRendererCase):
    """GET /api/pedigrees/{id}/svg/ answers exactly as GET /api/pedigrees/{id}/ does."""

    def test_anonymous_pedigree_is_drawn_for_anyone_with_the_link(self):
        pid = self.stored()
        for user in (None, self.other):
            self.client.force_authenticate(user)
            resp = self.client.get(f"/api/pedigrees/{pid}/svg/")
            self.assertEqual(resp.status_code, 200)
            self.assertEqual(resp["Content-Type"], "image/svg+xml; charset=utf-8")
            self.assertIn(b'data-mode="stored-svg"', resp.content)
            self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/").status_code, 200)

    def test_owned_pedigree_is_drawn_for_anyone_with_the_link(self):
        pid = self.stored(self.owner)
        for user in (None, self.other, self.owner):
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/svg/").status_code, 200)
            self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/").status_code, 200)

    def test_unknown_id_is_404_and_only_get_is_allowed(self):
        self.assertEqual(self.client.get("/api/pedigrees/00000000-0000-4000-8000-000000000000/svg/").status_code, 404)
        pid = self.stored()
        self.assertEqual(self.client.post(f"/api/pedigrees/{pid}/svg/").status_code, 405)

    def test_revalidated_by_etag_and_never_kept_by_a_shared_cache(self):
        pid = self.stored()
        resp = self.client.get(f"/api/pedigrees/{pid}/svg/")
        self.assertEqual(resp["Cache-Control"], "private, no-cache")
        etag = resp["ETag"]
        # Unchanged: no render at all.
        self.behave("crash")
        self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/svg/", HTTP_IF_NONE_MATCH=etag).status_code, 304)
        # Another option or an edit is another figure.
        self.behave("ok")
        resp = self.client.get(f"/api/pedigrees/{pid}/svg/?compact=1", HTTP_IF_NONE_MATCH=etag)
        self.assertEqual(resp.status_code, 200)
        self.client.patch(f"/api/pedigrees/{pid}/", {"title": "Renamed"}, format="json")
        self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/svg/", HTTP_IF_NONE_MATCH=etag).status_code, 200)

    def test_an_image_accept_header_still_gets_the_figure_and_errors_as_json(self):
        pid = self.stored()
        resp = self.client.get(f"/api/pedigrees/{pid}/svg/", HTTP_ACCEPT="image/svg+xml")
        self.assertEqual(resp.status_code, 200)
        resp = self.client.get(f"/api/pedigrees/{pid}/svg/?keyPosition=middle", HTTP_ACCEPT="image/svg+xml")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("keyPosition", resp.json())

    def test_svg_answers_cannot_run_scripts(self):
        resp = self.client.get(f"/api/pedigrees/{self.stored()}/svg/")
        self.assertEqual(resp["X-Content-Type-Options"], "nosniff")
        self.assertIn("default-src 'none'", resp["Content-Security-Policy"])


class RenderEndpointTests(FakeRendererCase):
    def test_modes_by_method_and_content_type(self):
        resp = self.client.get("/api/pedigrees/render-svg/?data=abc")
        self.assertIn(b"data-svg", resp.content)
        self.assertEqual(resp["Cache-Control"], "public, max-age=86400")
        resp = self.client.post("/api/pedigrees/render-svg/", "1 1 0 0 1 1\n", content_type="text/plain")
        self.assertIn(b"ped-svg", resp.content)
        self.assertEqual(resp["Cache-Control"], "no-store")
        resp = self.client.post("/api/pedigrees/render-svg/", json.dumps(DATA), content_type="application/json")
        self.assertIn(b"json-svg", resp.content)

    def test_missing_data_and_bad_options_are_400(self):
        self.assertEqual(self.client.get("/api/pedigrees/render-svg/").status_code, 400)
        self.assertEqual(self.client.get("/api/pedigrees/render-svg/?data=abc&deidentify=maybe").status_code, 400)
        self.assertEqual(self.client.get("/api/pedigrees/render-svg/?data=abc&deidentified=maybe").status_code, 400)
        self.assertEqual(self.client.get("/api/pedigrees/render-svg/?data=abc&uShape=maybe").status_code, 400)
        self.assertEqual(self.client.get("/api/pedigrees/render-svg/?data=abc&uShapePartners=maybe").status_code, 400)

    def test_refused_input_is_400_with_the_reasons(self):
        self.behave("refuse")
        resp = self.client.post("/api/pedigrees/render-svg/", "x", content_type="text/plain")
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.json()["detail"], "The PED file has errors.")
        self.assertEqual(resp.json()["issues"][0]["code"], "X")

    @override_settings(RENDER_MAX_INPUT_BYTES=20)
    def test_input_over_the_cap_is_413_before_rendering(self):
        self.behave("crash")
        big = "1 1 0 0 1 1\n" * 2
        self.assertEqual(self.client.post("/api/pedigrees/render-svg/", big, content_type="text/plain").status_code, 413)
        self.assertEqual(self.client.post("/api/pedigrees/from-ped/", big, content_type="text/plain").status_code, 413)
        self.assertEqual(self.client.get("/api/pedigrees/render-svg/?data=" + "A" * 21).status_code, 413)
        self.assertEqual(Pedigree.objects.count(), 0)

    @override_settings(RENDER_TIMEOUT_SECONDS=0.5)
    def test_a_render_that_runs_too_long_is_killed_and_504(self):
        self.behave("sleep")
        with self.assertLogs("api.render", "WARNING"):
            resp = self.client.get("/api/pedigrees/render-svg/?data=abc")
        self.assertEqual(resp.status_code, 504)

    def test_no_renderer_is_503(self):
        with override_settings(RENDER_SCRIPT=str(self.dir / "missing.mjs")):
            with self.assertLogs("api.render", "WARNING"):
                resp = self.client.get("/api/pedigrees/render-svg/?data=abc")
            self.assertEqual(resp.status_code, 503)
            self.assertEqual(resp.json()["detail"], "Rendering is not available on this server.")
        with override_settings(RENDER_NODE=str(self.dir / "no-such-node")):
            with self.assertLogs("api.render", "WARNING"):
                self.assertEqual(self.client.post("/api/pedigrees/from-ped/", "x", content_type="text/plain").status_code, 503)
        # The rest of the API does not need it.
        with override_settings(RENDER_SCRIPT=str(self.dir / "missing.mjs")):
            self.assertEqual(self.client.post("/api/pedigrees/", {"data": DATA}, format="json").status_code, 201)

    def test_a_crash_is_500_and_logs_no_pedigree_content(self):
        self.behave("crash")
        with self.assertLogs("api.render", "ERROR") as logs:
            resp = self.client.post("/api/pedigrees/render-svg/", NAME, content_type="text/plain")
        self.assertEqual(resp.status_code, 500)
        self.assertNotIn(NAME, resp.content.decode())
        self.assertNotIn("Wilhelmina", "\n".join(logs.output))


class RenderCorsTests(FakeRendererCase):
    """render-svg answers any site's page, so the docs' snippet works from
    anywhere; the rest of the API keeps to `cors_allowed_origins`."""

    ORIGIN = "https://clinic.example.org"

    def test_any_origin_may_post_to_render_svg(self):
        preflight = self.client.options(
            "/api/pedigrees/render-svg/",
            HTTP_ORIGIN=self.ORIGIN,
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="content-type",
        )
        self.assertEqual(preflight.status_code, 200)
        self.assertEqual(preflight["Access-Control-Allow-Origin"], self.ORIGIN)
        self.assertIn("POST", preflight["Access-Control-Allow-Methods"])
        self.assertIn("content-type", preflight["Access-Control-Allow-Headers"])
        resp = self.client.post(
            "/api/pedigrees/render-svg/", json.dumps(DATA), content_type="application/json", HTTP_ORIGIN=self.ORIGIN,
        )
        self.assertEqual(resp["Access-Control-Allow-Origin"], self.ORIGIN)
        self.assertNotIn("Access-Control-Allow-Credentials", resp)
        # An error is readable too, so the page can say what went wrong.
        resp = self.client.get("/api/pedigrees/render-svg/", HTTP_ORIGIN=self.ORIGIN)
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp["Access-Control-Allow-Origin"], self.ORIGIN)

    def test_the_rest_of_the_api_keeps_its_origins(self):
        for path in ("/api/pedigrees/", "/api/pedigrees/from-ped/", f"/api/pedigrees/{self.stored()}/svg/"):
            resp = self.client.options(path, HTTP_ORIGIN=self.ORIGIN, HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST")
            self.assertNotIn("Access-Control-Allow-Origin", resp, path)


class PublishedImageTests(FakeRendererCase):
    """Published images (#280): signed in, on a pedigree of theirs or of no one, one per user per pedigree (#285)."""

    def publish(self, pid, **fields):
        body = {"pedigree": DATA, "format": "svg", "identifiedConsent": True, **fields}
        return self.client.put(f"/api/pedigrees/{pid}/image/", body, format="json")

    def test_signed_in_on_a_pedigree_of_theirs_or_of_no_one(self):
        anonymous = self.stored()
        self.assertEqual(self.publish(anonymous).status_code, 401)
        theirs = self.stored(self.other)
        self.client.force_authenticate(self.owner)
        resp = self.publish(theirs)
        self.assertEqual(resp.status_code, 403)
        self.assertIn("saved to", resp.json()["detail"])
        self.assertEqual(self.client.get(f"/api/pedigrees/{theirs}/image/").status_code, 403)
        self.assertFalse(PublishedImage.objects.exists())

    def test_each_user_has_their_own_image_of_an_anonymous_pedigree(self):
        pid = self.stored()
        self.client.force_authenticate(self.owner)
        mine = self.publish(pid)
        self.assertEqual(mine.status_code, 201, mine.content)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/image/").status_code, 404, "not the first user's")
        theirs = self.publish(pid)
        self.assertEqual(theirs.status_code, 201)
        self.assertNotEqual(theirs.json()["url"], mine.json()["url"])
        self.assertEqual(
            sorted(PublishedImage.objects.values_list("owner__username", flat=True)),
            sorted([self.owner.username, self.other.username]),
        )
        # Unpublishing takes only their own.
        self.assertEqual(self.client.delete(f"/api/pedigrees/{pid}/image/").status_code, 204)
        self.assertEqual(list(PublishedImage.objects.values_list("owner", flat=True)), [self.owner.id])
        # Saved to an account, the pedigree is published by that account only;
        # an image another user published before can still be seen and taken down.
        self.client.force_authenticate(self.other)
        self.publish(pid)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post(f"/api/pedigrees/{pid}/own/").status_code, 200)
        self.assertEqual(self.publish(pid).status_code, 200)
        self.client.force_authenticate(self.other)
        self.assertEqual(self.publish(pid).status_code, 403)
        self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/image/").status_code, 200)
        self.assertEqual(self.client.delete(f"/api/pedigrees/{pid}/image/").status_code, 204)

    def test_publish_serve_update_and_unpublish(self):
        pid = self.stored(self.owner)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/image/").status_code, 404)
        resp = self.publish(pid, compact=True, title="Smith family")
        self.assertEqual(resp.status_code, 201, resp.content)
        url = resp.json()["url"]
        self.assertRegex(url, r"^http://testserver/api/images/[A-Za-z0-9_-]{22}\.svg$")
        self.assertEqual(resp.json()["options"], {"compact": True})
        self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/image/").json()["url"], url)
        # Anyone with the link, signed in or not.
        self.client.force_authenticate(None)
        served = self.client.get(url)
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served["Content-Type"], "image/svg+xml; charset=utf-8")
        self.assertEqual(served["Cache-Control"], "public, max-age=300")
        self.assertIn("default-src 'none'", served["Content-Security-Policy"])
        self.assertEqual(served["X-Robots-Tag"], "noindex")
        self.assertIn(b'data-mode="json-svg"', served.content)
        self.assertEqual(self.client.get(url.replace(".svg", ".png")).status_code, 404)
        # Publishing again redraws it at the same link; a PNG changes only the extension.
        self.client.force_authenticate(self.owner)
        again = self.publish(pid, format="png", dpi=150)
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.json()["url"], url.replace(".svg", ".png"))
        self.assertEqual(PublishedImage.objects.count(), 1)
        self.assertEqual(self.client.delete(f"/api/pedigrees/{pid}/image/").status_code, 204)
        self.assertEqual(self.client.get(url.replace(".svg", ".png")).status_code, 404)

    def test_the_u_shape_options_are_kept_where_they_differ_from_the_defaults(self):
        pid = self.stored(self.owner)
        self.client.force_authenticate(self.owner)
        resp = self.publish(pid, uShape=True, uShapePartners=False, compact=False)
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(resp.json()["options"], {"uShape": True, "uShapePartners": False})
        resp = self.publish(pid, uShape=True, uShapePartners=True)
        self.assertEqual(resp.json()["options"], {"uShape": True})

    def test_names_need_de_identification_or_consent(self):
        pid = self.stored(self.owner)
        self.client.force_authenticate(self.owner)
        resp = self.publish(pid, identifiedConsent=False)
        self.assertEqual(resp.status_code, 400)
        self.assertIn("identifiedConsent", resp.json())
        self.assertFalse(PublishedImage.objects.exists())
        self.assertEqual(self.publish(pid, identifiedConsent=False, deidentified=True).status_code, 201)
        self.assertEqual(self.publish(pid).status_code, 200, "identified, with consent")

    def test_bad_requests(self):
        pid = self.stored(self.owner)
        self.client.force_authenticate(self.owner)
        for fields in ({"format": "pdf"}, {"format": "png", "dpi": 72}, {"compact": "yes"}, {"uShape": "yes"}, {"uShapePartners": 0}, {"keyPosition": "middle"}, {"pedigree": "x"}, {"identifiedConsent": "yes"}):
            self.assertEqual(self.publish(pid, **fields).status_code, 400, fields)
        self.behave("refuse")
        self.assertEqual(self.publish(pid).status_code, 400)
        self.assertFalse(PublishedImage.objects.exists())

    def test_limits(self):
        self.client.force_authenticate(self.owner)
        first, second = self.stored(self.owner), self.stored(self.owner)
        with override_settings(PUBLISHED_IMAGES_PER_USER=1):
            self.assertEqual(self.publish(first).status_code, 201)
            self.assertEqual(self.publish(first).status_code, 200, "updating is not a new image")
            resp = self.publish(second)
            self.assertEqual(resp.status_code, 403)
            self.assertIn("Unpublish one first", resp.json()["detail"])
        with override_settings(PUBLISHED_IMAGE_MAX_BYTES=10):
            self.assertEqual(self.publish(second).status_code, 413)

    def test_deleting_the_pedigree_or_the_account_deletes_the_image(self):
        self.client.force_authenticate(self.owner)
        first, second = self.stored(self.owner), self.stored(self.owner)
        self.publish(first)
        self.publish(second)
        self.client.delete(f"/api/pedigrees/{first}/")
        self.assertEqual(PublishedImage.objects.count(), 1)
        self.client.delete("/api/auth/me/")
        self.assertFalse(PublishedImage.objects.exists())


class FromPedTests(FakeRendererCase):
    """POST /api/pedigrees/from-ped/ follows create's rules."""

    def test_anonymous_without_a_token_owned_with_one(self):
        resp = self.client.post("/api/pedigrees/from-ped/?title=Clinic", "x", content_type="text/plain")
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual([r["title"] for r in resp.json()], ["Clinic (F1)", "Clinic (F2)"])
        self.assertEqual([r["family"] for r in resp.json()], ["F1", "F2"])
        for r in resp.json():
            self.assertIsNone(Pedigree.objects.get(pk=r["id"]).owner)
            # Stored as the editor's own create stores it, and opened by the same link.
            self.assertEqual(self.client.get(f"/api/pedigrees/{r['id']}/").json()["data"], DATA)
        self.client.force_authenticate(self.owner)
        resp = self.client.post("/api/pedigrees/from-ped/", "x", content_type="text/plain")
        self.assertEqual({Pedigree.objects.get(pk=r["id"]).owner for r in resp.json()}, {self.owner})
        self.assertEqual(resp.json()[0]["title"], "Imported pedigree (F1)")

    def test_refused_ped_creates_nothing(self):
        self.behave("refuse")
        self.assertEqual(self.client.post("/api/pedigrees/from-ped/", "x", content_type="text/plain").status_code, 400)
        self.assertEqual(Pedigree.objects.count(), 0)

    def test_a_family_the_serializers_refuse_creates_nothing(self):
        from unittest import mock

        with mock.patch("api.views.PedigreeSerializer.is_valid", side_effect=[True, False]), \
                mock.patch("api.views.PedigreeSerializer.errors", new_callable=mock.PropertyMock, return_value={"data": ["bad"]}):
            resp = self.client.post("/api/pedigrees/from-ped/", "x", content_type="text/plain")
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(Pedigree.objects.count(), 0)


@_num_proxies(1)
class RenderThrottleTests(FakeRendererCase):
    @_rates(render="2/min")
    def test_every_render_endpoint_is_limited_per_address(self):
        pid = self.stored()
        calls = [
            lambda **h: self.client.get("/api/pedigrees/render-svg/?data=abc", **h),
            lambda **h: self.client.post("/api/pedigrees/render-svg/", "x", content_type="text/plain", **h),
            lambda **h: self.client.get(f"/api/pedigrees/{pid}/svg/", **h),
            lambda **h: self.client.post("/api/pedigrees/from-ped/", "x", content_type="text/plain", **h),
        ]
        for call in calls:
            caches["throttle"].clear()
            codes = [call(**self.CLIENT).status_code for _ in range(3)]
            self.assertEqual(codes[2], 429, codes)
            self.assertLess(codes[0], 300)
            # Another address has its own bucket, and the box itself is never limited.
            self.assertLess(call(**{**self.CLIENT, "HTTP_X_FORWARDED_FOR": "198.51.100.7"}).status_code, 300)
            self.assertLess(call().status_code, 300)
        # Reading and saving a pedigree stay unlimited.
        for _ in range(5):
            self.assertEqual(self.client.get(f"/api/pedigrees/{pid}/", **self.CLIENT).status_code, 200)

    @_rates(render=None, anon_create_burst="3/min")
    def test_an_anonymous_import_counts_each_family_as_a_create(self):
        post = lambda: self.client.post("/api/pedigrees/from-ped/", "x", content_type="text/plain", **self.CLIENT)  # noqa: E731
        self.assertEqual(post().status_code, 201)  # 2 of 3
        resp = post()  # 4 of 3: refused whole
        self.assertEqual(resp.status_code, 429)
        self.assertIn("Retry-After", resp)
        self.assertEqual(Pedigree.objects.count(), 2)
        # Signed in, it is not limited as a create.
        self.client.force_authenticate(self.owner)
        self.assertEqual(post().status_code, 201)


def _real_renderer():
    """The built program and node, or None."""
    node = shutil.which(settings.RENDER_NODE)
    return node if node and Path(settings.RENDER_SCRIPT).is_file() else None


def _doc_data():
    """The ?data= value of the worked example in docs/pedigree-json-format.md."""
    return re.search(r"render-svg/\?data=([A-Za-z0-9_-]+)", DOC.read_text()).group(1)


class RealRendererTests(APITestCase):
    """The Node program itself. Build it with `npm -w frontend run build:render`."""

    def setUp(self):
        if not _real_renderer():
            self.skipTest("node or the built render script is missing (npm -w frontend run build:render)")

    def test_ped_posted_is_drawn(self):
        resp = self.client.post("/api/pedigrees/render-svg/?title=Clinic%20F2&family=F2", TWO_FAMILIES, content_type="text/plain")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertEqual(resp["Content-Type"], "image/svg+xml; charset=utf-8")
        svg = resp.content.decode()
        self.assertTrue(svg.startswith("<svg"))
        self.assertIn("Clinic F2", svg)
        self.assertIn(">z<", svg)
        self.assertNotIn(">c<", svg)

    def test_get_figures_carry_the_credit_and_posted_ones_do_not(self):
        envelope = {"format": "pededit-pedigree", "version": 1, "title": "Smith family", "pedigree": DATA}
        posted = self.client.post("/api/pedigrees/render-svg/", envelope, format="json").content.decode()
        self.assertNotIn("Hosted on", posted)
        pid = self.client.post("/api/pedigrees/", {"title": "Stored family", "data": DATA}, format="json").json()["id"]
        for url in ("/api/pedigrees/render-svg/?data=" + _doc_data(), f"/api/pedigrees/{pid}/svg/"):
            svg = self.client.get(url).content.decode()
            self.assertIn('class="credit"', svg, url)
            self.assertIn(">Hosted on testserver<", svg, url)
        with override_settings(RENDER_CREDIT="Drawn by <Clinic> & co"):
            svg = self.client.get(f"/api/pedigrees/{pid}/svg/").content.decode()
        self.assertIn(">Drawn by &lt;Clinic&gt; &amp; co<", svg)

    def test_bad_ped_is_400_with_its_issues(self):
        resp = self.client.post("/api/pedigrees/render-svg/", "a b\nc d e\n", content_type="text/plain")
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(resp.json()["issues"])

    def test_json_posted_is_drawn_and_de_identified_when_asked(self):
        envelope = {"format": "pededit-pedigree", "version": 1, "title": "Smith family", "pedigree": DATA}
        resp = self.client.post("/api/pedigrees/render-svg/", envelope, format="json")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn("Smith family", resp.content.decode())
        self.assertIn(NAME, resp.content.decode())
        resp = self.client.post("/api/pedigrees/render-svg/?deidentify=true", envelope, format="json")
        self.assertNotIn("Smith family", resp.content.decode())
        self.assertNotIn(NAME, resp.content.decode())
        self.assertIn("I-1", resp.content.decode())

    def test_the_u_shape_is_drawn_with_or_without_the_married_in_partners(self):
        married_in = "Ignatius Married-In"
        data = {
            **DATA,
            "individuals": [
                *DATA["individuals"],
                {"id": "i4", "sex": "male", "affected": False, "sibOrder": 0, "name": married_in},
                {"id": "i5", "sex": "male", "affected": False, "sibOrder": 0, "name": "Grandchild"},
            ],
            "partnerships": [*DATA["partnerships"], {"id": "p2", "individual1": "i4", "individual2": "i3"}],
            "parentOf": {**DATA["parentOf"], "p2": ["i5"]},
        }
        envelope = {"format": "pededit-pedigree", "version": 1, "title": "Smith family", "pedigree": data}
        figures = {}
        for query in ("", "?uShape=true", "?uShape=true&uShapePartners=false"):
            resp = self.client.post("/api/pedigrees/render-svg/" + query, envelope, format="json")
            self.assertEqual(resp.status_code, 200, resp.content)
            figures[query] = resp.content.decode()
        self.assertNotEqual(figures["?uShape=true"], figures[""])
        self.assertIn(married_in, figures["?uShape=true"])
        self.assertIn("Grandchild", figures["?uShape=true&uShapePartners=false"])
        self.assertNotIn(married_in, figures["?uShape=true&uShapePartners=false"])

    def test_the_documented_data_example_is_drawn(self):
        resp = self.client.get("/api/pedigrees/render-svg/?data=" + _doc_data())
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn("Example family", resp.content.decode())

    def test_data_encoded_by_the_documented_python_recipe_is_drawn(self):
        doc = DOC.read_text()
        section = doc[doc.index("### The `data` parameter"):]
        recipe = section[section.index("```python") + len("```python"):]
        recipe = recipe[:recipe.index("```")]
        names = {"title": "Python family", "pedigree": DATA}
        exec(recipe, names)  # noqa: S102, the docs' own code
        resp = self.client.get("/api/pedigrees/render-svg/?data=" + names["data"])
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn("Python family", resp.content.decode())

    def test_a_cut_short_link_is_400(self):
        resp = self.client.get("/api/pedigrees/render-svg/?data=" + _doc_data()[:-20])
        self.assertEqual(resp.status_code, 400)
        self.assertIn("cannot be read", resp.json()["detail"])

    def test_a_stored_pedigree_is_drawn_with_its_title(self):
        pid = self.client.post("/api/pedigrees/", {"title": "Stored family", "data": DATA}, format="json").json()["id"]
        resp = self.client.get(f"/api/pedigrees/{pid}/svg/?keyPosition=top-right")
        self.assertEqual(resp.status_code, 200, resp.content)
        self.assertIn("Stored family", resp.content.decode())
        self.assertIn('data-key-position="top-right"', resp.content.decode())

    def test_a_published_png_is_drawn_at_its_resolution(self):
        owner = User.objects.create_user("png@example.com", email="png@example.com")
        self.client.force_authenticate(owner)
        pid = self.client.post("/api/pedigrees/", {"title": "Stored family", "data": DATA}, format="json").json()["id"]
        envelope = {"format": "pededit-pedigree", "version": 1, "title": "Smith family", "pedigree": DATA}
        resp = self.client.put(f"/api/pedigrees/{pid}/image/", {"pedigree": envelope, "format": "png", "dpi": 150, "identifiedConsent": True}, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual(resp.json()["dpi"], 150)
        png = self.client.get(resp.json()["url"]).content
        self.assertTrue(png.startswith(b"\x89PNG"))

    def test_ped_import_creates_each_family(self):
        resp = self.client.post("/api/pedigrees/from-ped/?title=Clinic", TWO_FAMILIES, content_type="text/plain")
        self.assertEqual(resp.status_code, 201, resp.content)
        self.assertEqual([r["title"] for r in resp.json()], ["Clinic (F1)", "Clinic (F2)"])
        stored = Pedigree.objects.get(pk=resp.json()[1]["id"])
        self.assertEqual(sorted(i["id"] for i in stored.data["individuals"]), ["x", "y", "z"])
        self.assertEqual(stored.data["canvasSettings"]["notation"], "nsgc2022")
        self.assertEqual(self.client.get(f"/api/pedigrees/{stored.pk}/svg/").status_code, 200)
