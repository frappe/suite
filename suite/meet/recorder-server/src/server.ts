import { mkdir } from 'node:fs/promises';
import { AuthManager } from './AuthManager.js';
import { createApp } from './app.js';
import { CallbackClient } from './CallbackClient.js';
import { CaptureWorkerManager } from './CaptureWorkerManager.js';
import { loadConfig } from './config.js';
import { DiskGuard } from './DiskGuard.js';
import { JobManager } from './JobManager.js';
import { JobStore } from './JobStore.js';
import { logger } from './logger.js';
import { ChromiumRendererBridge } from './RendererBridge.js';
import { transcriptionRoutes } from './TranscriptionRoutes.js';
import { TranscriptionStore } from './TranscriptionStore.js';

async function main(): Promise<void> {
	const config = loadConfig();
	await mkdir(config.dataRoot, { recursive: true, mode: 0o700 });
	const disk = new DiskGuard(config.dataRoot, config.minimumFreeBytes);
	const store = new JobStore(config.ledgerPath);
	let capture!: CaptureWorkerManager;
	const renderer = new ChromiumRendererBridge({
		executablePath: config.chromiumExecutable,
		assetDirectory: config.rendererAssetDirectory,
		sfuOrigin: config.sfuOrigin,
		sfuSocketPath: config.sfuSocketPath,
		trustedCommandOrigin: config.origin,
		listenerPort: config.rendererPort,
		noSandbox: config.rendererNoSandbox,
		reserveTimeoutMs: config.rendererReserveTimeoutMs,
		configureTimeoutMs: config.rendererConfigureTimeoutMs,
		workerEnvironment: (job) => capture.workerEnvironment(job),
	});
	capture = new CaptureWorkerManager(renderer, {
		dataRoot: config.dataRoot,
		segmentSeconds: config.segmentSeconds,
		ffmpeg: config.ffmpegExecutable,
		xvfb: config.xvfbExecutable,
		pulseaudio: config.pulseaudioExecutable,
		pactl: config.pactlExecutable,
		gracefulTimeoutMs: 10_000,
		recoveryTimeoutMs: 60_000,
		maxConcurrent: config.maxConcurrent,
	});
	const callbacks = new CallbackClient({
		origin: config.origin,
		site: config.site,
		secret: config.secret,
		dataRoot: config.dataRoot,
	});
	const jobs = new JobManager(
		store,
		capture,
		config.maxConcurrent,
		async (job) => {
			try {
				await callbacks.upload(job, async (phase, terminalResult) => {
					await store.update((records) => {
						const current = records[job.job];
						if (!current) throw new Error('job disappeared');
						const now = new Date().toISOString();
						if (phase === 'started') current.finalization_started_at ??= now;
						if (phase === 'cleanup_authorized') {
							if (!terminalResult)
								throw new Error('cleanup result is unavailable');
							current.cleanup_authorized_at ??= now;
							current.cleanup_result ??= terminalResult;
						}
						if (phase === 'local_deleted') current.local_deleted_at ??= now;
					});
				});
			} catch (error) {
				logger.error({
					event: 'terminal_delivery_failed',
					job: job.job,
					reason: error instanceof Error ? error.message : 'callback_failed',
				});
				throw error;
			}
		},
		async (job) => {
			await callbacks.interrupted(job).catch((error: unknown) =>
				logger.error({
					event: 'interruption_callback_failed',
					reason: error instanceof Error ? error.message : 'callback_failed',
				}),
			);
		},
		undefined,
		async (job) => {
			await callbacks.recovered(job).catch((error: unknown) =>
				logger.error({
					event: 'recovery_callback_failed',
					reason: error instanceof Error ? error.message : 'callback_failed',
				}),
			);
		},
		disk,
		async (job) => {
			try {
				await callbacks.startup(job);
			} catch (error) {
				logger.error({
					event: 'startup_callback_failed',
					reason: error instanceof Error ? error.message : 'callback_failed',
				});
				throw error;
			}
		},
		async (job) => {
			try {
				await callbacks.replacementReady(job);
			} catch (error) {
				logger.error({
					event: 'replacement_ready_callback_failed',
					reason: error instanceof Error ? error.message : 'callback_failed',
				});
				throw error;
			}
		},
		(job, capturedBytes) => callbacks.segmentProgress(job, capturedBytes),
	);
	const auth = new AuthManager(
		config.secret,
		config.site,
		config.origin,
		store,
	);
	const sources = new TranscriptionStore(
		`${config.dataRoot}/.transcription-sources`,
		config.minimumFreeBytes,
		Number(process.env.RECORDER_TRANSCRIPTION_MAX_CONCURRENT ?? 16),
		Number(process.env.RECORDER_TRANSCRIPTION_STORAGE_BYTES ?? 10 * 1024 ** 3),
	);
	try {
		await sources.initialize();
		await sources.sweep();
	} catch {
		logger.error({
			event: 'transcription_storage_unavailable',
			reason: 'initialization_failed',
		});
	}
	const sourceSweep = setInterval(() => {
		if (sources.ready)
			void sources.sweep().catch(() =>
				logger.error({
					event: 'transcription_retention_failed',
					reason: 'storage_unavailable',
				}),
			);
	}, 60000);
	sourceSweep.unref();
	const app = createApp(config, auth, jobs, logger);
	transcriptionRoutes(app, config, sources);
	const server = app.listen(config.port);
	let shuttingDown = false;
	const shutdown = async () => {
		if (shuttingDown) return;
		shuttingDown = true;
		clearInterval(sourceSweep);
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await capture.close();
	};
	process.once('SIGINT', () => void shutdown());
	process.once('SIGTERM', () => void shutdown());
	try {
		await store.initialize();
		await renderer.initialize();
		await jobs.initialize();
	} catch (error) {
		logger.error({
			event: 'service_initialization_failed',
			reason: error instanceof Error ? error.message : 'initialization_failed',
		});
		await new Promise((resolve) => setTimeout(resolve, 5_000));
		await shutdown();
		throw error;
	}
}

main().catch((error: unknown) => {
	logger.error({
		event: 'service_error',
		reason: error instanceof Error ? error.message : 'startup_failed',
	});
	process.exitCode = 1;
});

// Source-only Docker cache benchmark.
