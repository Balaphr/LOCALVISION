import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  FolderSync,
  Upload,
  Download,
  FolderPlus,
  Trash2,
  FileText,
  FileArchive,
  FileVideo,
  FileImage,
  FileCode,
  File as FileIcon,
  Folder,
  FolderOpen,
  RefreshCw,
  Save,
  Monitor,
  CheckCircle2,
  XCircle,
  X,
  RotateCcw,
  ChevronRight,
  Zap,
  ShieldCheck,
  Home,
} from 'lucide-react';
import type { DemoMachine, RemoteFileEntry } from '../types';
import { api } from '../lib/api';
import { apiUrl } from '../lib/basePath';
import { formatBytes, formatDeskId, formatRelativeTime } from '../lib/format';
import {
  extractDroppedItems,
  filesFromInput,
  isFileDragEvent,
  type DroppedFileItem,
} from '../lib/fileDrop';
import { formatSpeed, uploadFileSmart } from '../lib/chunkUpload';

interface FileTransferViewProps {
  demoMachines: DemoMachine[];
  localDeskId: string;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

interface TransferQueueItem {
  id: string;
  name: string;
  relativePath: string;
  targetDeskId: string;
  file?: File;
  size: number;
  loaded: number;
  percent: number;
  bytesPerSec: number;
  etaSec: number;
  dir: 'up' | 'down';
  status: 'queued' | 'uploading' | 'done' | 'error' | 'cancelled';
  error?: string;
  time: number;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso', 'dmg', 'apk', 'exe', 'msi', 'deb']);
const CODE_EXTS = new Set(['js', 'ts', 'tsx', 'jsx', 'py', 'json', 'css', 'html', 'sh', 'sql', 'yml', 'yaml', 'xml', 'conf', 'env']);
const TEXT_EXTS = new Set(['txt', 'md', 'log', 'csv', 'ini', 'cfg', 'js', 'ts', 'tsx', 'jsx', 'py', 'json', 'css', 'html', 'sh', 'sql', 'yml', 'yaml', 'xml', 'conf', 'env', 'gitignore']);

function getExt(name: string): string {
  const parts = name.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

const SmartFileIcon: React.FC<{ name: string; isDir: boolean }> = ({ name, isDir }) => {
  if (isDir) return <Folder className="w-4 h-4 text-amber-500 shrink-0" />;
  const ext = getExt(name);
  if (IMAGE_EXTS.has(ext)) return <FileImage className="w-4 h-4 text-pink-500 shrink-0" />;
  if (VIDEO_EXTS.has(ext)) return <FileVideo className="w-4 h-4 text-purple-500 shrink-0" />;
  if (ARCHIVE_EXTS.has(ext)) return <FileArchive className="w-4 h-4 text-orange-500 shrink-0" />;
  if (CODE_EXTS.has(ext)) return <FileCode className="w-4 h-4 text-sky-500 shrink-0" />;
  if (TEXT_EXTS.has(ext)) return <FileText className="w-4 h-4 text-slate-400 shrink-0" />;
  return <FileIcon className="w-4 h-4 text-emerald-500 shrink-0" />;
};

export const FileTransferView: React.FC<FileTransferViewProps> = ({
  demoMachines,
  localDeskId,
  onNotify,
}) => {
  const [selectedId, setSelectedId] = useState(demoMachines[0]?.id || '901442810');
  const [subpath, setSubpath] = useState('');
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [pageDragActive, setPageDragActive] = useState(false);
  const [newFolder, setNewFolder] = useState('');

  // Quick editor / image preview pane
  const [activeFile, setActiveFile] = useState<{ path: string; name: string; isImage: boolean } | null>(null);
  const [fileText, setFileText] = useState('');
  const [savingText, setSavingText] = useState(false);

  // Fast parallel chunked transfer queue
  const [transfers, setTransfers] = useState<TransferQueueItem[]>([]);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const dragDepthRef = useRef(0);
  const activeWorkersRef = useRef(0);
  const pendingRef = useRef<TransferQueueItem[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listRemoteFiles(selectedId, subpath);
      setRemoteFiles(res.files);
    } catch (err: any) {
      onNotify('Error loading files', err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedId, subpath, onNotify]);

  useEffect(() => {
    setActiveFile(null);
    loadFiles();
  }, [loadFiles]);

  // Process up to 2 uploads concurrently using chunked streaming (fast, never lags UI!)
  const pumpQueue = useCallback(() => {
    const MAX_CONCURRENT = 2;
    while (activeWorkersRef.current < MAX_CONCURRENT && pendingRef.current.length > 0) {
      const job = pendingRef.current.shift()!;
      if (!job.file) continue;
      activeWorkersRef.current++;

      const ctrl = new AbortController();
      controllersRef.current.set(job.id, ctrl);

      setTransfers((prev) =>
        prev.map((t) => (t.id === job.id ? { ...t, status: 'uploading', error: undefined } : t))
      );

      uploadFileSmart({
        deskId: job.targetDeskId,
        file: job.file,
        relativePath: job.relativePath,
        signal: ctrl.signal,
        onProgress: (info) => {
          setTransfers((prev) =>
            prev.map((t) =>
              t.id === job.id
                ? {
                    ...t,
                    loaded: info.loadedBytes,
                    percent: info.percent,
                    bytesPerSec: info.bytesPerSec,
                    etaSec: info.etaSec,
                  }
                : t
            )
          );
        },
      })
        .then(() => {
          setTransfers((prev) =>
            prev.map((t) =>
              t.id === job.id
                ? { ...t, status: 'done', percent: 100, loaded: t.size, etaSec: 0 }
                : t
            )
          );
          if (job.targetDeskId === selectedId) {
            loadFiles();
          }
        })
        .catch((err: any) => {
          const cancelled = ctrl.signal.aborted || /cancel/i.test(err?.message || '');
          setTransfers((prev) =>
            prev.map((t) =>
              t.id === job.id
                ? {
                    ...t,
                    status: cancelled ? 'cancelled' : 'error',
                    error: cancelled ? 'Cancelled' : err?.message || 'Upload failed',
                  }
                : t
            )
          );
          if (!cancelled) {
            onNotify('Transfer failed', `${job.name}: ${err?.message || 'Error'}`, 'error');
          }
        })
        .finally(() => {
          controllersRef.current.delete(job.id);
          activeWorkersRef.current--;
          pumpQueue();
        });
    }
  }, [loadFiles, onNotify, selectedId]);

  const enqueueItems = useCallback(
    (items: DroppedFileItem[]) => {
      if (!items || items.length === 0) return;
      const now = Date.now();
      const newJobs: TransferQueueItem[] = items.map((item, idx) => {
        const cleanRel = item.relativePath.replace(/^\/+/, '');
        const fullRel = subpath ? `${subpath}/${cleanRel}` : cleanRel;
        return {
          id: `${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          name: item.file.name,
          relativePath: fullRel,
          targetDeskId: selectedId,
          file: item.file,
          size: item.file.size,
          loaded: 0,
          percent: 0,
          bytesPerSec: 0,
          etaSec: 0,
          dir: 'up',
          status: 'queued',
          time: now,
        };
      });

      setTransfers((prev) => [...newJobs, ...prev].slice(0, 60));
      pendingRef.current.push(...newJobs);
      const totalBytes = newJobs.reduce((a, b) => a + b.size, 0);
      onNotify(
        `Transferring ${newJobs.length} file${newJobs.length > 1 ? 's' : ''}`,
        `${formatBytes(totalBytes)} → ${formatDeskId(selectedId)} (all types allowed)`,
        'info'
      );
      pumpQueue();
    },
    [onNotify, pumpQueue, selectedId, subpath]
  );

  const handleCancelJob = (id: string) => {
    const ctrl = controllersRef.current.get(id);
    if (ctrl) {
      ctrl.abort();
    } else {
      pendingRef.current = pendingRef.current.filter((j) => j.id !== id);
      setTransfers((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: 'cancelled', error: 'Cancelled' } : t))
      );
    }
  };

  const handleRetryJob = (item: TransferQueueItem) => {
    if (!item.file) return;
    const reset: TransferQueueItem = {
      ...item,
      status: 'queued',
      loaded: 0,
      percent: 0,
      bytesPerSec: 0,
      etaSec: 0,
      error: undefined,
    };
    setTransfers((prev) => prev.map((t) => (t.id === item.id ? reset : t)));
    pendingRef.current.push(reset);
    pumpQueue();
  };

  // Full-panel drag & drop handlers (supports dropping anywhere on this page!)
  const handleDragEnter = (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    dragDepthRef.current++;
    setPageDragActive(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setPageDragActive(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    if (!isFileDragEvent(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setPageDragActive(false);
    const items = await extractDroppedItems(e.dataTransfer);
    enqueueItems(items);
  };

  const handleOpenEntry = async (entry: RemoteFileEntry) => {
    const entryPath = entry.path || (subpath ? `${subpath}/${entry.name}` : entry.name);
    if (entry.isDir) {
      setSubpath(entryPath);
      return;
    }
    const ext = getExt(entry.name);
    if (IMAGE_EXTS.has(ext) && entry.size <= 15 * 1024 * 1024) {
      setActiveFile({ path: entryPath, name: entry.name, isImage: true });
      return;
    }
    if (entry.size > 1024 * 1024 || (ext && !TEXT_EXTS.has(ext))) {
      onNotify(
        'Binary / large file',
        `Click the Download icon to save "${entry.name}" (${formatBytes(entry.size)}) to your computer.`,
        'info'
      );
      return;
    }
    try {
      const res = await api.readRemoteFile(selectedId, entryPath);
      setActiveFile({ path: entryPath, name: res.name, isImage: false });
      setFileText(res.content);
    } catch (err: any) {
      onNotify('Cannot preview file', err.message, 'warning');
    }
  };

  const handleSaveText = async () => {
    if (!activeFile || activeFile.isImage) return;
    setSavingText(true);
    try {
      await api.writeRemoteFile(selectedId, activeFile.path, fileText);
      await loadFiles();
      onNotify('File saved on remote desk', activeFile.name, 'success');
    } catch (err: any) {
      onNotify('Save error', err.message, 'error');
    } finally {
      setSavingText(false);
    }
  };

  const handleMkdir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolder.trim()) return;
    const rel = subpath ? `${subpath}/${newFolder.trim()}` : newFolder.trim();
    try {
      await api.mkdirRemote(selectedId, rel);
      setNewFolder('');
      loadFiles();
    } catch (err: any) {
      onNotify('Folder error', err.message, 'error');
    }
  };

  const handleDelete = async (entry: RemoteFileEntry) => {
    const rel = entry.path || (subpath ? `${subpath}/${entry.name}` : entry.name);
    try {
      await api.deleteRemoteFile(selectedId, rel);
      if (activeFile?.path === rel) setActiveFile(null);
      loadFiles();
    } catch (err: any) {
      onNotify('Delete failed', err.message, 'error');
    }
  };

  const targets = [
    ...demoMachines.map((m) => ({ id: m.id, label: `${m.name} (${formatDeskId(m.id)})` })),
    { id: localDeskId, label: `My Shared Vault (${formatDeskId(localDeskId)})` },
  ];

  const activeCount = transfers.filter((t) => t.status === 'uploading' || t.status === 'queued').length;
  const crumbs = subpath ? subpath.split('/').filter(Boolean) : [];

  return (
    <div
      className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 relative"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Full-View Drag & Drop Overlay */}
      {pageDragActive && (
        <div className="fixed inset-0 z-50 bg-brand-500/15 dark:bg-brand-500/20 backdrop-blur-sm border-4 border-dashed border-brand-500 flex items-center justify-center pointer-events-none p-6">
          <div className="bg-white dark:bg-[#131823] rounded-3xl px-10 py-8 shadow-2xl border border-brand-500/40 text-center max-w-md">
            <div className="mx-auto w-16 h-16 rounded-2xl bg-brand-500 text-white flex items-center justify-center mb-4 shadow-lg shadow-brand-500/30 animate-bounce">
              <Upload className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Drop Any Files or Folders Here
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              Zero file-type restrictions (.zip, .exe, .apk, .mp4, .iso, folders &amp; more) · Fast 4 MB chunked streaming to{' '}
              <span className="font-mono font-bold text-brand-500">
                ~/Desktop{subpath ? `/${subpath}` : ''}
              </span>
            </p>
          </div>
        </div>
      )}

      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FolderSync className="w-5 h-5 text-brand-500" />
              <span>File Transfer Manager</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase">
                All Files · Unrestricted
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Drag &amp; drop any file or entire folder anywhere on this screen (or right onto a live remote desktop!) — zero lag chunked streaming.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setSubpath('');
              }}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100"
            >
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <button
              onClick={loadFiles}
              className="p-2 rounded-xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Two-Pane Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Pane: Unrestricted Dropzone + Live Transfer Queue */}
          <div className="lg:col-span-5 space-y-4">
            <div
              className={`rounded-2xl border-2 border-dashed p-6 text-center transition-all bg-white dark:bg-[#131823] ${
                pageDragActive
                  ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-500/10'
                  : 'border-slate-300 dark:border-slate-700 hover:border-brand-400'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  enqueueItems(filesFromInput(e.target.files));
                  e.target.value = '';
                }}
              />
              <input
                ref={folderInputRef}
                type="file"
                multiple
                {...({ webkitdirectory: '', directory: '' } as any)}
                className="hidden"
                onChange={(e) => {
                  enqueueItems(filesFromInput(e.target.files));
                  e.target.value = '';
                }}
              />
              <div className="mx-auto w-12 h-12 rounded-2xl bg-brand-50 dark:bg-brand-500/15 text-brand-500 flex items-center justify-center mb-3">
                <Upload className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Drag &amp; Drop Any File or Folder
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                No file type or size limits — <code className="font-mono">.zip .exe .apk .iso .mp4 .sql .psd</code>, binaries &amp; nested folders.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-sm transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Select Files</span>
                </button>
                <button
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Select Folder</span>
                </button>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-4 text-[10.5px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Zap className="w-3 h-3 text-amber-500" /> 4 MB Chunked Stream
                </span>
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-500" /> TLS 1.3 · Safe Paths
                </span>
              </div>
            </div>

            {/* Active & Recent Transfer Queue */}
            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <span>Transfer Queue</span>
                  {activeCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-brand-500 text-white text-[10px] font-mono">
                      {activeCount} active
                    </span>
                  )}
                </div>
                {transfers.some((t) => t.status === 'done' || t.status === 'cancelled') && (
                  <button
                    onClick={() =>
                      setTransfers((prev) =>
                        prev.filter((t) => t.status === 'uploading' || t.status === 'queued')
                      )
                    }
                    className="text-[11px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    Clear done
                  </button>
                )}
              </div>

              {transfers.length === 0 ? (
                <p className="text-xs text-slate-400 py-5 text-center">
                  Drop files anywhere to start fast parallel streaming.
                </p>
              ) : (
                <div className="space-y-2 max-h-[320px] overflow-y-auto pr-0.5">
                  {transfers.map((tr) => (
                    <div
                      key={tr.id}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {tr.status === 'done' && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )}
                          {(tr.status === 'error' || tr.status === 'cancelled') && (
                            <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
                          )}
                          {(tr.status === 'uploading' || tr.status === 'queued') && (
                            <span className="w-2.5 h-2.5 rounded-full bg-brand-500 animate-pulse shrink-0" />
                          )}
                          <span
                            className="truncate font-semibold text-slate-800 dark:text-slate-100"
                            title={tr.relativePath}
                          >
                            {tr.relativePath}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {(tr.status === 'uploading' || tr.status === 'queued') && (
                            <button
                              onClick={() => handleCancelJob(tr.id)}
                              className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-500/20 text-slate-400 hover:text-red-500"
                              title="Cancel transfer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {(tr.status === 'error' || tr.status === 'cancelled') && tr.file && (
                            <button
                              onClick={() => handleRetryJob(tr)}
                              className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                              title="Retry"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {(tr.status === 'uploading' || tr.status === 'queued') && (
                        <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                          <div
                            className="h-full bg-brand-500 transition-all duration-150"
                            style={{ width: `${tr.percent}%` }}
                          />
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                        <span>
                          {tr.dir === 'up' ? '↑' : '↓'}{' '}
                          {tr.status === 'uploading'
                            ? `${formatBytes(tr.loaded)} / ${formatBytes(tr.size)}`
                            : formatBytes(tr.size)}
                        </span>
                        <span>
                          {tr.status === 'uploading' &&
                            `${tr.percent}% · ${formatSpeed(tr.bytesPerSec)}${tr.etaSec > 0 ? ` · ${tr.etaSec}s` : ''}`}
                          {tr.status === 'queued' && 'Queued...'}
                          {tr.status === 'done' && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Done
                            </span>
                          )}
                          {(tr.status === 'error' || tr.status === 'cancelled') && (
                            <span className="text-red-500 truncate max-w-[140px] inline-block align-bottom">
                              {tr.error || 'Failed'}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Pane: Remote Desk Explorer + Breadcrumbs + Quick Preview */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-xs font-mono text-slate-600 dark:text-slate-300 flex-wrap min-w-0">
                  <Monitor className="w-4 h-4 text-brand-500 mr-1 shrink-0" />
                  <button
                    onClick={() => setSubpath('')}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-slate-800 dark:text-white"
                  >
                    <Home className="w-3 h-3" />
                    Desktop
                  </button>
                  {crumbs.map((seg, i) => {
                    const targetPath = crumbs.slice(0, i + 1).join('/');
                    return (
                      <React.Fragment key={targetPath}>
                        <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <button
                          onClick={() => setSubpath(targetPath)}
                          className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[140px]"
                        >
                          {seg}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </div>

                <form onSubmit={handleMkdir} className="flex items-center gap-1.5">
                  <input
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                    placeholder="New folder..."
                    className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs w-32 text-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                    title="Create folder"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
                {subpath && (
                  <button
                    onClick={() => {
                      const up = crumbs.slice(0, -1).join('/');
                      setSubpath(up);
                    }}
                    className="w-full px-4 py-2.5 flex items-center gap-2.5 text-xs font-mono text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-left"
                  >
                    <Folder className="w-4 h-4 text-amber-500/70" />
                    <span>.. (Parent folder)</span>
                  </button>
                )}

                {remoteFiles.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    Folder is empty — drop any file or folder right here!
                  </div>
                ) : (
                  remoteFiles.map((f) => {
                    const entryPath = f.path || (subpath ? `${subpath}/${f.name}` : f.name);
                    return (
                      <div
                        key={entryPath}
                        className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          activeFile?.path === entryPath ? 'bg-brand-50/60 dark:bg-brand-500/10' : ''
                        }`}
                      >
                        <button
                          onClick={() => handleOpenEntry(f)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <SmartFileIcon name={f.name} isDir={f.isDir} />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                              {f.name}
                            </div>
                            <div className="text-[10.5px] font-mono text-slate-400">
                              {f.isDir ? 'Folder · click to open' : formatBytes(f.size)} ·{' '}
                              {formatRelativeTime(f.modifiedAt)}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {!f.isDir && (
                            <a
                              href={apiUrl(
                                `/api/remote-fs/${encodeURIComponent(selectedId)}/download?path=${encodeURIComponent(entryPath)}`
                              )}
                              onClick={() =>
                                setTransfers((prev) => [
                                  {
                                    id: `dl-${Date.now()}-${f.name}`,
                                    name: f.name,
                                    relativePath: entryPath,
                                    targetDeskId: selectedId,
                                    size: f.size,
                                    loaded: f.size,
                                    percent: 100,
                                    bytesPerSec: 0,
                                    etaSec: 0,
                                    dir: 'down',
                                    status: 'done',
                                    time: Date.now(),
                                  },
                                  ...prev.slice(0, 59),
                                ])
                              }
                              className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300"
                              title="Download file"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            onClick={() => handleDelete(f)}
                            className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/15 text-slate-400 hover:text-red-500"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Inline Quick Text Editor / Image Preview */}
            {activeFile && (
              <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-800 dark:text-white truncate">
                    {activeFile.path}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {!activeFile.isImage && (
                      <button
                        onClick={handleSaveText}
                        disabled={savingText}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-semibold"
                      >
                        <Save className="w-3 h-3" />
                        <span>{savingText ? 'Saving...' : 'Save Remote'}</span>
                      </button>
                    )}
                    <button
                      onClick={() => setActiveFile(null)}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {activeFile.isImage ? (
                  <div className="p-4 bg-slate-50 dark:bg-slate-900/70 flex justify-center">
                    <img
                      src={apiUrl(
                        `/api/remote-fs/${encodeURIComponent(selectedId)}/download?path=${encodeURIComponent(activeFile.path)}`
                      )}
                      alt={activeFile.name}
                      className="max-h-72 rounded-xl object-contain border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                ) : (
                  <textarea
                    rows={10}
                    value={fileText}
                    onChange={(e) => setFileText(e.target.value)}
                    className="w-full p-4 bg-slate-50 dark:bg-[#0b0f17] font-mono text-xs text-slate-800 dark:text-emerald-200 focus:outline-none"
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
