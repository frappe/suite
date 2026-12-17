import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'

import { sheetPaths } from '../engine/xlsx-charts'
import { XmlParser } from './xmlParser'

const browserParser = globalThis.DOMParser

afterEach(() => {
  globalThis.DOMParser = browserParser
})

async function bookWith(names: string[]) {
  const book = new ExcelJS.Workbook()
  for (const name of names) book.addWorksheet(name)
  return JSZip.loadAsync(await book.xlsx.writeBuffer())
}

describe("the converter's XML parser", () => {
  it("finds each sheet's part as the browser's DOMParser does", async () => {
    const zip = await bookWith(['Main', 'Q1 & Q2', 'Say "hi"', "It's <new>", 'Ünïcode ✓'])
    const inBrowser = await sheetPaths(zip)
    Object.assign(globalThis, { DOMParser: XmlParser })
    const inNode = await sheetPaths(zip)
    expect(inBrowser.size).toBe(5)
    expect([...inNode]).toEqual([...inBrowser])
  })

  it('reads attributes, text, CDATA and nesting', () => {
    const xml =
      '<?xml version="1.0"?><!-- note --><r:a xmlns:r="x" r:id="1&amp;2"><b v=\'3\'/><c>t&lt;1<![CDATA[<raw>]]></c></r:a>'
    const root = new XmlParser().parseFromString(xml).documentElement
    expect(root?.localName).toBe('a')
    expect(root?.getAttribute('r:id')).toBe('1&2')
    expect(root?.attributes.find((a) => a.localName === 'id')?.value).toBe('1&2')
    expect(root?.children.map((child) => child.localName)).toEqual(['b', 'c'])
    expect(root?.children[0]?.getAttribute('v')).toBe('3')
    expect(root?.children[1]?.textContent).toBe('t<1<raw>')
  })

  it('reads a > inside an attribute value as part of the value', () => {
    const xml = `<a v="1>2" w='3>4'><b/></a>`
    const root = new XmlParser().parseFromString(xml).documentElement
    expect(root?.getAttribute('v')).toBe('1>2')
    expect(root?.getAttribute('w')).toBe('3>4')
    expect(root?.children.map((child) => child.localName)).toEqual(['b'])
  })
})
