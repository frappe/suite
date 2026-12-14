import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { expect, type APIRequestContext, type Browser } from "@playwright/test";
import type { Credentials } from "../shared/auth";
import { callMethod } from "../shared/frappe";
import { setSiteConfig } from "./bench";
import { openBrowserScene, type BaseScene } from "./scene";

export const DEMO_URL = process.env.UI_STATES_DEMO_URL ?? "http://ui-states-suite.localhost:8021";
export const SETUP_URL = process.env.UI_STATES_SETUP_URL ?? "http://ui-states-setup.localhost:8021";
export const DEMO_DOMAIN = "northwind.test";

const NAMES = {
	maya: "Maya Chen",
	leo: "Leo Park",
	arjun: "Arjun Rao",
	nisha: "Nisha Patel",
	theo: "Theo Williams",
	sofia: "Sofia Martinez",
} as const;

export type DemoPerson = keyof typeof NAMES;

export interface Identity {
	email: string;
	name: string;
}

export function identityOf(person: DemoPerson): Identity {
	return { email: `${person}@${DEMO_DOMAIN}`, name: NAMES[person] };
}

export function mailboxOf(person: DemoPerson): string {
	const { email, name } = identityOf(person);
	return `${name} <${email}>`;
}

export async function personalAccount(api: APIRequestContext): Promise<string> {
	const info = await callMethod<{ accounts: { id: string; is_personal: boolean }[] }>(api, "suite.mail.api.account.get_user_info");
	const account = info.accounts.find((candidate) => candidate.is_personal);
	if (!account) throw new Error("The signed-in demo person has no personal mail account");
	return account.id;
}

const demoFile = process.env.UI_STATES_DEMO ?? resolve(homedir(), ".local/state/ui-states/demo.json");

export function demoUser(person: DemoPerson): Credentials {
	// SAFETY: the operator wrote this file from the seed's output; it holds the shared Northwind password.
	const { password } = JSON.parse(readFileSync(demoFile, "utf8")) as { password: string };
	return { email: identityOf(person).email, password };
}

export async function userIdOf(scene: BaseScene, user: Credentials): Promise<string> {
	return callMethod<string>(await scene.as(user), "frappe.auth.get_logged_user");
}

export function openDemoScene(browser: Browser, person: DemoPerson = "maya"): Promise<BaseScene> {
	return openBrowserScene(browser, DEMO_URL, demoUser(person));
}

export function openSetupScene(browser: Browser): Promise<BaseScene> {
	return openBrowserScene(browser, SETUP_URL);
}

const CONFIG_REREAD_MS = 90_000;
const AGREEING_ANSWERS = 3;

export async function setSuiteCloudStandIn(browser: Browser, on: boolean): Promise<void> {
	await setSiteConfig(new URL(DEMO_URL).hostname, "suite_cloud_fake", on ? 1 : 0);
	const scene = await openDemoScene(browser);
	try {
		let agreeing = 0;
		await expect
			.poll(
				async () => {
					const info = await callMethod<{ has_mail_directory: boolean }>(scene.api, "suite.mail.api.account.get_user_info");
					agreeing = info.has_mail_directory === on ? agreeing + 1 : 0;
					return agreeing;
				},
				{ message: `the demo site to answer with Suite Cloud ${on ? "on" : "off"}`, timeout: CONFIG_REREAD_MS, intervals: [1_000] },
			)
			.toBeGreaterThanOrEqual(AGREEING_ANSWERS);
	} finally {
		await scene.close();
	}
}
