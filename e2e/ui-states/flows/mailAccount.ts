import { expect, type Page } from "@playwright/test";
import { demoUser, identityOf, openDemoScene, personalAccount } from "../demo";
import { defineFlow, setupFlow } from "../flow";
import type { BaseScene } from "../scene";

type Event =
	| { type: "SUBMIT_SLOW" }
	| { type: "LOGIN_GOES_THROUGH" }
	| { type: "SUBMIT_WRONG" }
	| { type: "FORGOT_PASSWORD" }
	| { type: "SEND_RESET_SLOW" }
	| { type: "RESET_REFUSED" }
	| { type: "SEND_RESET" }
	| { type: "OPEN_BAD_RESET_LINK" }
	| { type: "OPEN_RESET_LINK" }
	| { type: "OPEN_SIGNUP_CLOSED" }
	| { type: "SIGNUP_OPENS" }
	| { type: "CREATE_ACCOUNT" }
	| { type: "NEXT_NAME" }
	| { type: "NEXT_TAKEN_USERNAME" }
	| { type: "NEXT_USERNAME" }
	| { type: "NEXT_BACKUP_EMAIL" }
	| { type: "SIGN_UP" }
	| { type: "OPEN_BAD_INVITE" }
	| { type: "OPEN_INVITE" }
	| { type: "OPEN_EXPIRED_INVITE" }
	| { type: "OPEN_PROFILE" }
	| { type: "LOG_OUT" }
	| { type: "CONFIRM_LOG_OUT" }
	| { type: "PHONE_WIDTH" }
	| { type: "OPEN_EXPORTS" }
	| { type: "OPEN_EXPORTS_SLOW" }
	| { type: "EXPORTS_FAIL" }
	| { type: "OPEN_EXPORTS_FILLED" };

const machine = setupFlow<Event>().createMachine({
	id: "mailAccount",
	initial: "login",
	states: {
		login: {
			meta: { description: "Signed out at /mail/login: \"Sign in to your account\" with Email, Password, Forgot password? and Log In. Sign-up is closed on this site, so there is no link to create an account." },
			on: {
				SUBMIT_SLOW: "loggingIn",
				SUBMIT_WRONG: "loginFailed",
				FORGOT_PASSWORD: "forgotPassword",
				OPEN_BAD_RESET_LINK: "resetLinkInvalid",
				OPEN_RESET_LINK: "resetPasswordForm",
				OPEN_SIGNUP_CLOSED: "signupClosed",
				SIGNUP_OPENS: "loginWithSignup",
				OPEN_BAD_INVITE: "inviteLinkInvalid",
				OPEN_INVITE: "invite",
				OPEN_EXPIRED_INVITE: "inviteExpired",
			},
		},
		loggingIn: {
			meta: { description: "Log In pressed while the server answers: the button shows a spinner." },
			on: { LOGIN_GOES_THROUGH: "signedIn" },
		},
		signedIn: {
			meta: { description: "Signed in: Maya lands in her Inbox." },
			on: {
				OPEN_PROFILE: "profile",
				OPEN_EXPORTS: "exportsEmpty",
				OPEN_EXPORTS_SLOW: "exportsLoading",
				OPEN_EXPORTS_FILLED: "exportsFilled",
			},
		},
		loginFailed: {
			meta: { description: "A wrong email or password: the form stays filled and \"Invalid login credentials\" shows in red above Log In." },
		},
		forgotPassword: {
			meta: { description: "\"Reset Password\": an Email field, Send Reset Link, and \"Remember your password? Log in.\"" },
			on: { SEND_RESET_SLOW: "resetSending", SEND_RESET: "resetLinkSent" },
		},
		resetSending: {
			meta: { description: "Send Reset Link pressed: the button shows a spinner while the server answers." },
			on: { RESET_REFUSED: "resetUnknownAddress" },
		},
		resetUnknownAddress: {
			meta: { description: "An address with no account: \"User jordan@northwind.test does not exist.\" in red. Anyone signed out can learn this way which addresses have accounts." },
		},
		resetLinkSent: {
			meta: { description: "The link was sent: the form is replaced by one sentence naming the address it went to. There is no way back to Log In from here. Sending a real link would change Maya's account, so the answer is shaped." },
		},
		resetLinkInvalid: {
			meta: { description: "A reset link that does not work (used, expired or mistyped) sends the user to the Reset Password form without a word about the link." },
		},
		resetPasswordForm: {
			meta: { description: "A working reset link: the email it is for, read-only, then New Password and a Confirm button. There is no second field to repeat the password. A real link would change Maya's account, so the key check is shaped." },
		},
		signupClosed: {
			meta: { description: "/mail/signup while sign-up is closed: the page goes to Log In and says nothing about why." },
		},
		loginWithSignup: {
			meta: { description: "Log In when the site allows sign-up: \"New member? Create an account.\" under the form. This site has sign-up closed, so its setting is shaped." },
			on: { CREATE_ACCOUNT: "signupName" },
		},
		signupName: {
			meta: { description: "\"Create a new account\", step one: First Name and Last Name, Next, and a link back to Log In." },
			on: { NEXT_NAME: "signupUsername" },
		},
		signupUsername: {
			meta: { description: "Step two: a username, an @ sign and the domain, which is read-only when the site offers one domain. Back returns to the names." },
			on: { NEXT_TAKEN_USERNAME: "signupUsernameTaken", NEXT_USERNAME: "signupBackupEmail" },
		},
		signupUsernameTaken: {
			meta: { description: "A username already in use: \"Username already taken.\" in red above Next, and the step stays." },
		},
		signupBackupEmail: {
			meta: { description: "Step three: Backup Email, where the verification code goes." },
			on: { NEXT_BACKUP_EMAIL: "signupPassword" },
		},
		signupPassword: {
			meta: { description: "Step four: Password, and the button now says Sign Up." },
			on: { SIGN_UP: "signupCode" },
		},
		signupCode: {
			meta: { description: "Step five: Verification Code, the address it was sent to, Resend code, and Verify. Sign Up would create an account request and send mail, so its answer is shaped." },
		},
		inviteLinkInvalid: {
			meta: { description: "An invite setup link (/mail/signup/<key>) goes to the Join page. With a key that does not exist: \"This invitation link does not work\" and \"I already joined. Sign in\"." },
		},
		invite: {
			meta: { description: "A working invite: \"Join Northwind on Frappe Suite\", who sent it, the email and role, Accept invitation, and when the invite expires. The invitation is shaped." },
		},
		inviteExpired: {
			meta: { description: "An expired invite: \"This invitation has expired\", that invitations last 7 days and to ask Maya Chen for a new one, an Email Maya button, and \"I already joined. Sign in\". The invitation is shaped." },
		},
		profile: {
			meta: { description: "The profile page at desktop width is the phone's page inside the desktop layout: a header \"Profile\", Maya's card, then Account and Mail settings rows stretched across the whole pane. Log Out is below the fold." },
			on: { LOG_OUT: "logOutConfirm", PHONE_WIDTH: "profilePhone" },
		},
		profilePhone: {
			meta: { description: "The profile page at phone width, the width it was made for, with the bottom bar of Inbox, Search and Profile." },
		},
		logOutConfirm: {
			meta: { description: "Log Out asks first: \"Are you sure you want to log out?\" with a red Log Out." },
			on: { CONFIRM_LOG_OUT: "loggedOut" },
		},
		loggedOut: {
			meta: { description: "Logged out: the page goes to the site's generic /login (\"Sign In\", Continue, Login with Email Link), not to Mail's own \"Sign in to your account\" page." },
		},
		exportsLoading: {
			meta: { description: "Imports and exports, on the Export tab, while the list loads: the table header over placeholder rows." },
			on: { EXPORTS_FAIL: "exportsFailed" },
		},
		exportsFailed: {
			meta: { description: "The list failed: \"Could not load your exports\" under the table header, with a way to try again." },
		},
		exportsEmpty: {
			meta: { description: "Imports and exports with no export run: the Import and Export tabs, the Status filter, and \"No exports found.\"" },
		},
		exportsFilled: {
			meta: { description: "Account exports with one of each state: In progress, Completed, Failed and Queued badges, with when each started, the account, what it holds, its result, its file size and how long it stays, and a Download link on the completed one. The rows are shaped: the demo site has no exports." },
		},
	},
});

const PHONE = { width: 390, height: 844 };
const LOGIN = /\/api\/method\/login$/;
const RESET_LINK = /suite\.mail\.api\.account\.send_reset_password_link/;
const RESET_KEY = /suite\.mail\.api\.account\.get_user_for_reset_password_key/;
const SIGNUP_SETTINGS = /suite\.mail\.api\.get_signup_settings/;
const SIGNUP_DOMAINS = /suite\.mail\.api\.get_signup_domains/;
const SIGNUP = /suite\.mail\.api\.account\.signup$/;
const INVITATION = /\/api\/suite\/mail\/invitations\/[^/?]+(\?|$)/;
const EXPORT_HISTORY = /\/api\/suite\/mail\/account-exports\/history(\?|$)/;

function utc(minutesAgo: number): string {
	return new Date(Date.now() - minutesAgo * 60_000).toISOString().replace("T", " ").replace(/\.\d+Z$/, "");
}

function accountExport(name: string, status: string, minutesAgo: number, account: string) {
	const done = status === "Completed";
	return {
		name,
		account,
		status,
		stage: status === "In Progress" ? "Reading" : "",
		failure: status === "Failed" ? "Timed Out" : "",
		contents: ["Mail", "Calendars", "Contacts", "Filters"],
		mail_format: "Maildir",
		progress: status === "In Progress" ? 30 : done ? 100 : 0,
		messages_found: status === "In Progress" ? 2_407 : 0,
		messages_read: status === "In Progress" ? 1_180 : 0,
		messages: done ? 1_804 : 0,
		events: done ? 96 : 0,
		contacts: done ? 212 : 0,
		filters: done ? 3 : 0,
		items_failed: 0,
		size: done ? 191_266_406 : 0,
		is_downloadable: done,
		retries_left: 0,
		creation: utc(minutesAgo),
		completed_at: done || status === "Failed" ? utc(minutesAgo - 3) : null,
		expires_at: done ? utc(minutesAgo - 3 - 60 * 24 * 7) : null,
	};
}

async function shapeExportHistory(page: Page, account: string): Promise<void> {
	const rows = [
		accountExport("2b8q4a01c", "In Progress", 4, account),
		accountExport("2b8q4b02d", "Completed", 60 * 26, account),
		accountExport("2b8q4c03e", "Failed", 60 * 24 * 6, account),
		accountExport("2b8q4d04f", "Queued", 1, account),
	];
	await page.route(EXPORT_HISTORY, async (route) => {
		const status = new URL(route.request().url()).searchParams.get("status");
		const items = rows.filter((item) => !status || item.status === status);
		await route.fulfill({ json: { data: { items, total: items.length } } });
	});
}

async function answer(page: Page, url: RegExp, message: unknown): Promise<void> {
	await page.route(url, (route) => route.fulfill({ json: { message } }));
}

function invitation(expired: boolean) {
	return {
		backup_email: "jordan.lee@gmail.com",
		account: "jordan@northwind.test",
		is_verified: 0,
		is_expired: expired ? 1 : 0,
		workspace_name: "Northwind",
		workspace_logo: "",
		invited_by_name: identityOf("maya").name,
		invited_by_image: null,
		invited_by_email: identityOf("maya").email,
		is_admin: 0,
		sets_up_site: 0,
		expires_at: new Date(Date.now() + (expired ? -2 : 5) * 86_400_000).toISOString().replace("T", " ").replace(/\.\d+Z$/, ""),
	};
}

async function openInvite(scene: BaseScene, expired: boolean, heading: string): Promise<void> {
	await scene.page.route(INVITATION, (route) => route.fulfill({ json: { data: invitation(expired) } }));
	await scene.goto("/mail/signup/4c1e0b7a9d2f");
	await expect(scene.page.getByText(heading)).toBeVisible();
}

function button(page: Page, name: string) {
	return page.getByRole("button", { name, exact: true });
}

export const mailAccount = defineFlow<Event, BaseScene>({
	id: "mailAccount",
	title: "Mail account",
	source: "frontend/src/apps/mail/layouts/LoginLayout.vue",
	open: (browser) => openDemoScene(browser),
	machine,
	async enter(scene) {
		await scene.context.clearCookies();
		await scene.goto("/mail/login");
		await expect(scene.page.getByText("Sign in to your account")).toBeVisible();
		await expect(button(scene.page, "Log in")).toBeVisible();
	},
	events: {
		async SUBMIT_SLOW(scene) {
			const maya = demoUser("maya");
			await scene.page.getByLabel("Email").fill(maya.email);
			await scene.page.getByLabel("Password").fill(maya.password);
			await scene.hold(LOGIN);
			const asked = scene.page.waitForRequest(LOGIN);
			await button(scene.page, "Log in").click();
			await asked;
		},
		async LOGIN_GOES_THROUGH(scene) {
			await scene.lastHold.release();
			await expect(scene.page).toHaveURL(/\/mail\/account\/[^/]+\/mailbox\//, { timeout: 30_000 });
			await expect(scene.page.getByRole("button", { name: "Compose", exact: true })).toBeVisible();
		},
		async SUBMIT_WRONG(scene) {
			await scene.page.getByLabel("Email").fill("jordan@northwind.test");
			await scene.page.getByLabel("Password").fill("not-the-password");
			await button(scene.page, "Log in").click();
			await expect(scene.page.getByText("Invalid login credentials")).toBeVisible();
		},
		async FORGOT_PASSWORD(scene) {
			await scene.page.getByRole("link", { name: "Forgot password?" }).click();
			await expect(button(scene.page, "Send reset link")).toBeVisible();
		},
		async SEND_RESET_SLOW(scene) {
			await scene.page.getByLabel("Email").fill("jordan@northwind.test");
			await scene.hold(RESET_LINK);
			const asked = scene.page.waitForRequest(RESET_LINK);
			await button(scene.page, "Send reset link").click();
			await asked;
		},
		async RESET_REFUSED(scene) {
			await scene.lastHold.release();
			await expect(scene.page.getByText(/does not exist/)).toBeVisible({ timeout: 15_000 });
		},
		async SEND_RESET(scene) {
			await answer(scene.page, RESET_LINK, identityOf("maya").email);
			await scene.page.getByLabel("Email").fill(identityOf("maya").email);
			await button(scene.page, "Send reset link").click();
			await expect(scene.page.getByText(`We have sent an email to ${identityOf("maya").email}`)).toBeVisible();
		},
		async OPEN_BAD_RESET_LINK(scene) {
			await scene.goto("/mail/reset-password/9d8c7b6a5f4e");
			await expect(scene.page).toHaveURL(/\/mail\/reset-password$/);
			await expect(button(scene.page, "Send reset link")).toBeVisible();
		},
		async OPEN_RESET_LINK(scene) {
			await answer(scene.page, RESET_KEY, identityOf("maya").email);
			await scene.goto("/mail/reset-password/9d8c7b6a5f4e");
			await expect(scene.page.getByLabel("New Password")).toBeVisible();
			await expect(scene.page.getByLabel("Email")).toHaveValue(identityOf("maya").email);
		},
		async OPEN_SIGNUP_CLOSED(scene) {
			await scene.goto("/mail/signup");
			await expect(scene.page).toHaveURL(/\/mail\/login$/);
			await expect(button(scene.page, "Log in")).toBeVisible();
		},
		async SIGNUP_OPENS(scene) {
			await answer(scene.page, SIGNUP_SETTINGS, { allow_signup: 1 });
			await answer(scene.page, SIGNUP_DOMAINS, ["northwind.test"]);
			await scene.page.reload();
			await expect(scene.page.getByRole("link", { name: "New member? Create an account." })).toBeVisible();
		},
		async CREATE_ACCOUNT(scene) {
			await scene.page.getByRole("link", { name: "New member? Create an account." }).click();
			await expect(scene.page.getByLabel("First Name")).toBeVisible();
		},
		async NEXT_NAME(scene) {
			await scene.page.getByLabel("First Name").fill("Jordan");
			await scene.page.getByLabel("Last Name").fill("Lee");
			await button(scene.page, "Next").click();
			await expect(scene.page.getByLabel("Username")).toBeVisible();
		},
		async NEXT_TAKEN_USERNAME(scene) {
			await scene.page.getByLabel("Username").fill("maya");
			await button(scene.page, "Next").click();
			await expect(scene.page.getByText("Username already taken.")).toBeVisible({ timeout: 15_000 });
			await expect(scene.page.getByLabel("Username")).toBeVisible();
		},
		async NEXT_USERNAME(scene) {
			await scene.page.getByLabel("Username").fill(`jordan${Date.now().toString(36)}`);
			await button(scene.page, "Next").click();
			await expect(scene.page.getByLabel("Backup Email")).toBeVisible({ timeout: 15_000 });
		},
		async NEXT_BACKUP_EMAIL(scene) {
			await scene.page.getByLabel("Backup Email").fill("jordan.lee@gmail.com");
			await button(scene.page, "Next").click();
			await expect(button(scene.page, "Sign up")).toBeVisible();
		},
		async SIGN_UP(scene) {
			await answer(scene.page, SIGNUP, "8e1f2a3b4c");
			await scene.page.getByLabel("Password").fill("Lantern-Harbor-42");
			await button(scene.page, "Sign up").click();
			await expect(scene.page.getByLabel("Verification Code")).toBeVisible();
		},
		async OPEN_BAD_INVITE(scene) {
			await scene.goto("/mail/signup/4c1e0b7a9d2f");
			await expect(scene.page.getByText("This invitation link does not work")).toBeVisible();
		},
		async OPEN_INVITE(scene) {
			await openInvite(scene, false, "Join Northwind on Frappe Suite");
		},
		async OPEN_EXPIRED_INVITE(scene) {
			await openInvite(scene, true, "This invitation has expired");
		},
		async OPEN_PROFILE(scene) {
			await scene.goto(`/mail/account/${await personalAccount(scene.api)}/profile`);
			await expect(scene.page.getByText(identityOf("maya").name, { exact: true }).first()).toBeVisible();
			await expect(scene.page.getByText("Sending", { exact: true })).toBeVisible();
			await expect(button(scene.page, "Log Out")).toBeVisible();
		},
		async LOG_OUT(scene) {
			await button(scene.page, "Log Out").click();
			await expect(scene.page.getByText("Are you sure you want to log out?")).toBeVisible();
		},
		async CONFIRM_LOG_OUT(scene) {
			await scene.page.getByRole("dialog").getByRole("button", { name: "Log Out" }).click();
			await expect(scene.page).toHaveURL(/\/login\?redirect-to=/, { timeout: 15_000 });
			await expect(scene.page.getByText("Login with Email Link")).toBeVisible();
		},
		async PHONE_WIDTH(scene) {
			await scene.page.setViewportSize(PHONE);
			await scene.page.reload();
			await expect(scene.page.getByText("Search", { exact: true })).toBeVisible();
		},
		async OPEN_EXPORTS(scene) {
			await scene.goto("/mail/imports-exports?tab=export");
			await expect(scene.page.getByText("No exports found.")).toBeVisible();
		},
		async OPEN_EXPORTS_SLOW(scene) {
			await scene.hold(EXPORT_HISTORY);
			const asked = scene.page.waitForRequest(EXPORT_HISTORY);
			await scene.goto("/mail/imports-exports?tab=export");
			await asked;
			await expect(scene.page.getByText("Imports and exports").first()).toBeVisible();
		},
		async EXPORTS_FAIL(scene) {
			await scene.lastHold.abort(500);
			await expect(scene.page.getByText("Could not load your exports").first()).toBeVisible({ timeout: 30_000 });
		},
		async OPEN_EXPORTS_FILLED(scene) {
			await shapeExportHistory(scene.page, await personalAccount(scene.api));
			await scene.goto("/mail/imports-exports?tab=export");
			await expect(scene.page.getByText("In progress", { exact: true }).first()).toBeVisible();
			await expect(scene.page.getByRole("link", { name: "Download", exact: true })).toBeVisible();
			await expect(scene.page.getByRole("tab", { name: "Import" })).toBeVisible();
		},
	},
});
