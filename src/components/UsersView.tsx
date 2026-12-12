import React, { useState } from 'react';
import {
  Lock,
  Plus,
  Terminal,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  FsNode,
  LogSeverity,
  LogSource,
  SshKeyEntry,
  UserRole,
  VmConnectionConfig,
  VmUser,
} from '../types/vm';
import { formatTimestampNow } from '../services/overlayFsSandbox';

interface UsersViewProps {
  connectionConfig: VmConnectionConfig;
  setConnectionConfig: React.Dispatch<React.SetStateAction<VmConnectionConfig>>;
  users: VmUser[];
  setUsers: React.Dispatch<React.SetStateAction<VmUser[]>>;
  sshKeys: SshKeyEntry[];
  setFs: React.Dispatch<React.SetStateAction<Record<string, FsNode>>>;
  emitLog: (source: LogSource, severity: LogSeverity, message: string, pid?: number) => void;
  onSwitchToTerminal: () => void;
}

export const UsersView: React.FC<UsersViewProps> = ({
  connectionConfig,
  setConnectionConfig,
  users,
  setUsers,
  sshKeys,
  setFs,
  emitLog,
  onSwitchToTerminal,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<UserRole>('Operator');
  const [shell, setShell] = useState<VmUser['shell']>('/bin/bash');
  const [error, setError] = useState<string | null>(null);

  const syncPasswdFile = (updatedUsers: VmUser[]) => {
    const content = updatedUsers
      .map((u) => `${u.username}:x:${u.uid}:${u.gid}:${u.role}:${u.homeDir}:${u.shell}`)
      .join('\n');
    setFs((prev) => {
      if (!prev['/etc/passwd']) return prev;
      return {
        ...prev,
        '/etc/passwd': {
          ...prev['/etc/passwd'],
          content,
          size: content.length,
          modifiedAt: '2026-12-11 ' + formatTimestampNow().slice(0, 5),
        },
      };
    });
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanName = username.trim().toLowerCase();

    if (!/^[a-z_][a-z0-9_-]{1,30}$/.test(cleanName)) {
      setError('Ungültiger Linux-Benutzername (Kleinbuchstaben, Ziffern, _ oder -).');
      return;
    }

    if (users.some((u) => u.username === cleanName)) {
      setError(`Benutzer '${cleanName}' existiert bereits.`);
      return;
    }

    const nextUid = Math.max(999, ...users.map((u) => u.uid)) + 1;
    const newUser: VmUser = {
      id: `usr-${Date.now()}`,
      username: cleanName,
      uid: nextUid,
      gid: nextUid,
      role,
      shell,
      homeDir: `/home/${cleanName}`,
      status: 'Aktiv',
      lastLogin: 'Noch nie',
      canWriteWorkspace: role !== 'Auditor',
    };

    const updated = [...users, newUser];
    setUsers(updated);
    syncPasswdFile(updated);

    setFs((prev) => ({
      ...prev,
      [`/home/${cleanName}`]: {
        name: cleanName,
        path: `/home/${cleanName}`,
        type: 'dir',
        layer: 'upperdir-rw',
        permissions: 'drwxr-xr-x',
        owner: cleanName,
        group: cleanName,
        size: 4096,
        modifiedAt: '2026-12-11 ' + formatTimestampNow().slice(0, 5),
      },
    }));

    if (connectionConfig.mode === 'live' && connectionConfig.apiUrl) {
      try {
        await fetch(`${connectionConfig.apiUrl.replace(/\/$/, '')}/api/users`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(connectionConfig.authToken ? { Authorization: `Bearer ${connectionConfig.authToken}` } : {}),
          },
          body: JSON.stringify(newUser),
        });
      } catch {
        emitLog('vm-agent', 'WARN', `Live API user creation failed for ${cleanName}`);
      }
    }

    emitLog('auditd', 'AUDIT', `Created VM user '${cleanName}' (uid=${nextUid}, role=${role})`);
    setUsername('');
    setShowForm(false);
  };

  const toggleLock = (user: VmUser) => {
    if (user.username === 'vmadmin') return;
    const nextStatus = user.status === 'Aktiv' ? 'Gesperrt' : 'Aktiv';
    const updated = users.map((u) => (u.id === user.id ? { ...u, status: nextStatus as VmUser['status'] } : u));
    setUsers(updated);
    syncPasswdFile(updated);
    emitLog('auditd', nextStatus === 'Gesperrt' ? 'WARN' : 'AUDIT', `User '${user.username}' status changed to ${nextStatus}`);
  };

  const updateRole = (user: VmUser, nextRole: UserRole) => {
    const updated = users.map((u) =>
      u.id === user.id ? { ...u, role: nextRole, canWriteWorkspace: nextRole !== 'Auditor' } : u
    );
    setUsers(updated);
    syncPasswdFile(updated);
    emitLog('auditd', 'AUDIT', `Updated role for '${user.username}' to ${nextRole}`);
  };

  const deleteUser = (user: VmUser) => {
    if (user.username === 'vmadmin') return;
    const updated = users.filter((u) => u.id !== user.id);
    setUsers(updated);
    syncPasswdFile(updated);
    if (connectionConfig.activeUser === user.username) {
      setConnectionConfig((prev) => ({ ...prev, activeUser: 'vmadmin' }));
    }
    emitLog('auditd', 'AUDIT', `Deleted VM user '${user.username}' (uid=${user.uid})`);
  };

  const impersonateInTerminal = (user: VmUser) => {
    if (user.status === 'Gesperrt') return;
    setConnectionConfig((prev) => ({ ...prev, activeUser: user.username }));
    emitLog('vm-agent', 'INFO', `Terminal session switched active user to '${user.username}'`);
    onSwitchToTerminal();
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            Benutzerverwaltung &amp; Rollen
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {users.length} VM-Konten · Synchronisiert mit{' '}
            <span className="font-mono text-cyan-300">/etc/passwd</span> im Upperdir
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-1.5 rounded-md bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap shrink-0"
        >
          <UserPlus className="h-3.5 w-3.5" />
          <span>Benutzer anlegen</span>
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreateUser}
          className="rounded-lg border border-cyan-500/30 bg-[#0B101B] p-5"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Linux Benutzername
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="z. B. ops-team"
                className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Rolle</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="Administrator">Administrator (Vollzugriff Upperdir)</option>
                <option value="Operator">Operator (Workspace RW)</option>
                <option value="Auditor">Auditor (Nur Lesen)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Login-Shell</label>
              <select
                value={shell}
                onChange={(e) => setShell(e.target.value as VmUser['shell'])}
                className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                <option value="/bin/bash">/bin/bash</option>
                <option value="/bin/sh">/bin/sh</option>
                <option value="/usr/sbin/nologin">/usr/sbin/nologin</option>
              </select>
            </div>
          </div>

          {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md border border-slate-800 px-3.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-md bg-cyan-400 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Erstellen</span>
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0B101B]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0F1623] text-slate-400">
                <th className="px-4 py-3 font-medium">Benutzer</th>
                <th className="px-4 py-3 font-medium">UID / Shell</th>
                <th className="px-4 py-3 font-medium">Rolle</th>
                <th className="px-4 py-3 font-medium">SSH Keys</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {users.map((user) => {
                const keyCount = sshKeys.filter(
                  (k) => k.assignedUser === user.username && k.status === 'Aktiv'
                ).length;
                const isActiveConsoleUser = connectionConfig.activeUser === user.username;
                return (
                  <tr key={user.id} className="hover:bg-slate-800/35">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <UserCheck className="h-4 w-4 text-cyan-400 shrink-0" />
                        <div>
                          <p className="font-mono font-semibold text-slate-100">
                            {user.username}
                            {isActiveConsoleUser && (
                              <span className="ml-2 font-sans text-[11px] font-normal text-cyan-300">
                                (Aktiv im Terminal)
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">{user.homeDir}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">
                      <p>uid={user.uid}</p>
                      <p className="text-[11px] text-slate-500">{user.shell}</p>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={user.role}
                        disabled={user.username === 'vmadmin'}
                        onChange={(e) => updateRole(user, e.target.value as UserRole)}
                        aria-label={`Rolle für ${user.username}`}
                        className="rounded border border-slate-800 bg-[#06090F] px-2 py-1 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none disabled:opacity-60"
                      >
                        <option value="Administrator">Administrator</option>
                        <option value="Operator">Operator</option>
                        <option value="Auditor">Auditor</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">{keyCount} aktiv</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          user.status === 'Aktiv' ? 'text-emerald-300' : 'text-rose-400'
                        }`}
                      >
                        {user.status === 'Aktiv' ? (
                          <Unlock className="h-3.5 w-3.5" />
                        ) : (
                          <Lock className="h-3.5 w-3.5" />
                        )}
                        <span>{user.status}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={user.status === 'Gesperrt'}
                          onClick={() => impersonateInTerminal(user)}
                          className="flex items-center gap-1 rounded border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
                        >
                          <Terminal className="h-3 w-3" />
                          <span>Im Terminal nutzen</span>
                        </button>
                        {user.username !== 'vmadmin' && (
                          <>
                            <button
                              type="button"
                              onClick={() => toggleLock(user)}
                              className="rounded border border-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:border-amber-400/40 hover:text-amber-200 whitespace-nowrap"
                            >
                              {user.status === 'Aktiv' ? 'Sperren' : 'Entsperren'}
                            </button>
                            <button
                              type="button"
                              title="Benutzer löschen"
                              onClick={() => deleteUser(user)}
                              className="rounded border border-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
