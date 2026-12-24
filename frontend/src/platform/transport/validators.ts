// Generated from src/platform/transport/contract.json. Do not edit.
import type { Validators } from '@/platform/transport'
import { assertSchema } from '@/platform/transport/schema'

import type {
  AccountGetInput,
  AccountGetOutput,
  AccountPatchInput,
  AccountPatchOutput,
  AccountSessionsListInput,
  AccountSessionsListOutput,
  AccountSessionsRevokeInput,
  AccountSessionsRevokeOutput,
  AdminHealthGetInput,
  AdminHealthGetOutput,
  ErrorsPostInput,
  ErrorsPostOutput,
  FrappeAccountConnectInput,
  FrappeAccountConnectOutput,
  FrappeAccountDeleteInput,
  FrappeAccountDeleteOutput,
  FrappeAccountGetInput,
  FrappeAccountGetOutput,
  FrappeLoginInput,
  FrappeLoginOutput,
  FrappeLogoutInput,
  FrappeLogoutOutput,
  FrappeTranslateGetBootTranslationsInput,
  FrappeTranslateGetBootTranslationsOutput,
  FrappeUserGetTimezonesInput,
  FrappeUserGetTimezonesOutput,
  FrappeUserResetPasswordInput,
  FrappeUserResetPasswordOutput,
  FrappeUserSwitchThemeInput,
  FrappeUserSwitchThemeOutput,
  FrappeUserUpdatePasswordInput,
  FrappeUserUpdatePasswordOutput,
  GetPreferencesInput,
  GetPreferencesOutput,
  InvitationsGetInput,
  InvitationsGetOutput,
  InvitationsPostInput,
  InvitationsPostOutput,
  LanguagesInput,
  LanguagesOutput,
  MailAccountDeleteInput,
  MailAccountDeleteOutput,
  MailAccountPostInput,
  MailAccountPostOutput,
  OnboardingGetInput,
  OnboardingGetOutput,
  OnboardingPostInput,
  OnboardingPostOutput,
  PeopleGetInput,
  PeopleGetOutput,
  PeopleLookupInput,
  PeopleLookupOutput,
  SecurityAdminPolicyGetInput,
  SecurityAdminPolicyGetOutput,
  SecurityAdminPolicyPatchInput,
  SecurityAdminPolicyPatchOutput,
  SecurityAdminUserResetInput,
  SecurityAdminUserResetOutput,
  SecurityCredentialRenameInput,
  SecurityCredentialRenameOutput,
  SecurityFactorRemoveInput,
  SecurityFactorRemoveOutput,
  SecurityLoginConfigGetInput,
  SecurityLoginConfigGetOutput,
  SecurityLoginEmailLinkInput,
  SecurityLoginEmailLinkOutput,
  SecurityLoginPasswordInput,
  SecurityLoginPasswordOutput,
  SecurityLoginVerifyCodeInput,
  SecurityLoginVerifyCodeOutput,
  SecurityLoginWebauthnBeginInput,
  SecurityLoginWebauthnBeginOutput,
  SecurityLoginWebauthnFinishInput,
  SecurityLoginWebauthnFinishOutput,
  SecurityReauthVerifyInput,
  SecurityReauthVerifyOutput,
  SecurityReauthWebauthnBeginInput,
  SecurityReauthWebauthnBeginOutput,
  SecurityRecoveryCodesRegenerateInput,
  SecurityRecoveryCodesRegenerateOutput,
  SecurityRecoveryStartInput,
  SecurityRecoveryStartOutput,
  SecurityStatusGetInput,
  SecurityStatusGetOutput,
  SecurityTotpBeginInput,
  SecurityTotpBeginOutput,
  SecurityTotpConfirmInput,
  SecurityTotpConfirmOutput,
  SecurityWebauthnRegisterBeginInput,
  SecurityWebauthnRegisterBeginOutput,
  SecurityWebauthnRegisterFinishInput,
  SecurityWebauthnRegisterFinishOutput,
  SharedDrivesListInput,
  SharedDrivesListOutput,
  SignupPostInput,
  SignupPostOutput,
  SiteGetInput,
  SiteGetOutput,
  SitePatchCompleteOnboardingInput,
  SitePatchCompleteOnboardingOutput,
  SitePatchUpdateSiteSettingsInput,
  SitePatchUpdateSiteSettingsOutput,
  StorageDefaultInput,
  StorageDefaultOutput,
  StorageGetInput,
  StorageGetOutput,
  StorageLimitsInput,
  StorageLimitsOutput,
  SuiteGenerateUserKeysInput,
  SuiteGenerateUserKeysOutput,
  SuitePushSubscribeInput,
  SuitePushSubscribeOutput,
  SuitePushUnsubscribeInput,
  SuitePushUnsubscribeOutput,
  TemporaryPasswordPostInput,
  TemporaryPasswordPostOutput,
  UpdatePreferencesInput,
  UpdatePreferencesOutput,
  UsersGetInput,
  UsersGetOutput,
  UsersPatchInput,
  UsersPatchOutput,
  UsersPostInput,
  UsersPostOutput,
  UserTransferInput,
  UserTransferOutput,
  UserTransferPreviewInput,
  UserTransferPreviewOutput,
  WorkspaceGetInput,
  WorkspaceGetOutput,
} from './generated'

export const operationAdminHealthGet: Validators<AdminHealthGetInput, AdminHealthGetOutput> = {
  validateInput(value: unknown): asserts value is AdminHealthGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'admin_health_get input',
    )
  },
  validateOutput(value: unknown): asserts value is AdminHealthGetOutput {
    assertSchema(
      value,
      {
        properties: {
          has_mail_directory: { title: 'Has Mail Directory', type: 'boolean' },
          suspended: { title: 'Suspended', type: 'boolean' },
          stale: { title: 'Stale', type: 'boolean' },
          fetched_at: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Fetched At' },
          alerts: { items: { type: 'string' }, title: 'Alerts', type: 'array' },
          mail_service: {
            anyOf: [
              { enum: ['available', 'unavailable', 'suspended'], type: 'string' },
              { type: 'null' },
            ],
            title: 'Mail Service',
          },
        },
        required: [
          'has_mail_directory',
          'suspended',
          'stale',
          'fetched_at',
          'alerts',
          'mail_service',
        ],
        title: 'ProviderHealth',
        type: 'object',
      },
      'admin_health_get output',
    )
  },
}

export const operationUsersPost: Validators<UsersPostInput, UsersPostOutput> = {
  validateInput(value: unknown): asserts value is UsersPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          email: { title: 'Email', type: 'string' },
          first_name: { title: 'First Name', type: 'string' },
          last_name: { title: 'Last Name', type: 'string' },
        },
        required: ['email', 'first_name'],
        additionalProperties: false,
        $defs: {},
      },
      'users_post input',
    )
  },
  validateOutput(value: unknown): asserts value is UsersPostOutput {
    assertSchema(
      value,
      {
        properties: {
          user: { title: 'User', type: 'string' },
          temporary_password: { title: 'Temporary Password', type: 'string' },
          expires_at: { title: 'Expires At', type: 'string' },
        },
        required: ['user', 'temporary_password', 'expires_at'],
        title: 'TemporaryCredential',
        type: 'object',
      },
      'users_post output',
    )
  },
}

export const operationTemporaryPasswordPost: Validators<
  TemporaryPasswordPostInput,
  TemporaryPasswordPostOutput
> = {
  validateInput(value: unknown): asserts value is TemporaryPasswordPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { user: { title: 'User', type: 'string' } },
        required: ['user'],
        additionalProperties: false,
        $defs: {},
      },
      'temporary_password_post input',
    )
  },
  validateOutput(value: unknown): asserts value is TemporaryPasswordPostOutput {
    assertSchema(
      value,
      {
        properties: {
          user: { title: 'User', type: 'string' },
          temporary_password: { title: 'Temporary Password', type: 'string' },
          expires_at: { title: 'Expires At', type: 'string' },
        },
        required: ['user', 'temporary_password', 'expires_at'],
        title: 'TemporaryCredential',
        type: 'object',
      },
      'temporary_password_post output',
    )
  },
}

export const operationMailAccountPost: Validators<MailAccountPostInput, MailAccountPostOutput> = {
  validateInput(value: unknown): asserts value is MailAccountPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          user: { title: 'User', type: 'string' },
          address: { title: 'Address', type: 'string' },
        },
        required: ['user', 'address'],
        additionalProperties: false,
        $defs: {},
      },
      'mail_account_post input',
    )
  },
  validateOutput(value: unknown): asserts value is MailAccountPostOutput {
    assertSchema(
      value,
      {
        properties: {
          success: { title: 'Success', type: 'boolean' },
          user: { title: 'User', type: 'string' },
          status: { title: 'Status', type: 'string' },
          error: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Error' },
          temporary_password: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Temporary Password',
          },
          expires_at: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Expires At' },
        },
        required: ['success', 'user', 'status', 'error', 'temporary_password', 'expires_at'],
        title: 'CreationResult',
        type: 'object',
      },
      'mail_account_post output',
    )
  },
}

export const operationMailAccountDelete: Validators<
  MailAccountDeleteInput,
  MailAccountDeleteOutput
> = {
  validateInput(value: unknown): asserts value is MailAccountDeleteInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          user: { title: 'User', type: 'string' },
          confirmation: { title: 'Confirmation', type: 'string' },
        },
        required: ['user', 'confirmation'],
        additionalProperties: false,
        $defs: {},
      },
      'mail_account_delete input',
    )
  },
  validateOutput(value: unknown): asserts value is MailAccountDeleteOutput {
    assertSchema(
      value,
      {
        properties: {
          success: { title: 'Success', type: 'boolean' },
          user: { title: 'User', type: 'string' },
          status: { title: 'Status', type: 'string' },
          error: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Error' },
          temporary_password: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Temporary Password',
          },
          expires_at: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Expires At' },
        },
        required: ['success', 'user', 'status', 'error', 'temporary_password', 'expires_at'],
        title: 'CreationResult',
        type: 'object',
      },
      'mail_account_delete output',
    )
  },
}

export const operationOnboardingGet: Validators<OnboardingGetInput, OnboardingGetOutput> = {
  validateInput(value: unknown): asserts value is OnboardingGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'onboarding_get input',
    )
  },
  validateOutput(value: unknown): asserts value is OnboardingGetOutput {
    assertSchema(
      value,
      {
        properties: {
          has_mail_directory: { title: 'Has Mail Directory', type: 'boolean' },
          domains: { items: { type: 'string' }, title: 'Domains', type: 'array' },
          supplied_domain: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Supplied Domain',
          },
          account: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Account' },
          ready: { title: 'Ready', type: 'boolean' },
          backup_email: { title: 'Backup Email', type: 'string' },
        },
        required: [
          'has_mail_directory',
          'domains',
          'supplied_domain',
          'account',
          'ready',
          'backup_email',
        ],
        title: 'OnboardingOptions',
        type: 'object',
      },
      'onboarding_get output',
    )
  },
}

export const operationOnboardingPost: Validators<OnboardingPostInput, OnboardingPostOutput> = {
  validateInput(value: unknown): asserts value is OnboardingPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          address: { title: 'Address', type: 'string' },
          password: { title: 'Password', type: 'string' },
        },
        required: ['address', 'password'],
        additionalProperties: false,
        $defs: {},
      },
      'onboarding_post input',
    )
  },
  validateOutput(value: unknown): asserts value is OnboardingPostOutput {
    assertSchema(
      value,
      {
        properties: {
          success: { title: 'Success', type: 'boolean' },
          user: { title: 'User', type: 'string' },
          status: { title: 'Status', type: 'string' },
          error: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Error' },
          temporary_password: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Temporary Password',
          },
          expires_at: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Expires At' },
        },
        required: ['success', 'user', 'status', 'error', 'temporary_password', 'expires_at'],
        title: 'CreationResult',
        type: 'object',
      },
      'onboarding_post output',
    )
  },
}

export const operationSharedDrivesList: Validators<SharedDrivesListInput, SharedDrivesListOutput> =
  {
    validateInput(value: unknown): asserts value is SharedDrivesListInput {
      assertSchema(
        value,
        { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
        'shared_drives_list input',
      )
    },
    validateOutput(value: unknown): asserts value is SharedDrivesListOutput {
      assertSchema(
        value,
        {
          $defs: {
            SharedDrive: {
              properties: {
                id: { title: 'Id', type: 'string' },
                title: { title: 'Title', type: 'string' },
              },
              required: ['id', 'title'],
              title: 'SharedDrive',
              type: 'object',
            },
          },
          items: { $ref: '#/$defs/SharedDrive' },
          type: 'array',
        },
        'shared_drives_list output',
      )
    },
  }

export const operationUserTransferPreview: Validators<
  UserTransferPreviewInput,
  UserTransferPreviewOutput
> = {
  validateInput(value: unknown): asserts value is UserTransferPreviewInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          user: { title: 'User', type: 'string' },
          to_user: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'To User' },
          to_drive: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'To Drive' },
        },
        required: ['user', 'to_user', 'to_drive'],
        additionalProperties: false,
        $defs: {},
      },
      'user_transfer_preview input',
    )
  },
  validateOutput(value: unknown): asserts value is UserTransferPreviewOutput {
    assertSchema(
      value,
      {
        $defs: {
          DestinationCapacity: {
            properties: {
              stored_bytes: { title: 'Stored Bytes', type: 'integer' },
              mail_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Mail Bytes' },
              reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
              current_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Current Bytes',
              },
              projected_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Projected Bytes',
              },
              cap_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Cap Bytes' },
              buffer_bytes: { title: 'Buffer Bytes', type: 'integer' },
              effective_threshold_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Effective Threshold Bytes',
              },
              complete: { title: 'Complete', type: 'boolean' },
              blocker: {
                anyOf: [
                  { enum: ['personal_limit', 'unknown_usage', 'drive_limit'], type: 'string' },
                  { type: 'null' },
                ],
                title: 'Blocker',
              },
            },
            required: [
              'stored_bytes',
              'mail_bytes',
              'reserved_bytes',
              'current_bytes',
              'projected_bytes',
              'cap_bytes',
              'buffer_bytes',
              'effective_threshold_bytes',
              'complete',
              'blocker',
            ],
            title: 'DestinationCapacity',
            type: 'object',
          },
          InheritedGrant: {
            properties: {
              principal: { title: 'Principal', type: 'string' },
              role: { title: 'Role', type: 'integer' },
            },
            required: ['principal', 'role'],
            title: 'InheritedGrant',
            type: 'object',
          },
        },
        properties: {
          destination_capacity: { $ref: '#/$defs/DestinationCapacity' },
          source_root: { title: 'Source Root', type: 'string' },
          destination: { title: 'Destination', type: 'string' },
          destination_user: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Destination User',
          },
          folder_title: { title: 'Folder Title', type: 'string' },
          destination_title: { title: 'Destination Title', type: 'string' },
          bytes: { title: 'Bytes', type: 'integer' },
          item_count: { title: 'Item Count', type: 'integer' },
          fingerprint: { title: 'Fingerprint', type: 'string' },
          inherited_grants: {
            items: { $ref: '#/$defs/InheritedGrant' },
            title: 'Inherited Grants',
            type: 'array',
          },
        },
        required: [
          'destination_capacity',
          'source_root',
          'destination',
          'destination_user',
          'folder_title',
          'destination_title',
          'bytes',
          'item_count',
          'fingerprint',
          'inherited_grants',
        ],
        title: 'TransferPreview',
        type: 'object',
      },
      'user_transfer_preview output',
    )
  },
}

export const operationUserTransfer: Validators<UserTransferInput, UserTransferOutput> = {
  validateInput(value: unknown): asserts value is UserTransferInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          user: { title: 'User', type: 'string' },
          to_user: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'To User' },
          to_drive: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'To Drive' },
          fingerprint: { title: 'Fingerprint', type: 'string' },
          confirm_access: { title: 'Confirm Access', type: 'boolean' },
        },
        required: ['user', 'to_user', 'to_drive', 'fingerprint', 'confirm_access'],
        additionalProperties: false,
        $defs: {},
      },
      'user_transfer input',
    )
  },
  validateOutput(value: unknown): asserts value is UserTransferOutput {
    assertSchema(
      value,
      {
        $defs: {
          TransferItem: {
            properties: {
              node: { title: 'Node', type: 'string' },
              title: { title: 'Title', type: 'string' },
              success: { title: 'Success', type: 'boolean' },
              error: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Error' },
            },
            required: ['node', 'title', 'success', 'error'],
            title: 'TransferItem',
            type: 'object',
          },
        },
        properties: {
          results: { items: { $ref: '#/$defs/TransferItem' }, title: 'Results', type: 'array' },
          remaining: { title: 'Remaining', type: 'integer' },
          complete: { title: 'Complete', type: 'boolean' },
        },
        required: ['results', 'remaining', 'complete'],
        title: 'TransferResult',
        type: 'object',
      },
      'user_transfer output',
    )
  },
}

export const operationStorageGet: Validators<StorageGetInput, StorageGetOutput> = {
  validateInput(value: unknown): asserts value is StorageGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'storage_get input',
    )
  },
  validateOutput(value: unknown): asserts value is StorageGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          StorageRoot: {
            properties: {
              name: { title: 'Name', type: 'string' },
              user: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User' },
              kind: { title: 'Kind', type: 'string' },
              state: { title: 'State', type: 'string' },
              stored_bytes: { title: 'Stored Bytes', type: 'integer' },
              reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
              quota_bytes: { title: 'Quota Bytes', type: 'integer' },
              effective_quota_bytes: { title: 'Effective Quota Bytes', type: 'integer' },
            },
            required: [
              'name',
              'user',
              'kind',
              'state',
              'stored_bytes',
              'reserved_bytes',
              'quota_bytes',
              'effective_quota_bytes',
            ],
            title: 'StorageRoot',
            type: 'object',
          },
          StorageUser: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              enabled: { title: 'Enabled', type: 'boolean' },
              is_admin: { title: 'Is Admin', type: 'boolean' },
              drive_bytes: { title: 'Drive Bytes', type: 'integer' },
              reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
              mail_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Mail Bytes' },
              combined_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Combined Bytes',
              },
              cap_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Cap Bytes' },
              effective_cap_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Effective Cap Bytes',
              },
              mail_fetched_at: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Mail Fetched At',
              },
            },
            required: [
              'name',
              'email',
              'full_name',
              'user_image',
              'enabled',
              'is_admin',
              'drive_bytes',
              'reserved_bytes',
              'mail_bytes',
              'combined_bytes',
              'cap_bytes',
              'effective_cap_bytes',
              'mail_fetched_at',
            ],
            title: 'StorageUser',
            type: 'object',
          },
        },
        properties: {
          has_mail_directory: { title: 'Has Mail Directory', type: 'boolean' },
          has_combined_storage: { title: 'Has Combined Storage', type: 'boolean' },
          drive_bytes: { title: 'Drive Bytes', type: 'integer' },
          personal_drive_bytes: { title: 'Personal Drive Bytes', type: 'integer' },
          shared_drive_bytes: { title: 'Shared Drive Bytes', type: 'integer' },
          group_mail_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Group Mail Bytes',
          },
          pending_invitations: { title: 'Pending Invitations', type: 'integer' },
          reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
          mail_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Mail Bytes' },
          combined_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Combined Bytes',
          },
          allowance_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Allowance Bytes',
          },
          effective_allowance_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Effective Allowance Bytes',
          },
          stale: { title: 'Stale', type: 'boolean' },
          fetched_at: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Fetched At' },
          default_cap_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Default Cap Bytes',
          },
          users: { items: { $ref: '#/$defs/StorageUser' }, title: 'Users', type: 'array' },
          roots: { items: { $ref: '#/$defs/StorageRoot' }, title: 'Roots', type: 'array' },
        },
        required: [
          'has_mail_directory',
          'has_combined_storage',
          'drive_bytes',
          'personal_drive_bytes',
          'shared_drive_bytes',
          'group_mail_bytes',
          'pending_invitations',
          'reserved_bytes',
          'mail_bytes',
          'combined_bytes',
          'allowance_bytes',
          'effective_allowance_bytes',
          'stale',
          'fetched_at',
          'default_cap_bytes',
          'users',
          'roots',
        ],
        title: 'StorageReport',
        type: 'object',
      },
      'storage_get output',
    )
  },
}

export const operationStorageLimits: Validators<StorageLimitsInput, StorageLimitsOutput> = {
  validateInput(value: unknown): asserts value is StorageLimitsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          users: { items: { type: 'string' }, title: 'Users', type: 'array' },
          cap_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Cap Bytes' },
        },
        required: ['users', 'cap_bytes'],
        additionalProperties: false,
        $defs: {},
      },
      'storage_limits input',
    )
  },
  validateOutput(value: unknown): asserts value is StorageLimitsOutput {
    assertSchema(
      value,
      {
        $defs: {
          LimitResult: {
            properties: {
              user: { title: 'User', type: 'string' },
              success: { title: 'Success', type: 'boolean' },
              error: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Error' },
            },
            required: ['user', 'success', 'error'],
            title: 'LimitResult',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/LimitResult' },
        type: 'array',
      },
      'storage_limits output',
    )
  },
}

export const operationStorageDefault: Validators<StorageDefaultInput, StorageDefaultOutput> = {
  validateInput(value: unknown): asserts value is StorageDefaultInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          cap_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Cap Bytes' },
        },
        required: ['cap_bytes'],
        additionalProperties: false,
        $defs: {},
      },
      'storage_default input',
    )
  },
  validateOutput(value: unknown): asserts value is StorageDefaultOutput {
    assertSchema(
      value,
      {
        $defs: {
          StorageRoot: {
            properties: {
              name: { title: 'Name', type: 'string' },
              user: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User' },
              kind: { title: 'Kind', type: 'string' },
              state: { title: 'State', type: 'string' },
              stored_bytes: { title: 'Stored Bytes', type: 'integer' },
              reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
              quota_bytes: { title: 'Quota Bytes', type: 'integer' },
              effective_quota_bytes: { title: 'Effective Quota Bytes', type: 'integer' },
            },
            required: [
              'name',
              'user',
              'kind',
              'state',
              'stored_bytes',
              'reserved_bytes',
              'quota_bytes',
              'effective_quota_bytes',
            ],
            title: 'StorageRoot',
            type: 'object',
          },
          StorageUser: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              enabled: { title: 'Enabled', type: 'boolean' },
              is_admin: { title: 'Is Admin', type: 'boolean' },
              drive_bytes: { title: 'Drive Bytes', type: 'integer' },
              reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
              mail_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Mail Bytes' },
              combined_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Combined Bytes',
              },
              cap_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Cap Bytes' },
              effective_cap_bytes: {
                anyOf: [{ type: 'integer' }, { type: 'null' }],
                title: 'Effective Cap Bytes',
              },
              mail_fetched_at: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Mail Fetched At',
              },
            },
            required: [
              'name',
              'email',
              'full_name',
              'user_image',
              'enabled',
              'is_admin',
              'drive_bytes',
              'reserved_bytes',
              'mail_bytes',
              'combined_bytes',
              'cap_bytes',
              'effective_cap_bytes',
              'mail_fetched_at',
            ],
            title: 'StorageUser',
            type: 'object',
          },
        },
        properties: {
          has_mail_directory: { title: 'Has Mail Directory', type: 'boolean' },
          has_combined_storage: { title: 'Has Combined Storage', type: 'boolean' },
          drive_bytes: { title: 'Drive Bytes', type: 'integer' },
          personal_drive_bytes: { title: 'Personal Drive Bytes', type: 'integer' },
          shared_drive_bytes: { title: 'Shared Drive Bytes', type: 'integer' },
          group_mail_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Group Mail Bytes',
          },
          pending_invitations: { title: 'Pending Invitations', type: 'integer' },
          reserved_bytes: { title: 'Reserved Bytes', type: 'integer' },
          mail_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Mail Bytes' },
          combined_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Combined Bytes',
          },
          allowance_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Allowance Bytes',
          },
          effective_allowance_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Effective Allowance Bytes',
          },
          stale: { title: 'Stale', type: 'boolean' },
          fetched_at: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Fetched At' },
          default_cap_bytes: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Default Cap Bytes',
          },
          users: { items: { $ref: '#/$defs/StorageUser' }, title: 'Users', type: 'array' },
          roots: { items: { $ref: '#/$defs/StorageRoot' }, title: 'Roots', type: 'array' },
        },
        required: [
          'has_mail_directory',
          'has_combined_storage',
          'drive_bytes',
          'personal_drive_bytes',
          'shared_drive_bytes',
          'group_mail_bytes',
          'pending_invitations',
          'reserved_bytes',
          'mail_bytes',
          'combined_bytes',
          'allowance_bytes',
          'effective_allowance_bytes',
          'stale',
          'fetched_at',
          'default_cap_bytes',
          'users',
          'roots',
        ],
        title: 'StorageReport',
        type: 'object',
      },
      'storage_default output',
    )
  },
}

export const operationErrorsPost: Validators<ErrorsPostInput, ErrorsPostOutput> = {
  validateInput(value: unknown): asserts value is ErrorsPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          source: { enum: ['component', 'script', 'promise'], title: 'Source', type: 'string' },
          title: { title: 'Title', type: 'string' },
          stack: { title: 'Stack', type: 'string' },
          route: { title: 'Route', type: 'string' },
        },
        required: ['source', 'title', 'stack', 'route'],
        additionalProperties: false,
        $defs: {},
      },
      'errors_post input',
    )
  },
  validateOutput(value: unknown): asserts value is ErrorsPostOutput {
    assertSchema(value, { type: 'null' }, 'errors_post output')
  },
}

export const operationFrappeAccountGet: Validators<FrappeAccountGetInput, FrappeAccountGetOutput> =
  {
    validateInput(value: unknown): asserts value is FrappeAccountGetInput {
      assertSchema(
        value,
        { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
        'frappe_account_get input',
      )
    },
    validateOutput(value: unknown): asserts value is FrappeAccountGetOutput {
      assertSchema(
        value,
        {
          properties: {
            available: { title: 'Available', type: 'boolean' },
            site_url: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Site Url' },
            site_user: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Site User' },
          },
          required: ['available', 'site_url', 'site_user'],
          title: 'Status',
          type: 'object',
        },
        'frappe_account_get output',
      )
    },
  }

export const operationFrappeAccountConnect: Validators<
  FrappeAccountConnectInput,
  FrappeAccountConnectOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountConnectInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { return_to: { title: 'Return To', type: 'string' } },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'frappe_account_connect input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountConnectOutput {
    assertSchema(
      value,
      {
        properties: { authorize_url: { title: 'Authorize Url', type: 'string' } },
        required: ['authorize_url'],
        title: 'FrappeAccountConnect',
        type: 'object',
      },
      'frappe_account_connect output',
    )
  },
}

export const operationFrappeAccountDelete: Validators<
  FrappeAccountDeleteInput,
  FrappeAccountDeleteOutput
> = {
  validateInput(value: unknown): asserts value is FrappeAccountDeleteInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'frappe_account_delete input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeAccountDeleteOutput {
    assertSchema(
      value,
      {
        properties: { count: { title: 'Count', type: 'integer' } },
        required: ['count'],
        title: 'Disconnected',
        type: 'object',
      },
      'frappe_account_delete output',
    )
  },
}

export const operationAccountSessionsList: Validators<
  AccountSessionsListInput,
  AccountSessionsListOutput
> = {
  validateInput(value: unknown): asserts value is AccountSessionsListInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'account_sessions_list input',
    )
  },
  validateOutput(value: unknown): asserts value is AccountSessionsListOutput {
    assertSchema(
      value,
      {
        $defs: {
          SessionInfo: {
            properties: {
              sid: { title: 'Sid', type: 'string' },
              device: { title: 'Device', type: 'string' },
              device_type: {
                enum: ['desktop', 'mobile', 'tablet', 'unknown'],
                title: 'Device Type',
                type: 'string',
              },
              ip_address: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Ip Address' },
              last_active: { title: 'Last Active', type: 'string' },
              is_current: { title: 'Is Current', type: 'boolean' },
            },
            required: ['sid', 'device', 'device_type', 'ip_address', 'last_active', 'is_current'],
            title: 'SessionInfo',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/SessionInfo' },
        type: 'array',
      },
      'account_sessions_list output',
    )
  },
}

export const operationAccountSessionsRevoke: Validators<
  AccountSessionsRevokeInput,
  AccountSessionsRevokeOutput
> = {
  validateInput(value: unknown): asserts value is AccountSessionsRevokeInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          session_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Session Id' },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'account_sessions_revoke input',
    )
  },
  validateOutput(value: unknown): asserts value is AccountSessionsRevokeOutput {
    assertSchema(
      value,
      {
        properties: { count: { title: 'Count', type: 'integer' } },
        required: ['count'],
        title: 'CountOutput',
        type: 'object',
      },
      'account_sessions_revoke output',
    )
  },
}

export const operationSecurityLoginConfigGet: Validators<
  SecurityLoginConfigGetInput,
  SecurityLoginConfigGetOutput
> = {
  validateInput(value: unknown): asserts value is SecurityLoginConfigGetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'security_login_config_get input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityLoginConfigGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          SocialLoginProvider: {
            properties: {
              name: { title: 'Name', type: 'string' },
              provider_name: { title: 'Provider Name', type: 'string' },
              auth_url: { title: 'Auth Url', type: 'string' },
              icon: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Icon' },
            },
            required: ['name', 'provider_name', 'auth_url', 'icon'],
            title: 'SocialLoginProvider',
            type: 'object',
          },
        },
        properties: {
          workspace_name: { title: 'Workspace Name', type: 'string' },
          workspace_logo: { title: 'Workspace Logo', type: 'string' },
          password_login_enabled: { title: 'Password Login Enabled', type: 'boolean' },
          login_label: { title: 'Login Label', type: 'string' },
          email_link_enabled: { title: 'Email Link Enabled', type: 'boolean' },
          passkey_supported: { title: 'Passkey Supported', type: 'boolean' },
          rp_id: { title: 'Rp Id', type: 'string' },
          trusted_sign_in_url: { title: 'Trusted Sign In Url', type: 'string' },
          social_providers: {
            items: { $ref: '#/$defs/SocialLoginProvider' },
            title: 'Social Providers',
            type: 'array',
          },
        },
        required: [
          'workspace_name',
          'workspace_logo',
          'password_login_enabled',
          'login_label',
          'email_link_enabled',
          'passkey_supported',
          'rp_id',
          'trusted_sign_in_url',
          'social_providers',
        ],
        title: 'LoginConfig',
        type: 'object',
      },
      'security_login_config_get output',
    )
  },
}

export const operationSecurityLoginPassword: Validators<
  SecurityLoginPasswordInput,
  SecurityLoginPasswordOutput
> = {
  validateInput(value: unknown): asserts value is SecurityLoginPasswordInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          usr: { title: 'Usr', type: 'string' },
          pwd: { title: 'Pwd', type: 'string' },
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
        },
        required: ['usr', 'pwd'],
        additionalProperties: false,
        $defs: {},
      },
      'security_login_password input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityLoginPasswordOutput {
    assertSchema(
      value,
      {
        properties: {
          status: {
            enum: ['authenticated', 'mfa_required', 'password_expired'],
            title: 'Status',
            type: 'string',
          },
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
          challenge_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Challenge Id' },
          methods: {
            items: {
              enum: ['passkey', 'security_key', 'totp', 'recovery_code', 'sent_code'],
              type: 'string',
            },
            title: 'Methods',
            type: 'array',
          },
          recovery_codes_remaining: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Recovery Codes Remaining',
          },
          enrollment_required: { title: 'Enrollment Required', type: 'boolean' },
          grace_deadline: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Grace Deadline',
          },
        },
        required: [
          'status',
          'redirect_to',
          'challenge_id',
          'methods',
          'recovery_codes_remaining',
          'enrollment_required',
          'grace_deadline',
        ],
        title: 'LoginResult',
        type: 'object',
      },
      'security_login_password output',
    )
  },
}

export const operationSecurityLoginEmailLink: Validators<
  SecurityLoginEmailLinkInput,
  SecurityLoginEmailLinkOutput
> = {
  validateInput(value: unknown): asserts value is SecurityLoginEmailLinkInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          email: { title: 'Email', type: 'string' },
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
        },
        required: ['email'],
        additionalProperties: false,
        $defs: {},
      },
      'security_login_email_link input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityLoginEmailLinkOutput {
    assertSchema(
      value,
      {
        properties: { ok: { title: 'Ok', type: 'boolean' } },
        required: ['ok'],
        title: 'OkOutput',
        type: 'object',
      },
      'security_login_email_link output',
    )
  },
}

export const operationSecurityLoginVerifyCode: Validators<
  SecurityLoginVerifyCodeInput,
  SecurityLoginVerifyCodeOutput
> = {
  validateInput(value: unknown): asserts value is SecurityLoginVerifyCodeInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          code: { title: 'Code', type: 'string' },
          method: { enum: ['totp', 'recovery', 'sent_code'], title: 'Method', type: 'string' },
        },
        required: ['challenge_id', 'code', 'method'],
        additionalProperties: false,
        $defs: {},
      },
      'security_login_verify_code input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityLoginVerifyCodeOutput {
    assertSchema(
      value,
      {
        properties: {
          status: {
            enum: ['authenticated', 'mfa_required', 'password_expired'],
            title: 'Status',
            type: 'string',
          },
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
          challenge_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Challenge Id' },
          methods: {
            items: {
              enum: ['passkey', 'security_key', 'totp', 'recovery_code', 'sent_code'],
              type: 'string',
            },
            title: 'Methods',
            type: 'array',
          },
          recovery_codes_remaining: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Recovery Codes Remaining',
          },
          enrollment_required: { title: 'Enrollment Required', type: 'boolean' },
          grace_deadline: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Grace Deadline',
          },
        },
        required: [
          'status',
          'redirect_to',
          'challenge_id',
          'methods',
          'recovery_codes_remaining',
          'enrollment_required',
          'grace_deadline',
        ],
        title: 'LoginResult',
        type: 'object',
      },
      'security_login_verify_code output',
    )
  },
}

export const operationSecurityLoginWebauthnBegin: Validators<
  SecurityLoginWebauthnBeginInput,
  SecurityLoginWebauthnBeginOutput
> = {
  validateInput(value: unknown): asserts value is SecurityLoginWebauthnBeginInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          challenge_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Challenge Id' },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'security_login_webauthn_begin input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityLoginWebauthnBeginOutput {
    assertSchema(
      value,
      {
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          options: { additionalProperties: true, title: 'Options', type: 'object' },
        },
        required: ['challenge_id', 'options'],
        title: 'BeginWebAuthnResult',
        type: 'object',
      },
      'security_login_webauthn_begin output',
    )
  },
}

export const operationSecurityLoginWebauthnFinish: Validators<
  SecurityLoginWebauthnFinishInput,
  SecurityLoginWebauthnFinishOutput
> = {
  validateInput(value: unknown): asserts value is SecurityLoginWebauthnFinishInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          credential: { additionalProperties: true, title: 'Credential', type: 'object' },
          mfa: { title: 'Mfa', type: 'boolean' },
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
        },
        required: ['challenge_id', 'credential'],
        additionalProperties: false,
        $defs: {},
      },
      'security_login_webauthn_finish input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityLoginWebauthnFinishOutput {
    assertSchema(
      value,
      {
        properties: {
          status: {
            enum: ['authenticated', 'mfa_required', 'password_expired'],
            title: 'Status',
            type: 'string',
          },
          redirect_to: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Redirect To' },
          challenge_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Challenge Id' },
          methods: {
            items: {
              enum: ['passkey', 'security_key', 'totp', 'recovery_code', 'sent_code'],
              type: 'string',
            },
            title: 'Methods',
            type: 'array',
          },
          recovery_codes_remaining: {
            anyOf: [{ type: 'integer' }, { type: 'null' }],
            title: 'Recovery Codes Remaining',
          },
          enrollment_required: { title: 'Enrollment Required', type: 'boolean' },
          grace_deadline: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Grace Deadline',
          },
        },
        required: [
          'status',
          'redirect_to',
          'challenge_id',
          'methods',
          'recovery_codes_remaining',
          'enrollment_required',
          'grace_deadline',
        ],
        title: 'LoginResult',
        type: 'object',
      },
      'security_login_webauthn_finish output',
    )
  },
}

export const operationSecurityRecoveryStart: Validators<
  SecurityRecoveryStartInput,
  SecurityRecoveryStartOutput
> = {
  validateInput(value: unknown): asserts value is SecurityRecoveryStartInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          usr: { title: 'Usr', type: 'string' },
          pwd: { title: 'Pwd', type: 'string' },
          recovery_token: { title: 'Recovery Token', type: 'string' },
        },
        required: ['usr', 'pwd', 'recovery_token'],
        additionalProperties: false,
        $defs: {},
      },
      'security_recovery_start input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityRecoveryStartOutput {
    assertSchema(
      value,
      {
        properties: { redirect_to: { title: 'Redirect To', type: 'string' } },
        required: ['redirect_to'],
        title: 'RedirectOutput',
        type: 'object',
      },
      'security_recovery_start output',
    )
  },
}

export const operationSecurityStatusGet: Validators<
  SecurityStatusGetInput,
  SecurityStatusGetOutput
> = {
  validateInput(value: unknown): asserts value is SecurityStatusGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'security_status_get input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityStatusGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          CredentialSummary: {
            properties: {
              name: { title: 'Name', type: 'string' },
              label: { title: 'Label', type: 'string' },
              is_passkey: { title: 'Is Passkey', type: 'boolean' },
              user_verified: { title: 'User Verified', type: 'boolean' },
              created_at: { title: 'Created At', type: 'string' },
              last_used_at: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Last Used At',
              },
              transports: { items: { type: 'string' }, title: 'Transports', type: 'array' },
            },
            required: [
              'name',
              'label',
              'is_passkey',
              'user_verified',
              'created_at',
              'last_used_at',
              'transports',
            ],
            title: 'CredentialSummary',
            type: 'object',
          },
        },
        properties: {
          enrolled: { title: 'Enrolled', type: 'boolean' },
          policy: {
            enum: ['Optional', 'Admins only', 'Everyone'],
            title: 'Policy',
            type: 'string',
          },
          subject_to_policy: { title: 'Subject To Policy', type: 'boolean' },
          state: {
            enum: ['recovery_required', 'enrolled', 'overdue', 'in_grace', 'optional'],
            title: 'State',
            type: 'string',
          },
          grace_deadline: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Grace Deadline',
          },
          admin_recovery_required: { title: 'Admin Recovery Required', type: 'boolean' },
          has_fresh_proof: { title: 'Has Fresh Proof', type: 'boolean' },
          totp_enabled: { title: 'Totp Enabled', type: 'boolean' },
          frappe_totp_enabled: { title: 'Frappe Totp Enabled', type: 'boolean' },
          recovery_codes_remaining: { title: 'Recovery Codes Remaining', type: 'integer' },
          credentials: {
            items: { $ref: '#/$defs/CredentialSummary' },
            title: 'Credentials',
            type: 'array',
          },
          passkey_supported: { title: 'Passkey Supported', type: 'boolean' },
          rp_id: { title: 'Rp Id', type: 'string' },
          trusted_sign_in_url: { title: 'Trusted Sign In Url', type: 'string' },
        },
        required: [
          'enrolled',
          'policy',
          'subject_to_policy',
          'state',
          'grace_deadline',
          'admin_recovery_required',
          'has_fresh_proof',
          'totp_enabled',
          'frappe_totp_enabled',
          'recovery_codes_remaining',
          'credentials',
          'passkey_supported',
          'rp_id',
          'trusted_sign_in_url',
        ],
        title: 'AccountSecurityStatus',
        type: 'object',
      },
      'security_status_get output',
    )
  },
}

export const operationSecurityReauthWebauthnBegin: Validators<
  SecurityReauthWebauthnBeginInput,
  SecurityReauthWebauthnBeginOutput
> = {
  validateInput(value: unknown): asserts value is SecurityReauthWebauthnBeginInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { after_password: { title: 'After Password', type: 'boolean' } },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'security_reauth_webauthn_begin input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityReauthWebauthnBeginOutput {
    assertSchema(
      value,
      {
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          options: { additionalProperties: true, title: 'Options', type: 'object' },
        },
        required: ['challenge_id', 'options'],
        title: 'BeginWebAuthnResult',
        type: 'object',
      },
      'security_reauth_webauthn_begin output',
    )
  },
}

export const operationSecurityReauthVerify: Validators<
  SecurityReauthVerifyInput,
  SecurityReauthVerifyOutput
> = {
  validateInput(value: unknown): asserts value is SecurityReauthVerifyInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          method: { enum: ['password', 'webauthn'], title: 'Method', type: 'string' },
          password: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Password' },
          totp_code: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Totp Code' },
          recovery_code: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Recovery Code' },
          challenge_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Challenge Id' },
          credential: {
            anyOf: [{ additionalProperties: true, type: 'object' }, { type: 'null' }],
            title: 'Credential',
          },
        },
        required: ['method'],
        additionalProperties: false,
        $defs: {},
      },
      'security_reauth_verify input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityReauthVerifyOutput {
    assertSchema(
      value,
      {
        properties: { ok: { title: 'Ok', type: 'boolean' } },
        required: ['ok'],
        title: 'OkOutput',
        type: 'object',
      },
      'security_reauth_verify output',
    )
  },
}

export const operationSecurityWebauthnRegisterBegin: Validators<
  SecurityWebauthnRegisterBeginInput,
  SecurityWebauthnRegisterBeginOutput
> = {
  validateInput(value: unknown): asserts value is SecurityWebauthnRegisterBeginInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { mode: { enum: ['passkey', 'security_key'], title: 'Mode', type: 'string' } },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'security_webauthn_register_begin input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityWebauthnRegisterBeginOutput {
    assertSchema(
      value,
      {
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          options: { additionalProperties: true, title: 'Options', type: 'object' },
        },
        required: ['challenge_id', 'options'],
        title: 'BeginWebAuthnResult',
        type: 'object',
      },
      'security_webauthn_register_begin output',
    )
  },
}

export const operationSecurityWebauthnRegisterFinish: Validators<
  SecurityWebauthnRegisterFinishInput,
  SecurityWebauthnRegisterFinishOutput
> = {
  validateInput(value: unknown): asserts value is SecurityWebauthnRegisterFinishInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          credential: { additionalProperties: true, title: 'Credential', type: 'object' },
          label: { title: 'Label', type: 'string' },
        },
        required: ['challenge_id', 'credential'],
        additionalProperties: false,
        $defs: {},
      },
      'security_webauthn_register_finish input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityWebauthnRegisterFinishOutput {
    assertSchema(
      value,
      {
        $defs: {
          CredentialSummary: {
            properties: {
              name: { title: 'Name', type: 'string' },
              label: { title: 'Label', type: 'string' },
              is_passkey: { title: 'Is Passkey', type: 'boolean' },
              user_verified: { title: 'User Verified', type: 'boolean' },
              created_at: { title: 'Created At', type: 'string' },
              last_used_at: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Last Used At',
              },
              transports: { items: { type: 'string' }, title: 'Transports', type: 'array' },
            },
            required: [
              'name',
              'label',
              'is_passkey',
              'user_verified',
              'created_at',
              'last_used_at',
              'transports',
            ],
            title: 'CredentialSummary',
            type: 'object',
          },
        },
        properties: {
          credential: { $ref: '#/$defs/CredentialSummary' },
          recovery_codes: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            title: 'Recovery Codes',
          },
        },
        required: ['credential', 'recovery_codes'],
        title: 'FinishRegisterResult',
        type: 'object',
      },
      'security_webauthn_register_finish output',
    )
  },
}

export const operationSecurityCredentialRename: Validators<
  SecurityCredentialRenameInput,
  SecurityCredentialRenameOutput
> = {
  validateInput(value: unknown): asserts value is SecurityCredentialRenameInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { label: { title: 'Label', type: 'string' }, credential: { type: 'string' } },
        required: ['label', 'credential'],
        additionalProperties: false,
        $defs: {},
      },
      'security_credential_rename input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityCredentialRenameOutput {
    assertSchema(
      value,
      {
        properties: { ok: { title: 'Ok', type: 'boolean' } },
        required: ['ok'],
        title: 'OkOutput',
        type: 'object',
      },
      'security_credential_rename output',
    )
  },
}

export const operationSecurityFactorRemove: Validators<
  SecurityFactorRemoveInput,
  SecurityFactorRemoveOutput
> = {
  validateInput(value: unknown): asserts value is SecurityFactorRemoveInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          kind: { enum: ['credential', 'totp', 'all'], title: 'Kind', type: 'string' },
          credential: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Credential' },
        },
        required: ['kind'],
        additionalProperties: false,
        $defs: {},
      },
      'security_factor_remove input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityFactorRemoveOutput {
    assertSchema(
      value,
      {
        properties: { ok: { title: 'Ok', type: 'boolean' } },
        required: ['ok'],
        title: 'OkOutput',
        type: 'object',
      },
      'security_factor_remove output',
    )
  },
}

export const operationSecurityTotpBegin: Validators<
  SecurityTotpBeginInput,
  SecurityTotpBeginOutput
> = {
  validateInput(value: unknown): asserts value is SecurityTotpBeginInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'security_totp_begin input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityTotpBeginOutput {
    assertSchema(
      value,
      {
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          secret: { title: 'Secret', type: 'string' },
          otpauth_uri: { title: 'Otpauth Uri', type: 'string' },
          qr_svg_data_uri: { title: 'Qr Svg Data Uri', type: 'string' },
        },
        required: ['challenge_id', 'secret', 'otpauth_uri', 'qr_svg_data_uri'],
        title: 'TotpSetupChallenge',
        type: 'object',
      },
      'security_totp_begin output',
    )
  },
}

export const operationSecurityTotpConfirm: Validators<
  SecurityTotpConfirmInput,
  SecurityTotpConfirmOutput
> = {
  validateInput(value: unknown): asserts value is SecurityTotpConfirmInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          challenge_id: { title: 'Challenge Id', type: 'string' },
          code: { title: 'Code', type: 'string' },
        },
        required: ['challenge_id', 'code'],
        additionalProperties: false,
        $defs: {},
      },
      'security_totp_confirm input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityTotpConfirmOutput {
    assertSchema(
      value,
      {
        properties: {
          totp_enabled: { title: 'Totp Enabled', type: 'boolean' },
          recovery_codes: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            title: 'Recovery Codes',
          },
        },
        required: ['totp_enabled', 'recovery_codes'],
        title: 'TotpConfirmResult',
        type: 'object',
      },
      'security_totp_confirm output',
    )
  },
}

export const operationSecurityRecoveryCodesRegenerate: Validators<
  SecurityRecoveryCodesRegenerateInput,
  SecurityRecoveryCodesRegenerateOutput
> = {
  validateInput(value: unknown): asserts value is SecurityRecoveryCodesRegenerateInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'security_recovery_codes_regenerate input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityRecoveryCodesRegenerateOutput {
    assertSchema(
      value,
      {
        properties: {
          recovery_codes: { items: { type: 'string' }, title: 'Recovery Codes', type: 'array' },
        },
        required: ['recovery_codes'],
        title: 'RecoveryCodesOutput',
        type: 'object',
      },
      'security_recovery_codes_regenerate output',
    )
  },
}

export const operationSecurityAdminPolicyGet: Validators<
  SecurityAdminPolicyGetInput,
  SecurityAdminPolicyGetOutput
> = {
  validateInput(value: unknown): asserts value is SecurityAdminPolicyGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'security_admin_policy_get input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityAdminPolicyGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          AdminUserSecurityRow: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
              is_admin: { title: 'Is Admin', type: 'boolean' },
              enabled: { title: 'Enabled', type: 'boolean' },
              state: {
                enum: ['recovery_required', 'enrolled', 'overdue', 'in_grace', 'optional'],
                title: 'State',
                type: 'string',
              },
              enrolled_methods_count: { title: 'Enrolled Methods Count', type: 'integer' },
              grace_deadline: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Grace Deadline',
              },
              grace_days_used: { title: 'Grace Days Used', type: 'integer' },
              covered_by_frappe_2fa: { title: 'Covered By Frappe 2Fa', type: 'boolean' },
            },
            required: [
              'name',
              'email',
              'full_name',
              'is_admin',
              'enabled',
              'state',
              'enrolled_methods_count',
              'grace_deadline',
              'grace_days_used',
              'covered_by_frappe_2fa',
            ],
            title: 'AdminUserSecurityRow',
            type: 'object',
          },
        },
        properties: {
          policy: {
            enum: ['Optional', 'Admins only', 'Everyone'],
            title: 'Policy',
            type: 'string',
          },
          grace_days: { title: 'Grace Days', type: 'integer' },
          rp_id: { title: 'Rp Id', type: 'string' },
          allowed_origins: { items: { type: 'string' }, title: 'Allowed Origins', type: 'array' },
          trusted_sign_in_url: { title: 'Trusted Sign In Url', type: 'string' },
          actor_can_enforce: { title: 'Actor Can Enforce', type: 'boolean' },
          users: { items: { $ref: '#/$defs/AdminUserSecurityRow' }, title: 'Users', type: 'array' },
        },
        required: [
          'policy',
          'grace_days',
          'rp_id',
          'allowed_origins',
          'trusted_sign_in_url',
          'actor_can_enforce',
          'users',
        ],
        title: 'AdminPolicyOverview',
        type: 'object',
      },
      'security_admin_policy_get output',
    )
  },
}

export const operationSecurityAdminPolicyPatch: Validators<
  SecurityAdminPolicyPatchInput,
  SecurityAdminPolicyPatchOutput
> = {
  validateInput(value: unknown): asserts value is SecurityAdminPolicyPatchInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          policy: {
            enum: ['Optional', 'Admins only', 'Everyone'],
            title: 'Policy',
            type: 'string',
          },
          grace_days: { title: 'Grace Days', type: 'integer' },
          rp_id: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Rp Id' },
          allowed_origins: {
            anyOf: [{ items: { type: 'string' }, type: 'array' }, { type: 'null' }],
            title: 'Allowed Origins',
          },
        },
        required: ['policy', 'grace_days'],
        additionalProperties: false,
        $defs: {},
      },
      'security_admin_policy_patch input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityAdminPolicyPatchOutput {
    assertSchema(
      value,
      {
        properties: { ok: { title: 'Ok', type: 'boolean' } },
        required: ['ok'],
        title: 'OkOutput',
        type: 'object',
      },
      'security_admin_policy_patch output',
    )
  },
}

export const operationSecurityAdminUserReset: Validators<
  SecurityAdminUserResetInput,
  SecurityAdminUserResetOutput
> = {
  validateInput(value: unknown): asserts value is SecurityAdminUserResetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { reason: { title: 'Reason', type: 'string' }, user: { type: 'string' } },
        required: ['reason', 'user'],
        additionalProperties: false,
        $defs: {},
      },
      'security_admin_user_reset input',
    )
  },
  validateOutput(value: unknown): asserts value is SecurityAdminUserResetOutput {
    assertSchema(
      value,
      {
        properties: {
          user: { title: 'User', type: 'string' },
          recovery_token: { title: 'Recovery Token', type: 'string' },
          expires_at: { title: 'Expires At', type: 'string' },
        },
        required: ['user', 'recovery_token', 'expires_at'],
        title: 'AdminResetResult',
        type: 'object',
      },
      'security_admin_user_reset output',
    )
  },
}

export const operationGetPreferences: Validators<GetPreferencesInput, GetPreferencesOutput> = {
  validateInput(value: unknown): asserts value is GetPreferencesInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'get_preferences input',
    )
  },
  validateOutput(value: unknown): asserts value is GetPreferencesOutput {
    assertSchema(
      value,
      {
        properties: {
          name: { title: 'Name', type: 'string' },
          email: { title: 'Email', type: 'string' },
          first_name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'First Name' },
          last_name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Last Name' },
          user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
          language: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Language' },
          time_zone: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Time Zone' },
          desk_theme: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Desk Theme' },
        },
        required: [
          'name',
          'email',
          'first_name',
          'last_name',
          'user_image',
          'language',
          'time_zone',
          'desk_theme',
        ],
        title: 'Preferences',
        type: 'object',
      },
      'get_preferences output',
    )
  },
}

export const operationUpdatePreferences: Validators<
  UpdatePreferencesInput,
  UpdatePreferencesOutput
> = {
  validateInput(value: unknown): asserts value is UpdatePreferencesInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          first_name: { title: 'First Name', type: 'string' },
          last_name: { title: 'Last Name', type: 'string' },
          user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
          language: { title: 'Language', type: 'string' },
          time_zone: { title: 'Time Zone', type: 'string' },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'update_preferences input',
    )
  },
  validateOutput(value: unknown): asserts value is UpdatePreferencesOutput {
    assertSchema(
      value,
      {
        properties: {
          name: { title: 'Name', type: 'string' },
          email: { title: 'Email', type: 'string' },
          first_name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'First Name' },
          last_name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Last Name' },
          user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
          language: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Language' },
          time_zone: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Time Zone' },
          desk_theme: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Desk Theme' },
        },
        required: [
          'name',
          'email',
          'first_name',
          'last_name',
          'user_image',
          'language',
          'time_zone',
          'desk_theme',
        ],
        title: 'Preferences',
        type: 'object',
      },
      'update_preferences output',
    )
  },
}

export const operationLanguages: Validators<LanguagesInput, LanguagesOutput> = {
  validateInput(value: unknown): asserts value is LanguagesInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'languages input',
    )
  },
  validateOutput(value: unknown): asserts value is LanguagesOutput {
    assertSchema(
      value,
      {
        $defs: {
          Language: {
            properties: {
              name: { title: 'Name', type: 'string' },
              language_name: { title: 'Language Name', type: 'string' },
            },
            required: ['name', 'language_name'],
            title: 'Language',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/Language' },
        type: 'array',
      },
      'languages output',
    )
  },
}

export const operationAccountGet: Validators<AccountGetInput, AccountGetOutput> = {
  validateInput(value: unknown): asserts value is AccountGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'account_get input',
    )
  },
  validateOutput(value: unknown): asserts value is AccountGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          Account: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
              avatar: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Avatar' },
              time_zone: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Time Zone' },
              roles: { $ref: '#/$defs/AccountRoles' },
              is_jmap_configured: { title: 'Is Jmap Configured', type: 'boolean' },
              is_mail_server_configured: { title: 'Is Mail Server Configured', type: 'boolean' },
              is_mail_directory_configured: {
                title: 'Is Mail Directory Configured',
                type: 'boolean',
              },
              must_change_password: { title: 'Must Change Password', type: 'boolean' },
              security_enrollment_required: {
                title: 'Security Enrollment Required',
                type: 'boolean',
              },
              security_grace_deadline: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Security Grace Deadline',
              },
              setup_required: { title: 'Setup Required', type: 'boolean' },
              needs_welcome: { title: 'Needs Welcome', type: 'boolean' },
              get_started_hidden: { title: 'Get Started Hidden', type: 'boolean' },
              frappe_account: { title: 'Frappe Account', type: 'boolean' },
            },
            required: [
              'name',
              'email',
              'full_name',
              'avatar',
              'time_zone',
              'roles',
              'is_jmap_configured',
              'is_mail_server_configured',
              'is_mail_directory_configured',
              'must_change_password',
              'security_enrollment_required',
              'security_grace_deadline',
              'setup_required',
              'needs_welcome',
              'get_started_hidden',
              'frappe_account',
            ],
            title: 'Account',
            type: 'object',
          },
          AccountRoles: {
            properties: {
              system_manager: { title: 'System Manager', type: 'boolean' },
              suite_admin: { title: 'Suite Admin', type: 'boolean' },
              suite_guest: { title: 'Suite Guest', type: 'boolean' },
            },
            required: ['system_manager', 'suite_admin', 'suite_guest'],
            title: 'AccountRoles',
            type: 'object',
          },
        },
        anyOf: [{ $ref: '#/$defs/Account' }, { type: 'null' }],
      },
      'account_get output',
    )
  },
}

export const operationAccountPatch: Validators<AccountPatchInput, AccountPatchOutput> = {
  validateInput(value: unknown): asserts value is AccountPatchInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          welcomed: { const: true, title: 'Welcomed', type: 'boolean' },
          get_started_hidden: { title: 'Get Started Hidden', type: 'boolean' },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'account_patch input',
    )
  },
  validateOutput(value: unknown): asserts value is AccountPatchOutput {
    assertSchema(
      value,
      {
        $defs: {
          AccountRoles: {
            properties: {
              system_manager: { title: 'System Manager', type: 'boolean' },
              suite_admin: { title: 'Suite Admin', type: 'boolean' },
              suite_guest: { title: 'Suite Guest', type: 'boolean' },
            },
            required: ['system_manager', 'suite_admin', 'suite_guest'],
            title: 'AccountRoles',
            type: 'object',
          },
        },
        properties: {
          name: { title: 'Name', type: 'string' },
          email: { title: 'Email', type: 'string' },
          full_name: { title: 'Full Name', type: 'string' },
          avatar: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Avatar' },
          time_zone: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Time Zone' },
          roles: { $ref: '#/$defs/AccountRoles' },
          is_jmap_configured: { title: 'Is Jmap Configured', type: 'boolean' },
          is_mail_server_configured: { title: 'Is Mail Server Configured', type: 'boolean' },
          is_mail_directory_configured: { title: 'Is Mail Directory Configured', type: 'boolean' },
          must_change_password: { title: 'Must Change Password', type: 'boolean' },
          security_enrollment_required: { title: 'Security Enrollment Required', type: 'boolean' },
          security_grace_deadline: {
            anyOf: [{ type: 'string' }, { type: 'null' }],
            title: 'Security Grace Deadline',
          },
          setup_required: { title: 'Setup Required', type: 'boolean' },
          needs_welcome: { title: 'Needs Welcome', type: 'boolean' },
          get_started_hidden: { title: 'Get Started Hidden', type: 'boolean' },
          frappe_account: { title: 'Frappe Account', type: 'boolean' },
        },
        required: [
          'name',
          'email',
          'full_name',
          'avatar',
          'time_zone',
          'roles',
          'is_jmap_configured',
          'is_mail_server_configured',
          'is_mail_directory_configured',
          'must_change_password',
          'security_enrollment_required',
          'security_grace_deadline',
          'setup_required',
          'needs_welcome',
          'get_started_hidden',
          'frappe_account',
        ],
        title: 'Account',
        type: 'object',
      },
      'account_patch output',
    )
  },
}

export const operationSiteGet: Validators<SiteGetInput, SiteGetOutput> = {
  validateInput(value: unknown): asserts value is SiteGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'site_get input',
    )
  },
  validateOutput(value: unknown): asserts value is SiteGetOutput {
    assertSchema(
      value,
      {
        properties: {
          is_onboarded: { title: 'Is Onboarded', type: 'boolean' },
          can_onboard: { title: 'Can Onboard', type: 'boolean' },
          workspace_name: { title: 'Workspace Name', type: 'string' },
          workspace_logo: { title: 'Workspace Logo', type: 'string' },
          allow_public_links: { title: 'Allow Public Links', type: 'boolean' },
          first_day_of_the_week: {
            enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
            title: 'First Day Of The Week',
            type: 'string',
          },
        },
        required: [
          'is_onboarded',
          'can_onboard',
          'workspace_name',
          'workspace_logo',
          'allow_public_links',
          'first_day_of_the_week',
        ],
        title: 'Site',
        type: 'object',
      },
      'site_get output',
    )
  },
}

export const operationWorkspaceGet: Validators<WorkspaceGetInput, WorkspaceGetOutput> = {
  validateInput(value: unknown): asserts value is WorkspaceGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'workspace_get input',
    )
  },
  validateOutput(value: unknown): asserts value is WorkspaceGetOutput {
    assertSchema(
      value,
      {
        properties: {
          workspace_name: { title: 'Workspace Name', type: 'string' },
          workspace_logo: { title: 'Workspace Logo', type: 'string' },
        },
        required: ['workspace_name', 'workspace_logo'],
        title: 'Workspace',
        type: 'object',
      },
      'workspace_get output',
    )
  },
}

export const operationSitePatchCompleteOnboarding: Validators<
  SitePatchCompleteOnboardingInput,
  SitePatchCompleteOnboardingOutput
> = {
  validateInput(value: unknown): asserts value is SitePatchCompleteOnboardingInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          is_onboarded: { const: true, title: 'Is Onboarded', type: 'boolean' },
          timezone: { title: 'Timezone', type: 'string' },
        },
        required: ['is_onboarded'],
        additionalProperties: false,
        $defs: {},
      },
      'site_patch.complete_onboarding input',
    )
  },
  validateOutput(value: unknown): asserts value is SitePatchCompleteOnboardingOutput {
    assertSchema(
      value,
      {
        properties: {
          is_onboarded: { title: 'Is Onboarded', type: 'boolean' },
          can_onboard: { title: 'Can Onboard', type: 'boolean' },
          workspace_name: { title: 'Workspace Name', type: 'string' },
          workspace_logo: { title: 'Workspace Logo', type: 'string' },
          allow_public_links: { title: 'Allow Public Links', type: 'boolean' },
          first_day_of_the_week: {
            enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
            title: 'First Day Of The Week',
            type: 'string',
          },
        },
        required: [
          'is_onboarded',
          'can_onboard',
          'workspace_name',
          'workspace_logo',
          'allow_public_links',
          'first_day_of_the_week',
        ],
        title: 'Site',
        type: 'object',
      },
      'site_patch.complete_onboarding output',
    )
  },
}

export const operationSitePatchUpdateSiteSettings: Validators<
  SitePatchUpdateSiteSettingsInput,
  SitePatchUpdateSiteSettingsOutput
> = {
  validateInput(value: unknown): asserts value is SitePatchUpdateSiteSettingsInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          workspace_name: { title: 'Workspace Name', type: 'string' },
          workspace_logo: { title: 'Workspace Logo', type: 'string' },
          allow_public_links: { title: 'Allow Public Links', type: 'boolean' },
          first_day_of_the_week: {
            enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
            title: 'First Day Of The Week',
            type: 'string',
          },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'site_patch.update_site_settings input',
    )
  },
  validateOutput(value: unknown): asserts value is SitePatchUpdateSiteSettingsOutput {
    assertSchema(
      value,
      {
        properties: {
          is_onboarded: { title: 'Is Onboarded', type: 'boolean' },
          can_onboard: { title: 'Can Onboard', type: 'boolean' },
          workspace_name: { title: 'Workspace Name', type: 'string' },
          workspace_logo: { title: 'Workspace Logo', type: 'string' },
          allow_public_links: { title: 'Allow Public Links', type: 'boolean' },
          first_day_of_the_week: {
            enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
            title: 'First Day Of The Week',
            type: 'string',
          },
        },
        required: [
          'is_onboarded',
          'can_onboard',
          'workspace_name',
          'workspace_logo',
          'allow_public_links',
          'first_day_of_the_week',
        ],
        title: 'Site',
        type: 'object',
      },
      'site_patch.update_site_settings output',
    )
  },
}

export const operationUsersGet: Validators<UsersGetInput, UsersGetOutput> = {
  validateInput(value: unknown): asserts value is UsersGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'users_get input',
    )
  },
  validateOutput(value: unknown): asserts value is UsersGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          User: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              is_admin: { title: 'Is Admin', type: 'boolean' },
              is_guest: { title: 'Is Guest', type: 'boolean' },
              enabled: { title: 'Enabled', type: 'boolean' },
              account: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Account' },
              setup_status: { title: 'Setup Status', type: 'string' },
              must_change_password: { title: 'Must Change Password', type: 'boolean' },
            },
            required: [
              'name',
              'email',
              'full_name',
              'user_image',
              'is_admin',
              'is_guest',
              'enabled',
              'account',
              'setup_status',
              'must_change_password',
            ],
            title: 'User',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/User' },
        type: 'array',
      },
      'users_get output',
    )
  },
}

export const operationInvitationsGet: Validators<InvitationsGetInput, InvitationsGetOutput> = {
  validateInput(value: unknown): asserts value is InvitationsGetInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'invitations_get input',
    )
  },
  validateOutput(value: unknown): asserts value is InvitationsGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          Invitation: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              creation: { title: 'Creation', type: 'string' },
              invited_by: { title: 'Invited By', type: 'string' },
              invited_by_name: {
                anyOf: [{ type: 'string' }, { type: 'null' }],
                title: 'Invited By Name',
              },
            },
            required: ['name', 'email', 'creation', 'invited_by', 'invited_by_name'],
            title: 'Invitation',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/Invitation' },
        type: 'array',
      },
      'invitations_get output',
    )
  },
}

export const operationUsersPatch: Validators<UsersPatchInput, UsersPatchOutput> = {
  validateInput(value: unknown): asserts value is UsersPatchInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          user: { title: 'User', type: 'string' },
          is_admin: { title: 'Is Admin', type: 'boolean' },
          is_guest: { title: 'Is Guest', type: 'boolean' },
          enabled: { title: 'Enabled', type: 'boolean' },
          full_name: { title: 'Full Name', type: 'string' },
        },
        required: ['user'],
        additionalProperties: false,
        $defs: {},
      },
      'users_patch input',
    )
  },
  validateOutput(value: unknown): asserts value is UsersPatchOutput {
    assertSchema(
      value,
      {
        $defs: {
          User: {
            properties: {
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { title: 'Full Name', type: 'string' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              is_admin: { title: 'Is Admin', type: 'boolean' },
              is_guest: { title: 'Is Guest', type: 'boolean' },
              enabled: { title: 'Enabled', type: 'boolean' },
              account: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Account' },
              setup_status: { title: 'Setup Status', type: 'string' },
              must_change_password: { title: 'Must Change Password', type: 'boolean' },
            },
            required: [
              'name',
              'email',
              'full_name',
              'user_image',
              'is_admin',
              'is_guest',
              'enabled',
              'account',
              'setup_status',
              'must_change_password',
            ],
            title: 'User',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/User' },
        type: 'array',
      },
      'users_patch output',
    )
  },
}

export const operationInvitationsPost: Validators<InvitationsPostInput, InvitationsPostOutput> = {
  validateInput(value: unknown): asserts value is InvitationsPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          emails: { title: 'Emails', type: 'string' },
          guest: { title: 'Guest', type: 'boolean' },
          drive_bytes: { anyOf: [{ type: 'integer' }, { type: 'null' }], title: 'Drive Bytes' },
        },
        required: ['emails'],
        additionalProperties: false,
        $defs: {},
      },
      'invitations_post input',
    )
  },
  validateOutput(value: unknown): asserts value is InvitationsPostOutput {
    assertSchema(
      value,
      {
        properties: {
          disabled_user_emails: {
            items: { type: 'string' },
            title: 'Disabled User Emails',
            type: 'array',
          },
          accepted_invite_emails: {
            items: { type: 'string' },
            title: 'Accepted Invite Emails',
            type: 'array',
          },
          pending_invite_emails: {
            items: { type: 'string' },
            title: 'Pending Invite Emails',
            type: 'array',
          },
          invited_emails: { items: { type: 'string' }, title: 'Invited Emails', type: 'array' },
        },
        required: [
          'disabled_user_emails',
          'accepted_invite_emails',
          'pending_invite_emails',
          'invited_emails',
        ],
        title: 'InvitationResult',
        type: 'object',
      },
      'invitations_post output',
    )
  },
}

export const operationSignupPost: Validators<SignupPostInput, SignupPostOutput> = {
  validateInput(value: unknown): asserts value is SignupPostInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { email: { title: 'Email', type: 'string' } },
        required: ['email'],
        additionalProperties: false,
        $defs: {},
      },
      'signup_post input',
    )
  },
  validateOutput(value: unknown): asserts value is SignupPostOutput {
    assertSchema(value, { type: 'null' }, 'signup_post output')
  },
}

export const operationPeopleGet: Validators<PeopleGetInput, PeopleGetOutput> = {
  validateInput(value: unknown): asserts value is PeopleGetInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          q: { title: 'Q', type: 'string' },
          cursor: { title: 'Cursor', type: 'string' },
          node: { title: 'Node', type: 'string' },
        },
        required: [],
        additionalProperties: false,
        $defs: {},
      },
      'people_get input',
    )
  },
  validateOutput(value: unknown): asserts value is PeopleGetOutput {
    assertSchema(
      value,
      {
        $defs: {
          PersonGroup: {
            properties: {
              kind: { const: 'group', title: 'Kind', type: 'string' },
              name: { title: 'Name', type: 'string' },
              member_count: { title: 'Member Count', type: 'integer' },
            },
            required: ['kind', 'name', 'member_count'],
            title: 'PersonGroup',
            type: 'object',
          },
          PersonUser: {
            properties: {
              kind: { const: 'user', title: 'Kind', type: 'string' },
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Full Name' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              is_guest: { title: 'Is Guest', type: 'boolean' },
              has_access: { title: 'Has Access', type: 'boolean' },
              is_blocked: { title: 'Is Blocked', type: 'boolean' },
            },
            required: ['kind', 'name', 'email', 'full_name', 'user_image', 'is_guest'],
            title: 'PersonUser',
            type: 'object',
          },
        },
        properties: {
          rows: {
            items: { anyOf: [{ $ref: '#/$defs/PersonUser' }, { $ref: '#/$defs/PersonGroup' }] },
            title: 'Rows',
            type: 'array',
          },
          next_cursor: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Next Cursor' },
        },
        required: ['rows', 'next_cursor'],
        title: 'PeoplePage',
        type: 'object',
      },
      'people_get output',
    )
  },
}

export const operationPeopleLookup: Validators<PeopleLookupInput, PeopleLookupOutput> = {
  validateInput(value: unknown): asserts value is PeopleLookupInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          node: { title: 'Node', type: 'string' },
          users: { items: { type: 'string' }, title: 'Users', type: 'array' },
        },
        required: ['node', 'users'],
        additionalProperties: false,
        $defs: {},
      },
      'people_lookup input',
    )
  },
  validateOutput(value: unknown): asserts value is PeopleLookupOutput {
    assertSchema(
      value,
      {
        $defs: {
          PersonUser: {
            properties: {
              kind: { const: 'user', title: 'Kind', type: 'string' },
              name: { title: 'Name', type: 'string' },
              email: { title: 'Email', type: 'string' },
              full_name: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'Full Name' },
              user_image: { anyOf: [{ type: 'string' }, { type: 'null' }], title: 'User Image' },
              is_guest: { title: 'Is Guest', type: 'boolean' },
              has_access: { title: 'Has Access', type: 'boolean' },
              is_blocked: { title: 'Is Blocked', type: 'boolean' },
            },
            required: ['kind', 'name', 'email', 'full_name', 'user_image', 'is_guest'],
            title: 'PersonUser',
            type: 'object',
          },
        },
        items: { $ref: '#/$defs/PersonUser' },
        type: 'array',
      },
      'people_lookup output',
    )
  },
}

export const operationFrappeLogin: Validators<FrappeLoginInput, FrappeLoginOutput> = {
  validateInput(value: unknown): asserts value is FrappeLoginInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          usr: { title: 'Usr', type: 'string' },
          pwd: { title: 'Pwd', type: 'string' },
        },
        required: ['usr', 'pwd'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe.login input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeLoginOutput {
    assertSchema(value, {}, 'frappe.login output')
  },
}

export const operationFrappeLogout: Validators<FrappeLogoutInput, FrappeLogoutOutput> = {
  validateInput(value: unknown): asserts value is FrappeLogoutInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'frappe.logout input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeLogoutOutput {
    assertSchema(value, {}, 'frappe.logout output')
  },
}

export const operationFrappeTranslateGetBootTranslations: Validators<
  FrappeTranslateGetBootTranslationsInput,
  FrappeTranslateGetBootTranslationsOutput
> = {
  validateInput(value: unknown): asserts value is FrappeTranslateGetBootTranslationsInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'frappe.translate.get_boot_translations input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeTranslateGetBootTranslationsOutput {
    assertSchema(
      value,
      { additionalProperties: { type: 'string' }, type: 'object' },
      'frappe.translate.get_boot_translations output',
    )
  },
}

export const operationSuitePushSubscribe: Validators<
  SuitePushSubscribeInput,
  SuitePushSubscribeOutput
> = {
  validateInput(value: unknown): asserts value is SuitePushSubscribeInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          fcm_token: { title: 'Fcm Token', type: 'string' },
          apps: {
            items: { enum: ['mail', 'calendar'], type: 'string' },
            title: 'Apps',
            type: 'array',
          },
        },
        required: ['fcm_token', 'apps'],
        additionalProperties: false,
        $defs: {},
      },
      'suite.push.subscribe input',
    )
  },
  validateOutput(value: unknown): asserts value is SuitePushSubscribeOutput {
    assertSchema(
      value,
      {
        properties: {
          success: { title: 'Success', type: 'boolean' },
          message: { title: 'Message', type: 'string' },
        },
        required: ['success', 'message'],
        title: 'PushResult',
        type: 'object',
      },
      'suite.push.subscribe output',
    )
  },
}

export const operationSuitePushUnsubscribe: Validators<
  SuitePushUnsubscribeInput,
  SuitePushUnsubscribeOutput
> = {
  validateInput(value: unknown): asserts value is SuitePushUnsubscribeInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          fcm_token: { title: 'Fcm Token', type: 'string' },
          apps: {
            items: { enum: ['mail', 'calendar'], type: 'string' },
            title: 'Apps',
            type: 'array',
          },
        },
        required: ['fcm_token', 'apps'],
        additionalProperties: false,
        $defs: {},
      },
      'suite.push.unsubscribe input',
    )
  },
  validateOutput(value: unknown): asserts value is SuitePushUnsubscribeOutput {
    assertSchema(
      value,
      {
        properties: {
          success: { title: 'Success', type: 'boolean' },
          message: { title: 'Message', type: 'string' },
        },
        required: ['success', 'message'],
        title: 'PushResult',
        type: 'object',
      },
      'suite.push.unsubscribe output',
    )
  },
}

export const operationFrappeUserSwitchTheme: Validators<
  FrappeUserSwitchThemeInput,
  FrappeUserSwitchThemeOutput
> = {
  validateInput(value: unknown): asserts value is FrappeUserSwitchThemeInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          theme: { enum: ['Light', 'Dark', 'Automatic'], title: 'Theme', type: 'string' },
        },
        required: ['theme'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe.user.switch_theme input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeUserSwitchThemeOutput {
    assertSchema(value, { type: 'null' }, 'frappe.user.switch_theme output')
  },
}

export const operationFrappeUserResetPassword: Validators<
  FrappeUserResetPasswordInput,
  FrappeUserResetPasswordOutput
> = {
  validateInput(value: unknown): asserts value is FrappeUserResetPasswordInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          key: { title: 'Key', type: 'string' },
          new_password: { title: 'New Password', type: 'string' },
        },
        required: ['key', 'new_password'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe.user.reset_password input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeUserResetPasswordOutput {
    assertSchema(value, { type: 'string' }, 'frappe.user.reset_password output')
  },
}

export const operationFrappeUserGetTimezones: Validators<
  FrappeUserGetTimezonesInput,
  FrappeUserGetTimezonesOutput
> = {
  validateInput(value: unknown): asserts value is FrappeUserGetTimezonesInput {
    assertSchema(
      value,
      { type: 'object', properties: {}, required: [], additionalProperties: false, $defs: {} },
      'frappe.user.get_timezones input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeUserGetTimezonesOutput {
    assertSchema(
      value,
      {
        properties: { timezones: { items: { type: 'string' }, title: 'Timezones', type: 'array' } },
        required: ['timezones'],
        title: 'Timezones',
        type: 'object',
      },
      'frappe.user.get_timezones output',
    )
  },
}

export const operationFrappeUserUpdatePassword: Validators<
  FrappeUserUpdatePasswordInput,
  FrappeUserUpdatePasswordOutput
> = {
  validateInput(value: unknown): asserts value is FrappeUserUpdatePasswordInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: {
          old_password: { title: 'Old Password', type: 'string' },
          new_password: { title: 'New Password', type: 'string' },
        },
        required: ['old_password', 'new_password'],
        additionalProperties: false,
        $defs: {},
      },
      'frappe.user.update_password input',
    )
  },
  validateOutput(value: unknown): asserts value is FrappeUserUpdatePasswordOutput {
    assertSchema(value, { type: 'string' }, 'frappe.user.update_password output')
  },
}

export const operationSuiteGenerateUserKeys: Validators<
  SuiteGenerateUserKeysInput,
  SuiteGenerateUserKeysOutput
> = {
  validateInput(value: unknown): asserts value is SuiteGenerateUserKeysInput {
    assertSchema(
      value,
      {
        type: 'object',
        properties: { user: { title: 'User', type: 'string' } },
        required: ['user'],
        additionalProperties: false,
        $defs: {},
      },
      'suite.generate_user_keys input',
    )
  },
  validateOutput(value: unknown): asserts value is SuiteGenerateUserKeysOutput {
    assertSchema(
      value,
      {
        properties: {
          api_key: { title: 'Api Key', type: 'string' },
          api_secret: { title: 'Api Secret', type: 'string' },
        },
        required: ['api_key', 'api_secret'],
        title: 'UserKeys',
        type: 'object',
      },
      'suite.generate_user_keys output',
    )
  },
}
