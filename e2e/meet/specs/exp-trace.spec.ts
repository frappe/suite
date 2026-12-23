import { exec } from "node:child_process";
import { promisify } from "node:util";
import { test, joinFromPreview, appUrl } from "../fixtures/test";
import { expect } from "@playwright/test";

const sh = promisify(exec);
const ticks = async () => {
	const { stdout } = await sh(`for t in /proc/[0-9]*/task/[0-9]*; do c=$(tr '\\0' ' ' < $t/../../cmdline 2>/dev/null | grep -oE -- '--type=[a-z-]+' | head -1); echo "$t|$c|$(cat $t/stat 2>/dev/null)"; done | grep -a chrome || true`, { maxBuffer: 1e8 });
	const m = new Map<string, number>();
	for (const line of stdout.split("\n")) {
		const [t, type, stat] = line.split("|");
		if (!stat) continue;
		const name = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
		const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
		m.set(`${t}|${type.replace("--type=", "")}/${name}`, Number(f[11]) + Number(f[12]));
	}
	return m;
};
async function phase<T>(label: string, run: () => Promise<T>): Promise<T> {
	const before = await ticks();
	const t0 = Date.now();
	const value = await run();
	const ms = Date.now() - t0;
	const by = new Map<string, number>();
	for (const [k, v] of await ticks()) {
		const n = k.split("|")[1];
		by.set(n, (by.get(n) ?? 0) + v - (before.get(k) ?? 0));
	}
	const total = [...by.values()].reduce((a, b) => a + b, 0);
	console.log(`PHASE ${label} wall=${ms}ms cpu=${total * 10}ms ` + [...by].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}=${v * 10}`).join(" "));
	return value;
}

test("where a call spends CPU", async ({ browser, hostPage, createMeeting, createParticipant }) => {
	test.setTimeout(200_000);
	for (const round of [1, 2]) {
		const id = await createMeeting();
		await phase("home reload", async () => { await hostPage.goto(appUrl("/meet/")); await hostPage.waitForLoadState("networkidle"); });
		await phase("preview", async () => { await hostPage.goto(appUrl(`/meet/${id}`)); await expect(hostPage.getByRole("button", { name: "Join meeting" })).toBeEnabled({ timeout: 30000 }); });
		await phase("preview idle 3s", () => hostPage.waitForTimeout(3000));
		await phase("join", () => joinFromPreview(hostPage));
		await phase("alone 3s", () => hostPage.waitForTimeout(3000));
		const guest = await phase("new context", () => createParticipant());
		await phase("guest preview+join", () => guest.joinAsGuest(id, "Guest"));
		await phase("call 3s", () => hostPage.waitForTimeout(3000));
		await phase("close", () => guest.context.close());
	}
});
