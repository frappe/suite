import { appendFileSync, createReadStream, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'

const [port, upstreamPort, assetsRoot] = process.argv.slice(2)
const TYPES = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
}

async function sendAsset(request, response) {
  const pathname = decodeURIComponent(new URL(request.url, 'http://front').pathname)
  const file = path.join(assetsRoot, path.normalize(pathname.slice('/assets/'.length)))
  const type = TYPES[path.extname(file)]
  if (!type || !file.startsWith(`${assetsRoot}${path.sep}`)) return false
  const details = await stat(file).catch(() => null)
  if (!details?.isFile()) return false
  response.writeHead(200, {
    'content-type': type,
    'content-length': details.size,
    'cache-control': 'max-age=43200, public',
  })
  createReadStream(file).pipe(response)
  return true
}

// The pages of a build that vite-plugin.mjs instrumented say here which files ran.
async function record(request, response) {
  const files = (await request.setEncoding('utf8').toArray()).join('').split('\n')
  try {
    const test = readFileSync(path.join(process.env.IMPACT_DIR, 'current'), 'utf8')
    appendFileSync(path.join(process.env.IMPACT_DIR, 'browser.tsv'), files.map((file) => `${test}\t${file}\n`).join(''))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  response.writeHead(204).end()
}

function pass(request, response) {
  const upstream = http.request(
    {
      agent: false,
      host: '127.0.0.1',
      port: upstreamPort,
      method: request.method,
      path: request.url,
      headers: { ...request.headers, connection: 'close' },
    },
    (answer) => {
      const { connection, ...headers } = answer.headers
      response.writeHead(answer.statusCode, headers)
      answer.pipe(response)
    },
  )
  upstream.on('error', () => {
    if (response.headersSent) response.destroy()
    else response.writeHead(502).end()
  })
  response.on('close', () => upstream.destroy())
  request.pipe(upstream)
}

const server = http.createServer(async (request, response) => {
  const isAsset = request.method === 'GET' && request.url.startsWith('/assets/') && !request.headers.range
  if (isAsset && (await sendAsset(request, response))) return
  if (process.env.IMPACT_DIR && request.url === '/__impact') return record(request, response)
  pass(request, response)
})
server.keepAliveTimeout = 65_000
server.listen(Number(port), '127.0.0.1')
