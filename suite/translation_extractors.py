import re
from collections.abc import Iterator
from html.parser import HTMLParser
from io import BufferedReader, BytesIO

from frappe.gettext.extractors.html_template import extract as extract_html
from frappe.gettext.extractors.javascript import extract as extract_javascript
from frappe.gettext.extractors.utils import is_translatable

_INTERPOLATION = re.compile(r"\{\{(.*?)\}\}", re.DOTALL)


class _VueMessages(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_script = False
        self.expressions: list[tuple[int, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.in_script = tag == "script"
        line, _ = self.getpos()
        for name, value in attrs:
            if value and name.startswith((":", "@", "v-", "#", ".")):
                self.expressions.append((line, value))

    def handle_endtag(self, tag: str) -> None:
        if tag == "script":
            self.in_script = False

    def handle_data(self, data: str) -> None:
        line, _ = self.getpos()
        if self.in_script:
            self.expressions.append((line, data))
            return
        for match in _INTERPOLATION.finditer(data):
            self.expressions.append((line + data.count("\n", 0, match.start()), match[1]))


def extract_vue(
    fileobj: BufferedReader, keywords: dict, comment_tags: tuple, options: dict
) -> Iterator[tuple[int, str, str | tuple[str, str], list[str]]]:
    source = fileobj.read()
    parser = _VueMessages()
    parser.feed(source.decode("utf-8"))
    parser.close()

    seen = set()
    for message in extract_html(BytesIO(source), keywords, comment_tags, options):
        seen.add(message[2])
        yield message

    for line, expression in parser.expressions:
        for relative_line, function, message, comments in extract_javascript(
            BytesIO(expression.encode("utf-8")), keywords, comment_tags, options
        ):
            location = line + relative_line - 1
            source_message = message[-1] if isinstance(message, tuple) else message
            if message not in seen and is_translatable(source_message):
                seen.add(message)
                yield location, function, message, comments
