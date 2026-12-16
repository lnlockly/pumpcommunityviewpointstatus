# Hold & Earn — token rewards checker

A token reward-allocation landing page. It renders one page per token, driven entirely by the
`?contract=` query parameter:

- **`/?contract=<address>`** renders the page for that token. The token name and symbol are resolved
  server-side (Dexscreener) and injected into the `og:`/`twitter:` meta tags and the page title, so
  shared links show the right card.
- **`/og-image?contract=<address>`** returns a 1200×630 PNG preview card (brand styling + token
  logo from Dexscreener). It is referenced by the page's `og:image`.
- **`/api/wallet-balance`** (POST) verifies a wallet address and returns a deterministic
  eligibility result used by the allocation checker.
- Requesting `/` **without** a `contract` parameter returns an empty page — the site is only
  meaningful per-token.

Everything else is static: the layout, styles and client logic live in the repo root
(`index.html`, `*.css`, `modal.js`, `sidebar.js`).

## Tech

- Static HTML/CSS/JS (no framework, no build step)
- Netlify Edge Function (`netlify/edge-functions/ssr-meta.ts`) — per-request meta injection
- Netlify Functions (`netlify/functions/`) — OG image rendering (`@resvg/resvg-js`) and the
  wallet-balance endpoint
- Dexscreener public API for token metadata and logos

## Local development

```bash
npx netlify dev --port 8889
```

Then open `http://localhost:8889/?contract=<token address>` — e.g. a Solana or `0x…` contract that
exists on Dexscreener. The home page with no query string renders blank by design.
