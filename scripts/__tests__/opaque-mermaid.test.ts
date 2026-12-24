import { createRequire } from 'node:module'

type HastNode = {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const require = createRequire(import.meta.url)
const { makeSvgOpaque, makeSvgDataUriOpaque, rehypeOpaqueMermaid } =
  require('../opaque-mermaid.cts') as {
    makeSvgOpaque: (svg: string) => string
    makeSvgDataUriOpaque: (src: string) => string | undefined
    rehypeOpaqueMermaid: () => (tree: HastNode) => void
  }

/** CSS の宣言を <style> に入れて変換し、宣言だけを取り出す */
const opaqueCss = (declarations: string) => {
  const [open, close] = ['<style>.x{', '}</style>']
  const result = makeSvgOpaque(`${open}${declarations}${close}`)
  expect(result.startsWith(open) && result.endsWith(close)).toBe(true)
  return result.slice(open.length, -close.length)
}

describe('makeSvgOpaque', () => {
  describe('半透明の色を、白の上に重ねた不透明な色にする', () => {
    test('rgba()', () => {
      expect(opaqueCss('fill:rgba(232,232,232, 0.8);')).toBe(
        'fill:rgb(237, 237, 237);',
      )
    })

    test('rgba() の不透明度 0 は白、1 は元の色', () => {
      expect(opaqueCss('fill:rgba(0, 0, 0, 0)')).toBe('fill:rgb(255, 255, 255)')
      expect(opaqueCss('fill:rgba(10, 20, 30, 1)')).toBe('fill:rgb(10, 20, 30)')
    })

    test('rgb() のスラッシュ区切りと百分率', () => {
      expect(opaqueCss('fill:rgb(0 0 0 / 50%)')).toBe('fill:rgb(128, 128, 128)')
    })

    test('不透明度のない rgb() はそのまま', () => {
      expect(opaqueCss('fill:rgb(1, 2, 3)')).toBe('fill:rgb(1, 2, 3)')
    })

    test('hsla()', () => {
      // 赤（hsl(0, 100%, 50%)）を 50% で重ねる
      expect(opaqueCss('fill:hsla(0, 100%, 50%, 0.5)')).toBe(
        'fill:rgb(255, 128, 128)',
      )
    })

    test('8 桁と 4 桁の 16 進数', () => {
      expect(makeSvgOpaque('<rect fill="#00000080"/>')).toBe(
        '<rect fill="rgb(127, 127, 127)"/>',
      )
      expect(opaqueCss('fill:#0008;')).toBe('fill:rgb(119, 119, 119);')
    })

    test('6 桁と 3 桁の 16 進数や、id の参照は変えない', () => {
      const svg =
        "<style>.a{fill:#9370DB;stroke:#333;marker-end:url(#abcd)}</style><use fill='url(#abcd)' href='#abcd'/>"
      expect(makeSvgOpaque(svg)).toBe(svg)
    })
  })

  describe('不透明度を 1 にする', () => {
    test('CSS の opacity、fill-opacity、stroke-opacity', () => {
      expect(
        makeSvgOpaque(
          '<style>.a{opacity:0.5;}.b{fill-opacity: 50%}.c{stroke-opacity:.2}</style>',
        ),
      ).toBe(
        '<style>.a{opacity: 1;}.b{fill-opacity: 1}.c{stroke-opacity: 1}</style>',
      )
    })

    test('属性の opacity、stop-opacity', () => {
      expect(
        makeSvgOpaque(`<rect opacity='0.7'/><stop stop-opacity="0.1"/>`),
      ).toBe(`<rect opacity='1'/><stop stop-opacity="1"/>`)
    })

    test('flood-opacity は変えない', () => {
      const svg = "<feDropShadow flood-opacity='0.06'/>"
      expect(makeSvgOpaque(svg)).toBe(svg)
    })
  })

  test('塗りと線の transparent を none にし、背景の transparent は変えない', () => {
    expect(
      makeSvgOpaque(
        "<style>.x{fill:transparent!important;background-color:transparent;}</style><circle stroke='transparent'/>",
      ),
    ).toBe(
      "<style>.x{fill:none!important;background-color:transparent;}</style><circle stroke='none'/>",
    )
  })

  test('CSS のフィルターを none にし、属性のフィルターを取り除く', () => {
    expect(
      makeSvgOpaque(
        "<style>.n{stroke:#9370DB;filter:drop-shadow(1px 2px 2px rgb(185, 185, 185));}</style><g filter='url(#shadow)'/>",
      ),
    ).toBe('<style>.n{stroke:#9370DB;filter: none;}</style><g/>')
  })

  test('shape-rendering: crispEdges を auto にする', () => {
    expect(
      makeSvgOpaque(
        `<style>.tick{shape-rendering:crispEdges;}</style><line shape-rendering="crispEdges"/>`,
      ),
    ).toBe(
      `<style>.tick{shape-rendering:auto;}</style><line shape-rendering="auto"/>`,
    )
  })

  describe('不透明度 0 で隠した要素は、隠したままにする', () => {
    test('属性の opacity、fill-opacity、stroke-opacity', () => {
      expect(makeSvgOpaque(`<rect fill-opacity='0' width='80'/>`)).toBe(
        `<rect fill-opacity='1' width='80' style="fill: none !important"/>`,
      )
      expect(
        makeSvgOpaque(
          `<g opacity="0" stroke-opacity="0%" style="color: red">x</g>`,
        ),
      ).toBe(
        `<g opacity="1" stroke-opacity="1" style="visibility: hidden !important; stroke: none !important; color: red">x</g>`,
      )
    })

    test('CSS の opacity、fill-opacity', () => {
      expect(opaqueCss('opacity:0;fill-opacity: 0.0 !important')).toBe(
        'visibility: hidden !important;fill: none !important',
      )
    })
  })

  describe('図の中の文字は変えない', () => {
    test.each([
      '<text>Issue #1234 と #20241231</text>',
      '<text>opacity: 0.5; fill: transparent; rgba(0, 0, 0, 0.5)</text>',
      '<foreignObject><p>filter: blur(1px)</p></foreignObject>',
      `<g aria-label="Issue #1234 &gt; opacity: 0.5" data-id='#abcd'/>`,
      '<!-- <rect opacity="0.5"/> -->',
      `<style>.x::after{font-family:&#8217;}</style>`,
    ])('%s', (svg) => {
      expect(makeSvgOpaque(svg)).toBe(svg)
    })

    test('style 属性の色は不透明にし、文字は変えない', () => {
      expect(
        makeSvgOpaque(`<p style="color: rgba(0, 0, 0, 0.5)">#1234</p>`),
      ).toBe(`<p style="color: rgb(128, 128, 128)">#1234</p>`)
    })
  })
})

describe('makeSvgDataUriOpaque', () => {
  test('SVG のデータ URI を読み、透明効果を取り除いて作り直す', () => {
    const svg = "<svg><rect opacity='0.5'/></svg>"
    const src = `data:image/svg+xml,${encodeURIComponent(svg)}`
    const result = makeSvgDataUriOpaque(src)
    expect(result).toBe(
      `data:image/svg+xml,${encodeURIComponent("<svg><rect opacity='1'/></svg>")}`,
    )
  })

  test('SVG でないものは undefined を返す', () => {
    expect(makeSvgDataUriOpaque('./images/sample.png')).toBeUndefined()
    expect(makeSvgDataUriOpaque('data:image/png;base64,AAAA')).toBeUndefined()
  })
})

describe('rehypeOpaqueMermaid', () => {
  const svgSrc = (svg: string) =>
    `data:image/svg+xml,${encodeURIComponent(svg)}`

  test('Mermaid の図の <img> だけを書き換える', () => {
    const mermaid: HastNode = {
      type: 'element',
      tagName: 'img',
      properties: {
        id: 'mermaid-0',
        src: svgSrc("<svg opacity='0.5'/>"),
      },
    }
    const other: HastNode = {
      type: 'element',
      tagName: 'img',
      properties: { id: 'photo', src: svgSrc("<svg opacity='0.5'/>") },
    }
    const tree: HastNode = {
      type: 'root',
      children: [{ type: 'element', tagName: 'p', children: [mermaid] }, other],
    }
    rehypeOpaqueMermaid()(tree)
    expect(mermaid.properties?.src).toBe(svgSrc("<svg opacity='1'/>"))
    expect(other.properties?.src).toBe(svgSrc("<svg opacity='0.5'/>"))
  })

  test('src のない要素や、子のない要素があっても動く', () => {
    const tree: HastNode = {
      type: 'root',
      children: [
        { type: 'text' },
        { type: 'element', tagName: 'img', properties: { id: 'mermaid-1' } },
      ],
    }
    expect(() => rehypeOpaqueMermaid()(tree)).not.toThrow()
  })
})
