import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";

import { createDocument, grantAccess, revokeAccess, ROLE, type DriveNode } from "./drive";

const WRITER_DOCTYPE = "Writer Document";

interface CaretEditor {
	state: { selection: { $from: { parent: { textContent: string } } } };
}

export function uniqueWriterTitle(runId: string, scenario: string): string {
	return `E2E Writer ${scenario} ${runId} ${Date.now().toString(36)}`;
}

export function createWriterDocument(request: APIRequestContext, title: string, parent?: string): Promise<DriveNode> {
	return createDocument(request, title, WRITER_DOCTYPE, parent);
}

export async function shareWriterDocument(
	request: APIRequestContext,
	node: string,
	options: { user?: string; read: boolean; write?: boolean; comment?: boolean },
): Promise<void> {
	const principal = options.user || "$PUBLIC";
	const role = options.write
		? ROLE.EDIT
		: options.comment
			? ROLE.COMMENT
			: options.read
				? ROLE.READ
				: ROLE.NONE;
	if (role === ROLE.NONE) await revokeAccess(request, node, principal);
	else await grantAccess(request, node, principal, role);
}

export async function openWriterDocument(page: Page, node: string): Promise<void> {
	await page.goto(`/d/${node}`);
	await expect(writerEditor(page)).toBeVisible();
}

export async function toggleWriterPanel(page: Page, name: "Comments" | "Versions"): Promise<void> {
	await page.getByRole("button", { name: "More actions" }).click();
	await page.getByRole("menuitem", { name }).click();
}

export function writerEditor(page: Page): Locator {
	return page.getByRole("textbox", { name: "Document editor" });
}

export async function placeCaretIn(page: Page, text: string): Promise<void> {
	await writerEditor(page).getByText(text).click();
	await expect.poll(() => page.evaluate(caretBlockText)).toBe(text);
}

function caretBlockText() {
	// SAFETY: Tiptap attaches its editor to the mounted ProseMirror element; this probe only reads the selection after the editor is visible.
	const root = document.querySelector(".ProseMirror") as { editor?: CaretEditor } | null;
	return root?.editor?.state.selection.$from.parent.textContent;
}

export function documentTitle(page: Page): Locator {
	return page.getByRole("textbox", { name: "Document title" });
}

export function documentMenuButton(page: Page): Locator {
	return page.getByRole("button", { name: "More actions" });
}

export async function typeAndSave(page: Page, content: string): Promise<void> {
	const editor = writerEditor(page);
	await editor.click();
	await page.keyboard.type(content);
	await page.keyboard.press("ControlOrMeta+s");
	await expect(page.getByText("Saved document", { exact: true })).toBeVisible();
}
