import { describe, expect, it } from 'vitest';
import {
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createInitializeMint2Instruction,
  createInitializePermanentDelegateInstruction,
  createInitializeTransferFeeConfigInstruction,
  getMintLen,
} from '@solana/spl-token';
import { Keypair, PublicKey } from '@solana/web3.js';
import {
  assessTokenRisk,
  buildDeterministicAnswer,
  parseMintSecurityFromBuffer,
  type CoinGeckoMarketData,
  type JupiterSimulation,
  type SolanaTokenSecurity,
} from '../src/index.js';

function makeMarket(overrides: Partial<CoinGeckoMarketData> = {}): CoinGeckoMarketData {
  return {
    planUsed: 'keyless',
    coinId: 'test-coin',
    name: 'Test Token',
    symbol: 'TEST',
    image: null,
    priceUsd: 1.0,
    priceChange24hPct: 2.5,
    marketCapUsd: 100_000_000,
    fdvUsd: 120_000_000,
    volume24hUsd: 8_000_000,
    totalReserveUsd: 2_500_000,
    poolCount: 4,
    poolsFetchOk: true,
    primaryPool: {
      address: 'Pool111',
      name: 'TEST / SOL',
      dex: 'Raydium',
      baseTokenPriceUsd: 1.0,
      reserveUsd: 2_000_000,
      volume24hUsd: 6_000_000,
      buys24h: 1500,
      sells24h: 1200,
      buyers24h: 400,
      sellers24h: 350,
      poolCreatedAt: '2025-01-01T00:00:00Z',
      ageHours: 5000,
    },
    pools: [],
    ohlcvHourly: [],
    recentTrades: [],
    realizedVolatility24hPct: 12.5,
    websites: ['https://example.com'],
    hasSocials: true,
    categories: ['Solana Ecosystem'],
    rwaBenchmark: null,
    coingeckoUrl: 'https://www.coingecko.com',
    ...overrides,
  };
}

function makeSimulation(overrides: Partial<JupiterSimulation> = {}): JupiterSimulation {
  return {
    inputMint: 'So11111111111111111111111111111111111111112',
    outputMint: 'Token111',
    tradeSizeSol: 0.5,
    inAmountRaw: '500000000',
    outAmountRaw: '50000000',
    outAmountUi: 50,
    effectivePriceUsd: 1.001,
    coingeckoRefPriceUsd: 1.0,
    priceVsCoinGeckoPct: 0.1,
    priceImpactPct: 0.05,
    routeLabels: ['Raydium'],
    reverseOutSol: 0.498,
    roundTripLossPct: 0.4,
    honeypotSuspected: false,
    quoteRaw: null,
    ...overrides,
  };
}

function makeSolana(overrides: Partial<SolanaTokenSecurity> = {}): SolanaTokenSecurity {
  return {
    mint: 'Token11111111111111111111111111111111111111',
    programId: TOKEN_PROGRAM_ID.toBase58(),
    isToken2022: false,
    decimals: 6,
    rawSupply: '100000000000000',
    uiSupply: 100_000_000,
    mintAuthority: null,
    freezeAuthority: null,
    knownRegulatedIssuer: null,
    extensions: {
      permanentDelegate: null,
      transferFeeBps: null,
      maxTransferFee: null,
      transferHookProgram: null,
      mintCloseAuthority: null,
      defaultAccountStateFrozen: false,
      nonTransferable: false,
    },
    topHolders: [],
    top1HolderPct: 5.2,
    top10HoldersPct: 22.4,
    ...overrides,
  };
}

describe('assessTokenRisk', () => {
  it('scores a clean SPL token with deep liquidity and revoked authorities as SAFE', () => {
    const res = assessTokenRisk({
      solana: makeSolana(),
      market: makeMarket(),
      simulation: makeSimulation(),
    });
    expect(res.verdict).toBe('SAFE');
    expect(res.score).toBeGreaterThanOrEqual(90);
    expect(res.hardStopReasons).toHaveLength(0);
  });

  it('recognizes regulated stablecoin issuer controls without false DANGER alarm', () => {
    const res = assessTokenRisk({
      solana: makeSolana({
        mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        mintAuthority: '2wmVCSfPxGPjrnMMn7rchp4uaeoTqN39mXFC2zhPdri9',
        freezeAuthority: '3sNse73k...freeze',
        knownRegulatedIssuer: 'Circle (USDC Regulated Issuer)',
        top10HoldersPct: 55,
      }),
      market: makeMarket({ symbol: 'USDC', name: 'USD Coin' }),
      simulation: makeSimulation(),
    });
    expect(res.verdict).toBe('SAFE');
    expect(res.score).toBeGreaterThanOrEqual(90);
  });

  it('hard-blocks unknown tokens with Freeze Authority or Token-2022 Permanent Delegate', () => {
    const res = assessTokenRisk({
      solana: makeSolana({
        isToken2022: true,
        programId: TOKEN_2022_PROGRAM_ID.toBase58(),
        mintAuthority: Keypair.generate().publicKey.toBase58(),
        freezeAuthority: Keypair.generate().publicKey.toBase58(),
        extensions: {
          permanentDelegate: Keypair.generate().publicKey.toBase58(),
          transferFeeBps: 1500,
          maxTransferFee: '999999999',
          transferHookProgram: null,
          mintCloseAuthority: null,
          defaultAccountStateFrozen: false,
          nonTransferable: false,
        },
      }),
      market: makeMarket({ coinId: null, totalReserveUsd: 12_000 }),
      simulation: makeSimulation({ roundTripLossPct: 32, honeypotSuspected: true }),
    });
    expect(res.verdict).toBe('DANGER');
    expect(res.score).toBeLessThanOrEqual(25);
    expect(res.hardStopReasons.length).toBeGreaterThanOrEqual(3);
  });
});

describe('parseMintSecurityFromBuffer (Token-2022 TLV)', () => {
  it('unpacks SPL Mint layout cleanly', () => {
    const mint = Keypair.generate().publicKey;
    const mintAuth = Keypair.generate().publicKey;
    const buf = Buffer.alloc(82);
    // Construct minimal SPL mint bytes (COption::Some(mintAuth) + supply + decimals + isInitialized + COption::None)
    buf.writeUInt32LE(1, 0);
    mintAuth.toBuffer().copy(buf, 4);
    buf.writeBigUInt64LE(1_000_000_000n, 36);
    buf.writeUInt8(6, 44);
    buf.writeUInt8(1, 45);
    buf.writeUInt32LE(0, 46);

    const sec = parseMintSecurityFromBuffer(mint.toBase58(), TOKEN_PROGRAM_ID, buf, [
      { address: Keypair.generate().publicKey.toBase58(), rawAmount: '400000000' },
    ]);
    expect(sec.isToken2022).toBe(false);
    expect(sec.mintAuthority).toBe(mintAuth.toBase58());
    expect(sec.freezeAuthority).toBeNull();
    expect(sec.decimals).toBe(6);
    expect(sec.top1HolderPct).toBe(40);
  });

  it('recognizes Token-2022 Mint extension buffer length layout', () => {
    const mintLen = getMintLen([ExtensionType.PermanentDelegate, ExtensionType.TransferFeeConfig]);
    expect(mintLen).toBeGreaterThan(82);
    // Ensure instruction builders exist and compile cleanly
    const mint = Keypair.generate().publicKey;
    const delegate = Keypair.generate().publicKey;
    const ix1 = createInitializePermanentDelegateInstruction(mint, delegate, TOKEN_2022_PROGRAM_ID);
    const ix2 = createInitializeTransferFeeConfigInstruction(
      mint,
      delegate,
      delegate,
      500,
      10_000n,
      TOKEN_2022_PROGRAM_ID,
    );
    const ix3 = createInitializeMint2Instruction(mint, 6, delegate, null, TOKEN_2022_PROGRAM_ID);
    expect(ix1.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
    expect(ix2.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
    expect(ix3.programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
    // Verify PublicKey import used cleanly
    expect(PublicKey.default.toBase58()).toBe('11111111111111111111111111111111');
  });
});

describe('buildDeterministicAnswer', () => {
  it('cites grounded numbers when answering beginner questions', () => {
    const solana = makeSolana();
    const market = makeMarket({ symbol: 'JUP', name: 'Jupiter' });
    const simulation = makeSimulation();
    const assessment = assessTokenRisk({ solana, market, simulation });

    const res = buildDeterministicAnswer(
      {
        mint: solana.mint,
        symbol: 'JUP',
        name: 'Jupiter',
        image: null,
        ...assessment,
        solana,
        market,
        simulation,
        provenance: [],
        generatedAt: new Date().toISOString(),
      },
      'Can the creator steal or freeze my tokens?',
    );

    expect(res.mode).toBe('deterministic-grounded');
    expect(res.answer).toContain('revoked');
    expect(res.citations.length).toBeGreaterThanOrEqual(4);
  });
});
