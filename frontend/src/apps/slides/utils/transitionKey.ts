export function transitionKey(element: {
  readonly id?: unknown
  readonly type?: unknown
  readonly refId?: unknown
}) {
  return element.type == 'table' ? element.id : element.refId || element.id
}
