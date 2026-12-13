import type { OhlcvCandle } from '../types';

export function OhlcvChart({
  candles,
  symbol,
  volatilityPct,
}: {
  candles: OhlcvCandle[];
  symbol: string;
  volatilityPct: number | null;
}) {
  if (candles.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center rounded-xl border border-slate-800 bg-slate-900/50 text-xs text-slate-500">
        24h hourly OHLCV chart unavailable for this pool right now
      </div>
    );
  }

  const closes = candles.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const range = max - min || min * 0.01 || 1;
  const width = 520;
  const height = 130;
  const padX = 8;
  const padY = 12;

  const points = candles.map((c, idx) => {
    const x = padX + (idx / (candles.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (c.close - min) / range) * (height - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const up = closes[closes.length - 1] >= closes[0];
  const stroke = up ? '#10b981' : '#f43f5e';
  const fill = up ? 'rgba(16,185,129,0.14)' : 'rgba(244,63,94,0.14)';
  const areaPoints = `${padX},${height - padY} ${points.join(' ')} ${width - padX},${height - padY}`;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">
      <div className="mb-2 flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-300">
          {symbol} 24h Hourly Price Action
        </span>
        <div className="flex items-center gap-3 text-slate-400">
          {volatilityPct !== null && (
            <span>24h Volatility: <strong className="text-slate-200">{volatilityPct}%</strong></span>
          )}
          <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            CoinGecko / GeckoTerminal OHLCV
          </span>
        </div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-32 w-full">
        <polygon points={areaPoints} fill={fill} />
        <polyline fill="none" stroke={stroke} strokeWidth="2.4" points={points.join(' ')} />
      </svg>
      <div className="mt-1 flex justify-between text-[11px] font-mono text-slate-500">
        <span>24h Low: ${min.toPrecision(4)}</span>
        <span>24h High: ${max.toPrecision(4)}</span>
      </div>
    </div>
  );
}
