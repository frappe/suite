import { getAttachmentUrl } from './mediaUploads'

const generateUniqueId = () => {
  return Math.random().toString(36).slice(2, 11)
}

const cloneObj = <T>(obj: T): T => JSON.parse(JSON.stringify(obj))

interface CardStyles {
  backgroundSize: string
  backgroundPosition: string
  backgroundImage?: string
}

const getThumbnailCardStyles = (thumbnail: string) => {
  const styles: CardStyles = { backgroundSize: 'cover', backgroundPosition: 'center' }
  if (thumbnail) {
    styles.backgroundImage = `url(${getAttachmentUrl(thumbnail)})`
  }

  return styles
}

const getDocFromHTML = (html: string) => {
  const parser = new DOMParser()
  return parser.parseFromString(html, 'text/html')
}

const hasListMarkup = (html: string) => !!html && /<(ul|ol|li)[\s>]/i.test(html)

const isCmdOrCtrl = (e: KeyboardEvent | MouseEvent) => {
  return e.metaKey || e.ctrlKey
}

const normalizeRotation = (deg: number) => ((deg % 360) + 360) % 360

function throttleToFrame<A extends unknown[]>(fn: (...args: A) => void) {
  let frame: number | null = null
  let latest: A | null = null

  const flush = () => {
    frame = null
    if (latest) run(...latest)
  }

  const run = (...args: A) => {
    if (frame) {
      latest = args
      return
    }
    latest = null
    frame = requestAnimationFrame(flush)
    fn(...args)
  }

  return run
}

export {
  generateUniqueId,
  cloneObj,
  getThumbnailCardStyles,
  getDocFromHTML,
  hasListMarkup,
  isCmdOrCtrl,
  normalizeRotation,
  throttleToFrame,
}
