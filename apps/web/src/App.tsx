import { useCallback, useEffect, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { Transaction, VersionedTransaction } from '@solana/web3.js';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  ExternalLink,
  Flame,
  Info,
  Lock,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Terminal,
  XOctagon,
} from 'lucide-react';
import { AiCopilotPanel } from './components/AiCopilotPanel';
import { BlinkPreviewCard } from './components/BlinkPreviewCard';
import { OhlcvChart } from './components/OhlcvChart';
import { ScoreGauge } from './components/ScoreGauge';
import type { PresetToken, Severity, TokenSafetyReport, TrendingTokenSummary } from './types';

function fmtUsd(val: number | null | undefined): string {
  if (val === null || val === undefined) return 'N/A';
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return `$${val.toFixed(2)}`;
  return `$${val.toPrecision(4)}`;
}

function fmtQty(val: number): string {
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 10_000) return `${(val / 1_000).toFixed(1)}K`;
  if (val >= 1) return val.toLocaleString('en-US', { maximumFractionDigits: 3 });
  return val.toPrecision(4);
}

function severityBadge(sev: Severity) {
  switch (sev) {
    case 'pass':
      return {
        icon: <CheckCircle2 className="h-4 w-4 text-emerald-400" />,
        cls: 'border-emerald-500/25 bg-emerald-500/5',
      };
    case 'info':
      return {
        icon: <Info className="h-4 w-4 text-sky-400" />,
        cls: 'border-sky-500/25 bg-sky-500/5',
      };
    case 'warn':
      return {
        icon: <AlertTriangle className="h-4 w-4 text-amber-400" />,
        cls: 'border-amber-500/30 bg-amber-500/5',
      };
    case 'critical':
      return {
        icon: <XOctagon className="h-4 w-4 text-rose-400" />,
        cls: 'border-rose-500/40 bg-rose-500/10',
      };
  }
}

export default function App() {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();

  const [query, setQuery] = useState('JUP');
  const [tradeSizeSol, setTradeSizeSol] = useState(0.5);
  const [proMode, setProMode] = useState(false);

  const [presets, setPresets] = useState<PresetToken[]>([]);
  const [trending, setTrending] = useState<TrendingTokenSummary[]>([]);
  const [report, setReport] = useState<TokenSafetyReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [overrideDanger, setOverrideDanger] = useState(false);
  const [swapBusy, setSwapBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    kind: 'ok' | 'err' | 'info';
    text: string;
    txUrl?: string;
  } | null>(null);

  const runInspect = useCallback(async (target: string, solAmt: number) => {
    if (!target.trim()) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setOverrideDanger(false);
    try {
      const res = await fetch(
        `/api/inspect?q=${encodeURIComponent(target.trim())}&tradeSizeSol=${solAmt}`,
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to inspect token');
      setReport(data);
      setQuery(target.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inspection error');
    } finally {
      setLoading(false);
    }
  }, []);

  const runThreatLab = useCallback(async () => {
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    setOverrideDanger(false);
    try {
      const res = await fetch('/api/demo/threat-lab');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Threat Lab simulation');
      setReport(data);
      setQuery('SIMTRAP (Threat Lab Demo)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Threat Lab error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch('/api/presets')
      .then((r) => r.json())
      .then((d) => setPresets(d.presets || []))
      .catch(() => {});

    fetch('/api/trending')
      .then((r) => r.json())
      .then((d) => setTrending(d.items || []))
      .catch(() => {});

    runInspect('JUP', 0.5);
  }, [runInspect]);

  async function handleProtectedSwap() {
    if (!report) return;
    if (!publicKey) {
      setStatusMsg({
        kind: 'err',
        text: 'Please connect a Solana wallet (Phantom / Solflare) in the header first.',
      });
      return;
    }
    if (report.isSimulatedDemo) {
      setStatusMsg({
        kind: 'err',
        text: 'Threat Lab SIMTRAP is a synthetic Token-2022 trap fixture. Use "Record On-Chain Safety Receipt (Devnet)" below to test real wallet signing!',
      });
      return;
    }

    setSwapBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/swap/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outputMint: report.mint,
          tradeSizeSol,
          userPublicKey: publicKey.toBase58(),
          allowDangerousOverride: overrideDanger,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Swap blocked by BlinkShield');
      }

      const rawBytes = Uint8Array.from(atob(data.swapTransaction), (c) => c.charCodeAt(0));
      const vtx = VersionedTransaction.deserialize(rawBytes);
      const sig = await sendTransaction(vtx, connection);
      setStatusMsg({
        kind: 'ok',
        text: `Protected Swap submitted! TX: ${sig.slice(0, 14)}...`,
        txUrl: `https://solscan.io/tx/${sig}`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Swap failed or rejected by wallet',
      });
    } finally {
      setSwapBusy(false);
    }
  }

  async function handleDevnetAttest() {
    if (!report) return;
    if (!publicKey) {
      setStatusMsg({
        kind: 'err',
        text: 'Connect your Solana wallet (switched to Devnet) to sign a free safety receipt TX.',
      });
      return;
    }

    setSwapBusy(true);
    setStatusMsg(null);
    try {
      const targetMint = report.isSimulatedDemo
        ? 'So11111111111111111111111111111111111111112'
        : report.mint;
      const res = await fetch('/api/attest/devnet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mint: targetMint,
          userPublicKey: publicKey.toBase58(),
          verdict: report.isSimulatedDemo ? `${report.verdict}-DEMO` : report.verdict,
          score: report.score,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to build Devnet receipt');

      const rawBytes = Uint8Array.from(atob(data.transaction), (c) => c.charCodeAt(0));
      const legacyTx = Transaction.from(rawBytes);
      const sig = await sendTransaction(legacyTx, connection);
      setStatusMsg({
        kind: 'ok',
        text: `On-chain Devnet Safety Receipt recorded! Sig: ${sig.slice(0, 14)}...`,
        txUrl: `https://explorer.solana.com/tx/${sig}?cluster=devnet`,
      });
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Devnet attestation cancelled or failed (ensure wallet has Devnet SOL)',
      });
    } finally {
      setSwapBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.09),_transparent_50%),#060911] text-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 shadow-lg shadow-emerald-500/20">
              <Shield className="h-5 w-5 text-slate-950" strokeWidth={2.5} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight text-white">
                  BlinkShield
                </span>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  SOLANA + COINGECKO
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Pre-Swap AI Token Check & Protective Solana Blink
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Beginner vs X-Ray Mode Toggle */}
            <div className="flex rounded-xl border border-slate-800 bg-slate-900 p-1 text-xs">
              <button
                onClick={() => setProMode(false)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  !proMode ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                Simple Mode
              </button>
              <button
                onClick={() => setProMode(true)}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition ${
                  proMode ? 'bg-sky-500 text-slate-950' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                X-Ray Pro
              </button>
            </div>

            <WalletMultiButton />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
        {/* Hero Search + Presets */}
        <section className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-5 shadow-2xl">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                Check any Solana token in plain English before you swap.
              </h1>
              <p className="mt-1 text-sm text-slate-400">
                Inspects live CoinGecko market & pool depth, Solana Mint/Freeze & Token-2022 trap extensions, and Jupiter buy+sell round-trip execution in one protective Blink.
              </p>
            </div>
            <a
              href="https://www.coingecko.com?utm_source=blinkshield&utm_medium=referral"
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Powered by CoinGecko API
            </a>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runInspect(query, tradeSizeSol);
            }}
            className="mt-4 flex flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Paste any Solana token mint address or symbol (e.g. JUP, BONK, WIF, USDC)..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-3 pl-10 pr-4 text-sm text-white placeholder-slate-500 outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              {loading ? 'Scanning Chain...' : 'Scan Token Safety'}
            </button>
          </form>

          {/* Preset Tokens + Threat Lab */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">Quick tests:</span>
            {presets.map((p) => (
              <button
                key={p.mint}
                onClick={() => runInspect(p.mint, tradeSizeSol)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-emerald-500/50 hover:text-emerald-300"
              >
                <span className="font-bold">{p.symbol}</span>
                <span className="text-[10px] text-slate-400">{p.tag}</span>
              </button>
            ))}
            <button
              onClick={runThreatLab}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Threat Lab: Test Token-2022 Trap Demo
            </button>
          </div>
        </section>

        {/* Live CoinGecko Trending on Solana Ribbon */}
        {trending.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                <Flame className="h-4 w-4 text-amber-400" />
                Live Trending on Solana (Click any pool to run Pre-Swap Check)
              </div>
              <span className="text-[11px] text-slate-500">Source: CoinGecko / GeckoTerminal</span>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-2">
              {trending.map((t) => (
                <button
                  key={t.poolAddress || t.mint}
                  onClick={() => runInspect(t.mint, tradeSizeSol)}
                  className="flex min-w-[200px] shrink-0 items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/80 p-2.5 text-left transition hover:border-emerald-500/40"
                >
                  {t.image ? (
                    <img src={t.image} alt={t.symbol} className="h-8 w-8 rounded-lg object-cover" />
                  ) : (
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-xs font-bold text-slate-300">
                      {t.symbol.slice(0, 3)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-bold text-white">{t.symbol}</span>
                      {t.priceChange24hPct !== null && (
                        <span
                          className={`text-[11px] font-semibold ${
                            t.priceChange24hPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {t.priceChange24hPct >= 0 ? '+' : ''}
                          {t.priceChange24hPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{fmtUsd(t.priceUsd)}</span>
                      <span>Liq {fmtUsd(t.reserveUsd)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {/* Main Report Grid */}
        {report && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left Column: Verdict, Plain-English Guide, Checks, Chart, AI Copilot */}
            <div className="space-y-5 lg:col-span-7">
              {report.isSimulatedDemo && (
                <div className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                  <span>
                    <strong>Synthetic Threat Lab Simulation:</strong> This is a synthetic Token-2022 rug fixture (Permanent Delegate + 15% Transfer Tax + Freeze Authority + 38% round-trip loss) processed through the live BlinkShield Risk Engine so you can verify DANGER blocking safely.
                  </span>
                </div>
              )}

              {/* Token Identity + Score Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-3">
                    {report.image ? (
                      <img
                        src={report.image}
                        alt={report.symbol}
                        className="h-12 w-12 rounded-xl border border-slate-700 object-cover"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-sm font-bold text-slate-200">
                        {report.symbol.slice(0, 4)}
                      </div>
                    )}
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-lg font-extrabold text-white">
                          {report.name} ({report.symbol})
                        </h2>
                        {report.solana.isToken2022 && (
                          <span className="rounded bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-300">
                            Token-2022
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400">
                        <span>{report.mint.slice(0, 8)}...{report.mint.slice(-6)}</span>
                        <a
                          href={report.market.coingeckoUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                        >
                          CoinGecko <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xl font-extrabold text-white">
                      {fmtUsd(report.market.priceUsd)}
                    </div>
                    <div className="text-xs text-slate-400">
                      Liq {fmtUsd(report.market.totalReserveUsd)} · 24h Vol {fmtUsd(report.market.volume24hUsd)}
                    </div>
                  </div>
                </div>

                <ScoreGauge score={report.score} verdict={report.verdict} />

                {report.hardStopReasons.length > 0 && (
                  <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3">
                    <div className="text-xs font-bold uppercase tracking-wider text-rose-300">
                      Critical Hard-Stop Triggers
                    </div>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-rose-200">
                      {report.hardStopReasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-sm leading-relaxed text-slate-200">
                  {proMode ? report.summaryPro : report.summarySimple}
                </p>
              </div>

              {/* Beginner 4-Question Bento Card */}
              {!proMode && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      1. Can I buy this?
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {report.beginnersGuide.canYouBuy}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                      2. Can I sell later?
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {report.beginnersGuide.canYouSell}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                      3. Are there hidden taxes?
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {report.beginnersGuide.hiddenFees}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-violet-400">
                      4. Whale concentration?
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {report.beginnersGuide.whaleRisk}
                    </p>
                  </div>
                </div>
              )}

              {/* CoinGecko OHLCV Chart */}
              <OhlcvChart
                candles={report.market.ohlcvHourly}
                symbol={report.symbol}
                volatilityPct={report.market.realizedVolatility24hPct}
              />

              {/* AI Copilot */}
              <AiCopilotPanel report={report} />

              {/* Full Safety Checks Breakdown */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">
                    {proMode ? 'Technical Audit Matrix' : 'Step-by-Step Safety Breakdown'}
                  </h3>
                  <span className="text-xs text-slate-400">{report.checks.length} live checks</span>
                </div>
                <div className="space-y-2">
                  {report.checks.map((chk) => {
                    const badge = severityBadge(chk.severity);
                    return (
                      <div
                        key={chk.id}
                        className={`flex items-start gap-3 rounded-xl border p-3 ${badge.cls}`}
                      >
                        <div className="mt-0.5 shrink-0">{badge.icon}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white">
                              {proMode ? chk.label : chk.plainTitle}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-400">
                                {chk.source}
                              </span>
                              {chk.pointsDelta < 0 && (
                                <span className="font-mono text-[10px] font-bold text-rose-400">
                                  {chk.pointsDelta} pts
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="mt-1 text-xs text-slate-300">
                            {proMode ? chk.proDetail : chk.plainDetail}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Column: Swap Execution Guard, Solana Blink Card, Provenance */}
            <div className="space-y-5 lg:col-span-5">
              {/* Execution & Protected Swap Box */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 shadow-xl">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-sm font-bold text-white">Protected Swap Simulator</h3>
                  </div>
                  <span className="text-[11px] text-slate-400">Jupiter + CoinGecko Truth</span>
                </div>

                {/* Trade Size Selector */}
                <div className="mb-4">
                  <label className="mb-1.5 block text-xs text-slate-400">
                    Test trade size (SOL)
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {[0.1, 0.5, 1, 5].map((sz) => (
                      <button
                        key={sz}
                        onClick={() => {
                          setTradeSizeSol(sz);
                          if (!report.isSimulatedDemo) runInspect(report.mint, sz);
                        }}
                        className={`rounded-xl border py-2 text-xs font-bold transition ${
                          tradeSizeSol === sz
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {sz} SOL
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">You receive (Jupiter)</span>
                    <span className="font-mono font-bold text-white">
                      {report.simulation.error
                        ? 'No Route'
                        : `~${fmtQty(report.simulation.outAmountUi)} ${report.symbol}`}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">CoinGecko Reference Price</span>
                    <span className="font-mono text-slate-200">
                      {fmtUsd(report.simulation.coingeckoRefPriceUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">DEX Effective Price</span>
                    <span className="font-mono text-slate-200">
                      {fmtUsd(report.simulation.effectivePriceUsd)}
                      {report.simulation.priceVsCoinGeckoPct !== null && (
                        <span className="ml-1 text-[10px] text-slate-400">
                          ({report.simulation.priceVsCoinGeckoPct >= 0 ? '+' : ''}
                          {report.simulation.priceVsCoinGeckoPct}%)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Price Impact</span>
                    <span
                      className={`font-mono font-semibold ${
                        (report.simulation.priceImpactPct ?? 0) > 5
                          ? 'text-rose-400'
                          : 'text-emerald-400'
                      }`}
                    >
                      {report.simulation.priceImpactPct !== null
                        ? `${report.simulation.priceImpactPct}%`
                        : 'N/A'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Reverse Sell Round-Trip Cost</span>
                    <span
                      className={`font-mono font-semibold ${
                        report.simulation.honeypotSuspected ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {report.simulation.roundTripLossPct !== null
                        ? `${report.simulation.roundTripLossPct}%`
                        : 'N/A'}
                    </span>
                  </div>
                  {report.simulation.routeLabels.length > 0 && (
                    <div className="flex justify-between border-t border-slate-800 pt-2">
                      <span className="text-slate-400">Route DEXs</span>
                      <span className="text-slate-300">
                        {report.simulation.routeLabels.join(' → ')}
                      </span>
                    </div>
                  )}
                </div>

                {report.verdict === 'DANGER' && (
                  <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <input
                      type="checkbox"
                      checked={overrideDanger}
                      onChange={(e) => setOverrideDanger(e.target.checked)}
                      className="mt-0.5 accent-rose-500"
                    />
                    <span>
                      I understand this token triggered critical DANGER flags and could freeze or drain funds.
                    </span>
                  </label>
                )}

                <div className="mt-4 space-y-2.5">
                  <button
                    disabled={
                      swapBusy ||
                      (report.verdict === 'DANGER' && !overrideDanger) ||
                      Boolean(report.simulation.error)
                    }
                    onClick={handleProtectedSwap}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold transition ${
                      report.verdict === 'DANGER'
                        ? 'bg-rose-600 text-white hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-500'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50'
                    }`}
                  >
                    {report.verdict === 'DANGER' && !overrideDanger ? (
                      <>
                        <Lock className="h-4 w-4" /> Swap Blocked by BlinkShield
                      </>
                    ) : swapBusy ? (
                      'Building Transaction...'
                    ) : (
                      `Swap ${tradeSizeSol} SOL → ${report.symbol} (Mainnet)`
                    )}
                  </button>

                  <button
                    disabled={swapBusy}
                    onClick={handleDevnetAttest}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 py-2.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    Record On-Chain Safety Receipt (Solana Devnet · Free Test)
                  </button>
                </div>

                {statusMsg && (
                  <div
                    className={`mt-3 rounded-xl border p-3 text-xs ${
                      statusMsg.kind === 'ok'
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                        : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                    }`}
                  >
                    <p>{statusMsg.text}</p>
                    {statusMsg.txUrl && (
                      <a
                        href={statusMsg.txUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 inline-flex items-center gap-1 font-semibold underline"
                      >
                        Verify Transaction on Explorer <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* Interactive Solana Blink Card */}
              <BlinkPreviewCard report={report} onStatusMsg={setStatusMsg} />

              {/* X-Ray Pro Mode: Pool Breakdown + Endpoint Provenance */}
              {proMode && (
                <div className="space-y-4">
                  {report.market.pools.length > 0 && (
                    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                        Solana DEX Pools (CoinGecko / GeckoTerminal)
                      </h3>
                      <div className="space-y-2 text-xs">
                        {report.market.pools.map((p) => (
                          <div
                            key={p.address}
                            className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-2"
                          >
                            <div>
                              <div className="font-semibold text-white">{p.name}</div>
                              <div className="text-[10px] text-slate-400">
                                {p.dex} · 24h Buys {p.buys24h} / Sells {p.sells24h}
                              </div>
                            </div>
                            <div className="text-right font-mono">
                              <div className="text-emerald-400">{fmtUsd(p.reserveUsd)}</div>
                              <div className="text-[10px] text-slate-500">
                                Vol {fmtUsd(p.volume24hUsd)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
                    <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                      Live Data Provenance ({report.market.planUsed} mode)
                    </h3>
                    <div className="space-y-1.5 font-mono text-[11px]">
                      {report.provenance.map((tr, i) => (
                        <div
                          key={`${tr.endpoint}-${i}`}
                          className="flex items-center justify-between gap-3 rounded bg-slate-950 px-2.5 py-1.5"
                        >
                          <span className="min-w-0 flex-1 truncate text-slate-300" title={`[${tr.source}] ${tr.endpoint}`}>
                            [{tr.source}] {tr.endpoint}
                          </span>
                          <span className={`shrink-0 ${tr.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                            {tr.ok ? (tr.cached ? 'CACHED' : `${tr.latencyMs}ms`) : tr.note || 'FAIL'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer with Required CoinGecko Attribution */}
      <footer className="mt-10 border-t border-slate-800/80 bg-slate-950/90 py-6 text-center text-xs text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row">
          <span>
            BlinkShield — Built for the{' '}
            <strong className="text-slate-200">Long Tail: A Solana Hackathon</strong> (Consumer Apps Track).
          </span>
          <a
            href="https://www.coingecko.com?utm_source=blinkshield&utm_medium=referral"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-emerald-400 hover:underline"
          >
            Market, Token, OHLCV & Onchain Pool Data powered by CoinGecko API
          </a>
        </div>
      </footer>
    </div>
  );
}
