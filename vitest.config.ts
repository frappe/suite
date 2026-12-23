import path from 'node:path'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

const frontend = path.resolve(__dirname, 'frontend')
const jsdomVmEnvironment = path.resolve(frontend, 'src/test/jsdom-vm-env.mjs')

const UNIFIED_INCLUDES = [
  'src/{api,shell,platform,composition}/**/*.test.{js,ts}',
  'src/apps/drive/{files,client}/**/*.test.{js,ts}',
  'src/apps/{writer,sheets,slides}/surface/**/*.test.{js,ts}',
  'packages/collab-client/src/**/*.test.ts',
]

const UNIFIED_NATIVE_THREADS = [
  'src/composition/routes.test.ts',
  'src/composition/notifications/NotificationsBell.test.ts',
  'src/shell/GuestSurface.test.ts',
  'src/apps/sheets/surface/SheetsSurface.versions.test.ts',
  'src/apps/sheets/surface/recovery.test.ts',
  'src/apps/writer/surface/writer-surface-freeze.test.ts',
  'src/apps/drive/files/pages/FilesPage.test.ts',
  'src/apps/drive/files/features/downloads.test.ts',
]

const LEGACY_NODE_THREADS = [
  'src/apps/sheets/core/**/*.test.{js,ts}',
  'src/apps/sheets/sync/editor/**/*.test.{js,ts}',
  'src/apps/sheets/sync/everyKind.test.ts',
  'src/apps/sheets/sync/fastFile.test.ts',
  'src/apps/sheets/sync/importedCopy.test.ts',
  'src/apps/sheets/sync/nextCopy.test.ts',
  'src/apps/sheets/sync/recordedRuns.test.ts',
  'src/apps/sheets/sync/workbook.test.ts',
  'src/apps/sheets/sync/xlsxDownload.test.ts',
  'src/apps/sheets/collab/agent.test.ts',
  'src/apps/sheets/collab/check.test.ts',
  'src/apps/sheets/collab/encode.test.ts',
  'src/apps/sheets/collab/glue.test.ts',
  'src/apps/sheets/collab/history.test.ts',
  'src/apps/sheets/collab/index.test.ts',
  'src/apps/sheets/collab/limits.test.ts',
  'src/apps/sheets/collab/persist.test.ts',
  'src/apps/sheets/collab/schema.test.ts',
  'src/apps/sheets/collab/split.test.ts',
  'src/apps/sheets/collab/state.test.ts',
  'src/apps/sheets/collab/types.test.ts',
  'src/apps/sheets/collab/undo.fuzz.test.ts',
  'src/apps/writer/collab/bundles.test.ts',
]

const LEGACY_NATIVE_THREADS = [
  'src/apps/sheets/collab/bundles.test.ts',
  'src/apps/sheets/collab/conversion.test.ts',
  'src/apps/sheets/collab/cut-paste.test.ts',
  'src/apps/sheets/collab/engine-cache.test.ts',
  'src/apps/sheets/collab/html.test.ts',
  'src/apps/sheets/collab/messages.test.ts',
  'src/apps/sheets/collab/open-sync.test.ts',
  'src/apps/sheets/collab/restore.test.ts',
  'src/apps/sheets/collab/room.test.ts',
  'src/apps/sheets/sync/session/**/*.test.{js,ts}',
  'src/apps/sheets/sync/versionFile.test.ts',
  'src/router/staticRoutes.test.ts',
  'src/apps/mail/router.test.ts',
  'src/apps/mail/stores/session.test.ts',
  'src/apps/slides/index.test.ts',
  'src/apps/slides/collab/deckJson.test.ts',
  'src/apps/sheets/canvas/text-centre.test.ts',
  'src/apps/sheets/components/SheetEditor/useShortcuts.test.ts',
  'src/apps/writer/recovery/deviceCopies.test.ts',
  'src/apps/meet/utils/diagnostics/problemReport.test.ts',
  'src/apps/drive/index.test.ts',
]

export default defineConfig({
  root: frontend,
  plugins: [vue()],
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(frontend, 'src') },
      {
        find: 'frappe-ui/experimental',
        replacement: path.resolve(frontend, 'src/test/frappe-ui-experimental-stub.ts'),
      },
      { find: /^frappe-ui$/, replacement: path.resolve(frontend, 'recorder/frappeUi.ts') },
    ],
  },
  test: {
    environment: jsdomVmEnvironment,
    pool: 'vmForks',
    passWithNoTests: true,
    setupFiles: [path.resolve(frontend, 'src/test/setup.ts')],
    server: { deps: { inline: [/@tiptap\/extension-collaboration/] } },
    retry: process.env.CI ? 2 : 0,
    maxWorkers: process.env.CI ? undefined : 4,
    vmMemoryLimit: process.env.CI ? undefined : '1GB',
    silent: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unified',
          include: UNIFIED_INCLUDES,
          exclude: UNIFIED_NATIVE_THREADS,
        },
      },
      {
        extends: true,
        test: {
          name: 'unified-native',
          pool: 'threads',
          environment: 'jsdom',
          include: UNIFIED_NATIVE_THREADS,
        },
      },
      {
        extends: true,
        test: {
          name: 'legacy',
          include: ['src/**/*.test.{js,ts}', 'recorder/**/*.test.{js,ts}'],
          exclude: [
            'src/{api,shell,platform,composition}/**/*.test.{js,ts}',
            'src/apps/drive/{files,client}/**/*.test.{js,ts}',
            'src/apps/{writer,sheets,slides}/surface/**/*.test.{js,ts}',
            ...LEGACY_NATIVE_THREADS,
            ...LEGACY_NODE_THREADS,
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'legacy-native',
          pool: 'threads',
          environment: 'jsdom',
          include: LEGACY_NATIVE_THREADS,
        },
      },
      {
        extends: true,
        test: {
          name: 'legacy-node',
          pool: 'threads',
          environment: 'node',
          include: LEGACY_NODE_THREADS,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reportOnFailure: true,
      include: ['src/**/*.{js,ts,vue}', 'recorder/**/*.{ts,vue}'],
      exclude: [
        '**/*.test.{js,ts}',
        '**/test-utils.{js,ts}',
        '**/*.d.ts',
        '**/__fixtures__/**',
        'recorder/frappeUi.ts',
        'src/apps/sheets/core/ironcalc-gate/**',
        'src/test/**',
      ],
      reporter: ['text', 'json-summary', 'lcov', 'cobertura'],
      reportsDirectory: 'test-results/coverage',
    },
  },
})
