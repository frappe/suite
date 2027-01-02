import FileUploaderComponent from './FileUploader.vue'
import { createApp } from 'vue'

const LIBRARY_ICON =
  '<circle cx="15" cy="15" r="15" fill="var(--subtle-fg)" />' +
  '<path d="M13.0245 11.5H8C7.72386 11.5 7.5 11.7239 7.5 12V20C7.5 21.1046 8.39543 22 9.5 22H20.5C21.6046 22 22.5 21.1046 22.5 20V14.5C22.5 14.2239 22.2761 14 22 14H15.2169C15.0492 14 14.8926 13.9159 14.8 13.776L13.4414 11.724C13.3488 11.5841 13.1922 11.5 13.0245 11.5Z" fill="none" stroke="var(--text-color)" stroke-miterlimit="10" stroke-linecap="square" />' +
  '<path d="M8.87939 9.5V8.5C8.87939 8.22386 9.10325 8 9.37939 8H20.6208C20.8969 8 21.1208 8.22386 21.1208 8.5V12" fill="none" stroke="var(--text-color)" stroke-miterlimit="10" stroke-linecap="round" stroke-linejoin="round" />'

const LIBRARY_UPLOADER = {
  label: __('Library'),
  icon: LIBRARY_ICON,
  action: async ({ dialog, uploader }) => {
    dialog.hide()
    const d = new frappe.ui.Dialog({
      title: __('Library'),
    })
    d.$wrapper.addClass('drive-library-dialog')
    d.$wrapper.find('.modal-footer').hide()

    const app = createApp(FileUploaderComponent, {
      uploader,
      onComplete: () => d.hide(),
    })
    SetVueGlobals(app)
    app.mount(d.body)
    d.$wrapper.on('hidden.bs.modal', () => app.unmount())
    d.show()
  },
}

function placeLibrarySecond(wrapper) {
  try {
    const root = wrapper && (wrapper.get ? wrapper.get(0) : wrapper)
    if (!root) return
    const btns = Array.from(root.querySelectorAll('.btn-file-upload'))
    if (btns.length < 2) return
    const lib = btns[btns.length - 1]
    const first = btns[0]
    if (lib.parentNode === first.parentNode && first.nextElementSibling !== lib) {
      first.after(lib)
    }
  } catch (_e) {
  }
}

;(async () => {
  await frappe.require('file_uploader.bundle.js')
  const Original = frappe.ui.FileUploader
  if (!Original || Original.__driveWrapped) return

  class DriveFileUploader extends Original {
    constructor(opts = {}) {
      if (opts.disable_file_browser === undefined) {
        opts.disable_file_browser = true
      }
      super(opts)
      placeLibrarySecond(this.wrapper)
    }
  }
  DriveFileUploader.__driveWrapped = true
  frappe.ui.FileUploader = DriveFileUploader

  if (!Original.UploadOptions.some((o) => o.label === LIBRARY_UPLOADER.label)) {
    Original.UploadOptions.push(LIBRARY_UPLOADER)
  }
})()
