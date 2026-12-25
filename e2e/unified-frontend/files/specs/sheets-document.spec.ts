import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

import {
	adminApi,
	createDocument,
	createFolder,
	DRIVE,
	getNode,
	patchNode,
	purge,
	roots,
	runTag,
	type DriveNode,
} from "../../helpers/drive";
import { ensureUserWithPassword } from "../../helpers/person";

test.describe.configure({ mode: "serial" });

let api: APIRequestContext;
let home: DriveNode;
let sheet: DriveNode;

test.beforeEach(async ({ baseURL }) => {
	api = await adminApi(baseURL!);
	const personal = (await roots(api)).personal.node;
	home = await createFolder(api, personal, runTag("w11-sheets"));
	sheet = await createDocument(api, home.name, "Sheets journey", "Sheet");
});

test.afterEach(async () => {
	await purge(api, home.name);
	await api.dispose();
});

const SAVES = /\/content\/[^/]+\/updates|\/api\/suite\/sheets\/[^/]+\/sync\/changes/;
const PUSH = new RegExp(`^POST .*(${SAVES.source})`);

function watchPage(page: Page) {
	const requests: string[] = [];
	const errors: string[] = [];
	page.on("request", (request) => requests.push(`${request.method()} ${request.url()}`));
	page.on("pageerror", (error) => errors.push(error.message));
	return { requests, errors };
}

async function openSheet(page: Page) {
	await page.goto(`/d/${sheet.name}`);
	const title = page.getByRole("textbox", { name: "Spreadsheet title" });
	await expect(title).toBeVisible({ timeout: 20_000 });
	await expect(page.locator(".sn-canvas-loading")).toHaveCount(0, { timeout: 20_000 });
	return title;
}

type Thread = { anchor: string; comments: Array<{ content: string }> };

async function threads(): Promise<Thread[]> {
	const response = await api.get(`${DRIVE}/nodes/${sheet.name}/threads`);
	expect(response.ok()).toBe(true);
	// SAFETY: this successful Suite endpoint returns its owned threads/principal projection; subsequent assertions check the expected test fixture.
	const body = (await response.json()) as { data?: { threads: Thread[] }; message?: { threads: Thread[] } };
	return (body.data ?? body.message)!.threads;
}

test("renames, comments, restores a version and opens Drive sharing without legacy calls", async ({ page }) => {
	const seen = watchPage(page);
	const title = await openSheet(page);

	await title.fill("Renamed sheet");
	await title.press("Enter");
	await expect.poll(async () => (await getNode(api, sheet.name)).title).toBe("Renamed sheet");

	await page.locator(".sn-toolbar").getByRole("button", { name: "More tools" }).click();
	await page.locator(".sn-more").getByRole("button", { name: "Comment", exact: true }).click();
	const comments = page.getByRole("complementary", { name: "Comments" });
	await comments.getByLabel("Add a comment on the cell", { exact: true }).fill("Check the A1 total");
	await comments.getByRole("button", { name: "Comment", exact: true }).click();
	const opened = comments.locator("[data-open-thread]");
	await expect(opened).toContainText("Sheet1 · A1");
	await expect(opened).toContainText("Check the A1 total");
	expect(await threads()).toMatchObject([
		{ anchor: "sheets:cell:A1!Sheet1", comments: [{ content: "Check the A1 total" }] },
	]);

	await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
	await page.keyboard.type("777");
	await page.keyboard.press("Enter");
	await page.getByRole("navigation", { name: "Spreadsheet menus" }).getByRole("menuitem", { name: "File", exact: true }).click();
	await page.getByRole("menuitem", { name: "Version history" }).click();
	const versions = page.getByRole("complementary", { name: "Versions" });
	await expect(versions.getByRole("heading", { name: "Versions" })).toBeVisible();
	await expect(comments).toHaveCount(0);
	await versions.getByRole("button", { name: "Save version" }).click();
	await versions.getByRole("textbox", { name: "Version name" }).fill("Journey version");
	await versions.getByRole("textbox", { name: "Version name" }).press("Enter");
	await expect(versions.getByText("Journey version")).toBeVisible();
	const order = seen.requests.filter(
		(line) => PUSH.test(line) || (line.includes(`/nodes/${sheet.name}/versions`) && line.startsWith("POST")),
	);
	expect(order[0]).toMatch(PUSH);
	expect(order.at(-1)).toContain("/versions");

	const listed = versions.locator("button[aria-pressed]");
	const journey = versions.getByRole("button", { name: /^Journey version/ });
	const before = versions.getByRole("button", { name: /^Before restoring “Journey version”/ });
	await expect(journey).toHaveCount(1);
	await expect(before).toHaveCount(0);
	const listedBefore = await listed.count();
	await journey.hover();
	await versions.getByRole("button", { name: "Restore this version" }).click();
	await page.getByRole("dialog", { name: "Restore this version?" }).getByRole("button", { name: "Restore" }).click();
	await expect(page.getByText("Version restored")).toBeVisible();
	await expect(listed).toHaveCount(listedBefore + 1);
	await expect(before).toHaveCount(1);
	await expect(listed.nth(1)).toContainText("Before restoring “Journey version”");
	await expect(page.getByRole("textbox", { name: "Spreadsheet title" })).toHaveValue("Renamed sheet");

	await expect(page.getByRole("menuitem", { name: "Edit" })).toBeVisible();
	const share = page.getByRole("button", { name: /Share/ });
	await expect(share).toHaveCount(1);
	await expect(share).toBeEnabled();
	await share.click();
	const shareDialog = page.getByRole("dialog", { name: "Share", exact: true });
	await expect(shareDialog.getByText("Renamed sheet", { exact: true })).toBeVisible();
	await expect(shareDialog.getByRole("region", { name: "Who has access" })).toBeVisible();
	expect(seen.requests.filter((line) => line.includes("suite.drive.api"))).toEqual([]);
	expect(
		seen.requests.some((line) => line.includes(`POST`) && line.includes(`/api/suite/drive/nodes/${sheet.name}/visit`)),
	).toBe(true);
	expect(seen.errors).toEqual([]);
});

test("losing edit access freezes the sheet, stops sending its edits and offers them as a download", async ({
	page,
}) => {
	const seen = watchPage(page);
	await page.clock.install();
	await openSheet(page);

	await page.route(SAVES, (route) =>
		route.request().method() === "POST" ? route.abort("failed") : route.continue(),
	);
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	await nameBox.fill("A1");
	await nameBox.press("Enter");
	const firstFailure = page.waitForEvent("requestfailed", (request) =>
		PUSH.test(`${request.method()} ${request.url()}`),
	);
	await page.keyboard.type("4242");
	await page.keyboard.press("Enter");
	await firstFailure;

	const pushes = () => seen.requests.filter((line) => PUSH.test(line)).length;

	await nameBox.fill("B2");
	await nameBox.press("Enter");
	await page.keyboard.type("5150");
	await patchNode(api, sheet.name, { state: "Trashed" });
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));

	await expect(page.getByText("Trashed", { exact: true })).toBeVisible();
	await expect(page.getByText("View only", { exact: true })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Bold" })).toBeDisabled();
	await expect(page.getByRole("status").filter({ hasText: "You can no longer edit this spreadsheet." })).toBeVisible();
	await expect(page.getByText("Not saved", { exact: true })).toHaveCount(0);
	const recover = page.locator(".sheets-header").getByRole("button", { name: "Download my changes" });
	await expect(recover).toBeVisible();
	const attemptsAtReadOnly = pushes();
	await page.clock.runFor(30_000);
	expect(pushes()).toBe(attemptsAtReadOnly);

	const download = page.waitForEvent("download");
	await recover.click();
	const file = await download;
	expect(file.suggestedFilename()).toBe("Sheets journey (recovered).xlsx");
	const python = process.env.BENCH_PATH ? `${process.env.BENCH_PATH}/env/bin/python` : "python3";
	const cells = execFileSync(python, ["-c", `
import json, sys
from openpyxl import load_workbook

with open(sys.argv[1], "rb") as download:
    sheet = load_workbook(download, read_only=True)["Sheet1"]
    print(json.dumps([sheet["A1"].value, sheet["B2"].value]))
`, await file.path()], { encoding: "utf8" });
	expect(JSON.parse(cells)).toEqual([4242, 5150]);
	expect(seen.requests.filter((line) => line.includes("suite.drive.api"))).toEqual([]);
});

test("text typed without a keydown starts the edit, and grid keys still work", async ({ page, context }) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const seen = watchPage(page);
	await openSheet(page);
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	const formulaBar = page.getByRole("textbox", { name: "Cell value or formula" });
	const goTo = async (cell: string) => {
		await nameBox.fill(cell);
		await nameBox.press("Enter");
	};

	await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
	await page.keyboard.insertText("₹250");
	await page.keyboard.press("Enter");
	await goTo("A1");
	await expect(formulaBar).toHaveValue("250");
	await expect(page.getByRole("button", { name: "Number format: Currency · INR" })).toBeVisible();

	await goTo("A2");
	const cdp = await context.newCDPSession(page);
	await cdp.send("Input.imeSetComposition", { text: "नम", selectionStart: 2, selectionEnd: 2 });
	await cdp.send("Input.imeSetComposition", { text: "नमस्", selectionStart: 4, selectionEnd: 4 });
	await cdp.send("Input.insertText", { text: "नमस्ते" });
	await page.keyboard.press("Enter");
	await goTo("A2");
	await expect(formulaBar).toHaveValue("नमस्ते");

	await page.keyboard.press("ArrowUp");
	await page.keyboard.press("Control+c");
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("Control+v");
	await expect(formulaBar).toHaveValue("250");
	await page.keyboard.press("Control+b");
	await expect(page.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
	await page.keyboard.press("Delete");
	await expect(formulaBar).toHaveValue("");
	await page.keyboard.press("Control+z");
	await goTo("B1");
	await expect(formulaBar).toHaveValue("250");
	await page.keyboard.press("F2");
	await page.keyboard.type("0");
	await page.keyboard.press("Escape");
	await expect(formulaBar).toHaveValue("250");
	expect(seen.errors).toEqual([]);
});

test("keyboard copy, cut and paste work straight after a click on a sheet tab or a toolbar button", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const seen = watchPage(page);
	await openSheet(page);
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	const formulaBar = page.getByRole("textbox", { name: "Cell value or formula" });
	const tab = (name: string) => page.getByRole("tab", { name, exact: true });
	const goTo = async (cell: string) => {
		await nameBox.fill(cell);
		await nameBox.press("Enter");
	};

	await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
	await page.keyboard.type("north");
	await page.keyboard.press("Enter");
	await page.keyboard.type("south");
	await page.keyboard.press("Enter");
	await page.getByRole("button", { name: "Add sheet" }).click();
	await expect(tab("Sheet2")).toBeVisible();
	const open = async (name: string) => {
		await tab(name).click();
		await expect(tab(name)).toHaveAttribute("aria-selected", "true");
	};

	await open("Sheet1");
	await expect(nameBox).toHaveValue("A1");
	await page.keyboard.press("Control+c");
	await open("Sheet2");
	await expect(nameBox).toHaveValue("A1");
	await page.keyboard.press("Control+v");
	await expect(formulaBar).toHaveValue("north");

	await open("Sheet1");
	await goTo("A2");
	await page.keyboard.press("Control+x");
	await open("Sheet2");
	await page.keyboard.press("Control+v");
	await expect(formulaBar).toHaveValue("south");
	await open("Sheet1");
	await goTo("A2");
	await expect(formulaBar).toHaveValue("");

	await goTo("A1");
	await page.getByRole("button", { name: "Bold" }).click();
	await expect(page.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
	await page.keyboard.press("Control+c");
	await goTo("B1");
	await page.keyboard.press("Control+v");
	await expect(formulaBar).toHaveValue("north");
	expect(seen.errors).toEqual([]);
});

test("after a click on a sheet tab the keys move, type, clear and select all in the grid", async ({ page }) => {
	const seen = watchPage(page);
	await openSheet(page);
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	const formulaBar = page.getByRole("textbox", { name: "Cell value or formula" });
	const tab = (name: string) => page.getByRole("tab", { name, exact: true });
	const open = async (name: string) => {
		await tab(name).click();
		await expect(tab(name)).toHaveAttribute("aria-selected", "true");
	};

	await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
	await page.keyboard.type("north");
	await page.keyboard.press("Enter");
	await page.getByRole("button", { name: "Add sheet" }).click();
	await expect(tab("Sheet2")).toHaveAttribute("aria-selected", "true");

	await open("Sheet1");
	await expect(formulaBar).toHaveValue("north");
	await page.keyboard.press("Delete");
	await expect(formulaBar).toHaveValue("");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("ArrowDown");
	await expect(nameBox).toHaveValue("A3");
	await page.keyboard.type("zz");
	await page.keyboard.press("Enter");
	await expect(nameBox).toHaveValue("A4");
	await nameBox.fill("A3");
	await nameBox.press("Enter");
	await expect(formulaBar).toHaveValue("zz");

	await open("Sheet2");
	await page.keyboard.press("ControlOrMeta+a");
	await expect(nameBox).toHaveValue(/^A1:/);
	expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
	expect(seen.errors).toEqual([]);
});

test("Add sheet right after typing opens the new sheet", async ({ page }) => {
	const seen = watchPage(page);
	await openSheet(page);
	const formulaBar = page.getByRole("textbox", { name: "Cell value or formula" });
	const tab = (name: string) => page.getByRole("tab", { name, exact: true });

	for (const added of ["Sheet2", "Sheet3", "Sheet4"]) {
		await tab("Sheet1").click();
		await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
		await page.keyboard.type(`before ${added}`);
		await page.keyboard.press("Enter");
		await page.keyboard.press("Enter");
		await page.getByRole("button", { name: "Add sheet" }).click();
		await expect(tab(added)).toHaveAttribute("aria-selected", "true");
		await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
		await page.keyboard.type(`in ${added}`);
		await page.keyboard.press("Enter");
		await page.keyboard.press("ArrowUp");
		await expect(formulaBar).toHaveValue(`in ${added}`);
		await expect(tab(added)).toHaveAttribute("aria-selected", "true");
	}
	expect(seen.errors).toEqual([]);
});

test("a click on another cell while the cell menu is open selects that cell", async ({ page }) => {
	await openSheet(page);
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	const canvas = page.locator("canvas").first();
	const menu = page.locator(".sn-ctx-menu [role=menu]");

	await canvas.click({ position: { x: 80, y: 40 } });
	await expect(nameBox).toHaveValue("A1");
	await canvas.click({ button: "right", position: { x: 80, y: 40 } });
	await expect(menu).toBeVisible();

	await canvas.click({ position: { x: 600, y: 120 } });
	await expect(menu).toHaveCount(0);
	await expect(nameBox).toHaveValue("F4");
});

const LINK_ONLY = { email: "sheets-link-e2e@example.com", password: "Sheets-Link-e2e-7731" };


test("a person who holds only an edit link opens and saves the sheet", async ({ browser, baseURL }) => {
	await ensureUserWithPassword(api, { ...LINK_ONLY, firstName: "Link only" });
	const response = await api.put(`${DRIVE}/nodes/${sheet.name}/grants/$LINK`, { data: { role: 40 } });
	expect(response.ok()).toBe(true);
	// SAFETY: this successful Suite endpoint returns its owned threads/principal projection; subsequent assertions check the expected test fixture.
	const body = (await response.json()) as { data?: { principal: string }; message?: { principal: string } };
	const code = (body.data ?? body.message)!.principal.replace("$LINK:", "");

	const visitor = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
	const login = await visitor.request.post("/api/method/login", {
		form: { usr: LINK_ONLY.email, pwd: LINK_ONLY.password },
	});
	expect(login.ok()).toBe(true);
	await visitor.addInitScript(
		([node, link]) => {
			const links = { [link]: { target: node, lastUsed: Date.now() } };
			localStorage.setItem("suite:drive-links", JSON.stringify({ links, tags: [] }));
		},
		[sheet.name, code] as const,
	);
	const page = await visitor.newPage();
	const seen = watchPage(page);
	await openSheet(page);
	await expect(page.getByText("View only", { exact: true })).toHaveCount(0);

	const saved = page.waitForResponse((answer) => PUSH.test(`${answer.request().method()} ${answer.url()}`));
	await page.locator("canvas").first().click({ position: { x: 80, y: 40 } });
	await page.keyboard.type("6060");
	await page.keyboard.press("Enter");
	const answer = await saved;
	expect(answer.status()).toBe(200);
	expect(await answer.request().headerValue("x-drive-links")).toBe(code);
	expect(seen.requests.filter((line) => line.includes("suite.drive.api"))).toEqual([]);
	expect(seen.errors).toEqual([]);
	await visitor.close();
});

test("a sheet whose room can't open keeps the rail", async ({ page }) => {
	await page.route(/\/content\/[^/]+\/sessions$|\/api\/suite\/sheets\/[^/]+\/sync(\?|$)/, (route) =>
		route.fulfill({ status: 500 }),
	);
	await page.goto(`/d/${sheet.name}`);

	await expect(page.getByText("Couldn't open this sheet")).toBeVisible({ timeout: 20_000 });
	await expect(page.getByRole("navigation", { name: "Areas" })).toBeVisible();
});

test("a phone opens a sheet the person may edit as view only, and a laptop edits it", async ({ browser, baseURL }) => {
	const phone = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
	const page = await phone.newPage();
	const seen = watchPage(page);
	await page.clock.install();
	await openSheet(page);
	const pushes = () => seen.requests.filter((line) => PUSH.test(line)).length;
	const formula = page.locator(".sn-formula-input");
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	const goTo = async (cell: string) => {
		await nameBox.fill(cell);
		await nameBox.press("Enter");
	};

	await expect(page.getByRole("status").filter({ hasText: "Editing is available on desktop" })).toBeVisible();
	await expect(page.locator(".sn-toolbar")).toHaveCount(0);
	await expect(page.getByText("View only", { exact: true })).toBeVisible();
	await expect(formula).toHaveAttribute("readonly", "");

	await goTo("A1");
	await page.keyboard.type("4242");
	await page.keyboard.press("Enter");
	await goTo("A1");
	await expect(formula).toHaveValue("");
	await goTo("A1000");
	await expect(page.locator(".sn-addrows")).toHaveCount(0);
	const more = page.locator(".sheets-header").getByRole("button", { name: "More actions" });
	await more.click();
	for (const name of ["Download", "Print", "Find", "Version history"]) {
		await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
	}
	await page.getByRole("menuitem", { name: "Find", exact: true }).click();
	await expect(page.getByPlaceholder("Find", { exact: true })).toBeVisible();
	await expect(page.getByPlaceholder("Replace with")).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Replace", exact: true })).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Replace all", exact: true })).toHaveCount(0);
	await page.getByRole("button", { name: "Close find" }).click();
	await page.clock.runFor(30_000);
	expect(pushes()).toBe(0);

	await page.setViewportSize({ width: 1280, height: 800 });
	await goTo("A1000");
	await expect(page.locator(".sn-addrows")).toBeVisible();
	await expect(page.locator(".sn-toolbar").getByRole("button", { name: "Bold" })).toBeEnabled();
	await expect(page.getByText("Editing is available on desktop")).toHaveCount(0);
	await more.click();
	await expect(page.getByRole("menuitem", { name: "Copy link", exact: true })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: "Version history", exact: true })).toBeVisible();
	await expect(page.getByRole("menuitem", { name: "Download", exact: true })).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect(page.getByRole("menu")).toHaveCount(0);
	await expect(more).toBeFocused();
	await goTo("A1");
	await page.keyboard.type("4242");
	await page.keyboard.press("Enter");
	await goTo("A1");
	await expect(formula).toHaveValue("4242");
	await page.clock.runFor(30_000);
	await expect.poll(pushes).toBeGreaterThan(0);
	expect(seen.errors).toEqual([]);
	await phone.close();
});

test("a narrow desktop window keeps editing, with the compact toolbar and no phone bar", async ({ page }) => {
	await openSheet(page);
	const formula = page.locator(".sn-formula-input");
	const nameBox = page.getByRole("textbox", { name: "Name box" });
	for (const width of [700, 500]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(page.locator(".sn-toolbar").getByRole("button", { name: "More tools" })).toBeVisible();
		await expect(page.getByText("View only", { exact: true })).toHaveCount(0);
		await expect(page.getByText("Editing is available on desktop")).toHaveCount(0);
		await expect(page.locator('[data-slot="mobile-nav"]')).toHaveCount(0);
		await nameBox.fill("B2");
		await nameBox.press("Enter");
		await page.keyboard.type(String(width));
		await page.keyboard.press("Enter");
		await nameBox.fill("B2");
		await nameBox.press("Enter");
		await expect(formula).toHaveValue(String(width));
	}
});

test("a phone turned sideways also opens the sheet view only", async ({ browser, baseURL }) => {
	const phone = await browser.newContext({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
	const page = await phone.newPage();
	await openSheet(page);
	await expect(page.getByRole("status").filter({ hasText: "Editing is available on desktop" })).toBeVisible();
	await expect(page.locator(".sn-toolbar")).toHaveCount(0);
	await expect(page.locator(".sn-formula-input")).toHaveAttribute("readonly", "");
	await phone.close();
});

test("the document actions fit on one row of a 320 px screen", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 640 });
	await openSheet(page);
	const controls = [
		[".sheets-header", "button", "More actions"],
		[".sheets-header", "button", "Share"],
	] as const;
	for (const [row, role, name] of controls) {
		const bar = page.locator(row);
		const edge = (await bar.boundingBox())!;
		const box = (await bar.getByRole(role, { name, exact: true }).boundingBox())!;
		expect(box, name).not.toBeNull();
		expect(box.x, name).toBeGreaterThanOrEqual(edge.x);
		expect(box.x + box.width, name).toBeLessThanOrEqual(edge.x + edge.width);
		expect(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth), row).toBe(true);
	}
});

function topAreaLayout(page: Page) {
	return page.evaluate(() => {
		const width = document.documentElement.clientWidth;
		const clip = (element: Element) => {
			const box = element.getBoundingClientRect();
			let [left, right, top, bottom] = [box.left, box.right, box.top, box.bottom];
			for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
				const style = getComputedStyle(parent);
				if (style.overflowX === "visible" && style.overflowY === "visible") continue;
				const edge = parent.getBoundingClientRect();
				[left, right, top, bottom] = [
					Math.max(left, edge.left),
					Math.min(right, edge.right),
					Math.max(top, edge.top),
					Math.min(bottom, edge.bottom),
				];
			}
			return { left, right, top, bottom };
		};
		const controls = [...document.querySelectorAll(".sheets-header, .sn-toolbar")].flatMap((row) =>
			[...row.querySelectorAll("button, input, [role='menuitem'], .document-title")].flatMap((element) => {
				if (
					element.parentElement?.closest(".document-title") ||
					!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
				)
					return [];
				const box = clip(element);
				if (box.right - box.left < 1 || box.bottom - box.top < 1) return [];
				return [
					{
						element,
						name: element.getAttribute("aria-label") || element.textContent!.trim(),
						box,
						raw: element.getBoundingClientRect(),
					},
				];
			}),
		);
		const overlaps: string[] = [];
		for (const [index, a] of controls.entries()) {
			for (const b of controls.slice(index + 1)) {
				if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
				const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
				const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
				if (x > 0.5 && y > 0.5) overlaps.push(`${a.name} / ${b.name}`);
			}
		}
		const pill = document.querySelector(".sn-toolbar")?.getBoundingClientRect();
		return {
			overlaps,
			offscreen: controls.flatMap(({ raw, name }) => (raw.left < -0.5 || raw.right > width + 0.5 ? [name] : [])),
			pageScrolls: document.documentElement.scrollWidth > width,
			toolsCut: pill
				? controls.flatMap(({ element, raw, name }) =>
						element.closest(".sn-toolbar") && (raw.left < pill.left - 0.5 || raw.right > pill.right + 0.5) ? [name] : [],
					)
				: ["no toolbar"],
		};
	});
}

test("the top area doesn't overlap itself or leave the screen in narrow windows", async ({ page }) => {
	await openSheet(page);
	const toolbar = page.locator(".sn-toolbar");
	await expect(toolbar.getByRole("button", { name: "Bold" })).toBeVisible();
	for (const width of [768, 800, 850, 1000, 1024, 1080, 1160, 1180, 1280, 1440]) {
		await page.setViewportSize({ width, height: 800 });
		await expect
			.poll(() => topAreaLayout(page), { message: `${width} px` })
			.toEqual({ overlaps: [], offscreen: [], pageScrolls: false, toolsCut: [] });
	}
	const menus = toolbar.getByRole("navigation", { name: "Spreadsheet menus" });
	await page.setViewportSize({ width: 800, height: 800 });
	for (const name of ["File", "Edit", "View", "Insert", "Format", "Data"]) {
		await expect(menus.getByRole("menuitem", { name, exact: true })).toBeVisible();
	}
	await expect(toolbar.getByRole("button", { name: "Filter", exact: true })).toBeHidden();
	await toolbar.getByRole("button", { name: "More tools" }).click();
	const more = page.locator(".sn-more");
	for (const name of ["Merge cells", "Link", "Chart", "Filter"]) {
		await expect(more.getByRole("button", { name, exact: true })).toBeVisible();
	}
	await toolbar.getByRole("button", { name: "More tools" }).click();
	await expect(more).toBeHidden();
	const inPill = () =>
		toolbar.locator(".sn-toolbar-tools > [data-tool-group]:not(.sn-out)").evaluateAll((groups) =>
			groups.map((group) => group.getAttribute("data-tool-group")),
		);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect.poll(inPill).toEqual(["history", "number", "font", "size", "text", "colour"]);
	await page.setViewportSize({ width: 1024, height: 800 });
	await expect.poll(async () => (await inPill()).slice(0, 4)).toEqual(["history", "number", "font", "size"]);
	await expect.poll(async () => (await inPill()).includes("cells")).toBe(false);
	await page.setViewportSize({ width: 1680, height: 800 });
	await expect(toolbar.getByRole("button", { name: "More tools" })).toHaveCount(0);
	for (const name of ["Clear formatting", "Underline", "Merge cells", "Link", "Chart", "Filter"]) {
		await expect(toolbar.getByRole("button", { name, exact: true })).toBeVisible();
	}
});

test("desktop controls are 28 px tall and the name box keeps the formula bar in place", async ({ page }) => {
	await openSheet(page);
	const header = page.locator(".sheets-header");
	const toolbar = page.locator(".sn-toolbar");
	for (const control of [
		header.getByRole("button", { name: "Share", exact: true }),
		header.getByRole("button", { name: "More actions" }),
		toolbar.getByRole("button", { name: "Bold" }),
		toolbar.getByRole("spinbutton", { name: "Font size" }),
		page.locator(".sn-cell-ref"),
		page.locator(".sn-formula-wrap"),
	]) {
		await expect(control).toBeVisible();
	}
	const incorrectHeights = await page
		.locator(
			".sheets-header button:visible, .sn-toolbar button:visible, .sn-toolbar input:visible, .sn-cell-ref, .sn-formula-wrap",
		)
		.evaluateAll((controls) =>
			controls
				.map((control) => ({
					name: control.getAttribute("aria-label") ?? control.textContent?.trim(),
					height: control.getBoundingClientRect().height,
				}))
				.filter(({ height }) => height !== 28),
		);
	expect(incorrectHeights).toEqual([]);

	const nameBox = page.getByRole("textbox", { name: "Name box" });
	const formulaBar = page.getByRole("textbox", {
		name: "Cell value or formula",
	});
	const left = async () => (await formulaBar.boundingBox())!.x;
	const width = async () => (await nameBox.boundingBox())!.width;
	const fits = () => nameBox.evaluate((box: HTMLInputElement) => box.scrollWidth <= box.clientWidth);

	const start = { left: await left(), width: await width() };
	for (const reference of ["C5", "D48:J48", "A50:Z50", "50:50", "1:1", "B:Z", "A1"]) {
		await nameBox.fill(reference);
		await nameBox.press("Enter");
		await expect(nameBox).toHaveValue(reference);
		expect(await width(), reference).toBe(start.width);
		expect(await left(), reference).toBe(start.left);
	}

	await nameBox.evaluate((box: HTMLInputElement) => (box.value = "AA1:AB20"));
	expect(await fits()).toBe(true);
	await nameBox.evaluate((box: HTMLInputElement) => (box.value = "AAA100000:ABC200000"));
	expect(await fits()).toBe(false);
	expect(await nameBox.evaluate((box) => getComputedStyle(box).textOverflow)).toBe("ellipsis");

	await nameBox.fill("AAA100000:ABC200000");
	expect(await fits()).toBe(true);
	expect(await left()).toBe(start.left);
	await nameBox.press("Escape");
	await expect(nameBox).toHaveValue("A1");
	expect(await width()).toBe(start.width);

	await page.setViewportSize({ width: 360, height: 640 });
	await expect(formulaBar).toBeVisible({ timeout: 20_000 });
	await expect(page.locator(".sn-canvas-loading")).toHaveCount(0, {
		timeout: 20_000,
	});
	const phone = { left: await left(), width: await width() };
	expect(phone.width).toBeLessThan(start.width);
	for (const reference of ["D48:J48", "C5"]) {
		await nameBox.fill(reference);
		await nameBox.press("Enter");
		expect(await width(), reference).toBe(phone.width);
		expect(await left(), reference).toBe(phone.left);
	}
});

test("font size steps with − and +, takes a typed size and lists common sizes, one undo each", async ({ page }) => {
	await openSheet(page);
	const size = page.getByRole("spinbutton", { name: "Font size" });
	const undo = page.getByRole("button", { name: "Undo", exact: true });
	await expect(size).toHaveValue("10");

	await page.getByRole("button", { name: "Increase font size" }).click();
	await expect(size).toHaveValue("11");
	await undo.click();
	await expect(size).toHaveValue("10");

	await size.fill("20");
	await size.press("Enter");
	await expect(size).toHaveValue("20");
	await undo.click();
	await expect(size).toHaveValue("10");

	await size.click();
	await page.getByRole("button", { name: "24", exact: true }).click();
	await expect(size).toHaveValue("24");
	await expect(page.locator(".sn-font-sizes")).toHaveCount(0);
	await undo.click();
	await expect(size).toHaveValue("10");
});

test("changing the font, size or number format moves no toolbar tool", async ({ page }) => {
	await openSheet(page);
	const toolbar = page.locator(".sn-toolbar");
	const size = toolbar.getByRole("spinbutton", { name: "Font size" });
	const fontButton = toolbar.locator(".sn-font-family");
	const tools = () =>
		toolbar.locator(".sn-toolbar-tools > [data-tool-group]:not(.sn-out) :is(button, input)").evaluateAll((controls) =>
			controls.map((control) => {
				const box = control.getBoundingClientRect();
				return `${control.getAttribute("aria-label")?.replace(/: .*/, "")} ${box.left.toFixed(1)} ${box.width.toFixed(1)}`;
			}),
		);
	const pick = async (trigger: ReturnType<typeof toolbar.locator>, name: string) => {
		await trigger.click();
		await page.getByRole("menuitem", { name, exact: true }).click();
	};

	for (const width of [1440, 1024]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(fontButton).toHaveAccessibleName("Font: Inter");
		await expect(size).toHaveValue("10");
		const start = await tools();
		expect(start.length).toBeGreaterThan(10);
		for (const font of ["Mono", "Serif", "System", "Inter"]) {
			await pick(fontButton, font);
			await expect(fontButton).toHaveAccessibleName(`Font: ${font}`);
			expect(await tools(), font).toEqual(start);
		}
		for (const [typed, shown] of [
			["9", "9"],
			["54", "54"],
			["100", "54"],
			["10", "10"],
		]) {
			await size.fill(typed);
			await size.press("Enter");
			await expect(size).toHaveValue(shown);
			expect(await tools(), `size ${typed}`).toEqual(start);
		}
		const numberFormat = toolbar.getByRole("button", { name: /^Number format/ });
		for (const format of ["Percent", "15 Jan 2025", "Plain text", "General"]) {
			await pick(numberFormat, format);
			await expect(numberFormat).toHaveAccessibleName(`Number format: ${format}`);
			expect(await tools(), format).toEqual(start);
		}
	}
});
