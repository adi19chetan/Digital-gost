import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check, Trash2, Terminal as TerminalIcon } from 'lucide-react';
import type { TerminalLogLine } from '../lib/types';

interface TerminalPanelProps {
  logs: TerminalLogLine[];
  title?: string;
  onClear?: () => void;
}

const LEVEL_COLORS: Record<TerminalLogLine['level'], string> = {
  info: 'text-cyan-300',
  ok: 'text-[#00ff88] dg-phosphor',
  warn: 'text-amber-300',
  alert: 'text-rose-400',
};

export const TerminalPanel: React.FC<TerminalPanelProps> = ({
  logs,
  title = 'Activity Terminal',
  onClear,
}) => {
  const [copied, setCopied] = useState(false);
  const [cmdInput, setCmdInput] = useState('');
  const [filterTerm, setFilterTerm] = useState('');
  const [localReplies, setLocalReplies] = useState<TerminalLogLine[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const visibleLogs = [...logs, ...localReplies].filter((l) => {
    if (!filterTerm) return true;
    const q = filterTerm.toLowerCase();
    return l.tag.toLowerCase().includes(q) || l.message.toLowerCase().includes(q);
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs.length, localReplies.length]);

  const handleCopy = async () => {
    const text = visibleLogs.map((l) => `${l.timestamp} [ ${l.tag} ] ${l.message}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable inside restricted iframes
    }
  };

  const handleSafeCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cmdInput.trim();
    if (!raw) return;
    const now = new Date().toISOString().slice(11, 19);
    const cmd = raw.toLowerCase();

    if (cmd === 'clear') {
      setLocalReplies([]);
      setFilterTerm('');
      onClear?.();
    } else if (cmd === 'help') {
      setLocalReplies((prev) => [
        ...prev,
        {
          timestamp: now,
          tag: 'HELP',
          level: 'info',
          message: 'Safe read-only commands: help, status, filter <word>, reset, clear. Shell execution is disabled.',
        },
      ]);
    } else if (cmd === 'status') {
      setLocalReplies((prev) => [
        ...prev,
        {
          timestamp: now,
          tag: 'STATUS',
          level: 'ok',
          message: `${logs.length} authentic event line(s) loaded. Read-only mode active.`,
        },
      ]);
    } else if (cmd === 'reset') {
      setFilterTerm('');
      setLocalReplies((prev) => [
        ...prev,
        { timestamp: now, tag: 'FILTER', level: 'info', message: 'Log filter cleared.' },
      ]);
    } else if (cmd.startsWith('filter ')) {
      const term = raw.slice(7).trim();
      setFilterTerm(term);
      setLocalReplies((prev) => [
        ...prev,
        { timestamp: now, tag: 'FILTER', level: 'info', message: `Filtering events matching "${term}".` },
      ]);
    } else {
      setLocalReplies((prev) => [
        ...prev,
        {
          timestamp: now,
          tag: 'BLOCKED',
          level: 'warn',
          message: `Command "${raw}" is disabled. This terminal only displays app events (type "help").`,
        },
      ]);
    }
    setCmdInput('');
  };

  return (
    <section
      aria-label={title}
      className="dg-hud-card dg-scan-line rounded-xl overflow-hidden flex flex-col h-full"
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 bg-[#05090d]">
        <div className="flex items-center gap-2.5 min-w-0">
          <TerminalIcon className="h-4 w-4 dg-accent-text shrink-0" />
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold tracking-wide text-slate-100 truncate">
              {title}
            </h3>
            <p className="font-mono text-[10px] text-slate-400">
              Read-only stream · Type &quot;help&quot;
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            disabled={visibleLogs.length === 0}
            aria-label="Copy terminal output"
            className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 font-mono text-[11px] text-slate-300 hover:border-[#00ff88]/50 hover:text-white disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#00ff88]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          {onClear && (
            <button
              type="button"
              onClick={() => {
                setLocalReplies([]);
                setFilterTerm('');
                onClear();
              }}
              disabled={logs.length === 0 && localReplies.length === 0}
              aria-label="Clear terminal view"
              className="inline-flex items-center justify-center rounded-md border border-white/10 p-1.5 text-slate-400 hover:border-[#00ff88]/50 hover:text-white disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto bg-[#030507] p-4 font-mono text-xs leading-relaxed min-h-[200px] max-h-[250px]"
      >
        {visibleLogs.length === 0 ? (
          <div className="text-slate-500">
            <p>[ SYSTEM INITIALIZED ] Waiting for a scan request or authentication event.</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {visibleLogs.map((line, idx) => (
              <li
                key={`${line.timestamp}-${line.tag}-${idx}`}
                className="flex flex-wrap gap-x-2 dg-log-enter"
                style={{ animationDelay: `${Math.min(idx * 35, 240)}ms` }}
              >
                <span className="text-slate-500 tabular-nums shrink-0">{line.timestamp}</span>
                <span className={`font-semibold shrink-0 ${LEVEL_COLORS[line.level]}`}>
                  [ {line.tag} ]
                </span>
                <span className="text-slate-200 break-words">{line.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Safe client-only terminal input (never executes OS commands) */}
      <form
        onSubmit={handleSafeCommand}
        className="flex items-center gap-2 border-t border-white/10 bg-[#05090d] px-4 py-2.5 font-mono text-xs"
      >
        <span className="dg-accent-text dg-phosphor shrink-0">ghost:~$</span>
        <label htmlFor="dg-terminal-cmd" className="sr-only">
          Read-only terminal filter command
        </label>
        <input
          id="dg-terminal-cmd"
          type="text"
          value={cmdInput}
          onChange={(e) => setCmdInput(e.target.value)}
          placeholder="help | status | filter <term> | clear"
          autoComplete="off"
          className="flex-1 min-w-0 bg-transparent text-[#ecfff5] placeholder-slate-600 focus:outline-none"
        />
        <span className="dg-cursor shrink-0" aria-hidden="true" />
      </form>
    </section>
  );
};
