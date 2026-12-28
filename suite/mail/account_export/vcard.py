"""Writes a JSContact card, as the mail server keeps it, as a vCard 4.0 (RFC 6350)."""

N_COMPONENT_ORDER = ("surname", "given", "given2", "title", "generation")

_CONTEXT_TYPE_MAP = {
    "work": "work",
    "private": "home",
    "home": "home",
}


def _vcard_escape(value: str) -> str:
    """Escapes a value for use in a vCard property, per RFC 6350."""

    if value is None:
        return ""
    return str(value).replace("\\", "\\\\").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


def _fold_line(line: str) -> str:
    """Folds a vCard content line at 75 octets, continuing with a leading space (RFC 6350)."""

    encoded = line.encode("utf-8")
    if len(encoded) <= 75:
        return line

    chunks = []
    start = 0
    limit = 75
    while start < len(encoded):
        end = min(start + limit, len(encoded))
        while end < len(encoded) and (encoded[end] & 0xC0) == 0x80:
            end -= 1
        chunks.append(encoded[start:end].decode("utf-8"))
        start = end
        limit = 74

    return "\r\n ".join(chunks)


def _contexts_to_types(contexts: dict | None) -> list[str]:
    """Maps a JSContact ``contexts`` map to vCard TYPE parameter values."""

    types = []
    for context in contexts or {}:
        if mapped := _CONTEXT_TYPE_MAP.get(context.lower()):
            if mapped not in types:
                types.append(mapped)
    return types


def _name_components(name: dict | None) -> dict[str, list[str]]:
    """Groups a JSContact Name's components by kind."""

    grouped: dict[str, list[str]] = {}
    for component in (name or {}).get("components") or []:
        kind = component.get("kind")
        value = component.get("value")
        if kind and value:
            grouped.setdefault(kind, []).append(value)
    return grouped


def card_to_vcard(card: dict) -> str:
    """Converts a single JSContact Card into a vCard 4.0 string."""

    lines = ["BEGIN:VCARD", "VERSION:4.0"]

    def add(prop: str, value: str, params: str = "") -> None:
        if value in (None, ""):
            return
        lines.append(_fold_line(f"{prop}{params}:{value}"))

    if uid := card.get("uid"):
        add("UID", _vcard_escape(uid))

    kind = card.get("kind")
    if kind and kind != "individual":
        add("KIND", _vcard_escape(kind))

    name = card.get("name") or {}
    if full := name.get("full"):
        add("FN", _vcard_escape(full))

    grouped = _name_components(name)
    if grouped:
        n_value = ";".join(
            ",".join(_vcard_escape(v) for v in grouped.get(kind, [])) for kind in N_COMPONENT_ORDER
        )
        add("N", n_value)
    elif full:
        add("N", f"{_vcard_escape(full)};;;;")

    for nick in (card.get("nickNames") or {}).values():
        add("NICKNAME", _vcard_escape(nick.get("name")))

    for org in (card.get("organizations") or {}).values():
        parts = [org.get("name") or ""]
        parts.extend(unit.get("name") or "" for unit in org.get("units") or [])
        add("ORG", ";".join(_vcard_escape(p) for p in parts))

    for title in (card.get("titles") or {}).values():
        prop = "ROLE" if title.get("kind") == "role" else "TITLE"
        add(prop, _vcard_escape(title.get("name")))

    for email in (card.get("emails") or {}).values():
        types = _contexts_to_types(email.get("contexts"))
        params = f";TYPE={','.join(types)}" if types else ""
        add("EMAIL", _vcard_escape(email.get("address")), params)

    for phone in (card.get("phones") or {}).values():
        types = _contexts_to_types(phone.get("contexts"))
        types.extend(f for f in (phone.get("features") or {}) if f not in types)
        params = f";TYPE={','.join(types)}" if types else ""
        add("TEL", _vcard_escape(phone.get("number")), params)

    for address in (card.get("addresses") or {}).values():
        types = _contexts_to_types(address.get("contexts"))
        params = f";TYPE={','.join(types)}" if types else ""
        add("ADR", _address_to_vcard(address), params)

    for note in (card.get("notes") or {}).values():
        add("NOTE", _vcard_escape(note.get("note")))

    for url in (card.get("urls") or card.get("links") or {}).values():
        add("URL", _vcard_escape(url.get("uri") or url.get("url") or url.get("href")))

    for anniversary in (card.get("anniversaries") or {}).values():
        if date := _anniversary_date(anniversary.get("date")):
            prop = "BDAY" if anniversary.get("kind") == "birth" else "ANNIVERSARY"
            add(prop, date)

    for photo in (card.get("photos") or card.get("media") or {}).values():
        if photo.get("kind") in (None, "photo") and (uri := photo.get("uri")):
            add("PHOTO", uri)

    keywords = list((card.get("categories") or card.get("keywords") or {}).keys())
    if keywords:
        add("CATEGORIES", ",".join(_vcard_escape(k) for k in keywords))

    for member in card.get("members") or {}:
        add("MEMBER", member if member.startswith("urn:") else f"urn:uuid:{member}")

    lines.append("END:VCARD")
    return "\r\n".join(lines)


def _address_to_vcard(address: dict) -> str:
    """Builds a vCard ADR value (POBox;Ext;Street;Locality;Region;Postcode;Country) from a JSContact address."""

    grouped: dict[str, list[str]] = {}
    for component in address.get("components") or []:
        kind = component.get("kind")
        value = component.get("value")
        if kind and value:
            grouped.setdefault(kind, []).append(value)

    def get(*kinds: str) -> str:
        for kind in kinds:
            if kind in grouped:
                return ",".join(_vcard_escape(v) for v in grouped[kind])
        return ""

    return ";".join(
        [
            get("postOfficeBox"),
            get("apartment", "floor", "room"),
            get("name", "street"),
            get("locality"),
            get("region"),
            get("postcode"),
            get("country"),
        ]
    )


def _anniversary_date(date: dict | str | None) -> str | None:
    """Renders a JSContact anniversary date as a vCard date string."""

    if not date:
        return None
    if isinstance(date, str):
        return date
    if utc := date.get("utc"):
        return utc
    year = date.get("year")
    month = date.get("month")
    day = date.get("day")
    if year and month and day:
        return f"{int(year):04d}{int(month):02d}{int(day):02d}"
    return None
