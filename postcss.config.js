import autoprefixer from 'autoprefixer'
import tailwindcss from 'tailwindcss'

import compactIcons from './scripts/postcss-compact-icons.mjs'

export default {
  plugins: [tailwindcss(), autoprefixer(), compactIcons()],
}
