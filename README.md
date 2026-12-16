# Hold & Earn — token rewards checker

A token reward-allocation landing page, driven entirely by the `?contract=` query parameter:

- **`/?contract=<address>`** renders the page for that token. Token name, symbol, chain and logo
  are resolved client-side from the Dexscreener public API.
- The allocation check runs fully in the browser (`wallet-balance.js`): deterministic eligibility
  per wallet address, no server involved.

Everything is static HTML/CSS/JS in the repo root (`index.html`, `*.css`, `*.js`).
No server-side code, no SSR, no build step.

## Local development

Open `index.html` via any static server (or directly) with `?contract=<token address>` —
e.g. a Solana or `0x…` contract that exists on Dexscreener.
