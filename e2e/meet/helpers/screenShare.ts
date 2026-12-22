import type { Page } from "@playwright/test";

async function choosePresentOption(page: Page, name: string): Promise<void> {
	await page.getByRole("toolbar", { name: "Meeting controls" }).hover();
	await page.getByRole("button", { name: "Present", exact: true }).click();
	await page.getByRole("menuitem", { name, exact: true }).click();
}

export async function startScreenShare(page: Page): Promise<void> {
	await choosePresentOption(page, "Share screen");
}

export async function stopScreenShare(page: Page): Promise<void> {
	await choosePresentOption(page, "Stop sharing screen");
}
