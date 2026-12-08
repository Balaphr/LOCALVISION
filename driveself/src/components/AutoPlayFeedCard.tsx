import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Camera,
  Cloud,
  CloudUpload,
  Crown,
  Download,
  Expand,
  Eye,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Link2,
  MapPin,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  Trash2,
  Volume2,
  VolumeX,
  Check,
  Loader2,
  FileText,
} from 'lucide-react';
import type { Album, AnimationLevel, Language, MediaItem } from '../types';
import { mediaDownloadUrl, mediaStreamUrl, mediaThumbUrl } from '../lib/api';
import { formatBytes, formatDuration, formatRelativeDate } from '../lib/mediaMeta';
import { useDict } from '../lib/i18n';

interface Props {
  item: MediaItem;
  index: number;
  album?: Album;
  autoPlayOnScroll: boolean;
  showSpotlight: boolean;
  animLevel: AnimationLevel;
  cloudConnected: boolean;
  isTrash?: boolean;
  isLight: boolean;
  lang: Language;
  onOpenLightbox: (item: MediaItem) => void;
  onToggleFeatured: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onSyncItem: (item: MediaItem) => Promise<void>;
  onTrashOrDelete: (item: MediaItem, permanent?: boolean) => void;
  onRestore?: (item: MediaItem) => void;
  onCountView?: (item: MediaItem) => void;
}

export const AutoPlayFeedCard: React.FC<Props> = ({
  item,
  index,
  album,
  autoPlayOnScroll,
  showSpotlight,
  animLevel,
  cloudConnected,
  isTrash,
  isLight,
  lang,
  onOpenLightbox,
  onToggleFeatured,
  onToggleFavorite,
  onSyncItem,
  onTrashOrDelete,
  onRestore,
  onCountView,
}) => {
  const dict = useDict(lang);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewedRef = useRef(false);

  const [inView, setInView] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [manualPaused, setManualPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.duration || 0);
  const [copied, setCopied] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  // IntersectionObserver — AUTO-PLAY VIDEOS ON SCROLL DOWN, AUTO-PAUSE OFFSCREEN!
  useEffect(() => {
    if (item.type !== 'video') return;
    const node = cardRef.current;
    if (!node) return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const visible = Boolean(entry && entry.isIntersecting && entry.intersectionRatio >= 0.35);
        setInView(visible);
        if (!visible) setManualPaused(false);
      },
      { threshold: [0, 0.15, 0.35, 0.55, 0.75] },
    );
    obs.observe(node);
    return () => obs.disconnect();
  }, [item.type]);

  useEffect(() => {
    if (item.type !== 'video') return;
    const v = videoRef.current;
    if (!v) return;
    v.muted = muted;

    if (inView && autoPlayOnScroll && !manualPaused) {
      const p = v.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          setIsPlaying(true);
          if (!viewedRef.current && onCountView) {
            viewedRef.current = true;
            onCountView(item);
          }
        }).catch(() => {
          v.muted = true;
          setMuted(true);
          v.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
        });
      }
    } else if (!inView || manualPaused) {
      v.pause();
      setIsPlaying(false);
    }
  }, [inView, autoPlayOnScroll, manualPaused, muted, item.type]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (showSpotlight) {
      el.style.setProperty('--mx', `${x}px`);
      el.style.setProperty('--my', `${y}px`);
    }
    if (animLevel === 'ultra') {
      const nx = (x / rect.width - 0.5) * 2;
      const ny = (y / rect.height - 0.5) * 2;
      setTilt({ rx: -ny * 1.4, ry: nx * 1.4 });
    }
  };

  const handleMouseLeave = () => {
    if (tilt.rx !== 0 || tilt.ry !== 0) setTilt({ rx: 0, ry: 0 });
  };

  const toggleManualPlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      setManualPaused(false);
      v.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      setManualPaused(true);
      v.pause();
      setIsPlaying(false);
    }
  };

  const togglePiP = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current as any;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement === v) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      // ignore PiP errors
    }
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const t = Number(e.target.value);
    setCurrentTime(t);
    if (videoRef.current) videoRef.current.currentTime = t;
  };

  const handleCopyShare = (e: React.MouseEvent) => {
    e.stopPropagation();
    const u = new URL(window.location.href);
    u.searchParams.set('media', item.id);
    navigator.clipboard?.writeText(u.toString()).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSync = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (syncing) return;
    setSyncing(true);
    try {
      await onSyncItem(item);
    } finally {
      setSyncing(false);
    }
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <motion.article
      ref={cardRef}
      data-testid={`feed-card-${item.id}`}
      data-media-type={item.type}
      data-autoplay-active={isPlaying ? 'true' : 'false'}
      initial={animLevel === 'reduced' ? false : { opacity: 0, y: 36, scale: 0.97 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.58, delay: Math.min(0.18, (index % 3) * 0.06), ease: [0.22, 1, 0.36, 1] }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={
        animLevel === 'ultra'
          ? {
              transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              transition: 'transform 0.22s ease-out, box-shadow 0.35s ease',
            }
          : undefined
      }
      className={`spotlight-card rounded-[26px] overflow-hidden transition-all duration-300 ${
        isLight ? 'glass-light shadow-xl shadow-slate-900/5' : 'glass-cinema'
      } ${isPlaying ? 'playing-aura' : 'hover:border-accent-400/35'}`}
    >
      {/* Header Meta Bar */}
      <div className="px-5 py-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-white/15 shadow-inner"
            style={{
              background: album
                ? `linear-gradient(135deg, ${album.color}33, ${album.color}12)`
                : 'linear-gradient(135deg, rgb(var(--accent-400)/0.25), rgb(var(--glow-secondary)/0.2))',
            }}
          >
            {item.type === 'video' ? (
              <Play className="w-4 h-4 text-accent-300 fill-accent-300 translate-x-0.5" />
            ) : item.type === 'photo' ? (
              <ImageIcon className="w-4 h-4 text-violet-300" />
            ) : (
              <FileText className="w-4 h-4 text-sky-300" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3
                onClick={() => onOpenLightbox(item)}
                className={`font-display font-bold text-base sm:text-lg truncate cursor-pointer hover:text-accent-400 transition ${
                  isLight ? 'text-slate-900' : 'text-white'
                }`}
              >
                {item.title}
              </h3>
              {item.featured && (
                <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-500/20 border border-accent-400/40 text-accent-300 text-[10px] font-bold uppercase tracking-wider">
                  <Crown className="w-2.5 h-2.5" /> Hero
                </span>
              )}
            </div>
            <div className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
              {album && (
                <span className="inline-flex items-center gap-1 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: album.color }} />
                  {album.name}
                </span>
              )}
              {item.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" /> {item.location}
                </span>
              )}
              <span>{formatRelativeDate(item.createdAt)}</span>
            </div>
          </div>
        </div>

        {/* Cloud Sync / Storage Status Pill */}
        <div className="flex items-center gap-2 shrink-0">
          {item.cloud?.status === 'synced' ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-semibold">
              <Cloud className="w-3 h-3" />
              <span className="hidden sm:inline">{item.cloud.provider.toUpperCase()}</span>
            </span>
          ) : cloudConnected && !isTrash ? (
            <button
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent-500/15 hover:bg-accent-500/25 border border-accent-400/35 text-accent-300 text-[11px] font-semibold transition"
              title="Sync this file to connected cloud storage"
            >
              {syncing ? <Loader2 className="w-3 h-3 animate-spin" /> : <CloudUpload className="w-3 h-3" />}
              <span className="hidden sm:inline">{syncing ? 'Syncing…' : 'Sync Cloud'}</span>
            </button>
          ) : (
            <span
              className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] border ${
                isLight ? 'bg-slate-100 border-slate-200 text-slate-600' : 'bg-white/5 border-white/10 text-zinc-400'
              }`}
            >
              <HardDrive className="w-3 h-3" /> {dict.localVault}
            </span>
          )}
        </div>
      </div>

      {/* CINEMA MEDIA STAGE */}
      <div
        onClick={() => onOpenLightbox(item)}
        className="relative w-full aspect-[16/9] bg-black overflow-hidden cursor-pointer group"
      >
        {item.type === 'video' ? (
          <>
            <video
              ref={videoRef}
              data-testid={`feed-video-${item.id}`}
              src={mediaStreamUrl(item.id)}
              poster={item.thumbAvailable ? mediaThumbUrl(item.id) : undefined}
              muted={muted}
              loop
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const d = (e.currentTarget as HTMLVideoElement).duration;
                if (d && isFinite(d)) setDuration(d);
              }}
              onTimeUpdate={(e) => setCurrentTime((e.currentTarget as HTMLVideoElement).currentTime)}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.02]"
            />

            {/* Top-left live AUTO PLAYING animated waveform badge */}
            <div className="absolute top-3.5 left-3.5 z-10 flex items-center gap-2">
              <div
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-full backdrop-blur-xl border text-[10px] font-bold uppercase tracking-[0.16em] transition-all duration-300 ${
                  isPlaying
                    ? 'bg-black/65 border-accent-400/60 text-accent-200 shadow-lg shadow-accent-500/20'
                    : 'bg-black/55 border-white/15 text-zinc-300'
                }`}
              >
                {isPlaying ? (
                  <>
                    <span className="flex items-end gap-[2px] h-2.5">
                      <span className="w-[2px] h-full bg-accent-300 rounded-full origin-bottom animate-eq-1" />
                      <span className="w-[2px] h-full bg-accent-400 rounded-full origin-bottom animate-eq-2" />
                      <span className="w-[2px] h-full bg-violet-300 rounded-full origin-bottom animate-eq-3" />
                    </span>
                    <span>{dict.autoPlaying}</span>
                  </>
                ) : (
                  <>
                    <Play className="w-2.5 h-2.5 fill-white" />
                    <span>{formatDuration(duration)}</span>
                  </>
                )}
              </div>
              {item.width > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md border border-white/10 text-[10px] font-mono text-zinc-200">
                  {item.width >= 3840 ? '4K' : item.width >= 1920 ? 'FHD' : 'HD'}
                </span>
              )}
            </div>

            {/* Subtle center play button when paused */}
            {!isPlaying && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/25 transition-opacity">
                <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-xl border border-white/30 flex items-center justify-center shadow-2xl">
                  <Play className="w-7 h-7 text-accent-300 fill-accent-300 translate-x-0.5" />
                </div>
              </div>
            )}

            {/* Bottom floating cinema video control bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-0 inset-x-0 p-3 pt-10 bg-gradient-to-t from-black/85 via-black/40 to-transparent opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-300"
            >
              <div className="flex items-center gap-2.5">
                <button
                  onClick={toggleManualPlay}
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md flex items-center justify-center text-white transition"
                  title={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white translate-x-0.5" />}
                </button>
                <span className="text-[11px] font-mono text-zinc-200 w-9 text-right">{formatDuration(currentTime)}</span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, duration)}
                  step={0.05}
                  value={currentTime}
                  onChange={handleScrub}
                  className="cinema-range flex-1"
                />
                <span className="text-[11px] font-mono text-zinc-400 w-9">{formatDuration(duration)}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setMuted((m) => !m);
                  }}
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md flex items-center justify-center text-white transition"
                  title={muted ? 'Unmute' : 'Mute'}
                >
                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5 text-accent-300" />}
                </button>
                <button
                  onClick={togglePiP}
                  className="hidden sm:flex w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md items-center justify-center text-white transition"
                  title="Picture in Picture"
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenLightbox(item);
                  }}
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md flex items-center justify-center text-white transition"
                  title="Cinema Fullscreen"
                >
                  <Expand className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Always-visible ultra-thin golden playback progress ribbon */}
            <div className="absolute bottom-0 inset-x-0 h-[3px] bg-white/10 pointer-events-none">
              <div
                className="h-full bg-gradient-to-r from-accent-300 via-accent-400 to-violet-400 transition-[width] duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
          </>
        ) : item.type === 'photo' ? (
          <>
            <img
              src={mediaStreamUrl(item.id)}
              alt={item.title}
              loading="lazy"
              className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
            />
            <div className="absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-xl border border-white/15 text-[10px] font-bold uppercase tracking-wider text-violet-200">
              <ImageIcon className="w-3 h-3" /> PHOTO {item.width > 0 ? `· ${item.width}×${item.height}` : ''}
            </div>
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end justify-end p-4">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/20 text-xs font-medium text-white">
                <Expand className="w-3.5 h-3.5 text-accent-300" /> View Hi-Res
              </span>
            </div>
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-zinc-900 to-black text-zinc-300 gap-2">
            <FileText className="w-12 h-12 text-accent-300" />
            <div className="font-mono text-sm">{item.originalName}</div>
            <div className="text-xs text-zinc-500">{formatBytes(item.size)}</div>
          </div>
        )}
      </div>

      {/* Footer Caption + Interactive Action Bar */}
      <div className="px-5 py-4 space-y-3">
        {item.description && (
          <p className={`text-sm leading-relaxed ${isLight ? 'text-slate-600' : 'text-zinc-300/90'}`}>
            {item.description}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* Tags + Camera */}
          <div className="flex flex-wrap items-center gap-1.5">
            {item.camera && (
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] ${
                  isLight ? 'bg-slate-100 border-slate-200 text-slate-600' : 'bg-white/5 border-white/10 text-zinc-300'
                }`}
              >
                <Camera className="w-3 h-3 text-accent-400" /> {item.camera}
              </span>
            )}
            {(item.tags || []).slice(0, 4).map((t) => (
              <span
                key={t}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                  isLight ? 'bg-amber-50 text-amber-800' : 'bg-accent-500/10 text-accent-300/90'
                }`}
              >
                #{t}
              </span>
            ))}
          </div>

          <div className={`flex items-center gap-3 font-mono text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
            <span className="inline-flex items-center gap-1">
              <Eye className="w-3.5 h-3.5" /> {(item.views || 0).toLocaleString()}
            </span>
            <span>{formatBytes(item.size)}</span>
          </div>
        </div>

        {/* Action Strip */}
        <div
          className={`pt-3 border-t flex flex-wrap items-center justify-between gap-2 ${
            isLight ? 'border-slate-200/80' : 'border-white/8'
          }`}
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            {!isTrash ? (
              <>
                <motion.button
                  whileTap={{ scale: 0.84 }}
                  onClick={() => onToggleFavorite(item)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    item.favorite
                      ? 'bg-rose-500/20 border-rose-400/45 text-rose-300'
                      : isLight
                        ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${item.favorite ? 'fill-rose-400 text-rose-400' : ''}`} />
                  <span>{item.favorite ? 'Liked' : 'Like'}</span>
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={() => onToggleFeatured(item)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                    item.featured
                      ? 'bg-accent-500/20 border-accent-400/50 text-accent-300'
                      : isLight
                        ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                        : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>{item.featured ? dict.pinnedFeatured : dict.pinFeatured}</span>
                </motion.button>

                <button
                  onClick={handleCopyShare}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                    isLight
                      ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                      : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                  }`}
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{copied ? dict.copied : dict.share}</span>
                </button>
              </>
            ) : (
              <button
                onClick={() => onRestore?.(item)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-emerald-500/20 border border-emerald-400/45 text-emerald-300 hover:bg-emerald-500/30 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{dict.restore}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {!isTrash && (
              <a
                href={mediaDownloadUrl(item.id)}
                download={item.originalName}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                  isLight
                    ? 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    : 'bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{dict.download}</span>
              </a>
            )}
            <button
              onClick={() => onTrashOrDelete(item, isTrash)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium bg-red-500/10 hover:bg-red-500/25 border border-red-400/25 text-red-300 transition"
              title={isTrash ? dict.deleteForever : dict.moveToTrash}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {isTrash && <span>{dict.deleteForever}</span>}
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );
};
