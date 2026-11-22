import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Application, Request, Response } from 'express';
import type { MediasoupManager } from '../mediasoup/MediasoupManager';
import type { Telemetry } from '../telemetry/Telemetry';
import type { HealthStats } from '../types';

import type { RoomMediaExclusion } from './RoomMediaExclusion';

interface MediaExclusionRequest {
	site?: unknown;
	room?: unknown;
	owner?: unknown;
	action?: unknown;
}

interface MediaExclusionControl {
	gate: RoomMediaExclusion;
	secret: string;
	isOccupied: (room: string) => boolean;
}

export class RouteManager {
	private app: Application;
	private mediasoup: MediasoupManager;
	private telemetry: Telemetry;
	private metricsToken?: string;
	private getSocketCount: () => number;

	private static version: string = RouteManager.readVersion();

	private static readVersion(): string {
		try {
			const pkgPath = path.join(__dirname, '..', '..', 'package.json');
			const raw = fs.readFileSync(pkgPath, 'utf8');
			const json: unknown = JSON.parse(raw);
			return json &&
				typeof json === 'object' &&
				'version' in json &&
				typeof json.version === 'string'
				? json.version
				: 'unknown';
		} catch (_err) {
			return 'unknown';
		}
	}

	constructor(
		app: Application,
		mediasoup: MediasoupManager,
		telemetry: Telemetry,
		getSocketCount: () => number,
		metricsToken?: string,
		private readonly mediaExclusion?: MediaExclusionControl,
	) {
		this.app = app;
		this.mediasoup = mediasoup;
		this.telemetry = telemetry;
		this.metricsToken = metricsToken;
		this.getSocketCount = getSocketCount;
	}

	setupRoutes(): void {
		const exclusion = this.mediaExclusion;
		if (exclusion) this.app.post('/internal/media-exclusion', (req: Request<object, unknown, MediaExclusionRequest>, res: Response) => {
			const supplied = Buffer.from(req.headers.authorization ?? '');
			const expected = Buffer.from(`Bearer ${exclusion.secret}`);
			if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
				res.sendStatus(401);
				return;
			}
			const { site, room, owner, action } = req.body ?? {};
			if (
				typeof site !== 'string' || !/^[a-z0-9.-]{1,253}$/i.test(site) ||
				typeof room !== 'string' || !/^[a-z0-9_-]{1,140}$/i.test(room) ||
				typeof owner !== 'string' || !/^[a-f0-9]{32}$/.test(owner) ||
				(action !== 'status' && action !== 'acquire' && action !== 'release')
			) {
				res.sendStatus(400);
				return;
			}
			const scopedRoom = `${site}::${room}`;
			const status = action === 'release'
				? exclusion.gate.release(scopedRoom, owner)
				: exclusion.gate[action](scopedRoom, owner, exclusion.isOccupied(scopedRoom));
			res.json({ status });
		});

		this.app.get('/', (_req: Request, res: Response) => {
			res.json({
				message: 'Frappe Meet SFU Server is running',
				version: RouteManager.version,
				timestamp: new Date().toISOString(),
			});
		});

		this.app.get('/health', (_req: Request, res: Response) => {
			const stats: HealthStats = {
				status: 'healthy',
				uptime: process.uptime(),
				rooms: this.mediasoup.rooms.getRoomCount(),
				peers: this.mediasoup.rooms.getParticipantCount(),
			};
			res.json(stats);
		});

		this.app.get('/metrics', async (req: Request, res: Response) => {
			if (
				!this.metricsToken ||
				req.headers.authorization !== `Bearer ${this.metricsToken}`
			) {
				res.sendStatus(this.metricsToken ? 401 : 404);
				return;
			}
			this.telemetry.setResources({
				...this.mediasoup.getResourceCounts(),
				sockets: this.getSocketCount(),
			});
			this.telemetry.setWorkerResources(
				await this.mediasoup.getWorkerResourceUsage(),
			);
			res.set('Content-Type', this.telemetry.registry.contentType);
			res.send(await this.telemetry.registry.metrics());
		});
	}
}
