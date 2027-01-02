import * as cheerio from 'cheerio'

import type { DraftAttachment } from '@/apps/mail/client/generated'
import type { ComposeMailData } from '@/apps/mail/types'
import { preserveEditorColors } from '@/apps/mail/utils/editorColors'
import { drawEditorTables } from '@/apps/mail/utils/editorTables'
import { flattenMentions } from '@/apps/mail/utils/mentions'

export const processInlineImages = (mail: ComposeMailData, { sending = false } = {}) => {
  const htmlBody = mail.html_body! + mail.quoted_content
  const $ = cheerio.load(htmlBody)

  preserveEditorColors($)
  drawEditorTables($)

  if (sending) flattenMentions($)

  const regularAttachments = mail.attachments?.filter((a) => a.disposition !== 'inline') || []
  const inlineAttachments = mail.attachments?.filter((a) => a.disposition === 'inline') || []
  const processedAttachments: DraftAttachment[] = [...regularAttachments]

  $('img').each((_, img) => {
    const $img = $(img)
    const src = $img.attr('src')
    if (!src) return

    const cid = $img.attr('data-cid')
    if (!cid) return

    $img.attr('src', `cid:${cid}`)

    if (src.startsWith('/files') || src.startsWith('/private/files')) {
      processedAttachments.push({ file_url: src, disposition: 'inline', cid })
      return
    }

    const url = new URL(src, window.location.origin)
    const blob_id = url.searchParams.get('blob_id')
    if (!blob_id) return

    const attachment = inlineAttachments.find((a) => a.blob_id === blob_id)
    if (attachment) processedAttachments.push({ ...attachment, cid })
  })

  return { html_body: $.html(), attachments: processedAttachments }
}
