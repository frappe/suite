import { describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { api } from '@/api'
import { TransportError, type Operation, type TransportOptions } from '@/platform/transport'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const server = vi.hoisted(() => ({
  requests: fromPartial<string[]>([]),
  created: fromPartial<string[]>([]),
  refusedFolder: '',
  documents: fromPartial<Record<string, { role: number; folder: number | null }>>({
    brief: { role: 10, folder: 10 },
    mine: { role: 50, folder: 50 },
    'in-viewed-folder': { role: 40, folder: 10 },
    'shared-alone': { role: 10, folder: null },
  }),
}))

vi.mock('@/platform/transport', async (actual) => ({
  ...(await actual<typeof import('@/platform/transport')>()),
  transport: {
    request: async (
      operation: Operation,
      input: { node: string; parent_node?: string },
      options?: TransportOptions,
    ) => {
      server.requests.push(`${operation.id} ${input.node}`)
      if (operation.id === api.drive.roots.list.id) {
        return { personal: { node: 'my-files', title: 'My files' }, organization: null }
      }

      if (operation.id === api.drive.nodes.createDocument.id) {
        const parent = input.parent_node ?? ''
        const scope = options?.context?.scope() ?? operation.scope?.(input)
        if (parent === server.refusedFolder && !scope?.headers?.['X-Drive-Links']) {
          const refusal = { type: 'DriveForbidden', message: 'Not allowed', status: 403 }
          throw new TransportError(refusal)
        }

        server.created.push(parent)
        return { name: 'copy' }
      }

      if (operation.id !== 'node_get') return {}
      const document = server.documents[input.node]
      const folder = document ? document.folder : 10
      return {
        name: input.node,
        title: document ? 'Brief' : 'Plan.pdf',
        kind: document ? 'document' : 'file',
        parent_node: 'p',
        root: 'r',
        state: 'Active',
        trash_root: null,
        trashed_at: null,
        size: 1,
        mime: document ? null : 'application/pdf',
        url: document ? null : '/f/plan',
        content_doctype: document ? 'Writer Document' : null,
        content_docname: document ? 'WD-1' : null,
        is_template: 0,
        owner: {
          id: 'asha@example.com',
          full_name: 'Asha',
          user_image: null,
          email: null,
          is_guest: false,
        },
        creation: null,
        modified: null,
        content_modified: null,
        access: { role: document?.role ?? 10, via_link: null },
        breadcrumbs:
          folder === null ? [] : [{ name: 'p', title: 'Projects', kind: 'folder', role: folder }],
      }
    },
  },
}))

const {
  openDocumentSession,
  rememberDriveLink,
  useDriveDocumentActions,
  useDriveDocumentCreation,
} = await import('./index')
await import('./files/features/document/DocumentHeader.vue')

describe('Opening a node', () => {
  it('opens a file preview or a document from one read of the node', async () => {
    const file = await openDocumentSession('plan')
    expect(file.contentDoctype).toBe('File')
    const document = await openDocumentSession('brief')
    expect([document.contentDoctype, document.contentDocname]).toEqual(['Writer Document', 'WD-1'])

    expect(server.requests.filter((request) => request.startsWith('node_get'))).toEqual([
      'node_get plan',
      'node_get brief',
    ])
    file.dispose()
    document.dispose()
  })
})

describe("A document's Drive menu", () => {
  async function nodeActionLabels(node: string): Promise<string[]> {
    const session = await openDocumentSession(node)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:path(.*)*', component: { render: () => null } }],
    })
    let labels: string[] = []
    const app = createApp(
      defineComponent({
        setup() {
          const { file, remove } = useDriveDocumentActions(session).value
          labels = [...file, ...remove].map((action) => action.label)
          return () => null
        },
      }),
    )
    app.use(router).mount(document.createElement('div'))
    app.unmount()
    session.dispose()
    return labels
  }

  it('offers Make a copy, then Move to trash, to the owner of the document and its folder', async () => {
    expect(await nodeActionLabels('mine')).toEqual(['Make a copy', 'Move to trash'])
  })

  it('hides Make a copy from a caller who only views the folder, even with edit on the document', async () => {
    expect(await nodeActionLabels('in-viewed-folder')).not.toContain('Make a copy')
  })

  it('hides Make a copy from a caller who can see the document but not its folder', async () => {
    expect(await nodeActionLabels('shared-alone')).not.toContain('Make a copy')
  })
})

describe('Creating a document beside another', () => {
  async function createdIn(original: string, refusedFolder = ''): Promise<string[]> {
    server.created = []
    server.refusedFolder = refusedFolder
    const session = await openDocumentSession(original)
    let creation = fromPartial<ReturnType<typeof useDriveDocumentCreation>>({})
    const app = createApp(
      defineComponent({
        setup() {
          creation = useDriveDocumentCreation()
          return () => null
        },
      }),
    )
    app.mount(document.createElement('div'))
    await creation.run({ content_doctype: 'Drawing', beside: session })
    app.unmount()
    session.dispose()
    return server.created
  }

  it('uses the folder of the original when the caller can add files there', async () => {
    expect(await createdIn('mine')).toEqual(['p'])
  })

  it('uses My files when the caller only views the folder, or cannot see it', async () => {
    expect(await createdIn('in-viewed-folder')).toEqual(['my-files'])
    expect(await createdIn('shared-alone')).toEqual(['my-files'])
  })

  it('uses My files when the folder has since stopped taking files', async () => {
    expect(await createdIn('mine', 'p')).toEqual(['my-files'])
  })

  it('uses My files when only a share link lets the caller add files to the folder', async () => {
    rememberDriveLink('a'.repeat(22), 'p')
    expect(await createdIn('mine', 'p')).toEqual(['my-files'])
  })
})
