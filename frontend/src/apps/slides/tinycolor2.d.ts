declare module 'tinycolor2' {
  namespace tinycolor {
    interface Hsva {
      h: number
      s: number
      v: number
      a: number
    }

    interface ColorInputObject {
      h?: number
      s?: number
      l?: number
      v?: number
      a?: number
    }

    type ColorInput = string | ColorInputObject | Instance | null | undefined

    interface Instance {
      isValid(): boolean
      getAlpha(): number
      setAlpha(value: number): Instance
      toRgbString(): string
      toHexString(): string
      toHex8String(): string
      toHsv(): Hsva
      toString(): string
    }
  }

  interface TinyColorFactory {
    (color?: tinycolor.ColorInput): tinycolor.Instance
    fromRatio(color: tinycolor.ColorInputObject): tinycolor.Instance
  }

  const tinycolor: TinyColorFactory
  export default tinycolor
}
