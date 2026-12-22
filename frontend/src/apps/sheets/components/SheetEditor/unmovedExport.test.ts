import { toast } from 'frappe-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { downloadUnmoved } from './unmovedExport'

vi.mock('frappe-ui', () => ({
  toast: { loading: vi.fn(() => 'id'), dismiss: vi.fn(), success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/api', () => ({ api: {}, client: {} }))

afterEach(() => vi.restoreAllMocks())

function savedAs() {
  const saved: { download: string; href: string }[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ download: this.download, href: this.href })
  })
  URL.createObjectURL = vi.fn(() => 'blob:file')
  return saved
}

describe('downloading a sheet that could not be moved', () => {
  it('asks for the node and saves the file under the title', async () => {
    const saved = savedAs()
    const ask = vi.fn(async () => new Blob(['x']))

    expect(await downloadUnmoved('abc123', 'Budget', ask)).toBe(true)
    expect(ask).toHaveBeenCalledWith('abc123')
    expect(saved).toEqual([{ download: 'Budget.xlsx', href: 'blob:file' }])
  })

  it('does not double the extension of a title that has it', async () => {
    const saved = savedAs()
    await downloadUnmoved('n', 'Budget.XLSX', async () => new Blob(['x']))
    expect(saved.map((file) => file.download)).toEqual(['Budget.xlsx'])
  })

  it("says why and saves nothing when the server can't build it", async () => {
    const saved = savedAs()
    const ask = vi.fn(async () => {
      throw new Error('NO_COPY: this spreadsheet has no readable copy')
    })

    expect(await downloadUnmoved('n', 'Budget', ask)).toBe(false)
    expect(saved).toEqual([])
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't download Budget.xlsx",
      expect.objectContaining({ description: 'NO_COPY: this spreadsheet has no readable copy' }),
    )
  })
})
