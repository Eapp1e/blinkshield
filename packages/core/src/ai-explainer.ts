import type { TokenSafetyReport } from './types.js';

export interface LlmConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface AiExplanationResponse {
  answer: string;
  mode: 'llm-grounded' | 'deterministic-grounded';
  citations: string[];
}

function fmtUsd(val: number | null): string {
  if (val === null) return 'N/A';
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  return `$${val.toPrecision(4)}`;
}

/**
 * Answers beginner or quant follow-up questions strictly grounded in verified
 * CoinGecko + Solana RPC + Jupiter facts from `TokenSafetyReport`.
 */
export function buildDeterministicAnswer(
  report: TokenSafetyReport,
  question?: string,
): AiExplanationResponse {
  const q = (question ?? '').toLowerCase();
  const citations = [
    `CoinGecko/Onchain Price: ${fmtUsd(report.market.priceUsd)}`,
    `Pool Reserves: ${fmtUsd(report.market.totalReserveUsd)}`,
    `Mint Authority: ${report.solana.mintAuthority ? 'Active' : 'Revoked'}`,
    `Freeze Authority: ${report.solana.freezeAuthority ? 'Active' : 'Revoked'}`,
    `Jupiter Round-Trip Loss: ${report.simulation.roundTripLossPct ?? 'N/A'}%`,
  ];

  if (!q.trim()) {
    return {
      mode: 'deterministic-grounded',
      answer: `${report.summarySimple}\n\n• Buy check: ${report.beginnersGuide.canYouBuy}\n• Sell check: ${report.beginnersGuide.canYouSell}\n• Hidden fees: ${report.beginnersGuide.hiddenFees}`,
      citations,
    };
  }

  if (/steal|drain|delegate|permission|freeze|rug|scam|safe/.test(q)) {
    const ext = report.solana.extensions;
    const risks: string[] = [];
    if (ext.permanentDelegate) {
      risks.push(`Token-2022 Permanent Delegate IS ACTIVE (${ext.permanentDelegate}) — that address can withdraw tokens from your wallet without signing.`);
    }
    if (report.solana.freezeAuthority && !report.solana.knownRegulatedIssuer) {
      risks.push(`Freeze Authority is active — the creator can lock your account.`);
    }
    if (report.solana.mintAuthority && !report.solana.knownRegulatedIssuer) {
      risks.push(`Mint Authority is active — the creator can print more supply.`);
    }
    const answer =
      risks.length > 0
        ? `Be careful with ${report.symbol}: ${risks.join(' ')}`
        : `On-chain checks show no hidden steal/freeze traps on ${report.symbol}: Mint Authority is ${report.solana.knownRegulatedIssuer ? `managed by ${report.solana.knownRegulatedIssuer}` : 'revoked'}, Freeze Authority is ${report.solana.knownRegulatedIssuer ? 'issuer-controlled' : 'revoked'}, and Permanent Delegate is disabled.`;
    return { mode: 'deterministic-grounded', answer, citations };
  }

  if (/sell|honeypot|tax|fee|slippage|impact|price/.test(q)) {
    const answer =
      `CoinGecko reference price for ${report.symbol} is ${fmtUsd(report.market.priceUsd)} across ${report.market.poolCount} Solana pools (${fmtUsd(report.market.totalReserveUsd)} total liquidity). ` +
      (report.simulation.error
        ? `Jupiter could not find a swap route (${report.simulation.error}).`
        : `For ${report.simulation.tradeSizeSol} SOL, Jupiter quotes an effective price of ${fmtUsd(report.simulation.effectivePriceUsd)} (${report.simulation.priceImpactPct ?? 0}% price impact, ${report.simulation.priceVsCoinGeckoPct ?? 0}% vs CoinGecko). Selling right back recovers ~${report.simulation.roundTripLossPct !== null ? (100 - report.simulation.roundTripLossPct).toFixed(2) : '?'}% (${report.simulation.roundTripLossPct ?? 'N/A'}% round-trip cost).`) +
      (report.solana.extensions.transferFeeBps
        ? ` Protocol transfer fee: ${(report.solana.extensions.transferFeeBps / 100).toFixed(2)}%.`
        : '');
    return { mode: 'deterministic-grounded', answer, citations };
  }

  if (/whale|holder|concentration|top/.test(q)) {
    const answer =
      report.solana.topHolders.length > 0
        ? `Top 1 wallet/vault holds ${report.solana.top1HolderPct}% of ${report.symbol} supply, and the top 10 accounts hold ${report.solana.top10HoldersPct}% combined (liquidity pool vaults often count among top accounts).`
        : `Live top-holder breakdown for ${report.symbol} was rate-limited on the public Solana RPC tier. Configure a dedicated SOLANA_RPC_URL or CoinGecko Demo key in .env to display exact top-10 concentration.`;
    return { mode: 'deterministic-grounded', answer, citations };
  }

  return {
    mode: 'deterministic-grounded',
    answer: `For ${report.name} (${report.symbol}), BlinkShield scored ${report.score}/100 (${report.verdict}). ${report.beginnersGuide.bottomLine} Key metrics: price ${fmtUsd(report.market.priceUsd)}, 24h vol ${fmtUsd(report.market.volume24hUsd)}, pool liquidity ${fmtUsd(report.market.totalReserveUsd)}, Jupiter impact ${report.simulation.priceImpactPct ?? 'N/A'}%.`,
    citations,
  };
}

/**
 * Generates an AI explanation strictly grounded in verified report JSON.
 * Uses OpenAI-compatible API when configured, or falls back seamlessly to
 * deterministic grounded explanation so judges never hit missing-key errors.
 */
export async function explainTokenSafety(
  report: TokenSafetyReport,
  question?: string,
  llmConfig?: LlmConfig,
): Promise<AiExplanationResponse> {
  const deterministic = buildDeterministicAnswer(report, question);
  const apiKey = llmConfig?.apiKey?.trim();
  if (!apiKey) {
    return deterministic;
  }

  const baseUrl = (llmConfig?.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = llmConfig?.model || 'gpt-4o-mini';

  const factSheet = {
    mint: report.mint,
    name: report.name,
    symbol: report.symbol,
    verdict: report.verdict,
    score: report.score,
    hardStopReasons: report.hardStopReasons,
    solana: {
      isToken2022: report.solana.isToken2022,
      mintAuthority: report.solana.mintAuthority,
      freezeAuthority: report.solana.freezeAuthority,
      knownRegulatedIssuer: report.solana.knownRegulatedIssuer,
      extensions: report.solana.extensions,
      top10HoldersPct: report.solana.top10HoldersPct,
    },
    coingecko: {
      priceUsd: report.market.priceUsd,
      priceChange24hPct: report.market.priceChange24hPct,
      volume24hUsd: report.market.volume24hUsd,
      totalReserveUsd: report.market.totalReserveUsd,
      fdvUsd: report.market.fdvUsd,
      poolCount: report.market.poolCount,
      poolAgeHours: report.market.primaryPool?.ageHours ?? null,
      rwaBenchmark: report.market.rwaBenchmark,
    },
    jupiter: {
      tradeSizeSol: report.simulation.tradeSizeSol,
      effectivePriceUsd: report.simulation.effectivePriceUsd,
      priceImpactPct: report.simulation.priceImpactPct,
      priceVsCoinGeckoPct: report.simulation.priceVsCoinGeckoPct,
      roundTripLossPct: report.simulation.roundTripLossPct,
      honeypotSuspected: report.simulation.honeypotSuspected,
      error: report.simulation.error,
    },
  };

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 320,
        messages: [
          {
            role: 'system',
            content:
              'You are BlinkShield AI, a plain-English Solana token safety copilot for beginners. ONLY state numbers and facts present in the provided JSON fact sheet. Explain risks clearly without jargon, cite specific numbers from CoinGecko/Solana RPC/Jupiter, and give a concise actionable takeaway in 3-5 sentences.',
          },
          {
            role: 'user',
            content: `Verified Fact Sheet:\n${JSON.stringify(factSheet)}\n\nUser Question: ${question?.trim() || 'Is this token safe for a beginner to swap right now, and why?'}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(12_000),
    });

    if (!res.ok) {
      return deterministic;
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content) return deterministic;

    return {
      answer: content,
      mode: 'llm-grounded',
      citations: deterministic.citations,
    };
  } catch {
    return deterministic;
  }
}
