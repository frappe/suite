import { expect, test } from "../../fixtures/test";
import {
	createWriterDocument,
	openWriterDocument,
	uniqueWriterTitle,
	writerEditor,
} from "../../helpers/writer";
import type { Page } from "@playwright/test";

function tocTabs(page: Page) {
	return page.locator('[draggable="true"]');
}

function tabPanel(page: Page, text: string) {
	return page.locator("[data-tab-id]").filter({ hasText: text });
}

async function addTab(page: Page, text: string) {
	await page.getByRole("button", { name: "Insert" }).click();
	await page.getByRole("menuitem", { name: "Tab", exact: true }).click();
	await writerEditor(page).click();
	await page.keyboard.type(text);
	await page.keyboard.press("Enter");
	await expect(tocTabs(page).filter({ hasText: text })).toHaveCount(1);
}

test("a document without tabs lists its headings, not a tab", async ({ owner, run }) => {
	const { page } = owner;
	const file = await createWriterDocument(
		page.request,
		uniqueWriterTitle(run.run_id, "tabs-headings"),
	);
	await openWriterDocument(page, file.name);

	await writerEditor(page).click();
	for (const line of ["# Alpha", "one", "## Beta", "two"]) {
		await page.keyboard.type(line);
		await page.keyboard.press("Enter");
	}

	await expect(page.getByRole("link", { name: "Alpha", exact: true })).toBeVisible();
	await expect(page.getByRole("link", { name: "Beta", exact: true })).toBeVisible();
	await expect(tocTabs(page)).toHaveCount(0);

	await addTab(page, "notes");
	await expect(tocTabs(page)).toHaveText(["Alpha", "notes"]);
	await tocTabs(page).first().click();
	await expect(writerEditor(page)).toContainText("Alpha", { useInnerText: true });
	await expect(writerEditor(page)).not.toContainText("notes", { useInnerText: true });
});

test("mobile tab bar reflects added tabs and switches the active tab", async ({
	owner,
	run,
}) => {
	const { page } = owner;
	await page.setViewportSize({ width: 1440, height: 900 });
	const file = await createWriterDocument(
		page.request,
		uniqueWriterTitle(run.run_id, "tabs-mobile"),
	);
	await openWriterDocument(page, file.name);
	await writerEditor(page).click();
	await page.keyboard.type("first");

	await addTab(page, "second");
	await addTab(page, "third");
	const editor = writerEditor(page);
	await expect(editor).toContainText("third", { useInnerText: true });

	await page.setViewportSize({ width: 390, height: 844 });

	const barButtons = page.locator('[data-slot="tab-button"]');
	await expect(barButtons).toHaveText(["first", "second", "third"]);

	await expect(editor).toContainText("third", { useInnerText: true });
	await expect(editor).not.toContainText("first", { useInnerText: true });

	await barButtons.first().click();
	await expect(editor).toContainText("first", { useInnerText: true });
	await expect(editor).not.toContainText("third", { useInnerText: true });
});

test("the tab's right-click menu renames it", async ({ owner, run }) => {
	const { page } = owner;
	const file = await createWriterDocument(
		page.request,
		uniqueWriterTitle(run.run_id, "tabs-menu"),
	);
	await openWriterDocument(page, file.name);

	await addTab(page, "alpha");
	await addTab(page, "bravo");
	await tocTabs(page).filter({ hasText: "bravo" }).click({ button: "right" });
	await page.getByRole("menuitem", { name: "Rename" }).click();

	const input = page.getByRole("textbox", { name: "Tab name" });
	await expect(input).toBeVisible();
	await input.fill("renamed");
	await input.press("Enter");

	await expect(input).toBeHidden();
	await expect(tocTabs(page)).toHaveText(["Untitled", "alpha", "renamed"]);
	await expect(page.locator('[data-tab-label="renamed"]')).toContainText("bravo");

	await page.reload();
	await expect(writerEditor(page)).toBeVisible();
	await expect(tocTabs(page)).toHaveText(["Untitled", "alpha", "renamed"]);
});

test("reordering tabs preserves every tab's content", async ({ owner, run }) => {
	const { page } = owner;
	const duplicateWarnings: string[] = [];
	page.on("console", (message) => {
		if (message.text().includes("duplicate tab ids")) {
			duplicateWarnings.push(message.text());
		}
	});

	const file = await createWriterDocument(
		page.request,
		uniqueWriterTitle(run.run_id, "tabs-reorder"),
	);
	await openWriterDocument(page, file.name);

	await addTab(page, "alpha");
	await addTab(page, "bravo");
	await addTab(page, "charlie");
	await expect(tocTabs(page)).toHaveText(["Untitled", "alpha", "bravo", "charlie"]);

	await tocTabs(page)
		.nth(3)
		.dragTo(tocTabs(page).nth(1), { targetPosition: { x: 10, y: 2 } });

	await expect(tocTabs(page)).toHaveText(["Untitled", "charlie", "alpha", "bravo"]);

	const panels = page.locator("[data-tab-id]");
	await expect(panels).toHaveCount(3);
	const ids = await panels.evaluateAll((els) =>
		els.map((el) => el.getAttribute("data-tab-id")),
	);
	expect(new Set(ids).size).toBe(3);

	for (const label of ["alpha", "bravo", "charlie"]) {
		await expect(tabPanel(page, label)).toContainText(label);
		await expect(tabPanel(page, label)).toHaveCount(1);
	}

	await page.reload();
	await expect(writerEditor(page)).toBeVisible();
	await expect(tocTabs(page)).toHaveText(["Untitled", "charlie", "alpha", "bravo"]);
	for (const label of ["alpha", "bravo", "charlie"]) {
		await expect(tabPanel(page, label)).toContainText(label);
	}
	await expect(page.locator("[data-tab-id]")).toHaveCount(3);

	expect(duplicateWarnings).toEqual([]);
});
