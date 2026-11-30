import { api, client } from '@/api'

export type Waited = { until: string; ids: string[] }

export const resnooze = (account: string, waited: Waited[]) =>
  Promise.all(
    waited.map(({ until, ids }) =>
      client.mutation(api.mail.messages.snooze, { account, ids, until, leaves: null }),
    ),
  )
