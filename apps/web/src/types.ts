export type Verdict = 'SAFE' | 'CAUTION' | 'DANGER';
export type Severity = 'pass' | 'info' | 'warn' | 'critical';

export interface EndpointTrace {
  source: 'coingecko' | 'geckoterminal' | 'solana-rpc' | 'jupiter';
  endpoint: string;
  cached: boolean;
  ok: boolean;
  latencyMs: number;
  note?: string;
}

export interface RiskCheckItem {
  id: string;
  category: string;
  label: string;
  plainTitle: string;
  plainDetail: string;
  proDetail: string;
  severity: Severity;
  pointsDelta: number;
  source: 'solana-rpc' | 'coingecko' | 'jupiter';
}

export interface OhlcvCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TokenSafetyReport {
  isSimulatedDemo?: boolean;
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
  beginnersGuide: {
    canYouBuy: string;
    canYouSell: string;
    hiddenFees: string;
    whaleRisk: string;
    bottomLine: string;
  };
  solana: {
    mint: string;
    programId: string;
    isToken2022: boolean;
    decimals: number;
    uiSupply: number;
    mintAuthority: string | null;
    freezeAuthority: string | null;
    knownRegulatedIssuer: string | null;
    extensions: {
      permanentDelegate: string | null;
      transferFeeBps: number | null;
      transferHookProgram: string | null;
      mintCloseAuthority: string | null;
      defaultAccountStateFrozen: boolean;
      nonTransferable: boolean;
    };
    topHolders: Array<{ address: string; uiAmount: number; pctOfSupply: number }>;
    top1HolderPct: number;
    top10HoldersPct: number;
  };
  market: {
    planUsed: 'pro' | 'demo' | 'keyless';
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
    primaryPool: {
      address: string;
      name: string;
      dex: string;
      reserveUsd: number;
      volume24hUsd: number;
      buys24h: number;
      sells24h: number;
      ageHours: number | null;
    } | null;
    pools: Array<{
      address: string;
      name: string;
      dex: string;
      reserveUsd: number;
      volume24hUsd: number;
      buys24h: number;
      sells24h: number;
      ageHours: number | null;
    }>;
    ohlcvHourly: OhlcvCandle[];
    realizedVolatility24hPct: number | null;
    rwaBenchmark: {
      rwaId: string;
      name: string;
      symbol: string;
      globalPriceUsd: number;
      solanaPriceUsd: number;
      premiumPct: number;
    } | null;
    coingeckoUrl: string;
  };
  simulation: {
    inputMint: string;
    outputMint: string;
    tradeSizeSol: number;
    outAmountUi: number;
    effectivePriceUsd: number | null;
    coingeckoRefPriceUsd: number | null;
    priceVsCoinGeckoPct: number | null;
    priceImpactPct: number | null;
    routeLabels: string[];
    reverseOutSol: number | null;
    roundTripLossPct: number | null;
    honeypotSuspected: boolean;
    error?: string;
  };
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
  source: 'coingecko' | 'geckoterminal';
}

export interface PresetToken {
  mint: string;
  symbol: string;
  name: string;
  tag: string;
}
