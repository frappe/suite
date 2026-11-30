import { type Locator, type Page, expect, test } from "@playwright/test";

type OpenSockets = { platform: number; site: number };

function trackSockets(page: Page): () => OpenSockets {
	const open = new Map<object, keyof OpenSockets>();
	page.on("websocket", (socket) => {
		const url = socket.url();
		if (!url.includes("/socket.io/")) return;
		open.set(socket, /[?&]sid=/.test(url) ? "site" : "platform");
		socket.on("close", () => open.delete(socket));
	});
	return () => {
		const kinds = [...open.values()];
		return {
			platform: kinds.filter((kind) => kind === "platform").length,
			site: kinds.filter((kind) => kind === "site").length,
		};
	};
}

async function settledSockets(sockets: () => OpenSockets): Promise<OpenSockets> {
	const total = () => sockets().platform + sockets().site;
	let last = -1;
	let steady = 0;
	while (steady < 4) {
		const now = total();
		steady = now === last ? steady + 1 : 0;
		last = now;
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
	return sockets();
}

const inMail: OpenSockets = { platform: 1, site: 2 };
const afterMail: OpenSockets = { platform: 1, site: 1 };

function documentOverflow(page: Page) {
	return page.evaluate(() => ({
		html: getComputedStyle(document.documentElement).overflow,
		body: getComputedStyle(document.body).overflow,
	}));
}

function stackLevel(element: Locator) {
	return element.evaluate((node) => {
		for (let el: Element | null = node; el && el !== document.body; el = el.parentElement) {
			const z = getComputedStyle(el).zIndex;
			if (z !== "auto") return z;
		}
		return "auto";
	});
}

function isTopmost(element: Locator) {
	return element.evaluate((node) => {
		const box = node.getBoundingClientRect();
		const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
		return hit !== null && node.contains(hit);
	});
}

async function shellOverlayStacking(page: Page) {
	await page.getByRole("button", { name: "Account" }).click();
	const menu = page.getByRole("menu");
	await expect(menu).toBeVisible();
	const menuLevel = await stackLevel(menu);
	await page.keyboard.press("Escape");
	await expect(menu).toBeHidden();
	await page.getByRole("button", { name: "Settings", exact: true }).first().click();

	const dialog = page.getByRole("dialog", { name: "Settings" });
	await expect(dialog).toBeVisible();
	const stacking = {
		menu: menuLevel,
		dialog: await stackLevel(dialog),
		dialogOnTop: await isTopmost(dialog),
	};
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	return stacking;
}

const shortcutsDialog = (page: Page) => page.getByRole("dialog", { name: "Keyboard Shortcuts" });

async function openDriveArea(page: Page) {
	await expect(page).toHaveURL(/\/drive$/);
	await expect(page.getByRole("navigation", { name: "Areas" })).toBeVisible();
}

async function openMail(page: Page) {
	await expect(page).toHaveURL(/\/mail/);
	await expect(page.getByRole("link", { name: /Inbox/ })).toBeVisible();
}

test("Mail, then the Drive area, then Mail again leaves the page as it was", async ({ page }) => {
	test.skip(!process.env.E2E_MAIL, "needs a mail server");
	const sockets = trackSockets(page);

	await page.goto("/drive");
	await openDriveArea(page);
	expect(await settledSockets(sockets)).toEqual({ platform: 1, site: 0 });
	const overflowBefore = await documentOverflow(page);
	const stackingBefore = await shellOverlayStacking(page);
	expect(stackingBefore.dialogOnTop).toBe(true);

	await page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Mail" }).click();
	await openMail(page);
	expect(await settledSockets(sockets)).toEqual(inMail);
	expect(await documentOverflow(page)).toEqual(overflowBefore);
	await page.keyboard.press("?");
	await expect(shortcutsDialog(page)).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(shortcutsDialog(page)).toBeHidden();

	await page.goBack();
	await openDriveArea(page);
	await expect.poll(sockets, { timeout: 10_000 }).toEqual(afterMail);
	expect(await documentOverflow(page)).toEqual(overflowBefore);
	expect(await shellOverlayStacking(page)).toEqual(stackingBefore);
	await page.keyboard.press("?");
	await page.waitForTimeout(500);
	await expect(shortcutsDialog(page)).toHaveCount(0);

	await page.goForward();
	await openMail(page);
	expect(await settledSockets(sockets)).toEqual(inMail);
	expect(await documentOverflow(page)).toEqual(overflowBefore);
});
