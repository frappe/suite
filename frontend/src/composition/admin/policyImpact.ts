export type Requirement = 'Optional' | 'Admins only' | 'Everyone'

export interface PolicyMember {
  enabled: boolean
  is_admin: boolean
  enrolled_methods_count: number
  grace_days_used: number
}

export function policyImpact(
  members: readonly PolicyMember[],
  requirement: Requirement,
  graceDays: number,
) {
  const affected = members.filter(
    (member) =>
      member.enabled &&
      member.enrolled_methods_count === 0 &&
      (requirement === 'Everyone' || (requirement === 'Admins only' && member.is_admin)),
  )
  const outOfTime = affected.filter((member) => member.grace_days_used >= graceDays)
  return { affected: affected.length, outOfTime: outOfTime.length }
}
