export function streamValues(this: ReadableStream, { preventCancel = false } = {}) {
  const reader = this.getReader()

  return {
    async next() {
      try {
        const result = await reader.read()
        if (result.done) reader.releaseLock()
        return result
      } catch (error) {
        reader.releaseLock()
        throw error
      }
    },
    async return(value: unknown) {
      try {
        if (!preventCancel) await reader.cancel(value)
      } finally {
        reader.releaseLock()
      }
      return { done: true, value }
    },
    [Symbol.asyncIterator]() {
      return this
    },
  }
}

if (!(Symbol.asyncIterator in ReadableStream.prototype)) {
  for (const key of [Symbol.asyncIterator, 'values'] as const) {
    Object.defineProperty(ReadableStream.prototype, key, {
      value: streamValues,
      writable: true,
      configurable: true,
    })
  }
}
