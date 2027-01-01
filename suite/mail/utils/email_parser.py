from email import message_from_string
from email.message import Message


class EmailParser:
    def __init__(self, message: str) -> None:
        self.message = self.get_parsed_message(message)

    @staticmethod
    def get_parsed_message(message: str) -> Message:
        """Returns parsed email message object from string."""

        return message_from_string(message)

    def get_header(self, header: str) -> str | None:
        """Returns the value of the header."""

        return self.message[header]

    def get_authentication_results(self) -> dict[str, int | str]:
        """Returns the authentication results of the email."""

        result = {}
        checks = ["spf", "dkim", "dmarc"]

        for check in checks:
            result[f"{check}_pass"] = 0
            result[f"{check}_description"] = None

        if headers := self.message.get_all("Authentication-Results"):
            for segment in headers[0].split(";"):
                segment = remove_whitespace_characters(segment)
                segment_lower = segment.lower()

                for check in checks:
                    if f"{check}=" in segment_lower:
                        result[f"{check}_pass"] = 1 if f"{check}=pass" in segment_lower else 0
                        result[f"{check}_description"] = segment
                        break

        return result


def remove_whitespace_characters(text: str) -> str:
    """Removes whitespace characters from the text."""

    return text.replace("\t", "").replace("\r", "").replace("\n", "").strip()
