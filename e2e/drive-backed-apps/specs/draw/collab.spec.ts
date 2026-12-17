import type { Page } from "@playwright/test";

import { expect, test } from "../../fixtures/test";
import { createDocument, discardNode, grantAccess, ROLE } from "../../helpers/drive";

function canvas(page: Page) {
	return page.getByRole("application", { name: /Drawing canvas/ });
}

const ACROSS_TABS = { timeout: 45_000 };

function objects(page: Page) {
	return page.getByRole("listbox", { name: /Drawing objects/ });
}

async function openDrawing(page: Page, node: string) {
	await page.goto(`/d/${node}`);
	await expect(canvas(page)).toBeVisible();
	await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
}

async function drawShape(page: Page, key: string, from: { x: number; y: number }) {
	const box = await canvas(page).boundingBox();
	if (!box) throw new Error("The canvas has no box");
	await canvas(page).focus();
	await page.keyboard.press(key);
	await page.mouse.move(box.x + from.x, box.y + from.y);
	await page.mouse.down();
	await page.mouse.move(box.x + from.x + 120, box.y + from.y + 80, { steps: 5 });
	await page.mouse.up();
}

test.describe("Draw collaboration", () => {
	let node = "";

	test.beforeEach(async ({ owner, collaborator, run }) => {
		const title = `E2E Draw collab ${run.run_id} ${Date.now().toString(36)}`;
		node = (await createDocument(owner.page.request, title, "Drawing")).name;
		await grantAccess(owner.page.request, node, collaborator.user.user, ROLE.EDIT);
	});

	test.afterEach(async ({ owner }) => {
		await discardNode(owner.context.request, node);
	});

	test("two people see each other's shapes and pointers, and undo takes back only their own", async ({
		owner,
		collaborator,
	}) => {
		test.setTimeout(240_000);
		await openDrawing(owner.page, node);
		await openDrawing(collaborator.page, node);

		await drawShape(owner.page, "r", { x: 200, y: 200 });
		await expect(objects(collaborator.page)).toHaveAccessibleName(/of 1 selected/, ACROSS_TABS);

		await drawShape(collaborator.page, "o", { x: 420, y: 260 });
		await expect(objects(owner.page)).toHaveAccessibleName(/of 2 selected/, ACROSS_TABS);

		const box = await canvas(owner.page).boundingBox();
		if (!box) throw new Error("The canvas has no box");
		await owner.page.mouse.move(box.x + 600, box.y + 120);
		await expect(collaborator.page.locator("[data-peer-pointer]")).toBeVisible(ACROSS_TABS);

		await collaborator.page.keyboard.press("Escape");
		await collaborator.page.keyboard.press("ControlOrMeta+z");
		await expect(objects(owner.page)).toHaveAccessibleName(/of 1 selected/, ACROSS_TABS);
		await expect(objects(collaborator.page)).toHaveAccessibleName(/of 1 selected/, ACROSS_TABS);

		await collaborator.page.reload();
		await expect(objects(collaborator.page)).toHaveAccessibleName(/of 1 selected/, ACROSS_TABS);
	});
});
