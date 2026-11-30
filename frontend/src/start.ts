import { loadDevBoot } from '@/boot/start'

if (import.meta.env.DEV) await loadDevBoot()
await import('./main')
