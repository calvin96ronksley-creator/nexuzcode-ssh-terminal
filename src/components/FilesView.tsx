import React, { useMemo, useState } from 'react';
import {
  ChevronRight,
  Download,
  Eye,
  FileCode2,
  Folder,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Unlock,
} from 'lucide-react';
import { FsNode, LogSeverity, LogSource, VmConnectionConfig } from '../types/vm';
import { formatTimestampNow, getChildNodes, isReadOnlyPath } from '../services/overlayFsSandbox';

interface FilesViewProps {
  connectionConfig: VmConnectionConfig;
  fs: Record<string, FsNode>;
  setFs: React.Dispatch<React.SetStateAction<Record<string, FsNode>>>;
  emitLog: (source: LogSource, severity: LogSeverity, message: string, pid?: number) => void;
  onDownloadNode: (node: FsNode) => void;
  onDownloadLivePath: (path: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const FilesView: React.FC<FilesViewProps> = ({
  connectionConfig,
  fs,
  setFs,
  emitLog,
  onDownloadNode,
  onDownloadLivePath,
}) => {
  const [currentDir, setCurrentDir] = useState<string>('/workspace');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [layerFilter, setLayerFilter] = useState<'all' | 'lowerdir-ro' | 'upperdir-rw'>('all');
  const [selectedNode, setSelectedNode] = useState<FsNode | null>(
    () => fs['/workspace/deploy-config.json'] ?? null
  );
  const [newFileName, setNewFileName] = useState<string>('');
  const [newFileContent, setNewFileContent] = useState<string>('');
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const breadcrumbs = useMemo(() => {
    if (currentDir === '/') return [{ label: '/', path: '/' }];
    const parts = currentDir.split('/').filter(Boolean);
    return [
      { label: '/', path: '/' },
      ...parts.map((part, idx) => ({
        label: part,
        path: '/' + parts.slice(0, idx + 1).join('/'),
      })),
    ];
  }, [currentDir]);

  const childNodes = useMemo(() => {
    const base = searchQuery.trim()
      ? Object.values(fs).filter((n) => n.path !== '/' && n.path.toLowerCase().includes(searchQuery.toLowerCase()))
      : getChildNodes(fs, currentDir);

    return base.filter((node) => {
      if (layerFilter === 'all') return true;
      return node.layer === layerFilter;
    });
  }, [fs, currentDir, searchQuery, layerFilter]);

  const currentDirIsRo = isReadOnlyPath(currentDir);

  const handleCreateFile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newFileName.trim().replace(/^\/+/, '');
    if (!cleanName) return;
    const targetPath = currentDir === '/' ? `/${cleanName}` : `${currentDir}/${cleanName}`;

    if (isReadOnlyPath(targetPath)) {
      setFeedback({
        tone: 'error',
        text: `EROFS: '${targetPath}' liegt im Read-Only OverlayFS Lowerdir und kann nicht verändert werden.`,
      });
      emitLog('auditd', 'WARN', `Blocked file creation on read-only path ${targetPath}`);
      return;
    }

    const created: FsNode = {
      name: cleanName,
      path: targetPath,
      type: 'file',
      layer: 'upperdir-rw',
      permissions: '-rw-r--r--',
      owner: connectionConfig.activeUser,
      group: connectionConfig.activeUser,
      size: newFileContent.length,
      modifiedAt: '2026-12-11 ' + formatTimestampNow().slice(0, 5),
      content: newFileContent,
    };

    setFs((prev) => ({ ...prev, [targetPath]: created }));
    setSelectedNode(created);
    setNewFileName('');
    setNewFileContent('');
    setShowCreateForm(false);
    setFeedback({ tone: 'success', text: `Datei erstellt im Upperdir: ${targetPath}` });
    emitLog('vm-agent', 'INFO', `Created file ${targetPath} (${created.size} B)`);
  };

  const handleDeleteNode = (node: FsNode) => {
    if (isReadOnlyPath(node.path) || node.layer === 'lowerdir-ro') {
      setFeedback({
        tone: 'error',
        text: `Schreibschutz aktiv: '${node.path}' ist Teil des unveränderlichen SquashFS/OverlayFS Lowerdir.`,
      });
      emitLog('auditd', 'ERROR', `Blocked deletion attempt on Read-Only binary ${node.path}`);
      return;
    }
    setFs((prev) => {
      const next = { ...prev };
      delete next[node.path];
      return next;
    });
    if (selectedNode?.path === node.path) setSelectedNode(null);
    setFeedback({ tone: 'success', text: `Datei aus Upperdir entfernt: ${node.path}` });
    emitLog('vm-agent', 'AUDIT', `Deleted ${node.path} from upperdir`);
  };

  const triggerNodeDownload = (node: FsNode) => {
    if (connectionConfig.mode === 'live') {
      onDownloadLivePath(node.path);
    } else {
      onDownloadNode(node);
    }
    emitLog('vm-agent', 'AUDIT', `Downloaded ${node.path} via File Browser`);
  };

  return (
    <div className="flex h-full flex-col gap-5">
      {/* OverlayFS Layer Architecture Strip */}
      <div className="grid grid-cols-1 gap-4 border-b border-slate-800/80 pb-5 md:grid-cols-3">
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>OverlayFS Lowerdir (Binaries)</span>
            <Lock className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <p className="mt-1.5 font-mono text-sm font-semibold text-slate-100">/bin · /sbin · /usr/bin · /lib</p>
          <p className="mt-1 text-xs text-slate-400">Read-Only SquashFS Mount · Manipulationsschutz (EROFS)</p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>OverlayFS Upperdir (Workspace)</span>
            <Unlock className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-1.5 font-mono text-sm font-semibold text-slate-100">/workspace · /home · /var/log</p>
          <p className="mt-1 text-xs text-slate-400">Beschreibbarer Layer · 42.8 MB / 512.0 MB genutzt</p>
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Aktives Arbeitsverzeichnis</span>
            <span className="font-mono text-cyan-400">{currentDirIsRo ? 'RO' : 'RW'}</span>
          </div>
          <p className="mt-1.5 truncate font-mono text-sm font-semibold text-cyan-300">{currentDir}</p>
          <p className="mt-1 text-xs text-slate-400">
            {currentDirIsRo ? 'Nur Lesen & Download möglich' : 'Lesen, Schreiben & Download aktiv'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs ${
            feedback.tone === 'error'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.tone === 'error' && <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-white"
          >
            Schließen
          </button>
        </div>
      )}

      {/* Toolbar: Breadcrumbs, Quick Jump, Filter, Search, Create */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-xs">
          {breadcrumbs.map((bc, i) => (
            <React.Fragment key={bc.path}>
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-600" />}
              <button
                type="button"
                onClick={() => {
                  setCurrentDir(bc.path);
                  setSearchQuery('');
                }}
                className={`rounded px-2 py-1 transition-colors ${
                  currentDir === bc.path
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                {bc.label}
              </button>
            </React.Fragment>
          ))}
          <span className="mx-2 text-slate-700">|</span>
          {['/workspace', '/usr/bin', '/var/log', '/etc/ssh'].map((shortcut) => (
            <button
              key={shortcut}
              type="button"
              onClick={() => {
                setCurrentDir(shortcut);
                setSearchQuery('');
              }}
              className={`rounded border px-2 py-1 text-[11px] transition-colors whitespace-nowrap shrink-0 ${
                currentDir === shortcut
                  ? 'border-cyan-400/50 bg-cyan-500/10 text-cyan-200'
                  : 'border-slate-800 bg-[#0B101B] text-slate-400 hover:border-slate-700 hover:text-slate-200'
              }`}
            >
              {shortcut}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-slate-800 bg-[#0B101B] p-0.5 text-xs">
            {[
              { id: 'all', label: 'Alle' },
              { id: 'lowerdir-ro', label: 'Read-Only' },
              { id: 'upperdir-rw', label: 'Beschreibbar' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLayerFilter(tab.id as typeof layerFilter)}
                className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
                  layerFilter === tab.id
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center rounded-md border border-slate-800 bg-[#0B101B] px-2.5 py-1.5 focus-within:border-cyan-400/60">
            <Search className="mr-2 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pfad filtern…"
              className="w-36 bg-transparent text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Neue Datei</span>
          </button>
        </div>
      </div>

      {/* Inline Create File Panel */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateFile}
          className="grid grid-cols-1 gap-3 rounded-lg border border-cyan-500/30 bg-[#0B101B] p-4 md:grid-cols-12"
        >
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs text-slate-400">Dateiname in {currentDir}</label>
            <input
              type="text"
              required
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="z. B. service-notes.txt"
              className="w-full rounded border border-slate-800 bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <div className="md:col-span-6">
            <label className="mb-1 block text-xs text-slate-400">Inhalt</label>
            <input
              type="text"
              value={newFileContent}
              onChange={(e) => setNewFileContent(e.target.value)}
              placeholder="Konfiguration oder Skript-Inhalt…"
              className="w-full rounded border border-slate-800 bg-[#06090F] px-3 py-1.5 font-mono text-xs text-slate-100 focus:border-cyan-400 focus:outline-none"
            />
          </div>
          <div className="flex items-end gap-2 md:col-span-2">
            <button
              type="submit"
              className="w-full rounded bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap"
            >
              Speichern
            </button>
          </div>
        </form>
      )}

      {/* Main Split: File Table + Preview Drawer */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0B101B] lg:col-span-8">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800/90 bg-[#0F1623] text-slate-400">
                  <th className="px-4 py-2.5 font-medium">Name</th>
                  <th className="px-4 py-2.5 font-medium">OverlayFS Layer</th>
                  <th className="px-4 py-2.5 font-medium">Rechte</th>
                  <th className="px-4 py-2.5 font-medium text-right">Größe</th>
                  <th className="px-4 py-2.5 font-medium text-right">Aktionen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {childNodes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                      Keine Dateien in diesem Verzeichnis oder Filter gefunden.
                    </td>
                  </tr>
                ) : (
                  childNodes.map((node) => {
                    const isRo = node.layer === 'lowerdir-ro' || node.layer === 'merged-ro';
                    const isSelected = selectedNode?.path === node.path;
                    return (
                      <tr
                        key={node.path}
                        className={`transition-colors ${
                          isSelected ? 'bg-cyan-500/[0.07]' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (node.type === 'dir') {
                                setCurrentDir(node.path);
                                setSearchQuery('');
                              } else {
                                setSelectedNode(node);
                              }
                            }}
                            className="flex items-center gap-2.5 text-left font-mono text-slate-100 hover:text-cyan-300"
                          >
                            {node.type === 'dir' ? (
                              <Folder className="h-4 w-4 text-cyan-400 shrink-0" />
                            ) : (
                              <FileCode2 className="h-4 w-4 text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{searchQuery ? node.path : node.name}</span>
                          </button>
                        </td>
                        <td className="px-4 py-2.5 font-mono">
                          <span
                            className={`inline-flex items-center gap-1.5 ${
                              isRo ? 'text-amber-300' : 'text-emerald-300'
                            }`}
                          >
                            {isRo ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                            <span>{isRo ? 'RO · lowerdir' : 'RW · upperdir'}</span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-400">{node.permissions}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-slate-300">
                          {node.type === 'dir' ? '—' : formatBytes(node.size)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {node.type === 'file' && (
                              <>
                                <button
                                  type="button"
                                  title="Vorschau"
                                  onClick={() => setSelectedNode(node)}
                                  className="rounded border border-slate-800 p-1.5 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Datei herunterladen"
                                  onClick={() => triggerNodeDownload(node)}
                                  className="rounded border border-cyan-500/30 bg-cyan-500/10 p-1.5 text-cyan-300 hover:bg-cyan-500/20"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              title={isRo ? 'Read-Only geschützt' : 'Datei löschen'}
                              onClick={() => handleDeleteNode(node)}
                              className={`rounded border p-1.5 transition-colors ${
                                isRo
                                  ? 'border-slate-800/60 text-slate-600 hover:border-rose-500/40 hover:text-rose-400'
                                  : 'border-slate-800 text-slate-400 hover:border-rose-500/40 hover:text-rose-300'
                              }`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* File Inspector & Download Panel */}
        <div className="flex flex-col overflow-hidden rounded-lg border border-slate-800 bg-[#0B101B] lg:col-span-4">
          {selectedNode ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-800 bg-[#0F1623] px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-semibold text-slate-100">
                    {selectedNode.path}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                    {selectedNode.permissions} · {selectedNode.owner}:{selectedNode.group} ·{' '}
                    {formatBytes(selectedNode.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => triggerNodeDownload(selectedNode)}
                  className="ml-2 flex items-center gap-1.5 rounded-md bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-300 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
              </div>
              <pre className="console-scroll flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                {selectedNode.content || '(Leere Datei)'}
              </pre>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
              <FileCode2 className="mb-2 h-8 w-8 text-slate-700" />
              <p>Wähle eine Datei aus der Liste aus, um den Inhalt anzuzeigen oder herunterzuladen.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
