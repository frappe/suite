const MAX_CHARACTERS = 8 * 1024 * 1024
const NOT_MODIFIED = 304

interface Answer {
  etag: string
  text: string
}

export interface AnswerMemory {
  fetch(fetcher: typeof fetch, url: string, init: RequestInit): Promise<Response>
  clear(): void
}

export function rememberAnswers(maxCharacters = MAX_CHARACTERS): AnswerMemory {
  const answers = new Map<string, Answer>()
  const newest = new Map<string, symbol>()
  let held = 0

  function forget(url: string) {
    held -= answers.get(url)?.text.length ?? 0
    answers.delete(url)
  }

  function remember(url: string, answer: Answer) {
    forget(url)
    if (answer.text.length > maxCharacters / 4) return
    answers.set(url, answer)
    held += answer.text.length
    for (const oldest of answers.keys()) {
      if (held <= maxCharacters) return
      forget(oldest)
    }
  }

  return {
    async fetch(fetcher, url, init) {
      const known = answers.get(url)
      const question = Symbol(url)
      newest.set(url, question)
      const isNewest = () => newest.get(url) === question
      const headers = new Headers(init.headers)
      if (known) headers.set('If-None-Match', known.etag)

      try {
        const response = await fetcher(url, known ? { ...init, headers } : init)
        if (known && response?.status === NOT_MODIFIED) {
          if (isNewest()) remember(url, known)
          return new Response(known.text, { headers: response.headers })
        }

        const etag = response?.status === 200 ? response.headers.get('ETag') : null
        if (!etag) {
          if (isNewest() || answers.get(url) === known) forget(url)
          return response
        }
        const text = await response.text()
        if (isNewest()) remember(url, { etag, text })
        return new Response(text, { headers: response.headers })
      } finally {
        if (isNewest()) newest.delete(url)
      }
    },
    clear() {
      answers.clear()
      newest.clear()
      held = 0
    },
  }
}
