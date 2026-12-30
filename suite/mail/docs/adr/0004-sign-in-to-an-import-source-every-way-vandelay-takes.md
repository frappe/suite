# Sign in to an import's source every way Vandelay takes

An import from a server (ADR 0002) signed in with a name and an app password only. It now signs in any of the four ways Vandelay 2.0.3 takes a sign-in, recorded on the import as `authentication`. No Vandelay change or upgrade was needed.

| `authentication` | Vandelay is told | The import keeps | Where it is offered |
|---|---|---|---|
| Password | `--auth-basic=<login>`, and `--auth-as=<mailbox>` for a password that acts as someone else, such as a master user's | the password | every server; `--auth-as` only at a mail or filter server of one's own |
| OAuth | `--auth-bearer`, with `--auth-user=<login>` at a mail or filter server | a refresh token | Gmail (mail, calendars, contacts), Outlook (mail) and Yahoo (mail) once the site holds a client; any server of one's own |
| Access Token | the same as OAuth | the token the person pasted | any server of one's own |
| Service Account | `--auth-service-account=<file>` and `--auth-user=<mailbox>` | the Google service account's JSON key | Gmail mail, from the desk, by a System Manager |

A password or token travels in the step's environment (`VANDELAY_PASSWORD`, `VANDELAY_TOKEN`), never in its command. A service account's key is written for the run to `service-account.json` in the import's own directory, readable by Suite's user alone, and goes with that directory. Whatever the import signs in with lives in the one `password` field, encrypted, and is deleted at the same moments a password is. `sources.PRESETS` says which ways each named server takes, the one to offer first leading; `sources.OWN_SERVER_AUTHENTICATIONS` says the same for a server of one's own.

**A service account's key is taken only on the desk.** Such a key reads any mailbox of its Google Workspace domain, and Suite cannot tell whose mailbox a person names. So only a System Manager starts an import with one, by adding an `Account Import` on the desk for the person it is for (`sources.DESK_AUTHENTICATIONS`). The import screen never offers it, `account_import.start` refuses it with `frappe.PermissionError` whoever asks, and the person it was made for cannot enter a key again on resume: once the key is gone, a System Manager starts a new import.

## OAuth

The person signs in at their provider in a browser window and consents; nothing they type reaches Suite. `account_import.sign_in` checks the import as `start` does and answers the provider's sign-in address; the provider sends the browser back to `/api/method/suite.mail.http.account_imports.finish_account_import_sign_in`, which swaps the code for a refresh token and starts the import. The sign-in is an authorization code flow with PKCE. Its state is a random value kept in the cache for ten minutes with the user, the verifier and the import to start, any client secret encrypted; it is used once, and refused for anybody else. The sign-in opens in a window of its own, so the window the person imports from stays on the import and follows it over the socket as it follows any other. That window did not start the import, so `finish_sign_in` publishes the `account_import_updated` event once the import is committed; otherwise it would learn of the import only as its job first runs, which a busy queue can put off.

**Whose OAuth client.** For Gmail, Outlook and Yahoo the addresses and scopes are in `oauth.ISSUERS`, and the client ID and secret are the site's own: an administrator registers an app at the provider with that redirect address and enters it once under Mail Settings › Account Import Sign-In. Until then the provider offers no OAuth, and Outlook, which takes nothing else, is not listed. The person then enters nothing: the provider's ID token says whose account it is, so a sign-in as another account than the one meant cannot be imported under the wrong name. For a server of one's own the person enters the authorization and token addresses, the client ID, an optional secret and the scopes, and the import keeps them; `get_imports` answers the redirect address to register.

Frappe Cloud's mail sign-in relay (Central's `email_oauth`) already holds verified Google and Microsoft apps, but it was not used: it sends the browser back only to Frappe's own Email Account callback, and hands the code only to a member of the site's Frappe Cloud team, which a person importing their mail is not.

**Tokens run out; Vandelay does not renew them.** Vandelay signs in with the token it is started with. So the import keeps the refresh token, and `transfer.SignIn` swaps it for a new access token before the count and before the read. Gmail ends an IMAP session when its token runs out, after about an hour, and Vandelay's reconnect is then refused. A read that ends refused once its token has run out, or is within five minutes of it, is run again with a new token and carries on from what the archive holds; a refusal of a token that has not run out is a refused sign-in. A token is taken to last a minute at the least, whatever its provider says: one that lasts five minutes or less would otherwise count as run out the moment it is handed over, and a sign-in refused for itself would be tried again until the import's time was up. A provider that replaces the refresh token on a refresh has the new one kept. This renewal was exercised against a stand-in, not a real hour-long Gmail read.

**Token addresses are reached only on the public internet.** A token address can be one a person entered. Suite posts to it through the egress proxy ADR 0002 added (`oauth.post`), following no redirect, so an address that resolves inside Suite's network, or comes to, is never connected to. The addresses of a client a person entered are looked up as the import is made, and not again before each refresh: the proxy is what keeps a refresh on the public internet, and a name that does not resolve for a moment ends the import as `Unreachable`, to be tried again, not as a refused sign-in.

## How a sign-in fails

This extends the wordings ADR 0002 lists; `vandelay.Run.is_sign_in_refused` is still the only place that reads them, and `TestVandelaySignIn` keeps the cases against the real binary.

- A token an IMAP server refuses ends as `the server refused the sign-in as <login>: …` when the server answers with a challenge or `[AUTHENTICATIONFAILED]`, else as `XOAUTH2 failed: server said NO: …` or `OAUTHBEARER failed: server said NO: …`; a master user's password as `PLAIN failed: server said NO: …`. These are refusals unless the answer is one Vandelay itself takes as passing, such as `[UNAVAILABLE]` or "try again" (`vandelay.MAY_PASS` mirrors its list).
- A server that takes no token, or no acting as someone else, at all ends as `server does not advertise AUTH=…`: a refusal, since no retry changes it.
- Google refusing a service account its token ends as `Google token for <mailbox> refused (http …)`: a refusal.
- A provider that turns a refresh down (`oauth.Refused`: `invalid_grant`, a client it no longer knows, a client this site no longer holds) fails the import as `Provider Refused`; one that cannot be asked, or answers 429 or 5xx (`oauth.Unreachable`), as `Unreachable`, which `retry` tries again with the sign-in kept.

A refused password or token is entered again on resume, as before. A refused OAuth sign-in or service account key is not resumed: Suite holds nothing to sign in with, so a new import is started, and what is already in the account is skipped.

## What was left out

- Exchange over EWS or Microsoft Graph, and JMAP and WebDAV sources: other kinds of source, not other ways to sign in.
- The Google calendar address (`https://apidata.googleusercontent.com/caldav/v2/`) is the one Vandelay's documentation gives. The Google contacts address (`https://www.googleapis.com/.well-known/carddav`) is the one Google names as where a client starts; Vandelay finds the address book from there by the principal the server answers. Neither was signed in to. The Google Cloud project behind the site's client needs the CalDAV API and the CardDAV API turned on. Nor were Gmail, Outlook or Yahoo signed in to with OAuth from here: that needs an app registered at each.
