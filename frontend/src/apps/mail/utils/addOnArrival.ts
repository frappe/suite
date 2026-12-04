import { onMounted, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export const ADD_QUERY = { add: '1' }

export function useAddOnArrival(show: Ref<boolean>, enabled: () => boolean = () => true) {
  const route = useRoute()
  const router = useRouter()
  onMounted(() => {
    watch(
      enabled,
      (ready) => {
        if (!ready || route.query.add !== '1') return
        show.value = true
        const { add: _add, ...query } = route.query
        void router.replace({ query })
      },
      { immediate: true },
    )
  })
}
