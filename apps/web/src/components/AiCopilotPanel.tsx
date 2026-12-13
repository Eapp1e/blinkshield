import { useEffect, useState } from 'react';
import { Bot, Send, Settings2, Sparkles } from 'lucide-react';
import type { TokenSafetyReport } from '../types';

const PRESET_QUESTIONS = [
  'Can the creator steal or freeze my tokens?',
  'Can I actually sell after buying?',
  'Why is the price impact or spread what it is?',
  'How concentrated are top holders?',
];

export function AiCopilotPanel({ report }: { report: TokenSafetyReport }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [citations, setCitations] = useState<string[]>([]);
  const [modeLabel, setModeLabel] = useState<string>('');
  const [loading, setLoading] = useState(false);

  const [showSettings, setShowSettings] = useState(false);
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmBaseUrl, setLlmBaseUrl] = useState('https://api.openai.com/v1');
  const [llmModel, setLlmModel] = useState('gpt-4o-mini');

  useEffect(() => {
    setAnswer(null);
    setCitations([]);
    setModeLabel('');
    setQuestion('');
  }, [report.mint]);

  async function askQuestion(qText: string) {
    if (!qText.trim()) return;
    setLoading(true);
    try {
      if (report.isSimulatedDemo) {
        setAnswer(
          `Simulated Threat Lab Analysis for ${report.symbol}: Do NOT swap this token. It has an active Token-2022 Permanent Delegate (allowing arbitrary withdrawal from your wallet), a 15% transfer fee, active Freeze Authority, and a 38% round-trip loss on reverse swap simulation.`,
        );
        setCitations([
          'Token-2022 PermanentDelegate: ACTIVE',
          'TransferFeeConfig: 1500 bps (15%)',
          'Freeze Authority: ACTIVE',
          'Round-Trip Loss: 38.0%',
        ]);
        setModeLabel('deterministic-grounded');
        return;
      }

      const res = await fetch('/api/ai/explain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mint: report.mint,
          tradeSizeSol: report.simulation.tradeSizeSol,
          question: qText,
          llmApiKey: llmApiKey.trim() || undefined,
          llmBaseUrl: llmBaseUrl.trim() || undefined,
          llmModel: llmModel.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to get AI explanation');
      setAnswer(data.answer);
      setCitations(data.citations || []);
      setModeLabel(data.mode || 'deterministic-grounded');
    } catch (err) {
      setAnswer(err instanceof Error ? err.message : 'Unable to answer right now.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold text-white">BlinkShield AI Safety Copilot</h3>
          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            Data-Grounded · Zero Jargon
          </span>
        </div>
        <button
          onClick={() => setShowSettings((s) => !s)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
          title="Optional: supply your own OpenAI-compatible API key"
        >
          <Settings2 className="h-3 w-3" />
          {llmApiKey ? 'BYOK Active' : 'Optional LLM Key'}
        </button>
      </div>

      {showSettings && (
        <div className="mb-3 grid gap-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs">
          <p className="text-slate-400">
            Works 100% offline-deterministic with zero key. Optionally add any OpenAI-compatible key (kept only in tab memory):
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <input
              type="password"
              value={llmApiKey}
              onChange={(e) => setLlmApiKey(e.target.value)}
              placeholder="sk-... (optional)"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={llmBaseUrl}
              onChange={(e) => setLlmBaseUrl(e.target.value)}
              placeholder="Base URL"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              value={llmModel}
              onChange={(e) => setLlmModel(e.target.value)}
              placeholder="Model"
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white outline-none focus:border-emerald-500"
            />
          </div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap gap-1.5">
        {PRESET_QUESTIONS.map((pq) => (
          <button
            key={pq}
            disabled={loading}
            onClick={() => {
              setQuestion(pq);
              askQuestion(pq);
            }}
            className="rounded-lg border border-slate-700/80 bg-slate-800/80 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
          >
            {pq}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={`Ask anything about ${report.symbol} in plain English...`}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>

      {answer && (
        <div className="mt-3 rounded-xl border border-emerald-500/25 bg-slate-950/90 p-3 text-xs leading-relaxed text-slate-200">
          <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
            <Sparkles className="h-3 w-3" />
            <span>{modeLabel === 'llm-grounded' ? 'LLM Grounded Explanation' : 'Verified Grounded Answer'}</span>
          </div>
          <p className="whitespace-pre-line">{answer}</p>
          {citations.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-800 pt-2">
              {citations.map((c) => (
                <span
                  key={c}
                  className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-400"
                >
                  {c}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
