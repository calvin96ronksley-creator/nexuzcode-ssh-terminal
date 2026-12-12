import React, { useState } from 'react';
import { BookOpen, Check, Copy, Download, FileTerminal, Play, Server, ShieldCheck } from 'lucide-react';
import { ConnectionState, LogSeverity, LogSource, VmConnectionConfig } from '../types/vm';
import setupHandbookMd from '../../docs/SETUP_HANDBUCH.md?raw';
import setupScriptSh from '../../scripts/setup-nexuzconn.sh?raw';

interface BackendSetupViewProps {
  connectionConfig: VmConnectionConfig;
  setConnectionConfig: React.Dispatch<React.SetStateAction<VmConnectionConfig>>;
  connectionState: ConnectionState;
  setConnectionState: React.Dispatch<React.SetStateAction<ConnectionState>>;
  emitLog: (source: LogSource, severity: LogSeverity, message: string, pid?: number) => void;
}

const OVERLAY_SETUP_SCRIPT = `#!/bin/bash
set -euo pipefail

# 1. Verzeichnisse für Mini-VM Rootfs & OverlayFS auf dem Ubuntu VPS anlegen
sudo mkdir -p /var/lib/minivm/{rootfs-base,upper,work,merged}

# 2. Minimales Ubuntu 24.04 Base-System installieren
sudo apt update && sudo apt install -y debootstrap squashfs-tools systemd-container
sudo debootstrap --variant=minbase noble /var/lib/minivm/rootfs-base http://archive.ubuntu.com/ubuntu/

# 3. Unveränderliches SquashFS Image für Read-Only Binaries erstellen
sudo mksquashfs /var/lib/minivm/rootfs-base /var/lib/minivm/rootfs.ro.sqsh -comp zstd

# 4. Read-Only Lowerdir + Beschreibbares Upperdir via OverlayFS mounten
sudo mkdir -p /var/lib/minivm/lower-ro
sudo mount -t squashfs -o ro,loop /var/lib/minivm/rootfs.ro.sqsh /var/lib/minivm/lower-ro
sudo mount -t overlay overlay \\
  -o lowerdir=/var/lib/minivm/lower-ro,upperdir=/var/lib/minivm/upper,workdir=/var/lib/minivm/work \\
  /var/lib/minivm/merged

# 5. Binaries zusätzlich explizit als Read-Only Bind-Mount sperren
for dir in /bin /sbin /usr/bin /lib; do
  sudo mount --bind "/var/lib/minivm/lower-ro\${dir}" "/var/lib/minivm/merged\${dir}"
  sudo mount -o remount,ro,bind "/var/lib/minivm/merged\${dir}"
done`;

const AGENT_SERVER_CODE = `// /opt/vm-agent/agent.mjs (npm i express cors ws node-pty)
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { WebSocketServer } from 'ws';
import pty from 'node-pty';

const ROOT_DIR = '/var/lib/minivm/merged';
const AUTH_TOKEN = process.env.VM_AGENT_TOKEN || 'CHANGE_ME_STRONG_TOKEN';

const app = express();
app.use(cors());
app.use(express.json());

function requireAuth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.query.token;
  if (token !== AUTH_TOKEN) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

function safeResolve(reqPath) {
  const clean = path.normalize(reqPath || '/').replace(/^(\\.\\.(\\/|\\\\|$))+/, '');
  const full = path.join(ROOT_DIR, clean);
  if (!full.startsWith(ROOT_DIR)) throw new Error('Path traversal denied');
  return full;
}

app.get('/api/health', requireAuth, (_req, res) => {
  res.json({ ok: true, overlay: 'active', readonly_bins: true });
});

app.get('/api/files/download', requireAuth, (req, res) => {
  try {
    const filePath = safeResolve(String(req.query.path || ''));
    res.download(filePath);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/ssh-keys', requireAuth, (req, res) => {
  const { publicKey } = req.body;
  const keysFile = path.join(ROOT_DIR, 'etc/ssh/authorized_keys');
  fs.appendFileSync(keysFile, \`\\n\${publicKey.trim()}\`, { mode: 0o600 });
  res.json({ status: 'added' });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.searchParams.get('token') !== AUTH_TOKEN) {
    ws.close(1008, 'Unauthorized');
    return;
  }

  // Isolierte Shell in der OverlayFS Mini-VM via systemd-nspawn oder chroot starten
  const shell = pty.spawn('systemd-nspawn', ['-D', ROOT_DIR, '/bin/bash'], {
    name: 'xterm-256color',
    cols: 120,
    rows: 32,
  });

  shell.onData((data) => ws.send(JSON.stringify({ type: 'stdout', data })));

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === 'exec' && msg.command) shell.write(msg.command + '\\n');
    if (msg.type === 'signal' && msg.signal === 'SIGINT') shell.write('\\x03');
  });

  ws.on('close', () => shell.kill());
});

server.listen(8443, '127.0.0.1', () => {
  console.log('AetherVM Agent listening on 127.0.0.1:8443');
});`;

const SYSTEMD_NGINX_CONFIG = `# /etc/nginx/sites-available/nexuzconn.nexuzcode.de
server {
    listen 443 ssl http2;
    server_name nexuzconn.nexuzcode.de;

    root /var/www/nexuzconn;
    index index.html;

    ssl_certificate /etc/letsencrypt/live/nexuzconn.nexuzcode.de/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/nexuzconn.nexuzcode.de/privkey.pem;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /ws {
        proxy_pass http://127.0.0.1:8443;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8443;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}`;

export const BackendSetupView: React.FC<BackendSetupViewProps> = ({
  connectionConfig,
  setConnectionConfig,
  connectionState,
  setConnectionState,
  emitLog,
}) => {
  const [copiedBlock, setCopiedBlock] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [showHandbook, setShowHandbook] = useState<boolean>(false);

  const copySnippet = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedBlock(id);
    setTimeout(() => setCopiedBlock(null), 1600);
  };

  const downloadAsset = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    emitLog('vm-agent', 'AUDIT', `Downloaded setup asset: ${filename} (${content.length} B)`);
  };

  const testLiveConnection = async () => {
    if (connectionConfig.mode === 'sandbox') {
      setConnectionState('connected');
      setTestResult('Lokale OverlayFS-Sandbox aktiv und bereit.');
      return;
    }

    setConnectionState('connecting');
    setTestResult(null);
    try {
      const res = await fetch(`${connectionConfig.apiUrl.replace(/\/$/, '')}/api/health`, {
        headers: connectionConfig.authToken
          ? { Authorization: `Bearer ${connectionConfig.authToken}` }
          : {},
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setConnectionState('connected');
      setTestResult('Verbindung zum Live Ubuntu VPS Agent erfolgreich bestätigt.');
      emitLog('vm-agent', 'INFO', `Healthcheck passed for ${connectionConfig.apiUrl}`);
    } catch (err) {
      setConnectionState('error');
      setTestResult(
        `Verbindung fehlgeschlagen (${err instanceof Error ? err.message : 'Netzwerkfehler'}). Prüfe URL, Token und CORS/TLS.`
      );
      emitLog('vm-agent', 'ERROR', `Healthcheck failed for ${connectionConfig.apiUrl}`);
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            Ubuntu VPS Mini-VM Backend &amp; Setup-Paket
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Verbinde dieses Frontend per WebSocket &amp; REST API mit deinem Ubuntu KVM VPS oder lade das vollständige Betriebshandbuch samt All-in-One-Skript herunter.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowHandbook((v) => !v)}
            className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0B101B] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5 text-cyan-400" />
            <span>{showHandbook ? 'Handbuch ausblenden' : 'Handbuch lesen'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadAsset('SETUP_HANDBUCH.md', setupHandbookMd, 'text/markdown;charset=utf-8')
            }
            className="flex items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Setup-Handbuch (.md)</span>
          </button>

          <button
            type="button"
            onClick={() =>
              downloadAsset('setup-nexuzconn.sh', setupScriptSh, 'text/x-shellscript;charset=utf-8')
            }
            className="flex items-center gap-1.5 rounded-md bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap shrink-0"
          >
            <FileTerminal className="h-3.5 w-3.5" />
            <span>All-in-One-Skript (.sh)</span>
          </button>
        </div>
      </div>

      {/* Expandable Full Handbook Preview */}
      {showHandbook && (
        <section className="rounded-lg border border-cyan-500/30 bg-[#070B12]">
          <div className="flex items-center justify-between border-b border-slate-800 bg-[#0B111D] px-4 py-3">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-cyan-400" />
              <h3 className="font-display text-sm font-semibold text-slate-100">
                docs/SETUP_HANDBUCH.md — Komplettes KVM &amp; OverlayFS Betriebshandbuch
              </h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => copySnippet('handbook', setupHandbookMd)}
                className="flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
              >
                {copiedBlock === 'handbook' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedBlock === 'handbook' ? 'Kopiert' : 'Markdown kopieren'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadAsset('SETUP_HANDBUCH.md', setupHandbookMd, 'text/markdown;charset=utf-8')
                }
                className="flex items-center gap-1.5 rounded bg-cyan-400 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Herunterladen</span>
              </button>
            </div>
          </div>
          <pre className="console-scroll max-h-[420px] overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
            {setupHandbookMd}
          </pre>
        </section>
      )}

      {/* Connection Settings Card */}
      <div className="rounded-lg border border-cyan-500/25 bg-[#0B101B] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Server className="h-4 w-4 text-cyan-400" />
            <h3 className="font-display text-sm font-semibold text-slate-100">
              Zielumgebung konfigurieren
            </h3>
          </div>

          <div className="flex items-center rounded-md border border-slate-800 bg-[#06090F] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setConnectionConfig((prev) => ({ ...prev, mode: 'sandbox' }));
                setConnectionState('connected');
                setTestResult(null);
              }}
              className={`rounded px-3 py-1 font-medium transition-colors ${
                connectionConfig.mode === 'sandbox'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Lokale Sandbox
            </button>
            <button
              type="button"
              onClick={() => {
                setConnectionConfig((prev) => ({ ...prev, mode: 'live' }));
                setTestResult(null);
              }}
              className={`rounded px-3 py-1 font-medium transition-colors ${
                connectionConfig.mode === 'live'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Live Ubuntu VPS
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs text-slate-400">WebSocket PTY URL</label>
            <input
              type="text"
              value={connectionConfig.wsUrl}
              onChange={(e) =>
                setConnectionConfig((prev) => ({ ...prev, wsUrl: e.target.value }))
              }
              disabled={connectionConfig.mode === 'sandbox'}
              className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-slate-400">REST API Base URL</label>
            <input
              type="text"
              value={connectionConfig.apiUrl}
              onChange={(e) =>
                setConnectionConfig((prev) => ({ ...prev, apiUrl: e.target.value }))
              }
              disabled={connectionConfig.mode === 'sandbox'}
              className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-slate-400">Bearer Auth Token</label>
            <input
              type="password"
              value={connectionConfig.authToken}
              onChange={(e) =>
                setConnectionConfig((prev) => ({ ...prev, authToken: e.target.value }))
              }
              disabled={connectionConfig.mode === 'sandbox'}
              placeholder="VM_AGENT_TOKEN"
              className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            {testResult ? (
              <span
                className={
                  connectionState === 'error' ? 'text-rose-400' : 'text-emerald-300'
                }
              >
                {testResult}
              </span>
            ) : (
              <span>
                Aktueller Modus:{' '}
                <strong className="text-slate-200">
                  {connectionConfig.mode === 'sandbox'
                    ? 'Lokale OverlayFS Sandbox (kein VPS nötig)'
                    : 'Live Ubuntu VPS WebSocket'}
                </strong>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={testLiveConnection}
            className="flex items-center gap-1.5 rounded-md bg-cyan-400 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Verbindung prüfen</span>
          </button>
        </div>
      </div>

      {/* Step 1: OverlayFS Mini-VM Script */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B]">
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1623] px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h3 className="font-display text-sm font-semibold text-slate-100">
              01. Ubuntu Mini-VM mit Read-Only Binaries (SquashFS + OverlayFS) erstellen
            </h3>
          </div>
          <button
            type="button"
            onClick={() => copySnippet('overlay', OVERLAY_SETUP_SCRIPT)}
            className="flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
          >
            {copiedBlock === 'overlay' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedBlock === 'overlay' ? 'Kopiert' : 'Skript kopieren'}</span>
          </button>
        </div>
        <pre className="console-scroll overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
          {OVERLAY_SETUP_SCRIPT}
        </pre>
      </section>

      {/* Step 2: Node.js WebSocket & REST Agent */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B]">
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1623] px-4 py-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            02. Echtzeit Terminal &amp; Datei-Agent (Node.js + node-pty + WebSocket)
          </h3>
          <button
            type="button"
            onClick={() => copySnippet('agent', AGENT_SERVER_CODE)}
            className="flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
          >
            {copiedBlock === 'agent' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedBlock === 'agent' ? 'Kopiert' : 'Code kopieren'}</span>
          </button>
        </div>
        <pre className="console-scroll overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
          {AGENT_SERVER_CODE}
        </pre>
      </section>

      {/* Step 3: Nginx Reverse Proxy */}
      <section className="rounded-lg border border-slate-800 bg-[#0B101B]">
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1623] px-4 py-3">
          <h3 className="font-display text-sm font-semibold text-slate-100">
            03. Nginx TLS &amp; WSS Reverse Proxy auf dem Ubuntu VPS
          </h3>
          <button
            type="button"
            onClick={() => copySnippet('nginx', SYSTEMD_NGINX_CONFIG)}
            className="flex items-center gap-1.5 rounded border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
          >
            {copiedBlock === 'nginx' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedBlock === 'nginx' ? 'Kopiert' : 'Config kopieren'}</span>
          </button>
        </div>
        <pre className="console-scroll overflow-x-auto p-4 font-mono text-xs leading-relaxed text-slate-200">
          {SYSTEMD_NGINX_CONFIG}
        </pre>
      </section>
    </div>
  );
};
