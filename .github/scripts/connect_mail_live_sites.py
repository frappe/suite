"""Connect a Suite site to Suite Cloud, Suite Cloud to Mailroom, and Mailroom to a Stalwart.

The live mail and calendar tests then run against the real three instead of the local stand-in.
The three sites share one bench, and each reaches the next over HTTP, so the bench's web server
must answer for the Mailroom and Suite Cloud sites. Mailroom holds the Stalwart as an external
cluster, and Suite Cloud sends the tenant's emails through the Stalwart's relay listener.

Run it from the bench's sites directory with the bench's Python. The Mailroom and Suite Cloud
sites are named by their URLs: a bench serves a site at its name.
"""

import argparse
import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import frappe

MAIL_HOST = "mail.example.test"
MAILROOM_CLIENT = "suite-cloud@mailroom.internal"
TENANT_OWNER = "owner@example.test"
EMAIL_ACCOUNT = "Suite"
SENDER = "suite@example.test"
TENANT_TYPE = "Suite Site"


@dataclass(frozen=True)
class Credentials:
    id: str
    secret: str


@contextmanager
def site(name: str) -> Iterator[None]:
    frappe.init(name)
    frappe.connect()
    frappe.set_user("Administrator")
    try:
        yield
        frappe.db.commit()
    finally:
        frappe.destroy()


def site_of(url: str) -> str:
    """The site a bench serves at the URL: its host name."""

    return urlsplit(url).hostname or ""


def connect_mailroom(
    stalwart_url: str, stalwart_version: str, stalwart_user: str, stalwart_password: str
) -> Credentials:
    """Register the Stalwart as the default cluster and answer the API keys of a client user.

    Mailroom picks the names it sends by the version. Without one it assumes its own default release.
    """

    from frappe.core.doctype.user.user import generate_keys

    settings = frappe.get_single("Mailroom Settings")
    settings.skip_domain_verification = 1
    settings.save()

    cluster = frappe.get_doc(
        {
            "doctype": "Stalwart Cluster",
            "cluster_type": "External",
            "hostname": MAIL_HOST,
            "base_url": stalwart_url,
            "stalwart_version": stalwart_version,
            "admin_username": stalwart_user,
            "admin_password": stalwart_password,
            "enabled": 1,
        }
    ).insert()
    frappe.db.commit()
    cluster.connect()

    user = (
        frappe.get_doc(
            {
                "doctype": "User",
                "email": MAILROOM_CLIENT,
                "first_name": "Suite Cloud",
                "send_welcome_email": 0,
                "roles": [{"role": "Mailroom Client"}, {"role": "Mailroom Trusted Client"}],
            }
        )
        .insert()
        .name
    )
    secret = generate_keys(user)["api_secret"]
    return Credentials(frappe.db.get_value("User", user, "api_key"), secret)


def connect_suite_cloud(mailroom_url: str, client: Credentials, relay_port: int) -> Credentials:
    """Connect to Mailroom and answer the ID and secret of a tenant that has mail."""

    from suite_cloud.mailroom import tenants
    from suite_cloud.permissions import TENANT_ROLE

    frappe.get_doc(
        {
            "doctype": "Email Account",
            "email_account_name": EMAIL_ACCOUNT,
            "email_id": SENDER,
            "enable_outgoing": 1,
            "smtp_server": "127.0.0.1",
            "smtp_port": relay_port,
            "use_tls": 0,
            "use_ssl_for_outgoing": 0,
            "no_smtp_authentication": 1,
        }
    ).insert()

    settings = frappe.get_single("Suite Cloud Settings")
    settings.mailroom_url = mailroom_url
    settings.mailroom_api_key = client.id
    settings.mailroom_api_secret = client.secret
    settings.append("tenant_email_accounts", {"tenant_type": TENANT_TYPE, "email_account": EMAIL_ACCOUNT})
    settings.save()
    frappe.db.commit()
    settings.test_mailroom_connection()

    owner = (
        frappe.get_doc(
            {
                "doctype": "User",
                "email": TENANT_OWNER,
                "first_name": "Owner",
                "send_welcome_email": 0,
                "roles": [{"role": TENANT_ROLE}],
            }
        )
        .insert()
        .name
    )
    tenant = frappe.get_doc(
        {
            "doctype": "Suite Tenant",
            "title": "Mail Live Tests",
            "tenant_type": TENANT_TYPE,
            "user": owner,
            "contact_email": TENANT_OWNER,
        }
    ).insert()
    secret = tenant.new_secret
    frappe.db.commit()
    tenants.ensure_mail_tenant(tenant.name)
    return Credentials(tenant.name, secret)


def add_site_config(site_name: str, values: dict[str, str]) -> None:
    path = Path(site_name, "site_config.json")
    path.write_text(json.dumps(json.loads(path.read_text()) | values, indent=1))


def connect_suite() -> None:
    """Take the mail connection from Suite Cloud. The test Stalwart's certificate is self-signed."""

    frappe.db.set_single_value("Mail Settings", "verify_ssl", 0)
    frappe.get_single("Suite Settings").validate_suite_cloud_credentials()
    frappe.db.commit()
    frappe.clear_cache()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite-site", required=True)
    parser.add_argument("--suite-cloud-url", required=True)
    parser.add_argument("--mailroom-url", required=True)
    parser.add_argument("--stalwart-url", required=True)
    parser.add_argument("--stalwart-version", required=True)
    parser.add_argument("--stalwart-user", required=True)
    parser.add_argument("--stalwart-password", required=True)
    parser.add_argument("--relay-port", required=True, type=int)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    with site(site_of(args.mailroom_url)):
        client = connect_mailroom(
            args.stalwart_url, args.stalwart_version, args.stalwart_user, args.stalwart_password
        )
    with site(site_of(args.suite_cloud_url)):
        tenant = connect_suite_cloud(args.mailroom_url, client, args.relay_port)
    add_site_config(
        args.suite_site,
        {
            "suite_cloud_url": args.suite_cloud_url,
            "suite_cloud_tenant": tenant.id,
            "suite_cloud_secret": tenant.secret,
        },
    )
    with site(args.suite_site):
        connect_suite()


if __name__ == "__main__":
    main()
