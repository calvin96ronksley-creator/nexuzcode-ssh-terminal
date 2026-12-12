export type WorkspaceView = 'terminal' | 'files' | 'ssh-keys' | 'logs' | 'users' | 'backend-setup';

export type ConnectionMode = 'sandbox' | 'live';

export type ConnectionState = 'connected' | 'connecting' | 'disconnected' | 'error';

export interface VmConnectionConfig {
  mode: ConnectionMode;
  wsUrl: string;
  apiUrl: string;
  authToken: string;
  vmName: string;
  activeUser: string;
}

export type LineTone = 'stdout' | 'stderr' | 'command' | 'system' | 'success' | 'warn';

export interface TerminalLine {
  id: string;
  timestamp: string;
  tone: LineTone;
  text: string;
  prompt?: string;
}

export interface TerminalSession {
  id: string;
  title: string;
  cwd: string;
  lines: TerminalLine[];
  history: string[];
  isStreaming: boolean;
}

export type OverlayLayer = 'lowerdir-ro' | 'upperdir-rw' | 'merged-ro';

export interface FsNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  layer: OverlayLayer;
  permissions: string;
  owner: string;
  group: string;
  size: number;
  modifiedAt: string;
  content?: string;
}

export interface SshKeyEntry {
  id: string;
  label: string;
  algorithm: 'ssh-ed25519' | 'ssh-rsa' | 'ecdsa-sha2-nistp256';
  publicKey: string;
  fingerprint: string;
  assignedUser: string;
  createdAt: string;
  lastUsedAt: string | null;
  status: 'Aktiv' | 'Widerrufen';
}

export type LogSeverity = 'INFO' | 'WARN' | 'ERROR' | 'AUDIT';

export type LogSource = 'overlayfs' | 'sshd' | 'vm-agent' | 'systemd' | 'auditd';

export interface LogEntry {
  id: string;
  timestamp: string;
  source: LogSource;
  severity: LogSeverity;
  pid: number;
  message: string;
}

export type UserRole = 'Administrator' | 'Operator' | 'Auditor';

export interface VmUser {
  id: string;
  username: string;
  uid: number;
  gid: number;
  role: UserRole;
  shell: '/bin/bash' | '/bin/sh' | '/usr/sbin/nologin';
  homeDir: string;
  status: 'Aktiv' | 'Gesperrt';
  lastLogin: string;
  canWriteWorkspace: boolean;
}
