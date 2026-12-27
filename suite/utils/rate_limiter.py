import ipaddress
from functools import wraps

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit

from suite.suite_core.doctype.rate_limit.rate_limit import get_rate_limits


def _normalize_ip(value: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        addr = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        return addr.ipv4_mapped
    return addr


def _normalize_network(value: str) -> ipaddress.IPv4Network | ipaddress.IPv6Network | None:
    try:
        network = ipaddress.ip_network(value, strict=False)
    except ValueError:
        return None
    if (
        isinstance(network, ipaddress.IPv6Network)
        and network.prefixlen >= 96
        and network.network_address.ipv4_mapped is not None
    ):
        return ipaddress.IPv4Network(
            (network.network_address.ipv4_mapped, network.prefixlen - 96), strict=False
        )
    return network


def _ip_matches(request_ip: str, entries: list[str]) -> bool:
    addr = _normalize_ip(request_ip)
    if addr is None:
        return any(request_ip.strip() == entry.strip() for entry in entries if entry and entry.strip())
    normalized_text = str(addr)
    for entry in entries:
        candidate = entry.strip()
        if not candidate:
            continue
        network = _normalize_network(candidate)
        if network is not None:
            if addr.version == network.version and addr in network:
                return True
        elif candidate.endswith((".", ":")) and normalized_text.startswith(candidate.lower()):
            return True
    return False


def dynamic_rate_limit() -> callable:
    """A decorator to apply rate limits dynamically based on the method path.

    A Rate Limit row counts per client IP, per value of its key, or both; a row with neither
    counts per signed-in user, and per IP for a guest.
    """

    def decorator(fn):
        declared_method_path = f"{fn.__module__}.{fn.__qualname__}"

        @wraps(fn)
        def wrapper(*args, **kwargs):
            if not getattr(frappe.local, "request", None):
                return fn(*args, **kwargs)

            method_path = declared_method_path
            rate_limits = get_rate_limits(method_path)
            if not rate_limits:
                return fn(*args, **kwargs)

            request_ip = frappe.local.request_ip
            matched: list[dict] = []
            saved_keys: dict[str, str] = {}

            for rl in rate_limits:
                if rl["ignore_in_developer_mode"] and frappe.conf.developer_mode:
                    continue

                rl_key = rl["key"]
                raw_value = frappe.form_dict.get(rl_key) if rl_key else None
                if rl["value"]:
                    candidate = raw_value.strip().lower() if isinstance(raw_value, str) else raw_value
                    expected = rl["value"].strip().lower() if isinstance(rl["value"], str) else rl["value"]
                    if candidate != expected:
                        continue

                if request_ip:
                    if _ip_matches(request_ip, rl["allowed_ips"]):
                        continue
                    elif _ip_matches(request_ip, rl["blocked_ips"]):
                        frappe.throw(
                            _(
                                "Access denied: Your IP address ({0}) is blocked due to explicit IP restrictions."
                            ).format(request_ip),
                            frappe.RateLimitExceededError,
                        )

                if rl_key and rl_key not in saved_keys and isinstance(raw_value, str):
                    saved_keys[rl_key] = raw_value
                matched.append(rl)

            if saved_keys:
                original_fn = fn

                @wraps(fn)
                def restore_and_call(*inner_args, **inner_kwargs):
                    for key_name, original_value in saved_keys.items():
                        frappe.form_dict[key_name] = original_value
                    return original_fn(*inner_args, **inner_kwargs)

                wrapped_fn = restore_and_call
            else:
                wrapped_fn = fn

            for rl in matched:
                rl_key = rl["key"]
                wrapped_fn = rate_limit(
                    key=rl_key,
                    limit=rl["limit"],
                    seconds=rl["seconds"],
                    methods=rl["methods"],
                    ip_based=rl["ip_based"],
                    endpoint=method_path,
                    user_based=not rl_key and not rl["ip_based"],
                )(wrapped_fn)

            previous_cmd = frappe.form_dict.cmd
            frappe.form_dict.cmd = method_path
            for key_name, original_value in saved_keys.items():
                frappe.form_dict[key_name] = original_value.strip().lower()
            try:
                return wrapped_fn(*args, **kwargs)
            finally:
                for key_name, original_value in saved_keys.items():
                    frappe.form_dict[key_name] = original_value
                frappe.form_dict.cmd = previous_cmd

        wrapper._is_dynamic_rate_limited = True
        return wrapper

    return decorator
