import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import {
  ACTIONS_CORS_HEADERS,
  actionCorsMiddleware,
  createPostResponse,
  MEMO_PROGRAM_ID,
} from '@solana/actions';
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  BlinkShieldEngine,
  WSOL_MINT,
  explainTokenSafety,
  isValidSolanaAddress,
  type TokenSafetyReport,
} from '@blinkshield/core';

export interface AppConfig {
  coingeckoApiKey?: string;
  coingeckoPlan?: 'auto' | 'pro' | 'demo' | 'keyless';
  solanaRpcUrl?: string;
  solanaDevnetRpcUrl?: string;
  jupiterApiBase?: string;
  publicBaseUrl?: string;
  openaiApiKey?: string;
  openaiBaseUrl?: string;
  openaiModel?: string;
  engine?: BlinkShieldEngine;
}

const PRESET_TOKENS = [
  {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    symbol: 'JUP',
    name: 'Jupiter',
    tag: 'Established DeFi',
  },
  {
    mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    symbol: 'BONK',
    name: 'Bonk',
    tag: 'Community Meme',
  },
  {
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    symbol: 'USDC',
    name: 'USD Coin',
    tag: 'Regulated Stablecoin',
  },
  {
    mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    symbol: 'WIF',
    name: 'dogwifhat',
    tag: 'High-Volume Token',
  },
  {
    mint: WSOL_MINT,
    symbol: 'SOL',
    name: 'Wrapped SOL',
    tag: 'Native Asset',
  },
];

function buildBlinkShieldSvgIcon(verdict: TokenSafetyReport['verdict']): string {
  const color =
    verdict === 'SAFE' ? '#22c55e' : verdict === 'CAUTION' ? '#f59e0b' : '#ef4444';
  const label = verdict;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="96" fill="#090d16"/>
    <path d="M256 64 L416 128 V248 C416 350 344 424 256 456 C168 424 96 350 96 248 V128 Z" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="18"/>
    <text x="256" y="252" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="56" font-weight="800" fill="#f8fafc">BLINKSHIELD</text>
    <text x="256" y="318" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="800" fill="${color}">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function createApp(config: AppConfig = {}): Express {
  const engine =
    config.engine ??
    new BlinkShieldEngine({
      coingecko: {
        apiKey: config.coingeckoApiKey,
        plan: config.coingeckoPlan ?? 'auto',
      },
      solanaRpcUrl: config.solanaRpcUrl,
      jupiter: { apiBase: config.jupiterApiBase },
    });

  const devnetConn = new Connection(
    config.solanaDevnetRpcUrl || 'https://api.devnet.solana.com',
    'confirmed',
  );

  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Ensure Solana Actions endpoints carry required Blink CORS headers
  app.use(['/actions.json', '/api/actions'], actionCorsMiddleware({}));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'BlinkShield API',
      coingeckoPlan: engine.coingecko.getPlan(),
      hasLlmConfigured: Boolean(config.openaiApiKey),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/presets', (_req: Request, res: Response) => {
    res.json({ presets: PRESET_TOKENS });
  });

  /**
   * Synthetic Threat Lab simulation (explicitly labeled as a test fixture, not a live token)
   * so users and judges can test DANGER blocking, Token-2022 Permanent Delegate detection,
   * and Devnet Safety Receipt logging in 1 click without hunting for live scams.
   */
  app.get('/api/demo/threat-lab', async (_req: Request, res: Response) => {
    const { assessTokenRisk } = await import('@blinkshield/core');
    const solana = {
      mint: 'Simu1atedTrap1111111111111111111111111111111',
      programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
      isToken2022: true,
      decimals: 6,
      rawSupply: '1000000000000000',
      uiSupply: 1_000_000_000,
      mintAuthority: 'AttackerMintAuth1111111111111111111111111111',
      freezeAuthority: 'AttackerFreeze11111111111111111111111111111',
      knownRegulatedIssuer: null,
      extensions: {
        permanentDelegate: 'AttackerDelegate111111111111111111111111111',
        transferFeeBps: 1500,
        maxTransferFee: '500000000000',
        transferHookProgram: 'HookProg11111111111111111111111111111111111',
        mintCloseAuthority: null,
        defaultAccountStateFrozen: false,
        nonTransferable: false,
      },
      topHolders: [
        { address: 'WhaleVault111111111111111111111111111111111', uiAmount: 550_000_000, pctOfSupply: 55 },
        { address: 'WhaleVault222222222222222222222222222222222', uiAmount: 240_000_000, pctOfSupply: 24 },
      ],
      top1HolderPct: 55,
      top10HoldersPct: 79,
    };
    const market = {
      planUsed: engine.coingecko.getPlan(),
      coinId: null,
      name: 'Simulated Rug Trap (Threat Lab)',
      symbol: 'SIMTRAP',
      image: null,
      priceUsd: 0.0042,
      priceChange24hPct: 420.5,
      marketCapUsd: null,
      fdvUsd: 4_200_000,
      volume24hUsd: 89_000,
      totalReserveUsd: 11_400,
      poolCount: 1,
      poolsFetchOk: true,
      primaryPool: {
        address: 'SimPool111111111111111111111111111111111111',
        name: 'SIMTRAP / SOL',
        dex: 'Raydium (Simulated)',
        baseTokenPriceUsd: 0.0042,
        reserveUsd: 11_400,
        volume24hUsd: 89_000,
        buys24h: 410,
        sells24h: 12,
        buyers24h: 390,
        sellers24h: 4,
        poolCreatedAt: new Date(Date.now() - 45 * 60_000).toISOString(),
        ageHours: 0.75,
      },
      pools: [],
      ohlcvHourly: [],
      recentTrades: [],
      realizedVolatility24hPct: 145.2,
      websites: [],
      hasSocials: false,
      categories: [],
      rwaBenchmark: null,
      coingeckoUrl: 'https://www.coingecko.com',
    };
    const simulation = {
      inputMint: WSOL_MINT,
      outputMint: solana.mint,
      tradeSizeSol: 0.5,
      inAmountRaw: '500000000',
      outAmountRaw: '5500000000',
      outAmountUi: 5500,
      effectivePriceUsd: 0.0052,
      coingeckoRefPriceUsd: 0.0042,
      priceVsCoinGeckoPct: 23.8,
      priceImpactPct: 18.4,
      routeLabels: ['Simulated Pool'],
      reverseOutSol: 0.31,
      roundTripLossPct: 38.0,
      honeypotSuspected: true,
      quoteRaw: null,
    };
    const assessment = assessTokenRisk({ solana, market, simulation });
    res.json({
      isSimulatedDemo: true,
      mint: solana.mint,
      symbol: market.symbol,
      name: market.name,
      image: null,
      ...assessment,
      solana,
      market,
      simulation,
      provenance: [
        {
          source: 'solana-rpc',
          endpoint: 'Synthetic Token-2022 Threat Lab Fixture',
          cached: true,
          ok: true,
          latencyMs: 0,
          note: 'Demo test case',
        },
      ],
      generatedAt: new Date().toISOString(),
    });
  });

  app.get('/api/trending', async (_req: Request, res: Response) => {
    try {
      const data = await engine.getTrending();
      res.json({
        ...data,
        attribution: 'Market & pool data powered by CoinGecko API / GeckoTerminal',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load trending Solana pools',
      });
    }
  });

  app.get('/api/search', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? '').trim();
    if (!q) {
      res.json({ items: [], traces: [] });
      return;
    }
    try {
      const data = await engine.search(q);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Token search failed',
      });
    }
  });

  app.get('/api/inspect', async (req: Request, res: Response) => {
    const q = String(req.query.q ?? req.query.mint ?? '').trim();
    const tradeSizeSol = Number(req.query.tradeSizeSol ?? req.query.amount ?? 0.5);
    if (!q) {
      res.status(400).json({ error: 'Query parameter "q" (mint address or symbol) is required.' });
      return;
    }
    try {
      const report = await engine.inspectToken(
        q,
        Number.isFinite(tradeSizeSol) ? tradeSizeSol : 0.5,
      );
      res.json(report);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to inspect token',
      });
    }
  });

  app.post('/api/ai/explain', async (req: Request, res: Response) => {
    const { mint, tradeSizeSol, question, llmApiKey, llmBaseUrl, llmModel } = (req.body ??
      {}) as {
      mint?: string;
      tradeSizeSol?: number;
      question?: string;
      llmApiKey?: string;
      llmBaseUrl?: string;
      llmModel?: string;
    };

    if (!mint || !mint.trim()) {
      res.status(400).json({ error: '"mint" is required.' });
      return;
    }

    try {
      const report = await engine.inspectToken(mint, Number(tradeSizeSol ?? 0.5));
      const explanation = await explainTokenSafety(report, question, {
        apiKey: llmApiKey || config.openaiApiKey,
        baseUrl: llmBaseUrl || config.openaiBaseUrl,
        model: llmModel || config.openaiModel,
      });
      res.json({
        mint: report.mint,
        symbol: report.symbol,
        verdict: report.verdict,
        score: report.score,
        ...explanation,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'AI explanation failed',
      });
    }
  });

  app.post('/api/swap/build', async (req: Request, res: Response) => {
    const {
      outputMint,
      tradeSizeSol = 0.1,
      userPublicKey,
      allowDangerousOverride = false,
    } = (req.body ?? {}) as {
      outputMint?: string;
      tradeSizeSol?: number;
      userPublicKey?: string;
      allowDangerousOverride?: boolean;
    };

    if (!outputMint || !isValidSolanaAddress(outputMint)) {
      res.status(400).json({ error: 'Valid "outputMint" address is required.' });
      return;
    }
    if (!userPublicKey || !isValidSolanaAddress(userPublicKey)) {
      res.status(400).json({ error: 'Valid "userPublicKey" Solana wallet address is required.' });
      return;
    }

    try {
      const report = await engine.inspectToken(outputMint, Number(tradeSizeSol));
      if (report.verdict === 'DANGER' && !allowDangerousOverride) {
        res.status(403).json({
          blocked: true,
          verdict: report.verdict,
          score: report.score,
          hardStopReasons: report.hardStopReasons,
          error: `BlinkShield blocked swap: ${report.hardStopReasons[0] ?? 'Critical safety risk detected.'}`,
        });
        return;
      }
      if (!report.simulation.quoteRaw) {
        res.status(422).json({
          error: report.simulation.error || 'No executable Jupiter swap route available.',
        });
        return;
      }
      const swapTx = await engine.jupiter.buildSwapTransaction({
        quoteResponse: report.simulation.quoteRaw,
        userPublicKey,
      });
      res.json({
        verdict: report.verdict,
        score: report.score,
        simulation: report.simulation,
        ...swapTx,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to build swap transaction',
      });
    }
  });

  /**
   * Builds an unsigned Solana Devnet Memo transaction attesting the exact
   * BlinkShield safety check so judges can test real wallet signing on Devnet for free.
   */
  app.post('/api/attest/devnet', async (req: Request, res: Response) => {
    const { mint, userPublicKey, verdict, score } = (req.body ?? {}) as {
      mint?: string;
      userPublicKey?: string;
      verdict?: string;
      score?: number;
    };

    if (!mint || !isValidSolanaAddress(mint)) {
      res.status(400).json({ error: 'Valid "mint" is required.' });
      return;
    }
    if (!userPublicKey || !isValidSolanaAddress(userPublicKey)) {
      res.status(400).json({ error: 'Valid "userPublicKey" is required.' });
      return;
    }

    try {
      const payer = new PublicKey(userPublicKey);
      const { blockhash, lastValidBlockHeight } = await devnetConn.getLatestBlockhash('confirmed');
      const memoPayload = JSON.stringify({
        app: 'BlinkShield',
        mint,
        verdict: verdict ?? 'CHECKED',
        score: Number(score ?? 0),
        source: 'CoinGecko+SolanaRPC+Jupiter',
        ts: new Date().toISOString(),
      });

      const tx = new Transaction({
        feePayer: payer,
        recentBlockhash: blockhash,
      }).add(
        new TransactionInstruction({
          keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
          programId: new PublicKey(MEMO_PROGRAM_ID),
          data: Buffer.from(memoPayload, 'utf8'),
        }),
      );

      res.json({
        network: 'devnet',
        memoPayload,
        lastValidBlockHeight,
        transaction: tx.serialize({ requireAllSignatures: false }).toString('base64'),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to build Devnet attestation tx',
      });
    }
  });

  // ── Solana Actions / Blinks Specification ──────────────────────────────────
  app.get('/actions.json', (_req: Request, res: Response) => {
    res.set(ACTIONS_CORS_HEADERS).json({
      rules: [
        { pathPattern: '/swap/*', apiPath: '/api/actions/guard-swap?mint=$1' },
        { pathPattern: '/inspect/*', apiPath: '/api/actions/guard-swap?mint=$1' },
        { pathPattern: '/api/actions/**', apiPath: '/api/actions/**' },
      ],
    });
  });

  app.get('/api/actions/guard-swap', async (req: Request, res: Response) => {
    const mintInput = String(req.query.mint ?? 'JUP').trim();
    const amount = Number(req.query.amount ?? 0.25);
    const mode = String(req.query.mode ?? 'mainnet');
    const baseHref = `/api/actions/guard-swap?mint=${encodeURIComponent(mintInput)}&mode=${encodeURIComponent(mode)}`;

    try {
      const report = await engine.inspectToken(
        mintInput,
        Number.isFinite(amount) && amount > 0 ? amount : 0.25,
      );
      const priceStr =
        report.market.priceUsd !== null ? `$${report.market.priceUsd.toPrecision(4)}` : 'N/A';
      const liqStr = `$${Math.round(report.market.totalReserveUsd).toLocaleString('en-US')}`;
      const badge =
        report.verdict === 'SAFE'
          ? `✅ SAFE (${report.score}/100)`
          : report.verdict === 'CAUTION'
            ? `⚠️ CAUTION (${report.score}/100)`
            : `🛑 DANGER (${report.score}/100)`;

      const actions =
        report.verdict === 'DANGER'
          ? [
              {
                type: 'transaction' as const,
                label: `Record Safety Block on Devnet (0 SOL Risk)`,
                href: `${baseHref}&amount=0.1&attestOnly=true`,
              },
              {
                type: 'transaction' as const,
                label: `⚠️ Override Danger & Swap {amount} SOL`,
                href: `${baseHref}&amount={amount}&override=true`,
                parameters: [
                  {
                    name: 'amount',
                    label: 'SOL amount (DANGER token)',
                    required: true,
                  },
                ],
              },
            ]
          : [
              {
                type: 'transaction' as const,
                label: `Safe Swap 0.1 SOL → ${report.symbol}`,
                href: `${baseHref}&amount=0.1`,
              },
              {
                type: 'transaction' as const,
                label: `Safe Swap 0.5 SOL → ${report.symbol}`,
                href: `${baseHref}&amount=0.5`,
              },
              {
                type: 'transaction' as const,
                label: `Custom SOL → ${report.symbol}`,
                href: `${baseHref}&amount={amount}`,
                parameters: [
                  {
                    name: 'amount',
                    label: 'Enter SOL amount',
                    required: true,
                  },
                ],
              },
            ];

      res.set(ACTIONS_CORS_HEADERS).json({
        type: 'action',
        icon: report.image || buildBlinkShieldSvgIcon(report.verdict),
        title: `BlinkShield ${badge} · ${report.name} (${report.symbol})`,
        description: `${report.summarySimple} | CoinGecko Ref: ${priceStr} · Pool Liquidity: ${liqStr} · Data powered by CoinGecko API + Solana RPC + Jupiter.`,
        label: `Swap ${report.symbol}`,
        links: { actions },
      });
    } catch (err) {
      res.set(ACTIONS_CORS_HEADERS).status(400).json({
        message: err instanceof Error ? err.message : 'Unable to inspect token for Blink',
      });
    }
  });

  app.post('/api/actions/guard-swap', async (req: Request, res: Response) => {
    const account = String((req.body as { account?: string } | undefined)?.account ?? '').trim();
    const mintInput = String(req.query.mint ?? 'JUP').trim();
    const amount = Number(req.query.amount ?? 0.1);
    const override = String(req.query.override ?? 'false') === 'true';
    const attestOnly = String(req.query.attestOnly ?? 'false') === 'true';

    if (!account || !isValidSolanaAddress(account)) {
      res.set(ACTIONS_CORS_HEADERS).status(400).json({ message: 'Valid Solana "account" required.' });
      return;
    }

    try {
      const report = await engine.inspectToken(
        mintInput,
        Number.isFinite(amount) && amount > 0 ? amount : 0.1,
      );

      if (attestOnly || (report.verdict === 'DANGER' && !override)) {
        const payer = new PublicKey(account);
        const { blockhash } = await devnetConn.getLatestBlockhash('confirmed');
        const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(
          new TransactionInstruction({
            keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
            programId: new PublicKey(MEMO_PROGRAM_ID),
            data: Buffer.from(
              `BlinkShield|${report.mint}|${report.verdict}|${report.score}|CoinGecko`,
              'utf8',
            ),
          }),
        );
        const payload = await createPostResponse({
          fields: {
            type: 'transaction',
            transaction: tx,
            message: `BlinkShield recorded ${report.verdict} (${report.score}/100) safety receipt on Solana Devnet.`,
          },
        });
        res.set(ACTIONS_CORS_HEADERS).json(payload);
        return;
      }

      if (!report.simulation.quoteRaw) {
        res.set(ACTIONS_CORS_HEADERS).status(422).json({
          message: report.simulation.error || 'No executable Jupiter route.',
        });
        return;
      }

      const swapTx = await engine.jupiter.buildSwapTransaction({
        quoteResponse: report.simulation.quoteRaw,
        userPublicKey: account,
      });

      res.set(ACTIONS_CORS_HEADERS).json({
        type: 'transaction',
        transaction: swapTx.swapTransaction,
        message: `BlinkShield ${report.verdict} (${report.score}/100): Swapping ${amount} SOL for ~${report.simulation.outAmountUi.toPrecision(4)} ${report.symbol} via Jupiter.`,
      });
    } catch (err) {
      res.set(ACTIONS_CORS_HEADERS).status(400).json({
        message: err instanceof Error ? err.message : 'Action post failed',
      });
    }
  });

  // Serve built frontend when present
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const webDist = path.resolve(__dirname, '../../web/dist');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }

  return app;
}
