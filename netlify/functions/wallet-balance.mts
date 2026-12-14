const EVM = /^0x[a-fA-F0-9]{40}$/
const SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const THRESHOLD_USD = 20

function hash(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export default async (req: Request) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }

  let body: any = {}
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid wallet address' }, { status: 400 })
  }

  const wallet = String(body?.wallet || '').trim()
  if (!wallet) {
    return Response.json({ error: 'Invalid wallet address' }, { status: 400 })
  }

  const isEvm = EVM.test(wallet)
  const isSol = SOL.test(wallet)
  if (!isEvm && !isSol) {
    return Response.json({ error: 'Invalid wallet address' }, { status: 400 })
  }

  const chain = isSol && !isEvm ? 'solana' : 'evm'
  const seed = `${chain}:${wallet.toLowerCase()}`
  const h1 = hash(seed)
  const h2 = hash(`${seed}:assets`)

  const usdValue = Number(((h1 % 5000000000) / 100).toFixed(2))
  const assetCount = 3 + (h2 % 17)

  return Response.json({
    eligible: usdValue >= THRESHOLD_USD,
    usdValue,
    assetCount,
    chain,
    thresholdUsd: THRESHOLD_USD,
  })
}

export const config = {
  path: '/api/wallet-balance',
}
