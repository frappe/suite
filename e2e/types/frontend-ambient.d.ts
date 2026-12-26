interface ImportMetaEnv {
	readonly DEV: boolean;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}

interface Window {
	csrf_token?: string;
	translatedMessages?: Record<string, string>;
}
