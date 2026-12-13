import { useEffect, useState } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { Transaction, VersionedTransaction } from '@solana/web3.js';
import { Check, Copy, ExternalLink, ShieldAlert, ShieldCheck, Zap } from 'lucide-react';
import type { TokenSafetyReport } from '../types';

interface BlinkActionDef {
  type: string;
  label: string;
  href: string;
  parameters?: Array<{ name: string; label: string; required?: boolean }>;
}

interface ActionGetJson {
  icon: string;
  title: string;
  description: string;
  label: string;
  links?: { actions: BlinkActionDef[] };
}

export function BlinkPreviewCard({
  report,
  onStatusMsg,
}: {
  report: TokenSafetyReport;
  onStatusMsg: (msg: { kind: 'ok' | 'err' | 'info'; text: string; txUrl?: string }) => void;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [actionMeta, setActionMeta] = useState<ActionGetJson | null>(null);
  const [customAmt, setCustomAmt] = useState('0.25');
  const [copied, setCopied] = useState(false);
  const [busyHref, setBusyHref] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4020';
  const actionUrl = `${origin}/api/actions/guard-swap?mint=${encodeURIComponent(report.mint)}`;
  const dialToUrl = `https://dial.to/?action=${encodeURIComponent(`solana-action:${actionUrl}`)}`;

  useEffect(() => {
    if (report.isSimulatedDemo) {
      setActionMeta({
        icon: '',
        title: `BlinkShield 🛑 DANGER (${report.score}/100) · ${report.name}`,
        description: report.summarySimple,
        label: 'Blocked',
        links: {
          actions: [
            {
              type: 'transaction',
              label: 'Record Safety Block on Devnet (0 SOL Risk)',
              href: `/api/actions/guard-swap?mint=${report.mint}&attestOnly=true`,
            },
          ],
        },
      });
      return;
    }

    let cancelled = false;
    setActionMeta(null);
    fetch(`/api/actions/guard-swap?mint=${encodeURIComponent(report.mint)}&amount=${report.simulation.tradeSizeSol}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) setActionMeta(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [report.mint, report.score, report.verdict, report.isSimulatedDemo, report.name, report.summarySimple]);

  async function handleCopy() {
    await navigator.clipboard.writeText(actionUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function executeBlinkAction(href: string) {
    if (!publicKey) {
      onStatusMsg({ kind: 'err', text: 'Connect a Solana wallet (Phantom / Solflare) in the top right first.' });
      return;
    }
    const resolvedHref = href.replace('{amount}', encodeURIComponent(customAmt || '0.25'));
    setBusyHref(href);
    try {
      let txBase64 = '';
      let message = '';
      let isDevnet = resolvedHref.includes('attestOnly=true') || report.isSimulatedDemo;

      if (report.isSimulatedDemo) {
        const res = await fetch('/api/attest/devnet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mint: 'So11111111111111111111111111111111111111112',
            userPublicKey: publicKey.toBase58(),
            verdict: `${report.verdict}-DEMO-BLOCK`,
            score: report.score,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to build attestation');
        txBase64 = data.transaction;
        message = 'Simulated Threat Lab block attested on Solana Devnet!';
        isDevnet = true;
      } else {
        const res = await fetch(resolvedHref, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account: publicKey.toBase58() }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Blink action failed');
        txBase64 = data.transaction;
        message = data.message || 'Transaction ready';
      }

      const rawBytes = Uint8Array.from(atob(txBase64), (c) => c.charCodeAt(0));
      let sig: string;
      try {
        const vtx = VersionedTransaction.deserialize(rawBytes);
        sig = await sendTransaction(vtx, connection);
      } catch {
        const legacyTx = Transaction.from(rawBytes);
        sig = await sendTransaction(legacyTx, connection);
      }

      const txUrl = isDevnet
        ? `https://explorer.solana.com/tx/${sig}?cluster=devnet`
        : `https://solscan.io/tx/${sig}`;
      onStatusMsg({ kind: 'ok', text: `${message} Sig: ${sig.slice(0, 12)}...`, txUrl });
    } catch (err) {
      onStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Wallet rejected or transaction failed',
      });
    } finally {
      setBusyHref(null);
    }
  }

  const borderClass =
    report.verdict === 'SAFE'
      ? 'border-emerald-500/35'
      : report.verdict === 'CAUTION'
        ? 'border-amber-500/35'
        : 'border-rose-500/45';

  return (
    <div className={`rounded-2xl border ${borderClass} bg-slate-900/90 p-4 shadow-xl`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-emerald-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Interactive Solana Blink Card
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
            {copied ? 'Copied Blink' : 'Copy Blink URL'}
          </button>
          <a
            href={dialToUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700"
          >
            dial.to <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Rendered Blink UI Preview */}
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
        <div className="flex items-center gap-3 border-b border-slate-800/80 bg-slate-900/60 p-3.5">
          {report.image ? (
            <img
              src={report.image}
              alt={report.symbol}
              className="h-12 w-12 rounded-xl border border-slate-700 object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-800">
              {report.verdict === 'DANGER' ? (
                <ShieldAlert className="h-6 w-6 text-rose-400" />
              ) : (
                <ShieldCheck className="h-6 w-6 text-emerald-400" />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h4 className="truncate text-sm font-bold text-white">
              {actionMeta?.title || `BlinkShield · ${report.name} (${report.symbol})`}
            </h4>
            <p className="mt-0.5 line-clamp-2 text-xs text-slate-400">
              {actionMeta?.description || report.summarySimple}
            </p>
          </div>
        </div>

        <div className="space-y-2.5 p-3.5">
          {actionMeta?.links?.actions.some((a) => a.parameters?.length) && (
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.05"
                min="0.01"
                value={customAmt}
                onChange={(e) => setCustomAmt(e.target.value)}
                className="w-28 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white outline-none focus:border-emerald-500"
                placeholder="SOL amount"
              />
              <span className="text-xs text-slate-400">Custom SOL input for Blink action</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(actionMeta?.links?.actions ?? []).map((act) => {
              const isDangerBtn = act.label.includes('Override') || report.verdict === 'DANGER';
              const isAttest = act.href.includes('attestOnly=true');
              return (
                <button
                  key={act.label}
                  disabled={busyHref !== null}
                  onClick={() => executeBlinkAction(act.href)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    isAttest
                      ? 'border border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                      : isDangerBtn
                        ? 'border border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                        : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  } disabled:opacity-50`}
                >
                  {busyHref === act.href ? 'Signing...' : act.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <p className="mt-2 truncate font-mono text-[10px] text-slate-500">
        Action endpoint: {actionUrl}
      </p>
    </div>
  );
}
