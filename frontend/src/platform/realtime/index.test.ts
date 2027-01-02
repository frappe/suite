import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import { createRealtime, resolveSiteName, resolveSocketUrl, type SocketLike } from './index'

class FakeSocket implements SocketLike {
  connected = false
  handlers = new Map<string, Set<(...args: unknown[]) => void>>()
  emitted: Array<[string, ...unknown[]]> = []

  on<Payload = unknown>(event: string, handler: (payload: Payload) => void) {
    const handlers = this.handlers.get(event) ?? new Set()
    handlers.add(fromPartial<(...args: unknown[]) => void>(handler))
    this.handlers.set(event, handlers)
    return this
  }
  off<Payload = unknown>(event: string, handler?: (payload: Payload) => void) {
    if (handler)
      this.handlers.get(event)?.delete(fromPartial<(...args: unknown[]) => void>(handler))
    else this.handlers.delete(event)
    return this
  }
  emit(event: string, ...args: unknown[]) {
    this.emitted.push([event, ...args])
    return this
  }
  disconnect() {
    this.connected = false
    return this
  }
  trigger(event: string, ...args: unknown[]) {
    for (const handler of this.handlers.get(event) ?? []) handler(...args)
  }
}

describe('realtime', () => {
  it('creates one lazy credentialed socket and cleans subscriptions', () => {
    const socket = new FakeSocket()
    const factory = vi.fn<(url: string, options: Record<string, unknown>) => SocketLike>(
      () => socket,
    )
    const realtime = createRealtime({
      io: factory,
      siteName: 'slides.localhost',
      socketioPort: 9000,
      window,
    })
    const handler = vi.fn()
    const cleanup = realtime.subscribe('doc_update', handler)
    realtime.subscribe('list_update', vi.fn())

    expect(factory).toHaveBeenCalledOnce()
    expect(factory.mock.calls[0]?.[0]).toContain('/slides.localhost')
    expect(factory.mock.calls[0]?.[1]).toMatchObject({ withCredentials: true, reconnection: true })
    socket.trigger('doc_update', { name: 'n1' })
    expect(handler).toHaveBeenCalledOnce()
    cleanup()
    socket.trigger('doc_update', { name: 'n1' })
    expect(handler).toHaveBeenCalledOnce()
  })

  it('reference-counts rooms and rejoins them before reconnect callbacks', () => {
    const socket = new FakeSocket()
    const realtime = createRealtime({ io: () => socket, siteName: 'site', window })
    const first = realtime.joinDoc('Drive Node', 'n1')
    const second = realtime.joinDoc('Drive Node', 'n1')
    const reconnect = vi.fn()
    realtime.onReconnect(reconnect)

    socket.connected = true
    socket.trigger('connect')
    expect(socket.emitted.filter(([event]) => event === 'doc_subscribe')).toEqual([
      ['doc_subscribe', 'Drive Node', 'n1'],
    ])
    first()
    expect(socket.emitted.some(([event]) => event === 'doc_unsubscribe')).toBe(false)
    second()
    expect(socket.emitted.at(-1)).toEqual(['doc_unsubscribe', 'Drive Node', 'n1'])

    const leave = realtime.joinDoctype('Drive Node')
    socket.trigger('connect')
    expect(reconnect).toHaveBeenCalledOnce()
    expect(socket.emitted).toContainEqual(['doctype_subscribe', 'Drive Node'])
    leave()
  })

  it('discovers production and development socket URLs', () => {
    expect(
      resolveSocketUrl(
        fromPartial<Window>({
          location: fromPartial<Location>({
            origin: 'https://suite.example.com',
            protocol: 'https:',
            hostname: 'suite.example.com',
            port: '',
          }),
        }),
        'suite.example.com',
        9000,
      ),
    ).toBe('https://suite.example.com/suite.example.com')
    expect(
      resolveSocketUrl(
        fromPartial<Window>({
          location: fromPartial<Location>({
            origin: 'https://slides.localhost:8080',
            protocol: 'https:',
            hostname: 'slides.localhost',
            port: '8080',
          }),
        }),
        'slides.localhost',
        9000,
      ),
    ).toBe('https://slides.localhost:9000/slides.localhost')
  })

  it('uses each named browser host as its own socket namespace', () => {
    const urls: string[] = []
    for (const host of ['drive-layer.localhost', 'rehearsal.localhost']) {
      const targetWindow = fromPartial<Window>({
        location: fromPartial<Location>({
          origin: `http://${host}:8084`,
          protocol: 'http:',
          hostname: host,
          port: '8084',
        }),
      })
      createRealtime({
        window: targetWindow,
        io: (url) => {
          urls.push(url)
          return new FakeSocket()
        },
        socketioPort: 9004,
      }).socket()
    }
    expect(urls).toEqual([
      'http://drive-layer.localhost:9004/drive-layer.localhost',
      'http://rehearsal.localhost:9004/rehearsal.localhost',
    ])
  })

  it('prefers the boot site and falls back to the build site on generic loopback hosts', () => {
    const targetWindow = (hostname: string, siteName?: string) =>
      fromPartial<Window>({ location: fromPartial<Location>({ hostname }), site_name: siteName })

    expect(
      resolveSiteName(targetWindow('rehearsal.localhost', 'boot.localhost'), 'demo.localhost'),
    ).toBe('boot.localhost')
    for (const host of ['localhost', '127.0.0.1', '[::1]']) {
      expect(resolveSiteName(targetWindow(host), 'demo.localhost')).toBe('demo.localhost')
    }
  })

  it('closes the tab connection and creates a fresh lazy socket on demand', () => {
    const first = new FakeSocket()
    const second = new FakeSocket()
    const factory = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second)
    const realtime = createRealtime({ io: factory, siteName: 'site', window })
    expect(factory).not.toHaveBeenCalled()
    expect(realtime.socket()).toBe(first)
    realtime.close()
    expect(first.connected).toBe(false)
    expect(realtime.socket()).toBe(second)
    expect(factory).toHaveBeenCalledTimes(2)
  })
})
