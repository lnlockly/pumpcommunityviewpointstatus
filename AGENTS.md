# AGENTS.md

## What this project is

A per-token "Hold & Earn" rewards landing page. One static page; all token-specific behavior
comes from the `?contract=` query parameter and is injected server-side. The site intentionally
renders an **empty 200 page** when `/` is requested without `contract` — do not "fix" that.

## Architecture

- `index.html` — the entire UI, byte-for-byte based on the reference page. Contains a preloader,
  an anti-scraping guard script (keeps the page alive by probing `/favicon.ico`, which must
  continue to exist and return 200), and client logic that reads `window.__siteContract`,
  fetches token metadata from Dexscreener, fakes the reward feed and pool countdown.
- `netlify/edge-functions/ssr-meta.ts` — edge function bound to `path: "/"`. Behavior:
  - no/empty `contract` param → empty 200 response
  - contract that matches EVM (`0x…` 40 hex) or Solana base58 (32–44 chars) format → fetches
    `index.html` via `context.next()`, resolves name/symbol from Dexscreener search, injects the
    full `og:`/`twitter:` block + `<title>` + description right after `<head>`, and blanks the
    generic title/description lines. Response is `cache-control: no-store`.
  - invalid-format contract → passes the static page through untouched.
- `netlify/functions/og-image.mts` — `GET /og-image?contract=…` → 1200×630 PNG. Renders an SVG
  (brand card, green glows, round token logo embedded as a data URI) through `@resvg/resvg-js`.
  Invalid contract → 400. All text is converted to vector paths with `opentype.js` using the
  embedded base64 Inter fonts in `og-image-fonts.mjs` — resvg runs with `loadSystemFonts: false`
  and no font buffers, because font lookup silently fails in the production runtime (text
  disappears); do not reintroduce SVG `<text>` elements. The edge function versions the
  `og:image` URL with `&v=N` to bust CDN caches after visual changes — bump it when the card
  design changes.
- `netlify/functions/wallet-balance.mts` — `POST /api/wallet-balance` `{wallet}` →
  `{eligible, usdValue, assetCount, chain, thresholdUsd}`. Deterministic hash of the wallet
  address (FNV-1a); invalid address → 400 `{"error":"Invalid wallet address"}`.
- `modal.js` — implements `window.openModal()` (wallet-connect dialog) that the page's
  `onclick="openModal()"` buttons call. Connects via `window.ethereum` / Phantom if present;
  otherwise shows a toast. Replaced an external third-party script on the reference site.

## Conventions

- No framework, no build step. Plain files in the repo root are published as-is
  (`netlify.toml` sets `publish = "."`).
- Functions use `.mts` with a default-exported handler and in-code `config.path`.
- Keep the reference page's inline scripts/markup intact; the page is a faithful clone.

## Non-obvious decisions

- The `pid` query parameter (if present) is echoed back in `og:url` only; `og:image` always gets
  just the trimmed `contract`.
- The wallet-balance values are intentionally deterministic per address, not real on-chain data —
  the client UI depends on this (allocation display, eligibility).
- `favicon.ico` is generated from `brand-mark.svg`; it is required by the page's heartbeat check.
