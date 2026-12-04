import { describe, expect, it } from 'vitest'

import { imagePrintDocument } from '@/apps/mail/utils/html'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('imagePrintDocument', () => {
  it('preserves the filename and image URL without injecting markup', () => {
    const filename = 'photo.png</title><b>notes</b>'
    const src = '/preview/1?a=1&b=2" data-x="1'
    const doc = parse(imagePrintDocument(filename, src))
    const image = doc.querySelector('img')

    expect(doc.title).toBe(filename)
    expect(doc.querySelector('b')).toBeNull()
    expect(image?.getAttribute('src')).toBe(src)
    expect(image?.getAttributeNames()).toEqual(['src'])
  })
})
