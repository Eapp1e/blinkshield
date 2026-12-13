import { z } from 'zod';

export const CoinGeckoPlanSchema = z.enum(['pro', 'demo', 'keyless']);
export type CoinGeckoPlan = z.infer<typeof CoinGeckoPlanSchema>;

export const SeveritySchema = z.enum(['pass', 'info', 'warn', 'critical']);
export type Severity = z.infer<typeof SeveritySchema>;

export const VerdictSchema = z.enum(['SAFE', 'CAUTION', 'DANGER']);
export type Verdict = z.infer<typeof VerdictSchema>;

export interface EndpointTrace {
  source: 'coingecko' | 'geckoterminal' | 'solana-rpc' | 'jupiter';
  endpoint: string;
  cached: boolean;
  ok: boolean;
  latencyMs: number;
  note?: string;
}

export interface Token2022Extensions {
  permanentDelegate: string | null;
  transferFeeBps: number | null;
  maxTransferFee: string | null;
  transferHookProgram: string | null;
  mintCloseAuthority: string | null;
  defaultAccountStateFrozen: boolean;
  nonTransferable: boolean;
}

export interface TokenHolderInfo {
  address: string;
  uiAmount: number;
  pctOfSupply: number;
}

export interface SolanaTokenSecurity {
  mint: string;
  programId: string;
  isToken2022: boolean;
  decimals: number;
  rawSupply: string;
  uiSupply: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  knownRegulatedIssuer: string | null;
  extensions: Token2022Extensions;
  topHolders: TokenHolderInfo[];
  top1HolderPct: number;
  top10HoldersPct: number;
}

export interface PoolSnapshot {
  address: string;
  name: string;
  dex: string;
  baseTokenPriceUsd: number | null;
  reserveUsd: number;
  volume24hUsd: number;
  buys24h: number;
  sells24h: number;
  buyers24h: number;
  sellers24h: number;
  poolCreatedAt: string | null;
  ageHours: number | null;
}

export interface OhlcvCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TradeSnapshot {
  txHash: string;
  kind: 'buy' | 'sell';
  volumeUsd: number;
  priceUsd: number;
  timestamp: string;
}

export interface RwaBenchmark {
  rwaId: string;
  name: string;
  symbol: string;
  assetType: string;
  globalPriceUsd: number;
  solanaPriceUsd: number;
  premiumPct: number;
}

export interface CoinGeckoMarketData {
  planUsed: CoinGeckoPlan;
  coinId: string | null;
  name: string;
  symbol: string;
  image: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  totalReserveUsd: number;
  poolCount: number;
  poolsFetchOk: boolean;
  primaryPool: PoolSnapshot | null;
  pools: PoolSnapshot[];
  ohlcvHourly: OhlcvCandle[];
  recentTrades: TradeSnapshot[];
  realizedVolatility24hPct: number | null;
  websites: string[];
  hasSocials: boolean;
  categories: string[];
  rwaBenchmark: RwaBenchmark | null;
  coingeckoUrl: string;
}

export interface JupiterSimulation {
  inputMint: string;
  outputMint: string;
  tradeSizeSol: number;
  inAmountRaw: string;
  outAmountRaw: string;
  outAmountUi: number;
  effectivePriceUsd: number | null;
  coingeckoRefPriceUsd: number | null;
  priceVsCoinGeckoPct: number | null;
  priceImpactPct: number | null;
  routeLabels: string[];
  reverseOutSol: number | null;
  roundTripLossPct: number | null;
  honeypotSuspected: boolean;
  quoteRaw: Record<string, unknown> | null;
  error?: string;
}

export interface RiskCheckItem {
  id: string;
  category: 'onchain' | 'liquidity' | 'execution' | 'distribution' | 'market';
  label: string;
  plainTitle: string;
  plainDetail: string;
  proDetail: string;
  severity: Severity;
  pointsDelta: number;
  source: 'solana-rpc' | 'coingecko' | 'jupiter';
}

export interface BeginnersGuide {
  canYouBuy: string;
  canYouSell: string;
  hiddenFees: string;
  whaleRisk: string;
  bottomLine: string;
}

export interface TokenSafetyReport {
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  verdict: Verdict;
  score: number;
  hardStopReasons: string[];
  checks: RiskCheckItem[];
  summarySimple: string;
  summaryPro: string;
  beginnersGuide: BeginnersGuide;
  solana: SolanaTokenSecurity;
  market: CoinGeckoMarketData;
  simulation: JupiterSimulation;
  provenance: EndpointTrace[];
  generatedAt: string;
}

export interface TrendingTokenSummary {
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  volume24hUsd: number;
  reserveUsd: number;
  dex: string;
  poolAddress: string;
  poolCreatedAt: string | null;
  source: 'coingecko' | 'geckoterminal';
}

export interface SearchTokenHit {
  mint: string | null;
  coinId: string | null;
  symbol: string;
  name: string;
  image: string | null;
  source: 'coingecko' | 'geckoterminal';
}
