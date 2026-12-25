from unittest import TestCase

from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request, Response

from suite.composition import http
from suite.composition.unchanged_answers import answer_unchanged

THREADS = '{"data": "' + "mail " * 200 + '"}'


def answer(body: str = THREADS, held: str | None = None, method: str = "GET", **response) -> Response:
    headers = {"If-None-Match": held} if held else {}
    builder = EnvironBuilder(path="/api/v2/method/suite.mail.routes.threads", method=method, headers=headers)
    request = Request(builder.get_environ())
    request.environ[http.ORIGINAL_PATH] = response.pop("path", "/api/suite/mail/threads")
    response = Response(body, **{"mimetype": "application/json", **response})
    answer_unchanged(request=request, response=response)
    return response


class TestUnchangedAnswers(TestCase):
    def test_a_client_that_holds_the_answer_gets_an_empty_304(self):
        etag = answer().headers["ETag"]

        unchanged = answer(held=etag)
        sent = b"".join(unchanged.get_app_iter({"REQUEST_METHOD": "GET"}))

        self.assertEqual(unchanged.status_code, 304)
        self.assertEqual(sent, b"")
        self.assertEqual(unchanged.headers["Cache-Control"], "no-store")
        self.assertEqual(unchanged.headers["ETag"], etag)

    def test_a_changed_answer_is_sent_whole(self):
        etag = answer().headers["ETag"]

        changed = answer(THREADS.replace("mail", "post"), held=etag)

        self.assertEqual(changed.status_code, 200)
        self.assertIn(b"post", changed.get_data())
        self.assertNotEqual(changed.headers["ETag"], etag)

    def test_only_a_successful_json_read_of_a_suite_resource_is_compared(self):
        cases = (
            ("a write", {"method": "POST"}),
            ("a refusal", {"status": 403}),
            ("a file", {"mimetype": "application/pdf"}),
            ("a Frappe method", {"path": "/api/v2/method/frappe.auth.get_logged_user"}),
            ("an answer smaller than its headers", {"body": '{"data": 1}'}),
        )
        for case, given in cases:
            with self.subTest(case):
                self.assertNotIn("ETag", answer(**given).headers)

    def test_a_stream_is_not_read_to_compare_it(self):
        chunks = iter([b"{", b"}"])
        streamed = Response(chunks, mimetype="application/json")
        request = Request(EnvironBuilder(path="/api/suite/mail/threads").get_environ())

        answer_unchanged(request=request, response=streamed)

        self.assertEqual(list(chunks), [b"{", b"}"])
