const feedbackSources = new Set(['@/platform/feedback', 'frappe-ui'])

export const UNTRANSLATED_ATTRIBUTES = [
  'title',
  'aria-label',
  'aria-placeholder',
  'aria-roledescription',
  'aria-valuetext',
  'placeholder',
  'label',
  'description',
  'message',
  'alt',
  'tooltip',
  'default-label',
]

export function translationRule(attributes = UNTRANSLATED_ATTRIBUTES, options = {}) {
  const { templateOnly = false, scriptOnly = false } = options
  return {
    meta: {
      schema: [],
      messages: { untranslated: 'Wrap user-facing text in the translation function.' },
    },
    create(context) {
      const feedback = new Map()

      function check(node) {
        if (!node) return
        switch (node.type) {
          case 'Literal':
            if (typeof node.value === 'string' && /\p{L}/u.test(node.value)) {
              context.report({ node, messageId: 'untranslated' })
            }
            break
          case 'TemplateLiteral':
            if (node.quasis.some(({ value }) => /\p{L}/u.test(value.cooked ?? ''))) {
              context.report({ node, messageId: 'untranslated' })
            }
            break
          case 'ConditionalExpression':
            check(node.consequent)
            check(node.alternate)
            break
          case 'LogicalExpression':
            if (node.operator !== '&&') check(node.left)
            check(node.right)
            break
          case 'BinaryExpression':
            if (node.operator === '+') {
              check(node.left)
              check(node.right)
            }
            break
          case 'ArrowFunctionExpression':
            check(node.body)
            break
        }
      }

      function checkOptions(node, keys) {
        if (node?.type !== 'ObjectExpression') return
        for (const property of node.properties) {
          if (property.type !== 'Property' || property.computed) continue
          const key = property.key.name ?? property.key.value
          if (keys.includes(key)) check(property.value)
        }
      }

      const dialogKeys = ['title', 'message', 'confirmLabel', 'cancelLabel']
      const checkCall = ({ callee, arguments: args }) => {
        if (callee.type === 'Identifier') {
          const api = feedback.get(callee.name)
          if (api === 'confirm' || api === 'prompt') checkOptions(args[0], dialogKeys)
          if (api === 'toast') {
            check(args[0])
            checkOptions(args[1], ['description'])
          }
          return
        }
        if (
          callee.type !== 'MemberExpression' ||
          callee.computed ||
          callee.object.type !== 'Identifier'
        )
          return
        const api = feedback.get(callee.object.name)
        const method = callee.property.name
        if (api === 'dialog') checkOptions(args[0], dialogKeys)
        if (api !== 'toast') return
        if (method === 'promise') {
          checkOptions(args[1], ['loading', 'success', 'error', 'description'])
        } else if (
          ['success', 'error', 'info', 'warning', 'message', 'loading', 'custom'].includes(method)
        ) {
          check(args[0])
          checkOptions(args[1], ['description'])
        }
      }

      const trackImports = {
        Program(node) {
          for (const statement of node.body) {
            if (
              statement.type !== 'ImportDeclaration' ||
              !feedbackSources.has(statement.source.value)
            )
              continue
            for (const specifier of statement.specifiers) {
              if (specifier.type === 'ImportSpecifier') {
                feedback.set(specifier.local.name, specifier.imported.name)
              }
            }
          }
        },
      }

      const script = { ...trackImports, CallExpression: checkCall }
      if (scriptOnly) return script

      const templateVisitor = {
        CallExpression: checkCall,
        VExpressionContainer(node) {
          if (node.parent.type === 'VElement') check(node.expression)
        },
        VAttribute(node) {
          if (!node.directive) return
          const { name, argument } = node.key
          if (name.name === 'bind' && !argument) {
            checkOptions(node.value?.expression, attributes)
          }
          if (
            name.name === 'text' ||
            (name.name === 'bind' &&
              argument?.type === 'VIdentifier' &&
              attributes.includes(argument.name))
          ) {
            check(node.value?.expression)
          }
        },
      }

      return (
        context.sourceCode.parserServices?.defineTemplateBodyVisitor?.(
          templateVisitor,
          templateOnly ? trackImports : script,
        ) ?? (templateOnly ? {} : script)
      )
    },
  }
}
