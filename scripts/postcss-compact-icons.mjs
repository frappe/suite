const ICON_RULE = /^\.lucide-[\w-]+:where\(:not\(svg\)\)$/
const SVG_URL = /^url\((["']?)data:image\/svg\+xml;utf8,(.*)\1\)$/s

function compactSvgUrl(value) {
  const match = SVG_URL.exec(value)
  if (!match) return value

  const svg = decodeURIComponent(match[2])
    .replace(/<!--.*?-->/gs, '')
    .replace(/ class="[^"]*"/, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*(\/?>)\s*/g, '$1')
    .trim()
  if (svg.includes("'")) return value

  const escaped = svg
    .replaceAll('%', '%25')
    .replaceAll('#', '%23')
    .replaceAll('<', '%3C')
    .replaceAll('>', '%3E')
    .replaceAll('"', "'")
  return `url("data:image/svg+xml,${escaped}")`
}

export default function compactIcons() {
  return {
    postcssPlugin: 'compact-icons',
    OnceExit(root, { Rule }) {
      let shared = null

      root.walkRules((rule) => {
        if (!ICON_RULE.test(rule.selector)) return
        const image = rule.nodes.find((node) => node.prop === '-webkit-mask-image')
        if (!image) return

        const common = rule.nodes.filter(
          (node) => node !== image && !(node.prop === 'mask-image' && node.value === image.value),
        )
        const key = common.map(String).join(';')
        const follows = shared && rule.prev() === shared.last && shared.key === key
        if (follows) {
          shared.rule.selectors = [...shared.rule.selectors, rule.selector]
        } else {
          const sharedRule = new Rule({ selector: rule.selector, source: rule.source })
          sharedRule.append(common.map((node) => node.clone()))
          rule.before(sharedRule)
          shared = { rule: sharedRule, key }
        }
        shared.last = rule

        image.value = compactSvgUrl(image.value)
        rule.removeAll()
        rule.append(image)
      })
    },
  }
}
compactIcons.postcss = true
