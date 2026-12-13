import type {
  CoinGeckoMarketData,
  CoinGeckoPlan,
  EndpointTrace,
  OhlcvCandle,
  PoolSnapshot,
  RwaBenchmark,
  SearchTokenHit,
  TradeSnapshot,
  TrendingTokenSummary,
} from './types.js';

export interface CoinGeckoClientOptions {
  apiKey?: string;
  plan?: 'auto' | CoinGeckoPlan;
  cacheTtlMs?: number;
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const WSOL_MINT = 'So11111111111111111111111111111111111111112';

const KNOWN_SOLANA_MINTS: Record<string, { coinId: string; symbol: string; name: string }> = {
  [WSOL_MINT]: {
    coinId: 'solana',
    symbol: 'SOL',
    name: 'Solana',
  },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
    coinId: 'usd-coin',
    symbol: 'USDC',
    name: 'USD Coin',
  },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: {
    coinId: 'tether',
    symbol: 'USDT',
    name: 'Tether',
  },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: {
    coinId: 'jupiter-exchange-solana',
    symbol: 'JUP',
    name: 'Jupiter',
  },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: {
    coinId: 'bonk',
    symbol: 'BONK',
    name: 'Bonk',
  },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: {
    coinId: 'dogwifcoin',
    symbol: 'WIF',
    name: 'dogwifhat',
  },
};

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function computeHoursSince(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, (Date.now() - ms) / 3_600_000);
}

/**
 * Multi-tier CoinGecko API + GeckoTerminal v2 client with single-flight coalescing,
 * TTL caching, and 429 retry-once backoff. Supports Pro, free Demo, and keyless access.
 */
export class CoinGeckoClient {
  private readonly apiKey: string;
  private readonly plan: CoinGeckoPlan;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(opts: CoinGeckoClientOptions = {}) {
    this.apiKey = (opts.apiKey ?? '').trim();
    if (opts.plan && opts.plan !== 'auto') {
      this.plan = opts.plan;
    } else if (this.apiKey.startsWith('CG-')) {
      this.plan = 'demo';
    } else if (this.apiKey) {
      this.plan = 'pro';
    } else {
      this.plan = 'keyless';
    }
    this.cacheTtlMs = opts.cacheTtlMs ?? 60_000;
  }

  getPlan(): CoinGeckoPlan {
    return this.plan;
  }

  private async fetchJson<T>(
    source: 'coingecko' | 'geckoterminal',
    url: string,
    headers: Record<string, string>,
    traces: EndpointTrace[],
    displayEndpoint: string,
    ttlMs = this.cacheTtlMs,
  ): Promise<T | null> {
    const start = Date.now();
    const cached = this.cache.get(url);
    if (cached && cached.expiresAt > start) {
      traces.push({
        source,
        endpoint: displayEndpoint,
        cached: true,
        ok: true,
        latencyMs: 0,
      });
      return cached.value as T;
    }

    const existing = this.inFlight.get(url);
    if (existing) {
      const val = (await existing) as T | null;
      traces.push({
        source,
        endpoint: displayEndpoint,
        cached: true,
        ok: val !== null,
        latencyMs: Date.now() - start,
      });
      return val;
    }

    const reqPromise = (async (): Promise<T | null> => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(url, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'BlinkShield/1.0 (+https://github.com/Eapp1e/blinkshield)',
              ...headers,
            },
            signal: AbortSignal.timeout(10_000),
          });
          if (res.status === 429 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1200));
            continue;
          }
          if (!res.ok) {
            traces.push({
              source,
              endpoint: displayEndpoint,
              cached: false,
              ok: false,
              latencyMs: Date.now() - start,
              note: `HTTP ${res.status}`,
            });
            return null;
          }
          const data = (await res.json()) as T;
          this.cache.set(url, { expiresAt: Date.now() + ttlMs, value: data });
          traces.push({
            source,
            endpoint: displayEndpoint,
            cached: false,
            ok: true,
            latencyMs: Date.now() - start,
          });
          return data;
        } catch (err) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
            continue;
          }
          traces.push({
            source,
            endpoint: displayEndpoint,
            cached: false,
            ok: false,
            latencyMs: Date.now() - start,
            note: err instanceof Error ? err.message : 'fetch error',
          });
          return null;
        }
      }
      return null;
    })();

    this.inFlight.set(url, reqPromise);
    try {
      return await reqPromise;
    } finally {
      this.inFlight.delete(url);
    }
  }

  private cgBaseUrl(): string {
    return this.plan === 'pro'
      ? 'https://pro-api.coingecko.com/api/v3'
      : 'https://api.coingecko.com/api/v3';
  }

  private cgHeaders(): Record<string, string> {
    if (!this.apiKey) return {};
    return this.plan === 'pro'
      ? { 'x-cg-pro-api-key': this.apiKey }
      : { 'x-cg-demo-api-key': this.apiKey };
  }

  private async fetchOnchain<T>(
    onchainPath: string,
    traces: EndpointTrace[],
    ttlMs = this.cacheTtlMs,
  ): Promise<T | null> {
    if (this.plan !== 'keyless') {
      const cgUrl = `${this.cgBaseUrl()}/onchain${onchainPath}`;
      const res = await this.fetchJson<T>(
        'coingecko',
        cgUrl,
        this.cgHeaders(),
        traces,
        `/onchain${onchainPath.split('?')[0]}`,
        ttlMs,
      );
      if (res) return res;
    }

    const gtUrl = `https://api.geckoterminal.com/api/v2${onchainPath}`;
    return this.fetchJson<T>(
      'geckoterminal',
      gtUrl,
      {},
      traces,
      `geckoterminal${onchainPath.split('?')[0]}`,
      ttlMs,
    );
  }

  private parsePool(raw: Record<string, unknown>, includedDexMap: Map<string, string>): PoolSnapshot {
    const attrs = (raw.attributes ?? {}) as Record<string, unknown>;
    const rels = (raw.relationships ?? {}) as Record<string, Record<string, Record<string, unknown>>>;
    const dexId = String(rels?.dex?.data?.id ?? '');
    const dex = includedDexMap.get(dexId) ?? (dexId || 'Solana DEX');
    const tx24 = ((attrs.transactions as Record<string, Record<string, unknown>> | undefined)?.h24 ??
      {}) as Record<string, unknown>;
    const vol = (attrs.volume_usd ?? {}) as Record<string, unknown>;
    const createdAt = typeof attrs.pool_created_at === 'string' ? attrs.pool_created_at : null;
    const address = String(attrs.address ?? String(raw.id ?? '').replace(/^solana_/, ''));

    return {
      address,
      name: String(attrs.name ?? 'Unknown Pool'),
      dex,
      baseTokenPriceUsd: toNum(attrs.base_token_price_usd),
      reserveUsd: toNum(attrs.reserve_in_usd) ?? 0,
      volume24hUsd: toNum(vol.h24) ?? 0,
      buys24h: toNum(tx24.buys) ?? 0,
      sells24h: toNum(tx24.sells) ?? 0,
      buyers24h: toNum(tx24.buyers) ?? 0,
      sellers24h: toNum(tx24.sellers) ?? 0,
      poolCreatedAt: createdAt,
      ageHours: computeHoursSince(createdAt),
    };
  }

  async fetchSolAndTokenPrices(
    mint: string,
    traces: EndpointTrace[],
  ): Promise<{ solUsd: number | null; tokenEntry: Record<string, unknown> }> {
    const solPromise = this.fetchJson<{ solana?: Record<string, unknown> }>(
      'coingecko',
      `${this.cgBaseUrl()}/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true`,
      this.cgHeaders(),
      traces,
      '/simple/price (solana)',
      120_000,
    );

    const tokenPromise =
      mint === WSOL_MINT
        ? Promise.resolve<Record<string, Record<string, unknown>> | null>(null)
        : this.fetchJson<Record<string, Record<string, unknown>>>(
            'coingecko',
            `${this.cgBaseUrl()}/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true&include_24hr_change=true`,
            this.cgHeaders(),
            traces,
            '/simple/token_price/solana',
          );

    const [solResp, tokenResp] = await Promise.all([solPromise, tokenPromise]);
    const solUsd = toNum(solResp?.solana?.usd);
    const tokenEntry =
      mint === WSOL_MINT
        ? (solResp?.solana ?? {})
        : (tokenResp?.[mint] ?? tokenResp?.[mint.toLowerCase()] ?? {});
    return { solUsd, tokenEntry };
  }

  async inspectMarket(
    mint: string,
    traces: EndpointTrace[],
  ): Promise<{ market: CoinGeckoMarketData; solPriceUsd: number | null }> {
    const known = KNOWN_SOLANA_MINTS[mint];

    // Step 1: 2 lean primary calls (batched SOL+token simple price + single token-with-top-pools call)
    const [prices, tokenWithPoolsResp] = await Promise.all([
      this.fetchSolAndTokenPrices(mint, traces),
      this.fetchOnchain<{
        data?: { attributes?: Record<string, unknown> };
        included?: Array<Record<string, unknown>>;
      }>(`/networks/solana/tokens/${mint}?include=top_pools`, traces),
    ]);

    const tokenAttrs = (tokenWithPoolsResp?.data?.attributes ?? {}) as Record<string, unknown>;
    const includedItems = tokenWithPoolsResp?.included ?? [];

    const dexMap = new Map<string, string>();
    const rawPools: Array<Record<string, unknown>> = [];
    for (const item of includedItems) {
      if (item.type === 'dex' && item.id) {
        const a = (item.attributes ?? {}) as Record<string, unknown>;
        dexMap.set(String(item.id), String(a.name ?? item.id));
      } else if (item.type === 'pool') {
        rawPools.push(item);
      }
    }

    const poolsFetchOk = Boolean(tokenWithPoolsResp?.data);
    const pools = rawPools
      .map((p) => this.parsePool(p, dexMap))
      .sort((a, b) => b.reserveUsd - a.reserveUsd);
    const primaryPool = pools[0] ?? null;

    // Optional info call only when socials/websites aren't in token attributes & plan is keyed (or if pools missing)
    const infoResp =
      this.plan !== 'keyless'
        ? await this.fetchOnchain<{ data?: { attributes?: Record<string, unknown> } }>(
            `/networks/solana/tokens/${mint}/info`,
            traces,
          )
        : null;
    const infoAttrs = (infoResp?.data?.attributes ?? {}) as Record<string, unknown>;

    const simpleEntry = prices.tokenEntry;
    const coinId =
      (typeof tokenAttrs.coingecko_coin_id === 'string' && tokenAttrs.coingecko_coin_id) ||
      (typeof infoAttrs.coingecko_coin_id === 'string' && infoAttrs.coingecko_coin_id) ||
      known?.coinId ||
      null;

    const name =
      (typeof tokenAttrs.name === 'string' && tokenAttrs.name) ||
      (typeof infoAttrs.name === 'string' && infoAttrs.name) ||
      known?.name ||
      primaryPool?.name.split('/')[0]?.trim() ||
      'Unknown Solana Token';

    const symbol =
      (typeof tokenAttrs.symbol === 'string' && tokenAttrs.symbol.toUpperCase()) ||
      (typeof infoAttrs.symbol === 'string' && infoAttrs.symbol.toUpperCase()) ||
      known?.symbol ||
      'TOKEN';

    const image =
      (typeof tokenAttrs.image_url === 'string' && tokenAttrs.image_url) ||
      (typeof infoAttrs.image_url === 'string' && infoAttrs.image_url) ||
      null;

    const priceUsd =
      toNum(simpleEntry.usd) ??
      toNum(tokenAttrs.price_usd) ??
      primaryPool?.baseTokenPriceUsd ??
      null;

    const priceChange24hPct = toNum(simpleEntry.usd_24h_change) ?? null;

    const marketCapUsd =
      toNum(simpleEntry.usd_market_cap) ?? toNum(tokenAttrs.market_cap_usd) ?? null;

    const fdvUsd = toNum(tokenAttrs.fdv_usd) ?? toNum(infoAttrs.fdv_usd) ?? null;

    const poolVolSum = pools.reduce((acc, p) => acc + p.volume24hUsd, 0);
    const tokenAttrVol = toNum(
      (tokenAttrs.volume_usd as Record<string, unknown> | undefined)?.h24,
    );
    const volume24hUsd =
      toNum(simpleEntry.usd_24h_vol) ?? tokenAttrVol ?? (poolVolSum > 0 ? poolVolSum : null);

    const totalReserveUsd =
      toNum(tokenAttrs.total_reserve_in_usd) ??
      pools.reduce((acc, p) => acc + p.reserveUsd, 0);

    // Step 2: Pull hourly OHLCV + recent trades sequentially/lightly only if primaryPool is known
    let ohlcvHourly: OhlcvCandle[] = [];
    let recentTrades: TradeSnapshot[] = [];
    let realizedVolatility24hPct: number | null = null;

    if (primaryPool) {
      const ohlcvResp = await this.fetchOnchain<{
        data?: { attributes?: { ohlcv_list?: number[][] } };
      }>(`/networks/solana/pools/${primaryPool.address}/ohlcv/hour?limit=24`, traces, 90_000);

      const rawOhlcv = ohlcvResp?.data?.attributes?.ohlcv_list ?? [];
      ohlcvHourly = rawOhlcv
        .map((row) => ({
          ts: Number(row[0] ?? 0),
          open: Number(row[1] ?? 0),
          high: Number(row[2] ?? 0),
          low: Number(row[3] ?? 0),
          close: Number(row[4] ?? 0),
          volume: Number(row[5] ?? 0),
        }))
        .filter((c) => c.ts > 0 && c.close > 0)
        .sort((a, b) => a.ts - b.ts);

      if (ohlcvHourly.length >= 3) {
        const returns: number[] = [];
        for (let i = 1; i < ohlcvHourly.length; i++) {
          const prev = ohlcvHourly[i - 1].close;
          const curr = ohlcvHourly[i].close;
          if (prev > 0 && curr > 0) returns.push(Math.log(curr / prev));
        }
        if (returns.length >= 2) {
          const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
          const variance =
            returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);
          realizedVolatility24hPct = Number(
            (Math.sqrt(variance) * Math.sqrt(24) * 100).toFixed(2),
          );
        }
      }

      if (this.plan !== 'keyless') {
        const tradesResp = await this.fetchOnchain<{
          data?: Array<{ attributes?: Record<string, unknown> }>;
        }>(`/networks/solana/pools/${primaryPool.address}/trades`, traces, 60_000);
        recentTrades = (tradesResp?.data ?? []).slice(0, 12).map((item) => {
          const a = item.attributes ?? {};
          return {
            txHash: String(a.tx_hash ?? ''),
            kind: a.kind === 'sell' ? 'sell' : 'buy',
            volumeUsd: toNum(a.volume_in_usd) ?? 0,
            priceUsd: toNum(a.price_to_in_usd) ?? 0,
            timestamp: String(a.block_timestamp ?? ''),
          };
        });
      }
    }

    const websites = Array.isArray(infoAttrs.websites)
      ? infoAttrs.websites.map(String).filter(Boolean)
      : [];
    const hasSocials = Boolean(
      websites.length > 0 ||
        infoAttrs.twitter_handle ||
        infoAttrs.telegram_handle ||
        infoAttrs.discord_url ||
        coinId,
    );

    // Optional RWA global fair-value cross-check (cached 10 minutes, skipped if symbol is generic)
    let rwaBenchmark: RwaBenchmark | null = null;
    if (priceUsd && priceUsd > 0 && symbol.length >= 3 && !known) {
      const rwasResp = await this.fetchJson<Array<Record<string, unknown>>>(
        'coingecko',
        `${this.cgBaseUrl()}/rwas/markets?vs_currency=usd&per_page=50`,
        this.cgHeaders(),
        traces,
        '/rwas/markets',
        600_000,
      );
      if (Array.isArray(rwasResp)) {
        const cleanSym = symbol.replace(/^[WX]/, '').toLowerCase();
        const matched = rwasResp.find((r) => {
          const rs = String(r.symbol ?? '').toLowerCase();
          return rs === symbol.toLowerCase() || (cleanSym.length >= 3 && rs === cleanSym);
        });
        const rwaPrice = toNum(
          (matched?.tokenized_market_data as Record<string, unknown> | undefined)?.current_price,
        );
        if (matched && rwaPrice && rwaPrice > 0) {
          const premiumPct = Number((((priceUsd - rwaPrice) / rwaPrice) * 100).toFixed(2));
          if (Math.abs(premiumPct) < 50) {
            rwaBenchmark = {
              rwaId: String(matched.id ?? ''),
              name: String(matched.name ?? ''),
              symbol: String(matched.symbol ?? '').toUpperCase(),
              assetType: String(matched.asset_type ?? 'rwa'),
              globalPriceUsd: rwaPrice,
              solanaPriceUsd: priceUsd,
              premiumPct,
            };
          }
        }
      }
    }

    const coingeckoUrl = coinId
      ? `https://www.coingecko.com/en/coins/${coinId}`
      : `https://www.geckoterminal.com/solana/pools/${primaryPool?.address ?? mint}`;

    return {
      solPriceUsd: prices.solUsd,
      market: {
        planUsed: this.plan,
        coinId,
        name,
        symbol,
        image,
        priceUsd,
        priceChange24hPct,
        marketCapUsd,
        fdvUsd,
        volume24hUsd,
        totalReserveUsd,
        poolCount: pools.length,
        poolsFetchOk,
        primaryPool,
        pools: pools.slice(0, 6),
        ohlcvHourly,
        recentTrades,
        realizedVolatility24hPct,
        websites,
        hasSocials,
        categories: [],
        rwaBenchmark,
        coingeckoUrl,
      },
    };
  }

  async getTrendingSolana(traces: EndpointTrace[]): Promise<TrendingTokenSummary[]> {
    const resp = await this.fetchOnchain<{
      data?: Array<Record<string, unknown>>;
      included?: Array<Record<string, unknown>>;
    }>('/networks/solana/trending_pools?include=base_token,dex&page=1', traces, 60_000);

    const tokenMap = new Map<
      string,
      { address: string; symbol: string; name: string; image: string | null }
    >();
    const dexMap = new Map<string, string>();
    for (const item of resp?.included ?? []) {
      const attrs = (item.attributes ?? {}) as Record<string, unknown>;
      if (item.type === 'token' && item.id) {
        tokenMap.set(String(item.id), {
          address: String(attrs.address ?? ''),
          symbol: String(attrs.symbol ?? '').toUpperCase(),
          name: String(attrs.name ?? ''),
          image: typeof attrs.image_url === 'string' ? attrs.image_url : null,
        });
      } else if (item.type === 'dex' && item.id) {
        dexMap.set(String(item.id), String(attrs.name ?? item.id));
      }
    }

    const out: TrendingTokenSummary[] = [];
    const seenMints = new Set<string>();
    for (const pool of resp?.data ?? []) {
      const attrs = (pool.attributes ?? {}) as Record<string, unknown>;
      const rels = (pool.relationships ?? {}) as Record<
        string,
        Record<string, Record<string, unknown>>
      >;
      const baseId = String(rels?.base_token?.data?.id ?? '');
      const dexId = String(rels?.dex?.data?.id ?? '');
      const tok = tokenMap.get(baseId);
      const mint = tok?.address || baseId.replace(/^solana_/, '');
      if (!mint || seenMints.has(mint)) continue;
      seenMints.add(mint);

      const vol = (attrs.volume_usd ?? {}) as Record<string, unknown>;
      const pct = (attrs.price_change_percentage ?? {}) as Record<string, unknown>;

      out.push({
        mint,
        symbol: tok?.symbol || String(attrs.name ?? 'TOKEN').split('/')[0].trim(),
        name: tok?.name || String(attrs.name ?? 'Solana Token'),
        image: tok?.image ?? null,
        priceUsd: toNum(attrs.base_token_price_usd),
        priceChange24hPct: toNum(pct.h24),
        volume24hUsd: toNum(vol.h24) ?? 0,
        reserveUsd: toNum(attrs.reserve_in_usd) ?? 0,
        dex: dexMap.get(dexId) ?? (dexId || 'Solana DEX'),
        poolAddress: String(attrs.address ?? ''),
        poolCreatedAt: typeof attrs.pool_created_at === 'string' ? attrs.pool_created_at : null,
        source: this.plan === 'keyless' ? 'geckoterminal' : 'coingecko',
      });
      if (out.length >= 12) break;
    }
    return out;
  }

  async searchSolanaTokens(query: string, traces: EndpointTrace[]): Promise<SearchTokenHit[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const lower = trimmed.toLowerCase();
    const hits: SearchTokenHit[] = [];
    for (const [mint, info] of Object.entries(KNOWN_SOLANA_MINTS)) {
      if (
        info.symbol.toLowerCase().includes(lower) ||
        info.name.toLowerCase().includes(lower) ||
        mint === trimmed
      ) {
        hits.push({
          mint,
          coinId: info.coinId,
          symbol: info.symbol,
          name: info.name,
          image: null,
          source: 'coingecko',
        });
      }
    }

    const poolsSearch = await this.fetchOnchain<{
      data?: Array<Record<string, unknown>>;
      included?: Array<Record<string, unknown>>;
    }>(
      `/search/pools?query=${encodeURIComponent(trimmed)}&network=solana&include=base_token&page=1`,
      traces,
      30_000,
    );

    const tokenMap = new Map<
      string,
      { address: string; symbol: string; name: string; image: string | null }
    >();
    for (const item of poolsSearch?.included ?? []) {
      if (item.type === 'token' && item.id) {
        const a = (item.attributes ?? {}) as Record<string, unknown>;
        tokenMap.set(String(item.id), {
          address: String(a.address ?? ''),
          symbol: String(a.symbol ?? '').toUpperCase(),
          name: String(a.name ?? ''),
          image: typeof a.image_url === 'string' ? a.image_url : null,
        });
      }
    }

    const seen = new Set(hits.map((h) => h.mint).filter(Boolean) as string[]);
    for (const pool of poolsSearch?.data ?? []) {
      const rels = (pool.relationships ?? {}) as Record<
        string,
        Record<string, Record<string, unknown>>
      >;
      const baseId = String(rels?.base_token?.data?.id ?? '');
      const tok = tokenMap.get(baseId);
      if (tok?.address && !seen.has(tok.address)) {
        seen.add(tok.address);
        hits.push({
          mint: tok.address,
          coinId: null,
          symbol: tok.symbol,
          name: tok.name,
          image: tok.image,
          source: this.plan === 'keyless' ? 'geckoterminal' : 'coingecko',
        });
      }
      if (hits.length >= 10) break;
    }

    return hits;
  }
}
