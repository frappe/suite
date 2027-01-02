import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { parse as parseJavaScript } from '@babel/parser'
import { DecodingMode, EntityDecoder, htmlDecodeTree } from 'entities/decode'
import { parse as parseHtml } from 'parse5'
import { Input } from 'postcss'
import tokenizeCss from 'postcss/lib/tokenize'
import ts from 'typescript'
import { parse as parseVue } from 'vue/compiler-sfc'

const scriptExtensions = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts'])
const generatedOrVendored =
  /^(?:frontend\/packages\/collab-prosemirror\/dist\/|tools\/oxlint\/anti-slop\/|suite\/public\/mail\/css\/email\.css$)/
const supported = (path) =>
  !generatedOrVendored.test(path) &&
  (scriptExtensions.has(extname(path)) || /\.(py|vue|html|css)$/.test(path))

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
}

function pythonComments(files) {
  if (!files.length) return {}
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `
import io
import json
import sys
import tokenize

result = {}
for path, source in json.load(sys.stdin):
    lines = io.StringIO(source).readlines()
    try:
        result[path] = [
            [token.start[0], token.start[0], token.string,
             not lines[token.start[0] - 1][:token.start[1]].strip()]
            for token in tokenize.generate_tokens(iter(lines).__next__)
            if token.type == tokenize.COMMENT
        ]
    except (tokenize.TokenError, IndentationError) as error:
        raise SystemExit(f"{path}: {error}")
json.dump(result, sys.stdout)
`,
      ],
      {
        input: JSON.stringify(files),
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
      },
    ),
  )
}

function decodeExpression(source, mode) {
  const positions = []
  let content = ''
  let decoded = ''
  const decoder = new EntityDecoder(htmlDecodeTree, (codePoint) => {
    decoded += String.fromCodePoint(codePoint)
  })
  for (let index = 0; index < source.length;) {
    let length = 0
    decoded = ''
    if (source[index] === '&') {
      decoder.startEntity(mode)
      length = decoder.write(source, index + 1)
      if (length < 0) length = decoder.end()
    }
    if (!length) decoded = source[index]
    content += decoded
    for (let unit = 0; unit < decoded.length; unit++) positions.push(index)
    index += length || 1
  }
  positions.push(source.length)
  return { content, positions }
}

function scan(path, source) {
  const comments = []
  const lineStarts = [0, ...Array.from(source.matchAll(/\n/g), ({ index }) => index + 1)]
  const lineAt = (offset) => {
    let low = 0
    let high = lineStarts.length
    while (low + 1 < high) {
      const middle = (low + high) >>> 1
      if (lineStarts[middle] <= offset) low = middle
      else high = middle
    }
    return low + 1
  }
  const add = (start, end) => {
    const first = lineAt(start)
    const last = lineAt(end - 1)
    const standalone =
      !source.slice(lineStarts[first - 1], start).trim() &&
      !source.slice(end, lineStarts[last] ?? source.length).trim()
    comments.push([first, last, source.slice(start, end), standalone])
  }
  const fragment = (content, offset, positions) => {
    const file = ts.createSourceFile('fragment.ts', content, ts.ScriptTarget.Latest)
    const scanner = ts.createScanner(
      ts.ScriptTarget.Latest,
      false,
      ts.LanguageVariant.Standard,
      content,
    )
    const seen = new Set()
    const visit = (node) => {
      if (node.kind <= ts.SyntaxKind.LastToken) {
        scanner.resetTokenState(node.getFullStart())
        const end = node.getStart(file)
        while (scanner.getTextPos() < end) {
          const kind = scanner.scan()
          if (kind === ts.SyntaxKind.EndOfFileToken) break
          const start = scanner.getTokenStart()
          if (
            (kind === ts.SyntaxKind.SingleLineCommentTrivia ||
              kind === ts.SyntaxKind.MultiLineCommentTrivia) &&
            !seen.has(start)
          ) {
            seen.add(start)
            add(
              offset + (positions?.[start] ?? start),
              offset + (positions?.[scanner.getTextPos()] ?? scanner.getTextPos()),
            )
          }
        }
        return
      }
      for (const child of node.getChildren(file)) visit(child)
    }
    visit(file)
  }
  const script = (content, offset, language) => {
    const plugins = ['decorators-legacy']
    if (/^(ts|tsx|mts|cts)$/.test(language)) plugins.push('typescript')
    if (/^(jsx|tsx)$/.test(language)) plugins.push('jsx')
    const parsed = parseJavaScript(content, {
      sourceType: 'unambiguous',
      plugins,
      allowUndeclaredExports: true,
      errorRecovery: true,
    })
    for (const comment of parsed.comments) add(offset + comment.start, offset + comment.end)
  }
  const style = (content, offset) => {
    const tokenizer = tokenizeCss(new Input(content))
    while (!tokenizer.endOfFile()) {
      const [type, , start, end] = tokenizer.nextToken()
      if (type === 'comment') add(offset + start, offset + end + 1)
    }
  }
  const html = (node, markup) => {
    const location = node.sourceCodeLocation
    if (node.nodeName === '#comment') add(location.startOffset, location.endOffset)
    if (location?.endTag && (node.tagName === 'script' || node.tagName === 'style')) {
      const start = location.startTag.endOffset
      const content = markup.slice(start, location.endTag.startOffset)
      const type = node.attrs.find(({ name }) => name === 'type')?.value
      if (node.tagName === 'style' && (!type || type === 'text/css')) style(content, start)
      if (
        node.tagName === 'script' &&
        (!type || /^(module|(?:text|application)\/(?:java|ecma)script)$/.test(type))
      ) {
        try {
          script(content, start, 'js')
        } catch (error) {
          if (
            !path.startsWith('suite/') ||
            !source.slice(start, location.endTag.startOffset).includes('{%')
          ) {
            throw error
          }
          fragment(content, start)
        }
      }
    }
    for (const child of node.childNodes ?? []) html(child, markup)
    if (node.content) html(node.content, markup)
  }
  const extension = extname(path)
  if (extension === '.vue') {
    const { descriptor } = parseVue(source, { filename: path })
    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (block) script(block.content, block.loc.start.offset, block.lang ?? 'js')
    }
    for (const block of descriptor.styles) {
      style(block.content, block.loc.start.offset)
    }
    const template = (node) => {
      if (node.type === 3) add(node.loc.start.offset, node.loc.end.offset)
      const expression = (part, mode) => {
        if (!part) return
        const { source: raw, start } = part.loc
        if (mode !== undefined && raw.includes('&')) {
          const { content, positions } = decodeExpression(raw, mode)
          fragment(content, start.offset, positions)
        } else {
          fragment(raw, start.offset)
        }
      }
      if (node.type === 5) expression(node.content, DecodingMode.Legacy)
      for (const prop of node.props ?? []) {
        if (prop.type !== 7) continue
        expression(prop.exp, DecodingMode.Attribute)
        if (prop.arg?.isStatic === false) expression(prop.arg)
      }
      for (const child of node.children ?? []) {
        if (typeof child === 'object') template(child)
      }
    }
    if (descriptor.template?.ast) template(descriptor.template.ast)
    const blocks = [
      descriptor.template,
      descriptor.script,
      descriptor.scriptSetup,
      ...descriptor.styles,
      ...descriptor.customBlocks,
    ].filter(Boolean)
    const topLevel = parseHtml(source, { sourceCodeLocationInfo: true })
    const visit = (node) => {
      if (node.nodeName === '#comment') {
        const { startOffset, endOffset } = node.sourceCodeLocation
        if (
          !blocks.some(({ loc }) => startOffset >= loc.start.offset && endOffset <= loc.end.offset)
        ) {
          add(startOffset, endOffset)
        }
      }
      for (const child of node.childNodes ?? []) visit(child)
    }
    visit(topLevel)
  } else if (extension === '.html') {
    const markup = path.startsWith('suite/')
      ? source.replace(/{#[\s\S]*?#}|{%[\s\S]*?%}|{{[\s\S]*?}}/g, (tag, start) => {
          if (tag.startsWith('{#')) add(start, start + tag.length)
          const blank = tag.replace(/[^\r\n]/g, ' ')
          return tag.startsWith('{{') ? '0' + blank.slice(1) : blank
        })
      : source
    html(parseHtml(markup, { sourceCodeLocationInfo: true }), markup)
  } else if (extension === '.css') style(source, 0)
  else script(source, 0, extension.slice(1))
  return comments.sort((a, b) => a[0] - b[0])
}

function inventory(files) {
  const python = pythonComments(files.filter(([path]) => path.endsWith('.py')))
  return files.map(([path, source]) => {
    try {
      return [path, python[path] ?? scan(path, source)]
    } catch (error) {
      throw new Error(`${path}: ${error.message}`, { cause: error })
    }
  })
}

function requiredComment(path, start, text) {
  if (start === 1 && text.startsWith('#!')) return true
  if (
    /^<!--\s*(?:\[if\b|<!\[endif\]|\[endif\]|app-html\b|app-head\b|preload-links\b)/i.test(text)
  ) {
    return true
  }
  const body = text.replace(/^(?:\/\/|#|\/\*+!?)[ \t]*/, '')
  const protectedRules =
    /\b(?:vue\/no-bare-strings-in-template|suite\/translated-text|no-restricted-(?:imports|globals|properties))\b/
  const disableMatch = /^(?:eslint|oxlint)-disable(?:-line|-next-line)?\b([\s\S]*)/.exec(body)
  if (disableMatch) {
    const rest = disableMatch[1]
      .replace(/\*\/\s*$/, '')
      .replace(/\s+--[\s\S]*$/, '')
      .trim()
    return Boolean(rest) && !protectedRules.test(rest)
  }
  const eslintConfigMatch = /^eslint\s+([\s\S]*)/.exec(body)
  if (eslintConfigMatch) {
    const rest = eslintConfigMatch[1].replace(/\*\/\s*$/, '').trim()
    return Boolean(rest) && !protectedRules.test(rest)
  }
  if (text.startsWith('/*!') || /@license\b|SPDX-License-Identifier:/.test(text)) return true
  if (/^(?:Copyright \(c\) |(?:For license information, please see|See) license\.txt)/.test(body)) {
    return true
  }
  if (start === 1 && /^Generated from .*\. Do not edit\.$/.test(body)) return true
  if (path.endsWith('.py')) {
    return /^(?:type:\s|noqa\b|fmt:|isort:|coding[:=]|(?:begin|end): auto-generated types$|This code is auto-generated\.)/.test(
      body,
    )
  }
  if (/^\/\/\/\s*<reference\s/.test(text)) return true
  if (start <= 2 && /^@vitest-environment\b/.test(body)) return true
  if (
    /^(?:SAFETY:\s*\S|@ts-(?:expect-error|ignore|check|nocheck)\b|eslint-enable\b|oxlint-enable\b|oxfmt-ignore\b|biome-ignore\b|prettier-ignore\b|[#@]__PURE__\b|@vite-ignore\b|[#@]\s*sourceMappingURL=)/.test(
      body,
    )
  ) {
    return true
  }
  return (
    text.startsWith('/**') &&
    /(?:^|\n)\s*\/?\*+\s*@(?:type|param|returns?|typedef|template|satisfies|implements|extends|overload|this|import|enum|constructor|deprecated)\b/.test(
      text,
    )
  )
}

const [mode, ...requestedPaths] = process.argv.slice(2)
if ((mode !== 'inventory' && mode !== 'check') || (mode === 'inventory' && requestedPaths.length)) {
  console.error('Usage: node .github/scripts/comment-policy.mjs inventory | check [paths...]')
  process.exit(2)
}

const candidates = requestedPaths.length
  ? requestedPaths
  : git('ls-files', '-z', '--cached').split('\0')
const paths = [...new Set(candidates)].filter(supported)
const currentFiles = paths.flatMap((path) => {
  try {
    return [[path, readFileSync(path, 'utf8')]]
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
})

const current = inventory(currentFiles)
if (mode === 'inventory') {
  for (const [path, comments] of current) {
    for (const [start, end, text, standalone] of comments) {
      console.log(JSON.stringify({ path, start, end, text, standalone }))
    }
  }
} else {
  for (const [path, comments] of current) {
    for (const [start, , text] of comments) {
      if (!requiredComment(path, start, text)) {
        console.error(path + ':' + start + ': ordinary code comments are prohibited')
        process.exitCode = 1
      }
    }
  }
}
