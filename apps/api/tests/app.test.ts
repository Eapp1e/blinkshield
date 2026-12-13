import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { BlinkShieldEngine, TokenSafetyReport } from '@blinkshield/core';

function makeReport(verdict: 'SAFE' | 'CAUTION' | 'DANGER', score: number): TokenSafetyReport {
  return {
    mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    symbol: verdict === 'DANGER' ? 'RUGX' : 'JUP',
    name: verdict === 'DANGER' ? 'Rug Token' : 'Jupiter',
    image: null,
    verdict,
    score,
    hardStopReasons: verdict === 'DANGER' ? ['Active Freeze Authority allows wallet locking.'] : [],
    checks: [],
    summarySimple: `Verdict is ${verdict} (${score}/100).`,
    summaryPro: `Score ${score}/100 (${verdict})`,
    beginnersGuide: {
      canYouBuy: 'Yes',
      canYouSell: verdict === 'DANGER' ? 'No' : 'Yes',
      hiddenFees: 'None',
      whaleRisk: 'Low',
      bottomLine: `Verdict is ${verdict}`,
    },
    solana: {
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      isToken2022: false,
      decimals: 6,
      rawSupply: '1000000000',
      uiSupply: 1000,
      mintAuthority: null,
      freezeAuthority: verdict === 'DANGER' ? 'BadFreeze111' : null,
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
      top1HolderPct: 5,
      top10HoldersPct: 20,
    },
    market: {
      planUsed: 'keyless',
      coinId: 'jupiter-exchange-solana',
      name: verdict === 'DANGER' ? 'Rug Token' : 'Jupiter',
      symbol: verdict === 'DANGER' ? 'RUGX' : 'JUP',
      image: null,
      priceUsd: 0.2,
      priceChange24hPct: 1.5,
      marketCapUsd: 100_000_000,
      fdvUsd: 150_000_000,
      volume24hUsd: 2_000_000,
      totalReserveUsd: 2_500_000,
      poolCount: 3,
      poolsFetchOk: true,
      primaryPool: null,
      pools: [],
      ohlcvHourly: [],
      recentTrades: [],
      realizedVolatility24hPct: 10,
      websites: [],
      hasSocials: true,
      categories: [],
      rwaBenchmark: null,
      coingeckoUrl: 'https://www.coingecko.com',
    },
    simulation: {
      inputMint: 'So11111111111111111111111111111111111111112',
      outputMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      tradeSizeSol: 0.5,
      inAmountRaw: '500000000',
      outAmountRaw: '100000000',
      outAmountUi: 100,
      effectivePriceUsd: 0.201,
      coingeckoRefPriceUsd: 0.2,
      priceVsCoinGeckoPct: 0.5,
      priceImpactPct: 0.05,
      routeLabels: ['Raydium'],
      reverseOutSol: 0.499,
      roundTripLossPct: 0.2,
      honeypotSuspected: false,
      quoteRaw: { mock: true },
    },
    provenance: [],
    generatedAt: new Date().toISOString(),
  };
}

function makeMockEngine(report: TokenSafetyReport): BlinkShieldEngine {
  return {
    coingecko: { getPlan: () => 'keyless' },
    jupiter: { buildSwapTransaction: vi.fn().mockResolvedValue({ swapTransaction: 'AQID' }) },
    inspectToken: vi.fn().mockResolvedValue(report),
    getTrending: vi.fn().mockResolvedValue({ items: [], traces: [] }),
    search: vi.fn().mockResolvedValue({ items: [], traces: [] }),
  } as unknown as BlinkShieldEngine;
}

describe('BlinkShield API & Solana Actions', () => {
  it('serves health and Solana actions.json with required CORS headers', async () => {
    const app = createApp({ engine: makeMockEngine(makeReport('SAFE', 95)) });

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);

    const actionsJson = await request(app).get('/actions.json');
    expect(actionsJson.status).toBe(200);
    expect(actionsJson.headers['access-control-allow-origin']).toBe('*');
    expect(actionsJson.body.rules.length).toBeGreaterThan(0);
  });

  it('returns SAFE Blink actions for clean tokens and blocks DANGER swap builds without override', async () => {
    const safeApp = createApp({ engine: makeMockEngine(makeReport('SAFE', 95)) });
    const getSafeBlink = await request(safeApp).get('/api/actions/guard-swap?mint=JUP');
    expect(getSafeBlink.status).toBe(200);
    expect(getSafeBlink.body.title).toContain('SAFE');
    expect(getSafeBlink.body.links.actions).toHaveLength(3);

    const dangerApp = createApp({ engine: makeMockEngine(makeReport('DANGER', 25)) });
    const getDangerBlink = await request(dangerApp).get('/api/actions/guard-swap?mint=JUP');
    expect(getDangerBlink.status).toBe(200);
    expect(getDangerBlink.body.title).toContain('DANGER');

    const blockedSwap = await request(dangerApp)
      .post('/api/swap/build')
      .send({
        outputMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        userPublicKey: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
        tradeSizeSol: 0.2,
      });
    expect(blockedSwap.status).toBe(403);
    expect(blockedSwap.body.blocked).toBe(true);
  });

  it('returns grounded AI explanation for follow-up questions', async () => {
    const app = createApp({ engine: makeMockEngine(makeReport('SAFE', 95)) });
    const res = await request(app).post('/api/ai/explain').send({
      mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
      question: 'Can the creator freeze my wallet?',
    });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('deterministic-grounded');
    expect(res.body.citations.length).toBeGreaterThanOrEqual(4);
  });
});
