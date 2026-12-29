import React, { useState } from 'react';
import { Copy, Check, Trash2 } from 'lucide-react';
import type { TerminalLogLine } from '../lib/types';

interface TerminalPanelProps {
  logs: TerminalLogLine[];
  title?: string;
  onClear?: () => void;
}

const LEVEL_COLORS: Record<TerminalLogLine['level'], string> = {
  info: 'text-cyan-300',
  ok: 'text-[#00ff88]',
  warn: 'text-amber-300',
  alert: 'text-rose-400',
};

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  logs,
  title = 'Activity Terminal',
  onClear,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = logs.map((l) => `${l.timestamp} [ ${l.tag} ] ${l.message}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable inside restricted iframes
    }
  };

  return (
    <section
      aria-label={title}
      className="dg-glass dg-scan-line rounded-xl overflow-hidden flex flex-col h-full"
    >
      <div className="flex items-center justify-between gap-4 border-b border-white/10 px-4 py-3 bg-[#060a0e]">
        <div className="min-w-0">
          <h3 className="font-display text-sm font-semibold tracking-wide text-slate-100 truncate">
            {title}
          </h3>
          <p className="font-mono text-[11px] text-slate-400">
            Read-only event log · No shell command execution
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            disabled={logs.length === 0}
            aria-label="Copy terminal output"
            className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 hover:border-white/25 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#00ff88]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              disabled={logs.length === 0}
              aria-label="Clear terminal view"
              className="inline-flex items-center justify-center rounded-md border border-white/10 p-1.5 text-slate-400 hover:border-white/25 hover:text-white disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto bg-[#040608] p-4 font-mono text-xs leading-relaxed min-h-[220px] max-h-[300px]">
        {logs.length === 0 ? (
          <div className="text-slate-500">
            <p>[ SYSTEM INITIALIZED ] Waiting for a scan request or authentication event.</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {logs.map((line, idx) => (
              <li key={`${line.timestamp}-${line.tag}-${idx}`} className="flex flex-wrap gap-x-2">
                <span className="text-slate-500 tabular-nums shrink-0">{line.timestamp}</span>
                <span className={`font-semibold shrink-0 ${LEVEL_COLORS[line.level]}`}>
                  [ {line.tag} ]
                </span>
                <span className="text-slate-300 break-words">{line.message}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex items-center gap-1.5 text-[#00ff88]">
          <span>ready</span>
          <span className="dg-cursor" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
};
