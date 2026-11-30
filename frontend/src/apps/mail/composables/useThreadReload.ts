import { ref } from 'vue'

const threadReloadRequest = ref<{ threadId: string }>()
export const useThreadReload = () => ({
  threadReloadRequest,
  requestThreadReload: (threadId: string) => (threadReloadRequest.value = { threadId }),
})
