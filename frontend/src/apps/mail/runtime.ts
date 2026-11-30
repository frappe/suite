import suiteRouter, { mailGuard } from '@/apps/mail/router'

suiteRouter.beforeEach(mailGuard)
