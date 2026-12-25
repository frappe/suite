import { ref } from 'vue'

import { translate } from '@/boot/translation'
import { onTransportFailure } from '@/platform/transport'

export const mailServerUnavailable = ref(false)
onTransportFailure((error) => {
  if (error.type === 'MailAccountRefusedError') {
    error.message = translate('Mail is turned off for your account. Contact your administrator.')
    return
  }
  if (error.type === 'EnrollmentRequired') {
    if (!/^\/(login|join|suite)(\/|$)/.test(window.location.pathname))
      window.location.assign('/suite/security-setup')
    return
  }
  if (error.type !== 'MailServerUnavailableError') return
  error.message = translate(
    'The mail server is temporarily unavailable. Please try again in a few minutes.',
  )
  mailServerUnavailable.value = true
})
