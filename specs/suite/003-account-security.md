# Account security

Status: accepted

Scope: interactive sign-in, two-factor authentication (2FA), recovery and browser sessions
across all Suite apps on Suite Cloud and self-hosted sites. Applies per site. See the
[Admin dashboard](001-admin-dashboard.md) for roles, invitations, temporary passwords,
suspension and Mail access. Connecting an [external Frappe account](002-frappe-account.md)
does not sign anyone into Suite.

## Signing in

Offer **Sign in with a passkey** first, alongside email and password. Keep password
sign-in available where the site permits it. After success, return to the requested
local destination. Never redirect to an external address supplied during sign-in.

| Account state | What grants access |
| --- | --- |
| No method enrolled, enrollment optional or within grace | The site's existing sign-in requirements |
| No method enrolled, enrollment due | Complete existing sign-in requirements, then enroll before entering any app |
| At least one method enrolled | A verified passkey alone, or password followed by a registered passkey, security key or authenticator code |
| Enrolled, usual methods unavailable | Password and one unused recovery code, or the Admin recovery process below |

- A passkey requires device verification such as a PIN, fingerprint or face scan.
  A security key supporting verified passkeys works alone too. A touch-only key works
  only after a password. Suite receives no biometrics.
- After a valid password, offer only methods enrolled for this account, including
  **Use a recovery code** when codes remain. Accept six-digit time-based one-time
  passwords (TOTP) from authenticator apps. Reject reuse within the validity window.
- Canceling a prompt, using an unsupported browser or losing a device leaves the other
  eligible methods available. Never downgrade an enrolled account to password alone.
  Before proof of identity, errors must not disclose accounts or enrolled methods.
- Accept whatever name Frappe's own login accepts: an email address, `Administrator`, or a
  username or mobile number where the site allows those, or an LDAP name and password.
- Offer Frappe's emailed sign-in link where the site allows it. Like a provider, the link vouches
  for the person, never for their second factor. Where Frappe's own 2FA covers someone without a
  method, ask for the code Frappe sends.
- When the site's rule says a password has expired, a password sign-in emails Frappe's reset
  link and goes no further. This comes before the second factor, so no recovery code is spent.
- Every new sign-in requires the applicable checks. No remembered-device exemption, and no
  SMS or email codes beyond those a site's own Frappe 2FA sends. Existing valid sessions can resume.
- Passkeys work only for the site's configured WebAuthn relying party and trusted
  origins. Isolate sites even on sibling domains. On a custom domain where an existing
  passkey cannot work, offer the site's trusted sign-in address and other eligible
  methods. Warn Admins before a domain change that requires re-enrollment.

## Account → Security

Show enrollment status, registered methods and the recovery code count. Password
controls and active sessions are in Account → Profile. Recommend a passkey. Explain which methods work without a password.

- Allow multiple passkeys and security keys. Never ask for a name when adding one:
  name it after its provider (from the AAGUID), else the browser and OS, else its
  kind. Let people rename and remove each one and see when it was added and last used. Reject a credential already registered
  to another account. Removing it stops Suite accepting it immediately.
- To set up an authenticator, show a QR code and manual secret. Confirm with a valid
  code. Keep an existing authenticator working until its replacement is confirmed.
- Require fresh proof before adding, replacing or removing a method, changing a password,
  generating codes or turning off 2FA. For enrolled users require a verified passkey
  or password plus an existing factor. A signed-in browser alone is insufficient.
  A touch-only security key counts beside the password, never alone.
  For first enrollment, require fresh primary authentication. Proof from the password alone
  stops counting in every session once the person enrolls, also when two sessions enroll at once.
  Proof belongs to one browser session: a request signed with an API key or app token has none.
- Count only confirmed methods. Canceling setup leaves the prior state intact.
  On first enrollment issue recovery codes and prompt the person to save them.
  Allow copying or downloading once. Thereafter show only the remaining count.
  Generating a new set invalidates the entire previous set immediately.
- Recovery codes do not count as enrolled methods. If policy requires enrollment,
  require a replacement before removing the last method. Otherwise require explicit
  confirmation to turn off 2FA, invalidate recovery codes and sign out other sessions.
- In Profile, show device or browser, last activity and the current session. Allow signing out
  one session or all other sessions. Revoked sessions lose access across apps,
  including open realtime connections.

## Admin → Security

Default to **Optional**. An Admin can require enrollment for **Admins only** or
**Everyone**. Show the affected people and effective deadline before saving.
Require fresh proof before saving a policy, as for a member reset.
Allow a grace period in days, including zero for immediate enforcement. Time already used
  still counts when the period changes, so say how many people that leaves with none.

- Grace starts when a person first becomes subject to the requirement, including on
  promotion or account activation. Show the deadline at sign-in and in settings.
  Signing in again does not restart it. Enrolled people always verify, even in grace.
- Someone covered by Frappe's own 2FA must enroll even where Suite's policy is Optional, and
  gets no grace period. Show them as required and overdue, and do not offer to turn 2FA off.
  `Administrator` is the exception: neither rule forces it to enroll, so one account can always
  get in to repair the site. It still needs the code Frappe's 2FA asks for.
- At the deadline, existing sessions also lose ordinary access until enrollment.
  Allow only the required setup, recovery and sign-out actions, and send every other page
  to setup. Preserve invitation,
  temporary-password and account setup restrictions. Complete a mandatory password
  change before enrolling. Suspension takes precedence throughout.
- Relaxing policy leaves existing methods and protections in place. Admins can see
  who is enrolled, in grace or overdue, without seeing secrets or recovery codes.
- Before enabling enforcement, show how the last Admin can recover access. Require
  a confirmed method and saved recovery codes for the Admin enabling a policy that
  covers them. A sole Admin who loses everything needs verified site-operator recovery.

## Recovery

A password reset changes only the password. It never clears factors, satisfies a
second-factor challenge or grants unrestricted access through an automatic sign-in.
An invitation or replacement temporary password cannot clear existing enrollment.

A recovery code replaces the second factor for one password sign-in. Consume it
atomically, show how many remain and prompt the person to replace lost methods.
Allow that fresh recovery proof to authorize replacement during the recovery flow.

When no method or code is available, another Admin must verify the person's identity
outside the locked account, authenticate again and record a reason. No self-reset.
Revoke existing sessions, API keys, app tokens, pending challenges, methods and codes. Require fresh primary
authentication and a single-use, expiring recovery authorization delivered through
the verified channel. Restrict access to re-enrollment until a new method is confirmed
and new codes issued, even on optional sites. An expired authorization leaves the
account restricted. Email access alone cannot recover 2FA.
Where a site turned password sign-in off and does not use LDAP, a password someone still has here
keeps counting for this and for confirming their identity. It never signs them in by itself.

Notify the account owner of method changes, recovery code use or regeneration,
password changes and Admin resets. Record policy changes, authentication outcomes,
recovery and session revocation with time, actor, affected account and result.
Never include passwords, codes, enrollment secrets or recovery links in logs.

## Enforcement and release checks

Frappe remains the session authority. Apply the same decision to Suite and Frappe
login pages, direct login requests, Mail, social sign-in callbacks and any path that
creates a user session. An external sign-in alone cannot waive Suite verification:
someone with a second factor verifies it on Suite's login page after the provider.
Someone without one signs in as stock Frappe allows: Frappe's own 2FA setting covers passwords
only, so no Frappe code is asked after a provider sign-in. They must still enroll before
entering any app.
Preserve stricter existing site controls and existing Frappe 2FA enrollments during
rollout. Where Frappe's own 2FA covers someone with no method yet, their password alone
must not sign them in: ask for the code Frappe sends them, then enroll them. Never silently replace a configured factor or require duplicate verification
of the same factor.

- Before verification, deny ordinary app, API and realtime access. Recheck account
  status and policy at completion. Reject expired, replayed, wrong-site or wrong-account
  challenges, including simultaneous attempts. Rate-limit sign-in, verification and
  recovery attempts. A refused recovery must not tell whether the password was right. Encrypt TOTP secrets and store only hashes of recovery codes.
- Known limits. Suite has no screen for changing a site's domain, so the warning before a change
  that requires re-enrollment comes with that screen. A social sign-in waiting for its second factor is not tied to the browser
  that started it. The deadline is shown after a password sign-in and in settings, not after a
  provider sign-in or an emailed link.
- WebDAV must reject account passwords whenever a second factor is required or
  enrollment is overdue, including cached passwords. Preserve separately authorized
  WebDAV API credentials and Mail app passwords under their existing controls.
  Neither can create a browser session. Suspension still blocks all access.
- Verify on both deployment types with new and existing accounts, including an
  existing Frappe 2FA user. Exercise passkey cancellation, fallback, lost devices,
  reset links, concurrent code reuse, grace expiry in an open session, Admin promotion,
  suspension mid-challenge and access from a different site or untrusted origin.
