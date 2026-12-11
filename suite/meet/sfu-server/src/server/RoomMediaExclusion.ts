import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class RoomMediaExclusion {
	private readonly joining = new Map<string, number>();

	constructor(private readonly directory: string) {
		mkdirSync(directory, { recursive: true, mode: 0o700 });
	}

	enter(room: string): () => void {
		if (this.owner(room)) throw new Error('Meeting media is routed elsewhere');
		this.joining.set(room, (this.joining.get(room) ?? 0) + 1);
		return () => {
			const remaining = (this.joining.get(room) ?? 1) - 1;
			if (remaining) this.joining.set(room, remaining);
			else this.joining.delete(room);
		};
	}

	status(room: string, owner: string, occupied: boolean) {
		const current = this.owner(room);
		if (current) return current === owner ? 'held' : 'conflict';
		return occupied || this.joining.has(room) ? 'busy' : 'available';
	}

	acquire(room: string, owner: string, occupied: boolean) {
		const status = this.status(room, owner, occupied);
		if (status !== 'available') return status;
		const filename = this.filename(room);
		const temporary = filename + '.writing';
		writeFileSync(temporary, owner, { mode: 0o600, flush: true });
		renameSync(temporary, filename);
		return 'held';
	}

	release(room: string, owner: string) {
		const current = this.owner(room);
		if (current && current !== owner) return 'conflict';
		if (current) unlinkSync(this.filename(room));
		return 'released';
	}

	private owner(room: string): string | undefined {
		try {
			return readFileSync(this.filename(room), 'utf8');
		} catch (error) {
			if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
		}
	}

	private filename(room: string): string {
		return join(this.directory, createHash('sha256').update(room).digest('hex'));
	}
}
