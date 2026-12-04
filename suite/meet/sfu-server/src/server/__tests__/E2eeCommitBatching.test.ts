import { fromPartial } from '@total-typescript/shoehorn';

import { afterEach, expect, it, vi } from 'vitest';
import type { E2eeEpochEnvelope } from '../../types';
import { E2EEEpochRelay } from '../E2EEEpochRelay';
import { InMemoryRosterPersistence } from '../E2eeRosterPersistence';
import { E2eeRosterStore } from '../E2eeRosterStore';

afterEach(() => vi.useRealTimers());

it('batches joining senders in one host commit request and cancels a batch when the room closes', async () => {
	vi.useFakeTimers();
	const emit = vi.fn<(event: string, envelope: E2eeEpochEnvelope) => void>();
	const hostSocket = { id: 'host-socket', participantId: 'host-1', emit };
	const fakeIo = fromPartial<ConstructorParameters<typeof E2EEEpochRelay>[0]>({
		sockets: {
			adapter: {
				rooms: new Map<string, Set<string>>([
					['meeting-1', new Set(['host-socket'])],
				]),
			},
			sockets: new Map<string, unknown>([['host-socket', hostSocket]]),
		},
	});

	const relay = new E2EEEpochRelay(
		fakeIo,
		new Map<string, Set<string>>([['meeting-1', new Set(['host-socket'])]]),
		new Map<string, Map<string, number>>([
			['meeting-1', new Map<string, number>([['host-1', 7]])],
		]),
	);
	const roster = new E2eeRosterStore(new InMemoryRosterPersistence());
	await roster.add('meeting-1', {
		participantId: 'host-1',
		senderId: 7,
		isHost: true,
		joinedAt: Date.now(),
	});
	relay.setRoster(roster);

	function join(senderId: number, epochNumber: number) {
		type Socket = Parameters<E2EEEpochRelay['setup']>[0];
		type KeyPackage = Pick<
			Extract<E2eeEpochEnvelope, { type: 'key-package' }>,
			'type' | 'epochNumber' | 'keyPackage'
		>;
		const on =
			vi.fn<
				(event: string, receive: (payload: KeyPackage) => void) => Socket
			>();
		const socket = fromPartial<Socket>({
			scope: 'full',
			roomId: 'meeting-1',
			participantId: `user-${senderId}`,
			senderId,
			on,
		});
		on.mockReturnValue(socket);
		relay.setup(socket);
		expect(on).toHaveBeenCalledExactlyOnceWith(
			'e2ee:epoch',
			expect.any(Function),
		);
		const [, receive] = on.mock.calls[0]!;
		receive({
			type: 'key-package',
			epochNumber,
			keyPackage: 'a2V5LXBhY2thZ2U=',
		});
	}
	const commits = () =>
		emit.mock.calls.filter(([, payload]) => payload.type === 'commit-request');

	join(9, 1);
	join(11, 1);
	await vi.advanceTimersByTimeAsync(0);
	expect(commits()).toEqual([]);
	await vi.advanceTimersByTimeAsync(250);
	expect(commits()).toEqual([
		[
			'e2ee:epoch',
			expect.objectContaining({
				type: 'commit-request',
				epochNumber: 1,
				nextEpochNumber: 2,
				joiningSenderIds: [9, 11],
			}),
		],
	]);

	emit.mockClear();
	join(13, 2);
	await vi.advanceTimersByTimeAsync(0);
	expect(emit).toHaveBeenCalledWith(
		'e2ee:epoch',
		expect.objectContaining({
			type: 'key-package',
			fromSenderId: 13,
		}),
	);
	relay.clearRoom('meeting-1');
	await vi.advanceTimersByTimeAsync(250);
	expect(commits()).toEqual([]);
});
