import { PublicKey } from '@solana/web3.js';
import { CoinGeckoClient, type CoinGeckoClientOptions } from './coingecko.js';
import { JupiterClient, type JupiterClientOptions } from './jupiter.js';
import { assessTokenRisk } from './risk-engine.js';
import { SolanaInspector, WSOL_MINT } from './solana.js';
import type {
  EndpointTrace,
  SearchTokenHit,
  TokenSafetyReport,
  TrendingTokenSummary,
} from './types.js';

export * from './types.js';
export { CoinGeckoClient } from './coingecko.js';
export { SolanaInspector, parseMintSecurityFromBuffer, WSOL_MINT } from './solana.js';
export { JupiterClient } from './jupiter.js';
export { assessTokenRisk } from './risk-engine.js';
export { explainTokenSafety, buildDeterministicAnswer, type LlmConfig } from './ai-explainer.js';

export interface BlinkShieldOptions {
  coingecko?: CoinGeckoClientOptions;
  solanaRpcUrl?: string;
  jupiter?: JupiterClientOptions;
}

const SYMBOL_SHORTCUTS: Record<string, string> = {
  SOL: WSOL_MINT,
  WSOL: WSOL_MINT,
  USDC: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  USDT: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
};

export function isValidSolanaAddress(input: string): boolean {
  try {
    new PublicKey(input.trim());
    return true;
  } catch {
    return false;
  }
}

export class BlinkShieldEngine {
  readonly coingecko: CoinGeckoClient;
  readonly solana: SolanaInspector;
  readonly jupiter: JupiterClient;
  private readonly reportCache = new Map<
    string,
    { expiresAt: number; report: TokenSafetyReport }
  >();

  constructor(opts: BlinkShieldOptions = {}) {
    this.coingecko = new CoinGeckoClient(opts.coingecko);
    this.solana = new SolanaInspector(opts.solanaRpcUrl);
    this.jupiter = new JupiterClient(opts.jupiter);
  }

  async resolveMint(queryOrMint: string, traces: EndpointTrace[]): Promise<string> {
    const clean = queryOrMint.trim();
    const upper = clean.toUpperCase();
    if (SYMBOL_SHORTCUTS[upper]) return SYMBOL_SHORTCUTS[upper];
    if (isValidSolanaAddress(clean)) return clean;

    const hits = await this.coingecko.searchSolanaTokens(clean, traces);
    const firstWithMint = hits.find((h) => h.mint && isValidSolanaAddress(h.mint));
    if (!firstWithMint?.mint) {
      throw new Error(`Could not resolve "${queryOrMint}" to a Solana token mint address.`);
    }
    return firstWithMint.mint;
  }

  async inspectToken(
    queryOrMint: string,
    tradeSizeSol = 0.5,
  ): Promise<TokenSafetyReport> {
    const traces: EndpointTrace[] = [];
    const mint = await this.resolveMint(queryOrMint, traces);
    const clampedTradeSize = Math.max(0.01, Math.min(1000, tradeSizeSol));
    const cacheKey = `${mint}:${clampedTradeSize}`;
    const cached = this.reportCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.report;
    }

    // Fetch Solana Mint Security and CoinGecko Market + SOL ref concurrently (lean 2-call CoinGecko flow)
    const [solanaSec, marketResult] = await Promise.all([
      this.solana.inspectMint(mint, traces),
      this.coingecko.inspectMarket(mint, traces),
    ]);
    const { market, solPriceUsd } = marketResult;

    const simulation = await this.jupiter.simulateSwap({
      outputMint: mint,
      outputDecimals: solanaSec.decimals,
      tradeSizeSol: clampedTradeSize,
      solPriceUsd,
      coingeckoTokenPriceUsd: market.priceUsd,
      traces,
    });

    const assessment = assessTokenRisk({
      solana: solanaSec,
      market,
      simulation,
    });

    const report: TokenSafetyReport = {
      mint,
      symbol: market.symbol,
      name: market.name,
      image: market.image,
      verdict: assessment.verdict,
      score: assessment.score,
      hardStopReasons: assessment.hardStopReasons,
      checks: assessment.checks,
      summarySimple: assessment.summarySimple,
      summaryPro: assessment.summaryPro,
      beginnersGuide: assessment.beginnersGuide,
      solana: solanaSec,
      market,
      simulation,
      provenance: traces,
      generatedAt: new Date().toISOString(),
    };
    this.reportCache.set(cacheKey, { expiresAt: Date.now() + 25_000, report });
    return report;
  }

  async getTrending(): Promise<{ items: TrendingTokenSummary[]; traces: EndpointTrace[] }> {
    const traces: EndpointTrace[] = [];
    const items = await this.coingecko.getTrendingSolana(traces);
    return { items, traces };
  }

  async search(query: string): Promise<{ items: SearchTokenHit[]; traces: EndpointTrace[] }> {
    const traces: EndpointTrace[] = [];
    const items = await this.coingecko.searchSolanaTokens(query, traces);
    return { items, traces };
  }
}
