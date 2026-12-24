import { expect, it } from 'vitest'

import { policyImpact } from './policyImpact'

const member = {
  enabled: true,
  is_admin: false,
  enrolled_methods_count: 0,
  grace_days_used: 0,
  covered_by_frappe_2fa: false,
}

it('counts who a shorter grace period leaves without time', () => {
  const members = [
    { ...member, grace_days_used: 5 },
    { ...member, grace_days_used: 3 },
    { ...member, is_admin: true },
    { ...member, enrolled_methods_count: 1, grace_days_used: 30 },
    { ...member, enabled: false, grace_days_used: 30 },
  ]
  expect(policyImpact(members, 'Everyone', 14)).toEqual({ affected: 3, outOfTime: 0 })
  expect(policyImpact(members, 'Everyone', 3)).toEqual({ affected: 3, outOfTime: 2 })
  expect(policyImpact(members, 'Everyone', 0)).toEqual({ affected: 3, outOfTime: 3 })
  expect(policyImpact(members, 'Admins only', 3)).toEqual({ affected: 1, outOfTime: 0 })
  expect(policyImpact(members, 'Optional', 0)).toEqual({ affected: 0, outOfTime: 0 })
})

it('gives no grace period to someone Frappe’s own 2FA covers', () => {
  const members = [member, { ...member, covered_by_frappe_2fa: true }]
  expect(policyImpact(members, 'Everyone', 14)).toEqual({ affected: 2, outOfTime: 1 })
})
