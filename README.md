# BlinkShield — AI Pre-Swap Token Guardian & Protective Solana Blink

> **Built for [Long Tail: A Solana Hackathon](https://superteam.fun/earn/hackathon/long-tail) (`Consumer Apps` Track) · Built Dec 13–15, 2026**  
> **Live App & Blink Endpoint:** https://blinkshield.onrender.com  
> **Demo Video (Loom, 2:19):** https://www.loom.com/share/71baba1901b748169b8324a88cf2895a  
> **Market, token, OHLCV, and onchain pool data powered by [CoinGecko API](https://www.coingecko.com?utm_source=blinkshield&utm_medium=referral).**

**BlinkShield** protects everyday Solana users *before* they sign a swap. Paste any Solana token mint or symbol (or open a shareable **Solana Blink** URL), and BlinkShield cross-checks **CoinGecko market/pool data**, **Solana RPC Mint & Token-2022 authorities**, and **live Jupiter forward + reverse swap routes**—translating everything into a 0–100 traffic-light verdict (`SAFE` / `CAUTION` / `DANGER`), a zero-jargon beginner checklist, a grounded AI Q&A copilot, and a protected Blink swap card.

---

## Why BlinkShield?
Most Solana swap traps happen *after* a user sees an exciting chart or clicks a link:
- **Mint / Freeze Authority traps**: the creator can inflate supply or freeze buyer wallets so they can never sell.
- **Token-2022 hidden traps**: `PermanentDelegate` (lets a third party pull tokens out of your wallet), high `TransferFeeConfig` taxes, or `TransferHook` execution blockers.
- **Thin Liquidity & Honeypot routes**: shallow DEX pools or asymmetric buy/sell liquidity that look fine on a price chart until you try to exit.

BlinkShield catches all three in real time, explains the result in plain English for crypto newcomers, and hard-blocks `DANGER` swaps in both the UI and the Solana Blink API unless explicitly overridden.

---

## How Coingecko API is used
BlinkShield uses CoinGecko as its primary market-truth and onchain pool intelligence layer (`packages/core/src/coingecko.ts`), supporting **CoinGecko Pro (`pro-api.coingecko.com/api/v3`)**, **Demo (`api.coingecko.com/api/v3` with `x-cg-demo-api-key`)**, and **Keyless fallback** (`api.coingecko.com/api/v3` + GeckoTerminal v2 `api.geckoterminal.com/api/v2`) with single-flight request coalescing and TTL caching:

1. **Global & Reference Pricing (`/simple/price`, `/simple/token_price/solana`)**: Fetches live USD spot price, 24h change, market cap, and 24h volume for both `SOL` and the target Solana token, used to measure whether a Jupiter DEX quote deviates from CoinGecko's global reference price.
2. **Solana Onchain Token & Pool Depth (`/onchain/networks/solana/tokens/{mint}?include=top_pools`, `/info`)**: Aggregates Solana DEX pool reserves (`reserve_in_usd`), pool count, DEX venues (Raydium, Orca, Meteora, PumpSwap), pool creation age (`pool_created_at`), and 24h buy/sell transaction counts.
3. **24h Hourly Price Action & Realized Volatility (`/onchain/networks/solana/pools/{pool}/ohlcv/hour`)**: Renders the 24h price chart and computes annualized/24h realized volatility.
4. **Live Solana Discovery & Search (`/onchain/networks/solana/trending_pools`, `/onchain/search/pools`)**: Powers the interactive live Trending Solana ribbon and symbol-to-mint search bar.
5. **Tokenized RWA Cross-Check (`/rwas/markets`)**: When an asset symbol matches a CoinGecko RWA benchmark (e.g., tokenized commodities or equities), compares the Solana DEX price against CoinGecko's global RWA spot benchmark to surface premiums/discounts.

Every data view displays visible **CoinGecko API** attribution linking back to CoinGecko.

---

## How Solana is used
BlinkShield integrates directly with Solana at four layers (`packages/core/src/solana.ts`, `packages/core/src/jupiter.ts`, `apps/api/src/app.ts`, `apps/web/src/App.tsx`):

1. **Live Solana JSON-RPC Mint & Token-2022 Inspection** (`@solana/web3.js` + `@solana/spl-token`):
   - Reads raw Mint account bytes via multi-RPC failover (`solana-rpc.publicnode.com`, `api.mainnet-beta.solana.com`, or custom `SOLANA_RPC_URL`).
   - Checks SPL `mintAuthority`, `freezeAuthority` (recognizing regulated stablecoins like Circle USDC without false alarms), and `getTokenLargestAccounts` concentration.
   - Unpacks **Token-2022 (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) TLV Extensions** directly from chain state: `PermanentDelegate`, `TransferFeeConfig`, `TransferHook`, `MintCloseAuthority`, `DefaultAccountState`, and `NonTransferable`.
2. **Jupiter Forward + Reverse Swap Simulation** (`lite-api.jup.ag/swap/v1/quote` & `/swap`):
   - Simulates both **buying** (`SOL -> Token`) and **immediately selling back** (`Token -> SOL`) to detect extreme price impact, DEX-vs-CoinGecko price divergence, and round-trip/honeypot traps.
3. **Protective Solana Actions & Blinks** (`@solana/actions`):
   - Serves `GET /actions.json` and `GET/POST /api/actions/guard-swap` with full Actions CORS headers.
   - Displays live CoinGecko liquidity, price, and BlinkShield `SAFE`/`CAUTION`/`DANGER` verdict right inside the Blink card (`dial.to` compatible and interactive directly inside the BlinkShield web app).
   - Blocks `DANGER` token swaps by default (offering a free Devnet safety-receipt transaction or an explicit warning-gated override).
4. **Wallet Standard Connection & Free Devnet Safety Receipt**:
   - Connects Phantom, Solflare, Backpack, and any Wallet Standard browser wallet via `@solana/wallet-adapter-react`.
   - Includes a **$0-cost Solana Devnet Safety Receipt (`MEMO_PROGRAM_ID`)** action (`POST /api/attest/devnet`) so anyone—including judges without mainnet SOL—can sign and verify an on-chain Solana transaction end-to-end.

---

## How to run

### Prerequisites
- **Node.js >= 22** (tested on `v24.24.0`)
- **pnpm 10+** (`npm install -g pnpm`)
- **No paid API keys required**: works out-of-the-box in keyless mode with deterministic grounded AI explanations. Optional `COINGECKO_API_KEY` (Demo/Pro) and `OPENAI_API_KEY` can be set in `.env`.

### Quick Start (Single Command Production Run)
```bash
git clone https://github.com/Eapp1e/blinkshield.git
cd blinkshield
cp .env.example .env
pnpm install
pnpm build
pnpm start
```
Open **http://localhost:4020** in your browser.

### Development Mode (API + Vite HMR)
```bash
pnpm dev
```
- Frontend: `http://localhost:5173` (proxies `/api` and `/actions.json` to port `4020`)
- API & Blinks server: `http://localhost:4020`

### Run Automated Tests & Typechecks
```bash
pnpm test
pnpm typecheck
```

### Environment Variables
See [`.env.example`](.env.example) (no secrets are committed):
- `COINGECKO_API_KEY` *(optional)*: CoinGecko Demo (`CG-...`) or Pro API key
- `SOLANA_RPC_URL` *(optional)*: Custom Solana Mainnet RPC URL
- `SOLANA_DEVNET_RPC_URL` *(optional)*: Custom Solana Devnet RPC URL
- `OPENAI_API_KEY` *(optional)*: OpenAI-compatible key for enhanced conversational AI explanations

---

## Architecture
```
blinkshield/
├── packages/core/       # CoinGecko client, Solana RPC + Token-2022 TLV parser, Jupiter simulator, Risk Engine, Grounded AI Explainer
├── apps/api/            # Express 5 REST API + Solana Actions/Blinks (/actions.json, /api/actions/guard-swap) + Devnet Memo endpoint
└── apps/web/            # React 19 + Tailwind v4 UI (Simple / X-Ray Pro modes, Blink Card Preview, Wallet Adapter, Threat Lab)
```

---

## Screenshots & Demo

### 1. Live Pre-Swap Safety Scan (`SAFE TO SWAP` · CoinGecko Trending + Jupiter Simulation)
![BlinkShield Overview — Jupiter SAFE Verdict](docs/screenshots/blinkshield-overview.png)

### 2. Threat Lab Synthetic Rug Trap (`0/100 HIGH RISK · BLOCKED` · Token-2022 Extensions)
![BlinkShield Threat Lab — DANGER Hard-Stop Blocked](docs/screenshots/blinkshield-threat-lab.png)

### 3. Plain-English Beginner Cards, CoinGecko 24h OHLCV & Grounded AI Copilot
![BlinkShield 24h OHLCV Chart and Grounded AI Copilot](docs/screenshots/blinkshield-chart-copilot.png)

### Solana Actions / Blinks Endpoints
- `GET /actions.json` — Standard Solana Actions routing manifest mapping `/swap/*` and `/guard/*` to `/api/actions/guard-swap`
- `GET /api/actions/guard-swap?mint=<MINT>&amount=<SOL>` — Returns Action metadata with live CoinGecko reference price, pool liquidity, safety verdict badge, and Swap / Devnet Safety Receipt buttons
- `POST /api/actions/guard-swap?mint=<MINT>&amount=<SOL>` — Builds either a Jupiter swap transaction (when safe or explicitly overridden) or a zero-risk Solana Devnet Memo safety receipt

---

## License & Attribution
- Licensed under MIT.
- Token market prices, 24h OHLCV charts, trending Solana pools, DEX pool reserves, and RWA benchmark prices are powered by **[CoinGecko API](https://www.coingecko.com?utm_source=blinkshield&utm_medium=referral)** (with GeckoTerminal v2 fallback when running keyless).
