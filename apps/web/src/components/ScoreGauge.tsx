import type { Verdict } from '../types';

export function ScoreGauge({ score, verdict }: { score: number; verdict: Verdict }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;

  const colorMap: Record<Verdict, { stroke: string; text: string; bg: string; label: string }> = {
    SAFE: {
      stroke: '#10b981',
      text: 'text-emerald-400',
      bg: 'bg-emerald-500/15 border-emerald-500/40',
      label: 'SAFE TO SWAP',
    },
    CAUTION: {
      stroke: '#f59e0b',
      text: 'text-amber-400',
      bg: 'bg-amber-500/15 border-amber-500/40',
      label: 'PROCEED WITH CAUTION',
    },
    DANGER: {
      stroke: '#f43f5e',
      text: 'text-rose-400',
      bg: 'bg-rose-500/15 border-rose-500/40',
      label: 'HIGH RISK · BLOCKED',
    },
  };

  const c = colorMap[verdict];

  return (
    <div className="flex items-center gap-4">
      <div className="relative h-28 w-28 shrink-0">
        <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke="rgba(148,163,184,0.16)"
            strokeWidth="9"
          />
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke={c.stroke}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ transition: 'stroke-dashoffset 500ms ease' }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`text-2xl font-extrabold ${c.text}`}>{clamped}</span>
          <span className="text-[10px] uppercase tracking-wider text-slate-400">/ 100</span>
        </div>
      </div>
      <div>
        <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold tracking-wide ${c.bg} ${c.text}`}>
          {c.label}
        </span>
        <p className="mt-2 text-xs text-slate-400">
          Combined score from Solana RPC authorities, CoinGecko pool depth, and Jupiter buy/sell routing.
        </p>
      </div>
    </div>
  );
}
