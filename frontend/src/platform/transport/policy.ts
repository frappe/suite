import type { OwnerRegistration } from '@/platform/server-state'

import type { Operation } from './index'

export const mutationEffects = {
  temporary_password_post: { invalidates: ['account_get', 'users_get'] },
  users_post: { invalidates: ['users_get'] },
  signup_post: 'none',
  mail_account_post: {
    invalidates: ['account_get', 'users_get', 'storage_get', 'mail.get_member'],
  },
  mail_account_delete: {
    invalidates: ['account_get', 'users_get', 'storage_get', 'mail.get_member'],
  },
  onboarding_post: { invalidates: ['account_get', 'onboarding_get', 'storage_get'] },
  user_transfer: {
    invalidates: ['storage_get', 'users_get', 'drive.node_children', 'drive.view_list'],
  },
  users_patch: {
    invalidates: [
      'users_get',
      'storage_get',
      'account_get',
      'mail.get_member',
      'mail.get_members',
      'mail.get_overview',
    ],
  },
  storage_limits: { invalidates: ['storage_get'] },
  storage_default: { invalidates: ['storage_get'] },
  storage_buffers: { invalidates: ['storage_get'] },
  'frappe.login': 'none',
  'frappe.logout': 'none',
  'frappe.multi_account.switch_account': 'none',
  'frappe.multi_account.begin_add_account': 'none',
  'suite.push.subscribe': 'none',
  'suite.push.unsubscribe': 'none',
  errors_post: 'none',
  frappe_account_connect: 'none',
  frappe_account_delete: {
    invalidates: [
      'frappe_account_get',
      'calendar.frappe_account_events',
      'calendar.get_calendars_with_shared',
      'calendar.search_calendar_events_with_shared',
    ],
  },
  update_preferences: {
    invalidates: ['get_preferences', 'account_get', 'people_get', 'people_lookup', 'users_get'],
  },
  'frappe.user.switch_theme': { invalidates: ['get_preferences'] },
  'frappe.user.reset_password': 'none',
  'frappe.user.update_password': 'none',
  'site_patch.complete_onboarding': { invalidates: ['site_get', 'account_get', 'drive.view_list'] },
  'site_patch.update_site_settings': {
    invalidates: [
      'site_get',
      'workspace_get',
      'drive.node_get',
      'drive.node_children',
      'drive.node_grants',
      'drive.view_list',
    ],
  },
  account_patch: { invalidates: ['account_get', 'drive.view_list'] },
  'suite.generate_user_keys': { invalidates: ['drive.webdav_get'] },
  invitations_post: {
    invalidates: ['invitations_get', 'users_get', 'people_get', 'people_lookup'],
  },
  account_sessions_revoke: { invalidates: ['account_sessions_list'] },
  security_login_password: { invalidates: ['account_get'] },
  security_login_email_link: 'none',
  security_login_verify_code: { invalidates: ['account_get'] },
  security_login_webauthn_begin: 'none',
  security_login_webauthn_finish: { invalidates: ['account_get'] },
  security_reauth_webauthn_begin: 'none',
  security_reauth_verify: { invalidates: ['security_status_get'] },
  security_webauthn_register_begin: 'none',
  security_webauthn_register_finish: {
    invalidates: ['security_status_get', 'account_get', 'security_admin_policy_get'],
  },
  security_credential_rename: { invalidates: ['security_status_get'] },
  security_factor_remove: {
    invalidates: ['security_status_get', 'account_get', 'security_admin_policy_get'],
  },
  security_totp_begin: 'none',
  security_totp_confirm: {
    invalidates: ['security_status_get', 'account_get', 'security_admin_policy_get'],
  },
  security_recovery_codes_regenerate: { invalidates: ['security_status_get'] },
  security_admin_policy_patch: {
    invalidates: ['security_admin_policy_get', 'security_status_get', 'account_get'],
  },
  security_admin_user_reset: { invalidates: ['security_admin_policy_get'] },
} as const

export const registration: OwnerRegistration = {
  policy<I, O>(reference: Operation<I, O>) {
    if (reference.kind === 'query') return {}
    const effect = Object.entries(mutationEffects).find(([id]) => id === reference.id)?.[1]
    if (!effect) throw new TypeError(`Missing Suite effects: ${reference.id}`)
    return { effects: effect }
  },
}
