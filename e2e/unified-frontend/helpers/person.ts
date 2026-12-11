import { execFileSync } from "node:child_process";

import { expect, type APIRequestContext, type Browser, type BrowserContext } from "@playwright/test";

import { loginViaApi } from "../../shared/auth";

export const PERSON = "e2e-person@example.com";
export const PERSON_NAME = "E2E Person";
const PERSON_PASSWORD = "ShareJourney!2026";

let ensured: string | undefined;

export function ensurePerson(): string {
	if (ensured) return ensured;
	const bench = process.env.BENCH_PATH ?? "/home/faris/benches/suite-bench";
	const site = process.env.BENCH_SITE ?? "slides.localhost";
	const program = [
		"import frappe",
		"from frappe.utils.password import update_password",
		`frappe.init(site=${JSON.stringify(site)})`,
		"frappe.connect()",
		`email = ${JSON.stringify(PERSON)}`,
		"if not frappe.db.exists('User', {'email': email}):",
		"    try:",
		`        frappe.get_doc({'doctype': 'User', 'email': email, 'first_name': ${JSON.stringify(PERSON_NAME)}, 'user_type': 'System User', 'send_welcome_email': 0}).insert(ignore_permissions=True)`,
		"        frappe.db.commit()",
		"    except (frappe.DuplicateEntryError, frappe.UniqueValidationError):",
		"        # Another worker created it first.",
		"        frappe.db.rollback()",
		"user = frappe.db.get_value('User', {'email': email})",
		"if frappe.db.exists('Role', 'Suite User') and not frappe.db.exists('Has Role', {'parent': user, 'role': 'Suite User'}):",
		"    for _ in range(3):",
		"        try:",
		"            frappe.get_doc('User', user).add_roles('Suite User')",
		"            break",
		"        except frappe.TimestampMismatchError:",
		"            frappe.db.rollback()",
		"            if frappe.db.exists('Has Role', {'parent': user, 'role': 'Suite User'}):",
		"                break",
		`update_password(user, ${JSON.stringify(PERSON_PASSWORD)})`,
		"# PERSON already uses Suite: a new account would walk the welcome first.",
		"from suite.composition.welcome import NEEDS_WELCOME",
		"frappe.defaults.clear_user_default(NEEDS_WELCOME, user)",
		"frappe.db.commit()",
		"print(user)",
		"frappe.destroy()",
	].join("\n");
	const output = execFileSync(`${bench}/env/bin/python`, ["-c", program], { cwd: `${bench}/sites`, encoding: "utf8" });
	ensured = output.trim().split("\n").at(-1)!;
	return ensured;
}

export async function personContext(browser: Browser, baseURL: string): Promise<BrowserContext> {
	ensurePerson();
	const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
	await loginViaApi(context.request, { email: PERSON, password: PERSON_PASSWORD });
	return context;
}

export async function ensureUserWithPassword(
	api: APIRequestContext,
	user: { email: string; firstName: string; password: string },
): Promise<string> {
	const found = await api.get("/api/resource/User", {
		params: { filters: JSON.stringify([["email", "=", user.email]]), fields: JSON.stringify(["name"]) },
	});
	expect(found.ok()).toBe(true);
	// SAFETY: Frappe's resource list answers `data` as rows of the fields asked for.
	let name = ((await found.json()) as { data: { name: string }[] }).data[0]?.name;
	if (!name) {
		const created = await api.post("/api/resource/User", {
			data: { email: user.email, first_name: user.firstName, send_welcome_email: 0 },
		});
		expect(created.ok()).toBe(true);
		// SAFETY: Frappe's resource insert answers the new document as `data`.
		name = ((await created.json()) as { data: { name: string } }).data.name;
	}
	const updated = await api.put(`/api/resource/User/${encodeURIComponent(name)}`, {
		data: { new_password: user.password },
	});
	expect(updated.ok()).toBe(true);
	return name;
}
