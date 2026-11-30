import frappeUIPreset, { content as frappeUIContent } from 'frappe-ui/tailwind'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [frappeUIPreset],
  content: [
    './frontend/index.html',
    './frontend/recorder/**/*.{vue,js,ts,jsx,tsx}',
    './frontend/src/**/*.{vue,js,ts,jsx,tsx}',
    ...frappeUIContent,
  ],
  variants: {
    extend: {
      display: ['group-hover'],
    },
  },
}
