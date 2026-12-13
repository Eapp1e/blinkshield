import type { EndpointTrace, JupiterSimulation } from './types.js';
import { WSOL_MINT } from './solana.js';

export interface JupiterClientOptions {
  apiBase?: string;
}

interface JupQuoteResponse {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct?: string;
  routePlan?: Array<{ swapInfo?: { label?: string } }>;
}

const LAMPORTS_PER_SOL = 1_000_000_000;

export class JupiterClient {
  private readonly apiBase: string;

  constructor(opts: JupiterClientOptions = {}) {
    this.apiBase = (opts.apiBase ?? 'https://lite-api.jup.ag/swap/v1').replace(/\/+$/, '');
  }

  private async fetchQuote(
    inputMint: string,
    outputMint: string,
    amountRaw: string,
    slippageBps: number,
    traces: EndpointTrace[],
    label: string,
  ): Promise<JupQuoteResponse | null> {
    const start = Date.now();
    const url = `${this.apiBase}/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amountRaw}&slippageBps=${slippageBps}`;
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        traces.push({
          source: 'jupiter',
          endpoint: label,
          cached: false,
          ok: false,
          latencyMs: Date.now() - start,
          note: `HTTP ${res.status}`,
        });
        return null;
      }
      const data = (await res.json()) as JupQuoteResponse;
      traces.push({
        source: 'jupiter',
        endpoint: label,
        cached: false,
        ok: true,
        latencyMs: Date.now() - start,
      });
      return data;
    } catch (err) {
      traces.push({
        source: 'jupiter',
        endpoint: label,
        cached: false,
        ok: false,
        latencyMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'quote failed',
      });
      return null;
    }
  }

  async simulateSwap(params: {
    outputMint: string;
    outputDecimals: number;
    tradeSizeSol: number;
    solPriceUsd: number | null;
    coingeckoTokenPriceUsd: number | null;
    traces: EndpointTrace[];
  }): Promise<JupiterSimulation> {
    const {
      outputMint,
      outputDecimals,
      tradeSizeSol,
      solPriceUsd,
      coingeckoTokenPriceUsd,
      traces,
    } = params;

    const inputMint =
      outputMint === WSOL_MINT
        ? 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' // USDC -> SOL if inspecting SOL itself
        : WSOL_MINT;

    const inAmountRaw =
      inputMint === WSOL_MINT
        ? String(Math.max(100_000, Math.round(tradeSizeSol * LAMPORTS_PER_SOL)))
        : String(Math.max(1_000_000, Math.round(tradeSizeSol * (solPriceUsd ?? 100) * 1_000_000)));

    const forward = await this.fetchQuote(
      inputMint,
      outputMint,
      inAmountRaw,
      50,
      traces,
      'GET /quote (forward)',
    );

    if (!forward || !forward.outAmount) {
      return {
        inputMint,
        outputMint,
        tradeSizeSol,
        inAmountRaw,
        outAmountRaw: '0',
        outAmountUi: 0,
        effectivePriceUsd: null,
        coingeckoRefPriceUsd: coingeckoTokenPriceUsd,
        priceVsCoinGeckoPct: null,
        priceImpactPct: null,
        routeLabels: [],
        reverseOutSol: null,
        roundTripLossPct: null,
        honeypotSuspected: false,
        quoteRaw: null,
        error: 'No executable Jupiter swap route found for this token',
      };
    }

    const outAmountUi = Number(forward.outAmount) / 10 ** outputDecimals;
    const inputUsd =
      inputMint === WSOL_MINT
        ? solPriceUsd
          ? tradeSizeSol * solPriceUsd
          : null
        : Number(inAmountRaw) / 1_000_000;

    const effectivePriceUsd =
      inputUsd !== null && outAmountUi > 0 ? inputUsd / outAmountUi : null;

    const priceVsCoinGeckoPct =
      effectivePriceUsd !== null && coingeckoTokenPriceUsd && coingeckoTokenPriceUsd > 0
        ? Number(
            (((effectivePriceUsd - coingeckoTokenPriceUsd) / coingeckoTokenPriceUsd) * 100).toFixed(2),
          )
        : null;

    const priceImpactPct =
      forward.priceImpactPct !== undefined
        ? Number((Math.abs(Number(forward.priceImpactPct)) * 100).toFixed(3))
        : null;

    const routeLabels = Array.from(
      new Set(
        (forward.routePlan ?? [])
          .map((leg) => leg.swapInfo?.label)
          .filter((x): x is string => Boolean(x)),
      ),
    );

    // Reverse quote: simulate selling the exact received tokens right back to detect sell-block / heavy tax
    const reverse = await this.fetchQuote(
      outputMint,
      inputMint,
      forward.outAmount,
      50,
      traces,
      'GET /quote (reverse sell check)',
    );

    let reverseOutSol: number | null = null;
    let roundTripLossPct: number | null = null;
    let honeypotSuspected = false;

    if (!reverse || !reverse.outAmount || BigInt(reverse.outAmount) === 0n) {
      honeypotSuspected = true;
    } else {
      const revRaw = Number(reverse.outAmount);
      const inRawNum = Number(inAmountRaw);
      reverseOutSol =
        inputMint === WSOL_MINT ? revRaw / LAMPORTS_PER_SOL : revRaw / 1_000_000;
      if (inRawNum > 0) {
        roundTripLossPct = Number((((inRawNum - revRaw) / inRawNum) * 100).toFixed(2));
        if (roundTripLossPct > 20) {
          honeypotSuspected = true;
        }
      }
    }

    return {
      inputMint,
      outputMint,
      tradeSizeSol,
      inAmountRaw,
      outAmountRaw: forward.outAmount,
      outAmountUi,
      effectivePriceUsd,
      coingeckoRefPriceUsd: coingeckoTokenPriceUsd,
      priceVsCoinGeckoPct,
      priceImpactPct,
      routeLabels,
      reverseOutSol,
      roundTripLossPct,
      honeypotSuspected,
      quoteRaw: forward as unknown as Record<string, unknown>,
    };
  }

  async buildSwapTransaction(params: {
    quoteResponse: Record<string, unknown>;
    userPublicKey: string;
  }): Promise<{ swapTransaction: string; lastValidBlockHeight?: number }> {
    const res = await fetch(`${this.apiBase}/swap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        quoteResponse: params.quoteResponse,
        userPublicKey: params.userPublicKey,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Jupiter /swap failed (${res.status}): ${txt.slice(0, 240)}`);
    }

    return (await res.json()) as { swapTransaction: string; lastValidBlockHeight?: number };
  }
}
