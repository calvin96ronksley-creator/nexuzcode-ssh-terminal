import React, { useEffect, useRef, useState } from 'react';
import {
  CornerDownLeft,
  Download,
  FolderOpen,
  Plus,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
} from 'lucide-react';
import {
  ConnectionState,
  FsNode,
  LogEntry,
  LogSeverity,
  LogSource,
  SshKeyEntry,
  TerminalLine,
  TerminalSession,
  VmConnectionConfig,
  VmUser,
} from '../types/vm';
import {
  executeSandboxCommand,
  formatTimestampNow,
  getChildNodes,
  RunningStreamHandle,
} from '../services/overlayFsSandbox';

interface TerminalViewProps {
  connectionConfig: VmConnectionConfig;
  connectionState: ConnectionState;
  fs: Record<string, FsNode>;
  setFs: React.Dispatch<React.SetStateAction<Record<string, FsNode>>>;
  sshKeys: SshKeyEntry[];
  users: VmUser[];
  logs: LogEntry[];
  emitLog: (source: LogSource, severity: LogSeverity, message: string, pid?: number) => void;
  onDownloadNode: (node: FsNode) => void;
  onDownloadLivePath: (path: string) => void;
}

const KNOWN_COMMANDS = [
  'help',
  'ls',
  'cd',
  'pwd',
  'cat',
  'touch',
  'mkdir',
  'rm',
  'echo',
  'download',
  'mount',
  'df',
  'ps',
  'uname',
  'whoami',
  'id',
  'ping',
  'tail',
  'journalctl',
  'ssh-keygen',
  'apt',
  'clear',
];

function createWelcomeLines(config: VmConnectionConfig): TerminalLine[] {
  const ts = formatTimestampNow();
  return [
    {
      id: `init-1-${Date.now()}`,
      timestamp: ts,
      tone: 'system',
      text: `AetherVM Console verbunden mit ${config.vmName} (${config.mode === 'live' ? 'Live Ubuntu VPS WebSocket' : 'Lokale OverlayFS Sandbox'})`,
    },
    {
      id: `init-2-${Date.now()}`,
      timestamp: ts,
      tone: 'system',
      text: `OverlayFS aktiv: /usr/bin, /bin, /lib (Read-Only lowerdir) · /workspace, /home (Writable upperdir)`,
    },
    {
      id: `init-3-${Date.now()}`,
      timestamp: ts,
      tone: 'system',
      text: `Gib 'help' ein für Befehle oder 'download /workspace/deploy-config.json' für einen direkten Dateidownload.`,
    },
  ];
}

export const TerminalView: React.FC<TerminalViewProps> = ({
  connectionConfig,
  connectionState,
  fs,
  setFs,
  sshKeys,
  users,
  logs,
  emitLog,
  onDownloadNode,
  onDownloadLivePath,
}) => {
  const [sessions, setSessions] = useState<TerminalSession[]>(() => [
    {
      id: 'sess-1',
      title: 'Session #1',
      cwd: '/workspace',
      lines: createWelcomeLines(connectionConfig),
      history: ['mount | grep overlay', 'ls -la /usr/bin'],
      isStreaming: false,
    },
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>('sess-1');
  const [input, setInput] = useState<string>('');
  const [historyCursor, setHistoryCursor] = useState<number>(-1);
  const [quickDownloadPath, setQuickDownloadPath] = useState<string>('/workspace/deploy-config.json');

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeHandleRef = useRef<Record<string, RunningStreamHandle>>({});
  const wsMapRef = useRef<Record<string, WebSocket>>({});

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [activeSession?.lines.length]);

  useEffect(() => {
    const sockets = wsMapRef.current;
    return () => {
      Object.values(sockets).forEach((ws) => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      });
    };
  }, []);

  const appendLine = (sessionId: string, line: Omit<TerminalLine, 'id' | 'timestamp'>) => {
    const entry: TerminalLine = {
      ...line,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: formatTimestampNow(),
    };
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, lines: [...s.lines, entry] } : s))
    );
  };

  const ensureLiveSocket = (sessionId: string): WebSocket | null => {
    const existing = wsMapRef.current[sessionId];
    if (existing && existing.readyState === WebSocket.OPEN) {
      return existing;
    }

    try {
      const url = new URL(connectionConfig.wsUrl);
      if (connectionConfig.authToken) {
        url.searchParams.set('token', connectionConfig.authToken);
      }
      const ws = new WebSocket(url.toString());
      wsMapRef.current[sessionId] = ws;

      ws.onopen = () => {
        appendLine(sessionId, {
          tone: 'success',
          text: `WebSocket PTY verbunden mit ${connectionConfig.wsUrl}`,
        });
        emitLog('vm-agent', 'INFO', `Live WebSocket PTY opened on ${connectionConfig.wsUrl}`);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const text = String(payload.data ?? payload.output ?? event.data);
          const tone = payload.type === 'stderr' ? 'stderr' : payload.type === 'system' ? 'system' : 'stdout';
          text.split(/\r?\n/).forEach((ln) => {
            if (ln.length > 0) {
              appendLine(sessionId, { tone, text: ln });
            }
          });
        } catch {
          appendLine(sessionId, { tone: 'stdout', text: String(event.data) });
        }
      };

      ws.onerror = () => {
        appendLine(sessionId, {
          tone: 'stderr',
          text: `WebSocket-Verbindungsfehler zu ${connectionConfig.wsUrl}. Prüfe Backend-Agent & TLS/WSS-Proxy.`,
        });
        emitLog('vm-agent', 'ERROR', `WebSocket error connecting to ${connectionConfig.wsUrl}`);
      };

      ws.onclose = () => {
        appendLine(sessionId, { tone: 'warn', text: 'WebSocket PTY-Verbindung geschlossen.' });
      };

      return ws;
    } catch {
      appendLine(sessionId, {
        tone: 'stderr',
        text: `Ungültige WebSocket-URL: ${connectionConfig.wsUrl}`,
      });
      return null;
    }
  };

  const stopStream = (sessionId: string) => {
    const handle = activeHandleRef.current[sessionId];
    if (handle) {
      handle.cancel();
      delete activeHandleRef.current[sessionId];
    }
    const ws = wsMapRef.current[sessionId];
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'signal', signal: 'SIGINT' }));
    }
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, isStreaming: false } : s))
    );
    appendLine(sessionId, { tone: 'warn', text: '^C (Prozess unterbrochen)' });
  };

  const runCommand = async (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd || !activeSession) return;

    const sessionId = activeSession.id;
    const promptLabel = `${connectionConfig.activeUser}@${connectionConfig.vmName}:${activeSession.cwd}$`;

    appendLine(sessionId, {
      tone: 'command',
      prompt: promptLabel,
      text: cmd,
    });

    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              history: [cmd, ...s.history.filter((h) => h !== cmd)].slice(0, 50),
            }
          : s
      )
    );
    setHistoryCursor(-1);
    setInput('');

    if (connectionConfig.mode === 'live') {
      if (cmd === 'clear') {
        setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, lines: [] } : s)));
        return;
      }
      if (cmd.startsWith('download ')) {
        const filePath = cmd.slice('download '.length).trim();
        onDownloadLivePath(filePath);
        appendLine(sessionId, { tone: 'success', text: `Download angefordert: ${filePath}` });
        return;
      }
      const ws = ensureLiveSocket(sessionId);
      if (ws) {
        const sendPayload = () =>
          ws.send(JSON.stringify({ type: 'exec', command: cmd, cwd: activeSession.cwd }));
        if (ws.readyState === WebSocket.OPEN) {
          sendPayload();
        } else {
          ws.addEventListener('open', sendPayload, { once: true });
        }
      }
      return;
    }

    // Sandbox Mode
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, isStreaming: true } : s))
    );

    const { done, handle } = executeSandboxCommand(cmd, {
      fs,
      setFs,
      cwd: activeSession.cwd,
      setCwd: (nextCwd) => {
        setSessions((prev) =>
          prev.map((s) => (s.id === sessionId ? { ...s, cwd: nextCwd } : s))
        );
      },
      activeUser: connectionConfig.activeUser,
      sshKeys,
      users,
      logs,
      emitLog,
      triggerDownload: onDownloadNode,
      onOutput: (line, tone = 'stdout') => {
        appendLine(sessionId, { tone, text: line });
      },
      clearTerminal: () => {
        setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, lines: [] } : s)));
      },
    });

    activeHandleRef.current[sessionId] = handle;
    await done;
    delete activeHandleRef.current[sessionId];
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, isStreaming: false } : s))
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runCommand(input);
      return;
    }

    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      if (activeSession.isStreaming) {
        stopStream(activeSession.id);
      } else {
        appendLine(activeSession.id, {
          tone: 'command',
          prompt: `${connectionConfig.activeUser}@${connectionConfig.vmName}:${activeSession.cwd}$`,
          text: `${input}^C`,
        });
        setInput('');
      }
      return;
    }

    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSession.id ? { ...s, lines: [] } : s))
      );
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextIdx = Math.min(historyCursor + 1, activeSession.history.length - 1);
      if (activeSession.history[nextIdx] !== undefined) {
        setHistoryCursor(nextIdx);
        setInput(activeSession.history[nextIdx]);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = historyCursor - 1;
      if (nextIdx < 0) {
        setHistoryCursor(-1);
        setInput('');
      } else {
        setHistoryCursor(nextIdx);
        setInput(activeSession.history[nextIdx] ?? '');
      }
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const tokens = input.split(' ');
      const last = tokens[tokens.length - 1] || '';
      if (tokens.length === 1) {
        const match = KNOWN_COMMANDS.find((c) => c.startsWith(last));
        if (match) setInput(match + ' ');
      } else {
        const children = getChildNodes(fs, activeSession.cwd);
        const match = children.find((n) => n.name.startsWith(last));
        if (match) {
          tokens[tokens.length - 1] = match.name + (match.type === 'dir' ? '/' : '');
          setInput(tokens.join(' '));
        }
      }
    }
  };

  const addSession = () => {
    const nextNum = sessions.length + 1;
    const newId = `sess-${Date.now()}`;
    setSessions((prev) => [
      ...prev,
      {
        id: newId,
        title: `Session #${nextNum}`,
        cwd: '/workspace',
        lines: createWelcomeLines(connectionConfig),
        history: [],
        isStreaming: false,
      },
    ]);
    setActiveSessionId(newId);
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const closeSession = (id: string) => {
    if (sessions.length === 1) return;
    activeHandleRef.current[id]?.cancel();
    wsMapRef.current[id]?.close();
    const remaining = sessions.filter((s) => s.id !== id);
    setSessions(remaining);
    if (activeSessionId === id) {
      setActiveSessionId(remaining[0].id);
    }
  };

  const handleQuickDownload = (e: React.FormEvent) => {
    e.preventDefault();
    const target = quickDownloadPath.trim();
    if (!target) return;
    if (connectionConfig.mode === 'live') {
      onDownloadLivePath(target);
      return;
    }
    const node = fs[target];
    if (node && node.type === 'file') {
      onDownloadNode(node);
      appendLine(activeSession.id, {
        tone: 'success',
        text: `Datei heruntergeladen: ${node.path} (${node.size} Bytes)`,
      });
      emitLog('vm-agent', 'AUDIT', `Direct file download from terminal bar: ${node.path}`);
    } else {
      appendLine(activeSession.id, {
        tone: 'stderr',
        text: `Download fehlgeschlagen: '${target}' nicht gefunden oder ist ein Verzeichnis.`,
      });
    }
  };

  const getToneClass = (tone: TerminalLine['tone']) => {
    switch (tone) {
      case 'stderr':
        return 'text-rose-400';
      case 'warn':
        return 'text-amber-300';
      case 'success':
        return 'text-emerald-300';
      case 'system':
        return 'text-cyan-300/90';
      case 'command':
        return 'text-slate-100 font-medium';
      default:
        return 'text-slate-200';
    }
  };

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Top Workspace Control Bar: Session Tabs + Quick Commands */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {sessions.map((sess) => {
            const isActive = sess.id === activeSession.id;
            return (
              <div
                key={sess.id}
                className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-cyan-400/50 bg-cyan-500/10 text-cyan-200'
                    : 'border-slate-800 bg-[#0B101B] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveSessionId(sess.id)}
                  className="flex items-center gap-1.5 focus:outline-none"
                >
                  <TerminalIcon className="h-3.5 w-3.5 text-cyan-400" />
                  <span>{sess.title}</span>
                  <span className="font-mono text-[11px] text-slate-500">{sess.cwd}</span>
                </button>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    aria-label={`${sess.title} schließen`}
                    onClick={() => closeSession(sess.id)}
                    className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          <button
            type="button"
            onClick={addSession}
            className="flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#0B101B] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-cyan-300 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Neue Session</span>
          </button>
        </div>

        {/* Direct File Download Bar */}
        <form onSubmit={handleQuickDownload} className="flex items-center gap-2">
          <div className="flex items-center rounded-md border border-slate-800 bg-[#0B101B] px-2.5 py-1 focus-within:border-cyan-400/60">
            <FolderOpen className="mr-2 h-3.5 w-3.5 text-slate-500 shrink-0" />
            <input
              type="text"
              value={quickDownloadPath}
              onChange={(e) => setQuickDownloadPath(e.target.value)}
              placeholder="/workspace/datei.log"
              aria-label="Dateipfad für Direktdownload"
              className="w-52 bg-transparent font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="flex items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Datei laden</span>
          </button>
        </form>
      </div>

      {/* Main Terminal Viewport */}
      <div
        onClick={() => inputRef.current?.focus()}
        className="flex min-h-[440px] flex-1 flex-col overflow-hidden rounded-lg border border-cyan-500/20 bg-[#070B12] shadow-[0_0_40px_-15px_rgba(0,229,255,0.18)]"
      >
        {/* Terminal Header Strip */}
        <div className="flex items-center justify-between border-b border-slate-800/90 bg-[#0B111D] px-4 py-2.5 text-xs text-slate-400">
          <div className="flex items-center gap-3 font-mono">
            <span className="text-slate-200 font-medium">
              {connectionConfig.activeUser}@{connectionConfig.vmName}
            </span>
            <span aria-hidden="true">·</span>
            <span>OverlayFS (Binaries RO)</span>
            <span aria-hidden="true">·</span>
            <span className={connectionState === 'connected' ? 'text-emerald-400' : 'text-amber-300'}>
              {connectionConfig.mode === 'live' ? 'WSS Live-Stream' : 'Sandbox-Stream'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {activeSession.isStreaming && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  stopStream(activeSession.id);
                }}
                className="flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Stopp (Ctrl+C)</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSessions((prev) =>
                  prev.map((s) => (s.id === activeSession.id ? { ...s, lines: [] } : s))
                );
              }}
              className="flex items-center gap-1.5 rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-700 hover:text-white whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3 w-3" />
              <span>Leeren</span>
            </button>
          </div>
        </div>

        {/* Scrollable Terminal Output */}
        <div
          ref={scrollRef}
          className="console-scroll flex-1 overflow-y-auto px-4 py-3 font-mono text-[13px] leading-relaxed"
        >
          {activeSession.lines.map((line) => (
            <div key={line.id} className="group flex items-baseline gap-3 py-0.5 hover:bg-white/[0.02]">
              <span className="select-none text-[11px] text-slate-600 shrink-0">
                {line.timestamp.slice(0, 8)}
              </span>
              <div className={`min-w-0 flex-1 whitespace-pre-wrap break-all ${getToneClass(line.tone)}`}>
                {line.prompt && (
                  <span className="mr-2 text-cyan-400">{line.prompt}</span>
                )}
                <span>{line.text}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Active Command Input */}
        <div className="flex items-center gap-2 border-t border-slate-800/90 bg-[#0A0F1A] px-4 py-3 font-mono text-[13px]">
          <span className="shrink-0 select-none text-cyan-400">
            {connectionConfig.activeUser}@{connectionConfig.vmName}:{activeSession.cwd}$
          </span>
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            placeholder={
              activeSession.isStreaming
                ? 'Stream läuft… (Ctrl+C zum Abbrechen)'
                : 'Befehl eingeben (Tab = Autocomplete, ↑/↓ = Verlauf)'
            }
            aria-label="Terminal Befehlseingabe"
            className="min-w-0 flex-1 bg-transparent text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => runCommand(input)}
            className="flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-xs font-sans font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
          >
            <CornerDownLeft className="h-3.5 w-3.5" />
            <span>Ausführen</span>
          </button>
        </div>
      </div>

      {/* Quick Diagnostic Command Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#0B101B] px-4 py-2.5">
        <span className="text-xs text-slate-400">Schnellbefehle:</span>
        <div className="flex flex-wrap items-center gap-2">
          {[
            { label: 'OverlayFS prüfen', cmd: 'mount' },
            { label: 'Binaries (/usr/bin)', cmd: 'ls -la /usr/bin' },
            { label: 'Schreibschutz testen', cmd: 'rm /usr/bin/curl' },
            { label: 'Prozesse', cmd: 'ps aux' },
            { label: 'Live-Ping', cmd: 'ping 1.1.1.1' },
            { label: 'Live-Logs', cmd: 'tail -f /var/log/vm-agent.log' },
          ].map((preset) => (
            <button
              key={preset.cmd}
              type="button"
              onClick={() => runCommand(preset.cmd)}
              className="rounded border border-slate-800 bg-[#0F1623] px-2.5 py-1 font-mono text-xs text-slate-300 transition-colors hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap shrink-0"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
