import {
  defineComponent,
  Fragment,
  h,
  render,
  shallowRef,
  type AppContext,
  type Component,
} from 'vue'

type DialogModule = { default: Component }

interface Entry {
  id: number
  component: Component
  props: Record<string, unknown>
  open: boolean
  settle: () => void
}

const entries = shallowRef<Entry[]>([])
let nextId = 0
let hostContext: AppContext | null = null

function close(id: number) {
  const entry = entries.value.find((candidate) => candidate.id === id)
  if (!entry?.open) return
  entries.value = entries.value.map((candidate) =>
    candidate.id === id ? { ...candidate, open: false } : candidate,
  )
  entry.settle()
}

function prune(id: number) {
  entries.value = entries.value.filter((candidate) => candidate.id !== id || candidate.open)
}

const DialogHost = defineComponent({
  name: 'DialogHost',
  setup: () => () =>
    h(
      Fragment,
      entries.value.map((entry) =>
        h(entry.component, {
          key: entry.id,
          ...entry.props,
          open: entry.open,
          'onUpdate:open': (open: boolean) => {
            if (!open) close(entry.id)
          },
          onAfterLeave: () => prune(entry.id),
        }),
      ),
    ),
})

let mounted = false

function mountHost(context: AppContext | undefined) {
  if (mounted) return
  mounted = true
  hostContext = context ?? hostContext
  const vnode = h(DialogHost)
  vnode.appContext = hostContext
  render(vnode, document.createElement('div'))
}

export function rememberDialogContext(context: AppContext | undefined): void {
  if (context && !hostContext) hostContext = context
}

export async function presentDialog<Result>(
  context: AppContext | undefined,
  load: () => Promise<DialogModule>,
  props: Record<string, unknown>,
  resultEvent?: string,
): Promise<Result | undefined> {
  const component = (await load()).default
  mountHost(context)
  return new Promise((resolve) => {
    let result: Result | undefined
    const handlers = resultEvent
      ? {
          [`on${resultEvent[0].toUpperCase()}${resultEvent.slice(1)}`]: (value: Result) => {
            result = value
          },
        }
      : {}
    entries.value = [
      ...entries.value.filter((entry) => entry.open),
      {
        id: nextId++,
        component,
        props: { ...props, ...handlers },
        open: true,
        settle: () => resolve(result),
      },
    ]
  })
}
