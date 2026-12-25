import path from 'node:path'

const EFFECT_MODULES = [
  'main.ts',
  'start.ts',
  'boot/config.ts',
  'apps/mail/runtime.ts',
  'apps/meet/runtime.ts',
  'platform/pdf/index.ts',
  'platform/pdf/streamValues.ts',
]
const STYLE = /\.(?:css|scss)(?:\?|$)/
const BARE_IMPORT = /^\s*(?:import\s+|(?:await|void)\s+import\(\s*)['"]([^'"]+)['"],?\s*\)?;?\s*$/gm

export function appSideEffects(sourceRoot) {
  const effectModules = new Set(EFFECT_MODULES.map((file) => path.join(sourceRoot, file)))
  const isPure = (id) => {
    const file = id.split('?', 1)[0]
    return file.startsWith(sourceRoot + path.sep) && !STYLE.test(id) && !effectModules.has(file)
  }

  return {
    name: 'suite-app-side-effects',
    apply: 'build',
    enforce: 'pre',
    config: () => ({
      build: {
        rollupOptions: {
          treeshake: { moduleSideEffects: (id) => !isPure(id) && undefined },
        },
      },
    }),
    async transform(code, id) {
      if (!id.startsWith(sourceRoot + path.sep) || STYLE.test(id)) return
      for (const [, source] of code.matchAll(BARE_IMPORT)) {
        const target = await this.resolve(source, id)
        if (target && isPure(target.id)) {
          this.error(
            `${source} is imported only for its effect. Add it to EFFECT_MODULES in scripts/vite-app-side-effects.mjs.`,
          )
        }
      }
    },
  }
}
