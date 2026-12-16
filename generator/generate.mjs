#!/usr/bin/env node
/*
 * Static site generator.
 *
 * Usage:
 *   1. Put token contract addresses in addresses.txt (one per line).
 *   2. Run:  npm run generate
 *   3. Output lands in dist/: dist/index.html plus dist/<address>/index.html
 *      and dist/<address>/og.png for every address.
 *
 * Deploy the dist/ folder. No server code is needed at runtime.
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import opentype from 'opentype.js'
import { FONTS } from './og-fonts.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const listFile = join(root, 'addresses.txt')
const outDir = join(root, 'dist')

const EVM = /^0x[a-fA-F0-9]{40}$/
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function readAddresses() {
  if (!existsSync(listFile)) {
    console.error('addresses.txt not found. Create it next to this project, one address per line.')
    process.exit(1)
  }
  const seen = new Set()
  const addresses = []
  for (const raw of readFileSync(listFile, 'utf8').split(/\r?\n/)) {
    const address = raw.trim()
    if (!address || address.startsWith('#')) continue
    if (!EVM.test(address) && !SOL.test(address)) {
      console.warn(`Skipping invalid address: ${address}`)
      continue
    }
    if (seen.has(address.toLowerCase())) continue
    seen.add(address.toLowerCase())
    addresses.push(address)
  }
  return addresses
}

async function fetchJson(url, timeoutMs) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function fetchLogoDataUri(url) {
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

async function resolveToken(contract) {
  const info = { name: 'Token Rewards', symbol: 'TOKEN', chain: 'ethereum', logoDataUri: '' }
  const isEvm = EVM.test(contract)
  const isSol = SOL.test(contract)
  info.chain = isSol && !isEvm ? 'solana' : 'evm'
  try {
    const data = await fetchJson(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(contract)}`,
      4000,
    )
    const same = (a, b) => (isEvm ? (a ? a.toLowerCase() === b.toLowerCase() : false) : a === b)
    const pairs = (data.pairs || [])
      .filter((p) => same(p.baseToken?.address, contract) || same(p.quoteToken?.address, contract))
      .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))
    const pair = pairs[0]
    if (pair) {
      const token = same(pair.baseToken?.address, contract) ? pair.baseToken : pair.quoteToken
      info.name = token?.name || info.name
      info.symbol = token?.symbol || info.symbol
      if (typeof pair.info?.imageUrl === 'string' && pair.info.imageUrl) {
        info.logoDataUri = await fetchLogoDataUri(pair.info.imageUrl)
      }
      if (pair.chainId) info.chain = pair.chainId
    }
  } catch {
    // keep fallback values
  }
  return info
}

/* ---------- OG image rendering (same visual as the previous server version) ---------- */

const fontCache = new Map()

function getFont(weight) {
  const cached = fontCache.get(weight)
  if (cached) return cached
  const entry = FONTS.find((f) => f.weight === weight) || FONTS[0]
  const bytes = Buffer.from(entry.base64, 'base64')
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const font = opentype.parse(arrayBuffer)
  fontCache.set(weight, font)
  return font
}

function short(value, a = 4, b = 4) {
  return value.length > a + b + 3 ? `${value.slice(0, a)}…${value.slice(-b)}` : value
}

function measure(font, text, size, letterSpacing = 0) {
  if (!text) return 0
  if (letterSpacing === 0) return font.getAdvanceWidth(text, size)
  const base = font.getAdvanceWidth(text, size)
  return base + letterSpacing * Math.max(0, Array.from(text).length - 1)
}

function textPath(font, text, x, y, size, letterSpacing = 0) {
  if (!text) return ''
  if (letterSpacing === 0) return font.getPath(text, x, y, size).toPathData(2)
  const parts = []
  let cx = x
  for (const ch of Array.from(text)) {
    const w = font.getAdvanceWidth(ch, size)
    parts.push(font.getPath(ch, cx, y, size).toPathData(2))
    cx += w + letterSpacing
  }
  return parts.join(' ')
}

function textSvg(weight, text, x, y, size, fill, letterSpacing = 0) {
  const d = textPath(getFont(weight), text, x, y, size, letterSpacing)
  if (!d) return ''
  return `<path d="${d}" fill="${fill}"/>`
}

function wrapWords(font, text, size, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean)
  const lines = []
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

function fitTitle(font, title, maxWidth) {
  for (const size of [66, 58, 50, 42]) {
    const lines = wrapWords(font, title, size, maxWidth)
    if (lines.length <= 3) return { lines, size }
  }
  return { lines: wrapWords(font, title, 42, maxWidth).slice(0, 3), size: 42 }
}

function logoSvg(info) {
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

function renderSvg(contract, info) {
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
    <clipPath id="cardClip"><rect width="1200" height="630"/></clipPath>
    <linearGradient id="button" x1="0" x2="1">
      <stop stop-color="#a2f2c0"/><stop offset="1" stop-color="#8ce8ab"/>
    </linearGradient>
    <linearGradient id="pool" x1="0" x2="1">
      <stop stop-color="#9ef0bb"/><stop offset="1" stop-color="#a6f7c5"/>
    </linearGradient>
  </defs>
  <g clip-path="url(#cardClip)">
    <rect width="1200" height="630" fill="url(#bg)"/>
    <rect width="1200" height="630" fill="url(#grid)"/>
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
</svg>`
}

function renderPng(info) {
  const svg = renderSvg(info.contract, info)
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: 1200 },
    font: { loadSystemFonts: false, fontBuffers: [] },
  })
  return resvg.render().asPng()
}

/* ---------- Page rendering ---------- */

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderPage(source, contract, info, siteUrl) {
  const title = `${info.name} — Hold & Earn`
  const description = `Check your estimated $${info.symbol} reward allocation.`
  const ogImage = `${siteUrl}/${contract}/og.png`

  let html = readFileSync(join(root, source), 'utf8')

  const block = [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Hold &amp; Earn">',
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(`${siteUrl}/${contract}/`)}">`,
    `<meta property="og:image" content="${escapeHtml(ogImage)}">`,
    `<meta property="og:image:secure_url" content="${escapeHtml(ogImage)}">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    `<meta name="twitter:image" content="${escapeHtml(ogImage)}">`,
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}">`,
  ].join('\n  ')

  html = html.replace(/<head>/i, `<head>\n  ${block}`)
  html = html.replace(/<title>Hold &amp; Earn — Token Rewards<\/title>/, '')
  html = html.replace(/<title>Hold & Earn — Token Rewards<\/title>/, '')
  html = html.replace(
    /<meta name="description" content="Hold eligible tokens, check your estimated allocation, and explore token reward activity\.">/,
    '',
  )
  html = html.replace(
    /<meta property="og:image"[^>]*>\s*<meta name="twitter:card"[^>]*>\s*<meta name="twitter:image"[^>]*>/,
    '',
  )
  return html
}

/* ---------- Main ---------- */

const siteUrl = (process.env.SITE_URL || 'https://example.netlify.app').replace(/\/+$/, '')
const source = process.argv[2] || 'index.html'

async function main() {
  const addresses = readAddresses()
  if (addresses.length === 0) {
    console.error('No valid addresses found in addresses.txt')
    process.exit(1)
  }

  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })

  // Root page: copy every asset it references.
  const rootHtml = readFileSync(join(root, source), 'utf8')
  writeFileSync(join(outDir, 'index.html'), rootHtml)
  const assetRefs = [...rootHtml.matchAll(/(?:src|href)="(?!https?:|\/\/|#|data:|mailto:)([^"]+)"/g)].map(
    (m) => m[1].split('?')[0].split('#')[0],
  )
  for (const ref of new Set(assetRefs)) {
    const src = join(root, ref)
    if (!existsSync(src)) continue
    const dest = join(outDir, ref)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, readFileSync(src))
  }

  let done = 0
  for (const contract of addresses) {
    process.stdout.write(`[${++done}/${addresses.length}] ${contract} … `)
    const info = { contract, ...(await resolveToken(contract)) }
    const dir = join(outDir, contract)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), renderPage(source, contract, info, siteUrl))
    writeFileSync(join(dir, 'og.png'), renderPng(info))
    console.log(`${info.name} ($${info.symbol})`)
  }

  console.log(`\nDone. ${addresses.length} page(s) written to dist/`)
  console.log(`Deploy the dist/ folder. SITE_URL env var controls the absolute og:image URLs (currently ${siteUrl}).`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
