/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>
  export default component
}

declare global {
  interface Window {
    csrf_token?: string
    site_name?: string
    meet_summary_available?: boolean
    socketio_port?: string | number
    sentry_dsn?: string
    sentry_environment?: string
    sentry_release?: string
    suite_is_onboarded?: boolean
    suite_can_onboard?: boolean
    suite_workspace_name?: string
    suite_workspace_logo?: string
    suite_allow_public_links?: boolean
    disable_slides_service_worker?: boolean
    max_file_size?: number
    first_day_of_the_week?: string
    drive_roots?: unknown
    push_relay_server_url?: string
    translatedMessages?: Record<string, string>
    frappe?: { boot?: { ai_assist_enabled?: boolean; ai_assist_can_configure?: boolean } }
    __?: (message: string, replace?: Array<string | number>) => string
  }

  const __: (message: string, replace?: Array<string | number>) => string

  const __SITE_NAME__: string

  const __SOCKETIO_PORT__: string | number

  const __SUITE_BUILD__: string

  const __CHECKER_YJS__: string

  const __CONVERTER_VERSION__: string
}

export {}
