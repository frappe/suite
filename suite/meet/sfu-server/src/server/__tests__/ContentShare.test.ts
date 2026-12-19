import { fromPartial } from '@total-typescript/shoehorn';
import express from 'express';
import * as jwt from 'jsonwebtoken';
import type { Server, Socket } from 'socket.io';
import { afterEach, describe, expect, it } from 'vitest';
import type { RecordedContentShare } from '../../types';
import {
	contentShareRoutes,
	type SetContentShare,
} from '../contentShareRoutes';
import { RoomRegistry } from '../RoomRegistry';

const SECRET = 'sfu-secret';
const SHARE: RecordedContentShare = {
	title: 'Agenda',
	sharer_name: 'Ana',
	kind: 'document',
};

function recorderRoom() {
	const emitted: { event: string; data: unknown }[] = [];
	const recorder = fromPartial<Socket>({
		id: 'recorder-1',
		emit(event: string, data?: unknown) {
			emitted.push({ event, data });
			return true;
		},
		join() {},
		leave() {},
		disconnect() {},
	});
	const sockets = new Map([[recorder.id, recorder]]);
	const rooms = new Map([
		['site.test::room-1:recorders', new Set([recorder.id])],
	]);
	const io = fromPartial<Server>({
		sockets: { sockets, adapter: { rooms } },
		to: () => ({ emit() {} }),
	});
	const registry = new RoomRegistry(io);
	Object.assign(recorder, {
		scope: 'recording',
		roomId: 'site.test::room-1',
		userId: 'recorder:1',
		participantId: 'recorder:1',
		recordingClaims: { recording_id: 'recording:1' },
	});
	registry.activateRecorder(recorder, 'recording:1', 'job:1');
	registry.joinRecorder(recorder, 'site.test::room-1', 'recorder:1');
	const projections = () =>
		emitted.flatMap(({ event, data }) =>
			event === 'recording:projection' ? [data] : [],
		);
	return { registry, projections };
}

describe('the content share card the recorder shows', () => {
	it('arrives in the snapshot and as one projection per change, newest sequence winning', () => {
		const { registry, projections } = recorderRoom();
		const room = 'site.test::room-1';

		expect(registry.setContentShare(room, SHARE, 10)).toBe(true);
		expect(registry.setContentShare(room, SHARE, 11)).toBe(true);
		expect(registry.setContentShare(room, null, 9)).toBe(false);

		expect(projections()).toEqual([
			expect.objectContaining({
				protocol_version: 2,
				payload: { type: 'content_share', share: SHARE },
			}),
		]);
		expect(registry.getRecorderStageSnapshot(room)).toMatchObject({
			protocol_version: 2,
			content_share: SHARE,
		});

		registry.setContentShare(room, null, 12);
		expect(registry.getRecorderStageSnapshot(room)).not.toHaveProperty(
			'content_share',
		);
		expect(projections().at(-1)).toMatchObject({
			payload: { type: 'content_share', share: null },
		});
	});
});

describe('a card for a room this SFU does not hold', () => {
	it('is not kept, so a later call in the room never starts with it', () => {
		const { registry } = recorderRoom();

		expect(registry.setContentShare('site.test::other-room', SHARE, 1)).toBe(
			false,
		);
		expect(
			registry.getRecorderStageSnapshot('site.test::other-room'),
		).not.toHaveProperty('content_share');
	});
});

describe('the route Suite sets the card through', () => {
	let close = () => {};
	afterEach(() => close());

	async function serve() {
		const calls: Parameters<SetContentShare>[] = [];
		const app = express();
		app.use(express.json());
		contentShareRoutes(
			app,
			(...args) => {
				calls.push(args);
				return true;
			},
			SECRET,
		);
		const server = app.listen(0);
		close = () => server.close();
		await new Promise((resolve) => server.once('listening', resolve));
		const address = server.address();
		if (!address || typeof address === 'string')
			throw new Error('The route has no port');
		const { port } = address;
		return { url: `http://127.0.0.1:${port}/v1/content-shares`, calls };
	}

	function token(
		claims: { share?: unknown },
		options: { typ?: string; audience?: string; secret?: string } = {},
	) {
		return jwt.sign(
			{ site: 'site.test', room: 'room-1', sequence: 5, ...claims },
			options.secret ?? SECRET,
			{
				algorithm: 'HS256',
				audience: options.audience ?? 'meet-content-share',
				expiresIn: 60,
				header: { alg: 'HS256', typ: options.typ ?? 'meet-content-share+jwt' },
			},
		);
	}

	async function post(url: string, bearer: string) {
		const response = await fetch(url, {
			method: 'POST',
			headers: { authorization: `Bearer ${bearer}` },
		});
		return response.status;
	}

	it('applies a card Suite signed for this purpose, scoped to the site', async () => {
		const { url, calls } = await serve();
		expect(await post(url, token({ share: SHARE }))).toBe(200);
		expect(await post(url, token({ share: null }))).toBe(200);
		expect(calls).toEqual([
			['site.test::room-1', SHARE, 5],
			['site.test::room-1', null, 5],
		]);
	});

	it('counts a card title in code points', async () => {
		const { url, calls } = await serve();
		const share = { ...SHARE, title: '😀'.repeat(101) };
		expect(await post(url, token({ share }))).toBe(200);
		expect(calls).toEqual([['site.test::room-1', share, 5]]);
	});

	it('refuses another audience, token type or secret, and a card with more or less than it shows', async () => {
		const { url, calls } = await serve();
		expect(
			await post(
				url,
				token({ share: SHARE }, { audience: 'meet-transcription-control' }),
			),
		).toBe(401);
		expect(await post(url, token({ share: SHARE }, { typ: 'JWT' }))).toBe(401);
		expect(await post(url, token({ share: SHARE }, { secret: 'other' }))).toBe(
			401,
		);
		expect(await post(url, token({ share: { ...SHARE, node: 'n1' } }))).toBe(
			400,
		);
		expect(await post(url, token({ share: { ...SHARE, kind: 'video' } }))).toBe(
			400,
		);
		expect(await post(url, token({}))).toBe(400);
		expect(calls).toEqual([]);
	});
});
