import { describe, expect, it } from 'vitest'

import { analyzeRemoteAssets, blockRemoteAssets } from '@/apps/mail/utils/remoteAssets'

const stylesheets = (html: string) =>
  [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('style')]
    .map((style) => style.textContent)
    .join('\n')

describe('remote content in a message’s CSS', () => {
  it('withholds a stylesheet imported from another host, and still offers to show it', () => {
    const html = `
      <style>
        @import "https://fonts.example.com/display.css";
        @import url(https://fonts.example.com/text.css);
        @import url('//cdn.example.com/icons.css');
        .logo { background: url(cid:logo@mail); font-family: "Helvetica Neue", sans-serif; }
      </style>
      <p>Hello</p>`

    const css = stylesheets(blockRemoteAssets(html))
    expect(css).not.toContain('example.com')
    expect(css).toContain('url(cid:logo@mail)')
    expect(css).toContain('"Helvetica Neue"')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it('keeps a rule that only compares a link against an address, with nothing to offer', () => {
    const html = `
      <style>
        a[href^="https://"] { color: #0969da; }
        a[href*='//example.com/unsubscribe'] { color: #57606a; }
      </style>
      <p><a href="https://example.com">Read online</a></p>`

    const css = stylesheets(blockRemoteAssets(html))
    expect(css).toContain('a[href^="https://"] { color: #0969da; }')
    expect(css).toContain("a[href*='//example.com/unsubscribe'] { color: #57606a; }")
    expect(analyzeRemoteAssets(html).hasRemote).toBe(false)
  })

  it('still withholds an import that follows an attribute selector', () => {
    const html = `
      <style>
        a[href^="https://"] { color: #0969da; }
        @import "https://fonts.example.com/display.css";
      </style>`

    const css = stylesheets(blockRemoteAssets(html))
    expect(css).not.toContain('fonts.example.com')
    expect(css).toContain('a[href^="https://"]')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it('withholds an import whose string ends the stylesheet with a backslash', () => {
    const html = '<style>@import "https://evil.example/x.css\\</style><p>Hello</p>'

    expect(stylesheets(blockRemoteAssets(html))).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it.each([
    [
      'a double quote in a selector',
      `*:not([a=/* " */b]) { background: url(https://evil.example/x.png) } /* " ] */`,
    ],
    [
      'a single quote in a selector',
      `*:not([a=/* ' */b]) { background: url(https://evil.example/x.png) } /* ' ] */`,
    ],
    [
      'a bracket in a declaration value',
      `.a { --x: [/* " */]; background: url(https://evil.example/x.png) } /* " ] */`,
    ],
  ])('withholds what follows a comment holding %s', (_, css) => {
    const html = `<style>${css}</style><p>Hello</p>`

    expect(stylesheets(blockRemoteAssets(html))).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it('withholds a url() after a string continued over a CR LF line break', () => {
    const html = `<div style='--x: [a="\\&#13;&#10;"]; background: url(https://evil.example/x.png)'>Hi</div>`

    expect(blockRemoteAssets(html)).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it.each([
    ['a double quote', `.a { --x: url(a"b); background: url(https://evil.example/x.png) } /*"*/`],
    ['a single quote', `.a { --x: url(a'b); background: url(https://evil.example/x.png) } /*'*/`],
    [
      'a space and a quote',
      `.a { --x: url(a "b); background: url(https://evil.example/x.png) } /*"*/`,
    ],
    ['a comment', `.a { --x: url(a /*); background: url(https://evil.example/x.png) } /**/`],
    [
      'an opening paren',
      `.a { --x: url(a("b); background: url(https://evil.example/x.png) } /*"*/`,
    ],
    [
      'a no-break space and a quote',
      `.a { --x: url(\u00a0"b); background: url(https://evil.example/x.png) } /*"*/`,
    ],
    ['a quote, before an import', `@import url(a"b); @import "https://evil.example/x.css"; /*"*/`],
  ])('withholds what follows a bad url() holding %s', (_, css) => {
    const html = `<style>${css}</style><p>Hello</p>`

    expect(stylesheets(blockRemoteAssets(html))).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it('withholds what follows a bad url() in an inline style', () => {
    const html = `<div style='--x: url(a"b); background: url(https://evil.example/x.png); --y: "'>Hi</div>`

    expect(blockRemoteAssets(html)).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it('withholds what follows a string broken by a newline', () => {
    const html = `<style>.a { --x: "b /*\n; background: url(https://evil.example/x.png) } /**/</style>`

    expect(stylesheets(blockRemoteAssets(html))).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })

  it.each([
    ['a function', `xurl(`],
    ['a hash', `#url(`],
    ['an escaped letter', `\\78 url(`],
  ])('withholds what follows `url(` at the end of %s', (_, name) => {
    const html = `<style>.a { --x: ${name}a"b)/*")); background: url(https://evil.example/x.png) } /*"*/</style>`

    expect(stylesheets(blockRemoteAssets(html))).not.toContain('evil.example')
    expect(analyzeRemoteAssets(html).hasRemote).toBe(true)
  })
})
