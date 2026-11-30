const SERVER = process.env.BENCH_WEB_URL ?? "http://127.0.0.1:8006";
const SITE = process.env.BENCH_SITE ?? "slides.localhost";

export function serverURL(path: string): string {
	const url = new URL(path, SERVER);
	if (!process.env.BENCH_WEB_URL) url.hostname = SITE;
	return url.href;
}
