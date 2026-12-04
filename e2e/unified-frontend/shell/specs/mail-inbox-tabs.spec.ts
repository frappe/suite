import { expect, test, type Page } from "@playwright/test";

const CATEGORIES = ["primary", "updates", "forums", "promotions", "social"];

async function splitInbox(page: Page): Promise<void> {
	await page.route("**/api/method/suite.mail.api.account.get_user_info*", async (route) => {
		const response = await route.fetch();
		// SAFETY: the endpoint answers `{ message: <user info> }`; only the split's fields change.
		const body = (await response.json()) as { message: Record<string, unknown> };
		body.message = {
			...body.message,
			email_classification: true,
			split_inbox: 1,
			inbox_tabs: CATEGORIES,
		};
		await route.fulfill({ response, json: body });
	});
}

test.describe("Inbox category tabs", () => {
	test.skip(!process.env.E2E_MAIL, "needs a mail server");

	for (const [category, name] of [
		["primary", "Primary"],
		["updates", "Updates"],
	] as const) {
		test(`the open tab, ${name}, is underlined on the title bar's border`, async ({ page }) => {
			await splitInbox(page);
			await page.goto(`/mail${category === "primary" ? "" : `?category=${category}`}`);

			const tabs = page.getByTestId("inbox-tabs");
			const tab = tabs.getByRole("tab", { name: new RegExp(`^${name}`) });
			await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });

			const underline = tabs.locator("[data-slot='tab-indicator']");
			await expect(async () => {
				const [line, under] = [await underline.boundingBox(), await tab.boundingBox()];
				expect(line && under && Math.abs(line.x - under.x) < 1 && Math.abs(line.width - under.width) < 1).toBe(true);
			}).toPass();

			const painted = await underline.evaluate((line) => {
				const box = line.getBoundingClientRect();
				const hit = document.elementFromPoint(Math.floor(box.x + box.width / 2), Math.floor(box.y));
				return !!hit && line.contains(hit);
			});
			expect(painted).toBe(true);

			const header = await page.locator("header, [data-slot='page-header']").filter({ has: tabs }).first().boundingBox();
			const line = await underline.boundingBox();
			if (!header || !line) throw new Error("The page header and tab underline must both have a bounding box.");
			expect(Math.round(line.y + line.height)).toBe(Math.round(header.y + header.height));
		});
	}
});
