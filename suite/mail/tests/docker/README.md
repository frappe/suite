# Stalwart for mail/calendar integration tests

The backend tests in `suite/mail/tests/` and `suite/calendar/tests/` come in two kinds:

- **Directory tests** (`test_suite_cloud_directory.py`, `test_suite_cloud_client.py`,
  `test_mailroom.py`) replace Suite Cloud and Mailroom, for example with
  `suite/mail/tests/fake_suite_cloud.py`, and need no server at all. A plain
  `bench run-tests --app suite` runs them.
- **Live tests** (everything built on `StalwartIntegrationTestCase` in `suite/mail/tests/base.py`)
  send and read real mail over JMAP. They need a Stalwart and something that creates accounts on
  it: the local stand-in for Suite Cloud and Mailroom, or the real two. Test classes skip
  themselves when the site has no mail server configured, so the default run stays green.

## Live tests in CI

The **Mail and Calendar Live** job of `suite-ci.yml` runs every live test on pull requests that
change `suite/mail`, `suite/calendar` or `suite/suite_core`, and on every push to develop. It boots
the standalone container below and turns on the local stand-in (`suite/mail/dev_suite_cloud.py`),
which answers the directory calls and makes each account on the container. CI does not run
against a real Mailroom.

The stand-in keeps aliases, groups, mailing lists and send-only addresses to itself, so a test
that needs one of them on the mail server calls `require_mailroom()` and skips here. Run those
against Suite Cloud and Mailroom.

To run the same on a developer-mode site, start the container, set Mail Settings' Server URL to
`http://127.0.0.1:8080` with Verify SSL off, and then:

```sh
bench --site <site> set-config allow_tests true
bench --site <site> set-config developer_mode 1
bench --site <site> set-config suite_cloud_fake 1
bench --site <site> set-config mute_emails 1
bench --site <site> set-config --parse mail \
  '{"server_url": "http://127.0.0.1:8080", "username": "admin", "password": "admin", "verify_ssl": 0}'
bench --site <site> clear-cache
```

## Live tests against Suite Cloud and Mailroom

Use three sites, which can be on one bench: one for Suite, one for `suite_cloud`, and one for
`mailroom`. `suite_cloud` and `mailroom` cannot share a site, because both have a DocType named
DNS Record.

1. On the Mailroom site, register a cluster and bootstrap a node as Mailroom's README describes.
2. On the Suite Cloud site, connect to Mailroom as its `docs/mailroom.md` describes. Then create a
   Suite Tenant for the Suite site in the desk, and its Mail Tenant.
3. Point the Suite site's site config at Suite Cloud.

Test domains are made-up `*.example.test` names. They can neither publish the TXT record Mailroom
asks for as proof of control nor verify DNS records. Turn on **Skip Domain Verification** in
Mailroom Settings (on a development site only). Then run these commands:

```sh
bench --site <site> set-config allow_tests true
bench --site <site> set-config mute_emails 1  # unless the site has an outgoing Email Account
bench --site <site> set-config suite_cloud_url 'http://<suite cloud site>:8000'
bench --site <site> set-config suite_cloud_tenant '<tenant id>'
bench --site <site> set-config suite_cloud_secret '<secret>'
bench --site <site> clear-cache
```

The site takes its JMAP URL from Mailroom and saves it in Mail Settings. Test data uses unique
per-run names, so repeated runs against the same cluster are fine; cleanup is best-effort.

## A standalone Stalwart container

The compose file here boots a plain Stalwart: the one CI tests against, and one to explore JMAP
by hand. No Mailroom manages it, so only the local stand-in can create accounts on it.

## Start Stalwart

```sh
cd apps/suite/suite/mail/tests/docker
echo "127.0.0.1 mail.example.test" | sudo tee -a /etc/hosts  # once
./start-stalwart.sh
```

The JMAP session advertises URLs at `https://mail.example.test` (the bootstrap
`serverHostname`), so that name must resolve to the container and its TLS listener is
published on 443 (self-signed; the tests run with `verify_ssl: 0`).

This boots `stalwartlabs/stalwart` on `http://127.0.0.1:8080` with recovery admin
`admin:admin`, applies `bootstrap.ndjson` through `stalwart-cli` (downloaded on the
fly), and restarts the container — the same sequence the production deploy playbook
performs. Override with `STALWART_VERSION`, `STALWART_CLI_VERSION`,
`STALWART_ADMIN_USER`, `STALWART_ADMIN_PASSWORD`, or `STALWART_HTTP_PORT`.

## Run the tests

```sh
bench --site <site> run-tests --app suite --module suite.mail.tests.test_suite_cloud_directory
bench --site <site> run-tests --app suite --module suite.mail.tests.test_mail_flags_and_search  # live
```

For a full reset of the standalone container:

```sh
docker compose down -v && ./start-stalwart.sh
```
