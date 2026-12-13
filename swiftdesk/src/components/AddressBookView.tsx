import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Star,
  Trash2,
  Edit3,
  Monitor,
  Laptop,
  Server,
  Globe,
  FolderSync,
  Lock,
  Tag,
  X,
} from 'lucide-react';
import type { DeviceRecord } from '../types';
import { formatDeskId, formatRelativeTime } from '../lib/format';

interface AddressBookViewProps {
  devices: DeviceRecord[];
  onConnect: (target: string, mode: 'control' | 'screen_only' | 'file_transfer') => void;
  onAddDevice: (payload: Partial<DeviceRecord>) => Promise<void>;
  onUpdateDevice: (id: string, payload: Partial<DeviceRecord>) => Promise<void>;
  onDeleteDevice: (id: string) => Promise<void>;
}

export const AddressBookView: React.FC<AddressBookViewProps> = ({
  devices,
  onConnect,
  onAddDevice,
  onUpdateDevice,
  onDeleteDevice,
}) => {
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string>('ALL');
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DeviceRecord | null>(null);

  // Form fields
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [alias, setAlias] = useState('');
  const [os, setOs] = useState('windows');
  const [osLabel, setOsLabel] = useState('Windows 11 Pro');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const allTags = useMemo(() => {
    const s = new Set<string>();
    devices.forEach((d) => d.tags?.forEach((t) => s.add(t)));
    return Array.from(s).sort();
  }, [devices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return devices.filter((d) => {
      if (onlyOnline && !d.online) return false;
      if (activeTag === 'FAVORITES' && !d.favorite) return false;
      if (activeTag !== 'ALL' && activeTag !== 'FAVORITES' && !d.tags?.includes(activeTag)) return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.id.includes(q.replace(/\s+/g, '')) ||
        (d.alias || '').toLowerCase().includes(q) ||
        (d.notes || '').toLowerCase().includes(q) ||
        (d.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [devices, query, activeTag, onlyOnline]);

  const openAdd = () => {
    setEditing(null);
    setId('');
    setName('');
    setAlias('');
    setOs('windows');
    setOsLabel('Windows 11 Pro');
    setTagsText('Office');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (d: DeviceRecord) => {
    setEditing(d);
    setId(d.id);
    setName(d.name);
    setAlias(d.alias || '');
    setOs(d.os || 'windows');
    setOsLabel(d.osLabel || '');
    setTagsText((d.tags || []).join(', '));
    setNotes(d.notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const tags = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (editing) {
        await onUpdateDevice(editing.id, { name, alias, os, osLabel, tags, notes });
      } else {
        await onAddDevice({ id, name, alias, os, osLabel, tags, notes });
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const OsIcon = ({ kind }: { kind: string }) => {
    if (kind === 'macos') return <Laptop className="w-4 h-4" />;
    if (kind === 'linux') return <Server className="w-4 h-4" />;
    if (kind === 'browser') return <Globe className="w-4 h-4" />;
    return <Monitor className="w-4 h-4" />;
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">Address Book</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Organize remote PCs, servers, and peers with tags, aliases, and one-click access.
            </p>
          </div>
          <button
            onClick={openAdd}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-sm transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Device</span>
          </button>
        </div>

        {/* Search & Tag Filters */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, Desk ID, alias, tag, or note..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
              />
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0d1119] border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={onlyOnline}
                onChange={(e) => setOnlyOnline(e.target.checked)}
                className="accent-brand-500"
              />
              <span>Online only</span>
            </label>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['ALL', 'FAVORITES', ...allTags] as string[]).map((tag) => (
              <button
                key={tag}
                onClick={() => setActiveTag(tag)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  activeTag === tag
                    ? 'bg-brand-500 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tag !== 'ALL' && tag !== 'FAVORITES' && <Tag className="w-2.5 h-2.5" />}
                <span>{tag === 'ALL' ? `All (${devices.length})` : tag === 'FAVORITES' ? '★ Favorites' : tag}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Device Grid */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 p-12 text-center text-xs text-slate-400">
            No devices match your filter. Click <strong>Add Device</strong> to register a remote Desk ID.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((d) => (
              <div
                key={d.id}
                className="rounded-2xl bg-white dark:bg-[#131823] border border-slate-200 dark:border-slate-800 shadow-card p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          d.online
                            ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                        }`}
                      >
                        <OsIcon kind={d.os} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {d.name}
                          </h3>
                          {d.requiresPassword && <Lock className="w-3 h-3 text-amber-500 shrink-0" />}
                        </div>
                        <div className="text-xs font-mono font-semibold text-brand-600 dark:text-brand-400">
                          {formatDeskId(d.id)}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => onUpdateDevice(d.id, { favorite: !d.favorite })}
                      className="p-1 text-slate-300 hover:text-amber-400"
                    >
                      <Star className={`w-4 h-4 ${d.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        d.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          d.online ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      {d.online ? 'Online' : 'Offline'}
                    </span>
                    <span>·</span>
                    <span className="truncate">{d.osLabel}</span>
                  </div>

                  {d.alias && (
                    <div className="mt-1 text-[11px] font-mono text-slate-400">{d.alias}</div>
                  )}

                  {d.notes && (
                    <p className="mt-2 text-[11.5px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {d.notes}
                    </p>
                  )}

                  {d.tags?.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {d.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 flex-1">
                    <button
                      onClick={() => onConnect(d.id, 'control')}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold transition-colors"
                    >
                      Connect
                    </button>
                    <button
                      onClick={() => onConnect(d.id, 'file_transfer')}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300"
                      title="File Transfer"
                    >
                      <FolderSync className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <button
                    onClick={() => openEdit(d)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    title="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  {!d.isDemo && (
                    <button
                      onClick={() => onDeleteDevice(d.id)}
                      className="p-1.5 rounded-lg hover:bg-red-50 dark:hover:bg-red-500/10 text-slate-400 hover:text-red-500"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {d.lastConnected && (
                  <div className="text-[10px] text-slate-400 -mt-1.5">
                    Last connected {formatRelativeTime(d.lastConnected)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Device Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#151a24] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editing ? 'Edit Device' : 'Add Remote Device'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Desk ID *</label>
                  <input
                    required
                    disabled={Boolean(editing)}
                    value={id}
                    onChange={(e) => setId(e.target.value)}
                    placeholder="e.g. 482 910 735"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Alias</label>
                  <input
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    placeholder="office-pc@sd"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">Display Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="My Office Desktop"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">OS Type</label>
                  <select
                    value={os}
                    onChange={(e) => setOs(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  >
                    <option value="windows">Windows</option>
                    <option value="macos">macOS</option>
                    <option value="linux">Linux</option>
                    <option value="browser">Web Browser</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">OS Label</label>
                  <input
                    value={osLabel}
                    onChange={(e) => setOsLabel(e.target.value)}
                    placeholder="Windows 11 Pro"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">Tags (comma separated)</label>
                <input
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="Office, Server, Chennai"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-500 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional details..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Device'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
