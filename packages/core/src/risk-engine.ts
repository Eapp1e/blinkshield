import type {
  BeginnersGuide,
  CoinGeckoMarketData,
  JupiterSimulation,
  RiskCheckItem,
  SolanaTokenSecurity,
  Verdict,
} from './types.js';
import { WSOL_MINT } from './solana.js';

export interface RiskAssessmentResult {
  score: number;
  verdict: Verdict;
  hardStopReasons: string[];
  checks: RiskCheckItem[];
  summarySimple: string;
  summaryPro: string;
  beginnersGuide: BeginnersGuide;
}

function fmtTokenQty(val: number): string {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return val.toPrecision(4);
}

function fmtUsd(val: number | null): string {
  if (val === null) return 'N/A';
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  return `$${val.toPrecision(4)}`;
}

/**
 * Computes an objective, explainable 0-100 pre-swap safety score from live
 * Solana RPC authorities/extensions, CoinGecko market & pool metrics, and Jupiter
 * forward + reverse swap simulations.
 */
export function assessTokenRisk(params: {
  solana: SolanaTokenSecurity;
  market: CoinGeckoMarketData;
  simulation: JupiterSimulation;
}): RiskAssessmentResult {
  const { solana, market, simulation } = params;
  const checks: RiskCheckItem[] = [];
  const hardStopReasons: string[] = [];
  let score = 100;
  let maxScoreCap = 100;

  const isWsol = solana.mint === WSOL_MINT;
  const isRegulated = Boolean(solana.knownRegulatedIssuer);

  // 1. Mint Authority
  if (isWsol || !solana.mintAuthority) {
    checks.push({
      id: 'mint-authority',
      category: 'onchain',
      label: 'Mint Authority',
      plainTitle: 'Supply is fixed (no new coins can be printed)',
      plainDetail: 'The creator gave up permission to mint extra tokens, so supply cannot be inflated.',
      proDetail: 'SPL Mint Authority is revoked (null).',
      severity: 'pass',
      pointsDelta: 0,
      source: 'solana-rpc',
    });
  } else if (isRegulated) {
    checks.push({
      id: 'mint-authority',
      category: 'onchain',
      label: 'Mint Authority',
      plainTitle: `Issued by ${solana.knownRegulatedIssuer}`,
      plainDetail:
        'This regulated stablecoin keeps mint control with its verified issuer to back 1:1 dollar deposits.',
      proDetail: `Active Mint Authority (${solana.mintAuthority}) belongs to ${solana.knownRegulatedIssuer}.`,
      severity: 'info',
      pointsDelta: 0,
      source: 'solana-rpc',
    });
  } else {
    score -= 25;
    checks.push({
      id: 'mint-authority',
      category: 'onchain',
      label: 'Mint Authority',
      plainTitle: 'Creator can print unlimited tokens',
      plainDetail:
        'An active wallet still holds permission to mint more tokens at any moment, which can crash the price.',
      proDetail: `Active Mint Authority: ${solana.mintAuthority}`,
      severity: 'critical',
      pointsDelta: -25,
      source: 'solana-rpc',
    });
  }

  // 2. Freeze Authority
  if (isWsol || !solana.freezeAuthority) {
    checks.push({
      id: 'freeze-authority',
      category: 'onchain',
      label: 'Freeze Authority',
      plainTitle: 'Your wallet cannot be frozen',
      plainDetail: 'No one has on-chain permission to lock your token account and stop you from selling.',
      proDetail: 'SPL Freeze Authority is revoked (null).',
      severity: 'pass',
      pointsDelta: 0,
      source: 'solana-rpc',
    });
  } else if (isRegulated) {
    checks.push({
      id: 'freeze-authority',
      category: 'onchain',
      label: 'Freeze Authority',
      plainTitle: 'Compliance freeze control (regulated stablecoin)',
      plainDetail: 'Regulated issuers retain freeze control for court/sanctions compliance.',
      proDetail: `Regulated Freeze Authority: ${solana.freezeAuthority}`,
      severity: 'info',
      pointsDelta: 0,
      source: 'solana-rpc',
    });
  } else {
    score -= 35;
    maxScoreCap = Math.min(maxScoreCap, 40);
    hardStopReasons.push('Active Freeze Authority allows the creator to lock buyer wallets.');
    checks.push({
      id: 'freeze-authority',
      category: 'onchain',
      label: 'Freeze Authority',
      plainTitle: 'Creator can freeze your wallet',
      plainDetail:
        'The token owner can block your account from transferring or selling after you buy.',
      proDetail: `Active Freeze Authority: ${solana.freezeAuthority}`,
      severity: 'critical',
      pointsDelta: -35,
      source: 'solana-rpc',
    });
  }

  // 3. Token-2022 Dangerous Extensions
  if (solana.isToken2022) {
    const ext = solana.extensions;
    if (ext.permanentDelegate) {
      score -= 40;
      maxScoreCap = Math.min(maxScoreCap, 30);
      hardStopReasons.push('Token-2022 Permanent Delegate can transfer tokens out of any wallet.');
      checks.push({
        id: 't22-permanent-delegate',
        category: 'onchain',
        label: 'Token-2022 Permanent Delegate',
        plainTitle: 'Third party can pull tokens from your wallet',
        plainDetail:
          'This Token-2022 coin has a Permanent Delegate address that can spend or burn tokens inside your wallet without your signature.',
        proDetail: `PermanentDelegate extension active: ${ext.permanentDelegate}`,
        severity: 'critical',
        pointsDelta: -40,
        source: 'solana-rpc',
      });
    }

    if (ext.transferFeeBps !== null && ext.transferFeeBps > 0) {
      const feePct = (ext.transferFeeBps / 100).toFixed(2);
      if (ext.transferFeeBps > 500) {
        score -= 40;
        maxScoreCap = Math.min(maxScoreCap, 35);
        hardStopReasons.push(`High Token-2022 transfer tax (${feePct}%) on every transfer.`);
      } else {
        score -= 15;
      }
      checks.push({
        id: 't22-transfer-fee',
        category: 'onchain',
        label: 'Token-2022 Transfer Fee',
        plainTitle: `${feePct}% hidden tax on every transfer`,
        plainDetail: `Sending or swapping this token automatically deducts ${feePct}% at the protocol level.`,
        proDetail: `TransferFeeConfig active: ${ext.transferFeeBps} bps (${feePct}%).`,
        severity: ext.transferFeeBps > 500 ? 'critical' : 'warn',
        pointsDelta: ext.transferFeeBps > 500 ? -40 : -15,
        source: 'solana-rpc',
      });
    }

    if (ext.transferHookProgram) {
      score -= 15;
      checks.push({
        id: 't22-transfer-hook',
        category: 'onchain',
        label: 'Token-2022 Transfer Hook',
        plainTitle: 'Custom code runs on every transfer',
        plainDetail:
          'Every transfer invokes an external smart contract that could block sells or charge extra fees.',
        proDetail: `TransferHook program: ${ext.transferHookProgram}`,
        severity: 'warn',
        pointsDelta: -15,
        source: 'solana-rpc',
      });
    }

    if (ext.defaultAccountStateFrozen || ext.nonTransferable) {
      score -= 45;
      maxScoreCap = Math.min(maxScoreCap, 25);
      hardStopReasons.push('Token accounts default to frozen or non-transferable.');
      checks.push({
        id: 't22-frozen-default',
        category: 'onchain',
        label: 'Account Transferability',
        plainTitle: 'Tokens cannot be freely moved or sold',
        plainDetail: 'Token-2022 state restricts transfers or freezes newly created holder accounts.',
        proDetail: `defaultAccountStateFrozen=${ext.defaultAccountStateFrozen}, nonTransferable=${ext.nonTransferable}`,
        severity: 'critical',
        pointsDelta: -45,
        source: 'solana-rpc',
      });
    }
  }

  // 4. Liquidity Depth (CoinGecko / GeckoTerminal)
  const reserve = market.totalReserveUsd;
  if (isWsol || reserve >= 250_000) {
    checks.push({
      id: 'cg-liquidity',
      category: 'liquidity',
      label: 'DEX Liquidity Depth',
      plainTitle: `Deep trading liquidity (${fmtUsd(reserve)})`,
      plainDetail: 'There is enough money in Solana trading pools so normal trades execute smoothly.',
      proDetail: `CoinGecko aggregated Solana pool reserves: ${fmtUsd(reserve)} across ${market.poolCount} pools.`,
      severity: 'pass',
      pointsDelta: 0,
      source: 'coingecko',
    });
  } else if (!market.poolsFetchOk) {
    checks.push({
      id: 'cg-liquidity',
      category: 'liquidity',
      label: 'DEX Liquidity Depth',
      plainTitle: 'Pool reserve check temporarily rate-limited',
      plainDetail:
        'Public pool depth endpoint hit a rate limit; rely on live Jupiter price-impact check below or supply a CoinGecko API key.',
      proDetail: `Onchain pool lookup unavailable (poolsFetchOk=false). Jupiter impact=${simulation.priceImpactPct ?? 'N/A'}%.`,
      severity: 'info',
      pointsDelta: 0,
      source: 'coingecko',
    });
  } else if (reserve >= 30_000) {
    score -= 12;
    checks.push({
      id: 'cg-liquidity',
      category: 'liquidity',
      label: 'DEX Liquidity Depth',
      plainTitle: `Moderate liquidity (${fmtUsd(reserve)})`,
      plainDetail: 'Liquidity is thin for large orders. Keep swaps small to avoid big price jumps.',
      proDetail: `Total Solana DEX reserve ${fmtUsd(reserve)} (<$250K threshold).`,
      severity: 'warn',
      pointsDelta: -12,
      source: 'coingecko',
    });
  } else {
    score -= 30;
    maxScoreCap = Math.min(maxScoreCap, 44);
    hardStopReasons.push(`Critically thin DEX liquidity (${fmtUsd(reserve)}).`);
    checks.push({
      id: 'cg-liquidity',
      category: 'liquidity',
      label: 'DEX Liquidity Depth',
      plainTitle: `Dangerously low liquidity (${fmtUsd(reserve)})`,
      plainDetail:
        'Almost no funds sit in the pool—your order can suffer massive slippage or leave you stuck.',
      proDetail: `Total Solana DEX reserve ${fmtUsd(reserve)} (<$30K critical threshold).`,
      severity: 'critical',
      pointsDelta: -30,
      source: 'coingecko',
    });
  }

  // 5. Pool Age & Volume Health
  const ageHours = market.primaryPool?.ageHours ?? null;
  if (ageHours !== null && ageHours < 24) {
    const isUltraNew = ageHours < 3;
    const delta = isUltraNew ? -20 : -10;
    score += delta;
    checks.push({
      id: 'cg-pool-age',
      category: 'market',
      label: 'Pool Age',
      plainTitle: `Brand-new pool (${ageHours.toFixed(1)} hours old)`,
      plainDetail:
        'Very new pools are the #1 place for sudden rug pulls and extreme volatility.',
      proDetail: `Primary pool created ${ageHours.toFixed(1)}h ago (${market.primaryPool?.dex}).`,
      severity: isUltraNew ? 'critical' : 'warn',
      pointsDelta: delta,
      source: 'coingecko',
    });
  } else if (ageHours !== null) {
    const ageDays = Math.floor(ageHours / 24);
    checks.push({
      id: 'cg-pool-age',
      category: 'market',
      label: 'Pool Age',
      plainTitle: `Established pool (${ageDays}d old)`,
      plainDetail: 'This trading pool has survived past the high-risk launch window.',
      proDetail: `Primary pool age: ${ageDays} days on ${market.primaryPool?.dex}.`,
      severity: 'pass',
      pointsDelta: 0,
      source: 'coingecko',
    });
  }

  // 6. FDV vs Liquidity Distortion
  if (market.fdvUsd && reserve > 0) {
    const fdvToLiq = market.fdvUsd / reserve;
    if (fdvToLiq > 100 && !isWsol && !isRegulated) {
      score -= 12;
      checks.push({
        id: 'cg-fdv-liq',
        category: 'liquidity',
        label: 'Valuation vs Liquidity',
        plainTitle: 'Paper valuation is huge compared to real cash in pool',
        plainDetail: `FDV (${fmtUsd(market.fdvUsd)}) is ${fdvToLiq.toFixed(0)}x bigger than pool liquidity, making price easy to manipulate.`,
        proDetail: `FDV/Liquidity ratio = ${fdvToLiq.toFixed(1)}x (>100x threshold).`,
        severity: 'warn',
        pointsDelta: -12,
        source: 'coingecko',
      });
    }
  }

  // 7. Top-10 Holder Concentration
  if (!isWsol && solana.top10HoldersPct > 0) {
    if (solana.top10HoldersPct > 70 && !isRegulated) {
      score -= 22;
      checks.push({
        id: 'rpc-whales',
        category: 'distribution',
        label: 'Top-10 Holder Concentration',
        plainTitle: `Top 10 accounts hold ${solana.top10HoldersPct}% of supply`,
        plainDetail:
          'A handful of wallets or vaults control most tokens—if insiders sell, price can drop fast.',
        proDetail: `Top-10 accounts hold ${solana.top10HoldersPct}% (top #1: ${solana.top1HolderPct}%). Note: includes LP vaults.`,
        severity: 'critical',
        pointsDelta: -22,
        source: 'solana-rpc',
      });
    } else if (solana.top10HoldersPct > 45 && !isRegulated) {
      score -= 10;
      checks.push({
        id: 'rpc-whales',
        category: 'distribution',
        label: 'Top-10 Holder Concentration',
        plainTitle: `Top 10 accounts hold ${solana.top10HoldersPct}%`,
        plainDetail: 'Moderately concentrated supply; check whether top accounts are DEX pools.',
        proDetail: `Top-10 accounts hold ${solana.top10HoldersPct}% (top #1: ${solana.top1HolderPct}%).`,
        severity: 'warn',
        pointsDelta: -10,
        source: 'solana-rpc',
      });
    } else {
      checks.push({
        id: 'rpc-whales',
        category: 'distribution',
        label: 'Top-10 Holder Concentration',
        plainTitle: `Healthy distribution (top 10 hold ${solana.top10HoldersPct}%)`,
        plainDetail: 'No single non-pool wallet dominates the token supply.',
        proDetail: `Top-10 accounts hold ${solana.top10HoldersPct}% (top #1: ${solana.top1HolderPct}%).`,
        severity: 'pass',
        pointsDelta: 0,
        source: 'solana-rpc',
      });
    }
  }

  // 8. Jupiter Execution, Slippage & Reverse Sell Simulation
  if (simulation.error) {
    score -= 35;
    maxScoreCap = Math.min(maxScoreCap, 35);
    hardStopReasons.push('No executable Jupiter swap route available.');
    checks.push({
      id: 'jup-route',
      category: 'execution',
      label: 'Jupiter Swap Execution',
      plainTitle: 'Cannot simulate a real swap route',
      plainDetail: 'Jupiter could not find a working swap path for this trade size.',
      proDetail: simulation.error,
      severity: 'critical',
      pointsDelta: -35,
      source: 'jupiter',
    });
  } else {
    if (simulation.honeypotSuspected) {
      score -= 40;
      maxScoreCap = Math.min(maxScoreCap, 25);
      hardStopReasons.push(
        simulation.roundTripLossPct !== null
          ? `Round-trip buy+sell test lost ${simulation.roundTripLossPct}% immediately.`
          : 'Reverse sell quote failed—possible honeypot or locked selling.',
      );
      checks.push({
        id: 'jup-roundtrip',
        category: 'execution',
        label: 'Can-You-Sell Round-Trip Test',
        plainTitle: 'Selling back failed or lost >20% immediately',
        plainDetail:
          'When we simulated buying and immediately selling back, the route broke or lost huge value.',
        proDetail: `Round-trip loss: ${simulation.roundTripLossPct ?? 'NO_SELL_ROUTE'}%.`,
        severity: 'critical',
        pointsDelta: -40,
        source: 'jupiter',
      });
    } else {
      checks.push({
        id: 'jup-roundtrip',
        category: 'execution',
        label: 'Can-You-Sell Round-Trip Test',
        plainTitle: `Buy & sell verified (${simulation.roundTripLossPct ?? 0}% spread)`,
        plainDetail: 'Simulated buying and immediately selling back succeeded cleanly.',
        proDetail: `Forward + reverse Jupiter quote round-trip cost: ${simulation.roundTripLossPct ?? 0}%.`,
        severity: 'pass',
        pointsDelta: 0,
        source: 'jupiter',
      });
    }

    if (simulation.priceImpactPct !== null && simulation.priceImpactPct > 5) {
      const bigImpact = simulation.priceImpactPct > 15;
      const delta = bigImpact ? -20 : -10;
      score += delta;
      checks.push({
        id: 'jup-impact',
        category: 'execution',
        label: 'Trade Price Impact',
        plainTitle: `High price impact (${simulation.priceImpactPct}%) for ${simulation.tradeSizeSol} SOL`,
        plainDetail: `Your trade pushes the pool price by ${simulation.priceImpactPct}%. Try a smaller amount.`,
        proDetail: `Jupiter priceImpactPct=${simulation.priceImpactPct}% on ${simulation.tradeSizeSol} SOL via ${simulation.routeLabels.join(' -> ')}.`,
        severity: bigImpact ? 'critical' : 'warn',
        pointsDelta: delta,
        source: 'jupiter',
      });
    }

    if (
      simulation.priceVsCoinGeckoPct !== null &&
      Math.abs(simulation.priceVsCoinGeckoPct) > 8
    ) {
      score -= 10;
      checks.push({
        id: 'cg-vs-jup',
        category: 'execution',
        label: 'DEX vs CoinGecko Fair Price',
        plainTitle: `Swap quote differs ${simulation.priceVsCoinGeckoPct}% from CoinGecko reference`,
        plainDetail:
          'You would pay noticeably more (or get less) on this DEX swap than the global CoinGecko reference price.',
        proDetail: `Jupiter effective price ${fmtUsd(simulation.effectivePriceUsd)} vs CoinGecko ${fmtUsd(simulation.coingeckoRefPriceUsd)} (${simulation.priceVsCoinGeckoPct}%).`,
        severity: 'warn',
        pointsDelta: -10,
        source: 'coingecko',
      });
    }
  }

  // 9. CoinGecko Catalog & Social Trust
  if (market.coinId) {
    checks.push({
      id: 'cg-listing',
      category: 'market',
      label: 'CoinGecko Verified Catalog',
      plainTitle: `Listed on CoinGecko (${market.symbol})`,
      plainDetail: 'This token is tracked in CoinGecko’s main market catalog with verified price history.',
      proDetail: `CoinGecko Coin ID: ${market.coinId}; 24h Vol: ${fmtUsd(market.volume24hUsd)}.`,
      severity: 'pass',
      pointsDelta: 0,
      source: 'coingecko',
    });
  } else {
    score -= 8;
    checks.push({
      id: 'cg-listing',
      category: 'market',
      label: 'CoinGecko Verified Catalog',
      plainTitle: 'Onchain DEX-only token (not in main CoinGecko catalog)',
      plainDetail:
        'Tracked via live Solana DEX pools (GeckoTerminal/CoinGecko Onchain) without an established main CoinGecko listing.',
      proDetail: `No main coingecko_coin_id; socials present=${market.hasSocials}.`,
      severity: 'warn',
      pointsDelta: -8,
      source: 'coingecko',
    });
  }

  // 10. RWA / Tokenized Asset Fair-Value Premium (if applicable)
  if (market.rwaBenchmark) {
    const prem = market.rwaBenchmark.premiumPct;
    const highPrem = Math.abs(prem) > 3;
    if (highPrem) score -= 8;
    checks.push({
      id: 'cg-rwa-premium',
      category: 'market',
      label: 'Tokenized Asset vs Global Spot',
      plainTitle: `Trading at ${prem > 0 ? '+' : ''}${prem}% vs global ${market.rwaBenchmark.name}`,
      plainDetail: `CoinGecko global reference is ${fmtUsd(market.rwaBenchmark.globalPriceUsd)} while Solana DEX trades at ${fmtUsd(market.rwaBenchmark.solanaPriceUsd)}.`,
      proDetail: `RWA benchmark ${market.rwaBenchmark.rwaId}: Solana ${fmtUsd(market.rwaBenchmark.solanaPriceUsd)} vs Spot ${fmtUsd(market.rwaBenchmark.globalPriceUsd)} (${prem}%).`,
      severity: highPrem ? 'warn' : 'info',
      pointsDelta: highPrem ? -8 : 0,
      source: 'coingecko',
    });
  }

  const finalScore = Math.max(0, Math.min(maxScoreCap, Math.round(score)));
  const verdict: Verdict =
    finalScore >= 78 && hardStopReasons.length === 0
      ? 'SAFE'
      : finalScore >= 45 && hardStopReasons.length === 0
        ? 'CAUTION'
        : 'DANGER';

  const summarySimple =
    verdict === 'SAFE'
      ? `${market.name} (${market.symbol}) looks clean for a ${simulation.tradeSizeSol} SOL swap: authorities are safe, liquidity is ${fmtUsd(reserve)}, and both buying and selling simulated cleanly.`
      : verdict === 'CAUTION'
        ? `${market.name} (${market.symbol}) passed critical trap checks, but has warning flags (${checks.filter((c) => c.severity === 'warn').map((c) => c.label).join(', ')}). Use a small test amount.`
        : `High risk detected for ${market.name} (${market.symbol}): ${hardStopReasons[0] ?? 'Multiple critical safety warnings triggered.'} BlinkShield recommends NOT signing this swap.`;

  const summaryPro =
    `Score ${finalScore}/100 (${verdict}) | MintAuth=${solana.mintAuthority ? 'ACTIVE' : 'revoked'} | ` +
    `FreezeAuth=${solana.freezeAuthority ? 'ACTIVE' : 'revoked'} | ` +
    `Token2022=${solana.isToken2022} | PoolReserves=${fmtUsd(reserve)} | ` +
    `JupImpact=${simulation.priceImpactPct ?? 'N/A'}% | RoundTripLoss=${simulation.roundTripLossPct ?? 'N/A'}%`;

  const beginnersGuide: BeginnersGuide = {
    canYouBuy: simulation.error
      ? 'No active Jupiter swap route was found right now.'
      : `Yes — ${simulation.tradeSizeSol} SOL currently quotes ~${fmtTokenQty(simulation.outAmountUi)} ${market.symbol} via ${simulation.routeLabels.join(' + ') || 'Jupiter'}.`,
    canYouSell:
      simulation.honeypotSuspected
        ? 'WARNING: Our reverse sell simulation failed or lost >20% immediately.'
        : !solana.freezeAuthority || isRegulated
          ? `Yes — reverse sell test succeeded (${simulation.roundTripLossPct ?? 0}% round-trip spread) and wallets cannot be arbitrarily frozen.`
          : 'CAUTION: Creator holds Freeze Authority and could freeze your account after purchase.',
    hiddenFees:
      solana.extensions.transferFeeBps && solana.extensions.transferFeeBps > 0
        ? `Yes — ${(solana.extensions.transferFeeBps / 100).toFixed(2)}% protocol transfer tax on every move.`
        : 'No protocol transfer tax detected on the mint.',
    whaleRisk: isWsol
      ? 'Native SOL has broad decentralized supply.'
      : solana.topHolders.length > 0
        ? `Top 10 accounts hold ${solana.top10HoldersPct}% of supply (note: DEX liquidity pools often appear among top accounts).`
        : 'Top-holder snapshot unavailable on public RPC tier (connect a dedicated RPC or CoinGecko Demo key for holder breakdown).',
    bottomLine: summarySimple,
  };

  return {
    score: finalScore,
    verdict,
    hardStopReasons,
    checks,
    summarySimple,
    summaryPro,
    beginnersGuide,
  };
}
