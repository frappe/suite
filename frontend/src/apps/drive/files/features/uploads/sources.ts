export interface PickedFile {
  file: File
  handle?: FileSystemFileHandle
}

export interface FolderUpload {
  title: string
  folders: string[]
  files: Array<{ folder: string; file: File }>
}

export interface UploadSelection {
  files: PickedFile[]
  folders: FolderUpload[]
}

export function foldersFromInput(files: readonly File[]): FolderUpload[] {
  const trees = new Map<
    string,
    { folders: Set<string>; files: Array<{ folder: string; file: File }> }
  >()
  for (const file of files) {
    const parts = (file.webkitRelativePath || file.name).split('/').filter(Boolean)
    if (parts.length < 2) continue
    const [top, ...rest] = parts
    const tree = trees.get(top!) ?? { folders: new Set<string>(), files: [] }
    trees.set(top!, tree)
    const folderParts = rest.slice(0, -1)
    for (let depth = 1; depth <= folderParts.length; depth++)
      tree.folders.add(folderParts.slice(0, depth).join('/'))
    tree.files.push({ folder: folderParts.join('/'), file })
  }
  return [...trees].map(([title, tree]) => ({
    title,
    folders: orderFolders(tree.folders),
    files: tree.files,
  }))
}
export interface CapturedDrop {
  hasFiles: boolean
  folders: string[]
  read(onFound?: () => void): Promise<UploadSelection>
}

export class FolderReadError extends Error {
  constructor(
    readonly folder: string,
    options?: ErrorOptions,
  ) {
    super(`Could not read ${folder}`, options)
  }
}

export function captureDrop(transfer: DataTransfer): CapturedDrop {
  const captured = [...transfer.items].flatMap((item: HandleItem) =>
    item.kind === 'file'
      ? [
          {
            entry: item.webkitGetAsEntry?.() ?? null,
            file: item.getAsFile(),
            handle: item.getAsFileSystemHandle?.() ?? null,
          },
        ]
      : [],
  )
  return {
    hasFiles: captured.length > 0,
    folders: captured.flatMap((item) => (item.entry?.isDirectory ? [item.entry.name] : [])),
    async read(onFound) {
      const selection: UploadSelection = { files: [], folders: [] }
      for (const item of captured) {
        if (item.entry && isDirectory(item.entry)) {
          const root = item.entry
          selection.folders.push(
            await readDirectory(root, onFound).catch((cause: unknown) => {
              throw new FolderReadError(root.name, { cause })
            }),
          )
          continue
        }
        if (!item.file) continue
        const handle = await item.handle?.catch(() => null)
        selection.files.push({
          file: item.file,
          handle: handle && isFileHandle(handle) ? handle : undefined,
        })
      }
      return selection
    },
  }
}

export function pastedImages(transfer: DataTransfer | null): PickedFile[] {
  return [...(transfer?.items ?? [])]
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .flatMap((item: HandleItem) => {
      const file = item.getAsFile()
      return file ? [{ file }] : []
    })
}

export function dragHasFiles(event: DragEvent): boolean {
  return [...(event.dataTransfer?.types ?? [])].includes('Files')
}

type HandleItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
}

function isDirectory(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory
}

function isFile(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile
}

function isFileHandle(handle: FileSystemHandle): handle is FileSystemFileHandle {
  return handle.kind === 'file'
}

async function readDirectory(
  root: FileSystemDirectoryEntry,
  onFound?: () => void,
): Promise<FolderUpload> {
  const folders = new Set<string>()
  const files: Array<{ folder: string; file: File }> = []
  async function walk(directory: FileSystemDirectoryEntry, path: string) {
    for (const entry of await readEntries(directory)) {
      if (isDirectory(entry)) {
        const child = path ? `${path}/${entry.name}` : entry.name
        folders.add(child)
        await walk(entry, child)
      } else if (isFile(entry)) {
        files.push({ folder: path, file: await readFile(entry) })
        onFound?.()
      }
    }
  }
  await walk(root, '')
  return { title: root.name, folders: orderFolders(folders), files }
}

async function readEntries(directory: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = directory.createReader()
  const all: FileSystemEntry[] = []
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    )
    if (!batch.length) return all
    all.push(...batch)
  }
}

function readFile(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject))
}

function orderFolders(folders: Set<string>): string[] {
  return [...folders].sort(
    (a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b),
  )
}
