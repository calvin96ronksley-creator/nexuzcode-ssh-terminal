/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  FolderKanban,
  KeyRound,
  Lock,
  Menu,
  ServerCog,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import {
  ConnectionState,
  FsNode,
  LogEntry,
  LogSeverity,
  LogSource,
  SshKeyEntry,
  VmConnectionConfig,
  VmUser,
  WorkspaceView,
} from './types/vm';
import {
  createInitialFs,
  formatTimestampNow,
  INITIAL_LOGS,
  INITIAL_SSH_KEYS,
  INITIAL_USERS,
} from './services/overlayFsSandbox';
import { TerminalView } from './components/TerminalView';
import { FilesView } from './components/FilesView';
import { SshKeysView } from './components/SshKeysView';
import { LogsView } from './components/LogsView';
import { UsersView } from './components/UsersView';
import { BackendSetupView } from './components/BackendSetupView';

const NAV_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'terminal', label: 'Konsole & Terminal', icon: Terminal },
  { id: 'files', label: 'Dateien & OverlayFS', icon: FolderKanban },
  { id: 'ssh-keys', label: 'SSH-Key-Verwaltung', icon: KeyRound },
  { id: 'logs', label: 'Log-Monitoring', icon: Activity },
  { id: 'users', label: 'Benutzerverwaltung', icon: Users },
  { id: 'backend-setup', label: 'VM-Backend Setup', icon: ServerCog },
];

const VIEW_TITLES: Record<WorkspaceView, string> = {
  terminal: 'Echtzeit-Terminal',
  files: 'Dateibrowser & Downloads',
  'ssh-keys': 'SSH-Key-Verwaltung',
  logs: 'Log-Monitoring',
  users: 'Benutzerverwaltung',
  'backend-setup': 'Ubuntu VPS Backend-Setup',
};

function resolveInitialConnection(): VmConnectionConfig {
  const envMode = import.meta.env.VITE_DEFAULT_MODE === 'live' ? 'live' : 'sandbox';
  const envWsUrl = import.meta.env.VITE_DEFAULT_WS_URL || 'wss://nexuzconn.nexuzcode.de/ws';
  const envApiUrl = import.meta.env.VITE_DEFAULT_API_URL || 'https://nexuzconn.nexuzcode.de';

  let mode: VmConnectionConfig['mode'] = envMode;
  let token = '';

  if (typeof window !== 'undefined') {
    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
      const params = new URLSearchParams(hash);
      const hashToken = params.get('token');
      const hashMode = params.get('mode');
      if (hashToken) {
        token = hashToken;
        window.sessionStorage.setItem('nexuzconn_token', hashToken);
      }
      if (hashMode === 'live' || hashMode === 'sandbox') {
        mode = hashMode;
        window.sessionStorage.setItem('nexuzconn_mode', hashMode);
      }
      if (hashToken || hashMode) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }

    if (!token) {
      token = window.sessionStorage.getItem('nexuzconn_token') || '';
    }
    const storedMode = window.sessionStorage.getItem('nexuzconn_mode');
    if (storedMode === 'live' || storedMode === 'sandbox') {
      mode = storedMode;
    }
  }

  return {
    mode,
    wsUrl: envWsUrl,
    apiUrl: envApiUrl,
    authToken: token,
    vmName: 'ubuntu-mini-vm',
    activeUser: 'vmadmin',
  };
}

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('terminal');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [connectionConfig, setConnectionConfig] = useState<VmConnectionConfig>(() =>
    resolveInitialConnection()
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    resolveInitialConnection().mode === 'live' ? 'connecting' : 'connected'
  );

  const [fs, setFs] = useState<Record<string, FsNode>>(() => createInitialFs());
  const [sshKeys, setSshKeys] = useState<SshKeyEntry[]>(INITIAL_SSH_KEYS);
  const [users, setUsers] = useState<VmUser[]>(INITIAL_USERS);
  const [logs, setLogs] = useState<LogEntry[]>(INITIAL_LOGS);
  const [isLogStreaming, setIsLogStreaming] = useState<boolean>(true);

  useEffect(() => {
    if (connectionConfig.mode !== 'live') {
      setConnectionState('connected');
      return;
    }
    if (!connectionConfig.authToken) {
      setConnectionState('disconnected');
      return;
    }

    window.sessionStorage.setItem('nexuzconn_token', connectionConfig.authToken);
    window.sessionStorage.setItem('nexuzconn_mode', connectionConfig.mode);

    let cancelled = false;
    setConnectionState('connecting');
    fetch(`${connectionConfig.apiUrl.replace(/\/$/, '')}/api/health`, {
      headers: { Authorization: `Bearer ${connectionConfig.authToken}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        if (!cancelled) setConnectionState('connected');
      })
      .catch(() => {
        if (!cancelled) setConnectionState('error');
      });

    return () => {
      cancelled = true;
    };
  }, [connectionConfig.mode, connectionConfig.apiUrl, connectionConfig.authToken]);

  const emitLog = useCallback(
    (source: LogSource, severity: LogSeverity, message: string, pid = 412) => {
      const entry: LogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: formatTimestampNow(),
        source,
        severity,
        pid,
        message,
      };
      setLogs((prev) => [...prev.slice(-249), entry]);
    },
    []
  );

  // Sync authorized_keys file whenever SSH keys change
  useEffect(() => {
    const activeKeysContent = sshKeys
      .filter((k) => k.status === 'Aktiv')
      .map((k) => k.publicKey)
      .join('\n');
    setFs((prev) => {
      if (!prev['/etc/ssh/authorized_keys']) return prev;
      return {
        ...prev,
        '/etc/ssh/authorized_keys': {
          ...prev['/etc/ssh/authorized_keys'],
          content: activeKeysContent,
          size: activeKeysContent.length,
        },
      };
    });
  }, [sshKeys]);

  // Subtle real-time log stream heartbeat when Log Streaming is active
  useEffect(() => {
    if (!isLogStreaming) return;
    const interval = window.setInterval(() => {
      const sampleEvents: Array<{ source: LogSource; severity: LogSeverity; message: string; pid: number }> = [
        {
          source: 'overlayfs',
          severity: 'INFO',
          message: 'Lowerdir integrity check passed: /usr/bin, /bin, /sbin mounted RO',
          pid: 1,
        },
        {
          source: 'vm-agent',
          severity: 'INFO',
          message: 'WebSocket PTY keepalive heartbeat acknowledged (upperdir 42.8 MB used)',
          pid: 412,
        },
        {
          source: 'systemd',
          severity: 'INFO',
          message: 'cgroup2 memory limit nominal: 148 MB / 512 MB',
          pid: 1,
        },
      ];
      const pick = sampleEvents[Math.floor(Math.random() * sampleEvents.length)];
      emitLog(pick.source, pick.severity, pick.message, pick.pid);
    }, 9500);
    return () => window.clearInterval(interval);
  }, [isLogStreaming, emitLog]);

  const handleDownloadNode = (node: FsNode) => {
    const blob = new Blob([node.content ?? ''], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = node.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadLivePath = async (filePath: string) => {
    try {
      const url = `${connectionConfig.apiUrl.replace(/\/$/, '')}/api/files/download?path=${encodeURIComponent(filePath)}`;
      const res = await fetch(url, {
        headers: connectionConfig.authToken
          ? { Authorization: `Bearer ${connectionConfig.authToken}` }
          : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filePath.split('/').pop() || 'download';
      a.click();
      URL.revokeObjectURL(objUrl);
      emitLog('vm-agent', 'AUDIT', `Downloaded remote file ${filePath}`);
    } catch (err) {
      emitLog(
        'vm-agent',
        'ERROR',
        `Remote file download failed for ${filePath}: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
    }
  };

  return (
    <div className="flex min-h-screen bg-[#06090F] text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800/90 bg-[#080D16] lg:flex">
        <div className="flex h-14 items-center border-b border-slate-800/90 px-5">
          <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
            AetherVM Console
          </span>
        </div>

        <nav aria-label="Hauptnavigation" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'border border-cyan-400/35 bg-cyan-500/10 text-cyan-200'
                    : 'border border-transparent text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-cyan-400' : 'text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Compact OverlayFS & Session Context Footer */}
        <div className="border-t border-slate-800/90 p-4 text-xs text-slate-400">
          <div className="flex items-center justify-between">
            <span>OverlayFS Schutz</span>
            <span className="inline-flex items-center gap-1 font-mono text-amber-300">
              <Lock className="h-3 w-3" />
              <span>Binaries RO</span>
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between font-mono text-[11px]">
            <span className="text-slate-500">Benutzer</span>
            <span className="text-cyan-300">{connectionConfig.activeUser}</span>
          </div>
          <div className="mt-1 flex items-center justify-between font-mono text-[11px]">
            <span className="text-slate-500">Modus</span>
            <span className="text-slate-200">
              {connectionConfig.mode === 'sandbox' ? 'Sandbox' : 'Live VPS'}
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col border-r border-slate-800 bg-[#080D16]">
            <div className="flex h-14 items-center justify-between border-b border-slate-800 px-5">
              <span className="font-display text-base font-bold text-slate-100">
                AetherVM Console
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium ${
                      isActive
                        ? 'border border-cyan-400/35 bg-cyan-500/10 text-cyan-200'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar Contract: Breadcrumbs Left, Primary Action Right */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-800/90 bg-[#080D16]/90 px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Menü öffnen"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span className="font-mono text-slate-300">{connectionConfig.vmName}</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-100 truncate">
                {VIEW_TITLES[activeView]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden items-center gap-2 font-mono text-xs text-slate-400 sm:flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  connectionState === 'connected'
                    ? 'bg-emerald-400'
                    : connectionState === 'error'
                      ? 'bg-rose-400'
                      : 'bg-amber-400'
                }`}
              />
              <span>
                {connectionConfig.mode === 'live' ? 'Live VPS' : 'Sandbox aktiv'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveView('backend-setup')}
              className="rounded-md border border-cyan-400/40 bg-cyan-500/10 px-3.5 py-1.5 text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
            >
              VPS verbinden
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          <div className="mx-auto flex h-full max-w-[1440px] flex-col">
            {activeView === 'terminal' && (
              <TerminalView
                connectionConfig={connectionConfig}
                connectionState={connectionState}
                fs={fs}
                setFs={setFs}
                sshKeys={sshKeys}
                users={users}
                logs={logs}
                emitLog={emitLog}
                onDownloadNode={handleDownloadNode}
                onDownloadLivePath={handleDownloadLivePath}
              />
            )}

            {activeView === 'files' && (
              <FilesView
                connectionConfig={connectionConfig}
                fs={fs}
                setFs={setFs}
                emitLog={emitLog}
                onDownloadNode={handleDownloadNode}
                onDownloadLivePath={handleDownloadLivePath}
              />
            )}

            {activeView === 'ssh-keys' && (
              <SshKeysView
                connectionConfig={connectionConfig}
                sshKeys={sshKeys}
                setSshKeys={setSshKeys}
                users={users}
                emitLog={emitLog}
              />
            )}

            {activeView === 'logs' && (
              <LogsView
                logs={logs}
                setLogs={setLogs}
                isStreaming={isLogStreaming}
                setIsStreaming={setIsLogStreaming}
              />
            )}

            {activeView === 'users' && (
              <UsersView
                connectionConfig={connectionConfig}
                setConnectionConfig={setConnectionConfig}
                users={users}
                setUsers={setUsers}
                sshKeys={sshKeys}
                setFs={setFs}
                emitLog={emitLog}
                onSwitchToTerminal={() => setActiveView('terminal')}
              />
            )}

            {activeView === 'backend-setup' && (
              <BackendSetupView
                connectionConfig={connectionConfig}
                setConnectionConfig={setConnectionConfig}
                connectionState={connectionState}
                setConnectionState={setConnectionState}
                emitLog={emitLog}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
