import { expect, type Locator, type Page } from "@playwright/test";
import { createDocument, grantAccess, trashAndPurge, type DriveNode } from "../../drive-backed-apps/helpers/drive";
import { demoUser, userIdOf, type DemoPerson } from "../demo";
import { perScene, type BaseScene } from "../scene";

export const WRITER_DOCTYPE = "Writer Document";
export const SHEET_DOCTYPE = "Sheet";

export const POLLING_BANNER = "Live updates are unavailable";

export async function createPathDocument(scene: BaseScene, label: string, doctype: string): Promise<DriveNode> {
	const node = await createDocument(scene.api, scene.name(label), doctype);
	scene.defer(() => trashAndPurge(scene.api, node.name));
	return node;
}

export async function grantTo(scene: BaseScene, node: string, person: DemoPerson, role: number): Promise<void> {
	await grantAccess(scene.api, node, await userIdOf(scene, demoUser(person)), role);
}

const otherPages = perScene<Page>("a second person's page");

export async function openAs(scene: BaseScene, person: DemoPerson, node: string): Promise<Page> {
	const page = await scene.pageAs(demoUser(person));
	otherPages.set(scene, page);
	await page.goto(`/d/${node}`);
	return page;
}

export function framedPage(scene: BaseScene): Locator {
	return otherPages.get(scene).locator("body");
}

export function nodeRead(node: string): RegExp {
	return new RegExp(`/api/suite/drive/nodes/${node}\\?`);
}

export function bodyRead(node: string): RegExp {
	return new RegExp(`/api/suite/content/${node}/document`);
}

export function updates(node: string): RegExp {
	return new RegExp(`/api/suite/content/${node}/updates`);
}

export function header(page: Page, saveState?: string): Locator {
	return page.locator(saveState ? `header[data-save-state="${saveState}"]` : "header[data-save-state]");
}

export async function expectPollingBanner(page: Page): Promise<void> {
	await expect(page.getByText(POLLING_BANNER).first()).toBeVisible({ timeout: 15_000 });
}
