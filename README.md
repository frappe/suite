<div align="center" markdown="1">

<img src="frontend/public/logo.svg" alt="Frappe Suite logo" width="80" height="80" />
<h1>Frappe Suite</h1>

**Original, intentionally designed productivity tools**

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](license.txt)
[![Tests](https://img.shields.io/github/actions/workflow/status/frappe/suite/suite-ci.yml?branch=develop&label=Tests)](https://github.com/frappe/suite/actions/workflows/suite-ci.yml)

</div>

<div align="center">
  <img width="1990" height="966" alt="image" src="https://github.com/user-attachments/assets/462b2529-d8f8-4346-835b-b5c390bc6d57" />
</div>

<br />

<div align="center">
  <a href="https://frappe.io">Website</a>
  ·
  <a href="https://docs.frappe.io">Documentation</a>
  ·
  <a href="https://discuss.frappe.io">Forum</a>
</div>

## Frappe Suite

Frappe Suite brings seven collaboration products into one Frappe app. Keep files, documents, spreadsheets, presentations, meetings, email, and calendars in one connected workspace.

| Product | What it does |
| --- | --- |
| [Drive](https://github.com/frappe/drive) | Store, organize, share, and preview files |
| [Writer](https://github.com/frappe/writer) | Create and collaborate on documents |
| [Sheets](https://github.com/frappe/sheets) | Build collaborative spreadsheets |
| [Slides](https://github.com/frappe/slides) | Create and present slide decks |
| [Meet](https://github.com/frappe/meet) | Run video meetings |
| [Mail](https://github.com/frappe/mail) | Manage email in a modern client |
| [Calendar](https://github.com/frappe/calendar_app) | Plan events and manage schedules |

## Mail Servers, Mailroom and Suite Cloud

Suite does not run or administer a mail server itself. The servers are Stalwart clusters managed by
[Mailroom](https://github.com/frappe/mailroom). [Suite Cloud](https://github.com/frappe/suite_cloud)
manages the site as a customer. A Suite site is one tenant of each, and calls each directly:

- **End users** read and send mail straight against the cluster over JMAP, with an app password
  minted for each account. Suite only needs the cluster's URL for that.
- **Every admin change** (domains, accounts, passwords, groups, mailing lists) goes to Mailroom.
  Mailroom checks that the site owns what it is touching and pushes the change to the cluster. The
  site never holds cluster admin credentials.
- **The site's plan, status and emails** are Suite Cloud's. Only Suite Cloud can suspend the whole
  site. A suspension in Mailroom stops only the mail administration.

You give a site three values: `suite_cloud_url`, `suite_cloud_tenant` and `suite_cloud_secret`. Set
them as top-level keys in `site_config.json`, the only place they are read from.
`get_suite_cloud_config` in `suite/suite_core/utils.py` reads them.

Suite Cloud supplies the rest: Mailroom's URL, the site's tenant id and secret at Mailroom, and the
JMAP URL. The site saves them in Mail Settings, with the secret encrypted and the JMAP URL as
`server_url`. `verify_ssl` is also in Mail Settings. On such a site nobody edits the Mailroom
connection or the JMAP URL: the form shows them read-only and a save keeps what Suite Cloud gave.

- **Validate Suite Cloud Credentials** in Suite Settings checks the credentials and reads the mail
  settings again. Suite Cloud calls it after it sets up a site or changes one of its secrets.
- **When the site has no mail settings, or Mailroom refuses its secret**, the site asks Suite Cloud
  and uses the answer at once. A background job then saves it. The job replaces the JMAP URL only
  when none is set. If the answer does not help, the site asks again after a minute.
- **When the site config names another tenant**, the saved mail settings are no longer used,
  because they belong to the old one. The site asks Suite Cloud again.

A site with no Suite Cloud value in its site config takes its Mailroom connection from an admin,
who enters the Mailroom URL, Mail Tenant and Mail Tenant Secret in Mail Settings. The site checks
them with Mailroom when they are saved: refused credentials are not saved, and Mailroom's JMAP URL
becomes the site's, read-only from then on. Without a Mailroom connection the JMAP URL is the
admin's to set, in Mail Settings only: the site config does not name the mail server. Once the site
config has Suite Cloud, its connection replaces the entered one. A connection that Suite Cloud gave
is cleared when Suite Cloud is removed.

Update Suite Cloud to a release that has `tenant.get_mail_settings` before you update Suite. With an
older one, users can still read and send mail, but the mail admin features do not work.

The two halves stand apart. Mail and Calendar need only the JMAP server: a site with `server_url`
and no mail directory is fully usable by anyone who has an account. Mail administration and Mail
accounts need the mail directory, which is Mailroom: through Suite Cloud, or through a
connection entered in Mail Settings. `suite.mail.is_directory_configured` tells which a site is.
Without a directory the Mail pages of the dashboard are hidden from admins, their routes lead back
to the mailbox, and every endpoint in `suite/mail/api/admin.py` refuses.

A site without a mail directory still has users, who sign in with their own email and have no Mail account. An admin invites them, or adds one directly in Admin → Users: Suite shows a temporary password once, and the user must change it at first sign-in. With signup allowed in Suite Settings, a visitor whose email is at one of the Signup Domains asks for an invitation on the signup page. The link in that email proves the address is theirs. Invitations and signup need an outgoing Email Account.

A site with an entered connection and no Suite Cloud manages its accounts as one with Suite Cloud
does, and every user needs a business mailbox. Three things stay Suite Cloud's alone. Such a site has
no plan, so Drive keeps its own quotas and does not count Mail usage. Nobody can suspend it. And it
sends its own emails through its Email Account.

Suite's own emails, such as invites, password resets and share notices, go through `suite/suite_core/suite_email.py`. On a site connected to Suite Cloud, Suite names the email and its parameters, and Suite Cloud sends it from its own template. A site without Suite Cloud renders it from the templates in `suite/templates/emails/` and sends it through its own Email Account. Any other mail of the site, such as Frappe's own notifications, always goes through an Email Account the site owner sets up.

The two clients are in `suite/mail/suite_cloud/` and `suite/mail/mailroom/`, and share
`suite/mail/tenant_client.py`. The rest of Mail uses the mail directory in `suite/mail/directory.py`.
The Admin Dashboard's endpoints are in `suite/mail/api/admin.py`.

Sites that deployed servers through Suite itself, before Suite Cloud did that, keep those tables.
Suite Cloud and Mailroom cannot manage that data. Do not install them on such a site, because they
would reuse some of its tables.

## Agents

`skills/` holds skills that show an agent how to work in Drive, Writer, Sheets and Slides. They cover two ways in: HTTP with an API key, which works for every user, and the `call_method` tool on Frappe's MCP server, which Frappe gives only to a System User. Suite lets its own roles connect to the MCP server when it is installed. On an older site that doesn't let them in, the user's agent installs the skills as below.

- From Frappe v16.64.0, the MCP server serves them: an MCP client lists them with `skills/list`, and `frappectl skill list` shows them.
- On an older Frappe, or for an agent that calls over HTTP, install them into the agent with `npx skills add frappe/suite`.
- The full guides are also on every site, at `/api/suite/writer/agent-guide`, `/api/suite/sheets/agent-guide` and `/api/suite/slides/agent-guide`.

## Under the Hood

- [**Frappe Framework**](https://github.com/frappe/frappe): Provides the database, authentication, permissions, realtime events, and APIs shared by Drive, Writer, Sheets, Slides, Meet, Mail, and Calendar.
- [**Frappe UI**](https://github.com/frappe/frappe-ui): Power the interface and reusable components across every Suite product.
- [**Yjs**](https://github.com/yjs/yjs): Keeps documents in Writer and spreadsheets in Sheets synchronized during realtime collaboration.
- [**mediasoup**](https://github.com/versatica/mediasoup): Powers Meet's WebRTC selective forwarding unit for group video calls.

## Migrating from the Standalone Apps

Frappe Suite ships the same modules and DocTypes as the standalone apps, so it cannot be installed on a site that still has any of them — installation aborts with a message listing the conflicting apps. To move an existing site to Suite:

1. **Take a backup of the site**, including files.
2. **Uninstall all the standalone apps** (Drive, Writer, Sheets, Slides, Meet, Mail, Calendar). Uninstalling deletes each app's data on the site, which is why the backup comes first.
3. **Install Frappe Suite.**
4. **Restore the backup.** Suite uses the same tables, so the restored data is picked up as-is.

**Drive is the exception.** Suite does not migrate data from standalone Drive. Drive starts empty in Suite, and the files, folders, and shares from standalone Drive are not carried over. Download the files you need from standalone Drive before uninstalling it, then upload them to Suite.

The same steps apply to sites hosted on [Frappe Cloud](https://frappecloud.com): download a backup from the site dashboard (**Backups**), remove the standalone apps from the **Apps** tab, install Frappe Suite, and then restore the backup from **Backups → Restore**.

### Migrating with bench

```bash
# 1. Back up the site along with its public and private files
bench --site yoursite backup --with-files

# 2. Uninstall every standalone app present on the site
#    (run only the lines for the apps your site actually has)
bench --site yoursite uninstall-app drive
bench --site yoursite uninstall-app writer
bench --site yoursite uninstall-app sheets
bench --site yoursite uninstall-app slides
bench --site yoursite uninstall-app meet
bench --site yoursite uninstall-app mail
bench --site yoursite uninstall-app calendar_app

# 3. Install Frappe Suite
bench get-app https://github.com/frappe/suite
bench --site yoursite install-app suite

# 4. Restore the backup taken in step 1
bench --site yoursite restore sites/yoursite/private/backups/<timestamp>-database.sql.gz \
	--with-public-files sites/yoursite/private/backups/<timestamp>-files.tar \
	--with-private-files sites/yoursite/private/backups/<timestamp>-private-files.tar
```

The restored database still lists the standalone apps as installed, so point the site at Suite and migrate:

```bash
bench --site yoursite remove-from-installed-apps drive
bench --site yoursite remove-from-installed-apps writer
bench --site yoursite remove-from-installed-apps sheets
bench --site yoursite remove-from-installed-apps slides
bench --site yoursite remove-from-installed-apps meet
bench --site yoursite remove-from-installed-apps mail
bench --site yoursite remove-from-installed-apps calendar_app
bench --site yoursite install-app suite
bench --site yoursite migrate
```

## Development Setup

Install [Bench](https://github.com/frappe/bench) and create a Frappe site by following the [Frappe Framework installation guide](https://docs.frappe.io/framework/user/en/installation).

From your bench directory, get and install Suite:

```bash
bench get-app https://github.com/frappe/suite
bench new-site suite.localhost --install-app suite
bench start
```

In a separate terminal, install frontend dependencies and start the development server:

```bash
cd apps/suite
pnpm install
pnpm dev
```

To create a production build instead:

```bash
bench build --app suite
```

#### Meet SFU

Meet requires a separate mediasoup SFU server for video calls. Follow the [Frappe Meet SFU setup guide](suite/meet/sfu-server/README.md) to configure and run it.

### Code coverage

From the repo root, run `pnpm test:ci` to test both Vitest projects and write combined
coverage to `frontend/test-results/coverage/` (Cobertura XML, LCOV and JSON summary), plus
`frontend/test-results/junit.xml`. The exact legacy failure manifest is still enforced.
Coverage includes unexecuted source files, excludes test fixtures and declarations,
and has no percentage threshold. CI fails if any eligible production JS, TS or Vue
source is missing from the report. `pnpm test:coverage-reporting` also checks that
representative untested TS and Vue files retain executable lines at zero coverage
through the real package and icon resolvers.

From the bench directory, run
`COVERAGE_RCFILE="$PWD/apps/suite/.coveragerc" bench --site <test-site> run-tests --app suite --coverage`.
Frappe writes `sites/coverage.xml`; Suite's config enables branch coverage and
excludes test code from the report. CI uploads both reports and the trusted
`coverage-report.yml` workflow updates the PR description. Missing reports remain
unavailable; deltas use the latest successful scheduled run on the base branch.
Exclusion changes also change the denominator, so old baseline percentages may
not be comparable until a new baseline is collected.

### Releasing

The version lives in `suite/__init__.py`. To release, open a pull request that only
raises `__version__`. When it merges into `develop`, the `release.yml` workflow tags
that commit `v<version>` and publishes a GitHub release. After the first release, the
notes list the pull requests since the previous one. Before `1.0.0` the last number is a
plain counter: `0.1.0`, `0.1.1`, `0.1.2`.

## Contributing

Contributions are welcome. Please open an issue to report a bug or propose a change before submitting a pull request.

- [Report an issue](https://github.com/frappe/suite/issues)
- [Report a security vulnerability](https://frappe.io/security)
- [Frappe contribution guidelines](https://github.com/frappe/erpnext/wiki/Contribution-Guidelines)

## License

Frappe Suite is licensed under the [GNU Affero General Public License v3](license.txt).

<br />

<div align="center">
  <a href="https://frappe.io" target="_blank">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://frappe.io/files/Frappe-white.png">
      <img src="https://frappe.io/files/Frappe-black.png" alt="Frappe Technologies" height="28" />
    </picture>
  </a>
</div>
