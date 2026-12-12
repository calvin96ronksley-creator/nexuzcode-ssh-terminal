import { FsNode, LogEntry, LogSeverity, LogSource, SshKeyEntry, VmUser } from '../types/vm';

export const INITIAL_SSH_KEYS: SshKeyEntry[] = [
  {
    id: 'key-1',
    label: 'Workstation Berlin (Primary)',
    algorithm: 'ssh-ed25519',
    publicKey:
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOrK8f2mN9vLpQ4xT7wZ1yC5bV6nM8jK3hG4fD2sA9eQ admin@berlin-ws',
    fingerprint: 'SHA256:9xK4mN2vLpQ7wZ1yC5bV6nM8jK3hG4fD2sA9eQrT8uI',
    assignedUser: 'vmadmin',
    createdAt: '2026-11-14 09:22',
    lastUsedAt: '2026-12-11 17:10',
    status: 'Aktiv',
  },
  {
    id: 'key-2',
    label: 'CI/CD Deploy Runner',
    algorithm: 'ecdsa-sha2-nistp256',
    publicKey:
      'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBK8mP2qR9vT4wX7yZ1cB5nM3kL6jH9gF2dS4aQ8wE0rT runner@ci-ubuntu',
    fingerprint: 'SHA256:4pL7nM9kQ2wE5rT8yU1iO3pA6sD9fG2hJ5kL8zX1cV',
    assignedUser: 'deploy',
    createdAt: '2026-11-28 14:05',
    lastUsedAt: '2026-12-11 15:42',
    status: 'Aktiv',
  },
  {
    id: 'key-3',
    label: 'Audit Read-Only Key',
    algorithm: 'ssh-ed25519',
    publicKey:
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIBqW7eR4tY9uI2oP5aS8dF1gH4jK7lZ0xC3vB6nM9qW2 auditor@sec-ops',
    fingerprint: 'SHA256:7mQ2wE5rT8yU1iO4pA7sD0fG3hJ6kL9zX2cV5bN8mK',
    assignedUser: 'auditor',
    createdAt: '2026-12-02 11:18',
    lastUsedAt: null,
    status: 'Aktiv',
  },
];

export const INITIAL_USERS: VmUser[] = [
  {
    id: 'usr-1',
    username: 'vmadmin',
    uid: 1000,
    gid: 1000,
    role: 'Administrator',
    shell: '/bin/bash',
    homeDir: '/home/vmadmin',
    status: 'Aktiv',
    lastLogin: '2026-12-11 17:10',
    canWriteWorkspace: true,
  },
  {
    id: 'usr-2',
    username: 'deploy',
    uid: 1001,
    gid: 1001,
    role: 'Operator',
    shell: '/bin/bash',
    homeDir: '/home/deploy',
    status: 'Aktiv',
    lastLogin: '2026-12-11 15:42',
    canWriteWorkspace: true,
  },
  {
    id: 'usr-3',
    username: 'auditor',
    uid: 1002,
    gid: 1002,
    role: 'Auditor',
    shell: '/bin/sh',
    homeDir: '/home/auditor',
    status: 'Aktiv',
    lastLogin: '2026-12-09 08:15',
    canWriteWorkspace: false,
  },
  {
    id: 'usr-4',
    username: 'legacy-svc',
    uid: 1003,
    gid: 1003,
    role: 'Operator',
    shell: '/usr/sbin/nologin',
    homeDir: '/home/legacy-svc',
    status: 'Gesperrt',
    lastLogin: '2026-10-19 21:04',
    canWriteWorkspace: false,
  },
];

export const INITIAL_LOGS: LogEntry[] = [
  {
    id: 'log-1',
    timestamp: '17:20:04.112',
    source: 'overlayfs',
    severity: 'INFO',
    pid: 1,
    message: 'Mounted root overlay: lowerdir=/ro-rootfs (squashfs,ro), upperdir=/mnt/vm-upper/rw, workdir=/mnt/vm-upper/work',
  },
  {
    id: 'log-2',
    timestamp: '17:20:04.389',
    source: 'overlayfs',
    severity: 'INFO',
    pid: 1,
    message: 'Protected binary paths locked read-only: /usr/bin, /bin, /sbin, /lib, /lib64',
  },
  {
    id: 'log-3',
    timestamp: '17:20:05.041',
    source: 'systemd',
    severity: 'INFO',
    pid: 412,
    message: 'Started AetherVM WebSocket PTY Agent on 127.0.0.1:8443.',
  },
  {
    id: 'log-4',
    timestamp: '17:21:19.804',
    source: 'sshd',
    severity: 'AUDIT',
    pid: 984,
    message: 'Accepted publickey for vmadmin from 10.24.0.1 port 54122 ssh2: ED25519 SHA256:9xK4mN2vLpQ7wZ1yC5bV6nM8jK3hG4fD2sA9eQrT8uI',
  },
  {
    id: 'log-5',
    timestamp: '17:24:02.517',
    source: 'auditd',
    severity: 'WARN',
    pid: 1120,
    message: 'EROFS write attempt intercepted on /usr/bin/curl by uid=1001 (immutable lowerdir policy)',
  },
  {
    id: 'log-6',
    timestamp: '17:26:44.910',
    source: 'vm-agent',
    severity: 'INFO',
    pid: 412,
    message: 'Workspace snapshot quota check passed: 42.8 MB / 512.0 MB used in upperdir.',
  },
];

export function createInitialFs(): Record<string, FsNode> {
  const now = '2026-12-11 17:20';
  const nodes: FsNode[] = [
    {
      name: '/',
      path: '/',
      type: 'dir',
      layer: 'merged-ro',
      permissions: 'drwxr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'bin',
      path: '/bin',
      type: 'dir',
      layer: 'lowerdir-ro',
      permissions: 'dr-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: '2026-10-02 04:00',
    },
    {
      name: 'bash',
      path: '/bin/bash',
      type: 'file',
      layer: 'lowerdir-ro',
      permissions: '-r-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 1396520,
      modifiedAt: '2026-10-02 04:00',
      content: '[ELF 64-bit LSB pie executable, x86-64 — Read-Only SquashFS Lowerdir Binary]',
    },
    {
      name: 'ls',
      path: '/bin/ls',
      type: 'file',
      layer: 'lowerdir-ro',
      permissions: '-r-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 142144,
      modifiedAt: '2026-10-02 04:00',
      content: '[ELF 64-bit LSB pie executable, x86-64 — Read-Only SquashFS Lowerdir Binary]',
    },
    {
      name: 'usr',
      path: '/usr',
      type: 'dir',
      layer: 'lowerdir-ro',
      permissions: 'dr-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: '2026-10-02 04:00',
    },
    {
      name: 'bin',
      path: '/usr/bin',
      type: 'dir',
      layer: 'lowerdir-ro',
      permissions: 'dr-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: '2026-10-02 04:00',
    },
    {
      name: 'curl',
      path: '/usr/bin/curl',
      type: 'file',
      layer: 'lowerdir-ro',
      permissions: '-r-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 278944,
      modifiedAt: '2026-10-02 04:00',
      content: '[ELF 64-bit LSB executable — Read-Only OverlayFS Lowerdir /usr/bin/curl]',
    },
    {
      name: 'python3',
      path: '/usr/bin/python3',
      type: 'file',
      layer: 'lowerdir-ro',
      permissions: '-r-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 5948216,
      modifiedAt: '2026-10-02 04:00',
      content: '[ELF 64-bit LSB executable — Python 3.12 Read-Only OverlayFS Lowerdir]',
    },
    {
      name: 'node',
      path: '/usr/bin/node',
      type: 'file',
      layer: 'lowerdir-ro',
      permissions: '-r-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 98412000,
      modifiedAt: '2026-10-02 04:00',
      content: '[ELF 64-bit LSB executable — Node.js v22 LTS Read-Only OverlayFS Lowerdir]',
    },
    {
      name: 'systemctl',
      path: '/usr/bin/systemctl',
      type: 'file',
      layer: 'lowerdir-ro',
      permissions: '-r-xr-xr-x',
      owner: 'root',
      group: 'root',
      size: 912384,
      modifiedAt: '2026-10-02 04:00',
      content: '[ELF 64-bit LSB executable — systemd Read-Only OverlayFS Lowerdir]',
    },
    {
      name: 'workspace',
      path: '/workspace',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'vmadmin',
      group: 'vmadmin',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'README.md',
      path: '/workspace/README.md',
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rw-r--r--',
      owner: 'vmadmin',
      group: 'vmadmin',
      size: 512,
      modifiedAt: now,
      content: `# Mini-VM Workspace (OverlayFS Upperdir)

Dieser Bereich (/workspace) ist beschreibbar.
System-Binaries unter /bin, /sbin und /usr/bin sind als SquashFS-Lowerdir Read-Only gemountet.

Nützliche Befehle:
  mount | grep overlay   -> Zeigt aktive OverlayFS-Layer
  ls -la /usr/bin        -> Inspiziert geschützte Binaries
  download /workspace/report.json -> Lädt eine Datei direkt im Browser herunter
`,
    },
    {
      name: 'deploy-config.json',
      path: '/workspace/deploy-config.json',
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rw-r--r--',
      owner: 'vmadmin',
      group: 'vmadmin',
      size: 318,
      modifiedAt: now,
      content: `{
  "vm": "ubuntu-24.04-mini",
  "kernel": "6.8.0-49-generic",
  "overlay": {
    "lowerdir": "/var/lib/minivm/rootfs.ro",
    "upperdir": "/var/lib/minivm/upper",
    "readonly_paths": ["/bin", "/sbin", "/usr/bin", "/lib"]
  },
  "agent_port": 8443
}`,
    },
    {
      name: 'healthcheck.sh',
      path: '/workspace/healthcheck.sh',
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rwxr-xr-x',
      owner: 'deploy',
      group: 'deploy',
      size: 214,
      modifiedAt: now,
      content: `#!/bin/bash
set -euo pipefail
echo "Checking OverlayFS mount..."
mount | grep overlay
df -h /workspace
`,
    },
    {
      name: 'var',
      path: '/var',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'log',
      path: '/var/log',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'root',
      group: 'syslog',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'vm-agent.log',
      path: '/var/log/vm-agent.log',
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rw-r-----',
      owner: 'root',
      group: 'adm',
      size: 1840,
      modifiedAt: now,
      content: `[2026-12-11T17:20:04Z] INFO  overlayfs: lowerdir=/var/lib/minivm/rootfs.ro mounted read-only
[2026-12-11T17:20:05Z] INFO  vm-agent: WebSocket PTY listener ready on 127.0.0.1:8443
[2026-12-11T17:21:19Z] AUDIT sshd: publickey accepted for vmadmin
[2026-12-11T17:24:02Z] WARN  auditd: EROFS write blocked on /usr/bin/curl
`,
    },
    {
      name: 'etc',
      path: '/etc',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'ssh',
      path: '/etc/ssh',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'authorized_keys',
      path: '/etc/ssh/authorized_keys',
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rw-------',
      owner: 'root',
      group: 'root',
      size: 420,
      modifiedAt: now,
      content: INITIAL_SSH_KEYS.map((k) => k.publicKey).join('\n'),
    },
    {
      name: 'passwd',
      path: '/etc/passwd',
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rw-r--r--',
      owner: 'root',
      group: 'root',
      size: 380,
      modifiedAt: now,
      content: INITIAL_USERS.map(
        (u) => `${u.username}:x:${u.uid}:${u.gid}:${u.role}:${u.homeDir}:${u.shell}`
      ).join('\n'),
    },
    {
      name: 'tmp',
      path: '/tmp',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxrwxrwt',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'home',
      path: '/home',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'root',
      group: 'root',
      size: 4096,
      modifiedAt: now,
    },
    {
      name: 'vmadmin',
      path: '/home/vmadmin',
      type: 'dir',
      layer: 'upperdir-rw',
      permissions: 'drwxr-xr-x',
      owner: 'vmadmin',
      group: 'vmadmin',
      size: 4096,
      modifiedAt: now,
    },
  ];

  const map: Record<string, FsNode> = {};
  for (const node of nodes) {
    map[node.path] = node;
  }
  return map;
}

export function normalizePath(cwd: string, target: string): string {
  if (!target || target === '~') return '/home/vmadmin';
  const raw = target.startsWith('/') ? target : `${cwd === '/' ? '' : cwd}/${target}`;
  const parts = raw.split('/').filter(Boolean);
  const stack: string[] = [];
  for (const part of parts) {
    if (part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return '/' + stack.join('/');
}

export function isReadOnlyPath(path: string): boolean {
  return (
    path === '/bin' ||
    path.startsWith('/bin/') ||
    path === '/usr' ||
    path.startsWith('/usr/') ||
    path === '/sbin' ||
    path.startsWith('/sbin/') ||
    path === '/lib' ||
    path.startsWith('/lib/')
  );
}

export function getChildNodes(fs: Record<string, FsNode>, dirPath: string): FsNode[] {
  const cleanDir = dirPath === '/' ? '' : dirPath;
  return Object.values(fs)
    .filter((node) => {
      if (node.path === dirPath) return false;
      const parent = node.path.slice(0, node.path.lastIndexOf('/')) || '/';
      return parent === (cleanDir || '/');
    })
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

export function formatTimestampNow(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export interface CommandCallbacks {
  fs: Record<string, FsNode>;
  setFs: (updater: (prev: Record<string, FsNode>) => Record<string, FsNode>) => void;
  cwd: string;
  setCwd: (next: string) => void;
  activeUser: string;
  sshKeys: SshKeyEntry[];
  users: VmUser[];
  logs: LogEntry[];
  emitLog: (source: LogSource, severity: LogSeverity, message: string, pid?: number) => void;
  triggerDownload: (node: FsNode) => void;
  onOutput: (line: string, tone?: 'stdout' | 'stderr' | 'success' | 'warn' | 'system') => void;
  clearTerminal: () => void;
}

export interface RunningStreamHandle {
  cancel: () => void;
}

export function executeSandboxCommand(
  rawCommand: string,
  cb: CommandCallbacks
): { done: Promise<void>; handle: RunningStreamHandle } {
  let cancelled = false;
  const timers: number[] = [];

  const handle: RunningStreamHandle = {
    cancel: () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    },
  };

  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = window.setTimeout(resolve, ms);
      timers.push(id);
    });

  const streamLines = async (
    lines: Array<{ text: string; tone?: 'stdout' | 'stderr' | 'success' | 'warn' | 'system'; delay?: number }>
  ) => {
    for (const item of lines) {
      if (cancelled) return;
      if (item.delay) await wait(item.delay);
      if (cancelled) return;
      cb.onOutput(item.text, item.tone ?? 'stdout');
    }
  };

  const run = async () => {
    const trimmed = rawCommand.trim();
    if (!trimmed) return;

    // Handle echo redirection: echo "text" > /path or >> /path
    const redirectMatch = trimmed.match(/^echo\s+(.+?)\s*(>>|>)\s*(\S+)$/);
    if (redirectMatch) {
      const contentRaw = redirectMatch[1].replace(/^["']|["']$/g, '');
      const op = redirectMatch[2];
      const targetPath = normalizePath(cb.cwd, redirectMatch[3]);

      if (isReadOnlyPath(targetPath)) {
        cb.emitLog('auditd', 'WARN', `EROFS write attempt blocked on ${targetPath} by ${cb.activeUser}`);
        await streamLines([
          {
            text: `bash: ${targetPath}: Read-only file system (OverlayFS lowerdir protected)`,
            tone: 'stderr',
            delay: 40,
          },
        ]);
        return;
      }

      const existing = cb.fs[targetPath];
      if (existing?.type === 'dir') {
        await streamLines([{ text: `bash: ${targetPath}: Ist ein Verzeichnis`, tone: 'stderr', delay: 30 }]);
        return;
      }

      const nextContent = op === '>>' && existing?.content ? `${existing.content}\n${contentRaw}` : contentRaw;
      const name = targetPath.split('/').pop() || 'file';
      cb.setFs((prev) => ({
        ...prev,
        [targetPath]: {
          name,
          path: targetPath,
          type: 'file',
          layer: 'upperdir-rw',
          permissions: '-rw-r--r--',
          owner: cb.activeUser,
          group: cb.activeUser,
          size: nextContent.length,
          modifiedAt: '2026-12-11 ' + formatTimestampNow().slice(0, 5),
          content: nextContent,
        },
      }));
      cb.emitLog('vm-agent', 'INFO', `File written in upperdir: ${targetPath} (${nextContent.length} B)`);
      return;
    }

    const parts = trimmed.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    const cmd = parts[0];
    if (!cmd) return;
    const args = parts.slice(1).map((a) => a.replace(/^["']|["']$/g, ''));

    switch (cmd) {
      case 'clear': {
        cb.clearTerminal();
        return;
      }

      case 'help': {
        await streamLines([
          { text: 'Verfügbare Mini-VM Befehle (OverlayFS Sandbox):', tone: 'system', delay: 20 },
          { text: '  ls [-la] [pfad]       Verzeichnisinhalt anzeigen', delay: 15 },
          { text: '  cd <pfad>             Verzeichnis wechseln', delay: 15 },
          { text: '  pwd                   Aktuelles Arbeitsverzeichnis ausgeben', delay: 15 },
          { text: '  cat <datei>           Dateiinhalt anzeigen', delay: 15 },
          { text: '  touch <datei>         Datei im beschreibbaren Upperdir anlegen', delay: 15 },
          { text: '  mkdir <ordner>        Verzeichnis anlegen', delay: 15 },
          { text: '  rm <datei>            Datei löschen (blockiert in /usr/bin, /bin)', delay: 15 },
          { text: '  echo "txt" > <datei>  In Datei schreiben (OverlayFS Test)', delay: 15 },
          { text: '  download <datei>      Datei direkt im Browser herunterladen', delay: 15 },
          { text: '  mount | df -h         OverlayFS Mounts & Speicherbelegung prüfen', delay: 15 },
          { text: '  ps aux | uname -a     Laufende Prozesse & Kernel-Informationen', delay: 15 },
          { text: '  ping <host>           Echtzeit-Netzwerkstream (Abbruch mit Ctrl+C)', delay: 15 },
          { text: '  tail -f <log>         Live-Log-Stream im Terminal (Abbruch mit Ctrl+C)', delay: 15 },
          { text: '  ssh-keygen -l         Aktive SSH-Keys aus authorized_keys anzeigen', delay: 15 },
          { text: '  clear                 Terminal-Ausgabe leeren', delay: 15 },
        ]);
        return;
      }

      case 'pwd': {
        await streamLines([{ text: cb.cwd, delay: 20 }]);
        return;
      }

      case 'whoami': {
        await streamLines([{ text: cb.activeUser, delay: 20 }]);
        return;
      }

      case 'hostname': {
        await streamLines([{ text: 'aethervm-ubuntu-01', delay: 20 }]);
        return;
      }

      case 'uname': {
        await streamLines([
          {
            text: 'Linux aethervm-ubuntu-01 6.8.0-49-generic #49-Ubuntu SMP PREEMPT_DYNAMIC x86_64 GNU/Linux',
            delay: 25,
          },
        ]);
        return;
      }

      case 'id': {
        const u = cb.users.find((x) => x.username === cb.activeUser);
        const uid = u?.uid ?? 1000;
        const gid = u?.gid ?? 1000;
        await streamLines([
          { text: `uid=${uid}(${cb.activeUser}) gid=${gid}(${cb.activeUser}) groups=${gid}(${cb.activeUser}),27(sudo)`, delay: 20 },
        ]);
        return;
      }

      case 'cd': {
        const target = normalizePath(cb.cwd, args[0] || '/home/vmadmin');
        const node = cb.fs[target];
        if (!node) {
          await streamLines([{ text: `bash: cd: ${args[0]}: Datei oder Verzeichnis nicht gefunden`, tone: 'stderr', delay: 25 }]);
          return;
        }
        if (node.type !== 'dir') {
          await streamLines([{ text: `bash: cd: ${args[0]}: Ist kein Verzeichnis`, tone: 'stderr', delay: 25 }]);
          return;
        }
        cb.setCwd(target);
        return;
      }

      case 'ls': {
        const showLong = args.some((a) => a.startsWith('-') && (a.includes('l') || a.includes('a')));
        const pathArg = args.find((a) => !a.startsWith('-'));
        const target = pathArg ? normalizePath(cb.cwd, pathArg) : cb.cwd;
        const node = cb.fs[target];

        if (!node) {
          await streamLines([{ text: `ls: Zugriff auf '${pathArg}' nicht möglich: Datei oder Verzeichnis nicht gefunden`, tone: 'stderr', delay: 25 }]);
          return;
        }

        const list = node.type === 'dir' ? getChildNodes(cb.fs, target) : [node];
        if (list.length === 0) {
          await streamLines([{ text: '(leeres Verzeichnis)', tone: 'system', delay: 20 }]);
          return;
        }

        if (!showLong) {
          await streamLines([
            {
              text: list.map((n) => (n.type === 'dir' ? `${n.name}/` : n.name)).join('   '),
              delay: 25,
            },
          ]);
          return;
        }

        const lines = list.map((n) => {
          const roBadge = n.layer === 'lowerdir-ro' ? '[RO lowerdir]' : '[RW upperdir]';
          const sizeStr = String(n.size).padStart(9, ' ');
          const ownerStr = `${n.owner} ${n.group}`.padEnd(15, ' ');
          return {
            text: `${n.permissions}  ${ownerStr} ${sizeStr}  ${n.modifiedAt}  ${n.name}${n.type === 'dir' ? '/' : ''}  ${roBadge}`,
            tone: (n.layer === 'lowerdir-ro' ? 'warn' : 'stdout') as 'warn' | 'stdout',
            delay: 14,
          };
        });
        await streamLines(lines);
        return;
      }

      case 'cat':
      case 'head': {
        if (!args[0]) {
          await streamLines([{ text: `${cmd}: Fehlendes Dateiargument`, tone: 'stderr', delay: 20 }]);
          return;
        }
        const target = normalizePath(cb.cwd, args[0]);
        const node = cb.fs[target];
        if (!node) {
          await streamLines([{ text: `${cmd}: ${args[0]}: Datei nicht gefunden`, tone: 'stderr', delay: 25 }]);
          return;
        }
        if (node.type === 'dir') {
          await streamLines([{ text: `${cmd}: ${args[0]}: Ist ein Verzeichnis`, tone: 'stderr', delay: 25 }]);
          return;
        }
        const contentLines = (node.content ?? '').split('\n');
        await streamLines(contentLines.map((line) => ({ text: line, delay: 12 })));
        return;
      }

      case 'touch': {
        if (!args[0]) {
          await streamLines([{ text: 'touch: Fehlender Dateioperand', tone: 'stderr', delay: 20 }]);
          return;
        }
        const target = normalizePath(cb.cwd, args[0]);
        if (isReadOnlyPath(target)) {
          cb.emitLog('auditd', 'WARN', `EROFS touch blocked on ${target} (immutable lowerdir)`);
          await streamLines([
            { text: `touch: '${target}' kann nicht berührt werden: Read-only file system (OverlayFS lowerdir)`, tone: 'stderr', delay: 30 },
          ]);
          return;
        }
        const name = target.split('/').pop() || 'file';
        cb.setFs((prev) => ({
          ...prev,
          [target]: prev[target] ?? {
            name,
            path: target,
            type: 'file',
            layer: 'upperdir-rw',
            permissions: '-rw-r--r--',
            owner: cb.activeUser,
            group: cb.activeUser,
            size: 0,
            modifiedAt: '2026-12-11 ' + formatTimestampNow().slice(0, 5),
            content: '',
          },
        }));
        cb.emitLog('vm-agent', 'INFO', `Created file ${target} in writable upperdir`);
        await streamLines([{ text: `Datei erstellt: ${target}`, tone: 'success', delay: 20 }]);
        return;
      }

      case 'mkdir': {
        if (!args[0]) {
          await streamLines([{ text: 'mkdir: Fehlender Verzeichnisoperand', tone: 'stderr', delay: 20 }]);
          return;
        }
        const target = normalizePath(cb.cwd, args[0]);
        if (isReadOnlyPath(target)) {
          cb.emitLog('auditd', 'WARN', `EROFS mkdir blocked on ${target} (immutable lowerdir)`);
          await streamLines([
            { text: `mkdir: Verzeichnis '${target}' kann nicht angelegt werden: Read-only file system`, tone: 'stderr', delay: 30 },
          ]);
          return;
        }
        if (cb.fs[target]) {
          await streamLines([{ text: `mkdir: '${target}': Datei oder Verzeichnis existiert bereits`, tone: 'stderr', delay: 25 }]);
          return;
        }
        const name = target.split('/').pop() || 'dir';
        cb.setFs((prev) => ({
          ...prev,
          [target]: {
            name,
            path: target,
            type: 'dir',
            layer: 'upperdir-rw',
            permissions: 'drwxr-xr-x',
            owner: cb.activeUser,
            group: cb.activeUser,
            size: 4096,
            modifiedAt: '2026-12-11 ' + formatTimestampNow().slice(0, 5),
          },
        }));
        cb.emitLog('vm-agent', 'INFO', `Created directory ${target} in writable upperdir`);
        await streamLines([{ text: `Verzeichnis erstellt: ${target}`, tone: 'success', delay: 20 }]);
        return;
      }

      case 'rm': {
        const pathArg = args.find((a) => !a.startsWith('-'));
        if (!pathArg) {
          await streamLines([{ text: 'rm: Fehlender Operand', tone: 'stderr', delay: 20 }]);
          return;
        }
        const target = normalizePath(cb.cwd, pathArg);
        if (isReadOnlyPath(target)) {
          cb.emitLog('auditd', 'ERROR', `Blocked rm on read-only binary path ${target} by ${cb.activeUser}`);
          await streamLines([
            { text: `rm: Entfernen von '${target}' nicht möglich: Read-only file system (OverlayFS Binary Lock)`, tone: 'stderr', delay: 35 },
          ]);
          return;
        }
        if (!cb.fs[target]) {
          await streamLines([{ text: `rm: Entfernen von '${target}' nicht möglich: Datei nicht gefunden`, tone: 'stderr', delay: 25 }]);
          return;
        }
        cb.setFs((prev) => {
          const copy = { ...prev };
          delete copy[target];
          return copy;
        });
        cb.emitLog('vm-agent', 'AUDIT', `Removed ${target} from upperdir by ${cb.activeUser}`);
        await streamLines([{ text: `Gelöscht: ${target}`, tone: 'warn', delay: 20 }]);
        return;
      }

      case 'apt':
      case 'apt-get': {
        cb.emitLog('auditd', 'WARN', `Package manager invocation '${trimmed}' denied by Read-Only Rootfs policy`);
        await streamLines([
          { text: 'E: Could not open lock file /var/lib/dpkg/lock-frontend - Read-only file system', tone: 'stderr', delay: 40 },
          {
            text: 'Hinweis: System-Binaries (/usr/bin, /bin, /lib) sind als unveränderliches OverlayFS Lowerdir gemountet.',
            tone: 'warn',
            delay: 30,
          },
        ]);
        return;
      }

      case 'download': {
        if (!args[0]) {
          await streamLines([{ text: 'Verwendung: download <dateipfad>', tone: 'stderr', delay: 20 }]);
          return;
        }
        const target = normalizePath(cb.cwd, args[0]);
        const node = cb.fs[target];
        if (!node || node.type !== 'file') {
          await streamLines([{ text: `download: '${target}' ist keine herunterladbare Datei`, tone: 'stderr', delay: 25 }]);
          return;
        }
        cb.triggerDownload(node);
        cb.emitLog('vm-agent', 'AUDIT', `File download triggered via console: ${target} (${node.size} B)`);
        await streamLines([{ text: `Browser-Download gestartet: ${target} (${node.size} Bytes)`, tone: 'success', delay: 30 }]);
        return;
      }

      case 'mount': {
        await streamLines([
          {
            text: 'overlay on / type overlay (rw,relatime,lowerdir=/var/lib/minivm/rootfs.ro,upperdir=/var/lib/minivm/upper,workdir=/var/lib/minivm/work)',
            tone: 'success',
            delay: 25,
          },
          {
            text: '/var/lib/minivm/rootfs.ro/usr/bin on /usr/bin type squashfs (ro,nosuid,nodev,relatime)',
            tone: 'warn',
            delay: 20,
          },
          {
            text: '/var/lib/minivm/rootfs.ro/bin on /bin type squashfs (ro,nosuid,nodev,relatime)',
            tone: 'warn',
            delay: 20,
          },
          {
            text: 'tmpfs on /tmp type tmpfs (rw,nosuid,nodev,size=256m)',
            delay: 20,
          },
        ]);
        return;
      }

      case 'df': {
        await streamLines([
          { text: 'Filesystem                  Size  Used Avail Use% Mounted on', tone: 'system', delay: 20 },
          { text: 'overlay-upperdir            512M   43M  469M   9% /workspace', delay: 20 },
          { text: '/dev/loop0 (squashfs-ro)    380M  380M    0B 100% /usr/bin (ro)', tone: 'warn', delay: 20 },
          { text: 'tmpfs                       256M  1.2M  255M   1% /tmp', delay: 20 },
        ]);
        return;
      }

      case 'ps': {
        await streamLines([
          { text: 'USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND', tone: 'system', delay: 20 },
          { text: 'root           1  0.0  0.4  22480  9120 ?        Ss   17:20   0:01 /sbin/init (overlayfs-boot)', delay: 18 },
          { text: 'root         412  0.3  1.2 148290 24500 ?        Ssl  17:20   0:04 /usr/bin/node /opt/vm-agent/server.mjs', delay: 18 },
          { text: 'root         984  0.0  0.3  15420  6280 ?        Ss   17:21   0:00 sshd: /usr/sbin/sshd -D', delay: 18 },
          { text: `${cb.activeUser.padEnd(11, ' ')} 1204  0.1  0.2  10240  4100 pts/0    Ss   17:27   0:00 -bash`, delay: 18 },
        ]);
        return;
      }

      case 'ssh-keygen': {
        await streamLines([
          { text: 'Aktive Keys in /etc/ssh/authorized_keys:', tone: 'system', delay: 20 },
          ...cb.sshKeys
            .filter((k) => k.status === 'Aktiv')
            .map((k) => ({
              text: `256 ${k.fingerprint} ${k.assignedUser} (${k.algorithm}) — ${k.label}`,
              delay: 20,
            })),
        ]);
        return;
      }

      case 'ping': {
        const host = args[0] || '1.1.1.1';
        await streamLines([{ text: `PING ${host} (${host}) 56(84) bytes of data.`, tone: 'system', delay: 40 }]);
        for (let seq = 1; seq <= 5; seq++) {
          if (cancelled) return;
          await wait(550);
          if (cancelled) return;
          const rtt = (8.4 + Math.random() * 4.2).toFixed(2);
          cb.onOutput(`64 bytes from ${host}: icmp_seq=${seq} ttl=58 time=${rtt} ms`, 'stdout');
        }
        await streamLines([
          { text: `--- ${host} ping statistics ---`, tone: 'system', delay: 50 },
          { text: '5 packets transmitted, 5 received, 0% packet loss', tone: 'success', delay: 20 },
        ]);
        return;
      }

      case 'tail': {
        const isFollow = args.includes('-f');
        const logLines = cb.logs.slice(-6).map((l) => ({
          text: `[${l.timestamp}] ${l.severity.padEnd(5)} ${l.source}: ${l.message}`,
          tone: (l.severity === 'ERROR' ? 'stderr' : l.severity === 'WARN' ? 'warn' : 'stdout') as
            | 'stderr'
            | 'warn'
            | 'stdout',
          delay: 30,
        }));
        await streamLines(logLines);
        if (isFollow) {
          await streamLines([{ text: '--- Live-Stream aktiv (Ctrl+C zum Beenden) ---', tone: 'system', delay: 50 }]);
          let tick = 0;
          while (!cancelled && tick < 8) {
            await wait(1400);
            if (cancelled) return;
            tick++;
            cb.onOutput(
              `[${formatTimestampNow()}] INFO  vm-agent: heartbeat ok · overlayfs upperdir integrity verified (#${tick})`,
              'stdout'
            );
          }
        }
        return;
      }

      case 'dmesg':
      case 'journalctl': {
        await streamLines(
          cb.logs.slice(-8).map((l) => ({
            text: `${l.timestamp} aethervm ${l.source}[${l.pid}]: [${l.severity}] ${l.message}`,
            tone: (l.severity === 'ERROR' ? 'stderr' : l.severity === 'WARN' ? 'warn' : 'stdout') as
              | 'stderr'
              | 'warn'
              | 'stdout',
            delay: 20,
          }))
        );
        return;
      }

      default: {
        // Check if user tried to execute a script in /workspace
        const possibleScript = normalizePath(cb.cwd, cmd);
        if (cb.fs[possibleScript]?.type === 'file') {
          await streamLines([
            { text: `Ausführung von ${possibleScript} (OverlayFS Sandbox)...`, tone: 'system', delay: 40 },
            { text: 'Checking OverlayFS mount...', delay: 120 },
            {
              text: 'overlay on / type overlay (lowerdir=/var/lib/minivm/rootfs.ro, upperdir=/var/lib/minivm/upper)',
              tone: 'success',
              delay: 120,
            },
            { text: 'Exit code 0', tone: 'success', delay: 40 },
          ]);
          return;
        }
        await streamLines([
          {
            text: `bash: ${cmd}: Befehl nicht gefunden. Tipp: 'help' zeigt alle verfügbaren Befehle.`,
            tone: 'stderr',
            delay: 25,
          },
        ]);
      }
    }
  };

  return { done: run(), handle };
}
