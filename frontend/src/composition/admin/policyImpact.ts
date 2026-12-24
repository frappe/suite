export type Requirement = 'Optional' | 'Admins only' | 'Everyone'

export interface PolicyMember {
  enabled: boolean
  is_admin: boolean
  enrolled_methods_count: number
  grace_days_used: number
  covered_by_frappe_2fa: boolean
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
  const outOfTime = affected.filter(
    (member) => member.covered_by_frappe_2fa || member.grace_days_used >= graceDays,
  )
  return { affected: affected.length, outOfTime: outOfTime.length }
}
