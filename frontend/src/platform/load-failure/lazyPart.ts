import { Button, LoadingIndicator } from 'frappe-ui'
import { defineAsyncComponent, h, type Component } from 'vue'

import { translate as __ } from '@/platform/translation'

import { handleLoadFailure } from './handled'

const BOX = 'flex min-h-10 flex-1 flex-wrap items-center justify-center gap-3 p-3'

const Loading = () =>
  h(
    'div',
    { class: BOX, role: 'status', 'aria-label': __('Loading') },
    h(LoadingIndicator, { class: 'size-5 text-ink-gray-5' }),
  )

const Failed = () =>
  h('div', { class: BOX, role: 'alert' }, [
    h(
      'p',
      { class: 'text-p-sm text-ink-gray-6' },
      __('Check your connection, then reload the page.'),
    ),
    h(Button, { onClick: () => window.location.reload() }, () => __('Reload')),
  ])

export function defineLazyPart<Part extends Component>(loader: () => Promise<Part>) {
  return defineAsyncComponent({
    loader,
    loadingComponent: Loading,
    errorComponent: Failed,
    onError: (error, _retry, fail) => {
      handleLoadFailure(error)
      fail()
    },
  })
}
