import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { DEMO_URL, demoUser, type DemoPerson } from "../demo";
import { openBrowserScene, perScene, VIEWPORT, type BaseScene } from "../scene";
import { loginViaApi, type Credentials } from "../../shared/auth";

const MEDIA_ARGS = [
	`--unsafely-treat-insecure-origin-as-secure=${DEMO_URL}`,
	"--use-fake-device-for-media-stream",
	"--auto-select-desktop-capture-source=Entire screen",
	"--autoplay-policy=no-user-gesture-required",
];

export type MediaAnswer = "allow" | "deny";

function allowMedia(context: BrowserContext): Promise<void> {
	return context.grantPermissions(["camera", "microphone"]);
}

export const GUEST_NAME = "Dana Wright";

const meetBrowser = perScene<Browser>("Meet browser");

function launchMeetBrowser(browser: Browser, answer: MediaAnswer): Promise<Browser> {
	const ui = answer === "allow" ? "--use-fake-ui-for-media-stream" : "--use-fake-ui-for-media-stream=deny";
	return browser.browserType().launch({ args: [...MEDIA_ARGS, ui] });
}

export async function openMeetScene(browser: Browser): Promise<BaseScene> {
	test.setTimeout(60 * 60_000);
	const own = await launchMeetBrowser(browser, "allow");
	const scene = await openBrowserScene(own, DEMO_URL, demoUser("maya"));
	meetBrowser.set(scene, own);
	await allowMedia(scene.context);
	const close = scene.close.bind(scene);
	return Object.assign(scene, {
		async close() {
			try {
				await close();
			} finally {
				await own.close();
			}
		},
	});
}

export async function pageAsPerson(scene: BaseScene, who: DemoPerson): Promise<Page> {
	const page = await scene.pageAs(demoUser(who));
	await allowMedia(page.context());
	return page;
}

export async function hostElsewhere(scene: BaseScene): Promise<Page> {
	const page = await scene.pageAs(demoUser("maya"));
	await allowMedia(page.context());
	return page;
}

export async function guestPage(scene: BaseScene): Promise<Page> {
	const context = await meetBrowser.get(scene).newContext({ baseURL: DEMO_URL, viewport: VIEWPORT, colorScheme: "light" });
	scene.defer(() => context.close());
	await allowMedia(context);
	return context.newPage();
}

export async function hostWithMediaBlocked(scene: BaseScene): Promise<Page> {
	const blocked = await launchMeetBrowser(meetBrowser.get(scene), "deny");
	scene.defer(() => blocked.close());
	const context = await blocked.newContext({ baseURL: DEMO_URL, viewport: VIEWPORT, colorScheme: "light" });
	await loginViaApi(context.request, demoUser("maya"));
	return context.newPage();
}

export function adminPage(scene: BaseScene): Promise<Page> {
	const admin: Credentials = { email: "Administrator", password: process.env.E2E_ADMIN_PASSWORD ?? "admin" };
	return scene.pageAs(admin);
}

export async function createMeeting(scene: BaseScene, type: "open" | "restricted" = "open"): Promise<string> {
	const response = await scene.api.post("/api/suite/meet/rooms", { data: { type } });
	if (!response.ok()) throw new Error(`Creating a meeting failed with ${response.status()}`);
	// SAFETY: rooms.create answers the new meeting's code.
	const { data } = (await response.json()) as { data: { code: string } };
	removeMeetingLater(scene, data.code);
	return data.code;
}

export function removeMeetingLater(scene: BaseScene, meetingId: string): void {
	scene.defer(async () => {
		const response = await scene.api.delete(`/api/v2/document/Meet Room/${meetingId}`);
		if (response.status() >= 500) throw new Error(`Removing meeting ${meetingId} answered ${response.status()}`);
	});
}

export function meetingIdFromUrl(page: Page): string {
	const id = new URL(page.url()).pathname.split("/").pop();
	if (!id) throw new Error(`No meeting in ${page.url()}`);
	return id;
}

export async function joinFromPreview(page: Page): Promise<void> {
	await page.getByRole("button", { name: "Join meeting" }).click();
	await expect(page.getByRole("button", { name: "End call" })).toBeVisible({ timeout: 30_000 });
}
