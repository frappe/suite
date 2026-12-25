import fs from 'fs'
import path from 'path'
import vue from '@vitejs/plugin-vue'
import frappeui from 'frappe-ui/vite'
import { lucideIconsPlugin } from 'frappe-ui/vite/lucideIconsPlugin'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

import { appSideEffects } from './scripts/vite-app-side-effects.mjs'
import { gzippedAsset } from './scripts/vite-gzipped-asset.mjs'

const frappeUIPath = path.resolve(__dirname, 'frappe-ui/src/index.ts')
const frappeUIExperimentalPath = path.resolve(__dirname, 'frappe-ui/experimental.ts')
const flockSdkPath = path.resolve(__dirname, 'flock/packages/core/src/index.ts')
const localFlockSdk = process.env.SUITE_FLOCK_SDK === 'local'
if (localFlockSdk && !fs.existsSync(flockSdkPath)) {
  throw new Error('No Flock checkout at flock/. Run `git submodule update --init flock`.')
}

const emitSlidesServiceWorker = () => ({
  name: 'slides-service-worker',
  apply: 'build' as const,
  writeBundle() {
    const swSource = path.resolve(__dirname, 'frontend/src/apps/slides/service-worker.js')
    const swOutput = path.resolve(__dirname, 'suite/www/service-worker.js')
    fs.mkdirSync(path.dirname(swOutput), { recursive: true })
    fs.copyFileSync(swSource, swOutput)
  },
})

const serveNoiseSuppressionAssets = () => {
  const noiseDir = path.resolve(__dirname, 'suite/public/noise-suppression')
  return {
    name: 'serve-noise-suppression-assets',
    apply: 'serve' as const,
    configureServer(server: {
      middlewares: {
        use: (path: string, fn: (req: any, res: any, next: () => void) => void) => void
      }
    }) {
      server.middlewares.use('/noise-suppression', (req, res, next) => {
        const rel =
          (req.url || '/').split('?')[0].replace(/^\//, '') || 'audio-worklet-processor.js'
        const filePath = path.resolve(noiseDir, rel)
        const relative = path.relative(noiseDir, filePath)
        if (relative.startsWith('..') || path.isAbsolute(relative) || !fs.existsSync(filePath)) {
          next()
          return
        }
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/javascript')
        res.setHeader('Cache-Control', 'no-cache')
        fs.createReadStream(filePath).pipe(res)
      })
    },
  }
}

const benchRoot = path.resolve(__dirname, '../..')
const commonSiteConfigPath = path.join(benchRoot, 'sites/common_site_config.json')
const commonSiteConfig = fs.existsSync(commonSiteConfigPath)
  ? JSON.parse(fs.readFileSync(commonSiteConfigPath, 'utf-8'))
  : {}
const defaultSite = commonSiteConfig.default_site || 'localhost'
const suiteBuild = String(Date.now())
const mergeChunksBelow = Number(process.env.SUITE_MERGE_CHUNKS_BELOW_KB ?? 0)

export default defineConfig(async ({ mode }) => ({
  root: path.resolve(__dirname, 'frontend'),
  define: {
    __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    __SITE_NAME__: JSON.stringify(defaultSite),
    __SOCKETIO_PORT__: JSON.stringify(commonSiteConfig.socketio_port || 9000),
    __SUITE_BUILD__: JSON.stringify(suiteBuild),
  },
  base: mode === 'production' ? '/assets/suite/frontend/' : '/',
  plugins: [
    appSideEffects(path.resolve(__dirname, 'frontend/src')),
    gzippedAsset(),
    lucideIconsPlugin(),
    serveNoiseSuppressionAssets(),
    frappeui({
      frappeProxy: { source: '^/(desk|app|login|api|assets|files|private|f/|(drive/)?l/)' },
      codeLanguages: false,
      lucideIcons: false,
      jinjaBootData: true,
      buildConfig: {
        outDir: path.resolve(__dirname, 'suite/public/frontend'),
        baseUrl: '/assets/suite/frontend/',
        indexHtmlPath: path.resolve(__dirname, 'suite/www/suite.html'),
        emptyOutDir: true,
        sourcemap: process.env.SUITE_SOURCEMAP !== '0',
      },
    }),
    vue(),
    {
      name: 'suite-build-stamp',
      transformIndexHtml: (html) =>
        html.replace('</head>', `<meta name="suite-build" content="${suiteBuild}">\n</head>`),
    },
    {
      name: 'suite-link-preview',
      apply: 'build',
      transformIndexHtml: (html) => {
        const title = '<title>Frappe Suite</title>'
        if (!html.includes(title)) throw new Error(`frontend/index.html must contain ${title}`)
        return html.replace(title, '{% include "suite/templates/includes/link_preview.html" %}')
      },
    },
    emitSlidesServiceWorker(),
    ...(process.env.IMPACT_BUILD
      ? [(await import('./.github/scripts/ci/impact/vite-plugin.mjs')).default()]
      : []),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/apps/mail',
      filename: 'sw.ts',
      injectRegister: null,
      injectManifest: {
        injectionPoint: undefined,
      },
      manifest: false,
      devOptions: {
        enabled: true,
        type: 'module',
      },
    }),
  ],
  worker: {
    plugins: () => [gzippedAsset()],
  },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, 'frontend/src') },
      {
        find: './fonts/Inter/inter.css',
        replacement: path.resolve(__dirname, 'frontend/src/platform/fonts/inter.css'),
      },
      {
        find: 'tailwind.config.js',
        replacement: path.resolve(__dirname, 'tailwind.config.js'),
      },
      ...(fs.existsSync(frappeUIPath)
        ? [
            { find: /^frappe-ui$/, replacement: frappeUIPath },
            { find: /^frappe-ui\/experimental$/, replacement: frappeUIExperimentalPath },
          ]
        : []),
      ...(localFlockSdk ? [{ find: /^@frappe\/finch$/, replacement: flockSdkPath }] : []),
    ],
    dedupe: [
      'mediasoup-client',
      'vue',
      'vue-router',
      'yjs',
      '@tiptap/pm',
      '@tiptap/pm/model',
      '@tiptap/pm/state',
      '@tiptap/pm/tables',
      '@tiptap/pm/view',
      'prosemirror-state',
      'prosemirror-view',
      'prosemirror-model',
      'prosemirror-tables',
      'reka-ui',
    ],
  },
  build: {
    manifest: process.env.SUITE_BUILD_MANIFEST || false,
    sourcemap: process.env.SUITE_SOURCEMAP !== '0',
    reportCompressedSize: false,
    target: 'esnext',
    rolldownOptions: mergeChunksBelow
      ? {
          output: {
            strictExecutionOrder: true,
            codeSplitting: {
              groups: [
                {
                  name: 'shared',
                  minShareCount: 2,
                  entriesAware: true,
                  entriesAwareMergeThreshold: mergeChunksBelow * 1024,
                },
              ],
            },
          },
        }
      : {},
    commonjsOptions: {
      include: [/tailwind.config.js/, /node_modules/],
    },
  },
  server: {
    port: 8085,
    allowedHosts: [
      defaultSite,
      'suite.localhost',
      ...(process.env.VITE_ALLOWED_HOSTS || '')
        .split(',')
        .map((host) => host.trim())
        .filter(Boolean),
    ],
    fs: {
      allow: [__dirname, benchRoot],
    },
  },
  optimizeDeps: {
    include: [
      'mediasoup-client > debug',
      'frappe-ui > highlight.js/lib/core',
      'frappe-ui > vue-sonner',
      'frappe-ui > lowlight',
      'yjs',
      'tailwind.config.js',
      '@tiptap/pm/model',
      '@tiptap/pm/state',
      '@tiptap/pm/tables',
      '@tiptap/pm/view',
      '@tiptap/y-tiptap',
      'frappe-ui > @codemirror/autocomplete',
      '@codemirror/commands',
      '@codemirror/language',
      '@codemirror/search',
      '@codemirror/state',
      '@codemirror/view',
      '@lezer/highlight',
      '@codemirror/lang-css',
      '@codemirror/lang-html',
      '@codemirror/lang-javascript',
      '@codemirror/lang-json',
      '@codemirror/lang-markdown',
      '@codemirror/lang-python',
      '@codemirror/lang-sass',
      '@codemirror/lang-sql',
      '@codemirror/lang-xml',
      '@codemirror/lang-yaml',
    ],
    exclude: mode === 'production' ? [] : ['frappe-ui', '@ironcalc/wasm'],
  },
}))
