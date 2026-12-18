import type { RectangleShape, TextFontFamily, TextShape } from './scene'
import { isDiamond, isEllipse, isFreeDraw, isImage, isLine, isText, type Shape } from './selection'
import { layoutText } from './text-layout'

export const LABEL_PADDING = 12

export function shapeLabel(shape: Shape) {
  return isLine(shape)
    ? shape.kind === 'arrow'
      ? 'Arrow'
      : 'Line'
    : isFreeDraw(shape)
      ? 'Drawing'
      : isImage(shape)
        ? 'Image'
        : isText(shape)
          ? shape.text
          : shape.label ||
            (isDiamond(shape) ? 'Diamond' : isEllipse(shape) ? 'Ellipse' : 'Rectangle')
}

export function labelTextWidth(shape: RectangleShape): number {
  const width = isEllipse(shape) || isDiamond(shape) ? shape.width / Math.SQRT2 : shape.width
  return Math.max(1, width - LABEL_PADDING * 2)
}

export function labelTextX(shape: RectangleShape): number {
  return shape.x + (shape.width - labelTextWidth(shape)) / 2
}

export function labelTextAlign(shape: RectangleShape): NonNullable<TextShape['textAlign']> {
  return shape.labelTextAlign ?? 'center'
}

export function labelLines(shape: RectangleShape): string[] {
  return labelLayout(shape, shape.label ?? '').lines
}

export function labelLineX(shape: RectangleShape): number {
  return labelTextAlign(shape) === 'left' || labelTextAlign(shape) === 'justify'
    ? labelTextX(shape)
    : labelTextAlign(shape) === 'right'
      ? labelTextX(shape) + labelTextWidth(shape)
      : shape.x + shape.width / 2
}

export function labelLayout(
  shape: RectangleShape,
  text: string,
  fontSize = shape.labelFontSize ?? 16,
  fontFamily: TextFontFamily = shape.labelFontFamily ?? 'shantell',
  style: Pick<TextShape, 'fontWeight' | 'fontStyle'> = {},
) {
  return layoutText(text, labelTextWidth(shape), fontSize, true, {
    fontFamily,
    fontWeight: style.fontWeight ?? shape.labelFontWeight ?? 400,
    fontStyle: style.fontStyle ?? shape.labelFontStyle ?? 'normal',
  })
}
