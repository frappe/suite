import type { Locator, Page, Route } from "@playwright/test";

import { expect, test } from "../../fixtures/test";
import { expectSaved, openForCollab, saveNamedVersion, typeParagraph } from "../../helpers/collab";
import { discardNode } from "../../helpers/drive";
import {
	createWriterDocument,
	openWriterDocument,
	uniqueWriterTitle,
	toggleWriterPanel,
	writerEditor,
} from "../../helpers/writer";

async function openComments(page: Page) {
	await toggleWriterPanel(page, "Comments");
	return page.getByRole("complementary", { name: "Comments" });
}

async function commentOnDocument(page: Page, text: string) {
	const panel = await openComments(page);
	await panel.getByLabel("Add a comment", { exact: true }).fill(text);
	await panel.getByRole("button", { name: "Comment", exact: true }).click();
	return panel;
}

function threadRow(panel: Locator, text: string) {
	return panel.locator("li[data-thread]").filter({ hasText: text });
}

function openedThread(panel: Locator) {
	return panel.locator("[data-open-thread]");
}

async function openThread(panel: Locator, text: string) {
	await threadRow(panel, text).locator(":scope > button").click();
	return openedThread(panel);
}

async function backToList(panel: Locator) {
	await panel.getByRole("button", { name: "All comments" }).click();
}

async function startCommentOnLastWord(page: Page, line: string) {
	await typeParagraph(page, line);
	await expectSaved(page);
	const word = line.split(" ").at(-1) ?? "";
	for (let left = word.length; left > 0; left--) {
		await page.keyboard.press("Shift+ArrowLeft");
	}

	await page.locator('[data-slot="bubble-menu"]').getByRole("button", { name: "Comment" }).click();
	const panel = page.getByRole("complementary", { name: "Comments" });
	await expect(panel.getByLabel("Add a comment on the text")).toBeVisible();
	await expect(panel).toContainText(word);
	return panel;
}

function refuseNewThreads(route: Route) {
	if (route.request().method() === "POST") {
		return route.abort();
	}

	return route.fallback();
}

async function loseAnswer(route: Route) {
	if (route.request().method() !== "POST") {
		return route.fallback();
	}

	await route.fetch();
	return route.abort();
}

test.describe("Writer collaboration comments", () => {
	let node = "";

	test.beforeEach(async ({ owner, collaborator, run, testApi }, testInfo) => {
		const title = uniqueWriterTitle(run.run_id, `comments ${testInfo.title}`);
		node = (await createWriterDocument(owner.page.request, title)).name;
		await openForCollab(testApi, owner.page.request, node, collaborator.user.user);
	});

	test.afterEach(async ({ owner }) => {
		await discardNode(owner.context.request, node);
	});

	test("a comment on the document shows on its row and takes a reply, resolve, reopen and delete", async ({
		owner,
	}) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const panel = await commentOnDocument(page, "Whole document note");
		const row = threadRow(panel, "Whole document note");

		const thread = await openThread(panel, "Whole document note");
		const reply = panel.getByRole("combobox", { name: "Reply" });
		await reply.fill("A reply");
		await panel.getByRole("button", { name: "Reply", exact: true }).click();
		await expect(thread.getByText("A reply", { exact: true })).toBeVisible();
		await expect(reply).toHaveValue("");
		const replyItem = thread.getByRole("listitem").filter({ hasText: "A reply" });
		await replyItem.hover();
		await replyItem.getByRole("button", { name: "More comment actions" }).click();
		await page.getByRole("menuitem", { name: "Edit" }).click();
		await thread.getByLabel("Edit comment").fill("A reply, edited");
		await thread.getByRole("button", { name: "Save" }).click();
		await expect(thread.getByText("A reply, edited", { exact: true })).toBeVisible();
		await backToList(panel);
		await row.hover();
		await row.getByRole("button", { name: "Resolve" }).click();
		await expect(row).toHaveCount(0);
		await page.getByRole("region", { name: /^Notifications/ }).getByRole("button", { name: "Undo" }).click();
		await expect(row).toHaveCount(1);
		await row.hover();
		await row.getByRole("button", { name: "Resolve" }).click();
		await expect(row).toHaveCount(0);
		await panel.getByRole("radio", { name: /^Resolved/ }).click();
		await row.hover();
		await row.getByRole("button", { name: "Reopen" }).click();
		await expect(row).toHaveCount(0);
		await panel.getByRole("radio", { name: /^Open/ }).click();
		await expect(row).toContainText("1 reply");

		await openThread(panel, "Whole document note");
		for (const text of ["A reply, edited", "Whole document note"]) {
			const comment = thread.getByRole("listitem").filter({ hasText: text });
			await comment.hover();
			await comment.getByRole("button", { name: "More comment actions" }).click();
			await page.getByRole("menuitem", { name: "Delete" }).click();
			await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
			await expect(panel.getByText(text, { exact: true })).toHaveCount(0);
		}

		await expect(panel.getByText("No open comments.", { exact: false })).toBeVisible();
	});

	test("another tab's comment shows in an open panel without reopening it", async ({
		owner,
		collaborator,
	}) => {
		await openWriterDocument(owner.page, node);
		await openWriterDocument(collaborator.page, node);
		const watching = await openComments(collaborator.page);
		await expect(watching.getByText("No open comments.", { exact: false })).toBeVisible();

		await commentOnDocument(owner.page, "Seen from the other tab");

		await expect(threadRow(watching, "Seen from the other tab")).toBeVisible();
	});

	test("a thread someone else changed shows unread until opened, and stays read through a reload", async ({
		owner,
		collaborator,
	}) => {
		await openWriterDocument(owner.page, node);
		await openWriterDocument(collaborator.page, node);
		const watching = await openComments(collaborator.page);
		const row = threadRow(watching, "Read me");

		const panel = await commentOnDocument(owner.page, "Read me");
		await expect(row).toContainText("Unread");
		await openThread(watching, "Read me");
		await backToList(watching);
		await expect(row).not.toContainText("Unread");
		await openThread(panel, "Read me");
		await panel.getByRole("combobox", { name: "Reply" }).fill("A reply");
		await owner.page.keyboard.press("Enter");
		await expect(openedThread(panel).getByText("A reply", { exact: true })).toBeVisible();
		await backToList(panel);
		await expect(row).toContainText("Unread");
		await openThread(watching, "Read me");
		await backToList(watching);
		await expect(row).not.toContainText("Unread");
		await collaborator.page.reload();
		await openComments(collaborator.page);

		await expect(row).toContainText("1 reply");
		await expect(row).not.toContainText("Unread");
		await expect(threadRow(panel, "Read me")).not.toContainText("Unread");
	});

	test("@ picks a person in a comment box, and the posted comment names them for everyone", async ({
		owner,
		collaborator,
	}) => {
		const { page } = owner;
		const [handle = ""] = collaborator.user.email.split("@");
		await openWriterDocument(page, node);
		const panel = await openComments(page);
		const box = panel.getByLabel("Add a comment", { exact: true });
		await box.pressSequentially(`Ask @${handle}`);
		const option = panel.getByRole("option");
		await expect(option).toHaveCount(1);
		const name = (await option.locator("span.truncate").first().textContent())?.trim() ?? "";
		await page.keyboard.press("Enter");
		await expect(box).toHaveValue(`Ask @${name} `);
		await box.pressSequentially("to check");
		await panel.getByRole("button", { name: "Comment", exact: true }).click();
		await openWriterDocument(collaborator.page, node);
		const watching = await openComments(collaborator.page);

		for (const shown of [panel, watching]) {
			const row = threadRow(shown, "to check");
			await expect(row).toContainText(`Ask @${name} to check`);
		}
	});

	test("a comment on selected text shows on its words, and with deleted text once they go", async ({
		owner,
	}) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const drafts = await startCommentOnLastWord(page, "the commented sentence");

		await drafts.getByLabel("Add a comment on the text").fill("About this word");
		await drafts.getByRole("button", { name: "Comment", exact: true }).click();

		const panel = page.getByRole("complementary", { name: "Comments" });
		const thread = openedThread(panel);
		await expect(thread).toContainText("About this word");
		await expect(thread).not.toContainText("Text deleted");
		await expect(drafts.getByLabel("Add a comment on the text")).toHaveCount(0);
		await expect(writerEditor(page).locator("[data-thread]")).toHaveText("sentence");

		await writerEditor(page).locator("[data-thread]").dblclick();
		await page.keyboard.press("Backspace");
		await expect(thread).toContainText("Text deleted");
		await expect(thread).toContainText("sentence");
		await backToList(panel);
		await expect(threadRow(panel, "About this word")).toContainText("Text deleted");
	});

	test("after a comment on selection, the bubble hides and a double-click starts the next comment", async ({
		owner,
	}) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const drafts = await startCommentOnLastWord(page, "first words then second");
		await drafts.getByLabel("Add a comment on the text").fill("On the last word");
		await drafts.getByRole("button", { name: "Comment", exact: true }).click();
		const bubble = page.locator('[data-slot="bubble-menu"]');
		await expect(bubble).toBeHidden();

		await writerEditor(page).getByText("first words then", { exact: false }).dblclick({ position: { x: 4, y: 4 } });
		await bubble.getByRole("button", { name: "Comment" }).click();

		const panel = page.getByRole("complementary", { name: "Comments" });
		await expect(panel.getByLabel("Add a comment on the text")).toHaveValue("");
		await expect(panel).toContainText("first");
		await expect(panel).not.toContainText("second");
	});

	test("restoring a version puts a comment back on the words it brought back, for good", async ({
		owner,
	}) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const drafts = await startCommentOnLastWord(page, "the commented sentence");
		await drafts.getByLabel("Add a comment on the text").fill("About this word");
		await drafts.getByRole("button", { name: "Comment", exact: true }).click();
		const panel = page.getByRole("complementary", { name: "Comments" });
		const thread = openedThread(panel);
		await expect(thread).toContainText("About this word");
		await expect(thread).not.toContainText("Text deleted");
		await saveNamedVersion(owner.context.request, node, "With the word");
		await writerEditor(page).locator("[data-thread]").dblclick();
		await page.keyboard.press("Backspace");
		await expect(thread).toContainText("Text deleted");
		await expectSaved(page);

		await toggleWriterPanel(page, "Versions");
		await page.getByRole("complementary", { name: "Versions" }).getByRole("button", { name: /^With the word/ }).click();
		await page.getByRole("complementary", { name: "Versions" }).getByRole("button", { name: "Restore this version" }).click();
		await page.getByRole("dialog").getByRole("button", { name: "Restore", exact: true }).click();
		await expect(page.getByText("Version restored")).toBeVisible();

		await expect(writerEditor(page).locator("[data-thread]")).toHaveText("sentence");
		await page.reload();
		await expect(writerEditor(page).locator("[data-thread]")).toHaveText("sentence");
		const reopened = await openComments(page);
		await expect(threadRow(reopened, "About this word")).toBeVisible();
		await expect(threadRow(reopened, "About this word")).not.toContainText("Text deleted");
	});

	test("an unposted comment stays on the device through a reload as a draft until discarded", async ({
		owner,
	}) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const drafts = await startCommentOnLastWord(page, "kept for later");
		await drafts.getByLabel("Add a comment on the text").fill("Not sent yet");

		await page.reload();
		const reopened = await openComments(page);
		const draft = reopened.locator("li[data-draft]").filter({ hasText: "Not sent yet" });
		await expect(draft).toContainText("Draft");
		await expect(reopened.getByLabel("Add a comment on the text")).toHaveCount(0);

		await draft.getByRole("button", { name: "Open draft: Not sent yet" }).click();
		await expect(reopened.getByLabel("Add a comment on the text")).toHaveValue("Not sent yet");
		await reopened.getByRole("button", { name: "Discard" }).click();
		await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();
		await expect(reopened.getByLabel("Add a comment on the text")).toHaveCount(0);
		await page.reload();
		await expect((await openComments(page)).getByText("No open comments.", { exact: false })).toBeVisible();
	});

	test("a refused comment stays as sent through a reload, and Retry posts it once", async ({ owner }) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const drafts = await startCommentOnLastWord(page, "the refused sentence");
		await page.route("**/api/suite/drive/nodes/*/threads", refuseNewThreads);
		await drafts.getByLabel("Add a comment on the text").fill("Sent while offline");
		await drafts.getByRole("button", { name: "Comment", exact: true }).click();
		await expect(drafts).toContainText("Not posted ·");

		await page.unroute("**/api/suite/drive/nodes/*/threads", refuseNewThreads);
		await page.reload();
		const reopened = await openComments(page);
		await expect(reopened).toContainText("Not posted ·");
		await expect(reopened.getByLabel("Add a comment on the text")).toHaveCount(0);
		await reopened.getByRole("button", { name: "Retry" }).click();

		await expect(openedThread(reopened)).toContainText("Sent while offline");
		await expect(reopened).not.toContainText("Not posted");
		await backToList(reopened);
		await expect(threadRow(reopened, "Sent while offline")).toHaveCount(1);
	});

	test("a comment Drive took but whose answer was lost makes one thread once retried", async ({ owner }) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		await page.route("**/api/suite/drive/nodes/*/threads", loseAnswer);
		const panel = await commentOnDocument(page, "Answer lost");
		await expect(panel).toContainText("Not posted ·");

		await page.unroute("**/api/suite/drive/nodes/*/threads", loseAnswer);
		await panel.getByRole("button", { name: "Retry" }).click();

		await expect(panel).not.toContainText("Not posted");
		await expect(threadRow(panel, "Answer lost")).toHaveCount(1);
	});

	test("a reply Drive took but whose answer was lost shows once after sending it again", async ({ owner }) => {
		const { page } = owner;
		await openWriterDocument(page, node);
		const panel = await commentOnDocument(page, "Needs a reply");
		const thread = await openThread(panel, "Needs a reply");

		await page.route("**/api/suite/drive/threads/*/comments", loseAnswer);
		const answerLost = page.waitForEvent("requestfailed", (request) =>
			/\/api\/suite\/drive\/threads\/[^/]+\/comments/.test(request.url()),
		);
		await panel.getByRole("combobox", { name: "Reply" }).fill("Sent twice");
		await page.keyboard.press("Enter");
		await answerLost;
		await expect(panel.getByRole("combobox", { name: "Reply" })).toHaveValue("");
		await expect(thread.getByText("Not sent")).toBeVisible();

		await page.unroute("**/api/suite/drive/threads/*/comments", loseAnswer);
		await thread.getByRole("button", { name: "Retry" }).click();

		await expect(thread.getByText("Not sent")).toHaveCount(0);
		await expect(thread.getByText("Sent twice", { exact: true })).toHaveCount(1);
	});
});
