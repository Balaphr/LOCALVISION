import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Cloud,
  CloudUpload,
  Crown,
  Download,
  Eye,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Compass,
  Aperture,
  FileText,
} from 'lucide-react';
import type { Album, AnimationLevel, MediaItem } from '../types';
import { mediaDownloadUrl, mediaStreamUrl, mediaThumbUrl } from '../lib/api';
import { formatBytes, formatDuration, formatRelativeDate } from '../lib/mediaMeta';

interface BentoCardProps {
  item: MediaItem;
  idx: number;
  spanLarge: boolean;
  autoPlayOnScroll: boolean;
  animLevel: AnimationLevel;
  isTrash?: boolean;
  onOpen: (item: MediaItem) => void;
  onToggleFeatured: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onTrashOrDelete: (item: MediaItem, permanent?: boolean) => void;
  onRestore?: (item: MediaItem) => void;
}

const BentoTile: React.FC<BentoCardProps> = ({
  item,
  idx,
  spanLarge,
  autoPlayOnScroll,
  animLevel,
  isTrash,
  onOpen,
  onToggleFeatured,
  onToggleFavorite,
  onTrashOrDelete,
  onRestore,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const vref = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (item.type !== 'video') return;
    const node = ref.current;
    if (!node) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const vis = Boolean(entries[0]?.isIntersecting && entries[0].intersectionRatio >= 0.45);
        const v = vref.current;
        if (!v) return;
        if ((vis && autoPlayOnScroll) || hovered) {
          v.play().then(() => setPlaying(true)).catch(() => {});
        } else {
          v.pause();
          setPlaying(false);
        }
      },
      { threshold: [0, 0.45, 0.75] },
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [item.type, autoPlayOnScroll, hovered]);

  const handleHover = (over: boolean) => {
    setHovered(over);
    const v = vref.current;
    if (!v || item.type !== 'video') return;
    if (over) {
      v.play().then(() => setPlaying(true)).catch(() => {});
    } else if (!autoPlayOnScroll) {
      v.pause();
      setPlaying(false);
    }
  };

  return (
    <motion.div
      ref={ref}
      layout
      initial={animLevel === 'reduced' ? false : { opacity: 0, y: 24, scale: 0.96 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.48, delay: Math.min(0.24, (idx % 6) * 0.045), ease: [0.22, 1, 0.36, 1] }}
      onMouseEnter={() => handleHover(true)}
      onMouseLeave={() => handleHover(false)}
      onClick={() => onOpen(item)}
      className={`group relative rounded-3xl overflow-hidden cursor-pointer border bg-black transition-all duration-300 ${
        spanLarge ? 'md:col-span-2 aspect-[16/9]' : 'aspect-[4/3]'
      } ${playing ? 'border-accent-400/65 shadow-[0_0_32px_-8px_rgb(var(--accent-500)/0.45)]' : 'border-white/12 hover:border-accent-400/45'}`}
    >
      {item.type === 'video' ? (
        <video
          ref={vref}
          src={mediaStreamUrl(item.id)}
          poster={item.thumbAvailable ? mediaThumbUrl(item.id) : undefined}
          muted
          loop
          playsInline
          preload="metadata"
          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
        />
      ) : item.type === 'photo' ? (
        <img
          src={item.thumbAvailable ? mediaThumbUrl(item.id) : mediaStreamUrl(item.id)}
          alt={item.title}
          loading="lazy"
          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-300 gap-2">
          <FileText className="w-10 h-10 text-accent-300" />
          <span className="text-xs font-mono truncate max-w-[80%]">{item.originalName}</span>
        </div>
      )}

      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-black/25 opacity-85 group-hover:opacity-100 transition-opacity" />

      {/* Top badges */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {item.type === 'video' ? (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full backdrop-blur-md border text-[10px] font-bold uppercase tracking-wider ${
                playing ? 'bg-black/70 border-accent-400/60 text-accent-200' : 'bg-black/55 border-white/15 text-zinc-200'
              }`}
            >
              {playing ? (
                <span className="flex items-end gap-[2px] h-2.5">
                  <span className="w-[2px] h-full bg-accent-300 rounded-full origin-bottom animate-eq-1" />
                  <span className="w-[2px] h-full bg-accent-400 rounded-full origin-bottom animate-eq-2" />
                  <span className="w-[2px] h-full bg-violet-300 rounded-full origin-bottom animate-eq-3" />
                </span>
              ) : (
                <Play className="w-2.5 h-2.5 fill-white" />
              )}
              {playing ? 'LIVE' : formatDuration(item.duration)}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[10px] font-semibold uppercase text-violet-200">
              <ImageIcon className="w-2.5 h-2.5" /> PHOTO
            </span>
          )}
          {item.featured && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-accent-500/25 border border-accent-400/50 text-accent-200 text-[10px] font-bold">
              <Crown className="w-2.5 h-2.5" />
            </span>
          )}
          {item.cloud?.status === 'synced' && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-emerald-500/25 border border-emerald-400/45 text-emerald-200 text-[10px]">
              <Cloud className="w-2.5 h-2.5" />
            </span>
          )}
        </div>

        {/* Quick hover buttons */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
        >
          {!isTrash ? (
            <>
              <button
                onClick={() => onToggleFavorite(item)}
                className="w-8 h-8 rounded-full bg-black/65 hover:bg-black/90 backdrop-blur-md border border-white/15 flex items-center justify-center text-white"
                title="Favorite"
              >
                <Heart className={`w-3.5 h-3.5 ${item.favorite ? 'fill-rose-400 text-rose-400' : ''}`} />
              </button>
              <button
                onClick={() => onToggleFeatured(item)}
                className="w-8 h-8 rounded-full bg-black/65 hover:bg-black/90 backdrop-blur-md border border-white/15 flex items-center justify-center text-white"
                title="Pin to Featured Hero"
              >
                <Crown className={`w-3.5 h-3.5 ${item.featured ? 'text-accent-300' : ''}`} />
              </button>
            </>
          ) : (
            <button
              onClick={() => onRestore?.(item)}
              className="w-8 h-8 rounded-full bg-emerald-500/30 border border-emerald-400/50 flex items-center justify-center text-emerald-200"
              title="Restore"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => onTrashOrDelete(item, isTrash)}
            className="w-8 h-8 rounded-full bg-red-500/25 hover:bg-red-500/45 border border-red-400/40 flex items-center justify-center text-red-200"
            title={isTrash ? 'Delete Forever' : 'Move to Trash'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Bottom text */}
      <div className="absolute bottom-3.5 left-4 right-4">
        <h3 className={`font-display font-bold text-white truncate ${spanLarge ? 'text-xl' : 'text-sm'}`}>
          {item.title}
        </h3>
        <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-300/80">
          <span className="truncate">{item.location || item.camera || formatRelativeDate(item.createdAt)}</span>
          <span className="shrink-0 font-mono flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <Eye className="w-3 h-3" /> {(item.views || 0).toLocaleString()}
            </span>
            <span>{formatBytes(item.size)}</span>
          </span>
        </div>
      </div>
    </motion.div>
  );
};

export const BentoGridView: React.FC<{
  items: MediaItem[];
  autoPlayOnScroll: boolean;
  animLevel: AnimationLevel;
  isTrash?: boolean;
  onOpen: (item: MediaItem) => void;
  onToggleFeatured: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onTrashOrDelete: (item: MediaItem, permanent?: boolean) => void;
  onRestore?: (item: MediaItem) => void;
}> = ({ items, autoPlayOnScroll, animLevel, isTrash, onOpen, onToggleFeatured, onToggleFavorite, onTrashOrDelete, onRestore }) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {items.map((item, idx) => (
        <BentoTile
          key={item.id}
          item={item}
          idx={idx}
          spanLarge={idx === 0 || (idx > 0 && idx % 5 === 0)}
          autoPlayOnScroll={autoPlayOnScroll}
          animLevel={animLevel}
          isTrash={isTrash}
          onOpen={onOpen}
          onToggleFeatured={onToggleFeatured}
          onToggleFavorite={onToggleFavorite}
          onTrashOrDelete={onTrashOrDelete}
          onRestore={onRestore}
        />
      ))}
    </div>
  );
};

export const DriveTableView: React.FC<{
  items: MediaItem[];
  albums: Album[];
  cloudConnected: boolean;
  isLight: boolean;
  isTrash?: boolean;
  onOpen: (item: MediaItem) => void;
  onToggleFeatured: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onSyncItem: (item: MediaItem) => Promise<void>;
  onTrashOrDelete: (item: MediaItem, permanent?: boolean) => void;
  onRestore?: (item: MediaItem) => void;
}> = ({
  items,
  albums,
  cloudConnected,
  isLight,
  isTrash,
  onOpen,
  onToggleFeatured,
  onToggleFavorite,
  onSyncItem,
  onTrashOrDelete,
  onRestore,
}) => {
  const albumMap = new Map(albums.map((a) => [a.id, a]));
  return (
    <div className={`rounded-3xl overflow-hidden ${isLight ? 'glass-light shadow-xl' : 'glass-cinema'}`}>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr
              className={`border-b text-[11px] uppercase tracking-[0.16em] font-semibold ${
                isLight ? 'border-slate-200 text-slate-500' : 'border-white/10 text-zinc-400'
              }`}
            >
              <th className="py-3.5 px-5">File</th>
              <th className="py-3.5 px-3 hidden sm:table-cell">Album</th>
              <th className="py-3.5 px-3 hidden md:table-cell">Spec</th>
              <th className="py-3.5 px-3">Size</th>
              <th className="py-3.5 px-3 hidden lg:table-cell">Storage</th>
              <th className="py-3.5 px-5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className={isLight ? 'divide-y divide-slate-200/70' : 'divide-y divide-white/6'}>
            {items.map((item, i) => {
              const alb = albumMap.get(item.albumId);
              return (
                <motion.tr
                  key={item.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25, delay: Math.min(0.25, i * 0.025) }}
                  onClick={() => onOpen(item)}
                  className={`cursor-pointer transition ${
                    isLight ? 'hover:bg-amber-50/50' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <td className="py-3 px-5">
                    <div className="flex items-center gap-3.5">
                      <div className="relative w-16 h-10 rounded-lg overflow-hidden bg-black shrink-0 border border-white/10">
                        {item.type === 'file' ? (
                          <div className="w-full h-full flex items-center justify-center">
                            <FileText className="w-4 h-4 text-accent-300" />
                          </div>
                        ) : (
                          <img
                            src={item.thumbAvailable ? mediaThumbUrl(item.id) : mediaStreamUrl(item.id)}
                            alt={item.title}
                            className="w-full h-full object-cover"
                          />
                        )}
                        {item.type === 'video' && (
                          <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[8px] font-mono text-accent-300">
                            {formatDuration(item.duration)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className={`font-semibold text-sm truncate max-w-[240px] ${isLight ? 'text-slate-900' : 'text-white'}`}>
                            {item.title}
                          </span>
                          {item.featured && <Crown className="w-3.5 h-3.5 text-accent-400 shrink-0" />}
                        </div>
                        <div className={`text-[11px] truncate max-w-[260px] font-mono ${isLight ? 'text-slate-500' : 'text-zinc-500'}`}>
                          {item.originalName}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 hidden sm:table-cell">
                    {alb ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-xs">
                        <span className="w-2 h-2 rounded-full" style={{ background: alb.color }} />
                        {alb.name}
                      </span>
                    ) : (
                      <span className="text-xs text-zinc-500">—</span>
                    )}
                  </td>
                  <td className={`py-3 px-3 hidden md:table-cell text-xs font-mono ${isLight ? 'text-slate-600' : 'text-zinc-400'}`}>
                    {item.type.toUpperCase()} {item.width > 0 ? `· ${item.width}×${item.height}` : ''}
                  </td>
                  <td className={`py-3 px-3 text-xs font-mono ${isLight ? 'text-slate-700' : 'text-zinc-300'}`}>
                    {formatBytes(item.size)}
                  </td>
                  <td className="py-3 px-3 hidden lg:table-cell">
                    {item.cloud?.status === 'synced' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px]">
                        <Cloud className="w-3 h-3" /> {item.cloud.provider.toUpperCase()}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                        <HardDrive className="w-3 h-3" /> Local VPS
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-5 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-1">
                      {!isTrash ? (
                        <>
                          <button
                            onClick={() => onToggleFavorite(item)}
                            className="p-1.5 rounded-lg hover:bg-white/10 transition"
                            title="Favorite"
                          >
                            <Heart className={`w-4 h-4 ${item.favorite ? 'fill-rose-400 text-rose-400' : 'text-zinc-400'}`} />
                          </button>
                          <button
                            onClick={() => onToggleFeatured(item)}
                            className="p-1.5 rounded-lg hover:bg-white/10 transition"
                            title="Pin to Featured Hero"
                          >
                            <Crown className={`w-4 h-4 ${item.featured ? 'text-accent-400' : 'text-zinc-400'}`} />
                          </button>
                          {cloudConnected && item.cloud?.status !== 'synced' && (
                            <button
                              onClick={() => onSyncItem(item)}
                              className="p-1.5 rounded-lg hover:bg-accent-500/20 text-accent-300 transition"
                              title="Sync to Cloud"
                            >
                              <CloudUpload className="w-4 h-4" />
                            </button>
                          )}
                          <a
                            href={mediaDownloadUrl(item.id)}
                            download={item.originalName}
                            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white transition"
                            title="Download"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        </>
                      ) : (
                        <button
                          onClick={() => onRestore?.(item)}
                          className="p-1.5 rounded-lg hover:bg-emerald-500/20 text-emerald-300 transition"
                          title="Restore"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => onTrashOrDelete(item, isTrash)}
                        className="p-1.5 rounded-lg hover:bg-red-500/20 text-red-400 transition"
                        title={isTrash ? 'Delete Forever' : 'Move to Trash'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const AlbumsStudioView: React.FC<{
  albums: Album[];
  media: MediaItem[];
  isLight: boolean;
  onSelectAlbum: (albumId: string) => void;
  onCreateAlbum: (name: string, description: string, color: string) => Promise<void>;
  onDeleteAlbum: (id: string) => Promise<void>;
}> = ({ albums, media, isLight, onSelectAlbum, onCreateAlbum, onDeleteAlbum }) => {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [color, setColor] = useState('#e8c167');

  const iconFor = (icon: string) => {
    switch (icon) {
      case 'film':
        return Film;
      case 'compass':
        return Compass;
      case 'sparkles':
        return Sparkles;
      case 'aperture':
        return Aperture;
      default:
        return Folder;
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreateAlbum(name.trim(), desc.trim(), color);
    setName('');
    setDesc('');
    setCreating(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={`font-display text-2xl sm:text-3xl font-extrabold ${isLight ? 'text-slate-900' : 'text-white'}`}>
            Curated Albums
          </h2>
          <p className={`text-sm mt-1 ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
            Organize cinema reels, photography shoots, and raw cloud folders.
          </p>
        </div>
        <button
          onClick={() => setCreating((c) => !c)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-accent-300 to-accent-500 text-black font-bold text-sm shadow-lg shadow-accent-500/25 hover:brightness-110 transition"
        >
          <FolderPlus className="w-4 h-4" /> New Album
        </button>
      </div>

      {creating && (
        <motion.form
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={submit}
          className={`p-5 rounded-3xl grid grid-cols-1 sm:grid-cols-4 gap-3 items-end ${
            isLight ? 'glass-light' : 'glass-cinema'
          }`}
        >
          <div>
            <label className="block text-xs font-semibold text-zinc-400 mb-1">Album Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Wedding 4K Reels"
              required
              className="w-full px-3.5 py-2 rounded-xl bg-black/30 border border-white/15 text-sm text-white focus:border-accent-400 outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-zinc-400 mb-1">Description</label>
            <input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Optional subtitle…"
              className="w-full px-3.5 py-2 rounded-xl bg-black/30 border border-white/15 text-sm text-white focus:border-accent-400 outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="w-10 h-10 rounded-xl bg-transparent border border-white/15 cursor-pointer"
            />
            <button
              type="submit"
              className="flex-1 px-4 py-2.5 rounded-xl bg-accent-400 text-black font-bold text-sm hover:brightness-110 transition"
            >
              Create
            </button>
          </div>
        </motion.form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {albums.map((alb, i) => {
          const items = media.filter((m) => !m.trashedAt && m.albumId === alb.id);
          const videos = items.filter((m) => m.type === 'video').length;
          const photos = items.filter((m) => m.type === 'photo').length;
          const bytes = items.reduce((s, m) => s + (m.size || 0), 0);
          const cover = items[0];
          const Icon = iconFor(alb.icon);

          return (
            <motion.div
              key={alb.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              whileHover={{ y: -6 }}
              onClick={() => onSelectAlbum(alb.id)}
              className={`group relative rounded-3xl overflow-hidden cursor-pointer border transition-all ${
                isLight ? 'glass-light border-slate-200 hover:border-amber-400' : 'glass-cinema border-white/12 hover:border-accent-400/55'
              }`}
            >
              <div className="relative h-44 bg-black overflow-hidden">
                {cover ? (
                  <img
                    src={cover.thumbAvailable ? mediaThumbUrl(cover.id) : mediaStreamUrl(cover.id)}
                    alt={alb.name}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                  />
                ) : (
                  <div
                    className="w-full h-full flex items-center justify-center"
                    style={{ background: `radial-gradient(circle, ${alb.color}30, #090b12)` }}
                  >
                    <Icon className="w-12 h-12 opacity-60" style={{ color: alb.color }} />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
                <div
                  className="absolute top-3 left-3 w-9 h-9 rounded-xl flex items-center justify-center backdrop-blur-md border border-white/20"
                  style={{ background: `${alb.color}28` }}
                >
                  <Icon className="w-4 h-4" style={{ color: alb.color }} />
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteAlbum(alb.id);
                  }}
                  className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 hover:bg-red-500/40 border border-white/15 flex items-center justify-center text-zinc-300 hover:text-white opacity-0 group-hover:opacity-100 transition"
                  title="Delete album (files stay safe)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <div className="absolute bottom-3 left-3 right-3 flex items-center gap-2 text-[10px] font-mono text-zinc-200">
                  <span className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md">{videos} videos</span>
                  <span className="px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md">{photos} photos</span>
                </div>
              </div>
              <div className="p-4">
                <h3 className={`font-display font-bold text-base truncate ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  {alb.name}
                </h3>
                <p className={`text-xs mt-1 line-clamp-2 min-h-[32px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
                  {alb.description || 'Custom DriveSelf collection'}
                </p>
                <div className="mt-3 pt-2.5 border-t border-white/8 flex items-center justify-between text-[11px] font-mono text-zinc-400">
                  <span>{items.length} items</span>
                  <span>{formatBytes(bytes)}</span>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
