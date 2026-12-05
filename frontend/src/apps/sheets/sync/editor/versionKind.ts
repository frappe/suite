const NEW_SYNC = /^\{"schema": ?"sheets-sync\/1"/

export function isOnNewSync(bytes: Uint8Array): boolean {
  return NEW_SYNC.test(new TextDecoder().decode(bytes.subarray(0, 100)))
}
