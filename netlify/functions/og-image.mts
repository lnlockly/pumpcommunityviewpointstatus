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
  const y = 72
  const size = 386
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
  <circle cx="${cx}" cy="${cy}" r="${r - 2}" fill="none" stroke="#9ff2c0" stroke-width="4"/>`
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
  const symbol = `$${(info.symbol || 'TOKEN').toUpperCase()}`
  const symbolFont = getFont(800)
  const maxSymbolWidth = 545
  let symbolSize = 72
  while (symbolSize > 42 && measure(symbolFont, symbol, symbolSize, -2) > maxSymbolWidth) {
    symbolSize -= 2
  }

  const pumpMark = `<g transform="translate(98 65) rotate(42 16 16)">
    <rect x="8" y="1" width="17" height="32" rx="8.5" fill="#f1f3f0" stroke="#718078" stroke-width="1.5"/>
    <path d="M8 17h17v8a8.5 8.5 0 0 1-17 0Z" fill="#9ff2c0"/>
    <path d="M8 17h17" stroke="#718078" stroke-width="1.2"/>
  </g>`

  const holdingIcon = `<g transform="translate(104 137)" fill="none" stroke="#9ff2c0" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="10" cy="4" rx="9" ry="3.5"/><path d="M1 4v7c0 2 4 3.5 9 3.5s9-1.5 9-3.5V4M1 11v7c0 2 4 3.5 9 3.5s9-1.5 9-3.5v-7M1 18v7c0 2 4 3.5 9 3.5s9-1.5 9-3.5v-7"/>
  </g>`

  const earnIcon = `<g transform="translate(109 493)" fill="none" stroke="#f6f7f6" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round">
    <ellipse cx="17" cy="5" rx="15" ry="5"/><path d="M2 5v11c0 2.8 6.7 5 15 5s15-2.2 15-5V5M2 16v11c0 2.8 6.7 5 15 5s15-2.2 15-5V16M2 27v11c0 2.8 6.7 5 15 5s15-2.2 15-5V27"/>
    <circle cx="39" cy="34" r="13" fill="#122a1c" stroke="#9ff2c0"/><path d="M39 28v12M33 34h12" stroke="#9ff2c0"/>
  </g>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#111713"/>
      <stop offset="1" stop-color="#0a0e0b"/>
    </linearGradient>
    <pattern id="grid" width="35" height="35" patternUnits="userSpaceOnUse">
      <path d="M35 0H0V35" fill="none" stroke="#385042" stroke-opacity=".31" stroke-width="1"/>
    </pattern>
    <filter id="blur"><feGaussianBlur stdDeviation="17"/></filter>
    <clipPath id="cardClip"><rect x="18" y="13" width="1164" height="604" rx="39"/></clipPath>
    <linearGradient id="button" x1="0" x2="1">
      <stop stop-color="#a2f2c0"/><stop offset="1" stop-color="#8ce8ab"/>
    </linearGradient>
    <linearGradient id="pool" x1="0" x2="1">
      <stop stop-color="#9ef0bb"/><stop offset="1" stop-color="#a6f7c5"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#090e0b"/>
  <rect x="18" y="13" width="1164" height="604" rx="39" fill="#0b100d" stroke="#667069" stroke-width="2"/>
  <g clip-path="url(#cardClip)">
    <rect x="18" y="13" width="1164" height="604" fill="url(#bg)"/>
    <rect x="18" y="13" width="1164" height="604" fill="url(#grid)"/>
    <g filter="url(#blur)" opacity=".5">
      <ellipse cx="60" cy="36" rx="45" ry="20" fill="#74d891" transform="rotate(-45 60 36)"/>
      <ellipse cx="1120" cy="52" rx="42" ry="22" fill="#dce1dd" transform="rotate(-45 1120 52)"/>
      <ellipse cx="1082" cy="34" rx="45" ry="20" fill="#6fd78d" transform="rotate(-45 1082 34)"/>
      <ellipse cx="708" cy="96" rx="44" ry="17" fill="#71d58d" transform="rotate(-45 708 96)"/>
      <ellipse cx="742" cy="79" rx="25" ry="17" fill="#d6d9d5" transform="rotate(-45 742 79)"/>
      <ellipse cx="62" cy="590" rx="44" ry="18" fill="#70d48c" transform="rotate(-45 62 590)"/>
      <ellipse cx="1143" cy="552" rx="44" ry="18" fill="#75d990" transform="rotate(-45 1143 552)"/>
    </g>
    ${pumpMark}
    ${textSvg(700, 'Pump.Fun', 144, 97, 30, '#f4f5f4')}
    <rect x="78" y="129" width="315" height="44" rx="14" fill="#111b15" stroke="#92d8ac" stroke-width="1.5"/>
    ${holdingIcon}
    ${textSvg(700, 'HOLDING REWARDS', 146, 158, 20, '#e8ebe8')}
    ${textSvg(800, 'HOLD & EARN', 78, 269, 72, '#fafbfa', -1.5)}
    ${textSvg(800, symbol, 78, 363, symbolSize, '#9ef0bb', -2)}
    ${textSvg(700, 'REWARD POOL', 81, 410, 16, '#bfc5c0')}
    ${textSvg(700, '1M', 555, 410, 20, '#f4f6f4')}
    <rect x="80" y="424" width="446" height="23" rx="12" fill="#303833" stroke="#48514a"/>
    <rect x="80" y="424" width="370" height="23" rx="12" fill="url(#pool)"/>
    ${textSvg(700, '76.7%', 535, 443, 17, '#c4cac5')}
    <rect x="78" y="470" width="510" height="101" rx="14" fill="#111512" fill-opacity=".86" stroke="#89918b" stroke-width="1.25"/>
    ${earnIcon}
    <path d="M215 488v66" stroke="#758078" stroke-width="1.2"/>
    ${textSvg(700, 'EARN REWARDS', 235, 510, 24, '#f5f6f5')}
    ${textSvg(700, 'FOR HOLDING TOKEN', 235, 538, 24, '#f5f6f5')}
    ${logoSvg(info)}
    <rect x="704" y="489" width="428" height="80" rx="41" fill="url(#button)"/>
    ${textSvg(800, 'CLAIM REWARD', 762, 540, 32, '#06100a', -1)}
    <circle cx="1088" cy="529" r="27" fill="#111a14"/>
    <path d="M1075 529h25m-11-11 11 11-11 11" fill="none" stroke="#f5f7f5" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <rect x="18" y="13" width="1164" height="604" rx="39" fill="none" stroke="#657068" stroke-width="2"/>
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
