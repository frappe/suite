// Generated from src/platform/transport/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf('suite', '/api/suite/', () => import('./validators'))

export type SharedDrive = { id: string; title: string }

export type DestinationCapacity = {
  stored_bytes: number
  mail_bytes: number | null
  reserved_bytes: number
  current_bytes: number | null
  projected_bytes: number | null
  cap_bytes: number | null
  buffer_bytes: number
  effective_threshold_bytes: number | null
  complete: boolean
  blocker: ('personal_limit' | 'unknown_usage' | 'drive_limit') | null
}

export type InheritedGrant = { principal: string; role: number }

export type TransferItem = { node: string; title: string; success: boolean; error: string | null }

export type StorageRoot = {
  name: string
  user: string | null
  kind: string
  state: string
  stored_bytes: number
  reserved_bytes: number
  quota_bytes: number
  effective_quota_bytes: number
}

export type StorageUser = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  enabled: boolean
  is_admin: boolean
  drive_bytes: number
  reserved_bytes: number
  mail_bytes: number | null
  combined_bytes: number | null
  cap_bytes: number | null
  effective_cap_bytes: number | null
  mail_fetched_at: string | null
}

export type LimitResult = { user: string; success: boolean; error: string | null }

export type SessionInfo = {
  sid: string
  device: string
  device_type: 'desktop' | 'mobile' | 'tablet' | 'unknown'
  ip_address: string | null
  last_active: string
  is_current: boolean
}

export type SocialLoginProvider = {
  name: string
  provider_name: string
  auth_url: string
  icon: string | null
}

export type CredentialSummary = {
  name: string
  label: string
  created_at: string
  last_used_at: string | null
}

export type SignInProvider = { name: string; provider_name: string }

export type AdminUserSecurityRow = {
  name: string
  email: string
  full_name: string
  is_admin: boolean
  enabled: boolean
  state: 'enrolled' | 'overdue' | 'in_grace' | 'optional'
  enrolled_methods_count: number
  grace_deadline: string | null
  grace_days_used: number
}

export type Language = { name: string; language_name: string }

export type Account = {
  name: string
  email: string
  full_name: string
  avatar: string | null
  time_zone: string | null
  roles: AccountRoles
  is_jmap_configured: boolean
  is_mail_server_configured: boolean
  is_mail_directory_configured: boolean
  must_change_password: boolean
  security_enrollment_required: boolean
  security_enrollment_deadline: string | null
  setup_required: boolean
  needs_welcome: boolean
  get_started_hidden: boolean
  frappe_account: boolean
}

export type AccountRoles = { system_manager: boolean; suite_admin: boolean; suite_guest: boolean }

export type User = {
  name: string
  email: string
  full_name: string
  user_image: string | null
  is_admin: boolean
  is_guest: boolean
  enabled: boolean
  account: string | null
  setup_status: string
  must_change_password: boolean
}

export type Invitation = {
  name: string
  email: string
  creation: string
  invited_by: string
  invited_by_name: string | null
}

export type PersonGroup = { kind: 'group'; name: string; member_count: number }

export type PersonUser = {
  kind: 'user'
  name: string
  email: string
  full_name: string | null
  user_image: string | null
  is_guest: boolean
  has_access?: boolean
  is_blocked?: boolean
}

export type AdminHealthGetInput = Record<string, never>

export type AdminHealthGetOutput = {
  has_mail_directory: boolean
  suspended: boolean
  stale: boolean
  fetched_at: string | null
  alerts: Array<string>
  mail_service: ('available' | 'unavailable' | 'suspended') | null
}

export type UsersPostInput = { email: string; first_name: string; last_name?: string }

export type UsersPostOutput = { user: string; temporary_password: string; expires_at: string }

export type TemporaryPasswordPostInput = { user: string }

export type TemporaryPasswordPostOutput = {
  user: string
  temporary_password: string
  expires_at: string
}

export type MailAccountPostInput = { user: string; address: string }

export type MailAccountPostOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type MailAccountDeleteInput = { user: string; confirmation: string }

export type MailAccountDeleteOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type OnboardingGetInput = Record<string, never>

export type OnboardingGetOutput = {
  has_mail_directory: boolean
  domains: Array<string>
  supplied_domain: string | null
  account: string | null
  ready: boolean
  backup_email: string
}

export type OnboardingPostInput = { address: string; password: string }

export type OnboardingPostOutput = {
  success: boolean
  user: string
  status: string
  error: string | null
  temporary_password: string | null
  expires_at: string | null
}

export type SharedDrivesListInput = Record<string, never>

export type SharedDrivesListOutput = Array<SharedDrive>

export type UserTransferPreviewInput = {
  user: string
  to_user: string | null
  to_drive: string | null
}

export type UserTransferPreviewOutput = {
  destination_capacity: DestinationCapacity
  source_root: string
  destination: string
  destination_user: string | null
  folder_title: string
  destination_title: string
  bytes: number
  item_count: number
  fingerprint: string
  inherited_grants: Array<InheritedGrant>
}

export type UserTransferInput = {
  user: string
  to_user: string | null
  to_drive: string | null
  fingerprint: string
  confirm_access: boolean
}

export type UserTransferOutput = {
  results: Array<TransferItem>
  remaining: number
  complete: boolean
}

export type StorageGetInput = Record<string, never>

export type StorageGetOutput = {
  has_mail_directory: boolean
  has_combined_storage: boolean
  drive_bytes: number
  personal_drive_bytes: number
  shared_drive_bytes: number
  group_mail_bytes: number | null
  pending_invitations: number
  reserved_bytes: number
  mail_bytes: number | null
  combined_bytes: number | null
  allowance_bytes: number | null
  effective_allowance_bytes: number | null
  stale: boolean
  fetched_at: string | null
  default_cap_bytes: number | null
  users: Array<StorageUser>
  roots: Array<StorageRoot>
}

export type StorageLimitsInput = { users: Array<string>; cap_bytes: number | null }

export type StorageLimitsOutput = Array<LimitResult>

export type StorageDefaultInput = { cap_bytes: number | null }

export type StorageDefaultOutput = {
  has_mail_directory: boolean
  has_combined_storage: boolean
  drive_bytes: number
  personal_drive_bytes: number
  shared_drive_bytes: number
  group_mail_bytes: number | null
  pending_invitations: number
  reserved_bytes: number
  mail_bytes: number | null
  combined_bytes: number | null
  allowance_bytes: number | null
  effective_allowance_bytes: number | null
  stale: boolean
  fetched_at: string | null
  default_cap_bytes: number | null
  users: Array<StorageUser>
  roots: Array<StorageRoot>
}

export type ErrorsPostInput = {
  source: 'component' | 'script' | 'promise'
  title: string
  stack: string
  route: string
}

export type ErrorsPostOutput = null

export type FrappeAccountGetInput = Record<string, never>

export type FrappeAccountGetOutput = {
  available: boolean
  site_url: string | null
  site_user: string | null
}

export type FrappeAccountConnectInput = { return_to?: string }

export type FrappeAccountConnectOutput = { authorize_url: string }

export type FrappeAccountDeleteInput = Record<string, never>

export type FrappeAccountDeleteOutput = { count: number }

export type AccountSessionsListInput = Record<string, never>

export type AccountSessionsListOutput = Array<SessionInfo>

export type AccountSessionsRevokeInput = { session_id?: string | null }

export type AccountSessionsRevokeOutput = { count: number }

export type SecurityLoginConfigGetInput = { redirect_to?: string | null }

export type SecurityLoginConfigGetOutput = {
  workspace_name: string
  workspace_logo: string
  password_login_enabled: boolean
  login_label: string
  email_link_enabled: boolean
  passkey_supported: boolean
  trusted_sign_in_url: string
  social_providers: Array<SocialLoginProvider>
}

export type SecurityLoginPasswordInput = { usr: string; pwd: string; redirect_to?: string | null }

export type SecurityLoginPasswordOutput = {
  status: 'authenticated' | 'mfa_required' | 'password_expired'
  redirect_to: string | null
  challenge_id: string | null
  methods: Array<'passkey' | 'totp' | 'recovery_code'>
  recovery_codes_remaining: number | null
  enrollment_required: boolean
  grace_deadline: string | null
}

export type SecurityLoginEmailLinkInput = { email: string; redirect_to?: string | null }

export type SecurityLoginEmailLinkOutput = { ok: boolean }

export type SecurityLoginVerifyCodeInput = {
  challenge_id: string
  code: string
  method: 'totp' | 'recovery'
}

export type SecurityLoginVerifyCodeOutput = {
  status: 'authenticated' | 'mfa_required' | 'password_expired'
  redirect_to: string | null
  challenge_id: string | null
  methods: Array<'passkey' | 'totp' | 'recovery_code'>
  recovery_codes_remaining: number | null
  enrollment_required: boolean
  grace_deadline: string | null
}

export type SecurityLoginWebauthnBeginInput = { challenge_id?: string | null }

export type SecurityLoginWebauthnBeginOutput = {
  challenge_id: string
  options: { [key: string]: unknown }
}

export type SecurityLoginWebauthnFinishInput = {
  challenge_id: string
  credential: { [key: string]: unknown }
  mfa?: boolean
  redirect_to?: string | null
}

export type SecurityLoginWebauthnFinishOutput = {
  status: 'authenticated' | 'mfa_required' | 'password_expired'
  redirect_to: string | null
  challenge_id: string | null
  methods: Array<'passkey' | 'totp' | 'recovery_code'>
  recovery_codes_remaining: number | null
  enrollment_required: boolean
  grace_deadline: string | null
}

export type SecurityStatusGetInput = Record<string, never>

export type SecurityStatusGetOutput = {
  enrolled: boolean
  subject_to_policy: boolean
  state: 'enrolled' | 'overdue' | 'in_grace' | 'optional'
  grace_deadline: string | null
  totp_enabled: boolean
  recovery_codes_remaining: number
  credentials: Array<CredentialSummary>
  passkey_supported: boolean
  trusted_sign_in_url: string
  has_password: boolean
  sign_in_providers: Array<SignInProvider>
}

export type SecurityReauthWebauthnBeginInput = Record<string, never>

export type SecurityReauthWebauthnBeginOutput = {
  challenge_id: string
  options: { [key: string]: unknown }
}

export type SecurityReauthVerifyInput = {
  method: 'password' | 'webauthn'
  password?: string | null
  totp_code?: string | null
  recovery_code?: string | null
  challenge_id?: string | null
  credential?: { [key: string]: unknown } | null
}

export type SecurityReauthVerifyOutput = { ok: boolean }

export type SecurityWebauthnRegisterBeginInput = Record<string, never>

export type SecurityWebauthnRegisterBeginOutput = {
  challenge_id: string
  options: { [key: string]: unknown }
}

export type SecurityWebauthnRegisterFinishInput = {
  challenge_id: string
  credential: { [key: string]: unknown }
}

export type SecurityWebauthnRegisterFinishOutput = {
  credential: CredentialSummary
  recovery_codes: Array<string> | null
}

export type SecurityCredentialRenameInput = { label: string; credential: string }

export type SecurityCredentialRenameOutput = { ok: boolean }

export type SecurityFactorRemoveInput = {
  kind: 'credential' | 'totp' | 'all'
  credential?: string | null
}

export type SecurityFactorRemoveOutput = { ok: boolean }

export type SecurityTotpBeginInput = Record<string, never>

export type SecurityTotpBeginOutput = {
  challenge_id: string
  secret: string
  qr_svg_data_uri: string
}

export type SecurityTotpConfirmInput = { challenge_id: string; code: string }

export type SecurityTotpConfirmOutput = {
  totp_enabled: boolean
  recovery_codes: Array<string> | null
}

export type SecurityRecoveryCodesRegenerateInput = Record<string, never>

export type SecurityRecoveryCodesRegenerateOutput = { recovery_codes: Array<string> }

export type SecurityAdminPolicyGetInput = Record<string, never>

export type SecurityAdminPolicyGetOutput = {
  policy: 'Optional' | 'Admins only' | 'Everyone'
  grace_days: number
  users: Array<AdminUserSecurityRow>
}

export type SecurityAdminPolicyPatchInput = {
  policy: 'Optional' | 'Admins only' | 'Everyone'
  grace_days: number
}

export type SecurityAdminPolicyPatchOutput = { ok: boolean }

export type SecurityAdminUserResetInput = { user: string }

export type SecurityAdminUserResetOutput = { ok: boolean }

export type GetPreferencesInput = Record<string, never>

export type GetPreferencesOutput = {
  name: string
  email: string
  first_name: string | null
  last_name: string | null
  user_image: string | null
  language: string | null
  time_zone: string | null
  desk_theme: string | null
}

export type UpdatePreferencesInput = {
  first_name?: string
  last_name?: string
  user_image?: string | null
  language?: string
  time_zone?: string
}

export type UpdatePreferencesOutput = {
  name: string
  email: string
  first_name: string | null
  last_name: string | null
  user_image: string | null
  language: string | null
  time_zone: string | null
  desk_theme: string | null
}

export type LanguagesInput = Record<string, never>

export type LanguagesOutput = Array<Language>

export type AccountGetInput = Record<string, never>

export type AccountGetOutput = Account | null

export type AccountPatchInput = { welcomed?: true; get_started_hidden?: boolean }

export type AccountPatchOutput = {
  name: string
  email: string
  full_name: string
  avatar: string | null
  time_zone: string | null
  roles: AccountRoles
  is_jmap_configured: boolean
  is_mail_server_configured: boolean
  is_mail_directory_configured: boolean
  must_change_password: boolean
  security_enrollment_required: boolean
  security_enrollment_deadline: string | null
  setup_required: boolean
  needs_welcome: boolean
  get_started_hidden: boolean
  frappe_account: boolean
}

export type SiteGetInput = Record<string, never>

export type SiteGetOutput = {
  is_onboarded: boolean
  can_onboard: boolean
  workspace_name: string
  workspace_logo: string
  allow_public_links: boolean
  first_day_of_the_week:
    | 'Sunday'
    | 'Monday'
    | 'Tuesday'
    | 'Wednesday'
    | 'Thursday'
    | 'Friday'
    | 'Saturday'
}

export type WorkspaceGetInput = Record<string, never>

export type WorkspaceGetOutput = { workspace_name: string; workspace_logo: string }

export type SitePatchCompleteOnboardingInput = { is_onboarded: true; timezone?: string }

export type SitePatchCompleteOnboardingOutput = {
  is_onboarded: boolean
  can_onboard: boolean
  workspace_name: string
  workspace_logo: string
  allow_public_links: boolean
  first_day_of_the_week:
    | 'Sunday'
    | 'Monday'
    | 'Tuesday'
    | 'Wednesday'
    | 'Thursday'
    | 'Friday'
    | 'Saturday'
}

export type SitePatchUpdateSiteSettingsInput = {
  workspace_name?: string
  workspace_logo?: string
  allow_public_links?: boolean
  first_day_of_the_week?:
    | 'Sunday'
    | 'Monday'
    | 'Tuesday'
    | 'Wednesday'
    | 'Thursday'
    | 'Friday'
    | 'Saturday'
}

export type SitePatchUpdateSiteSettingsOutput = {
  is_onboarded: boolean
  can_onboard: boolean
  workspace_name: string
  workspace_logo: string
  allow_public_links: boolean
  first_day_of_the_week:
    | 'Sunday'
    | 'Monday'
    | 'Tuesday'
    | 'Wednesday'
    | 'Thursday'
    | 'Friday'
    | 'Saturday'
}

export type UsersGetInput = Record<string, never>

export type UsersGetOutput = Array<User>

export type InvitationsGetInput = Record<string, never>

export type InvitationsGetOutput = Array<Invitation>

export type UsersPatchInput = {
  user: string
  is_admin?: boolean
  is_guest?: boolean
  enabled?: boolean
  full_name?: string
}

export type UsersPatchOutput = Array<User>

export type InvitationsPostInput = { emails: string; guest?: boolean; drive_bytes?: number | null }

export type InvitationsPostOutput = {
  disabled_user_emails: Array<string>
  accepted_invite_emails: Array<string>
  pending_invite_emails: Array<string>
  invited_emails: Array<string>
}

export type SignupPostInput = { email: string }

export type SignupPostOutput = null

export type PeopleGetInput = { q?: string; cursor?: string; node?: string }

export type PeopleGetOutput = { rows: Array<PersonUser | PersonGroup>; next_cursor: string | null }

export type PeopleLookupInput = { node: string; users: Array<string> }

export type PeopleLookupOutput = Array<PersonUser>

export type FrappeLoginInput = { usr: string; pwd: string }

export type FrappeLoginOutput = unknown

export type FrappeLogoutInput = Record<string, never>

export type FrappeLogoutOutput = unknown

export type FrappeTranslateGetBootTranslationsInput = Record<string, never>

export type FrappeTranslateGetBootTranslationsOutput = { [key: string]: string }

export type SuitePushSubscribeInput = { fcm_token: string; apps: Array<'mail' | 'calendar'> }

export type SuitePushSubscribeOutput = { success: boolean; message: string }

export type SuitePushUnsubscribeInput = { fcm_token: string; apps: Array<'mail' | 'calendar'> }

export type SuitePushUnsubscribeOutput = { success: boolean; message: string }

export type FrappeUserSwitchThemeInput = { theme: 'Light' | 'Dark' | 'Automatic' }

export type FrappeUserSwitchThemeOutput = null

export type FrappeUserResetPasswordInput = { key: string; new_password: string }

export type FrappeUserResetPasswordOutput = string

export type FrappeUserGetTimezonesInput = Record<string, never>

export type FrappeUserGetTimezonesOutput = { timezones: Array<string> }

export type FrappeUserUpdatePasswordInput = { old_password: string; new_password: string }

export type FrappeUserUpdatePasswordOutput = string

export type SuiteGenerateUserKeysInput = { user: string }

export type SuiteGenerateUserKeysOutput = { api_key: string; api_secret: string }

export const api = {
  admin: {
    health: query<AdminHealthGetInput, AdminHealthGetOutput, 'PermissionError'>(
      'admin_health_get',
      'admin.health',
      'GET',
      'admin/health',
    ),
    sharedDrives: {
      list: query<SharedDrivesListInput, SharedDrivesListOutput, 'PermissionError'>(
        'shared_drives_list',
        'admin.sharedDrives.list',
        'GET',
        'admin/shared-drives',
      ),
    },
  },
  users: {
    create: mutation<UsersPostInput, UsersPostOutput, 'BadRequest' | 'PermissionError'>(
      'users_post',
      'users.create',
      'POST',
      'users',
    ),
    replaceTemporaryPassword: mutation<
      TemporaryPasswordPostInput,
      TemporaryPasswordPostOutput,
      'BadRequest' | 'PermissionError'
    >(
      'temporary_password_post',
      'users.replaceTemporaryPassword',
      'POST',
      'users/{user}/temporary-password',
    ),
    recreateMail: mutation<
      MailAccountPostInput,
      MailAccountPostOutput,
      'BadRequest' | 'PermissionError'
    >('mail_account_post', 'users.recreateMail', 'POST', 'users/{user}/mail-account'),
    deleteMail: mutation<
      MailAccountDeleteInput,
      MailAccountDeleteOutput,
      'BadRequest' | 'PermissionError'
    >('mail_account_delete', 'users.deleteMail', 'DELETE', 'users/{user}/mail-account'),
    previewTransfer: query<
      UserTransferPreviewInput,
      UserTransferPreviewOutput,
      'PermissionError' | 'DriveConflict' | 'DriveForbidden' | 'DriveNotFound' | 'DriveOverQuota'
    >('user_transfer_preview', 'users.previewTransfer', 'GET', 'users/{user}/drive-transfer'),
    transferDrive: mutation<
      UserTransferInput,
      UserTransferOutput,
      'PermissionError' | 'DriveConflict' | 'DriveForbidden' | 'DriveNotFound' | 'DriveOverQuota'
    >('user_transfer', 'users.transferDrive', 'POST', 'users/{user}/drive-transfer'),
    list: query<UsersGetInput, UsersGetOutput, 'PermissionError'>(
      'users_get',
      'users.list',
      'GET',
      'users',
    ),
    update: mutation<
      UsersPatchInput,
      UsersPatchOutput,
      'BadRequest' | 'PermissionError' | 'DoesNotExistError'
    >('users_patch', 'users.update', 'PATCH', 'users'),
  },
  site: {
    mailOnboarding: query<
      OnboardingGetInput,
      OnboardingGetOutput,
      'BadRequest' | 'PermissionError'
    >('onboarding_get', 'site.mailOnboarding', 'GET', 'onboarding/mail'),
    setupMail: mutation<
      OnboardingPostInput,
      OnboardingPostOutput,
      'BadRequest' | 'PermissionError'
    >('onboarding_post', 'site.setupMail', 'POST', 'onboarding/mail'),
    get: query<SiteGetInput, SiteGetOutput>('site_get', 'site.get', 'GET', 'site'),
    workspace: query<WorkspaceGetInput, WorkspaceGetOutput>(
      'workspace_get',
      'site.workspace',
      'GET',
      'workspace',
    ),
    completeOnboarding: mutation<
      SitePatchCompleteOnboardingInput,
      SitePatchCompleteOnboardingOutput,
      'BadRequest' | 'PermissionError'
    >('site_patch.complete_onboarding', 'site.completeOnboarding', 'PATCH', 'site'),
    updateSettings: mutation<
      SitePatchUpdateSiteSettingsInput,
      SitePatchUpdateSiteSettingsOutput,
      'BadRequest' | 'PermissionError'
    >('site_patch.update_site_settings', 'site.updateSettings', 'PATCH', 'site'),
  },
  storage: {
    get: query<StorageGetInput, StorageGetOutput, 'PermissionError'>(
      'storage_get',
      'storage.get',
      'GET',
      'storage',
    ),
    setLimits: mutation<StorageLimitsInput, StorageLimitsOutput, 'BadRequest' | 'PermissionError'>(
      'storage_limits',
      'storage.setLimits',
      'PATCH',
      'storage/limits',
    ),
    setDefault: mutation<
      StorageDefaultInput,
      StorageDefaultOutput,
      'BadRequest' | 'PermissionError'
    >('storage_default', 'storage.setDefault', 'PATCH', 'storage/default'),
  },
  errors: {
    report: mutation<ErrorsPostInput, ErrorsPostOutput>(
      'errors_post',
      'errors.report',
      'POST',
      'errors',
      { empty: true },
    ),
  },
  frappeAccount: {
    get: query<FrappeAccountGetInput, FrappeAccountGetOutput, 'PermissionError'>(
      'frappe_account_get',
      'frappeAccount.get',
      'GET',
      'account/frappe',
    ),
    connect: mutation<FrappeAccountConnectInput, FrappeAccountConnectOutput, 'BadRequest'>(
      'frappe_account_connect',
      'frappeAccount.connect',
      'POST',
      'account/frappe/connect',
    ),
    disconnect: mutation<FrappeAccountDeleteInput, FrappeAccountDeleteOutput, 'PermissionError'>(
      'frappe_account_delete',
      'frappeAccount.disconnect',
      'DELETE',
      'account/frappe',
    ),
  },
  account: {
    listSessions: query<AccountSessionsListInput, AccountSessionsListOutput>(
      'account_sessions_list',
      'account.listSessions',
      'GET',
      'account/sessions',
    ),
    revokeSessions: mutation<
      AccountSessionsRevokeInput,
      AccountSessionsRevokeOutput,
      'BadRequest' | 'DoesNotExistError' | 'PermissionError'
    >('account_sessions_revoke', 'account.revokeSessions', 'POST', 'account/sessions/revoke'),
    get: query<AccountGetInput, AccountGetOutput>('account_get', 'account.get', 'GET', 'account'),
    update: mutation<AccountPatchInput, AccountPatchOutput, 'BadRequest'>(
      'account_patch',
      'account.update',
      'PATCH',
      'account',
    ),
    resetPassword: mutation<
      FrappeUserResetPasswordInput,
      FrappeUserResetPasswordOutput,
      'AuthenticationError' | 'ValidationError'
    >(
      'frappe.user.reset_password',
      'account.resetPassword',
      'POST',
      '/api/method/frappe.core.doctype.user.user.update_password',
      { envelope: 'message' },
    ),
    changePassword: mutation<
      FrappeUserUpdatePasswordInput,
      FrappeUserUpdatePasswordOutput,
      'AuthenticationError' | 'ValidationError' | 'FreshProofRequired'
    >(
      'frappe.user.update_password',
      'account.changePassword',
      'POST',
      '/api/method/frappe.core.doctype.user.user.update_password',
      { envelope: 'message' },
    ),
    generateKeys: mutation<
      SuiteGenerateUserKeysInput,
      SuiteGenerateUserKeysOutput,
      'PermissionError'
    >(
      'suite.generate_user_keys',
      'account.generateKeys',
      'POST',
      '/api/v2/method/suite.utils.user.generate_user_keys',
    ),
  },
  security: {
    loginConfig: query<SecurityLoginConfigGetInput, SecurityLoginConfigGetOutput>(
      'security_login_config_get',
      'security.loginConfig',
      'GET',
      'security/login-config',
    ),
    loginPassword: mutation<
      SecurityLoginPasswordInput,
      SecurityLoginPasswordOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'RateLimited'
    >('security_login_password', 'security.loginPassword', 'POST', 'security/login/password'),
    sendLoginLink: mutation<
      SecurityLoginEmailLinkInput,
      SecurityLoginEmailLinkOutput,
      'RateLimitExceededError'
    >('security_login_email_link', 'security.sendLoginLink', 'POST', 'security/login/email-link'),
    verifyMfaCode: mutation<
      SecurityLoginVerifyCodeInput,
      SecurityLoginVerifyCodeOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'RateLimited'
    >('security_login_verify_code', 'security.verifyMfaCode', 'POST', 'security/login/verify-code'),
    beginWebAuthnLogin: mutation<
      SecurityLoginWebauthnBeginInput,
      SecurityLoginWebauthnBeginOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'RateLimited'
    >(
      'security_login_webauthn_begin',
      'security.beginWebAuthnLogin',
      'POST',
      'security/login/webauthn/begin',
    ),
    finishWebAuthnLogin: mutation<
      SecurityLoginWebauthnFinishInput,
      SecurityLoginWebauthnFinishOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'RateLimited'
    >(
      'security_login_webauthn_finish',
      'security.finishWebAuthnLogin',
      'POST',
      'security/login/webauthn/finish',
    ),
    getStatus: query<SecurityStatusGetInput, SecurityStatusGetOutput>(
      'security_status_get',
      'security.getStatus',
      'GET',
      'security/status',
    ),
    beginReauthWebAuthn: mutation<
      SecurityReauthWebauthnBeginInput,
      SecurityReauthWebauthnBeginOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_reauth_webauthn_begin',
      'security.beginReauthWebAuthn',
      'POST',
      'security/reauth/webauthn/begin',
    ),
    reauthVerify: mutation<
      SecurityReauthVerifyInput,
      SecurityReauthVerifyOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >('security_reauth_verify', 'security.reauthVerify', 'POST', 'security/reauth/verify'),
    beginPasskeyRegister: mutation<
      SecurityWebauthnRegisterBeginInput,
      SecurityWebauthnRegisterBeginOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_webauthn_register_begin',
      'security.beginPasskeyRegister',
      'POST',
      'security/webauthn/register/begin',
    ),
    finishPasskeyRegister: mutation<
      SecurityWebauthnRegisterFinishInput,
      SecurityWebauthnRegisterFinishOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_webauthn_register_finish',
      'security.finishPasskeyRegister',
      'POST',
      'security/webauthn/register/finish',
    ),
    renameCredential: mutation<
      SecurityCredentialRenameInput,
      SecurityCredentialRenameOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_credential_rename',
      'security.renameCredential',
      'PATCH',
      'security/webauthn/credentials/{credential}',
    ),
    removeFactor: mutation<
      SecurityFactorRemoveInput,
      SecurityFactorRemoveOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >('security_factor_remove', 'security.removeFactor', 'POST', 'security/factors/remove'),
    beginTotpSetup: mutation<
      SecurityTotpBeginInput,
      SecurityTotpBeginOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >('security_totp_begin', 'security.beginTotpSetup', 'POST', 'security/totp/begin'),
    confirmTotpSetup: mutation<
      SecurityTotpConfirmInput,
      SecurityTotpConfirmOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >('security_totp_confirm', 'security.confirmTotpSetup', 'POST', 'security/totp/confirm'),
    regenerateRecoveryCodes: mutation<
      SecurityRecoveryCodesRegenerateInput,
      SecurityRecoveryCodesRegenerateOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_recovery_codes_regenerate',
      'security.regenerateRecoveryCodes',
      'POST',
      'security/recovery-codes/regenerate',
    ),
    adminGetPolicy: query<
      SecurityAdminPolicyGetInput,
      SecurityAdminPolicyGetOutput,
      'PermissionError'
    >('security_admin_policy_get', 'security.adminGetPolicy', 'GET', 'security/admin/policy'),
    adminUpdatePolicy: mutation<
      SecurityAdminPolicyPatchInput,
      SecurityAdminPolicyPatchOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_admin_policy_patch',
      'security.adminUpdatePolicy',
      'PATCH',
      'security/admin/policy',
    ),
    adminResetUser: mutation<
      SecurityAdminUserResetInput,
      SecurityAdminUserResetOutput,
      | 'BadRequest'
      | 'AuthenticationError'
      | 'PermissionError'
      | 'DoesNotExistError'
      | 'SecurityError'
      | 'ChallengeExpired'
      | 'ChallengeInvalid'
      | 'CredentialConflict'
      | 'FreshProofRequired'
      | 'LastMethodRequired'
      | 'RateLimited'
    >(
      'security_admin_user_reset',
      'security.adminResetUser',
      'POST',
      'security/admin/users/{user:path}/reset',
    ),
  },
  preferences: {
    get: query<GetPreferencesInput, GetPreferencesOutput>(
      'get_preferences',
      'preferences.get',
      'GET',
      'preferences',
    ),
    update: mutation<UpdatePreferencesInput, UpdatePreferencesOutput>(
      'update_preferences',
      'preferences.update',
      'PATCH',
      'preferences',
    ),
    setTheme: mutation<FrappeUserSwitchThemeInput, FrappeUserSwitchThemeOutput>(
      'frappe.user.switch_theme',
      'preferences.setTheme',
      'POST',
      '/api/v2/method/frappe.core.doctype.user.user.switch_theme',
      { empty: true },
    ),
  },
  locales: {
    languages: query<LanguagesInput, LanguagesOutput>(
      'languages',
      'locales.languages',
      'GET',
      'languages',
    ),
    timezones: query<FrappeUserGetTimezonesInput, FrappeUserGetTimezonesOutput>(
      'frappe.user.get_timezones',
      'locales.timezones',
      'POST',
      '/api/method/frappe.core.doctype.user.user.get_timezones',
      { envelope: 'message' },
    ),
  },
  invitations: {
    list: query<InvitationsGetInput, InvitationsGetOutput, 'PermissionError'>(
      'invitations_get',
      'invitations.list',
      'GET',
      'invitations',
    ),
    create: mutation<InvitationsPostInput, InvitationsPostOutput, 'BadRequest' | 'PermissionError'>(
      'invitations_post',
      'invitations.create',
      'POST',
      'invitations',
    ),
  },
  signup: {
    request: mutation<SignupPostInput, SignupPostOutput, 'BadRequest'>(
      'signup_post',
      'signup.request',
      'POST',
      'signup',
      { empty: true },
    ),
  },
  people: {
    list: page<
      PeopleGetInput,
      PeopleGetOutput,
      PeopleGetOutput['rows'][number],
      'BadRequest' | 'BadCursor' | 'PermissionError' | 'DriveForbidden' | 'DriveNotFound'
    >(
      { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
      'people_get',
      'people.list',
      'GET',
      'people',
    ),
    lookup: query<
      PeopleLookupInput,
      PeopleLookupOutput,
      'BadRequest' | 'BadLookup' | 'PermissionError' | 'DriveForbidden' | 'DriveNotFound'
    >('people_lookup', 'people.lookup', 'GET', 'people/lookup'),
  },
  auth: {
    login: mutation<FrappeLoginInput, FrappeLoginOutput, 'AuthenticationError'>(
      'frappe.login',
      'auth.login',
      'POST',
      '/api/method/login',
      { envelope: 'message' },
    ),
    logout: mutation<FrappeLogoutInput, FrappeLogoutOutput>(
      'frappe.logout',
      'auth.logout',
      'POST',
      '/api/v2/method/logout',
    ),
  },
  translations: {
    get: query<FrappeTranslateGetBootTranslationsInput, FrappeTranslateGetBootTranslationsOutput>(
      'frappe.translate.get_boot_translations',
      'translations.get',
      'GET',
      '/api/v2/method/frappe.translate.get_boot_translations',
    ),
  },
  push: {
    subscribe: mutation<SuitePushSubscribeInput, SuitePushSubscribeOutput>(
      'suite.push.subscribe',
      'push.subscribe',
      'POST',
      '/api/v2/method/suite.suite_core.push.subscribe',
    ),
    unsubscribe: mutation<SuitePushUnsubscribeInput, SuitePushUnsubscribeOutput>(
      'suite.push.unsubscribe',
      'push.unsubscribe',
      'POST',
      '/api/v2/method/suite.suite_core.push.unsubscribe',
    ),
  },
} as const
