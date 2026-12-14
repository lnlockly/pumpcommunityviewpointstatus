import { Resvg } from '@resvg/resvg-js'
import { FONTS } from './og-image-fonts.mjs'

const EVM = /^0x[a-fA-F0-9]{40}$/
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

interface TokenInfo {
  name: string
  symbol: string
  logoDataUri: string
}

function xmlEsc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function short(value: string, a = 4, b = 4): string {
  return value.length > a + b + 3 ? `${value.slice(0, a)}…${value.slice(-b)}` : value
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
        const token = same(pair.baseToken?.address, contract)
          ? pair.baseToken
          : pair.quoteToken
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

function wrapText(text: string, fontSize: number, maxWidth: number, boldFactor: number): string[] {
  const charWidth = fontSize * boldFactor
  const maxChars = Math.max(8, Math.floor(maxWidth / charWidth))
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (candidate.length <= maxChars) {
      line = candidate
    } else {
      if (line) lines.push(line)
      line = word.length > maxChars ? word.slice(0, maxChars - 1) + '…' : word
    }
  }
  if (line) lines.push(line)
  return lines
}

function fitTitle(title: string, maxWidth: number): { lines: string[]; size: number } {
  for (const size of [66, 58, 50, 42]) {
    const lines = wrapText(title, size, maxWidth, 0.56)
    if (lines.length <= 3) return { lines, size }
  }
  return { lines: wrapText(title, 42, maxWidth, 0.56).slice(0, 3), size: 42 }
}

function logoSvg(info: TokenInfo): string {
  const x = 714
  const y = 78
  const size = 376
  if (info.logoDataUri) {
    return `
  <clipPath id="logoClip"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="42"/></clipPath>
  <g clip-path="url(#logoClip)">
    <rect x="${x}" y="${y}" width="${size}" height="${size}" fill="#0d0f0d"/>
    <image x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice" href="${info.logoDataUri}"/>
  </g>
  <rect x="${x}" y="${y}" width="${size}" height="${size}" rx="42" fill="none" stroke="#2e332e" stroke-width="2"/>`
  }
  const letter = xmlEsc((info.symbol || 'T').trim().charAt(0).toUpperCase() || 'T')
  return `
  <rect x="${x}" y="${y}" width="${size}" height="${size}" rx="42" fill="#86efac"/>
  <text x="${x + size / 2}" y="${y + size / 2 + 66}" text-anchor="middle" font-family="Inter" font-weight="800" font-size="160" fill="#052612">${letter}</text>`
}

function renderSvg(contract: string, info: TokenInfo): string {
  const maxWidth = 560
  const title = `${info.name} — Hold & Earn`
  const fitted = fitTitle(title, maxWidth)
  const titleLines = fitted.lines
  const titleSize = fitted.size
  const titleLineHeight = Math.round(titleSize * 1.14)
  const titleTop = 232

  const descLines = wrapText(
    `Check your estimated $${info.symbol} reward allocation.`,
    27,
    maxWidth,
    0.52,
  ).slice(0, 2)

  const descTop = titleTop + titleLineHeight * (titleLines.length - 1) + 64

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
  <text x="112" y="132" font-family="Inter" font-weight="800" font-size="19" letter-spacing="5" fill="#86efac">HOLD &amp; EARN</text>
  ${titleLines
    .map(
      (line, i) =>
        `<text x="112" y="${titleTop + titleLineHeight * i}" font-family="Inter" font-weight="800" font-size="${titleSize}" letter-spacing="-2" fill="#ffffff">${xmlEsc(line)}</text>`,
    )
    .join('\n  ')}
  ${descLines
    .map(
      (line, i) =>
        `<text x="112" y="${descTop + 38 * i}" font-family="Inter" font-weight="500" font-size="27" fill="#9c9c9c">${xmlEsc(line)}</text>`,
    )
    .join('\n  ')}
  <text x="112" y="556" font-family="Inter" font-weight="500" font-size="20" fill="#8a8a8a">${xmlEsc(`Contract ${short(contract, 10, 6)} · rewards pool live`)}</text>${logoSvg(info)}
</svg>`
}

function fontBuffers(): Buffer[] {
  return FONTS.map((font: { base64: string }) => Buffer.from(font.base64, 'base64'))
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
        loadSystemFonts: true,
        fontBuffers: fontBuffers(),
        defaultFontFamily: 'Inter',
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
