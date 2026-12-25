---
status: accepted
date: 2026-12-25
---

# Send a page only what it shows

Before this change a first visit downloaded about 1 MB of gzipped scripts and styles before any page appeared. The same answers and icons were then sent again and again. The sizes below are gzip level 1, which is what a bench's nginx sends.

## Decisions

- **App modules are free of side effects unless listed.** `scripts/vite-app-side-effects.mjs` tells the bundler so. Without it, one name imported from `@/apps/drive` put everything that index re-exports into the first download. A module that must run when imported is named in `EFFECT_MODULES`. The build fails when a bare `import './module'` targets one that is not listed.
- **Never `import('frappe-ui/experimental')`.** A dynamic import of the barrel makes one 1.2 MB chunk that every page using any part of it then downloads. `frontend/src/platform/named-icon/` re-exports the single names it loads late from a file of their own, and so does `platform/feedback/onDemand.ts`.
- **Asking whether a browser keeps unsaved work does not load the editor.** Drive asks Writer and Slides on every visit. The answer comes from `recovery/entries.ts`, apart from `recovery/copies.ts`, which reads the document model.
- **The sprite of all Lucide icons (488 KB) loads only when needed**: for the icon picker, or for an icon a user chose that is not in `INLINE_ICONS`.
- **Icon CSS holds each drawing once** (`scripts/postcss-compact-icons.mjs`), under `-webkit-mask-image`, which every supported browser reads.
- **The IronCalc engine ships gzipped** (`?gzipped-url`), because nginx does not compress `application/wasm`. The page unpacks it. The file ends in `.bin`, so that no server marks it as gzip-encoded.
- **Idle time preloads every area the user can open, recently used ones first** (`platform/recent-use`), so that switching apps does not wait for the network. Mail's compose editor (about 480 KB) preloads once Mail is open and idle, or the small quick reply on a phone, so that the first reply does not wait either. Data-saver mode turns both off. A part that cannot load says so and offers a reload (`platform/load-failure/lazyPart.ts`).
- **An unchanged API answer is an empty 304.** `suite/composition/unchanged_answers.py` tags each JSON read, and `platform/transport/answerMemory.ts` sends the tag back. The handler and its permission checks still run. Answers stay `no-store`: they are held in the page's memory, never on disk, and dropped when the reader changes or signs out. Mail's older queries are POST requests, which have no conditional form, so they are still sent whole.
- **The report-only security policy goes on pages, scripts and SVG only.** It is about 1 KB, and a browser does not apply it to JSON or a file.
- **A browser may keep a picture inside a Mail message, but asks before each use** (`private, no-cache` and an `ETag`). The URL names no session, so a copy used without asking would outlive a sign-out. An avatar is the same picture for everyone and stays for a day.

`pnpm check:bundle-budget` measures the scripts and styles every page needs before it shows. It used to start at `index.html` alone, which loads the app with a dynamic import, so it counted 4 KB.

## Not done

Signed Drive URLs live 15 minutes. A new signature is a new address, so an open deck downloads its pictures again every ten minutes, and a Drive grid its thumbnails about every five. Writer keeps a picture it already shows and takes the new address only when the old one fails to load, so after 15 minutes the picture no longer opens in a new tab until the page is reloaded. A longer lifetime, rounded so that readers share an address, would end the rest. It also lengthens how long a leaked link works, so that is a separate decision.
