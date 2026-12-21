import { describe, expect, it } from 'vitest'

import { matchesScreenedValue } from '@/apps/mail/utils'

describe('matchesScreenedValue', () => {
  it('matches an address only by itself', () => {
    expect(matchesScreenedValue('Jo@Example.com', 'jo@example.com')).toBe(true)
    expect(matchesScreenedValue('al@example.com', 'jo@example.com')).toBe(false)
  })

  it('matches a domain and its subdomains', () => {
    expect(matchesScreenedValue('jo@frappe.io', '@frappe.io')).toBe(true)
    expect(matchesScreenedValue('jo@discuss.frappe.io', '@Frappe.io')).toBe(true)
  })

  it('does not match a domain that only ends the same way', () => {
    expect(matchesScreenedValue('jo@evilfrappe.io', '@frappe.io')).toBe(false)
    expect(matchesScreenedValue('jo@frappe.io.example', '@frappe.io')).toBe(false)
  })
})
