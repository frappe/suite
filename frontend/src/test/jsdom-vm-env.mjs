import { builtinEnvironments } from 'vitest/runtime'

const jsdomEnv = builtinEnvironments.jsdom

const WEB_GLOBALS = [
  'ReadableStream',
  'WritableStream',
  'TransformStream',
  'CompressionStream',
  'DecompressionStream',
  'ByteLengthQueuingStrategy',
  'CountQueuingStrategy',
  'crypto',
  'Crypto',
  'SubtleCrypto',
  'CryptoKey',
  'Blob',
  'File',
  'FormData',
]

export default {
  name: 'jsdom-vm',
  viteEnvironment: 'client',
  async setupVM(options) {
    const env = await jsdomEnv.setupVM(options)
    const context = env.getVmContext()
    for (const name of WEB_GLOBALS) {
      const value = globalThis[name]
      if (typeof value !== 'undefined') {
        try {
          Object.defineProperty(context, name, {
            value,
            writable: true,
            configurable: true,
            enumerable: true,
          })
        } catch {
          continue
        }
      }
    }
    return env
  },
  async setup(global, options) {
    return jsdomEnv.setup(global, options)
  },
}
