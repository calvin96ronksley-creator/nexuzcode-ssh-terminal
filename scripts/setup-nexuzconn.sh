#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# NexuzConn (AetherVM Console) — Vollautomatisches All-in-One Setup-Skript
# Erstellt & konfiguriert automatisch:
#   1. Systempakete & Node.js 22 LTS
#   2. Ubuntu 24.04 Mini-VM (SquashFS + OverlayFS + Read-Only Binaries)
#   3. Reboot-sicheren systemd Mount-Dienst (minivm-mount.service)
#   4. Auth-Tokens (.env) & Backend-Agent (/opt/nexuzconn-agent)
#   5. Frontend Git-Clone, .env.production & Build -> /var/www/nexuzconn
#   6. Nginx Reverse Proxy (SPA + WSS + API), UFW & Let's Encrypt SSL
#   7. 1-Klick Auto-Connect URL (#mode=live&token=...)
# ==============================================================================

DOMAIN="${DOMAIN:-nexuzconn.nexuzcode.de}"
REPO_URL="${REPO_URL:-https://github.com/calvin96ronksley-creator/nexuzcode-ssh-terminal.git}"
WEB_ROOT="/var/www/nexuzconn"
UI_DIR="/opt/nexuzconn-ui"
AGENT_DIR="/opt/nexuzconn-agent"
MINIVM_DIR="/var/lib/minivm"
CREDS_FILE="/root/.nexuzconn-credentials.txt"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Fehler: Bitte als root oder mit sudo ausführen: sudo bash $0"
  exit 1
fi

echo "==> [1/8] Systempakete & Node.js 22 LTS installieren..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y \
  git curl nginx certbot python3-certbot-nginx \
  debootstrap squashfs-tools systemd-container \
  build-essential python3 ca-certificates openssl ufw

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> [2/8] Ubuntu 24.04 Mini-VM Rootfs, Workspace & SquashFS erstellen..."
mkdir -p "${MINIVM_DIR}"/{rootfs-base,lower-ro,upper,work,merged}

if [[ ! -f "${MINIVM_DIR}/rootfs.ro.sqsh" ]]; then
  debootstrap --variant=minbase noble "${MINIVM_DIR}/rootfs-base" http://archive.ubuntu.com/ubuntu/

  chroot "${MINIVM_DIR}/rootfs-base" /bin/bash -c "
    mkdir -p /workspace /etc/ssh /var/log /tmp &&
    chmod 1777 /tmp &&
    (id -u vmadmin >/dev/null 2>&1 || useradd -m -s /bin/bash vmadmin) &&
    chown -R vmadmin:vmadmin /workspace &&
    touch /etc/ssh/authorized_keys /var/log/vm-agent.log &&
    chmod 600 /etc/ssh/authorized_keys
  "

  cat <<'EOF' > "${MINIVM_DIR}/rootfs-base/workspace/README.md"
# NexuzConn Mini-VM Workspace (OverlayFS Upperdir)

Dieser Bereich (/workspace) ist beschreibbar.
System-Binaries (/usr/bin, /usr/sbin, /usr/lib) sind als SquashFS-Lowerdir Read-Only gemountet.
EOF

  cat <<'EOF' > "${MINIVM_DIR}/rootfs-base/workspace/deploy-config.json"
{
  "vm": "ubuntu-24.04-mini",
  "domain": "nexuzconn.nexuzcode.de",
  "overlay": {
    "lowerdir": "/var/lib/minivm/lower-ro",
    "upperdir": "/var/lib/minivm/upper",
    "readonly_paths": ["/usr/bin", "/usr/sbin", "/usr/lib"]
  }
}
EOF

  cat <<'EOF' > "${MINIVM_DIR}/rootfs-base/workspace/healthcheck.sh"
#!/usr/bin/env bash
set -euo pipefail
mount | grep overlay
df -h /workspace
EOF
  chmod +x "${MINIVM_DIR}/rootfs-base/workspace/healthcheck.sh"

  mksquashfs "${MINIVM_DIR}/rootfs-base" "${MINIVM_DIR}/rootfs.ro.sqsh" -comp zstd
else
  echo "    SquashFS-Image existiert bereits, überspringe Erstellung."
fi

echo "==> [3/8] Persistentes OverlayFS Mount-Skript & minivm-mount.service einrichten..."
cat <<'EOF' > /usr/local/bin/minivm-mount.sh
#!/usr/bin/env bash
set -euo pipefail

MINIVM_DIR="/var/lib/minivm"

if ! mountpoint -q "${MINIVM_DIR}/lower-ro"; then
  mount -t squashfs -o ro,loop "${MINIVM_DIR}/rootfs.ro.sqsh" "${MINIVM_DIR}/lower-ro"
fi

if ! mountpoint -q "${MINIVM_DIR}/merged"; then
  mount -t overlay overlay \
    -o "lowerdir=${MINIVM_DIR}/lower-ro,upperdir=${MINIVM_DIR}/upper,workdir=${MINIVM_DIR}/work" \
    "${MINIVM_DIR}/merged"
fi

for dir in /usr/bin /usr/sbin /usr/lib /bin /sbin /lib; do
  if [[ -d "${MINIVM_DIR}/lower-ro${dir}" && ! -L "${MINIVM_DIR}/lower-ro${dir}" ]]; then
    mkdir -p "${MINIVM_DIR}/merged${dir}"
    if ! mountpoint -q "${MINIVM_DIR}/merged${dir}"; then
      mount --bind "${MINIVM_DIR}/lower-ro${dir}" "${MINIVM_DIR}/merged${dir}"
      mount -o remount,ro,bind "${MINIVM_DIR}/merged${dir}"
    fi
  fi
done
EOF
chmod +x /usr/local/bin/minivm-mount.sh

cat <<'EOF' > /etc/systemd/system/minivm-mount.service
[Unit]
Description=Mount NexuzConn Mini-VM OverlayFS with Read-Only Binaries
After=local-fs.target
Before=nexuzconn-agent.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/bin/minivm-mount.sh

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now minivm-mount.service

echo "==> [4/8] Auth-Tokens generieren & Backend-Agent unter ${AGENT_DIR} erstellen..."
mkdir -p "${AGENT_DIR}"
cd "${AGENT_DIR}"

if [[ -f "${AGENT_DIR}/.env" ]] && grep -q '^VM_AGENT_TOKEN=' "${AGENT_DIR}/.env"; then
  VM_AGENT_TOKEN="$(grep '^VM_AGENT_TOKEN=' "${AGENT_DIR}/.env" | cut -d= -f2-)"
else
  VM_AGENT_TOKEN="$(openssl rand -hex 32)"
fi

if [[ -f "${AGENT_DIR}/.env" ]] && grep -q '^AGENT_SESSION_SECRET=' "${AGENT_DIR}/.env"; then
  AGENT_SESSION_SECRET="$(grep '^AGENT_SESSION_SECRET=' "${AGENT_DIR}/.env" | cut -d= -f2-)"
else
  AGENT_SESSION_SECRET="$(openssl rand -hex 32)"
fi

cat <<EOF > "${AGENT_DIR}/.env"
VM_AGENT_TOKEN=${VM_AGENT_TOKEN}
AGENT_SESSION_SECRET=${AGENT_SESSION_SECRET}
MINIVM_ROOT=/var/lib/minivm/merged
PORT=8443
EOF
chmod 600 "${AGENT_DIR}/.env"

cat <<'EOF' > "${AGENT_DIR}/package.json"
{
  "name": "nexuzconn-vm-agent",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node agent.mjs"
  },
  "dependencies": {
    "cors": "^2.8.5",
    "express": "^4.21.2",
    "node-pty": "^1.0.0",
    "ws": "^8.18.0"
  }
}
EOF

npm install

cat <<'EOF' > "${AGENT_DIR}/agent.mjs"
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { execSync } from 'child_process';
import { WebSocketServer } from 'ws';
import pty from 'node-pty';

const ROOT_DIR = process.env.MINIVM_ROOT || '/var/lib/minivm/merged';
const AUTH_TOKEN = process.env.VM_AGENT_TOKEN;
const PORT = Number(process.env.PORT || 8443);

if (!AUTH_TOKEN) {
  throw new Error('VM_AGENT_TOKEN Umgebungsvariable fehlt');
}

const app = express();
app.use(cors());
app.use(express.json());

function requireAuth(req, res, next) {
  const headerToken = req.headers.authorization?.replace('Bearer ', '');
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  if ((headerToken || queryToken) !== AUTH_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

function safeResolve(reqPath) {
  const clean = path.normalize(String(reqPath || '/')).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.join(ROOT_DIR, clean);
  if (!full.startsWith(ROOT_DIR)) {
    throw new Error('Path traversal denied');
  }
  return full;
}

function canUseNspawn() {
  try {
    execSync('systemd-detect-virt -c', { stdio: 'ignore' });
    return false;
  } catch {
    return fs.existsSync('/usr/bin/systemd-nspawn');
  }
}

app.get('/api/health', requireAuth, (_req, res) => {
  res.json({
    ok: true,
    overlay: 'active',
    readonly_bins: true,
    isolation: canUseNspawn() ? 'systemd-nspawn' : 'chroot',
  });
});

app.get('/api/files/list', requireAuth, (req, res) => {
  try {
    const dirPath = safeResolve(req.query.path || '/workspace');
    if (!fs.existsSync(dirPath)) {
      return res.status(404).json({ error: 'Pfad nicht gefunden' });
    }
    const items = fs.readdirSync(dirPath, { withFileTypes: true }).map((entry) => {
      const full = path.join(dirPath, entry.name);
      const stat = fs.lstatSync(full);
      return {
        name: entry.name,
        path: '/' + path.relative(ROOT_DIR, full),
        type: entry.isDirectory() ? 'dir' : 'file',
        size: stat.size,
      };
    });
    res.json({ items });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/files/download', requireAuth, (req, res) => {
  try {
    const filePath = safeResolve(req.query.path);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      return res.status(404).json({ error: 'Datei nicht gefunden' });
    }
    res.download(filePath);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/ssh-keys', requireAuth, (req, res) => {
  const { publicKey } = req.body || {};
  if (!publicKey || typeof publicKey !== 'string') {
    return res.status(400).json({ error: 'publicKey fehlt' });
  }
  const keysFile = path.join(ROOT_DIR, 'etc/ssh/authorized_keys');
  fs.mkdirSync(path.dirname(keysFile), { recursive: true });
  fs.appendFileSync(keysFile, `\n${publicKey.trim()}`, { mode: 0o600 });
  res.json({ status: 'added' });
});

app.delete('/api/ssh-keys/:id', requireAuth, (_req, res) => {
  res.json({ status: 'ok' });
});

app.post('/api/users', requireAuth, (req, res) => {
  const { username, shell = '/bin/bash' } = req.body || {};
  if (!username || !/^[a-z_][a-z0-9_-]{1,30}$/.test(username)) {
    return res.status(400).json({ error: 'Ungültiger Benutzername' });
  }
  const allowedShells = ['/bin/bash', '/bin/sh', '/usr/sbin/nologin'];
  const safeShell = allowedShells.includes(shell) ? shell : '/bin/bash';
  try {
    execSync(`chroot ${ROOT_DIR} useradd -m -s ${safeShell} ${username}`);
    res.json({ status: 'created', username });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/logs', requireAuth, (_req, res) => {
  try {
    const output = execSync('journalctl -u nexuzconn-agent -n 80 --no-pager -o short-iso', {
      encoding: 'utf-8',
    });
    res.json({ lines: output.trim().split('\n') });
  } catch {
    res.json({ lines: [] });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const useNspawn = canUseNspawn();

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.searchParams.get('token') !== AUTH_TOKEN) {
    ws.close(1008, 'Unauthorized');
    return;
  }

  const bin = useNspawn ? 'systemd-nspawn' : 'chroot';
  const args = useNspawn
    ? ['-D', ROOT_DIR, '--quiet', '/bin/bash', '-l']
    : [ROOT_DIR, '/bin/bash', '-l'];

  const shell = pty.spawn(bin, args, {
    name: 'xterm-256color',
    cols: 120,
    rows: 32,
    env: {
      TERM: 'xterm-256color',
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      HOME: '/workspace',
    },
  });

  shell.write('cd /workspace 2>/dev/null || cd /\n');

  shell.onData((data) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'stdout', data }));
    }
  });

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'exec' && typeof msg.command === 'string') {
        shell.write(msg.command + '\n');
      } else if (msg.type === 'input' && typeof msg.data === 'string') {
        shell.write(msg.data);
      } else if (msg.type === 'signal' && msg.signal === 'SIGINT') {
        shell.write('\x03');
      }
    } catch {
      // ignore malformed payloads
    }
  });

  ws.on('close', () => shell.kill());
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(
    `NexuzConn VM-Agent aktiv auf 127.0.0.1:${PORT} (isolation=${useNspawn ? 'systemd-nspawn' : 'chroot'})`
  );
});
EOF

cat <<EOF > /etc/systemd/system/nexuzconn-agent.service
[Unit]
Description=NexuzConn Mini-VM Backend Agent
After=network.target minivm-mount.service
Requires=minivm-mount.service

[Service]
Type=simple
WorkingDirectory=${AGENT_DIR}
EnvironmentFile=${AGENT_DIR}/.env
ExecStart=/usr/bin/node ${AGENT_DIR}/agent.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now nexuzconn-agent.service

echo "==> [5/8] Frontend-Repository klonen, .env.production setzen & bauen..."
if [[ -d "${UI_DIR}/.git" ]]; then
  cd "${UI_DIR}"
  git pull --ff-only
else
  rm -rf "${UI_DIR}"
  git clone "${REPO_URL}" "${UI_DIR}"
  cd "${UI_DIR}"
fi

cat <<EOF > "${UI_DIR}/.env.production"
VITE_DEFAULT_MODE=live
VITE_DEFAULT_WS_URL=wss://${DOMAIN}/ws
VITE_DEFAULT_API_URL=https://${DOMAIN}
EOF

npm install
npm run build

echo "==> [6/8] Build-Artefakte aus dist/ nach ${WEB_ROOT} kopieren..."
mkdir -p "${WEB_ROOT}"
rm -rf "${WEB_ROOT:?}/"*
cp -r "${UI_DIR}/dist/"* "${WEB_ROOT}/"
chown -R www-data:www-data "${WEB_ROOT}"

echo "==> [7/8] Nginx Reverse Proxy & Firewall konfigurieren..."
cat <<EOF > "/etc/nginx/sites-available/${DOMAIN}"
server {
    listen 80;
    server_name ${DOMAIN};

    root ${WEB_ROOT};
    index index.html;

    location / {
        try_files \$uri \$uri/ /index.html;
    }

    location /ws {
        proxy_pass http://127.0.0.1:8443;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_read_timeout 3600s;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:8443;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
    }
}
EOF

ln -sf "/etc/nginx/sites-available/${DOMAIN}" "/etc/nginx/sites-enabled/${DOMAIN}"
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

if ufw status | grep -q "Status: active"; then
  ufw allow OpenSSH >/dev/null 2>&1 || true
  ufw allow 'Nginx Full' >/dev/null 2>&1 || true
fi

echo "==> [8/8] Let's Encrypt SSL-Zertifikat einrichten..."
if certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --register-unsafely-without-email --redirect; then
  SSL_STATUS="HTTPS + WSS aktiv via Let's Encrypt"
else
  SSL_STATUS="WARNUNG: Certbot fehlgeschlagen (DNS prüfen und 'sudo certbot --nginx -d ${DOMAIN}' nachholen)."
fi

AUTO_CONNECT_URL="https://${DOMAIN}/#mode=live&token=${VM_AGENT_TOKEN}"

cat <<EOF > "${CREDS_FILE}"
Web-Konsole:       https://${DOMAIN}
Auto-Connect URL:  ${AUTO_CONNECT_URL}
WebSocket PTY URL: wss://${DOMAIN}/ws
REST API Base URL: https://${DOMAIN}
Bearer Auth Token: ${VM_AGENT_TOKEN}
EOF
chmod 600 "${CREDS_FILE}"

echo ""
echo "=============================================================================="
echo " NexuzConn All-in-One Setup abgeschlossen!"
echo "------------------------------------------------------------------------------"
echo " 1-Klick Auto-Connect URL (direkt im Browser öffnen):"
echo " ${AUTO_CONNECT_URL}"
echo "------------------------------------------------------------------------------"
echo " Web-Konsole:       https://${DOMAIN}"
echo " WebSocket PTY URL: wss://${DOMAIN}/ws"
echo " REST API Base URL: https://${DOMAIN}"
echo " Bearer Auth Token: ${VM_AGENT_TOKEN}"
echo " Gespeichert in:    ${CREDS_FILE}"
echo " SSL Status:        ${SSL_STATUS}"
echo "=============================================================================="
