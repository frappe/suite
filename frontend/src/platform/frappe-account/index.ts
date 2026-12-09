import { computed } from 'vue'

import { api, useMutation, useQuery } from '@/api'

export function useFrappeAccount() {
  const account = useQuery(api.suite.frappeAccount.get)
  const site = computed(() => {
    const url = account.data?.site_url
    return url ? new URL(url).host : null
  })
  const connectedAs = computed(() => account.data?.site_user ?? null)
  return { account, site, connectedAs }
}

export function useFrappeConnect() {
  const connecting = useMutation(api.suite.frappeAccount.connect)

  async function connect() {
    const { pathname, search } = window.location
    const { authorize_url } = await connecting.run({ return_to: pathname + search })
    window.location.assign(authorize_url)
  }

  return { connect, connecting }
}
