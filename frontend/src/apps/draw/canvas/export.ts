import { textInk } from './appearance'
import { arrowGeometry } from './arrow'
import type { Point } from './geometry'
import { rectangleCenter, rotatePoint } from './rectangle-interactions'
import {
  diamondPath,
  freeDrawPath,
  isClosedFreeDraw,
  lineControlPoint,
  linePath,
  type ImageShape,
  type LineShape,
  type RectangleShape,
  type TextShape,
} from './scene'
import { isFreeDraw, isLine, pointBounds, type Scene, type Shape } from './selection'
import { layoutText, TEXT_FONT_FAMILIES } from './text-layout'

export const EXPORT_MARGIN = 16
export const EXPORT_INK = '#171717'
export const EXPORT_BACKGROUND = '#ffffff'

const LABEL_PADDING = 12

export type ExportFont = { family: string; source: string; weight?: string; style?: string }

export type ExportOptions = {
  pictures: ReadonlyMap<string, string>
  fonts?: readonly ExportFont[]
  transparent?: boolean
}

export type ExportBox = { x: number; y: number; width: number; height: number }

export type RenderedExport = ExportBox & { svg: string }

export function exportShapes(scene: Scene, selection: readonly string[]): Shape[] {
  const shapes: Shape[] = [...scene.lines, ...scene.rectangles].sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  )
  if (!selection.length) return shapes
  const selected = new Set(selection)
  return shapes.filter((shape) => selected.has(shape.id))
}

export function pictureSources(shapes: readonly Shape[]): string[] {
  return [...new Set(shapes.flatMap((shape) => (isImage(shape) ? [shape.src] : [])))]
}

export function fontsUsed(shapes: readonly Shape[]): string[] {
  const keys = new Set(
    shapes.flatMap((shape) =>
      isText(shape)
        ? [shape.fontFamily ?? 'shantell']
        : !isLine(shape) && shape.label
          ? [shape.labelFontFamily ?? 'shantell']
          : [],
    ),
  )
  return [...keys].map((key) => TEXT_FONT_FAMILIES[key].split(',')[0]!.replace(/["']/g, '').trim())
}

export function exportBounds(shapes: readonly Shape[]): ExportBox | undefined {
  let box: ExportBox | undefined
  for (const shape of shapes) {
    const outline = pointBounds(outlinePoints(shape))
    if (!outline) continue
    const pad = isLine(shape) && shape.kind === 'arrow' ? 0 : strokePad(shape)
    const padded = {
      x: outline.x - pad,
      y: outline.y - pad,
      width: outline.width + pad * 2,
      height: outline.height + pad * 2,
    }
    box = box ? union(box, padded) : padded
  }
  return box
}

export function renderExportSvg(
  shapes: readonly Shape[],
  options: ExportOptions,
): RenderedExport | undefined {
  const drawn = shapes.filter((shape) => !isImage(shape) || options.pictures.get(shape.src))
  const content = exportBounds(drawn)
  if (!content) return
  const box = {
    x: content.x - EXPORT_MARGIN,
    y: content.y - EXPORT_MARGIN,
    width: Math.ceil(content.width + EXPORT_MARGIN * 2),
    height: Math.ceil(content.height + EXPORT_MARGIN * 2),
  }
  const fonts = (options.fonts ?? []).map(fontFace).join('')
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">`,
    fonts ? `<defs><style>${escapeText(fonts)}</style></defs>` : '',
    !options.transparent
      ? element('rect', {
          'data-export-background': '',
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          fill: EXPORT_BACKGROUND,
        })
      : '',
    ...drawn.map((shape, index) => shapeGroup(shape, index, options.pictures)),
    '</svg>',
  ]
  return { ...box, svg: parts.join('') }
}

function shapeGroup(shape: Shape, index: number, pictures: ReadonlyMap<string, string>): string {
  return `<g data-shape-id="${escapeAttribute(shape.id)}">${shapeBody(shape, index, pictures)}</g>`
}

function shapeBody(shape: Shape, index: number, pictures: ReadonlyMap<string, string>): string {
  if (isFreeDraw(shape)) {
    return element('path', { d: freeDrawPath(shape), ...strokeAttributes(shape, true) })
  }
  if (isLine(shape)) return shape.kind === 'arrow' ? arrow(shape, index) : plainLine(shape)
  if (isImage(shape)) return picture(shape, index, pictures.get(shape.src) ?? '')
  if (isText(shape)) return text(shape)
  return outlinedShape(shape)
}

function plainLine(line: LineShape): string {
  return element('path', { d: linePath(line), ...strokeAttributes(line, true) })
}

function arrow(line: LineShape, index: number): string {
  const geometry = arrowGeometry(line, 1)
  if (!geometry.path) return ''
  const id = `export-arrow-${index}`
  const shaft = line.stroke === null ? 'transparent' : ink(line.stroke ?? EXPORT_INK)
  const head = line.arrowHeadFill === undefined ? shaft : ink(line.arrowHeadFill)
  return [
    '<defs>',
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${geometry.gradientStart.x}" y1="${geometry.gradientStart.y}" x2="${geometry.gradientEnd.x}" y2="${geometry.gradientEnd.y}">`,
    element('stop', { offset: '50%', 'stop-color': shaft }),
    element('stop', { offset: '50%', 'stop-color': head }),
    '</linearGradient></defs>',
    element('path', {
      d: geometry.path,
      stroke: 'none',
      fill: `url(#${id})`,
      opacity: line.opacity ?? 1,
    }),
  ].join('')
}

function picture(image: ImageShape, index: number, source: string): string {
  const clipId = `export-clip-${index}`
  const corner = { rx: image.cornerRadius, ry: image.cornerRadius }
  const frame = { x: image.x, y: image.y, width: image.width, height: image.height }
  const opacity = image.opacity ?? 1
  const drawn = image.crop
    ? `<svg x="${image.x}" y="${image.y}" width="${image.width}" height="${image.height}" viewBox="${image.crop.x} ${image.crop.y} ${image.crop.width} ${image.crop.height}" preserveAspectRatio="none">${element(
        'image',
        {
          href: source,
          width: image.naturalWidth,
          height: image.naturalHeight,
          opacity,
        },
      )}</svg>`
    : element('image', { ...frame, href: source, preserveAspectRatio: 'none', opacity })
  return [
    `<defs><clipPath id="${clipId}" clipPathUnits="userSpaceOnUse">`,
    element('rect', { ...frame, ...corner }),
    '</clipPath></defs>',
    `<g transform="${rotation(image)}" clip-path="url(#${clipId})">`,
    drawn,
    element('rect', { ...frame, ...corner, ...strokeAttributes(image, false) }),
    '</g>',
  ].join('')
}

function outlinedShape(shape: Exclude<Shape, LineShape>): string {
  const style = strokeAttributes(shape, false)
  const outline =
    'kind' in shape && shape.kind === 'diamond'
      ? element('path', { d: diamondPath(shape), ...style })
      : 'kind' in shape && shape.kind === 'ellipse'
        ? element('ellipse', {
            cx: shape.x + shape.width / 2,
            cy: shape.y + shape.height / 2,
            rx: shape.width / 2,
            ry: shape.height / 2,
            ...style,
          })
        : element('rect', {
            x: shape.x,
            y: shape.y,
            width: shape.width,
            height: shape.height,
            rx: shape.cornerRadius,
            ry: shape.cornerRadius,
            ...style,
          })
  return `<g transform="${rotation(shape)}">${outline}${shape.label ? label(shape) : ''}</g>`
}

function label(shape: RectangleShape): string {
  const fontSize = shape.labelFontSize ?? 16
  const align = shape.labelTextAlign ?? 'center'
  const width = labelTextWidth(shape)
  const left = shape.x + (shape.width - width) / 2
  const lineX =
    align === 'left' || align === 'justify'
      ? left
      : align === 'right'
        ? left + width
        : shape.x + shape.width / 2
  const lines = layoutText(shape.label ?? '', width, fontSize, true, {
    fontFamily: shape.labelFontFamily ?? 'shantell',
    fontWeight: shape.labelFontWeight ?? 400,
    fontStyle: shape.labelFontStyle ?? 'normal',
  }).lines
  const spans = lines.map((line, index) =>
    tspan(line, {
      x: lineX,
      dy: index === 0 ? -(lines.length - 1) * fontSize * 0.625 : fontSize * 1.25,
      textLength: align === 'justify' && index < lines.length - 1 ? width : undefined,
    }),
  )
  return element(
    'text',
    {
      x: shape.x + shape.width / 2,
      y: shape.y + shape.height / 2,
      'font-size': fontSize,
      ...fontAttributes(
        shape.labelFontFamily,
        shape.labelFontWeight,
        shape.labelFontStyle,
        shape.labelTextDecoration,
        align,
      ),
      fill: ink(textInk(shape.labelFill, shape.fill, false)),
      'dominant-baseline': 'middle',
    },
    spans.join(''),
  )
}

function text(shape: TextShape): string {
  const layout = layoutText(shape.text, shape.width, shape.fontSize, shape.wrap, shape)
  const x =
    shape.textAlign === 'center'
      ? shape.x + shape.width / 2
      : shape.textAlign === 'right'
        ? shape.x + shape.width
        : shape.x
  const background = shape.backgroundColor
    ? element('rect', {
        x: shape.x,
        y: shape.y,
        width: shape.width,
        height: shape.height,
        rx: shape.cornerRadius,
        ry: shape.cornerRadius,
        fill: shape.backgroundColor,
        opacity: shape.opacity ?? 1,
      })
    : ''
  const spans = layout.lines.map((line, index) =>
    tspan(line, {
      x,
      dy: index ? shape.fontSize * 1.25 : 0,
      textLength:
        shape.textAlign === 'justify' && index < layout.lines.length - 1 ? shape.width : undefined,
    }),
  )
  const words = element(
    'text',
    {
      x,
      y: shape.y + layout.baseline,
      'font-size': shape.fontSize,
      ...fontAttributes(
        shape.fontFamily,
        shape.fontWeight,
        shape.fontStyle,
        shape.textDecoration,
        shape.textAlign ?? 'left',
      ),
      fill: ink(textInk(shape.fill, shape.backgroundColor, false)),
      opacity: shape.opacity ?? 1,
      'dominant-baseline': 'alphabetic',
    },
    spans.join(''),
  )
  return `<g transform="${rotation(shape)}">${background}${words}</g>`
}

function tspan(line: string, attributes: Record<string, number | undefined>): string {
  return element(
    'tspan',
    { ...attributes, lengthAdjust: attributes.textLength === undefined ? undefined : 'spacing' },
    escapeText(line),
  )
}

function fontAttributes(
  family: TextShape['fontFamily'],
  weight: TextShape['fontWeight'],
  style: TextShape['fontStyle'],
  decoration: TextShape['textDecoration'],
  align: NonNullable<TextShape['textAlign']>,
) {
  return {
    'font-family': TEXT_FONT_FAMILIES[family ?? 'shantell'],
    'font-weight': weight ?? 400,
    'font-style': style ?? 'normal',
    'text-decoration': decoration ?? 'none',
    'text-anchor': align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start',
    'xml:space': 'preserve',
    style: 'white-space:pre',
  }
}

function strokeAttributes(shape: Shape, roundEnds: boolean) {
  const filled = !(
    isLine(shape) ||
    isImage(shape) ||
    (isFreeDraw(shape) && !isClosedFreeDraw(shape))
  )
  const dotted = shape.strokeStyle === 'dotted'
  return {
    stroke: shape.stroke === null ? 'none' : ink(shape.stroke ?? EXPORT_INK),
    fill: filled && 'fill' in shape && shape.fill ? ink(shape.fill) : 'none',
    'stroke-width': shape.strokeWidth ?? 2,
    'stroke-dasharray': shape.strokeStyle === 'dashed' ? '8 5' : dotted ? '1 5' : undefined,
    'stroke-linecap': roundEnds || dotted ? 'round' : undefined,
    'stroke-linejoin': roundEnds ? 'round' : undefined,
    opacity: shape.opacity ?? 1,
  }
}

function outlinePoints(shape: Shape): Point[] {
  if (isLine(shape)) {
    if (shape.kind === 'arrow') {
      const path = arrowGeometry(shape, 1).path
      if (path) return pathPoints(path)
    }
    return curveExtremes(shape)
  }
  if (isFreeDraw(shape)) return shape.points
  const center = rectangleCenter(shape)
  if ('kind' in shape && shape.kind === 'ellipse') {
    const radians = (shape.rotation * Math.PI) / 180
    const halfWidth = Math.hypot(
      (shape.width / 2) * Math.cos(radians),
      (shape.height / 2) * Math.sin(radians),
    )
    const halfHeight = Math.hypot(
      (shape.width / 2) * Math.sin(radians),
      (shape.height / 2) * Math.cos(radians),
    )
    return [
      { x: center.x - halfWidth, y: center.y - halfHeight },
      { x: center.x + halfWidth, y: center.y + halfHeight },
    ]
  }
  const corners =
    'kind' in shape && shape.kind === 'diamond'
      ? [
          { x: center.x, y: shape.y },
          { x: shape.x + shape.width, y: center.y },
          { x: center.x, y: shape.y + shape.height },
          { x: shape.x, y: center.y },
        ]
      : [
          { x: shape.x, y: shape.y },
          { x: shape.x + shape.width, y: shape.y },
          { x: shape.x + shape.width, y: shape.y + shape.height },
          { x: shape.x, y: shape.y + shape.height },
        ]
  return corners.map((corner) => rotatePoint(corner, center, shape.rotation))
}

function curveExtremes(line: LineShape): Point[] {
  return [line.start, ...quadraticExtremes(line.start, lineControlPoint(line), line.end), line.end]
}

function quadraticExtremes(start: Point, control: Point, end: Point): Point[] {
  const points: Point[] = []
  for (const axis of ['x', 'y'] as const) {
    const denominator = start[axis] - 2 * control[axis] + end[axis]
    if (!denominator) continue
    const t = (start[axis] - control[axis]) / denominator
    if (t <= 0 || t >= 1) continue
    const inverse = 1 - t
    points.push({
      x: inverse * inverse * start.x + 2 * inverse * t * control.x + t * t * end.x,
      y: inverse * inverse * start.y + 2 * inverse * t * control.y + t * t * end.y,
    })
  }
  return points
}

function pathPoints(path: string): Point[] {
  const tokens = path.match(/[MLQZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []
  const points: Point[] = []
  let command = 'M'
  let index = 0
  const next = (): Point => ({ x: Number(tokens[index++]), y: Number(tokens[index++]) })
  while (index < tokens.length) {
    if (/^[MLQZ]$/i.test(tokens[index]!)) {
      command = tokens[index++]!.toUpperCase()
      continue
    }
    if (command === 'Q') {
      const start = points.at(-1) ?? { x: 0, y: 0 }
      const control = next()
      const end = next()
      points.push(...quadraticExtremes(start, control, end), end)
    } else {
      points.push(next())
    }
  }
  return points
}

function strokePad(shape: Shape): number {
  return shape.stroke === null || isText(shape) ? 0 : (shape.strokeWidth ?? 2) / 2
}

function union(a: ExportBox, b: ExportBox): ExportBox {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

function labelTextWidth(shape: RectangleShape): number {
  const round = 'kind' in shape && (shape.kind === 'ellipse' || shape.kind === 'diamond')
  return Math.max(1, (round ? shape.width / Math.SQRT2 : shape.width) - LABEL_PADDING * 2)
}

function rotation(shape: RectangleShape): string {
  return `rotate(${shape.rotation} ${shape.x + shape.width / 2} ${shape.y + shape.height / 2})`
}

function ink(color: string): string {
  return color.startsWith('var(') ? EXPORT_INK : color
}

function fontFace(font: ExportFont): string {
  return `@font-face{font-family:'${font.family}';src:url(${font.source});font-weight:${font.weight ?? 'normal'};font-style:${font.style ?? 'normal'}}`
}

function element(
  name: string,
  attributes: Record<string, string | number | undefined>,
  children?: string,
): string {
  const written = Object.entries(attributes)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}="${escapeAttribute(String(value))}"`)
    .join('')
  return children === undefined
    ? `<${name}${written}/>`
    : `<${name}${written}>${children}</${name}>`
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;')
}

function isText(shape: Shape): shape is TextShape {
  return 'kind' in shape && shape.kind === 'text'
}

function isImage(shape: Shape): shape is ImageShape {
  return 'kind' in shape && shape.kind === 'image'
}
