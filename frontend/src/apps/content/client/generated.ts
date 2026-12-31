// Generated from src/apps/content/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'content',
  '/api/suite/content/',
  () => import('./validators'),
)

export type DocumentGetInput = { node: string }

export type DocumentGetOutput = Blob

export type UpdatesGetInput = { node: string }

export type UpdatesGetOutput = Blob

export type UpdatesPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type UpdatesPostOutput = { [key: string]: number | string }

export type StagePutInput = {
  node: string
  stage_id: string
  piece_index: string
  chunk: unknown
} & { chunk: Blob }

export type StagePutOutput = { [key: string]: number | string }

export type SessionsPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type SessionsPostOutput = { [key: string]: number | string }

export type SuspectPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type SuspectPostOutput = { [key: string]: number | string }

export type HtmlPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type HtmlPostOutput = { [key: string]: number | string }

export type RestorePostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type RestorePostOutput = { [key: string]: number | string }

export type RestoreCancelPostInput = { node: string; chunk: unknown } & { chunk: Blob }

export type RestoreCancelPostOutput = { [key: string]: number | string }

export const api = {
  content: {
    open: query<
      DocumentGetInput,
      DocumentGetOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('document_get', 'content.open', 'GET', '{node}/document', { bytes: true }),
    pull: query<
      UpdatesGetInput,
      UpdatesGetOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('updates_get', 'content.pull', 'GET', '{node}/updates', { bytes: true }),
    push: mutation<
      UpdatesPostInput,
      UpdatesPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('updates_post', 'content.push', 'POST', '{node}/updates', { body: 'chunk' }),
    stage: mutation<
      StagePutInput,
      StagePutOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('stage_put', 'content.stage', 'PUT', '{node}/stage/{stage_id}/{piece_index}', {
      body: 'chunk',
    }),
    startSession: mutation<
      SessionsPostInput,
      SessionsPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('sessions_post', 'content.startSession', 'POST', '{node}/sessions', { body: 'chunk' }),
    reportSuspect: mutation<
      SuspectPostInput,
      SuspectPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('suspect_post', 'content.reportSuspect', 'POST', '{node}/suspect', { body: 'chunk' }),
    submitRender: mutation<
      HtmlPostInput,
      HtmlPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('html_post', 'content.submitRender', 'POST', '{node}/html', { body: 'chunk' }),
    beginRestore: mutation<
      RestorePostInput,
      RestorePostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('restore_post', 'content.beginRestore', 'POST', '{node}/restore', { body: 'chunk' }),
    cancelRestore: mutation<
      RestoreCancelPostInput,
      RestoreCancelPostOutput,
      'DriveNotFound' | 'DriveForbidden' | 'DriveLocked'
    >('restore_cancel_post', 'content.cancelRestore', 'POST', '{node}/restore/cancel', {
      body: 'chunk',
    }),
  },
} as const
