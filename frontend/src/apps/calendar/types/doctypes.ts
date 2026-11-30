interface DocType {
  name: string
  creation: string
  modified: string
  owner: string
  modified_by: string
}

export interface ParticipantIdentity extends DocType {
  id?: string
  _name?: string
  email: string
  default: 0 | 1
  account: string
}

export interface UserAccount extends DocType {
  user: string
  _name: string
  is_personal: 0 | 1
  is_read_only: 0 | 1
  id: string
  capabilities?: any
}
