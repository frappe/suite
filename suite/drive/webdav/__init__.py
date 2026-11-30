DAV_PREFIX = "/dav"

ALLOWED_METHODS = (
    "OPTIONS",
    "GET",
    "HEAD",
    "PUT",
    "DELETE",
    "PROPFIND",
    "PROPPATCH",
    "MKCOL",
    "COPY",
    "MOVE",
    "LOCK",
    "UNLOCK",
)


def parse_webdav_methods(raw: str | None) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """Parse an admin-supplied method list into (methods, unknown_tokens).

    Tokens split on commas/whitespace, case-insensitive, returned in canonical
    ALLOWED_METHODS order. Two implications keep a partial list coherent:
    OPTIONS is always included (every client starts with the discovery
    handshake) and GET implies HEAD. Empty input means "all methods".
    """
    tokens = [token.upper() for token in (raw or "").replace(",", " ").split() if token]
    if not tokens:
        return ALLOWED_METHODS, ()

    chosen = set(tokens)
    unknown = tuple(token for token in dict.fromkeys(tokens) if token not in ALLOWED_METHODS)
    chosen.add("OPTIONS")
    if "GET" in chosen:
        chosen.add("HEAD")
    return tuple(method for method in ALLOWED_METHODS if method in chosen), unknown
