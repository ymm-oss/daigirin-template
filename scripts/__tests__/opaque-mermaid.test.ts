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

describe('makeSvgOpaque', () => {
  describe('半透明の色を、白の上に重ねた不透明な色にする', () => {
    test('rgba()', () => {
      expect(makeSvgOpaque('fill:rgba(232,232,232, 0.8);')).toBe(
        'fill:rgb(237, 237, 237);',
      )
    })

    test('rgba() の不透明度 0 は白、1 は元の色', () => {
      expect(makeSvgOpaque('rgba(0, 0, 0, 0)')).toBe('rgb(255, 255, 255)')
      expect(makeSvgOpaque('rgba(10, 20, 30, 1)')).toBe('rgb(10, 20, 30)')
    })

    test('rgb() のスラッシュ区切りと百分率', () => {
      expect(makeSvgOpaque('rgb(0 0 0 / 50%)')).toBe('rgb(128, 128, 128)')
    })

    test('不透明度のない rgb() はそのまま', () => {
      expect(makeSvgOpaque('rgb(1, 2, 3)')).toBe('rgb(1, 2, 3)')
    })

    test('hsla()', () => {
      // 赤（hsl(0, 100%, 50%)）を 50% で重ねる
      expect(makeSvgOpaque('hsla(0, 100%, 50%, 0.5)')).toBe(
        'rgb(255, 128, 128)',
      )
    })

    test('8 桁と 4 桁の 16 進数', () => {
      expect(makeSvgOpaque('fill="#00000080"')).toBe(
        'fill="rgb(127, 127, 127)"',
      )
      expect(makeSvgOpaque('fill:#0008;')).toBe('fill:rgb(119, 119, 119);')
    })

    test('6 桁と 3 桁の 16 進数や、id の参照は変えない', () => {
      const svg =
        "fill:#9370DB;stroke:#333;marker-end='url(#mermaid-0_flowchart-pointEnd)' href='#abcd-1'"
      expect(makeSvgOpaque(svg)).toBe(svg)
    })
  })

  describe('不透明度を 1 にする', () => {
    test('CSS の opacity、fill-opacity、stroke-opacity', () => {
      expect(
        makeSvgOpaque(
          '.a{opacity:0.5;}.b{fill-opacity: 50%}.c{stroke-opacity:.2}',
        ),
      ).toBe('.a{opacity: 1;}.b{fill-opacity: 1}.c{stroke-opacity: 1}')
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
        ".x{fill:transparent!important;background-color:transparent;}<circle stroke='transparent'/>",
      ),
    ).toBe(
      ".x{fill:none!important;background-color:transparent;}<circle stroke='none'/>",
    )
  })

  test('CSS のフィルターを none にし、属性のフィルターを取り除く', () => {
    expect(
      makeSvgOpaque(
        ".n{stroke:#9370DB;filter:drop-shadow(1px 2px 2px rgb(185, 185, 185));}<g filter='url(#shadow)'/>",
      ),
    ).toBe('.n{stroke:#9370DB;filter: none;}<g/>')
  })

  test('shape-rendering: crispEdges を auto にする', () => {
    expect(
      makeSvgOpaque(
        `.tick{shape-rendering:crispEdges;}<line shape-rendering="crispEdges"/>`,
      ),
    ).toBe(`.tick{shape-rendering:auto;}<line shape-rendering="auto"/>`)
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
