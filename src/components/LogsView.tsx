import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Pause,
  Play,
  Search,
  Trash2,
} from 'lucide-react';
import { LogEntry, LogSeverity, LogSource } from '../types/vm';

interface LogsViewProps {
  logs: LogEntry[];
  setLogs: React.Dispatch<React.SetStateAction<LogEntry[]>>;
  isStreaming: boolean;
  setIsStreaming: React.Dispatch<React.SetStateAction<boolean>>;
}

export const LogsView: React.FC<LogsViewProps> = ({
  logs,
  setLogs,
  isStreaming,
  setIsStreaming,
}) => {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | LogSeverity>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | LogSource>('ALL');
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const filteredLogs = useMemo(() => {
    return logs.filter((entry) => {
      if (severityFilter !== 'ALL' && entry.severity !== severityFilter) return false;
      if (sourceFilter !== 'ALL' && entry.source !== sourceFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          entry.message.toLowerCase().includes(q) ||
          entry.source.toLowerCase().includes(q) ||
          String(entry.pid).includes(q)
        );
      }
      return true;
    });
  }, [logs, severityFilter, sourceFilter, search]);

  useEffect(() => {
    if (autoScroll && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [filteredLogs.length, autoScroll]);

  const exportLogs = (format: 'log' | 'json') => {
    const content =
      format === 'json'
        ? JSON.stringify(filteredLogs, null, 2)
        : filteredLogs
            .map((l) => `[${l.timestamp}] ${l.severity.padEnd(5)} ${l.source}[${l.pid}]: ${l.message}`)
            .join('\n');
    const blob = new Blob([content], {
      type: format === 'json' ? 'application/json' : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aethervm-logs.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const counts = useMemo(() => {
    return {
      total: logs.length,
      warn: logs.filter((l) => l.severity === 'WARN').length,
      error: logs.filter((l) => l.severity === 'ERROR').length,
      audit: logs.filter((l) => l.severity === 'AUDIT').length,
    };
  }, [logs]);

  const severityTextClass = (sev: LogSeverity) => {
    switch (sev) {
      case 'ERROR':
        return 'text-rose-400';
      case 'WARN':
        return 'text-amber-300';
      case 'AUDIT':
        return 'text-cyan-300';
      default:
        return 'text-emerald-300';
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header & Counts */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            Integriertes Log-Monitoring
          </h2>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {counts.total} Einträge · {counts.audit} Audit · {counts.warn} Warnungen ·{' '}
            <span className={counts.error > 0 ? 'text-rose-400' : 'text-slate-400'}>
              {counts.error} Fehler
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsStreaming((v) => !v)}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
              isStreaming
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                : 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            {isStreaming ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{isStreaming ? 'Stream pausieren' : 'Stream fortsetzen'}</span>
          </button>

          <button
            type="button"
            onClick={() => exportLogs('log')}
            className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#0B101B] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .log</span>
          </button>

          <button
            type="button"
            onClick={() => exportLogs('json')}
            className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#0B101B] px-3 py-1.5 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            onClick={() => setLogs([])}
            className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#0B101B] px-3 py-1.5 text-xs text-slate-400 hover:border-rose-500/40 hover:text-rose-300 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Leeren</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-slate-800 bg-[#0B101B] p-0.5 text-xs">
            {(['ALL', 'INFO', 'AUDIT', 'WARN', 'ERROR'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`rounded px-2.5 py-1 font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                  severityFilter === sev
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sev === 'ALL' ? 'Alle Level' : sev}
              </button>
            ))}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'ALL' | LogSource)}
            aria-label="Log-Quelle filtern"
            className="rounded-md border border-slate-800 bg-[#0B101B] px-3 py-1.5 font-mono text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="ALL">Alle Dienste</option>
            <option value="overlayfs">overlayfs</option>
            <option value="sshd">sshd</option>
            <option value="vm-agent">vm-agent</option>
            <option value="systemd">systemd</option>
            <option value="auditd">auditd</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-400">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-cyan-400"
            />
            <span>Auto-Scroll</span>
          </label>

          <div className="flex items-center rounded-md border border-slate-800 bg-[#0B101B] px-2.5 py-1.5 focus-within:border-cyan-400/60">
            <Search className="mr-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Logs durchsuchen…"
              className="w-48 bg-transparent text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Log Stream Viewport */}
      <div className="flex min-h-[400px] flex-1 flex-col overflow-hidden rounded-lg border border-slate-800 bg-[#070B12]">
        <div className="grid grid-cols-[110px_76px_110px_64px_1fr] border-b border-slate-800/90 bg-[#0B111D] px-4 py-2 font-mono text-[11px] font-medium text-slate-400">
          <span>Zeitstempel</span>
          <span>Level</span>
          <span>Dienst</span>
          <span>PID</span>
          <span>Ereignis</span>
        </div>

        <div ref={scrollContainerRef} className="console-scroll flex-1 overflow-y-auto divide-y divide-slate-800/40">
          {filteredLogs.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-slate-500">
              Keine Log-Einträge für die aktuellen Filter vorhanden.
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div
                key={entry.id}
                className="grid grid-cols-[110px_76px_110px_64px_1fr] items-baseline px-4 py-2 font-mono text-xs hover:bg-white/[0.02]"
              >
                <span className="text-slate-500">{entry.timestamp}</span>
                <span className={`font-semibold ${severityTextClass(entry.severity)}`}>
                  {entry.severity}
                </span>
                <span className="text-slate-300">{entry.source}</span>
                <span className="text-slate-500">{entry.pid}</span>
                <span className="break-words text-slate-200">{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
