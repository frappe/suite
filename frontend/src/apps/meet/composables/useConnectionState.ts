import { defineStore } from 'pinia'

export const useConnectionState = defineStore('meet-connection', {
  state: () => ({ justCreated: false }),
})
