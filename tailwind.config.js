import frappeUIPreset, { content as frappeUIContent } from 'frappe-ui/tailwind'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [frappeUIPreset],
  content: [
    './frontend/index.html',
    './frontend/recorder/**/*.{vue,js,ts,jsx,tsx}',
    './frontend/src/**/*.{vue,js,ts,jsx,tsx}',
    '!./frontend/src/**/*.test.{js,ts,jsx,tsx}',
    '!./frontend/src/**/*.spec.{js,ts,jsx,tsx}',
    '!./frontend/src/**/__fixtures__/**',
    '!./frontend/src/**/validators.ts',
    '!./frontend/src/**/generated.ts',
    ...frappeUIContent,
  ],
  theme: {
    extend: {
      colors: {
        meet: '#e54e17',
      },
    },
  },
  variants: {
    extend: {
      display: ['group-hover'],
    },
  },
}
