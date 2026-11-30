import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend')

const SCALE = Number(argValue('--scale') ?? 0.3)
const BACKGROUND = argValue('--background') ?? '#ffffff'

const APP = argValue('--app') ?? 'suite'
const LOGO = path.join(frontendRoot, `src/platform/brand/${APP}.svg`)
const OUT_DIR = path.join(frontendRoot, `public/pwa/${APP}`)
const SPLASH_DIR = path.join(OUT_DIR, 'splash')

const ICONS = [
  { name: 'icon-512.maskable.png', size: 512 },
  { name: 'icon-192.maskable.png', size: 192 },
  { name: 'apple-icon-180.png', size: 180 },
]
const DEVICES = JSON.parse(
  fs.readFileSync(path.join(frontendRoot, 'src/platform/pwa/splash-devices.json')),
)
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

function argValue(flag) {
  const i = process.argv.indexOf(flag)
  return i === -1 ? undefined : process.argv[i + 1]
}

function splashCanvases() {
  return DEVICES.flatMap(({ device, width, height, dpr }) => {
    const [w, h] = [width * dpr, height * dpr]
    const logo = Math.round(Math.min(w, h) * SCALE)
    const canvas = (file, width, height, orientation) => ({
      file: path.join(SPLASH_DIR, file),
      width,
      height,
      logo,
      background: BACKGROUND,
      label: `${device} (${orientation})`,
    })
    return [
      canvas(`apple-splash-${w}-${h}.png`, w, h, 'portrait'),
      canvas(`apple-splash-${h}-${w}.png`, h, w, 'landscape'),
    ]
  })
}

function iconCanvases(brandColor) {
  return ICONS.map(({ name, size }) => ({
    file: path.join(OUT_DIR, name),
    width: size,
    height: size,
    logo: size,
    background: brandColor,
    label: 'icon',
  }))
}

function brandColorOf(svg) {
  const match = svg.match(/fill="(#[0-9a-fA-F]{6})"/)
  if (!match) throw new Error(`No solid fill found in ${LOGO}`)
  return match[1]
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

async function render(canvas, svg, tmp) {
  const html = `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; overflow: hidden; background: ${canvas.background}; }
  body { width: ${canvas.width}px; height: ${canvas.height}px;
         display: flex; align-items: center; justify-content: center; }
  /* CSS wins over the SVG's own width/height attributes. */
  svg { width: ${canvas.logo}px; height: ${canvas.logo}px; display: block; }
</style>${svg}`

  const page = path.join(tmp, 'page.html')
  const shot = canvas.file
  fs.writeFileSync(page, html)
  fs.rmSync(shot, { force: true })

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--virtual-time-budget=2000',
      '--force-device-scale-factor=1',
      `--user-data-dir=${path.join(tmp, 'profile')}`,
      `--window-size=${canvas.width},${canvas.height}`,
      `--screenshot=${shot}`,
      `file://${page}`,
    ],
    { stdio: 'ignore' },
  )
  try {
    await waitForScreenshot(shot, 60_000)
  } finally {
    chrome.kill('SIGKILL')
    for (const lock of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
      fs.rmSync(path.join(tmp, 'profile', lock), { force: true })
    }
  }
}

if (!fs.existsSync(CHROME)) {
  console.error(`Chrome not found at ${CHROME}`)
  console.error('Install Google Chrome, or point CHROME at another Chromium build.')
  process.exit(1)
}

const svg = fs.readFileSync(LOGO, 'utf8')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-assets-'))
fs.mkdirSync(SPLASH_DIR, { recursive: true })

const all = [...iconCanvases(brandColorOf(svg)), ...splashCanvases()]
console.log(
  `Rendering ${ICONS.length} icons and ${all.length - ICONS.length} launch screens at scale ${SCALE}...`,
)
try {
  for (const canvas of all) {
    await render(canvas, svg, tmp)
    console.log(`  ${path.relative(OUT_DIR, canvas.file).padEnd(35)} ${canvas.label}`)
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(`Done -> ${path.relative(frontendRoot, OUT_DIR)}`)
