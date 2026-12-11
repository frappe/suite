import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const e2eRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const extraArgs = process.argv.slice(2);
const backends = ["sfu", "flock"];
let exitCode = 0;

for (const backend of backends) {
	console.log(`\n=== Running Meet E2E on ${backend} backend ===\n`);
	const result = spawnSync(
		"yarn",
		["playwright", "test", "-c", "meet/playwright.config.ts", ...extraArgs],
		{
			cwd: e2eRoot,
			stdio: "inherit",
			env: {
				...process.env,
				MEET_E2E_BACKEND: backend,
			},
		},
	);
	if (result.status !== 0 && exitCode === 0) {
		exitCode = result.status ?? 1;
	}
}

process.exit(exitCode);
