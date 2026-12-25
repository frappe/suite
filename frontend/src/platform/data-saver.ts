export const saveDataEnabled = (): boolean =>
  // SAFETY: `connection` is the Network Information API, which only some browsers have; it is read only where it is there.
  (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true
