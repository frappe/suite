import { expect, type APIRequestContext, type APIResponse, type Locator, type Page } from "@playwright/test";

import type {
	NodeChildrenOutput,
	NodeCopyInput,
	NodeCreateCreateDocumentInput,
	NodeCreateCreateFolderInput,
	NodeDeleteGrantOutput,
	NodeGetOutput,
	NodeMediaOutput,
	NodePatchMoveInput,
	NodePatchRestoreInput,
	NodePatchTrashInput,
	NodePurgeOutput,
	NodePutGrantInput,
	NodePutGrantOutput,
	NotificationsListOutput,
	RootsDiscoverOutput,
	UploadCreateInput,
	UploadCreateOutput,
	UploadFinishInput,
	UploadFinishOutput,
	ViewListOutput,
} from "../../../frontend/src/apps/drive/client/generated";

export const DRIVE = "/api/suite/drive";

export const ROLE = {
	NONE: 0,
	READ: 10,
	COMMENT: 20,
	UPLOAD: 30,
	EDIT: 40,
	MANAGE: 50,
} as const;

export type DriveNode = NodeGetOutput;
export type DriveGrant = NodePutGrantOutput;
export type DriveNotification = NotificationsListOutput["rows"][number];
export type ActivityNotification = Extract<DriveNotification, { activity: unknown }>;

type Method = "get" | "post" | "patch" | "put" | "delete";

type Body<Input, PathParams extends keyof Input> = Omit<Input, PathParams>;

async function unwrap<T>(response: APIResponse, what: string): Promise<T> {
	const text = await response.text();
	if (!response.ok()) {
		throw new Error(`${what} failed with ${response.status()}: ${text}`);
	}
	// SAFETY: successful Drive responses use the data/message envelope; callers use generated Drive endpoint output types.
	const parsed = JSON.parse(text) as { data?: T; message?: T };
	const result = parsed.data ?? parsed.message;
	if (result === undefined) throw new Error(`${what} contained no data`);
	return result;
}

async function driveRequest<T>(request: APIRequestContext, method: Method, path: string, body?: unknown): Promise<T> {
	const send = () =>
		request[method](`${DRIVE}/${path}`, body === undefined ? undefined : { data: body });
	let response = await send();
	if (response.status() === 508 && (await response.text()).includes("QueryDeadlockError")) {
		console.warn(`B86: ${method.toUpperCase()} ${DRIVE}/${path} deadlocked; retrying once`);
		response = await send();
	}
	return unwrap<T>(response, `${method.toUpperCase()} ${DRIVE}/${path}`);
}

async function personalRoot(request: APIRequestContext): Promise<string> {
	const roots = await driveRequest<RootsDiscoverOutput>(request, "get", "roots");
	if (!roots.personal) throw new Error("GET roots: the signed-in user has no My files");
	return roots.personal.node;
}

export function uniqueName(runId: string, label: string, extension = ""): string {
	return `${label}-${runId}-${Date.now().toString(36)}${extension}`;
}

export async function createFolder(request: APIRequestContext, title: string, parent?: string): Promise<DriveNode> {
	const body: NodeCreateCreateFolderInput = {
		kind: "folder",
		parent_node: parent ?? (await personalRoot(request)),
		title,
	};
	return driveRequest<DriveNode>(request, "post", "nodes", body);
}

export async function createDocument(
	request: APIRequestContext,
	title: string,
	contentDoctype: string,
	parent?: string,
): Promise<DriveNode> {
	const body: NodeCreateCreateDocumentInput = {
		kind: "document",
		parent_node: parent ?? (await personalRoot(request)),
		title,
		content_doctype: contentDoctype,
	};
	return driveRequest<DriveNode>(request, "post", "nodes", body);
}

export async function uploadFile(
	request: APIRequestContext,
	title: string,
	content: Buffer,
	parent?: string,
	mime = "text/plain",
): Promise<DriveNode> {
	const parentNode = parent ?? (await personalRoot(request));
	const create: UploadCreateInput = {
		parent_node: parentNode,
		filename: title,
		size: content.byteLength,
		mime,
	};
	const upload = await driveRequest<UploadCreateOutput>(request, "post", "uploads", create);
	if (upload.mode !== "chunked") {
		throw new Error(`Direct uploads are not supported by this helper (upload ${upload.upload_id})`);
	}
	const chunk = await request.put(`${DRIVE}/uploads/${upload.upload_id}/chunk?offset=0`, {
		data: content,
		headers: { "content-type": "application/octet-stream" },
	});
	await unwrap(chunk, `PUT ${DRIVE}/uploads/${upload.upload_id}/chunk`);
	const finish: Body<UploadFinishInput, "upload_id"> = { parent_node: parentNode, title };
	return driveRequest<UploadFinishOutput>(request, "post", `uploads/${upload.upload_id}/finish`, finish);
}

export async function getNode(request: APIRequestContext, node: string, expand = "access"): Promise<DriveNode> {
	return driveRequest<DriveNode>(request, "get", `nodes/${node}?expand=${expand}`);
}

export async function mediaNodes(request: APIRequestContext, node: string): Promise<string[]> {
	const answer = await driveRequest<NodeMediaOutput>(request, "get", `nodes/${node}/media`);
	return answer.media.map((entry) => entry.node);
}

export async function canReadNode(request: APIRequestContext, node: string): Promise<boolean> {
	const response = await request.get(`${DRIVE}/nodes/${node}`);
	return response.ok();
}

export async function roleOn(request: APIRequestContext, node: string): Promise<number> {
	const response = await request.get(`${DRIVE}/nodes/${node}?expand=access`);
	if (!response.ok()) return ROLE.NONE;
	// SAFETY: successful Drive responses use the data/message envelope; callers use generated Drive endpoint output types.
	const parsed = (await response.json()) as { data?: DriveNode; message?: DriveNode };
	return (parsed.data ?? parsed.message)?.access?.role ?? ROLE.NONE;
}

async function children(request: APIRequestContext, parent?: string): Promise<DriveNode[]> {
	const node = parent ?? (await personalRoot(request));
	const page = await driveRequest<NodeChildrenOutput>(request, "get", `nodes/${node}/children`);
	return page.rows;
}

export async function waitForChild(request: APIRequestContext, title: string, parent?: string): Promise<DriveNode> {
	let found: DriveNode | undefined;
	await expect
		.poll(async () => {
			found = (await children(request, parent)).find((row) => row.title === title);
			return found?.name;
		})
		.toBeTruthy();
	if (!found) throw new Error("Expected a matching child after polling");
	return found;
}

export async function copyNode(request: APIRequestContext, node: string, title: string, parent?: string): Promise<DriveNode> {
	const body: Body<NodeCopyInput, "node"> = { parent_node: parent ?? (await personalRoot(request)), title };
	return driveRequest<DriveNode>(request, "post", `nodes/${node}/copy`, body);
}

export async function moveNode(request: APIRequestContext, node: string, parent: string): Promise<void> {
	const body: Body<NodePatchMoveInput, "node"> = { parent_node: parent };
	await driveRequest(request, "patch", `nodes/${node}`, body);
}

export async function trashNode(request: APIRequestContext, node: string): Promise<void> {
	const body: Body<NodePatchTrashInput, "node"> = { state: "Trashed" };
	await driveRequest(request, "patch", `nodes/${node}`, body);
}

export async function restoreNode(request: APIRequestContext, node: string): Promise<void> {
	const body: Body<NodePatchRestoreInput, "node"> = { state: "Active" };
	await driveRequest(request, "patch", `nodes/${node}`, body);
}

export async function purgeNode(request: APIRequestContext, node: string): Promise<number> {
	const answer = await driveRequest<NodePurgeOutput>(request, "delete", `nodes/${node}`);
	return answer.count;
}

export async function trashAndPurge(request: APIRequestContext, node: string): Promise<void> {
	const response = await request.get(`${DRIVE}/nodes/${node}`);
	if (response.status() === 404) return;
	const current = await unwrap<DriveNode>(response, `GET ${DRIVE}/nodes/${node}`);
	if (current.state === "Active") await trashNode(request, node);
	else if (current.trash_root !== node) return;
	await purgeNode(request, node);
}

export async function discardNode(request: APIRequestContext, node: string): Promise<void> {
	try {
		await trashNode(request, node);
		await purgeNode(request, node);
	} catch {
		await request.delete(`${DRIVE}/nodes/${node}`);
	}
}

export async function view(
	request: APIRequestContext,
	name: string,
	query: Record<string, string> = {},
): Promise<DriveNode[]> {
	const search = new URLSearchParams(query).toString();
	const page = await driveRequest<ViewListOutput>(request, "get", `views/${name}${search ? `?${search}` : ""}`);
	return page.rows.filter((item): item is DriveNode => "name" in item);
}

export async function notifications(request: APIRequestContext): Promise<DriveNotification[]> {
	const page = await driveRequest<NotificationsListOutput>(request, "get", "notifications");
	return page.rows;
}

export async function grantAccess(
	request: APIRequestContext,
	node: string,
	principal: string,
	role: number,
	options: Partial<Body<NodePutGrantInput, "node" | "principal" | "role">> = {},
): Promise<DriveGrant> {
	const body: Body<NodePutGrantInput, "node" | "principal"> = { role, ...options };
	return driveRequest<DriveGrant>(request, "put", `nodes/${node}/grants/${encodeURIComponent(principal)}`, body);
}

export async function revokeAccess(request: APIRequestContext, node: string, principal: string): Promise<number> {
	const answer = await driveRequest<NodeDeleteGrantOutput>(
		request,
		"delete",
		`nodes/${node}/grants/${encodeURIComponent(principal)}`,
	);
	return answer.count;
}

export async function publishNode(request: APIRequestContext, node: string): Promise<DriveGrant> {
	return grantAccess(request, node, "$PUBLIC", ROLE.READ);
}

export function row(page: Page, node: string): Locator {
	return page.locator(`[data-node="${node}"], [data-listing-item="${node}"]`);
}

export async function openRowMenu(page: Page, title: string): Promise<Locator> {
	await page.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
	const menu = page.getByRole("menu");
	await expect(menu).toBeVisible();
	return menu;
}

export async function rowMenuItems(page: Page, title: string): Promise<string[]> {
	const menu = await openRowMenu(page, title);
	const labels = await menu.getByRole("menuitem").allInnerTexts();
	await page.keyboard.press("Escape");
	await expect(menu).toBeHidden();
	return labels.map((label) => label.trim());
}

export function sidebarLink(page: Page, label: string): Locator {
	return page
		.getByRole("complementary", { name: "Drive" })
		.getByRole("link", { name: label, exact: true });
}

export async function chooseNew(page: Page, item: string): Promise<void> {
	await page.getByRole("button", { name: "New", exact: true }).click();
	await page.getByRole("menuitem", { name: item, exact: true }).click();
}

export async function moveViaPicker(page: Page, title: string, destination: string): Promise<void> {
	const menu = await openRowMenu(page, title);
	await menu.getByRole("menuitem", { name: "Move", exact: true }).click();
	const picker = page.getByRole("dialog", { name: "Move to" });
	await picker.getByRole("button", { name: destination, exact: true }).click();
	await picker.getByRole("button", { name: "Move here", exact: true }).click();
	await expect(picker).toBeHidden();
}

export async function createFolderViaUi(page: Page, title: string): Promise<void> {
	await chooseNew(page, "Folder");
	const dialog = page.getByRole("dialog", { name: "New folder" });
	await dialog.getByRole("textbox", { name: "Name" }).fill(title);
	await dialog.getByRole("button", { name: "Create", exact: true }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole("button", { name: `Actions for ${title}`, exact: true })).toBeVisible();
}

export async function uploadViaUi(page: Page, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
	const [chooser] = await Promise.all([page.waitForEvent("filechooser"), chooseNew(page, "Upload files")]);
	const finished = page.waitForResponse(
		(response) =>
			response.request().method() === "POST" &&
			/\/api\/suite\/drive\/uploads\/[^/]+\/finish/.test(response.url()),
	);
	await chooser.setFiles(file);
	const response = await finished;
	if (!response.ok()) throw new Error(`Upload finish failed: ${await response.text()}`);
}

export function breadcrumbs(page: Page): Locator {
	return page.locator("header").filter({ visible: true }).getByRole("link");
}

export async function trail(page: Page): Promise<string[]> {
	return (await breadcrumbs(page).allInnerTexts()).map((text) => text.trim()).filter(Boolean);
}
