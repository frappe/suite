import type { Application } from 'express';
import * as jwt from 'jsonwebtoken';

import type { ContentShareKind, RecordedContentShare } from '../types';

const AUDIENCE = 'meet-content-share';
const TOKEN_TYPE = 'meet-content-share+jwt';
const MAX_LIFETIME_S = 120;
const MAX_TITLE = 200;
const MAX_NAME = 140;
const KINDS: ReadonlySet<string> = new Set<ContentShareKind>([
	'document',
	'spreadsheet',
	'presentation',
	'whiteboard',
]);

export type SetContentShare = (
	room: string,
	share: RecordedContentShare | null,
	sequence: number,
) => boolean;

function boundedText(value: unknown, max: number): value is string {
	return (
		typeof value === 'string' &&
		value.trim().length > 0 &&
		[...value].length <= max
	);
}

function isKind(value: unknown): value is ContentShareKind {
	return typeof value === 'string' && KINDS.has(value);
}

function readContentShare(
	value: unknown,
): RecordedContentShare | null | undefined {
	if (value === null) return null;
	if (!value || typeof value !== 'object' || Array.isArray(value))
		return undefined;
	const keys = Object.keys(value).sort().join(',');
	if (keys !== 'kind,sharer_name,title') return undefined;
	const title = 'title' in value ? value.title : undefined;
	const sharerName = 'sharer_name' in value ? value.sharer_name : undefined;
	const kind = 'kind' in value ? value.kind : undefined;
	if (
		!boundedText(title, MAX_TITLE) ||
		!boundedText(sharerName, MAX_NAME) ||
		!isKind(kind)
	)
		return undefined;
	return { title, sharer_name: sharerName, kind };
}

function verifiedClaims(
	header: string | undefined,
	secret: string,
): jwt.JwtPayload | null {
	const token = header?.match(/^Bearer (\S+)$/)?.[1];
	if (!token) return null;
	try {
		const verified = jwt.verify(token, secret, {
			algorithms: ['HS256'],
			audience: AUDIENCE,
			complete: true,
		});
		if (
			typeof verified === 'string' ||
			typeof verified.payload === 'string' ||
			verified.header.typ !== TOKEN_TYPE
		)
			return null;
		const claims = verified.payload;
		if (
			typeof claims.iat !== 'number' ||
			typeof claims.exp !== 'number' ||
			claims.iat > Date.now() / 1000 + 5 ||
			claims.exp - claims.iat > MAX_LIFETIME_S
		)
			return null;
		return claims;
	} catch {
		return null;
	}
}

export function contentShareRoutes(
	app: Application,
	setContentShare: SetContentShare,
	secret: string,
): void {
	app.post('/v1/content-shares', (req, res) => {
		const claims = verifiedClaims(req.header('authorization'), secret);
		if (!claims) {
			res.status(401).json({ error: 'unauthorized' });
			return;
		}
		const { site, room, sequence } = claims;
		const share = readContentShare(claims.share);
		if (
			typeof site !== 'string' ||
			!/^[a-z0-9.-]{1,253}$/i.test(site) ||
			typeof room !== 'string' ||
			!/^[a-z0-9_-]{1,140}$/i.test(room) ||
			typeof sequence !== 'number' ||
			!Number.isSafeInteger(sequence) ||
			sequence < 0 ||
			share === undefined
		) {
			res.status(400).json({ error: 'invalid' });
			return;
		}
		res.json({ applied: setContentShare(`${site}::${room}`, share, sequence) });
	});
}
