// Generated from src/platform/transport/__fixtures__/contract.json. Do not edit.
import type { Validators } from '@/platform/transport'
import { contractValidators } from '@/platform/transport/contractValidators'

import contract from './contract.json'

export const validatorsOf = <I, O>(id: string): Validators<I, O> => contractValidators(contract, id)
