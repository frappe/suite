import { expect, test } from "@playwright/test";

test("the root opens Home and the rail moves between Home and Drive", async ({ page }) => {
	await page.goto("/");
	await expect(page).toHaveURL(/\/home$/);
	await expect(page.getByRole("heading", { name: "Recent" })).toBeVisible();

	const rail = page.getByRole("navigation", { name: "Areas" });
	await expect(rail).toBeVisible();

	await rail.getByRole("link", { name: "Drive" }).click();
	await expect(page).toHaveURL(/\/drive$/);
	await expect(page.getByRole("group", { name: "Locations" })).toBeVisible();

	await rail.getByRole("link", { name: "Home" }).click();
	await expect(page).toHaveURL(/\/home$/);
	await expect(page.getByRole("heading", { name: "Upcoming" })).toBeVisible();
});
