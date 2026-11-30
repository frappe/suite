import { ref } from 'vue'

interface UploadedFile {
  name: string
  file_name: string
  file_url: string
  is_private: 0 | 1
  [key: string]: unknown
}

function isUploadedFile(value: unknown): value is UploadedFile {
  return (
    !!value &&
    typeof value === 'object' &&
    'name' in value &&
    typeof value.name === 'string' &&
    'file_name' in value &&
    typeof value.file_name === 'string' &&
    'file_url' in value &&
    typeof value.file_url === 'string' &&
    'is_private' in value &&
    (value.is_private === 0 || value.is_private === 1)
  )
}

interface ChunkedUploadOptions {
  private?: boolean
  folder?: string
  doctype?: string
  docname?: string
  fieldname?: string
  method?: string
  type?: string
  file_url?: string
  upload_endpoint?: string
  chunk_size?: number
}

const DEFAULT_CHUNK_SIZE = 24 * 1024 * 1024

export function useChunkedUpload() {
  const uploading = ref(false)
  const progress = ref(0)

  const upload = (file: File, options: ChunkedUploadOptions = {}): Promise<UploadedFile> => {
    const chunkSize = options.chunk_size || DEFAULT_CHUNK_SIZE
    const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize))
    const endpoint = options.upload_endpoint || '/api/method/suite.mail.api.mail.upload_file'

    const buildFormData = (chunk: Blob, chunkIndex: number, chunkByteOffset: number) => {
      const form = new FormData()
      form.append('file', chunk, file.name)
      form.append('is_private', options.private ? '1' : '0')
      form.append('folder', options.folder || 'Home')
      form.append('total_file_size', String(file.size))
      form.append('chunk_index', String(chunkIndex))
      form.append('total_chunk_count', String(totalChunks))
      form.append('chunk_byte_offset', String(chunkByteOffset))
      if (options.file_url) form.append('file_url', options.file_url)
      if (options.doctype) form.append('doctype', options.doctype)
      if (options.docname) form.append('docname', options.docname)
      if (options.fieldname) form.append('fieldname', options.fieldname)
      if (options.method) form.append('method', options.method)
      if (options.type) form.append('type', options.type)
      return form
    }

    const sendChunk = (chunkIndex: number, chunkByteOffset: number): Promise<UploadedFile> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()

        xhr.upload.addEventListener('progress', (e) => {
          if (!e.lengthComputable) return
          progress.value = Math.round(((chunkByteOffset + e.loaded) / file.size) * 100)
        })

        xhr.addEventListener('error', () => reject(new Error(__('Upload failed.'))))

        xhr.onreadystatechange = () => {
          if (xhr.readyState !== XMLHttpRequest.DONE) return
          if (xhr.status === 200) {
            if (chunkIndex === totalChunks - 1) {
              let r
              try {
                r = JSON.parse(xhr.responseText)
              } catch {
                r = xhr.responseText
              }
              const uploaded: unknown = r?.message || r
              if (!isUploadedFile(uploaded)) {
                reject(new Error(__('Upload failed.')))
                return
              }
              resolve(uploaded)
            } else {
              sendChunk(chunkIndex + 1, chunkByteOffset + chunkSize)
                .then(resolve)
                .catch(reject)
            }
          } else {
            let message = __('Upload failed.')
            if (xhr.status === 413) message = __('File is too large to upload.')
            else {
              try {
                const err = JSON.parse(xhr.responseText)
                message = JSON.parse(err._server_messages || '[]')[0]
                  ? JSON.parse(JSON.parse(err._server_messages)[0]).message
                  : err.message || message
              } catch {}
            }
            reject(new Error(message))
          }
        }

        xhr.open('POST', endpoint, true)
        xhr.setRequestHeader('Accept', 'application/json')
        if (window.csrf_token && window.csrf_token !== '{{ csrf_token }}')
          xhr.setRequestHeader('X-Frappe-CSRF-Token', window.csrf_token)
        xhr.send(
          buildFormData(
            file.slice(chunkByteOffset, chunkByteOffset + chunkSize),
            chunkIndex,
            chunkByteOffset,
          ),
        )
      })

    uploading.value = true
    progress.value = 0
    return sendChunk(0, 0).finally(() => (uploading.value = false))
  }

  return { uploading, progress, upload }
}
