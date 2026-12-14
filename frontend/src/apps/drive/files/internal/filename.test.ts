import { describe, expect, it } from 'vitest'

import { attachmentName, titleExtension } from './filename'

describe('titleExtension', () => {
  it.each([
    ['Report.pdf', 'pdf'],
    ['Scan.PDF', 'PDF'],
    ['archive.tar.gz', 'gz'],
    ['README', null],
    ['.env', null],
    ['notes.', null],
    ['v1.2 notes', null],
    ['clip.verylongext', null],
    ['clip.tenletters', 'tenletters'],
  ])('%s has extension %s', (title, extension) => {
    expect(titleExtension(title)).toBe(extension)
  })
})

describe('attachmentName', () => {
  it.each([
    ['attachment; filename=Plan.html', 'Plan.html'],
    ['attachment; filename="Q3 \\"draft\\".html"', 'Q3 "draft".html'],
    [
      'attachment; filename="notes; filename*=UTF-8\'\'evil.txt"',
      "notes; filename*=UTF-8''evil.txt",
    ],
    ["attachment; filename=Plan.html; filename*=UTF-8''%D0%9F%D0%BB%D0%B0%D0%BD.html", 'План.html'],
    ["attachment; filename=Plan.html; filename*=UTF-8'en'Plan%20Q3.html", 'Plan Q3.html'],
    ["attachment; filename*=UTF-8''%E0%A4%A; filename=Plan.html", 'Plan.html'],
    ['attachment', null],
    [null, null],
  ])('%s names the file %s', (disposition, name) => {
    expect(attachmentName(disposition)).toBe(name)
  })
})
