// The bench's front door: serves built assets itself, as nginx does in production, and passes the rest to gunicorn.
import { createReadStream } from 'node:fs'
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
const agent = new http.Agent({ keepAlive: true })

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

function pass(request, response) {
  const upstream = http.request(
    {
      agent,
      host: '127.0.0.1',
      port: upstreamPort,
      method: request.method,
      path: request.url,
      headers: request.headers,
    },
    (answer) => {
      response.writeHead(answer.statusCode, answer.rawHeaders)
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
  pass(request, response)
})
server.keepAliveTimeout = 65_000
server.listen(Number(port), '127.0.0.1')
