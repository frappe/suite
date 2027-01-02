import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, expect, firefox, test, type Page } from '@playwright/test'

declare global {
  interface Window {
    remoteAudio: Set<HTMLAudioElement>
  }
}

const roomUrl = process.env.MEET_ALTERNATE_AUDIO_ROOM_URL
const guestFixtures = process.env.MEET_ALTERNATE_AUDIO_GUESTS_DIR
const chromiumCapture = {
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
}
const firefoxUserPrefs = {
  'media.navigator.streams.fake': true,
  'media.navigator.permission.disabled': true,
}

async function joinRoom(page: Page, url: string, role: 'publisher' | 'receiver', project: string) {
  const proof = guestFixtures
    ? readFileSync(join(guestFixtures, project, role + '.json'), 'utf8')
    : null
  await page.addInitScript(
    ({ camera, proof }) => {
      localStorage.setItem('mediaPref.mic', '1')
      localStorage.setItem('mediaPref.camera', camera ? '1' : '0')
      if (proof) {
        const room = location.pathname.split('/').at(-1)
        sessionStorage.setItem(`meet-connection:${room}:guest`, proof)
      }
    },
    { camera: role === 'receiver', proof },
  )
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page
    .getByLabel('Your name')
    .fill(role === 'publisher' ? 'Audio publisher' : 'Audio receiver')
  const preview = page.getByTestId('participant-tile-preview-local-user')
  await expect(preview).toHaveAttribute('data-audio-enabled', 'true')
  await expect(preview).toHaveAttribute('data-video-enabled', String(role === 'receiver'))
  await page.getByRole('button', { name: /Join meeting/i }).click()
  await expect(page.getByTestId('meeting-layout')).toBeVisible()
}

test("recovers a camera-off participant's audio on the next gesture", async ({
  browserName,
}, info) => {
  test.skip(!roomUrl, 'Set MEET_ALTERNATE_AUDIO_ROOM_URL to an open alternate-media room')
  if (!roomUrl) return

  const publisher = await chromium.launch(chromiumCapture)
  try {
    const receiver = await (browserName === 'firefox'
      ? firefox.launch({
          firefoxUserPrefs:
            new URL(roomUrl).hostname === 'localhost'
              ? { ...firefoxUserPrefs, 'media.peerconnection.ice.loopback': true }
              : firefoxUserPrefs,
        })
      : chromium.launch(chromiumCapture))
    try {
      const listening = await receiver.newPage()
      await listening.addInitScript(() => {
        const remote = new Set<HTMLAudioElement>()
        window.remoteAudio = remote
        const play = HTMLMediaElement.prototype.play
        let blocked = false
        let allowed = false
        document.addEventListener(
          'pointerdown',
          (event) => {
            if (event.isTrusted && blocked) allowed = true
          },
          true,
        )
        HTMLMediaElement.prototype.play = function () {
          if (
            this instanceof HTMLAudioElement &&
            this.srcObject instanceof MediaStream &&
            this.srcObject.getAudioTracks().length > 0
          )
            remote.add(this)
          if (!allowed && this instanceof HTMLAudioElement && remote.has(this)) {
            blocked = true
            this.autoplay = false
            return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'))
          }
          return play.call(this)
        }
      })
      await joinRoom(listening, roomUrl, 'receiver', info.project.name)
      await joinRoom(await publisher.newPage(), roomUrl, 'publisher', info.project.name)

      const remoteAudio = () =>
        listening.evaluate(() =>
          Array.from(window.remoteAudio, ({ paused, srcObject }) => ({
            paused,
            live:
              srcObject instanceof MediaStream &&
              srcObject
                .getAudioTracks()
                .some((track) => track.readyState === 'live' && !track.muted),
          })),
        )
      const enableAudio = listening.getByRole('button', { name: 'Enable audio' })
      await expect(enableAudio).toBeVisible()
      expect(await remoteAudio()).toEqual([expect.objectContaining({ paused: true })])
      await enableAudio.click()
      await expect.poll(remoteAudio).toEqual([{ paused: false, live: true }])
      await expect(enableAudio).toBeHidden()
    } finally {
      await receiver.close()
    }
  } finally {
    await publisher.close()
  }
})
