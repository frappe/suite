interface DocType {
  name: string
  creation: string
  modified: string
  owner: string
  modified_by: string
}

interface ChildDocType extends DocType {
  parent?: string
  parentfield?: string
  parenttype?: string
  idx?: number
}

interface EmailAddress extends ChildDocType {
  display_name?: string
  email: string
}

export interface File extends DocType {
  file_name?: string
  is_private: 0 | 1
  is_home_folder: 0 | 1
  is_attachments_folder: 0 | 1
  file_size?: number
  file_url?: string
  thumbnail_url?: string
  folder?: string
  is_folder: 0 | 1
  attached_to_doctype?: string
  attached_to_name?: string
  attached_to_field?: string
  old_parent?: string
  content_hash?: string
  uploaded_to_dropbox: 0 | 1
  uploaded_to_google_drive: 0 | 1
  file_type?: string
}

export interface Identity extends DocType {
  may_delete: 0 | 1
  id?: string
  _name?: string
  email: string
  bcc: EmailAddress[]
  reply_to: EmailAddress[]
  html_signature?: string
  text_signature?: string
  account: string
  user?: string
}

export interface MailSignature extends DocType {
  signature_name: string
  html_body?: string
  user: string
}

export interface VacationResponse extends DocType {
  enabled: 0 | 1
  from_date?: string
  to_date?: string
  subject?: string
  text_body?: string
  html_body?: string
  account: string
  user?: string
}

export interface SieveScript extends DocType {
  id?: string
  _name: string
  blob_id?: string
  active: 0 | 1
  content: string
  read_only: 0 | 1
  account: string
  user?: string
}

export interface UserAccount extends DocType {
  user: string
  _name: string
  is_personal: 0 | 1
  is_read_only: 0 | 1
  id: string
  capabilities?: Record<string, unknown>
}
