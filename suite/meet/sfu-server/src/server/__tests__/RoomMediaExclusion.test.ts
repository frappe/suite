import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { RoomMediaExclusion } from '../RoomMediaExclusion';

const directory = mkdtempSync(join(tmpdir(), 'meet-media-exclusion-'));
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it('preserves ownership across restart and cannot exclude a joining or occupied room', () => {
	const room = 'site::meeting';
	const gate = new RoomMediaExclusion(directory);
	const finishJoin = gate.enter(room);
	expect(gate.acquire(room, 'old', false)).toBe('busy');
	finishJoin();
	expect(gate.acquire(room, 'old', true)).toBe('busy');
	expect(gate.acquire(room, 'old', false)).toBe('held');

	const restarted = new RoomMediaExclusion(directory);
	expect(() => restarted.enter(room)).toThrow('Meeting media is routed elsewhere');
	expect(restarted.acquire(room, 'old', false)).toBe('held');
	expect(restarted.release(room, 'other')).toBe('conflict');
	expect(() => restarted.enter(room)).toThrow('Meeting media is routed elsewhere');
	expect(restarted.release(room, 'old')).toBe('released');
	expect(restarted.acquire(room, 'new', false)).toBe('held');
	expect(restarted.release(room, 'old')).toBe('conflict');
});
