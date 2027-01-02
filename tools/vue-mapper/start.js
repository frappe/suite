import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { vueContentMapper } from '@vue/content-mapper/lib/mapper/vueContentMapper.js'
import { runMapperServer } from '@vue/content-mapper/stdio.js'

const folder = process.env.SUITE_VUE_MAPPER_CACHE

runMapperServer(folder ? cached(vueContentMapper, folder) : vueContentMapper)

function cached(mapper, folder) {
  const identities = new Map()
  fs.mkdirSync(folder, { recursive: true })

  return {
    ...mapper,
    openProject(params) {
      const project = mapper.openProject(params)
      identities.set(params.projectHandle, project.configIdentity)
      return project
    },
    transform(params) {
      const key = JSON.stringify([
        identities.get(params.projectHandle),
        params.fileName,
        params.content,
      ])
      const file = path.join(folder, `${createHash('sha256').update(key).digest('hex')}.json`)
      const hit = read(file)
      if (hit) return hit

      const result = mapper.transform(params)
      if (!result.diagnostics?.length) write(file, result)
      return result
    },
  }
}

function read(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function write(file, result) {
  const draft = `${file}.${randomUUID()}`
  fs.writeFileSync(draft, JSON.stringify(result))
  fs.renameSync(draft, file)
}
