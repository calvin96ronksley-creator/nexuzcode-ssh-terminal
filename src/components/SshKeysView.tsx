import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { LogSeverity, LogSource, SshKeyEntry, VmConnectionConfig, VmUser } from '../types/vm';

interface SshKeysViewProps {
  connectionConfig: VmConnectionConfig;
  sshKeys: SshKeyEntry[];
  setSshKeys: React.Dispatch<React.SetStateAction<SshKeyEntry[]>>;
  users: VmUser[];
  emitLog: (source: LogSource, severity: LogSeverity, message: string, pid?: number) => void;
}

async function computeSshFingerprint(pubKey: string): Promise<string> {
  const parts = pubKey.trim().split(/\s+/);
  const keyBody = parts[1] || pubKey.trim();
  try {
    const raw = Uint8Array.from(atob(keyBody), (c) => c.charCodeAt(0));
    const hash = await crypto.subtle.digest('SHA-256', raw);
    const base64 = btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/=+$/, '');
    return `SHA256:${base64}`;
  } catch {
    const enc = new TextEncoder().encode(pubKey.trim());
    const hash = await crypto.subtle.digest('SHA-256', enc);
    const base64 = btoa(String.fromCharCode(...new Uint8Array(hash))).replace(/=+$/, '');
    return `SHA256:${base64}`;
  }
}

function formatDateTimeNow(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const SshKeysView: React.FC<SshKeysViewProps> = ({
  connectionConfig,
  sshKeys,
  setSshKeys,
  users,
  emitLog,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [label, setLabel] = useState('');
  const [assignedUser, setAssignedUser] = useState(users[0]?.username || 'vmadmin');
  const [publicKey, setPublicKey] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generatedPrivatePem, setGeneratedPrivatePem] = useState<string | null>(null);

  const handleAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedKey = publicKey.trim();

    let algo: SshKeyEntry['algorithm'] | null = null;
    if (trimmedKey.startsWith('ssh-ed25519 ')) algo = 'ssh-ed25519';
    else if (trimmedKey.startsWith('ssh-rsa ')) algo = 'ssh-rsa';
    else if (trimmedKey.startsWith('ecdsa-sha2-nistp256 ')) algo = 'ecdsa-sha2-nistp256';

    if (!algo || trimmedKey.split(/\s+/).length < 2) {
      setErrorMsg(
        'Ungültiges Public-Key-Format. Erwartet: ssh-ed25519, ecdsa-sha2-nistp256 oder ssh-rsa.'
      );
      return;
    }

    const fingerprint = await computeSshFingerprint(trimmedKey);
    const entry: SshKeyEntry = {
      id: `key-${Date.now()}`,
      label: label.trim() || `SSH Key (${assignedUser})`,
      algorithm: algo,
      publicKey: trimmedKey,
      fingerprint,
      assignedUser,
      createdAt: formatDateTimeNow(),
      lastUsedAt: null,
      status: 'Aktiv',
    };

    if (connectionConfig.mode === 'live' && connectionConfig.apiUrl) {
      try {
        await fetch(`${connectionConfig.apiUrl.replace(/\/$/, '')}/api/ssh-keys`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(connectionConfig.authToken ? { Authorization: `Bearer ${connectionConfig.authToken}` } : {}),
          },
          body: JSON.stringify(entry),
        });
      } catch {
        emitLog('sshd', 'WARN', `Live API sync failed for key ${fingerprint}, saved locally.`);
      }
    }

    setSshKeys((prev) => [entry, ...prev]);
    emitLog('sshd', 'AUDIT', `Added SSH key ${fingerprint} for user ${assignedUser} (${entry.label})`);
    setLabel('');
    setPublicKey('');
    setShowAddForm(false);
  };

  const handleGenerateKeypair = async () => {
    setErrorMsg(null);
    const kp = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const spki = await crypto.subtle.exportKey('spki', kp.publicKey);
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', kp.privateKey);

    const pubB64 = btoa(String.fromCharCode(...new Uint8Array(spki)));
    const privB64 = btoa(String.fromCharCode(...new Uint8Array(pkcs8)));
    const privPem = `-----BEGIN PRIVATE KEY-----\n${privB64.match(/.{1,64}/g)?.join('\n')}\n-----END PRIVATE KEY-----\n`;

    const formattedPub = `ecdsa-sha2-nistp256 ${pubB64} ${assignedUser}@aethervm`;
    setPublicKey(formattedPub);
    setLabel((prev) => prev || `WebCrypto ECDSA P-256 (${assignedUser})`);
    setGeneratedPrivatePem(privPem);
    setShowAddForm(true);
    emitLog('sshd', 'INFO', `Generated new ECDSA P-256 keypair in browser WebCrypto`);
  };

  const downloadPrivateKey = () => {
    if (!generatedPrivatePem) return;
    const blob = new Blob([generatedPrivatePem], { type: 'application/x-pem-file' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `id_ecdsa_${assignedUser}.pem`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleKeyStatus = (entry: SshKeyEntry) => {
    const nextStatus = entry.status === 'Aktiv' ? 'Widerrufen' : 'Aktiv';
    setSshKeys((prev) =>
      prev.map((k) => (k.id === entry.id ? { ...k, status: nextStatus } : k))
    );
    emitLog(
      'sshd',
      nextStatus === 'Widerrufen' ? 'WARN' : 'AUDIT',
      `SSH key ${entry.fingerprint} (${entry.label}) set to ${nextStatus}`
    );
  };

  const deleteKey = async (entry: SshKeyEntry) => {
    if (connectionConfig.mode === 'live' && connectionConfig.apiUrl) {
      try {
        await fetch(`${connectionConfig.apiUrl.replace(/\/$/, '')}/api/ssh-keys/${entry.id}`, {
          method: 'DELETE',
          headers: connectionConfig.authToken
            ? { Authorization: `Bearer ${connectionConfig.authToken}` }
            : {},
        });
      } catch {
        emitLog('sshd', 'WARN', `Live API delete failed for ${entry.id}`);
      }
    }
    setSshKeys((prev) => prev.filter((k) => k.id !== entry.id));
    emitLog('sshd', 'AUDIT', `Removed SSH key ${entry.fingerprint} from authorized_keys`);
  };

  const copyKey = (entry: SshKeyEntry) => {
    navigator.clipboard.writeText(entry.publicKey);
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const activeCount = sshKeys.filter((k) => k.status === 'Aktiv').length;

  return (
    <div className="flex flex-col gap-5">
      {/* Header Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-100">
            SSH-Key-Verwaltung &amp; Authorized Keys
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            {activeCount} aktive Schlüssel · Zielpfad{' '}
            <span className="font-mono text-cyan-300">/etc/ssh/authorized_keys</span> (Upperdir RW)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleGenerateKeypair}
            className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0B101B] px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
            <span>Keypair generieren</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-md bg-cyan-400 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Public Key hinzufügen</span>
          </button>
        </div>
      </div>

      {/* Add Key Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddKey}
          className="rounded-lg border border-cyan-500/30 bg-[#0B101B] p-5"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Bezeichnung / Gerät
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="z. B. MacBook Pro Admin"
                className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Zugewiesener VM-Benutzer
              </label>
              <select
                value={assignedUser}
                onChange={(e) => setAssignedUser(e.target.value)}
                className="w-full rounded-md border border-slate-800 bg-[#06090F] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.username}>
                    {u.username} ({u.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                OpenSSH Public Key
              </label>
              <textarea
                required
                rows={3}
                value={publicKey}
                onChange={(e) => setPublicKey(e.target.value)}
                placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI... user@host"
                className="w-full rounded-md border border-slate-800 bg-[#06090F] p-3 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>

          {generatedPrivatePem && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <span>
                Neuer Private Key im Browser erzeugt. Bitte sicher herunterladen (wird nicht auf dem Server gespeichert).
              </span>
              <button
                type="button"
                onClick={downloadPrivateKey}
                className="flex items-center gap-1.5 rounded bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-300 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Private Key (.pem) laden</span>
              </button>
            </div>
          )}

          {errorMsg && <p className="mt-3 text-xs text-rose-400">{errorMsg}</p>}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-md border border-slate-800 px-3.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              className="rounded-md bg-cyan-400 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-300"
            >
              Schlüssel autorisieren
            </button>
          </div>
        </form>
      )}

      {/* Keys Table */}
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0B101B]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0F1623] text-slate-400">
                <th className="px-4 py-3 font-medium">Bezeichnung</th>
                <th className="px-4 py-3 font-medium">Algorithmus &amp; Fingerprint</th>
                <th className="px-4 py-3 font-medium">Benutzer</th>
                <th className="px-4 py-3 font-medium">Letzte Nutzung</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Aktionen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sshKeys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Keine SSH-Keys hinterlegt. Füge oben einen Public Key hinzu.
                  </td>
                </tr>
              ) : (
                sshKeys.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-800/35">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <KeyRound className="h-4 w-4 text-cyan-400 shrink-0" />
                        <div>
                          <p className="font-medium text-slate-100">{entry.label}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            Erstellt {entry.createdAt}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <p className="text-slate-200">{entry.algorithm}</p>
                      <p className="max-w-[280px] truncate text-[11px] text-slate-400">
                        {entry.fingerprint}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-mono text-cyan-300">{entry.assignedUser}</td>
                    <td className="px-4 py-3 font-mono text-slate-400">
                      {entry.lastUsedAt ?? 'Noch nie'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          entry.status === 'Aktiv' ? 'text-emerald-300' : 'text-rose-400'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{entry.status}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          title="Public Key kopieren"
                          onClick={() => copyKey(entry)}
                          className="rounded border border-slate-800 p-1.5 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
                        >
                          {copiedId === entry.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleKeyStatus(entry)}
                          className="rounded border border-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:border-amber-400/40 hover:text-amber-200 whitespace-nowrap"
                        >
                          {entry.status === 'Aktiv' ? 'Sperren' : 'Aktivieren'}
                        </button>
                        <button
                          type="button"
                          title="Schlüssel entfernen"
                          onClick={() => deleteKey(entry)}
                          className="rounded border border-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
