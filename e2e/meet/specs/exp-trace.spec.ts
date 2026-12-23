import { execSync } from "node:child_process";
import { test, joinHostAndGuest } from "../fixtures/test";

test("where a call spends CPU", async ({ hostPage, createMeeting, createParticipant }) => {
	const sample = (label: string) => {
		const out = execSync(`top -Hb -d 6 -n 2 -w 200 | awk '/^top/{n++} n==2 && $1 ~ /^[0-9]+$/ {s=""; for(i=12;i<=NF;i++) s=s" "$i; c[s]+=$9} END{for(k in c) if(c[k]>1) printf "%s=%d ",k,c[k]}'`).toString();
		console.log(`THREADS ${label} ${out}`);
	};
	sample("home");
	const guest = await createParticipant();
	await joinHostAndGuest(hostPage, guest, await createMeeting(), "Guest");
	await hostPage.waitForTimeout(3000);
	sample("call");
	for (const page of [hostPage]) {
		const cdp = await page.context().newCDPSession(page);
		await cdp.send("Profiler.enable");
		await cdp.send("Profiler.start");
		await page.waitForTimeout(5000);
		const { profile } = (await cdp.send("Profiler.stop")) as any;
		const self = new Map<string, number>();
		const byId = new Map<number, any>(profile.nodes.map((n: any) => [n.id, n]));
		profile.samples.forEach((id: number, i: number) => {
			const f = byId.get(id).callFrame;
			const k = `${f.functionName || "anon"}@${f.url.split("/").pop()}:${f.lineNumber}:${f.columnNumber}`;
			self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i] / 1000);
		});
		console.log("PROFILE " + [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${k}=${v.toFixed(0)}ms`).join(" "));
		console.log("ANIM " + await page.evaluate(() => JSON.stringify(document.getAnimations().map((a) => [(a as any).animationName ?? a.constructor.name, a.playState, (a.effect as any)?.target?.className?.toString?.().slice(0, 60)]).slice(0, 20))));
		console.log("VIDEOS " + await page.evaluate(() => JSON.stringify([...document.querySelectorAll("video")].map((v) => [v.videoWidth, v.videoHeight, v.clientWidth, v.clientHeight]))));
		let raf = await page.evaluate(() => new Promise((r) => { let n = 0; const o = window.requestAnimationFrame; window.requestAnimationFrame = (cb) => { n++; return o.call(window, cb); }; setTimeout(() => r(n), 3000); }));
		console.log("RAF per 3s " + raf);
		await page.context().clearPermissions();
		await page.evaluate(() => 0);
	}
	await guest.page.getByRole("button", { name: /camera/i }).first().click().catch(() => {});
	await hostPage.getByRole("button", { name: /camera/i }).first().click().catch(() => {});
	await hostPage.waitForTimeout(2000);
	sample("cameras off");
});
