declare module '~icons/lucide/*' {
  import type { FunctionalComponent } from 'vue'
  const icon: FunctionalComponent
  export default icon
}

declare module '*?gzipped-url' {
  const url: string | undefined
  export default url
}
