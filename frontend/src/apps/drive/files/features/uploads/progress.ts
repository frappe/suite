import { getCurrentInstance, type AppContext } from 'vue'

import { pickFiles } from './picker'
import { uploadQueue, type UploadIndicator, type UploadPrompts } from './queue'

export interface DriveUploadProgress {
  readonly current: UploadIndicator | null
  readonly busy: boolean
  open(): void
}

export function driveUploadProgress(): DriveUploadProgress {
  const context = getCurrentInstance()?.appContext
  if (!context) throw new Error('driveUploadProgress() must be called in a component setup')
  const queue = uploadQueue()
  queue.setPrompts(appPrompts(context))
  return {
    get current() {
      return queue.indicator.value
    },
    get busy() {
      return queue.entries.value.length > 0 || queue.state.preparing > 0 || !!queue.state.reading
    },
    open: () => queue.openTracker(),
  }
}

function appPrompts(context: AppContext): UploadPrompts {
  const load = () =>
    import('./prompts').then((module) => module.uploadPrompts(context, pickFileAgain))
  return {
    collision: async (input) => (await load()).collision(input),
    folderCollision: async (input) => (await load()).folderCollision(input),
    quota: async (input) => (await load()).quota(input),
    pickFile: pickFileAgain,
  }
}

async function pickFileAgain(): Promise<File | null> {
  return (await pickFiles())[0] ?? null
}
