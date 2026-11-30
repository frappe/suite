import { FileUploadHandler, toast } from 'frappe-ui'

import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'

import { isMediaNodeId, mediaNodeUrl } from '../stores/documentMedia'
import { addMediaElement, replaceMediaElement } from '../stores/element'
import { presentationDoc, presentationId } from '../stores/presentation'
import { currentSlide } from '../stores/slide'
import { MEDIA_PROXY_PATH, SLIDES_MEDIA_PARAM } from './slidesRequests'

export const fileUploadHandler = new FileUploadHandler()

export const MEDIA_UPLOAD_ENDPOINT = '/api/method/suite.slides.api.media.add'

export function isMediaOwner(owner, user) {
  return !!user && (owner === user || user === 'Administrator')
}

const performPostUploadActions = async (
  fileDoc,
  fileType,
  { targetElement, targetSlide, localFile },
) => {
  if (targetElement) {
    await replaceMediaElement(targetElement, fileDoc, localFile)
    return fileDoc
  }

  await addMediaElement(fileDoc, fileType, targetSlide, localFile)
  return fileDoc
}

const uploadMedia = (file, fileType, target) => {
  return new Promise((resolve, reject) => {
    fileUploadHandler
      .upload(file, {
        doctype: 'Presentation',
        docname: presentationId.value,
        private: true,
        upload_endpoint: MEDIA_UPLOAD_ENDPOINT,
      })
      .then((fileDoc) => performPostUploadActions(fileDoc, fileType, target))
      .then(resolve)
      .catch((error) => {
        reject(error)
      })
  })
}

const isDataTransferItem = (obj) => {
  return obj && typeof obj === 'object' && 'kind' in obj && 'getAsFile' in obj
}

const isFile = (obj) => {
  return obj instanceof File
}

const getFileObject = (file) => {
  if (isDataTransferItem(file)) {
    return file.getAsFile()
  } else if (isFile(file)) {
    return file
  }
}

const handleFile = (file, toastProps, targetElement) => {
  file = getFileObject(file)
  if (!file) return

  const fileType = file.type.split('/')[0]
  if (!['image', 'video'].includes(fileType)) return

  if (targetElement && targetElement.type != fileType) targetElement = null

  const target = { targetElement, targetSlide: currentSlide.value, localFile: file }

  toast.promise(uploadMedia(file, fileType, target), toastProps)
}

const getToastProps = (file, index, length) => {
  return {
    loading: file.name
      ? __('Uploading ({0}/{1}): {2}', [String(index + 1), String(length), file.name])
      : __('Uploading ({0}/{1})…', [String(index + 1), String(length)]),
    success: file.name
      ? __('Uploaded ({0}/{1}): {2}', [String(index + 1), String(length), file.name])
      : __('Uploaded ({0}/{1})', [String(index + 1), String(length)]),
    error: __('Could not upload the file. Try again.'),
  }
}

export const handleUploadedMedia = (files, targetElement) => {
  files = Array.from(files)

  let toastProps = {}

  if (files.length == 1) {
    toastProps = getToastProps(files[0], 0, 1)
    return handleFile(files[0], toastProps, targetElement)
  }

  files.forEach((file, index) => {
    toastProps = getToastProps(file, index, files.length)
    handleFile(file, toastProps)
  })
}

export const getAttachmentUrl = (fileUrl, sourcePresentation) => {
  if (!fileUrl) return ''

  if (fileUrl.startsWith('data:') || fileUrl.startsWith('/assets')) return fileUrl

  if (isMediaNodeId(fileUrl)) return mediaNodeUrl(fileUrl)

  if (fileUrl.startsWith('/files')) fileUrl = `/private${fileUrl}`

  if (fileUrl.startsWith('/private')) {
    const name = sourcePresentation ? sourcePresentation.name : presentationId.value
    const owner = sourcePresentation ? sourcePresentation.owner : presentationDoc.value?.owner
    const user = useSession().user.value?.id

    if (isMediaOwner(owner, user)) {
      if (sourcePresentation) return fileUrl
      return `${fileUrl}${fileUrl.includes('?') ? '&' : '?'}${SLIDES_MEDIA_PARAM}=1`
    }
    if (!name) return fileUrl
    return `${MEDIA_PROXY_PATH}?src=${encodeURIComponent(fileUrl)}&presentation=${encodeURIComponent(name)}`
  }

  return fileUrl
}

export const mediaFileName = (src) => {
  if (!src) return ''
  const url = isMediaNodeId(src) ? mediaNodeUrl(src) : src
  const name = url.split('?')[0].split('/').pop() ?? ''
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}
