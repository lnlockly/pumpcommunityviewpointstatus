# AGENTS.md

## What this project is

A per-token "Hold & Earn" rewards landing page. One static page; all token-specific behavior
comes from the `?contract=` query parameter and is resolved client-side. The site is
static-only: no SSR, no serverless functions, no server-side meta injection.

## Architecture

- `index.html` — the entire UI. Contains a preloader, an anti-scraping guard script (keeps the
  page alive by probing `/favicon.ico`, which must continue to exist and return 200), and client
  logic that reads `window.__siteContract`, fetches token metadata from Dexscreener, fakes the
  reward feed and pool countdown.
- `wallet-balance.js` — client-side replacement for the old `/api/wallet-balance` function.
  Exposes `window.checkWalletBalance(wallet)` returning a promise of
  `{eligible, usdValue, assetCount, chain, thresholdUsd}`. Deterministic hash of the wallet
  address (FNV-1a); invalid address rejects with an error.
- `modal.js` — implements `window.openModal()` (wallet-connect dialog) that the page's
  `onclick="openModal()"` buttons call. Connects via `window.ethereum` / Phantom if present;
  otherwise shows a toast.
- `sidebar.js` — desktop sidebar behavior.

## Conventions

- No framework, no build step, no server code. Plain HTML/CSS/JS files in the repo root.
- OG/Twitter meta tags are static in `index.html`.

## Non-obvious decisions

- The wallet-balance values are intentionally deterministic per address, not real on-chain data —
  the client UI depends on this (allocation display, eligibility).
- `favicon.ico` is generated from `brand-mark.svg`; it is required by the page's heartbeat check.
