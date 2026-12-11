"""An in-memory Suite Cloud and Mailroom for tests: the methods the mail app calls, nothing more.

Objects are keyed by address like the real services; ``call`` dispatches ``module.method`` names
exactly as the clients send them, so the code under test runs unchanged. The two share one state
but answer only their own methods, so a call sent to the wrong one fails.
"""

from contextlib import ExitStack, contextmanager
from unittest.mock import patch

import frappe

SERVICE_APIS = {"suite_cloud": ("tenant", "email"), "mailroom": ("tenant", "mail")}


class FakeService:
    """One service as its client sees it."""

    base_url = "https://cloud.example.test"
    tenant = "acme.frappe.test"

    def __init__(self, fake: FakeSuiteCloud, service: str) -> None:
        self.fake = fake
        self.service = service

    def call(self, method: str, **params):
        return self.fake.call(self.service, method, **params)


class FakeSuiteCloud:
    def __init__(self) -> None:
        self.domains: dict[str, dict] = {}
        self.accounts: dict[str, dict] = {}
        self.groups: dict[str, dict] = {}
        self.lists: dict[str, dict] = {}
        self.dmarc_reports: dict[str, dict] = {}
        self.tls_reports: dict[str, dict] = {}
        self.passwords: dict[str, str] = {}
        self.emails: list[dict] = []
        self.calls: list[tuple[str, dict]] = []
        self.default_disk_quota_gb = 0

    def call(self, service: str, method: str, **params):
        """``tenant.<call>`` of either service, ``email.<call>`` of Suite Cloud or
        ``mail.<resource>.<call>`` of Mailroom, as the real clients address them."""

        self.calls.append((method, params))
        api, _, name = method.partition(".")
        assert api in SERVICE_APIS[service], f"{service} has no {method}"
        prefix = f"{service}_tenant__" if api == "tenant" else ""
        handler = getattr(self, prefix + name.replace(".", "__"))
        return handler(**params)

    def send_email(self, email_type: str, recipient: str, params: dict, request_key: str) -> dict:
        self.emails.append(
            {"email_type": email_type, "recipient": recipient, "params": params, "request_key": request_key}
        )
        return {"name": request_key, "status": "Sent", "error": None}

    site_title = "Acme"
    site_contact = "ops@acme.test"

    def suite_cloud_tenant__update_tenant_profile(self, title=None, contact_email=None) -> dict:
        if title is not None:
            self.site_title = title.strip() or "acme.frappe.test"
        if contact_email is not None:
            self.site_contact = contact_email.strip().lower() or None
        return self.suite_cloud_tenant__ping()

    def suite_cloud_tenant__ping(self) -> dict:
        return {
            "tenant": "acme.frappe.test",
            "title": self.site_title,
            "status": "Active",
            "enabled": True,
            "contact_email": self.site_contact,
            "allowed_ips": [],
            "has_mail": True,
            "limits": {"max_disk_gb": 100},
            "usage": {"emails_sent": len(self.emails)},
        }

    def suite_cloud_tenant__get_mail_settings(self) -> dict:
        return {
            "mailroom_url": "https://mailroom.example.test",
            "mail_tenant": "mt-acme",
            "mail_tenant_secret": "mail-secret",
            "jmap_url": "https://mail.c1.example.test",
        }

    def mailroom_tenant__ping(self) -> dict:
        return {
            "tenant": "mt-acme",
            "cluster": "mail.c1.example.test",
            "status": "Active",
            "title": "The mail tenant",
            "contact_email": None,
            "enabled": True,
            "allowed_ips": [],
            "jmap_url": "https://mail.c1.example.test",
            "mail_hostname": "mail.c1.example.test",
            "limits": {
                "max_domains": 10,
                "max_accounts": 500,
                "max_groups": 50,
                "max_mailing_lists": 50,
                "max_disk_gb": 60,
            },
            "usage": {
                "domains": len(self.domains),
                "accounts": len(self.accounts),
                "groups": len(self.groups),
                "mailing_lists": len(self.lists),
                "used_disk_bytes": sum(
                    a["used_disk_bytes"] for a in (*self.accounts.values(), *self.groups.values())
                ),
            },
        }

    def add_dmarc_report(self, domain: str, reporter: str = "google.com", records=None, **fields) -> dict:
        """A stored report the way Mailroom lists one; records default to one pass and one fail."""

        records = records or [
            {"source_ip": "203.0.113.5", "count": 3, "disposition": "none", "dkim": "pass", "spf": "pass"},
            {"source_ip": "198.51.100.9", "count": 2, "disposition": "reject", "dkim": "fail", "spf": "fail"},
        ]
        passed = sum(r["count"] for r in records if r["dkim"] == "pass" or r["spf"] == "pass")
        total = sum(r["count"] for r in records)
        name = f"c1-dma{len(self.dmarc_reports) + 1}"
        self.dmarc_reports[name] = {
            "name": name,
            "policy_domain": domain,
            "reporter": reporter,
            "reporter_email": f"noreply-dmarc@{reporter}",
            "report_id": f"{reporter}-{name}",
            "version": 1.0,
            "subject": f"Report Domain: {domain} Submitter: {reporter}",
            "to": [f"postmaster@{domain}"],
            "date_range_begin": "2026-09-16T00:00:00Z",
            "date_range_end": "2026-09-17T00:00:00Z",
            "received_at": "2026-09-17T06:00:00Z",
            "policy": {
                "p": "reject",
                "sp": "reject",
                "testing_mode": False,
                "adkim": "relaxed",
                "aspf": "relaxed",
            },
            "totals": {
                "messages": total,
                "passed": passed,
                "failed": total - passed,
                "dkim_passed": sum(r["count"] for r in records if r["dkim"] == "pass"),
                "spf_passed": sum(r["count"] for r in records if r["spf"] == "pass"),
            },
            "errors": None,
            "records": [{"header_from": domain, "dkim_results": [], "spf_results": [], **r} for r in records],
            **fields,
        }
        return self.dmarc_reports[name]

    def dmarc__list_dmarc_reports(
        self, domain=None, search=None, since=None, until=None, days=None, start=0, limit=50
    ):
        if domain:
            self._require(self.domains, domain)
        rows = [r for r in self.dmarc_reports.values() if not domain or r["policy_domain"] == domain]
        if search:
            rows = [r for r in rows if search.lower() in f"{r['policy_domain']} {r['reporter']}".lower()]
        rows.sort(key=lambda r: r["date_range_end"], reverse=True)
        listing = [{k: v for k, v in r.items() if k != "records"} for r in rows[start : start + limit]]
        return {"items": listing, "total": len(rows)}

    def dmarc__get_dmarc_report(self, report: str) -> dict:
        return self._require(self.dmarc_reports, report)

    def dmarc__get_dmarc_summary(self, domain=None, days=30) -> dict:
        if domain:
            self._require(self.domains, domain)
        rows = [r for r in self.dmarc_reports.values() if not domain or r["policy_domain"] == domain]

        def totals(group: list[dict]) -> dict:
            sums = {
                k: sum(r["totals"][k] for r in group)
                for k in ("messages", "passed", "failed", "dkim_passed", "spf_passed")
            }
            return {"reports": len(group), **sums}

        by_source: dict[str, dict] = {}
        for r in rows:
            for rec in r["records"]:
                s = by_source.setdefault(
                    rec["source_ip"],
                    {"reports": 0, "messages": 0, "passed": 0, "dkim_passed": 0, "spf_passed": 0},
                )
                ok = rec["dkim"] == "pass" or rec["spf"] == "pass"
                s["reports"] += 1
                s["messages"] += rec["count"]
                s["passed"] += rec["count"] if ok else 0
                s["dkim_passed"] += rec["count"] if rec["dkim"] == "pass" else 0
                s["spf_passed"] += rec["count"] if rec["spf"] == "pass" else 0
        return {
            "since": "2026-08-19T00:00:00Z",
            "until": "2026-09-18T00:00:00Z",
            "totals": totals(rows)
            if rows
            else {"reports": 0, "messages": 0, "passed": 0, "failed": 0, "dkim_passed": 0, "spf_passed": 0},
            "domains": [
                {"domain": d, **totals([r for r in rows if r["policy_domain"] == d])}
                for d in sorted({r["policy_domain"] for r in rows})
            ],
            "sources": [
                {"source_ip": ip, **s, "failed": s["messages"] - s["passed"]}
                for ip, s in sorted(by_source.items(), key=lambda i: -i[1]["messages"])
            ],
            "reporters": [
                {"reporter": o, **totals([r for r in rows if r["reporter"] == o])}
                for o in sorted({r["reporter"] for r in rows})
            ],
        }

    def add_tls_report(
        self, domain: str, reporter: str = "Google Inc.", policies=None, failures=None, **fields
    ):
        """A stored report the way Mailroom lists one; by default an MTA-STS policy with 8
        good sessions and 2 failed ones, one with an expired certificate and one without STARTTLS."""

        policies = policies or [
            {"policy_type": "sts", "policy_domain": domain, "successful": 8, "failed": 2},
        ]
        failures = (
            failures
            if failures is not None
            else [
                {"result_type": "certificate-expired", "count": 1},
                {"result_type": "starttls-not-supported", "count": 1},
            ]
        )
        successful = sum(p["successful"] for p in policies)
        failed = sum(p["failed"] for p in policies)
        name = f"c1-tls{len(self.tls_reports) + 1}"
        self.tls_reports[name] = {
            "name": name,
            "policy_domain": domain,
            "reporter": reporter,
            "reporter_email": "noreply-smtp-tls-reporting@google.com",
            "contact_info": "mailto:smtp-tls-reporting@google.com",
            "report_id": f"2026-09-16T00:00:00Z_{domain}",
            "subject": f"Report Domain: {domain} Submitter: google.com",
            "to": [f"postmaster@{domain}"],
            "date_range_begin": "2026-09-16T00:00:00Z",
            "date_range_end": "2026-09-17T00:00:00Z",
            "received_at": "2026-09-17T06:00:00Z",
            "policy_types": list(dict.fromkeys(p["policy_type"] for p in policies)),
            "totals": {"sessions": successful + failed, "successful": successful, "failed": failed},
            "policies": [{"mx_hosts": [], "policy_strings": [], **p} for p in policies],
            "failures": [
                {
                    "policy_type": "sts",
                    "policy_domain": domain,
                    "receiving_mx_hostname": "mail.c1.example.test",
                    **f,
                }
                for f in failures
            ],
            **fields,
        }
        return self.tls_reports[name]

    def tls__list_tls_reports(
        self, domain=None, search=None, since=None, until=None, days=None, start=0, limit=50
    ):
        if domain:
            self._require(self.domains, domain)
        rows = [r for r in self.tls_reports.values() if not domain or r["policy_domain"] == domain]
        if search:
            rows = [r for r in rows if search.lower() in f"{r['policy_domain']} {r['reporter']}".lower()]
        rows.sort(key=lambda r: r["date_range_end"], reverse=True)
        listing = [
            {k: v for k, v in r.items() if k not in ("policies", "failures")}
            for r in rows[start : start + limit]
        ]
        return {"items": listing, "total": len(rows)}

    def tls__get_tls_report(self, report: str) -> dict:
        return self._require(self.tls_reports, report)

    def tls__get_tls_summary(self, domain=None, days=30) -> dict:
        if domain:
            self._require(self.domains, domain)
        rows = [r for r in self.tls_reports.values() if not domain or r["policy_domain"] == domain]

        def totals(group: list[dict]) -> dict:
            sums = {k: sum(r["totals"][k] for r in group) for k in ("sessions", "successful", "failed")}
            return {"reports": len(group), **sums}

        by_type: dict[str, dict] = {}
        for r in rows:
            for f in r["failures"]:
                entry = by_type.setdefault(
                    f["result_type"], {"result_type": f["result_type"], "reports": 0, "failed": 0}
                )
                entry["reports"] += 1
                entry["failed"] += f["count"]
        return {
            "since": "2026-08-19T00:00:00Z",
            "until": "2026-09-18T00:00:00Z",
            "totals": totals(rows),
            "domains": [
                {"domain": d, **totals([r for r in rows if r["policy_domain"] == d])}
                for d in sorted({r["policy_domain"] for r in rows})
            ],
            "reporters": [
                {"reporter": o, **totals([r for r in rows if r["reporter"] == o])}
                for o in sorted({r["reporter"] for r in rows})
            ],
            "failures": sorted(by_type.values(), key=lambda e: -e["failed"]),
        }

    def domains__list_domains(self) -> list[dict]:
        return [self._domain(d, with_records=False) for d in sorted(self.domains)]

    def domains__get_domain(self, domain: str) -> dict:
        self._require(self.domains, domain)
        return self._domain(domain)

    def domains__check_domain(self, domain: str) -> dict:
        return {
            "domain": domain,
            "ownership_record": {"type": "TXT", "host": "@", "fqdn": domain, "value": "suite-site=tok"},
        }

    def domains__create_domain(self, domain: str, description=None, **_) -> dict:
        if domain in self.domains:
            frappe.throw(f"Domain {domain} already exists.", frappe.ValidationError)
        self.domains[domain] = {
            "domain": domain,
            "description": description,
            "enabled": 1,
            "is_verified": 0,
            "sub_addressing": 1,
            "allow_relaying": 0,
        }
        return self._domain(domain)

    def domains__update_domain(self, domain: str, **changes) -> dict:
        d = self._require(self.domains, domain)
        if "enabled" in changes:
            d["enabled"] = int(bool(changes.pop("enabled")))
            if not d["enabled"]:
                d["is_verified"] = 0
        if "catch_all_address" in changes:
            changes["catch_all_address"] = changes["catch_all_address"] or None
        for flag in ("sub_addressing", "allow_relaying"):
            if flag in changes:
                changes[flag] = int(bool(changes[flag]))
        d.update(changes)
        return self._domain(domain)

    def domains__delete_domain(self, domain: str) -> None:
        self._require(self.domains, domain)
        del self.domains[domain]

    def domains__verify_dns_records(self, domain: str) -> dict:
        self._require(self.domains, domain)["is_verified"] = 1
        return {"is_verified": True}

    def domains__get_dns_records(self, domain: str) -> dict:
        self._require(self.domains, domain)
        d = self._domain(domain)
        return {"groups": d["dns_record_groups"], "records": d["dns_records"]}

    def _domain(self, name: str, with_records: bool = True) -> dict:
        d = self.domains[name]
        payload = {
            **d,
            "enabled": bool(d["enabled"]),
            "is_verified": bool(d["is_verified"]),
            "created_at": "2026-09-08 10:00:00",
        }
        if with_records:
            payload["dns_record_groups"] = [
                {
                    "key": "authentication_records",
                    "label": "Email Authentication",
                    "description": "...",
                    "is_mandatory": True,
                },
                {
                    "key": "discovery_records",
                    "label": "Service Discovery",
                    "description": "...",
                    "is_mandatory": False,
                },
            ]
            payload["dns_records"] = [
                {
                    "group": "authentication_records",
                    "category": "SPF",
                    "type": "TXT",
                    "host": "@",
                    "fqdn": name,
                    "value": "v=spf1 include:spf.c1.example.test -all",
                    "priority": 0,
                    "weight": 0,
                    "port": 0,
                    "ttl": 300,
                    "is_mandatory": True,
                    "is_verified": False,
                },
                {
                    "group": "discovery_records",
                    "category": "SRV",
                    "type": "SRV",
                    "host": "_imaps._tcp",
                    "fqdn": f"_imaps._tcp.{name}",
                    "value": "mail.c1.example.test",
                    "priority": 0,
                    "weight": 1,
                    "port": 993,
                    "ttl": 300,
                    "is_mandatory": False,
                    "is_verified": False,
                },
            ]
        return payload

    def accounts__list_accounts(self, domain=None, search=None, start=0, limit=50) -> dict:
        emails = self._matching(self.accounts, search, ("email", "display_name"))
        return {"items": [self._account(e) for e in emails[start : start + limit]], "total": len(emails)}

    def accounts__add_alias(self, email, alias, description=None) -> dict:
        self._alias_add(self.accounts, email, alias, description)
        return self._account(email)

    def accounts__remove_alias(self, email, alias) -> dict:
        self._alias_remove(self.accounts, email, alias)
        return self._account(email)

    def accounts__set_alias_enabled(self, email, alias, enabled) -> dict:
        self._alias_set_enabled(self.accounts, email, alias, enabled)
        return self._account(email)

    def accounts__get_quotas(self, emails) -> dict:
        return {
            e: {"disk_quota_gb": a["disk_quota_gb"], "used_disk_bytes": a.get("used_disk_bytes")}
            for e in emails
            if (a := self.accounts.get(e))
        }

    def accounts__get_account(self, email: str) -> dict:
        return self._account(self._require(self.accounts, email)["email"])

    def accounts__create_account(
        self,
        email,
        password,
        display_name=None,
        aliases=None,
        groups=None,
        mailing_lists=None,
        disk_quota_gb=None,
        locale=None,
        time_zone=None,
        disable_receiving=None,
        description=None,
        **_,
    ) -> dict:
        self._require_active_domain(email)
        if email in self.accounts:
            frappe.throw(f"{email} is already a Mail Account.", frappe.ValidationError)
        if email.split("@", 1)[1] not in self.domains:
            frappe.throw("Domain does not belong to the site.", frappe.ValidationError)
        self.accounts[email] = {
            "email": email,
            "enabled": 1,
            "disable_receiving": bool(disable_receiving),
            "description": description,
            "display_name": display_name,
            "disk_quota_gb": self._disk_quota_gb(disk_quota_gb),
            "used_disk_bytes": 0,
            "locale": locale or "en-US",
            "time_zone": time_zone,
            "aliases": [{"email": a, "enabled": True, "description": None} for a in aliases or []],
            "groups": list(groups or []),
        }
        self.passwords[email] = password
        for group in groups or []:
            self._require(self.groups, group)["members"].append(email)
        for mailing_list in mailing_lists or []:
            self._require(self.lists, mailing_list)["recipients"][email] = True
        return self._account(email)

    def _disk_quota_gb(self, named: float | None) -> float:
        return self.default_disk_quota_gb if named is None else named

    def accounts__update_account(self, email, **changes) -> dict:
        self._require(self.accounts, email).update({k: v for k, v in changes.items() if v is not None})
        return self._account(email)

    def accounts__set_account_enabled(self, email, enabled) -> dict:
        self._require(self.accounts, email)["enabled"] = int(bool(enabled))
        return self._account(email)

    def accounts__set_password(self, email, password) -> None:
        self._require(self.accounts, email)
        self.passwords[email] = password

    def accounts__rotate_app_password(self, email) -> dict:
        rows = self._credentials(email, "app_password")
        rows[:] = [row for row in rows if row["description"] != "Suite Cloud"]
        self._add_credential(email, "app_password", "Suite Cloud")
        return {"app_password": f"apppassword-{email}"}

    def accounts__list_app_passwords(self, email) -> dict:
        return {"items": [dict(row) for row in self._credentials(email, "app_password")]}

    def accounts__create_app_password(self, email, description="Suite", expires_at=None, **_) -> dict:
        return self._add_credential(email, "app_password", description, expires_at)

    def accounts__delete_app_password(self, email, id) -> None:
        self._remove_credential(email, "app_password", id)

    def accounts__list_api_keys(self, email) -> dict:
        return {"items": [dict(row) for row in self._credentials(email, "api_key")]}

    def accounts__create_api_key(self, email, description, expires_at=None, **_) -> dict:
        return self._add_credential(email, "api_key", description, expires_at)

    def accounts__delete_api_key(self, email, id) -> None:
        self._remove_credential(email, "api_key", id)

    def _credentials(self, email: str, kind: str) -> list[dict]:
        self._require(self.accounts, email)
        return self.__dict__.setdefault("credentials", {}).setdefault((email, kind), [])

    def _add_credential(self, email: str, kind: str, description: str, expires_at=None) -> dict:
        self.__dict__["credentials_made"] = self.__dict__.get("credentials_made", 0) + 1
        made = self.__dict__["credentials_made"]
        row = {
            "id": f"{kind}-{made}",
            "description": description,
            "created_at": f"2026-12-01T00:00:{made % 60:02d}Z",
            "expires_at": expires_at,
            "allowed_ips": [],
        }
        self._credentials(email, kind).append(row)
        return {**row, "secret": f"secret-{kind}-{made}"}

    def _remove_credential(self, email: str, kind: str, credential_id: str) -> None:
        rows = self._credentials(email, kind)
        if not any(row["id"] == credential_id for row in rows):
            frappe.throw(f"{credential_id} was not found.", frappe.DoesNotExistError)
        rows[:] = [row for row in rows if row["id"] != credential_id]

    def accounts__set_aliases(self, email, aliases=None) -> dict:
        self._require(self.accounts, email)["aliases"] = self._alias_rows(aliases)
        return self._account(email)

    def accounts__set_groups(self, email, groups=None) -> dict:
        account = self._require(self.accounts, email)
        for group in self.groups.values():
            group["members"] = [m for m in group["members"] if m != email]
        for group in groups or []:
            self._require(self.groups, group)["members"].append(email)
        account["groups"] = list(groups or [])
        return self._account(email)

    def accounts__delete_account(self, email) -> None:
        self._require(self.accounts, email)
        del self.accounts[email]
        self.passwords.pop(email, None)

    def _account(self, email: str) -> dict:
        a = self.accounts[email]
        addresses = {email, *[al["email"] for al in a["aliases"]]}
        return {
            **a,
            "enabled": bool(a["enabled"]),
            "domain": email.split("@", 1)[1],
            "mailing_lists": sorted(n for n, ml in self.lists.items() if addresses & set(ml["recipients"])),
            "created_at": "2026-09-08 10:00:00",
        }

    def groups__list_groups(self, search=None, start=0, limit=100) -> dict:
        emails = self._matching(self.groups, search, ("email", "description"))
        return {"items": [self._group(e) for e in emails[start : start + limit]], "total": len(emails)}

    def groups__add_alias(self, email, alias, description=None) -> dict:
        self._alias_add(self.groups, email, alias, description)
        return self._group(email)

    def groups__remove_alias(self, email, alias) -> dict:
        self._alias_remove(self.groups, email, alias)
        return self._group(email)

    def groups__set_alias_enabled(self, email, alias, enabled) -> dict:
        self._alias_set_enabled(self.groups, email, alias, enabled)
        return self._group(email)

    def groups__get_group(self, email) -> dict:
        return self._group(self._require(self.groups, email)["email"])

    def groups__create_group(
        self, email, description=None, aliases=None, members=None, disk_quota_gb=None, disable_receiving=None
    ) -> dict:
        self._require_active_domain(email)
        if email in self.groups:
            frappe.throw(f"{email} is already a Mail Group.", frappe.ValidationError)
        self.groups[email] = {
            "email": email,
            "description": description,
            "disable_receiving": bool(disable_receiving),
            "aliases": self._alias_rows(aliases),
            "members": list(members or []),
            "disk_quota_gb": self._disk_quota_gb(disk_quota_gb),
            "used_disk_bytes": 0,
        }
        for member in members or []:
            self._require(self.accounts, member)["groups"].append(email)
        return self._group(email)

    def groups__update_group(self, email, **changes) -> dict:
        self._require(self.groups, email).update({k: v for k, v in changes.items() if v is not None})
        return self._group(email)

    def groups__set_aliases(self, email, aliases=None) -> dict:
        self._require(self.groups, email)["aliases"] = self._alias_rows(aliases)
        return self._group(email)

    def groups__set_members(self, email, members=None) -> dict:
        group = self._require(self.groups, email)
        group["members"] = list(members or [])
        for account in self.accounts.values():
            account["groups"] = [g for g in account["groups"] if g != email]
        for member in group["members"]:
            self._require(self.accounts, member)["groups"].append(email)
        return self._group(email)

    def groups__delete_group(self, email) -> None:
        self._require(self.groups, email)
        del self.groups[email]

    def _group(self, email: str) -> dict:
        g = self.groups[email]
        return {
            **g,
            "domain": email.split("@", 1)[1],
            "members": sorted(g["members"]),
            "created_at": "2026-09-08 10:00:00",
        }

    def mailing_lists__list_mailing_lists(self, search=None, start=0, limit=100) -> dict:
        emails = self._matching(self.lists, search, ("email", "description"))
        return {"items": [self._list(e) for e in emails[start : start + limit]], "total": len(emails)}

    def mailing_lists__add_alias(self, email, alias, description=None) -> dict:
        self._alias_add(self.lists, email, alias, description)
        return self._list(email)

    def mailing_lists__remove_alias(self, email, alias) -> dict:
        self._alias_remove(self.lists, email, alias)
        return self._list(email)

    def mailing_lists__set_alias_enabled(self, email, alias, enabled) -> dict:
        self._alias_set_enabled(self.lists, email, alias, enabled)
        return self._list(email)

    def mailing_lists__get_mailing_list(self, email) -> dict:
        return self._list(self._require(self.lists, email)["email"])

    def mailing_lists__create_mailing_list(
        self, email, description=None, aliases=None, recipients=None
    ) -> dict:
        self._require_active_domain(email)
        if email in self.lists:
            frappe.throw(f"{email} is already a Mailing List.", frappe.ValidationError)
        self.lists[email] = {
            "email": email,
            "description": description,
            "aliases": self._alias_rows(aliases),
            "recipients": {r: True for r in recipients or []},
        }
        return self._list(email)

    def mailing_lists__update_mailing_list(self, email, description=None) -> dict:
        if description is not None:
            self._require(self.lists, email)["description"] = description
        return self._list(email)

    def mailing_lists__set_aliases(self, email, aliases=None) -> dict:
        self._require(self.lists, email)["aliases"] = self._alias_rows(aliases)
        return self._list(email)

    def mailing_lists__list_recipients(self, email, search=None, start=0, limit=200) -> dict:
        recipients = self._require(self.lists, email)["recipients"]
        rows = [
            {"email": r, "enabled": bool(v)}
            for r, v in sorted(recipients.items())
            if not search or search in r
        ]
        return {"items": rows[start : start + limit], "total": len(rows)}

    def mailing_lists__list_all_recipients(self, start=0, limit=1000) -> dict:
        rows = [
            {"mailing_list": email, "email": r, "enabled": bool(v)}
            for email, ml in sorted(self.lists.items())
            for r, v in sorted(ml["recipients"].items())
        ]
        return {"items": rows[start : start + limit], "total": len(rows)}

    def mailing_lists__add_recipients(self, email, recipients=None) -> dict:
        ml = self._require(self.lists, email)
        added = [r for r in recipients or [] if r not in ml["recipients"]]
        for r in added:
            ml["recipients"][r] = True
        return {"added": added, "recipient_count": len(ml["recipients"])}

    def mailing_lists__remove_recipients(self, email, recipients=None) -> dict:
        ml = self._require(self.lists, email)
        removed = [r for r in recipients or [] if r in ml["recipients"]]
        for r in removed:
            del ml["recipients"][r]
        return {"removed": removed, "recipient_count": len(ml["recipients"])}

    def mailing_lists__delete_mailing_list(self, email) -> None:
        self._require(self.lists, email)
        del self.lists[email]

    def _list(self, email: str) -> dict:
        ml = self.lists[email]
        return {
            "email": email,
            "domain": email.split("@", 1)[1],
            "description": ml["description"],
            "aliases": ml["aliases"],
            "recipient_count": len(ml["recipients"]),
            "created_at": "2026-09-08 10:00:00",
        }

    def meta__get_account_options(self) -> dict:
        return {
            "locales": [{"value": "en-US", "label": "en-US · English"}],
            "time_zones": [{"value": "Asia/Kolkata", "label": "Asia/Kolkata"}],
        }

    def _require_active_domain(self, email: str) -> None:
        """Suite Cloud creates objects only on a domain that is enabled and verified."""

        name = email.split("@", 1)[1]
        domain = self.domains.get(name)
        if not domain or not (domain["enabled"] and domain["is_verified"]):
            frappe.throw(
                f"Domain {name} is not active: enable it and verify its DNS records first.",
                frappe.ValidationError,
            )

    @staticmethod
    def _matching(store: dict, search, fields: tuple[str, ...]) -> list[str]:
        needle = (search or "").strip().lower()
        return sorted(
            key
            for key, obj in store.items()
            if not needle or any(needle in str(obj.get(f) or "").lower() for f in fields)
        )

    def _alias_add(self, store: dict, email: str, alias: str, description) -> None:
        obj = self._require(store, email)
        alias = alias.strip().lower()
        if alias == email:
            frappe.throw(f"{alias} is already the primary address.")
        if all(a["email"] != alias for a in obj["aliases"]):
            obj["aliases"].append({"email": alias, "enabled": True, "description": description})

    def _alias_remove(self, store: dict, email: str, alias: str) -> None:
        obj = self._require(store, email)
        if alias == email:
            frappe.throw("The primary address cannot be removed.")
        obj["aliases"] = [a for a in obj["aliases"] if a["email"] != alias]

    def _alias_set_enabled(self, store: dict, email: str, alias: str, enabled) -> None:
        rows = [a for a in self._require(store, email)["aliases"] if a["email"] == alias]
        if not rows:
            frappe.throw(f"Alias {alias} not found.", frappe.DoesNotExistError)
        rows[0]["enabled"] = bool(enabled)

    @staticmethod
    def _require(store: dict, key: str) -> dict:
        if key not in store:
            frappe.throw(f"{key} not found.", frappe.DoesNotExistError)
        return store[key]

    @staticmethod
    def _alias_rows(aliases) -> list[dict]:
        rows = []
        for a in aliases or []:
            if isinstance(a, dict):
                rows.append(
                    {
                        "email": a["email"],
                        "enabled": bool(a.get("enabled", True)),
                        "description": a.get("description"),
                    }
                )
            else:
                rows.append({"email": a, "enabled": True, "description": None})
        return rows


@contextmanager
def fake_suite_cloud(fake: FakeSuiteCloud | None = None):
    """Routes every Suite Cloud and Mailroom call made by the mail app to ``fake``; yields it."""

    from suite.mail import account_lifecycle, credentials, directory, health, mailroom, storage, suite_cloud
    from suite.mail.api import admin
    from suite.mail.doctype.user_settings.user_settings import UserSettings

    fake = fake or FakeSuiteCloud()
    cloud_client = FakeService(fake, "suite_cloud")
    mailroom_client = FakeService(fake, "mailroom")
    with ExitStack() as stack:
        for module in (suite_cloud, health):
            stack.enter_context(patch.object(module, "get_client", return_value=cloud_client))
        stack.enter_context(patch.object(suite_cloud, "build_client", return_value=cloud_client))
        for module in (mailroom, directory, admin, account_lifecycle, storage, credentials):
            stack.enter_context(patch.object(module, "get_client", return_value=mailroom_client))
        stack.enter_context(patch.object(UserSettings, "validate_jmap_settings"))
        yield fake
