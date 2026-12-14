import { expect, test } from "@playwright/test";

import { adminApi, createDocument, purge, roots, runTag } from "../../helpers/drive";

const SUITE_FAVICON = /^\/(src\/platform\/brand\/suite|assets\/suite\/frontend\/assets\/suite-[\w-]+)\.svg$/;

const APP_FAVICON = /^data:image\/svg\+xml,/;

function favicon(page: import("@playwright/test").Page) {
	return page.locator("link[rel='icon']").first();
}

test("each area route sets its title, and sub-app tabs show the sub-app's icon", async ({ page }) => {
	await page.goto("/home");
	await expect(page).toHaveTitle("Home");
	await expect(favicon(page)).toHaveAttribute("href", SUITE_FAVICON);

	await page.goto("/drive");
	await expect(page).toHaveTitle("My files");
	await expect(favicon(page)).toHaveAttribute("href", APP_FAVICON);

	await page.goto("/drive/starred");
	await expect(page).toHaveTitle("Starred");
	await expect(favicon(page)).toHaveAttribute("href", APP_FAVICON);

	await page.goto("/drive/trash");
	await expect(page).toHaveTitle("Trash");
});

test("client-side navigation updates the title and the tab icon", async ({ page }) => {
	await page.goto("/drive");
	await expect(page).toHaveTitle("My files");
	await expect(favicon(page)).toHaveAttribute("href", APP_FAVICON);
	await page.getByRole("group", { name: "Views" }).getByRole("link", { name: "Recent" }).click();
	await expect(page).toHaveURL(/\/drive\/recent$/);
	await expect(page).toHaveTitle("Recent");

	await page.getByRole("navigation", { name: "Areas" }).getByRole("link", { name: "Home" }).click();
	await expect(page).toHaveURL(/\/home$/);
	await expect(favicon(page)).toHaveAttribute("href", SUITE_FAVICON);
});

test("a hosted document sets the page title and its own app favicon", async ({ page, baseURL }) => {
	const api = await adminApi(baseURL!);
	const discovered = await roots(api);
	const title = runTag("w4-title");
	const document = await createDocument(api, discovered.personal.node, title, "Writer Document");
	try {
		await page.goto(`/d/${document.name}`);
		await expect(page).toHaveTitle(title);
		await expect(favicon(page)).toHaveAttribute("href", APP_FAVICON);
	} finally {
		await purge(api, document.name);
		await api.dispose();
	}
});
