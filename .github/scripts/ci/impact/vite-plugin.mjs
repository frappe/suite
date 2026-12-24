import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../../../..')
const functions = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

// Repeats what it has said every half second, as several tests can share a page.
const runtime = `(()=>{const seen=new Set();let queue=[];
const send=()=>{if(!queue.length)return;if(!navigator.onLine){setTimeout(send,200);return}
navigator.sendBeacon('/__impact',queue.splice(0).join('\\n'))};
globalThis.__impact=(file)=>{if(seen.has(file))return;seen.add(file);if(queue.push(file)===1)setTimeout(send,30)};
setInterval(()=>seen.clear(),500);addEventListener('pagehide',send)})()`

const walk = (node, visit) => {
  if (Array.isArray(node)) for (const child of node) walk(child, visit)
  else if (node && typeof node.type === 'string') {
    visit(node)
    for (const key in node) if (key !== 'type' && typeof node[key] === 'object') walk(node[key], visit)
  }
}

export const instrument = (code, ast, file) => {
  const call = `globalThis.__impact?.(${JSON.stringify(file)})`
  const inserts = []
  walk(ast, ({ type, body }) => {
    if (!functions.has(type) || !body) return
    if (body.type === 'BlockStatement') inserts.push([body.start + 1, `${call};`])
    else inserts.push([body.start, `(${call},`], [body.end, ')'])
  })
  let edited = ''
  let from = 0
  for (const [at, text] of inserts.sort((a, b) => a[0] - b[0])) {
    edited += code.slice(from, at) + text
    from = at
  }
  return edited + code.slice(from)
}

// Makes every function of Suite's frontend say which file it is in when it runs.
export default () => ({
  name: 'ci-impact',
  enforce: 'post',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'script', children: runtime, injectTo: 'head-prepend' }],
  transform(code, id) {
    const file = path.relative(root, id.replace(/[?#].*$/, '').replace(/^\0/, ''))
    if (!/^frontend\/(src|packages)\//.test(file) || file.includes('node_modules') || /[?&]type=style/.test(id)) return null
    if (!/\.([cm]?[jt]sx?|vue)$/.test(file)) return null
    return { code: instrument(code, this.parse(code), file), map: null }
  },
})
