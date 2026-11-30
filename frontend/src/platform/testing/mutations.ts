import { reactive, ref } from 'vue'

async function attempt(run: () => unknown, refused: (refusal: Error) => void) {
  try {
    return await run()
  } catch (cause) {
    if (cause instanceof Error) {
      refused(cause)
    }

    throw cause
  }
}

export function fakeMutation(
  run: (input: unknown) => unknown,
  toast: (message: string) => void,
  options?: { silent?: boolean },
) {
  const error = ref<Error | null>(null)
  function keep(refusal: Error) {
    error.value = refusal
    if (!options?.silent) {
      toast(refusal.message)
    }
  }

  return reactive({
    isPending: false,
    error,
    reset: () => {
      error.value = null
    },
    run: (input: unknown) => {
      error.value = null

      return attempt(() => run(input), keep)
    },
  })
}
