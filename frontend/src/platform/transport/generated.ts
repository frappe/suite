// Generated from src/platform/transport/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type AdminHealthGetInput = Record<string, never>

export type AdminHealthGetOutput = {
  has_mail_directory: boolean
  suspended: boolean
  stale: boolean
  fetched_at: string | null
  alerts: Array<string>
  mail_service: ('available' | 'unavailable' | 'suspended') | null
}

export type AdminHealthGetError = 'PermissionError'

const operationAdminHealthGet: QueryRef<
  AdminHealthGetInput,
  AdminHealthGetOutput,
  AdminHealthGetError
> = {
  id: 'admin_health_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'admin.health',
  method: 'GET',
  path: 'admin/health',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationAdminHealthGet,
}

export type UsersPostInput = { email: string; first_name: string; last_name?: string }

export type UsersPostOutput = { user: string; temporary_password: string; expires_at: string }

export type UsersPostError = 'BadRequest' | 'PermissionError'

const operationUsersPost: MutationRef<UsersPostInput, UsersPostOutput, UsersPostError> = {
  id: 'users_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'users.create',
  method: 'POST',
  path: 'users',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationUsersPost,
}

export type TemporaryPasswordPostInput = { user: string }

export type TemporaryPasswordPostOutput = {
  user: string
  temporary_password: string
  expires_at: string
}

export type TemporaryPasswordPostError = 'BadRequest' | 'PermissionError'

const operationTemporaryPasswordPost: MutationRef<
  TemporaryPasswordPostInput,
  TemporaryPasswordPostOutput,
  TemporaryPasswordPostError
> = {
  id: 'temporary_password_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'users.replaceTemporaryPassword',
  method: 'POST',
  path: 'users/{user}/temporary-password',
  prefix: '/api/suite/',
  pathParams: ['user'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationTemporaryPasswordPost,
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

export type MailAccountPostError = 'BadRequest' | 'PermissionError'

const operationMailAccountPost: MutationRef<
  MailAccountPostInput,
  MailAccountPostOutput,
  MailAccountPostError
> = {
  id: 'mail_account_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'users.recreateMail',
  method: 'POST',
  path: 'users/{user}/mail-account',
  prefix: '/api/suite/',
  pathParams: ['user'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationMailAccountPost,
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

export type MailAccountDeleteError = 'BadRequest' | 'PermissionError'

const operationMailAccountDelete: MutationRef<
  MailAccountDeleteInput,
  MailAccountDeleteOutput,
  MailAccountDeleteError
> = {
  id: 'mail_account_delete',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'users.deleteMail',
  method: 'DELETE',
  path: 'users/{user}/mail-account',
  prefix: '/api/suite/',
  pathParams: ['user'],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationMailAccountDelete,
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

export type OnboardingGetError = 'BadRequest' | 'PermissionError'

const operationOnboardingGet: QueryRef<
  OnboardingGetInput,
  OnboardingGetOutput,
  OnboardingGetError
> = {
  id: 'onboarding_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'site.mailOnboarding',
  method: 'GET',
  path: 'onboarding/mail',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationOnboardingGet,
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

export type OnboardingPostError = 'BadRequest' | 'PermissionError'

const operationOnboardingPost: MutationRef<
  OnboardingPostInput,
  OnboardingPostOutput,
  OnboardingPostError
> = {
  id: 'onboarding_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'site.setupMail',
  method: 'POST',
  path: 'onboarding/mail',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationOnboardingPost,
}

export type SharedDrivesListOutputSharedDrive = { id: string; title: string }

export type SharedDrivesListInput = Record<string, never>

export type SharedDrivesListOutput = Array<SharedDrivesListOutputSharedDrive>

export type SharedDrivesListError = 'PermissionError'

const operationSharedDrivesList: QueryRef<
  SharedDrivesListInput,
  SharedDrivesListOutput,
  SharedDrivesListError
> = {
  id: 'shared_drives_list',
  owner: 'suite',
  kind: 'query',
  publicName: 'admin.sharedDrives.list',
  method: 'GET',
  path: 'admin/shared-drives',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationSharedDrivesList,
}

export type UserTransferPreviewOutputDestinationCapacity = {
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

export type UserTransferPreviewOutputInheritedGrant = { principal: string; role: number }

export type UserTransferPreviewInput = {
  user: string
  to_user: string | null
  to_drive: string | null
}

export type UserTransferPreviewOutput = {
  destination_capacity: UserTransferPreviewOutputDestinationCapacity
  source_root: string
  destination: string
  destination_user: string | null
  folder_title: string
  destination_title: string
  bytes: number
  item_count: number
  fingerprint: string
  inherited_grants: Array<UserTransferPreviewOutputInheritedGrant>
}

export type UserTransferPreviewError =
  'PermissionError' | 'DriveConflict' | 'DriveForbidden' | 'DriveNotFound' | 'DriveOverQuota'

const operationUserTransferPreview: QueryRef<
  UserTransferPreviewInput,
  UserTransferPreviewOutput,
  UserTransferPreviewError
> = {
  id: 'user_transfer_preview',
  owner: 'suite',
  kind: 'query',
  publicName: 'users.previewTransfer',
  method: 'GET',
  path: 'users/{user}/drive-transfer',
  prefix: '/api/suite/',
  pathParams: ['user'],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'DriveConflict', 'DriveForbidden', 'DriveNotFound', 'DriveOverQuota'],
  loadValidators: async () => (await import('./validators')).operationUserTransferPreview,
}

export type UserTransferOutputTransferItem = {
  node: string
  title: string
  success: boolean
  error: string | null
}

export type UserTransferInput = {
  user: string
  to_user: string | null
  to_drive: string | null
  fingerprint: string
  confirm_access: boolean
}

export type UserTransferOutput = {
  results: Array<UserTransferOutputTransferItem>
  remaining: number
  complete: boolean
}

export type UserTransferError =
  'PermissionError' | 'DriveConflict' | 'DriveForbidden' | 'DriveNotFound' | 'DriveOverQuota'

const operationUserTransfer: MutationRef<UserTransferInput, UserTransferOutput, UserTransferError> =
  {
    id: 'user_transfer',
    owner: 'suite',
    kind: 'mutation',
    publicName: 'users.transferDrive',
    method: 'POST',
    path: 'users/{user}/drive-transfer',
    prefix: '/api/suite/',
    pathParams: ['user'],
    nodeParams: [],
    entity: null,
    errors: [
      'PermissionError',
      'DriveConflict',
      'DriveForbidden',
      'DriveNotFound',
      'DriveOverQuota',
    ],
    loadValidators: async () => (await import('./validators')).operationUserTransfer,
  }

export type StorageGetOutputStorageRoot = {
  name: string
  user: string | null
  kind: string
  state: string
  stored_bytes: number
  reserved_bytes: number
  quota_bytes: number
  effective_quota_bytes: number
}

export type StorageGetOutputStorageUser = {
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
  users: Array<StorageGetOutputStorageUser>
  roots: Array<StorageGetOutputStorageRoot>
}

export type StorageGetError = 'PermissionError'

const operationStorageGet: QueryRef<StorageGetInput, StorageGetOutput, StorageGetError> = {
  id: 'storage_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'storage.get',
  method: 'GET',
  path: 'storage',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationStorageGet,
}

export type StorageLimitsOutputLimitResult = {
  user: string
  success: boolean
  error: string | null
}

export type StorageLimitsInput = { users: Array<string>; cap_bytes: number | null }

export type StorageLimitsOutput = Array<StorageLimitsOutputLimitResult>

export type StorageLimitsError = 'BadRequest' | 'PermissionError'

const operationStorageLimits: MutationRef<
  StorageLimitsInput,
  StorageLimitsOutput,
  StorageLimitsError
> = {
  id: 'storage_limits',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'storage.setLimits',
  method: 'PATCH',
  path: 'storage/limits',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationStorageLimits,
}

export type StorageDefaultOutputStorageRoot = {
  name: string
  user: string | null
  kind: string
  state: string
  stored_bytes: number
  reserved_bytes: number
  quota_bytes: number
  effective_quota_bytes: number
}

export type StorageDefaultOutputStorageUser = {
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
  users: Array<StorageDefaultOutputStorageUser>
  roots: Array<StorageDefaultOutputStorageRoot>
}

export type StorageDefaultError = 'BadRequest' | 'PermissionError'

const operationStorageDefault: MutationRef<
  StorageDefaultInput,
  StorageDefaultOutput,
  StorageDefaultError
> = {
  id: 'storage_default',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'storage.setDefault',
  method: 'PATCH',
  path: 'storage/default',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationStorageDefault,
}

export type ErrorsPostInput = {
  source: 'component' | 'script' | 'promise'
  title: string
  stack: string
  route: string
}

export type ErrorsPostOutput = null

export type ErrorsPostError = never

const operationErrorsPost: MutationRef<ErrorsPostInput, ErrorsPostOutput, ErrorsPostError> = {
  id: 'errors_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'errors.report',
  empty: true,
  method: 'POST',
  path: 'errors',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationErrorsPost,
}

export type FrappeAccountGetInput = Record<string, never>

export type FrappeAccountGetOutput = {
  available: boolean
  site_url: string | null
  site_user: string | null
}

export type FrappeAccountGetError = 'PermissionError'

const operationFrappeAccountGet: QueryRef<
  FrappeAccountGetInput,
  FrappeAccountGetOutput,
  FrappeAccountGetError
> = {
  id: 'frappe_account_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'frappeAccount.get',
  method: 'GET',
  path: 'account/frappe',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountGet,
}

export type FrappeAccountConnectInput = { return_to?: string }

export type FrappeAccountConnectOutput = { authorize_url: string }

export type FrappeAccountConnectError = 'BadRequest'

const operationFrappeAccountConnect: MutationRef<
  FrappeAccountConnectInput,
  FrappeAccountConnectOutput,
  FrappeAccountConnectError
> = {
  id: 'frappe_account_connect',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'frappeAccount.connect',
  method: 'POST',
  path: 'account/frappe/connect',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountConnect,
}

export type FrappeAccountDeleteInput = Record<string, never>

export type FrappeAccountDeleteOutput = { count: number }

export type FrappeAccountDeleteError = 'PermissionError'

const operationFrappeAccountDelete: MutationRef<
  FrappeAccountDeleteInput,
  FrappeAccountDeleteOutput,
  FrappeAccountDeleteError
> = {
  id: 'frappe_account_delete',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'frappeAccount.disconnect',
  method: 'DELETE',
  path: 'account/frappe',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationFrappeAccountDelete,
}

export type AccountSessionsListOutputSessionInfo = {
  sid: string
  device: string
  device_type: 'desktop' | 'mobile' | 'tablet' | 'unknown'
  ip_address: string | null
  last_active: string
  is_current: boolean
}

export type AccountSessionsListInput = Record<string, never>

export type AccountSessionsListOutput = Array<AccountSessionsListOutputSessionInfo>

export type AccountSessionsListError = never

const operationAccountSessionsList: QueryRef<
  AccountSessionsListInput,
  AccountSessionsListOutput,
  AccountSessionsListError
> = {
  id: 'account_sessions_list',
  owner: 'suite',
  kind: 'query',
  publicName: 'account.listSessions',
  method: 'GET',
  path: 'account/sessions',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationAccountSessionsList,
}

export type AccountSessionsRevokeInput = { session_id?: string | null }

export type AccountSessionsRevokeOutput = { count: number }

export type AccountSessionsRevokeError = 'BadRequest' | 'DoesNotExistError' | 'PermissionError'

const operationAccountSessionsRevoke: MutationRef<
  AccountSessionsRevokeInput,
  AccountSessionsRevokeOutput,
  AccountSessionsRevokeError
> = {
  id: 'account_sessions_revoke',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'account.revokeSessions',
  method: 'POST',
  path: 'account/sessions/revoke',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'DoesNotExistError', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationAccountSessionsRevoke,
}

export type SecurityLoginConfigGetOutputSocialLoginProvider = {
  name: string
  provider_name: string
  auth_url: string
  icon: string | null
}

export type SecurityLoginConfigGetInput = { redirect_to?: string | null }

export type SecurityLoginConfigGetOutput = {
  workspace_name: string
  workspace_logo: string
  password_login_enabled: boolean
  login_label: string
  email_link_enabled: boolean
  passkey_supported: boolean
  trusted_sign_in_url: string
  social_providers: Array<SecurityLoginConfigGetOutputSocialLoginProvider>
  allow_multiple_accounts: boolean
}

export type SecurityLoginConfigGetError = never

const operationSecurityLoginConfigGet: QueryRef<
  SecurityLoginConfigGetInput,
  SecurityLoginConfigGetOutput,
  SecurityLoginConfigGetError
> = {
  id: 'security_login_config_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'security.loginConfig',
  method: 'GET',
  path: 'security/login-config',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationSecurityLoginConfigGet,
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

export type SecurityLoginPasswordError =
  | 'BadRequest'
  | 'AuthenticationError'
  | 'SecurityError'
  | 'ChallengeExpired'
  | 'ChallengeInvalid'
  | 'RateLimited'

const operationSecurityLoginPassword: MutationRef<
  SecurityLoginPasswordInput,
  SecurityLoginPasswordOutput,
  SecurityLoginPasswordError
> = {
  id: 'security_login_password',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.loginPassword',
  method: 'POST',
  path: 'security/login/password',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityLoginPassword,
}

export type SecurityLoginEmailLinkInput = { email: string; redirect_to?: string | null }

export type SecurityLoginEmailLinkOutput = { ok: boolean }

export type SecurityLoginEmailLinkError = 'RateLimitExceededError'

const operationSecurityLoginEmailLink: MutationRef<
  SecurityLoginEmailLinkInput,
  SecurityLoginEmailLinkOutput,
  SecurityLoginEmailLinkError
> = {
  id: 'security_login_email_link',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.sendLoginLink',
  method: 'POST',
  path: 'security/login/email-link',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationSecurityLoginEmailLink,
}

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

export type SecurityLoginVerifyCodeError =
  | 'BadRequest'
  | 'AuthenticationError'
  | 'SecurityError'
  | 'ChallengeExpired'
  | 'ChallengeInvalid'
  | 'RateLimited'

const operationSecurityLoginVerifyCode: MutationRef<
  SecurityLoginVerifyCodeInput,
  SecurityLoginVerifyCodeOutput,
  SecurityLoginVerifyCodeError
> = {
  id: 'security_login_verify_code',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.verifyMfaCode',
  method: 'POST',
  path: 'security/login/verify-code',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityLoginVerifyCode,
}

export type SecurityLoginWebauthnBeginInput = { challenge_id?: string | null }

export type SecurityLoginWebauthnBeginOutput = {
  challenge_id: string
  options: { [key: string]: unknown }
}

export type SecurityLoginWebauthnBeginError =
  | 'BadRequest'
  | 'AuthenticationError'
  | 'SecurityError'
  | 'ChallengeExpired'
  | 'ChallengeInvalid'
  | 'RateLimited'

const operationSecurityLoginWebauthnBegin: MutationRef<
  SecurityLoginWebauthnBeginInput,
  SecurityLoginWebauthnBeginOutput,
  SecurityLoginWebauthnBeginError
> = {
  id: 'security_login_webauthn_begin',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.beginWebAuthnLogin',
  method: 'POST',
  path: 'security/login/webauthn/begin',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityLoginWebauthnBegin,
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

export type SecurityLoginWebauthnFinishError =
  | 'BadRequest'
  | 'AuthenticationError'
  | 'SecurityError'
  | 'ChallengeExpired'
  | 'ChallengeInvalid'
  | 'RateLimited'

const operationSecurityLoginWebauthnFinish: MutationRef<
  SecurityLoginWebauthnFinishInput,
  SecurityLoginWebauthnFinishOutput,
  SecurityLoginWebauthnFinishError
> = {
  id: 'security_login_webauthn_finish',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.finishWebAuthnLogin',
  method: 'POST',
  path: 'security/login/webauthn/finish',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityLoginWebauthnFinish,
}

export type SecurityStatusGetOutputCredentialSummary = {
  name: string
  label: string
  created_at: string
  last_used_at: string | null
}

export type SecurityStatusGetOutputSignInProvider = { name: string; provider_name: string }

export type SecurityStatusGetInput = Record<string, never>

export type SecurityStatusGetOutput = {
  enrolled: boolean
  subject_to_policy: boolean
  state: 'enrolled' | 'overdue' | 'in_grace' | 'optional'
  grace_deadline: string | null
  totp_enabled: boolean
  recovery_codes_remaining: number
  credentials: Array<SecurityStatusGetOutputCredentialSummary>
  passkey_supported: boolean
  trusted_sign_in_url: string
  has_password: boolean
  sign_in_providers: Array<SecurityStatusGetOutputSignInProvider>
}

export type SecurityStatusGetError = never

const operationSecurityStatusGet: QueryRef<
  SecurityStatusGetInput,
  SecurityStatusGetOutput,
  SecurityStatusGetError
> = {
  id: 'security_status_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'security.getStatus',
  method: 'GET',
  path: 'security/status',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationSecurityStatusGet,
}

export type SecurityReauthWebauthnBeginInput = Record<string, never>

export type SecurityReauthWebauthnBeginOutput = {
  challenge_id: string
  options: { [key: string]: unknown }
}

export type SecurityReauthWebauthnBeginError =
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

const operationSecurityReauthWebauthnBegin: MutationRef<
  SecurityReauthWebauthnBeginInput,
  SecurityReauthWebauthnBeginOutput,
  SecurityReauthWebauthnBeginError
> = {
  id: 'security_reauth_webauthn_begin',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.beginReauthWebAuthn',
  method: 'POST',
  path: 'security/reauth/webauthn/begin',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityReauthWebauthnBegin,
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

export type SecurityReauthVerifyError =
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

const operationSecurityReauthVerify: MutationRef<
  SecurityReauthVerifyInput,
  SecurityReauthVerifyOutput,
  SecurityReauthVerifyError
> = {
  id: 'security_reauth_verify',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.reauthVerify',
  method: 'POST',
  path: 'security/reauth/verify',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityReauthVerify,
}

export type SecurityWebauthnRegisterBeginInput = Record<string, never>

export type SecurityWebauthnRegisterBeginOutput = {
  challenge_id: string
  options: { [key: string]: unknown }
}

export type SecurityWebauthnRegisterBeginError =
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

const operationSecurityWebauthnRegisterBegin: MutationRef<
  SecurityWebauthnRegisterBeginInput,
  SecurityWebauthnRegisterBeginOutput,
  SecurityWebauthnRegisterBeginError
> = {
  id: 'security_webauthn_register_begin',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.beginPasskeyRegister',
  method: 'POST',
  path: 'security/webauthn/register/begin',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityWebauthnRegisterBegin,
}

export type SecurityWebauthnRegisterFinishOutputCredentialSummary = {
  name: string
  label: string
  created_at: string
  last_used_at: string | null
}

export type SecurityWebauthnRegisterFinishInput = {
  challenge_id: string
  credential: { [key: string]: unknown }
}

export type SecurityWebauthnRegisterFinishOutput = {
  credential: SecurityWebauthnRegisterFinishOutputCredentialSummary
  recovery_codes: Array<string> | null
}

export type SecurityWebauthnRegisterFinishError =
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

const operationSecurityWebauthnRegisterFinish: MutationRef<
  SecurityWebauthnRegisterFinishInput,
  SecurityWebauthnRegisterFinishOutput,
  SecurityWebauthnRegisterFinishError
> = {
  id: 'security_webauthn_register_finish',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.finishPasskeyRegister',
  method: 'POST',
  path: 'security/webauthn/register/finish',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () =>
    (await import('./validators')).operationSecurityWebauthnRegisterFinish,
}

export type SecurityCredentialRenameInput = { label: string; credential: string }

export type SecurityCredentialRenameOutput = { ok: boolean }

export type SecurityCredentialRenameError =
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

const operationSecurityCredentialRename: MutationRef<
  SecurityCredentialRenameInput,
  SecurityCredentialRenameOutput,
  SecurityCredentialRenameError
> = {
  id: 'security_credential_rename',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.renameCredential',
  method: 'PATCH',
  path: 'security/webauthn/credentials/{credential}',
  prefix: '/api/suite/',
  pathParams: ['credential'],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityCredentialRename,
}

export type SecurityFactorRemoveInput = {
  kind: 'credential' | 'totp' | 'all'
  credential?: string | null
}

export type SecurityFactorRemoveOutput = { ok: boolean }

export type SecurityFactorRemoveError =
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

const operationSecurityFactorRemove: MutationRef<
  SecurityFactorRemoveInput,
  SecurityFactorRemoveOutput,
  SecurityFactorRemoveError
> = {
  id: 'security_factor_remove',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.removeFactor',
  method: 'POST',
  path: 'security/factors/remove',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityFactorRemove,
}

export type SecurityTotpBeginInput = Record<string, never>

export type SecurityTotpBeginOutput = {
  challenge_id: string
  secret: string
  qr_svg_data_uri: string
}

export type SecurityTotpBeginError =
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

const operationSecurityTotpBegin: MutationRef<
  SecurityTotpBeginInput,
  SecurityTotpBeginOutput,
  SecurityTotpBeginError
> = {
  id: 'security_totp_begin',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.beginTotpSetup',
  method: 'POST',
  path: 'security/totp/begin',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityTotpBegin,
}

export type SecurityTotpConfirmInput = { challenge_id: string; code: string }

export type SecurityTotpConfirmOutput = {
  totp_enabled: boolean
  recovery_codes: Array<string> | null
}

export type SecurityTotpConfirmError =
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

const operationSecurityTotpConfirm: MutationRef<
  SecurityTotpConfirmInput,
  SecurityTotpConfirmOutput,
  SecurityTotpConfirmError
> = {
  id: 'security_totp_confirm',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.confirmTotpSetup',
  method: 'POST',
  path: 'security/totp/confirm',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityTotpConfirm,
}

export type SecurityRecoveryCodesRegenerateInput = Record<string, never>

export type SecurityRecoveryCodesRegenerateOutput = { recovery_codes: Array<string> }

export type SecurityRecoveryCodesRegenerateError =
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

const operationSecurityRecoveryCodesRegenerate: MutationRef<
  SecurityRecoveryCodesRegenerateInput,
  SecurityRecoveryCodesRegenerateOutput,
  SecurityRecoveryCodesRegenerateError
> = {
  id: 'security_recovery_codes_regenerate',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.regenerateRecoveryCodes',
  method: 'POST',
  path: 'security/recovery-codes/regenerate',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () =>
    (await import('./validators')).operationSecurityRecoveryCodesRegenerate,
}

export type SecurityAdminPolicyGetOutputAdminUserSecurityRow = {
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

export type SecurityAdminPolicyGetInput = Record<string, never>

export type SecurityAdminPolicyGetOutput = {
  policy: 'Optional' | 'Admins only' | 'Everyone'
  grace_days: number
  users: Array<SecurityAdminPolicyGetOutputAdminUserSecurityRow>
}

export type SecurityAdminPolicyGetError = 'PermissionError'

const operationSecurityAdminPolicyGet: QueryRef<
  SecurityAdminPolicyGetInput,
  SecurityAdminPolicyGetOutput,
  SecurityAdminPolicyGetError
> = {
  id: 'security_admin_policy_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'security.adminGetPolicy',
  method: 'GET',
  path: 'security/admin/policy',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationSecurityAdminPolicyGet,
}

export type SecurityAdminPolicyPatchInput = {
  policy: 'Optional' | 'Admins only' | 'Everyone'
  grace_days: number
}

export type SecurityAdminPolicyPatchOutput = { ok: boolean }

export type SecurityAdminPolicyPatchError =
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

const operationSecurityAdminPolicyPatch: MutationRef<
  SecurityAdminPolicyPatchInput,
  SecurityAdminPolicyPatchOutput,
  SecurityAdminPolicyPatchError
> = {
  id: 'security_admin_policy_patch',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.adminUpdatePolicy',
  method: 'PATCH',
  path: 'security/admin/policy',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityAdminPolicyPatch,
}

export type SecurityAdminUserResetInput = { user: string }

export type SecurityAdminUserResetOutput = { ok: boolean }

export type SecurityAdminUserResetError =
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

const operationSecurityAdminUserReset: MutationRef<
  SecurityAdminUserResetInput,
  SecurityAdminUserResetOutput,
  SecurityAdminUserResetError
> = {
  id: 'security_admin_user_reset',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'security.adminResetUser',
  method: 'POST',
  path: 'security/admin/users/{user:path}/reset',
  prefix: '/api/suite/',
  pathParams: ['user'],
  nodeParams: [],
  entity: null,
  errors: [
    'BadRequest',
    'AuthenticationError',
    'PermissionError',
    'DoesNotExistError',
    'SecurityError',
    'ChallengeExpired',
    'ChallengeInvalid',
    'CredentialConflict',
    'FreshProofRequired',
    'LastMethodRequired',
    'RateLimited',
  ],
  loadValidators: async () => (await import('./validators')).operationSecurityAdminUserReset,
}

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

export type GetPreferencesError = never

const operationGetPreferences: QueryRef<
  GetPreferencesInput,
  GetPreferencesOutput,
  GetPreferencesError
> = {
  id: 'get_preferences',
  owner: 'suite',
  kind: 'query',
  publicName: 'preferences.get',
  method: 'GET',
  path: 'preferences',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationGetPreferences,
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

export type UpdatePreferencesError = never

const operationUpdatePreferences: MutationRef<
  UpdatePreferencesInput,
  UpdatePreferencesOutput,
  UpdatePreferencesError
> = {
  id: 'update_preferences',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'preferences.update',
  method: 'PATCH',
  path: 'preferences',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationUpdatePreferences,
}

export type LanguagesOutputLanguage = { name: string; language_name: string }

export type LanguagesInput = Record<string, never>

export type LanguagesOutput = Array<LanguagesOutputLanguage>

export type LanguagesError = never

const operationLanguages: QueryRef<LanguagesInput, LanguagesOutput, LanguagesError> = {
  id: 'languages',
  owner: 'suite',
  kind: 'query',
  publicName: 'locales.languages',
  method: 'GET',
  path: 'languages',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationLanguages,
}

export type AccountGetOutputAccount = {
  name: string
  email: string
  full_name: string
  avatar: string | null
  time_zone: string | null
  roles: AccountGetOutputAccountRoles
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
  allow_multiple_accounts: boolean
}

export type AccountGetOutputAccountRoles = {
  system_manager: boolean
  suite_admin: boolean
  suite_guest: boolean
}

export type AccountGetInput = Record<string, never>

export type AccountGetOutput = AccountGetOutputAccount | null

export type AccountGetError = never

const operationAccountGet: QueryRef<AccountGetInput, AccountGetOutput, AccountGetError> = {
  id: 'account_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'account.get',
  method: 'GET',
  path: 'account',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationAccountGet,
}

export type AccountPatchOutputAccountRoles = {
  system_manager: boolean
  suite_admin: boolean
  suite_guest: boolean
}

export type AccountPatchInput = { welcomed?: true; get_started_hidden?: boolean }

export type AccountPatchOutput = {
  name: string
  email: string
  full_name: string
  avatar: string | null
  time_zone: string | null
  roles: AccountPatchOutputAccountRoles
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
  allow_multiple_accounts: boolean
}

export type AccountPatchError = 'BadRequest'

const operationAccountPatch: MutationRef<AccountPatchInput, AccountPatchOutput, AccountPatchError> =
  {
    id: 'account_patch',
    owner: 'suite',
    kind: 'mutation',
    publicName: 'account.update',
    method: 'PATCH',
    path: 'account',
    prefix: '/api/suite/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: ['BadRequest'],
    loadValidators: async () => (await import('./validators')).operationAccountPatch,
  }

export type SiteGetInput = Record<string, never>

export type SiteGetOutput = {
  is_onboarded: boolean
  can_onboard: boolean
  workspace_name: string
  workspace_logo: string
  allow_public_links: boolean
  first_day_of_the_week:
    'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'
}

export type SiteGetError = never

const operationSiteGet: QueryRef<SiteGetInput, SiteGetOutput, SiteGetError> = {
  id: 'site_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'site.get',
  method: 'GET',
  path: 'site',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationSiteGet,
}

export type WorkspaceGetInput = Record<string, never>

export type WorkspaceGetOutput = { workspace_name: string; workspace_logo: string }

export type WorkspaceGetError = never

const operationWorkspaceGet: QueryRef<WorkspaceGetInput, WorkspaceGetOutput, WorkspaceGetError> = {
  id: 'workspace_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'site.workspace',
  method: 'GET',
  path: 'workspace',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationWorkspaceGet,
}

export type SitePatchCompleteOnboardingInput = { is_onboarded: true; timezone?: string }

export type SitePatchCompleteOnboardingOutput = {
  is_onboarded: boolean
  can_onboard: boolean
  workspace_name: string
  workspace_logo: string
  allow_public_links: boolean
  first_day_of_the_week:
    'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'
}

export type SitePatchCompleteOnboardingError = 'BadRequest' | 'PermissionError'

const operationSitePatchCompleteOnboarding: MutationRef<
  SitePatchCompleteOnboardingInput,
  SitePatchCompleteOnboardingOutput,
  SitePatchCompleteOnboardingError
> = {
  id: 'site_patch.complete_onboarding',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'site.completeOnboarding',
  method: 'PATCH',
  path: 'site',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationSitePatchCompleteOnboarding,
}

export type SitePatchUpdateSiteSettingsInput = {
  workspace_name?: string
  workspace_logo?: string
  allow_public_links?: boolean
  first_day_of_the_week?:
    'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'
}

export type SitePatchUpdateSiteSettingsOutput = {
  is_onboarded: boolean
  can_onboard: boolean
  workspace_name: string
  workspace_logo: string
  allow_public_links: boolean
  first_day_of_the_week:
    'Sunday' | 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday'
}

export type SitePatchUpdateSiteSettingsError = 'BadRequest' | 'PermissionError'

const operationSitePatchUpdateSiteSettings: MutationRef<
  SitePatchUpdateSiteSettingsInput,
  SitePatchUpdateSiteSettingsOutput,
  SitePatchUpdateSiteSettingsError
> = {
  id: 'site_patch.update_site_settings',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'site.updateSettings',
  method: 'PATCH',
  path: 'site',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationSitePatchUpdateSiteSettings,
}

export type UsersGetOutputUser = {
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

export type UsersGetInput = Record<string, never>

export type UsersGetOutput = Array<UsersGetOutputUser>

export type UsersGetError = 'PermissionError'

const operationUsersGet: QueryRef<UsersGetInput, UsersGetOutput, UsersGetError> = {
  id: 'users_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'users.list',
  method: 'GET',
  path: 'users',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationUsersGet,
}

export type InvitationsGetOutputInvitation = {
  name: string
  email: string
  creation: string
  invited_by: string
  invited_by_name: string | null
}

export type InvitationsGetInput = Record<string, never>

export type InvitationsGetOutput = Array<InvitationsGetOutputInvitation>

export type InvitationsGetError = 'PermissionError'

const operationInvitationsGet: QueryRef<
  InvitationsGetInput,
  InvitationsGetOutput,
  InvitationsGetError
> = {
  id: 'invitations_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'invitations.list',
  method: 'GET',
  path: 'invitations',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationInvitationsGet,
}

export type UsersPatchOutputUser = {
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

export type UsersPatchInput = {
  user: string
  is_admin?: boolean
  is_guest?: boolean
  enabled?: boolean
  full_name?: string
}

export type UsersPatchOutput = Array<UsersPatchOutputUser>

export type UsersPatchError = 'BadRequest' | 'PermissionError' | 'DoesNotExistError'

const operationUsersPatch: MutationRef<UsersPatchInput, UsersPatchOutput, UsersPatchError> = {
  id: 'users_patch',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'users.update',
  method: 'PATCH',
  path: 'users',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationUsersPatch,
}

export type InvitationsPostInput = { emails: string; guest?: boolean; drive_bytes?: number | null }

export type InvitationsPostOutput = {
  disabled_user_emails: Array<string>
  accepted_invite_emails: Array<string>
  pending_invite_emails: Array<string>
  invited_emails: Array<string>
}

export type InvitationsPostError = 'BadRequest' | 'PermissionError'

const operationInvitationsPost: MutationRef<
  InvitationsPostInput,
  InvitationsPostOutput,
  InvitationsPostError
> = {
  id: 'invitations_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'invitations.create',
  method: 'POST',
  path: 'invitations',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'PermissionError'],
  loadValidators: async () => (await import('./validators')).operationInvitationsPost,
}

export type SignupPostInput = { email: string }

export type SignupPostOutput = null

export type SignupPostError = 'BadRequest'

const operationSignupPost: MutationRef<SignupPostInput, SignupPostOutput, SignupPostError> = {
  id: 'signup_post',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'signup.request',
  empty: true,
  method: 'POST',
  path: 'signup',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationSignupPost,
}

export type PeopleGetOutputPersonGroup = { kind: 'group'; name: string; member_count: number }

export type PeopleGetOutputPersonUser = {
  kind: 'user'
  name: string
  email: string
  full_name: string | null
  user_image: string | null
  is_guest: boolean
  has_access?: boolean
  is_blocked?: boolean
}

export type PeopleGetInput = { q?: string; cursor?: string; node?: string }

export type PeopleGetOutput = {
  rows: Array<PeopleGetOutputPersonUser | PeopleGetOutputPersonGroup>
  next_cursor: string | null
}

export type PeopleGetError =
  'BadRequest' | 'BadCursor' | 'PermissionError' | 'DriveForbidden' | 'DriveNotFound'

const operationPeopleGet: PageRef<
  PeopleGetInput,
  PeopleGetOutputPersonUser | PeopleGetOutputPersonGroup,
  PeopleGetError,
  PeopleGetOutput
> = {
  id: 'people_get',
  owner: 'suite',
  kind: 'query',
  publicName: 'people.list',
  page: { cursor: 'cursor', rows: 'rows', next: 'next_cursor' },
  method: 'GET',
  path: 'people',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'BadCursor', 'PermissionError', 'DriveForbidden', 'DriveNotFound'],
  loadValidators: async () => (await import('./validators')).operationPeopleGet,
}

export type PeopleLookupOutputPersonUser = {
  kind: 'user'
  name: string
  email: string
  full_name: string | null
  user_image: string | null
  is_guest: boolean
  has_access?: boolean
  is_blocked?: boolean
}

export type PeopleLookupInput = { node: string; users: Array<string> }

export type PeopleLookupOutput = Array<PeopleLookupOutputPersonUser>

export type PeopleLookupError =
  'BadRequest' | 'BadLookup' | 'PermissionError' | 'DriveForbidden' | 'DriveNotFound'

const operationPeopleLookup: QueryRef<PeopleLookupInput, PeopleLookupOutput, PeopleLookupError> = {
  id: 'people_lookup',
  owner: 'suite',
  kind: 'query',
  publicName: 'people.lookup',
  method: 'GET',
  path: 'people/lookup',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'BadLookup', 'PermissionError', 'DriveForbidden', 'DriveNotFound'],
  loadValidators: async () => (await import('./validators')).operationPeopleLookup,
}

export type FrappeLoginInput = { usr: string; pwd: string }

export type FrappeLoginOutput = unknown

export type FrappeLoginError = 'AuthenticationError'

const operationFrappeLogin: MutationRef<FrappeLoginInput, FrappeLoginOutput, FrappeLoginError> = {
  id: 'frappe.login',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'auth.login',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/login',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['AuthenticationError'],
  loadValidators: async () => (await import('./validators')).operationFrappeLogin,
}

export type FrappeLogoutInput = Record<string, never>

export type FrappeLogoutOutput = unknown

export type FrappeLogoutError = never

const operationFrappeLogout: MutationRef<FrappeLogoutInput, FrappeLogoutOutput, FrappeLogoutError> =
  {
    id: 'frappe.logout',
    owner: 'suite',
    kind: 'mutation',
    publicName: 'auth.logout',
    method: 'POST',
    path: '/api/v2/method/logout',
    prefix: '/api/suite/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: [],
    loadValidators: async () => (await import('./validators')).operationFrappeLogout,
  }

export type FrappeMultiAccountListAccountsOutputSignedInAccount = {
  n: number | null
  user: string
  email: string
  full_name: string
  user_image: string | null
  active: boolean
}

export type FrappeMultiAccountListAccountsInput = Record<string, never>

export type FrappeMultiAccountListAccountsOutput =
  Array<FrappeMultiAccountListAccountsOutputSignedInAccount>

export type FrappeMultiAccountListAccountsError = 'PermissionError'

const operationFrappeMultiAccountListAccounts: QueryRef<
  FrappeMultiAccountListAccountsInput,
  FrappeMultiAccountListAccountsOutput,
  FrappeMultiAccountListAccountsError
> = {
  id: 'frappe.multi_account.list_accounts',
  owner: 'suite',
  kind: 'query',
  publicName: 'signedInAccounts.list',
  method: 'POST',
  path: '/api/v2/method/frappe.multi_account.list_accounts',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () =>
    (await import('./validators')).operationFrappeMultiAccountListAccounts,
}

export type FrappeMultiAccountSwitchAccountInput = { n: number }

export type FrappeMultiAccountSwitchAccountOutput = string

export type FrappeMultiAccountSwitchAccountError = 'ValidationError' | 'PermissionError'

const operationFrappeMultiAccountSwitchAccount: MutationRef<
  FrappeMultiAccountSwitchAccountInput,
  FrappeMultiAccountSwitchAccountOutput,
  FrappeMultiAccountSwitchAccountError
> = {
  id: 'frappe.multi_account.switch_account',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'signedInAccounts.switch',
  method: 'POST',
  path: '/api/v2/method/frappe.multi_account.switch_account',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['ValidationError', 'PermissionError'],
  loadValidators: async () =>
    (await import('./validators')).operationFrappeMultiAccountSwitchAccount,
}

export type FrappeMultiAccountBeginAddAccountInput = Record<string, never>

export type FrappeMultiAccountBeginAddAccountOutput = string

export type FrappeMultiAccountBeginAddAccountError = 'ValidationError' | 'PermissionError'

const operationFrappeMultiAccountBeginAddAccount: MutationRef<
  FrappeMultiAccountBeginAddAccountInput,
  FrappeMultiAccountBeginAddAccountOutput,
  FrappeMultiAccountBeginAddAccountError
> = {
  id: 'frappe.multi_account.begin_add_account',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'signedInAccounts.beginAdd',
  method: 'POST',
  path: '/api/v2/method/frappe.multi_account.begin_add_account',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['ValidationError', 'PermissionError'],
  loadValidators: async () =>
    (await import('./validators')).operationFrappeMultiAccountBeginAddAccount,
}

export type FrappeTranslateGetBootTranslationsInput = Record<string, never>

export type FrappeTranslateGetBootTranslationsOutput = { [key: string]: string }

export type FrappeTranslateGetBootTranslationsError = never

const operationFrappeTranslateGetBootTranslations: QueryRef<
  FrappeTranslateGetBootTranslationsInput,
  FrappeTranslateGetBootTranslationsOutput,
  FrappeTranslateGetBootTranslationsError
> = {
  id: 'frappe.translate.get_boot_translations',
  owner: 'suite',
  kind: 'query',
  publicName: 'translations.get',
  method: 'GET',
  path: '/api/v2/method/frappe.translate.get_boot_translations',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () =>
    (await import('./validators')).operationFrappeTranslateGetBootTranslations,
}

export type SuitePushSubscribeInput = { fcm_token: string; apps: Array<'mail' | 'calendar'> }

export type SuitePushSubscribeOutput = { success: boolean; message: string }

export type SuitePushSubscribeError = never

const operationSuitePushSubscribe: MutationRef<
  SuitePushSubscribeInput,
  SuitePushSubscribeOutput,
  SuitePushSubscribeError
> = {
  id: 'suite.push.subscribe',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'push.subscribe',
  method: 'POST',
  path: '/api/v2/method/suite.suite_core.push.subscribe',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationSuitePushSubscribe,
}

export type SuitePushUnsubscribeInput = { fcm_token: string; apps: Array<'mail' | 'calendar'> }

export type SuitePushUnsubscribeOutput = { success: boolean; message: string }

export type SuitePushUnsubscribeError = never

const operationSuitePushUnsubscribe: MutationRef<
  SuitePushUnsubscribeInput,
  SuitePushUnsubscribeOutput,
  SuitePushUnsubscribeError
> = {
  id: 'suite.push.unsubscribe',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'push.unsubscribe',
  method: 'POST',
  path: '/api/v2/method/suite.suite_core.push.unsubscribe',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationSuitePushUnsubscribe,
}

export type FrappeUserSwitchThemeInput = { theme: 'Light' | 'Dark' | 'Automatic' }

export type FrappeUserSwitchThemeOutput = null

export type FrappeUserSwitchThemeError = never

const operationFrappeUserSwitchTheme: MutationRef<
  FrappeUserSwitchThemeInput,
  FrappeUserSwitchThemeOutput,
  FrappeUserSwitchThemeError
> = {
  id: 'frappe.user.switch_theme',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'preferences.setTheme',
  empty: true,
  method: 'POST',
  path: '/api/v2/method/frappe.core.doctype.user.user.switch_theme',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationFrappeUserSwitchTheme,
}

export type FrappeUserResetPasswordInput = { key: string; new_password: string }

export type FrappeUserResetPasswordOutput = string

export type FrappeUserResetPasswordError = 'AuthenticationError' | 'ValidationError'

const operationFrappeUserResetPassword: MutationRef<
  FrappeUserResetPasswordInput,
  FrappeUserResetPasswordOutput,
  FrappeUserResetPasswordError
> = {
  id: 'frappe.user.reset_password',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'account.resetPassword',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/frappe.core.doctype.user.user.update_password',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['AuthenticationError', 'ValidationError'],
  loadValidators: async () => (await import('./validators')).operationFrappeUserResetPassword,
}

export type FrappeUserGetTimezonesInput = Record<string, never>

export type FrappeUserGetTimezonesOutput = { timezones: Array<string> }

export type FrappeUserGetTimezonesError = never

const operationFrappeUserGetTimezones: QueryRef<
  FrappeUserGetTimezonesInput,
  FrappeUserGetTimezonesOutput,
  FrappeUserGetTimezonesError
> = {
  id: 'frappe.user.get_timezones',
  owner: 'suite',
  kind: 'query',
  publicName: 'locales.timezones',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/frappe.core.doctype.user.user.get_timezones',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationFrappeUserGetTimezones,
}

export type FrappeUserUpdatePasswordInput = { old_password: string; new_password: string }

export type FrappeUserUpdatePasswordOutput = string

export type FrappeUserUpdatePasswordError =
  'AuthenticationError' | 'ValidationError' | 'FreshProofRequired'

const operationFrappeUserUpdatePassword: MutationRef<
  FrappeUserUpdatePasswordInput,
  FrappeUserUpdatePasswordOutput,
  FrappeUserUpdatePasswordError
> = {
  id: 'frappe.user.update_password',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'account.changePassword',
  envelope: 'message',
  method: 'POST',
  path: '/api/method/frappe.core.doctype.user.user.update_password',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['AuthenticationError', 'ValidationError', 'FreshProofRequired'],
  loadValidators: async () => (await import('./validators')).operationFrappeUserUpdatePassword,
}

export type SuiteGenerateUserKeysInput = { user: string }

export type SuiteGenerateUserKeysOutput = { api_key: string; api_secret: string }

export type SuiteGenerateUserKeysError = 'PermissionError'

const operationSuiteGenerateUserKeys: MutationRef<
  SuiteGenerateUserKeysInput,
  SuiteGenerateUserKeysOutput,
  SuiteGenerateUserKeysError
> = {
  id: 'suite.generate_user_keys',
  owner: 'suite',
  kind: 'mutation',
  publicName: 'account.generateKeys',
  method: 'POST',
  path: '/api/v2/method/suite.utils.user.generate_user_keys',
  prefix: '/api/suite/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationSuiteGenerateUserKeys,
}

export const api = {
  admin: {
    health: operationAdminHealthGet,
    sharedDrives: {
      list: operationSharedDrivesList,
    },
  },
  users: {
    create: operationUsersPost,
    replaceTemporaryPassword: operationTemporaryPasswordPost,
    recreateMail: operationMailAccountPost,
    deleteMail: operationMailAccountDelete,
    previewTransfer: operationUserTransferPreview,
    transferDrive: operationUserTransfer,
    list: operationUsersGet,
    update: operationUsersPatch,
  },
  site: {
    mailOnboarding: operationOnboardingGet,
    setupMail: operationOnboardingPost,
    get: operationSiteGet,
    workspace: operationWorkspaceGet,
    completeOnboarding: operationSitePatchCompleteOnboarding,
    updateSettings: operationSitePatchUpdateSiteSettings,
  },
  storage: {
    get: operationStorageGet,
    setLimits: operationStorageLimits,
    setDefault: operationStorageDefault,
  },
  errors: {
    report: operationErrorsPost,
  },
  frappeAccount: {
    get: operationFrappeAccountGet,
    connect: operationFrappeAccountConnect,
    disconnect: operationFrappeAccountDelete,
  },
  account: {
    listSessions: operationAccountSessionsList,
    revokeSessions: operationAccountSessionsRevoke,
    get: operationAccountGet,
    update: operationAccountPatch,
    resetPassword: operationFrappeUserResetPassword,
    changePassword: operationFrappeUserUpdatePassword,
    generateKeys: operationSuiteGenerateUserKeys,
  },
  security: {
    loginConfig: operationSecurityLoginConfigGet,
    loginPassword: operationSecurityLoginPassword,
    sendLoginLink: operationSecurityLoginEmailLink,
    verifyMfaCode: operationSecurityLoginVerifyCode,
    beginWebAuthnLogin: operationSecurityLoginWebauthnBegin,
    finishWebAuthnLogin: operationSecurityLoginWebauthnFinish,
    getStatus: operationSecurityStatusGet,
    beginReauthWebAuthn: operationSecurityReauthWebauthnBegin,
    reauthVerify: operationSecurityReauthVerify,
    beginPasskeyRegister: operationSecurityWebauthnRegisterBegin,
    finishPasskeyRegister: operationSecurityWebauthnRegisterFinish,
    renameCredential: operationSecurityCredentialRename,
    removeFactor: operationSecurityFactorRemove,
    beginTotpSetup: operationSecurityTotpBegin,
    confirmTotpSetup: operationSecurityTotpConfirm,
    regenerateRecoveryCodes: operationSecurityRecoveryCodesRegenerate,
    adminGetPolicy: operationSecurityAdminPolicyGet,
    adminUpdatePolicy: operationSecurityAdminPolicyPatch,
    adminResetUser: operationSecurityAdminUserReset,
  },
  preferences: {
    get: operationGetPreferences,
    update: operationUpdatePreferences,
    setTheme: operationFrappeUserSwitchTheme,
  },
  locales: {
    languages: operationLanguages,
    timezones: operationFrappeUserGetTimezones,
  },
  invitations: {
    list: operationInvitationsGet,
    create: operationInvitationsPost,
  },
  signup: {
    request: operationSignupPost,
  },
  people: {
    list: operationPeopleGet,
    lookup: operationPeopleLookup,
  },
  auth: {
    login: operationFrappeLogin,
    logout: operationFrappeLogout,
  },
  signedInAccounts: {
    list: operationFrappeMultiAccountListAccounts,
    switch: operationFrappeMultiAccountSwitchAccount,
    beginAdd: operationFrappeMultiAccountBeginAddAccount,
  },
  translations: {
    get: operationFrappeTranslateGetBootTranslations,
  },
  push: {
    subscribe: operationSuitePushSubscribe,
    unsubscribe: operationSuitePushUnsubscribe,
  },
} as const
