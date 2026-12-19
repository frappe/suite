interface XmlAttribute {
  name: string
  localName: string
  value: string
}

const TOKEN =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][\s\S]*?>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const ENTITY = /&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi
const NAMED = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
])

const localOf = (name: string) => name.slice(name.indexOf(':') + 1)

function decoded(text: string): string {
  return text.replace(ENTITY, (_all, hex?: string, dec?: string, named?: string) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16))
    if (dec) return String.fromCodePoint(parseInt(dec, 10))
    return NAMED.get(named?.toLowerCase() ?? '') ?? ''
  })
}

class XmlElement {
  readonly localName: string
  readonly children: XmlElement[] = []
  readonly attributes: XmlAttribute[]
  private texts: string[] = []

  constructor(
    readonly tagName: string,
    attributes: string,
  ) {
    this.localName = localOf(tagName)
    this.attributes = [...attributes.matchAll(ATTRIBUTE)].map(([, name = '', quoted, single]) => ({
      name,
      localName: localOf(name),
      value: decoded(quoted ?? single ?? ''),
    }))
  }

  getAttribute(name: string): string | null {
    return this.attributes.find((attribute) => attribute.name === name)?.value ?? null
  }

  get textContent(): string {
    return this.texts.join('') + this.children.map((child) => child.textContent).join('')
  }

  addText(text: string): void {
    this.texts.push(text)
  }
}

interface XmlDocument {
  documentElement: XmlElement | null
}

export class XmlParser {
  parseFromString(xml: string): XmlDocument {
    const open: XmlElement[] = []
    let root: XmlElement | null = null
    for (const [, cdata, closing, tag, attributes = '', selfClosing, text] of xml.matchAll(TOKEN)) {
      const parent = open.at(-1)
      if (cdata !== undefined || text !== undefined) {
        parent?.addText(cdata ?? decoded(text ?? ''))
        continue
      }
      if (!tag) continue
      if (closing) {
        open.pop()
        continue
      }
      const element = new XmlElement(tag, attributes)
      if (parent) parent.children.push(element)
      else root ??= element
      if (!selfClosing) open.push(element)
    }
    return { documentElement: root }
  }
}

export async function withXmlParser<T>(use: () => Promise<T>): Promise<T> {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser')
  Object.assign(globalThis, { DOMParser: XmlParser })
  try {
    return await use()
  } finally {
    if (had) Object.defineProperty(globalThis, 'DOMParser', had)
    else Reflect.deleteProperty(globalThis, 'DOMParser')
  }
}
