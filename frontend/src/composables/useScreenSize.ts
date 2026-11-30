import { ref } from 'vue'

const isMobile = ref(window.innerWidth < 640)

export const useScreenSize = () => ({ isMobile })
