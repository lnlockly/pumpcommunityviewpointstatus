import { Resvg } from '@resvg/resvg-js'
import opentype from 'opentype.js'
import { FONTS } from './og-image-fonts.mjs'

const EVM = /^0x[a-fA-F0-9]{40}$/
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

interface TokenInfo {
  name: string
  symbol: string
  logoDataUri: string
}

type Font = InstanceType<typeof opentype.Font>

const fontCache = new Map<number, Font>()

function getFont(weight: number): Font {
  const cached = fontCache.get(weight)
  if (cached) return cached
  const entry = FONTS.find((f: { weight: number }) => f.weight === weight) || FONTS[0]
  const bytes = Buffer.from(entry.base64, 'base64')
  const arrayBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer
  const font = opentype.parse(arrayBuffer)
  fontCache.set(weight, font)
  return font
}

function short(value: string, a = 4, b = 4): string {
  return value.length > a + b + 3 ? `${value.slice(0, a)}…${value.slice(-b)}` : value
}

function measure(font: Font, text: string, size: number, letterSpacing = 0): number {
  if (!text) return 0
  const chars = Array.from(text)
  if (letterSpacing === 0) return font.getAdvanceWidth(text, size)
  const base = font.getAdvanceWidth(text, size)
  return base + letterSpacing * Math.max(0, chars.length - 1)
}

function textPath(
  font: Font,
  text: string,
  x: number,
  y: number,
  size: number,
  letterSpacing = 0,
): string {
  if (!text) return ''
  if (letterSpacing === 0) {
    return font.getPath(text, x, y, size).toPathData(2)
  }
  const parts: string[] = []
  let cx = x
  for (const ch of Array.from(text)) {
    const w = font.getAdvanceWidth(ch, size)
    parts.push(font.getPath(ch, cx, y, size).toPathData(2))
    cx += w + letterSpacing
  }
  return parts.join(' ')
}

function textSvg(
  weight: number,
  text: string,
  x: number,
  y: number,
  size: number,
  fill: string,
  letterSpacing = 0,
): string {
  const d = textPath(getFont(weight), text, x, y, size, letterSpacing)
  if (!d) return ''
  return `<path d="${d}" fill="${fill}"/>`
}

function wrapWords(font: Font, text: string, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (measure(font, candidate, size) <= maxWidth) {
      line = candidate
      continue
    }
    if (line) lines.push(line)
    if (measure(font, word, size) <= maxWidth) {
      line = word
    } else {
      let clipped = word
      while (clipped.length > 1 && measure(font, `${clipped}…`, size) > maxWidth) {
        clipped = clipped.slice(0, -1)
      }
      lines.push(`${clipped}…`)
      line = ''
    }
  }
  if (line) lines.push(line)
  return lines
}

function fitTitle(font: Font, title: string, maxWidth: number): { lines: string[]; size: number } {
  for (const size of [66, 58, 50, 42]) {
    const lines = wrapWords(font, title, size, maxWidth)
    if (lines.length <= 3) return { lines, size }
  }
  return { lines: wrapWords(font, title, 42, maxWidth).slice(0, 3), size: 42 }
}

async function fetchLogo(url: string): Promise<string> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; og-image/1.0)' },
    })
    if (!res.ok) return ''
    const type = res.headers.get('content-type') || ''
    if (!type.startsWith('image/')) return ''
    const buffer = await res.arrayBuffer()
    if (buffer.byteLength === 0 || buffer.byteLength > 3_000_000) return ''
    return `data:${type.split(';')[0]};base64,${Buffer.from(buffer).toString('base64')}`
  } catch {
    return ''
  }
}

async function resolveToken(contract: string): Promise<TokenInfo> {
  const info: TokenInfo = { name: 'Token Rewards', symbol: 'TOKEN', logoDataUri: '' }
  const isEvm = EVM.test(contract)
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(contract)}`,
      { signal: AbortSignal.timeout(4000) },
    )
    if (res.ok) {
      const data = await res.json()
      const same = (a: string | undefined, b: string) =>
        isEvm ? (a ? a.toLowerCase() === b.toLowerCase() : false) : a === b
      const pairs = (data.pairs || [])
        .filter(
          (p: any) =>
            same(p.baseToken?.address, contract) || same(p.quoteToken?.address, contract),
        )
        .sort((a: any, b: any) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))
      const pair = pairs[0]
      if (pair) {
        const token = same(pair.baseToken?.address, contract) ? pair.baseToken : pair.quoteToken
        info.name = token?.name || info.name
        info.symbol = token?.symbol || info.symbol
        const imageUrl = pair.info?.imageUrl
        if (typeof imageUrl === 'string' && imageUrl) {
          info.logoDataUri = await fetchLogo(imageUrl)
        }
      }
    }
  } catch {
    // keep fallback values
  }
  return info
}

function logoSvg(info: TokenInfo): string {
  const x = 714
  const y = 78
  const size = 376
  const cx = x + size / 2
  const cy = y + size / 2
  const r = size / 2
  if (info.logoDataUri) {
    return `
  <clipPath id="logoClip"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
  <g clip-path="url(#logoClip)">
    <rect x="${x}" y="${y}" width="${size}" height="${size}" fill="#0d0f0d"/>
    <image x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" href="${info.logoDataUri}"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="none" stroke="#2e332e" stroke-width="2"/>`
  }
  const font = getFont(800)
  const letter = ((info.symbol || 'T').trim().charAt(0).toUpperCase() || 'T')
  const fontSize = 160
  const probe = font.getPath(letter, 0, 0, fontSize)
  const bb = probe.getBoundingBox()
  const dx = cx - (bb.x1 + bb.x2) / 2
  const dy = cy - (bb.y1 + bb.y2) / 2
  const d = font.getPath(letter, dx, dy, fontSize).toPathData(2)
  return `
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="#86efac"/>
  <path d="${d}" fill="#052612"/>`
}

function renderSvg(contract: string, info: TokenInfo): string {
  const maxWidth = 560
  const titleFont = getFont(800)
  const descFont = getFont(500)
  const title = `${info.name} — Hold & Earn`
  const fitted = fitTitle(titleFont, title, maxWidth)
  const titleLines = fitted.lines
  const titleSize = fitted.size
  const titleLineHeight = Math.round(titleSize * 1.14)
  const titleTop = 232

  const descLines = wrapWords(
    descFont,
    `Check your estimated $${info.symbol} reward allocation.`,
    27,
    maxWidth,
  ).slice(0, 2)

  const descTop = titleTop + titleLineHeight * (titleLines.length - 1) + 64

  const titleSvg = titleLines
    .map((line, i) =>
      textSvg(800, line, 112, titleTop + titleLineHeight * i, titleSize, '#ffffff', -2),
    )
    .join('\n  ')
  const descSvg = descLines
    .map((line, i) => textSvg(500, line, 112, descTop + 38 * i, 27, '#9c9c9c'))
    .join('\n  ')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="#181c18"/>
      <stop offset="1" stop-color="#0a0c0a"/>
    </linearGradient>
    <radialGradient id="glowTop" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(140 90) scale(560)">
      <stop stop-color="rgba(134,239,172,0.16)"/>
      <stop offset="1" stop-color="rgba(134,239,172,0)"/>
    </radialGradient>
    <radialGradient id="glowBottom" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(180 600) scale(460)">
      <stop stop-color="rgba(134,239,172,0.22)"/>
      <stop offset="1" stop-color="rgba(134,239,172,0)"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glowTop)"/>
  <rect width="1200" height="630" fill="url(#glowBottom)"/>
  ${textSvg(800, 'HOLD & EARN', 112, 132, 19, '#86efac', 5)}
  ${titleSvg}
  ${descSvg}
  ${textSvg(500, `Contract ${short(contract, 10, 6)} · rewards pool live`, 112, 556, 20, '#8a8a8a')}${logoSvg(info)}
</svg>`
}

export default async (req: Request) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }

  const contract = (new URL(req.url).searchParams.get('contract') || '').trim()
  const valid = EVM.test(contract) || SOL.test(contract)
  if (!valid) {
    return Response.json(
      { error: 'Invalid contract' },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }

  try {
    const info = await resolveToken(contract)
    const svg = renderSvg(contract, info)
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: 1200 },
      font: {
        loadSystemFonts: false,
        fontBuffers: [],
      },
    })
    const png = resvg.render().asPng()
    return new Response(png, {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'cache-control':
          'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
      },
    })
  } catch (error) {
    return Response.json(
      { error: 'Unable to render image' },
      { status: 500, headers: { 'cache-control': 'no-store' } },
    )
  }
}

export const config = {
  path: '/og-image',
}
