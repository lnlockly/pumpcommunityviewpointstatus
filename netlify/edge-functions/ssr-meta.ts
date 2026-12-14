import type { Context, Config } from '@netlify/edge-functions'

const EVM = /^0x[a-fA-F0-9]{40}$/
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function resolveToken(contract: string): Promise<{ name: string; symbol: string }> {
  const isEvm = EVM.test(contract)
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(contract)}`,
      { signal: AbortSignal.timeout(4000) },
    )
    if (!res.ok) return { name: 'Token Rewards', symbol: 'TOKEN' }
    const data = await res.json()
    const same = (a: string | undefined, b: string) =>
      isEvm ? (a ? a.toLowerCase() === b.toLowerCase() : false) : a === b
    const pairs = (data.pairs || []).filter(
      (p: any) => same(p.baseToken?.address, contract) || same(p.quoteToken?.address, contract),
    ).sort(
      (a: any, b: any) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0),
    )
    const pair = pairs[0]
    if (!pair) return { name: 'Token Rewards', symbol: 'TOKEN' }
    const info = same(pair.baseToken?.address, contract) ? pair.baseToken : pair.quoteToken
    return {
      name: info?.name || 'Token Rewards',
      symbol: info?.symbol || 'TOKEN',
    }
  } catch {
    return { name: 'Token Rewards', symbol: 'TOKEN' }
  }
}

export default async (req: Request, context: Context) => {
  const url = new URL(req.url)
  const contract = (url.searchParams.get('contract') || '').trim()

  if (!contract) {
    return new Response('', {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store, max-age=0',
      },
    })
  }

  if (!EVM.test(contract) && !SOL.test(contract)) {
    return
  }

  const base = await context.next()
  const token = await resolveToken(contract)

  const title = `${token.name} — Hold & Earn`
  const description = `Check your estimated $${token.symbol} reward allocation.`
  const ogUrl = `${url.origin}/?${url.searchParams.toString()}`
  const ogImage = `${url.origin}/og-image?contract=${encodeURIComponent(contract)}&v=3`

  const block = [
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Hold &amp; Earn">',
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(ogUrl)}">`,
    `<meta property="og:image" content="${esc(ogImage)}">`,
    `<meta property="og:image:secure_url" content="${esc(ogImage)}">`,
    '<meta property="og:image:type" content="image/png">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${esc(ogImage)}">`,
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
  ].join('\n')

  let html = await base.text()
  html = html.replace(/<head>/i, `<head>\n${block}`)
  html = html.replace(/<title>Hold &amp; Earn — Token Rewards<\/title>/, '  ')
  html = html.replace(/<title>Hold & Earn — Token Rewards<\/title>/, '  ')
  html = html.replace(
    /<meta name="description" content="Hold eligible tokens, check your estimated allocation, and explore token reward activity\.">/,
    '  ',
  )

  return new Response(html, {
    status: base.status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
    },
  })
}

export const config: Config = {
  path: '/',
}
