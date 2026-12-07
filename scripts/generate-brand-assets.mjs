import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const at = (...parts) => path.join(repo, ...parts)

const { appTileSvg } = await import(
  `data:text/javascript;base64,${Buffer.from(
    ts.transpileModule(fs.readFileSync(at('frontend/src/platform/app-icons/glyphs.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  ).toString('base64')}`
)

function onPath(name) {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .map((dir) => path.join(dir, name))
    .find((candidate) => fs.existsSync(candidate))
}

function playwrightChromes(dirPattern, binaries) {
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), '.cache/ms-playwright'),
    path.join(os.homedir(), 'Library/Caches/ms-playwright'),
  ].filter((root) => root && fs.existsSync(root))
  const byRevision = (dir) => Number(dir.split('-').at(-1)) || 0
  return roots.flatMap((root) =>
    fs
      .readdirSync(root)
      .filter((dir) => dirPattern.test(dir))
      .sort((a, b) => byRevision(b) - byRevision(a))
      .flatMap((dir) => binaries.map((binary) => path.join(root, dir, binary))),
  )
}

const HEADLESS_SHELL_BINARIES = [
  'chrome-headless-shell-linux64/chrome-headless-shell',
  'chrome-headless-shell-mac-arm64/chrome-headless-shell',
  'chrome-headless-shell-mac-x64/chrome-headless-shell',
]

const FULL_CHROME_BINARIES = [
  'chrome-linux/chrome',
  'chrome-linux64/chrome',
  'chrome-mac/Chromium.app/Contents/MacOS/Chromium',
  'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium',
]

const CHROME =
  process.env.CHROME_PATH ??
  process.env.CHROME ??
  [
    ...playwrightChromes(/^chromium_headless_shell-\d+$/, HEADLESS_SHELL_BINARIES),
    onPath('chrome-headless-shell'),
    ...playwrightChromes(/^chromium-\d+$/, FULL_CHROME_BINARIES),
    onPath('google-chrome'),
    onPath('google-chrome-stable'),
    onPath('chromium'),
    onPath('chromium-browser'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ].find((candidate) => candidate && fs.existsSync(candidate))

const SUITE_LOGO = fs.readFileSync(at('frontend/public/logo.svg'), 'utf8')
const SUITE_TEAL = SUITE_LOGO.match(/fill="(#[0-9a-fA-F]{6})"/)?.[1]
const SPLASH_SCALE = 0.3
const MASKABLE_SCALE = 0.8
const SPLASH_BACKGROUND = '#ffffff'
const TRANSPARENT = 'transparent'

const PWA_ICONS = [
  { name: 'icon-512.maskable.png', size: 512 },
  { name: 'icon-192.maskable.png', size: 192 },
  { name: 'apple-icon-180.png', size: 180 },
]

const DEVICES = JSON.parse(
  fs.readFileSync(at('frontend/src/platform/pwa/splash-devices.json'), 'utf8'),
)

const STATIC_PNGS = [
  { file: 'suite/public/images/suite.png', svg: SUITE_LOGO, size: 280 },
  { file: 'suite/public/writer/images/writer.png', svg: appTileSvg('writer'), size: 280 },
  { file: 'suite/public/sheets/images/sheets.png', svg: appTileSvg('sheets'), size: 280 },
  { file: 'suite/public/slides/images/slides.png', svg: appTileSvg('slides'), size: 280 },
  { file: 'suite/public/draw/images/draw.png', svg: appTileSvg('draw'), size: 280 },
]

function square({ file, svg, size, background = TRANSPARENT }) {
  const scale = file.endsWith('.maskable.png') ? MASKABLE_SCALE : 1
  const logo = Math.round(size * scale)
  return { file: at(file), svg, width: size, height: size, logo, background }
}

function suitePwaCanvases() {
  const dir = 'frontend/public/pwa/suite'
  const icons = PWA_ICONS.map(({ name, size }) =>
    square({ file: `${dir}/${name}`, svg: SUITE_LOGO, size, background: SUITE_TEAL }),
  )
  const splashes = DEVICES.flatMap(({ width, height, dpr }) => {
    const [w, h] = [width * dpr, height * dpr]
    const splash = (canvasWidth, canvasHeight) => ({
      file: at(`${dir}/splash/apple-splash-${canvasWidth}-${canvasHeight}.png`),
      svg: SUITE_LOGO,
      width: canvasWidth,
      height: canvasHeight,
      logo: Math.round(Math.min(w, h) * SPLASH_SCALE),
      background: SPLASH_BACKGROUND,
    })
    return [splash(w, h), splash(h, w)]
  })
  return [...icons, ...splashes]
}

async function waitForScreenshot(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  let previous = -1
  while (Date.now() < deadline) {
    await delay(120)
    if (!fs.existsSync(file)) continue
    const { size } = fs.statSync(file)
    if (size > 0 && size === previous) return
    previous = size
  }
  throw new Error(`Chrome produced no screenshot at ${file} within ${timeoutMs}ms`)
}

async function render(canvas, tmp) {
  const work = fs.mkdtempSync(path.join(tmp, 'canvas-'))
  const page = path.join(work, 'page.html')
  fs.writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; overflow: hidden; background: ${canvas.background}; }
  body { width: ${canvas.width}px; height: ${canvas.height}px;
         display: flex; align-items: center; justify-content: center; }
  svg { width: ${canvas.logo}px; height: ${canvas.logo}px; display: block; }
</style>${canvas.svg}`,
  )
  fs.mkdirSync(path.dirname(canvas.file), { recursive: true })
  fs.rmSync(canvas.file, { force: true })

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--default-background-color=00000000',
      '--virtual-time-budget=2000',
      '--force-device-scale-factor=1',
      `--user-data-dir=${path.join(work, 'profile')}`,
      `--window-size=${canvas.width},${canvas.height}`,
      `--screenshot=${canvas.file}`,
      `file://${page}`,
    ],
    { stdio: 'ignore' },
  )
  try {
    await waitForScreenshot(canvas.file, 60_000)
  } finally {
    chrome.kill('SIGKILL')
  }
}

async function renderAll(canvases, tmp, concurrency = 6) {
  const queue = [...canvases]
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let canvas = queue.shift(); canvas; canvas = queue.shift()) {
        await render(canvas, tmp)
        console.log(`  ${path.relative(repo, canvas.file)}`)
      }
    }),
  )
}

if (!CHROME || !fs.existsSync(CHROME)) {
  console.error('Chrome not found. Set CHROME_PATH to Chrome, Chromium or chrome-headless-shell.')
  process.exit(1)
}
if (!SUITE_TEAL) throw new Error('No solid tile colour found in frontend/public/logo.svg')

const canvases = [...suitePwaCanvases(), ...STATIC_PNGS.map(square)]
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-assets-'))
try {
  await renderAll(canvases, tmp)
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(`Rendered ${canvases.length} images.`)
