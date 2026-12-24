export const htmlText = (html: string): string =>
  new DOMParser().parseFromString(html ?? '', 'text/html').body.textContent ?? ''
