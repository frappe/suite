import { expect, test } from "../../fixtures/test";
import { compactNow, editorBlocks, openForCollab, pushInPieces, stateBytes } from "../../helpers/collab";
import { discardNode } from "../../helpers/drive";
import { createWriterDocument, uniqueWriterTitle } from "../../helpers/writer";

test.describe("Writer collaboration", () => {
	let node = "";

	test.beforeEach(async ({ owner, collaborator, run, testApi }, testInfo) => {
		const title = uniqueWriterTitle(run.run_id, `collab ${testInfo.title}`);
		node = (await createWriterDocument(owner.page.request, title)).name;
		await openForCollab(testApi, owner.page.request, node, collaborator.user.user);
	});

	test.afterEach(async ({ owner }) => {
		await discardNode(owner.context.request, node);
	});

	test("a document at the cap opens in under three seconds", async ({ owner, testApi }) => {
		test.skip(process.env.RUNNER_ENVIRONMENT === "github-hosted", "budget is for the suite's runner");
		test.setTimeout(120_000);
		const length = 4 * 2 ** 20 - 64 * 2 ** 10;
		const outcome = await pushInPieces(owner.page.request, testApi, node, owner.user.user, length);
		expect(outcome).toEqual({
			pieces: 16,
			status: 200,
		});
		expect((await compactNow(testApi, node)).tail_rows).toBe(0);
		expect(await stateBytes(testApi, node)).toBeGreaterThanOrEqual(length);

		const started = Date.now();
		await owner.page.goto(`/d/${node}`);
		await expect
			.poll(async () => (await editorBlocks(owner.page)).map((block) => block.length), {
				intervals: [50],
			})
			.toContain(length);
		const openMs = Date.now() - started;

		console.log(`A document at the cap opened in ${openMs}ms`);
		expect(openMs).toBeLessThan(3000);
	});
});
