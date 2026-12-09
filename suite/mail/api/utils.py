from urllib.parse import quote

from suite.mail.utils import get_config


def get_avatar_url(email: str | None) -> str | None:
    """Returns the Gravatar avatar URL for the given email, or None if Gravatar is disabled.

    Gravatar is a third-party service, so the lookup is opt-in via the "Enable Gravatar" Mail
    Setting. When disabled, callers fall back to showing initials instead.
    """

    if not email or not get_config("enable_gravatar"):
        return None

    return f"/api/method/suite.mail.api.mail.get_avatar?email={quote(email, safe='')}"
