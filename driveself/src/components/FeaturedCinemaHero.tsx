import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  Expand,
  Heart,
  MapPin,
  Camera,
  Pause,
  Play,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  Eye,
  Cloud,
} from 'lucide-react';
import type { MediaItem, Language } from '../types';
import { mediaStreamUrl, mediaThumbUrl } from '../lib/api';
import { formatBytes, formatDuration } from '../lib/mediaMeta';
import { useDict } from '../lib/i18n';

interface Props {
  featuredItems: MediaItem[];
  autoAdvanceSec: number;
  defaultMuted: boolean;
  lang: Language;
  isLight: boolean;
  onOpenLightbox: (item: MediaItem) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenUpload: () => void;
}

export const FeaturedCinemaHero: React.FC<Props> = ({
  featuredItems,
  autoAdvanceSec,
  defaultMuted,
  lang,
  isLight,
  onOpenLightbox,
  onToggleFavorite,
  onOpenUpload,
}) => {
  const dict = useDict(lang);
  const [activeIdx, setActiveIdx] = useState(0);
  const [muted, setMuted] = useState(defaultMuted);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const safeIdx = featuredItems.length > 0 ? activeIdx % featuredItems.length : 0;
  const active = featuredItems[safeIdx] || null;
  const intervalMs = Math.max(4, autoAdvanceSec || 9) * 1000;

  // Keep active video playing continuously
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !active || active.type !== 'video') return;
    v.muted = muted;
    if (paused) {
      v.pause();
    } else {
      v.play().catch(() => {
        v.muted = true;
        setMuted(true);
        v.play().catch(() => {});
      });
    }
  }, [active?.id, muted, paused]);

  // Continuous auto-advance timer with silky progress bar
  useEffect(() => {
    if (featuredItems.length <= 1 || paused) return;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const pct = Math.min(100, ((now - start) / intervalMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        setActiveIdx((prev) => (prev + 1) % featuredItems.length);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [safeIdx, featuredItems.length, intervalMs, paused]);

  const go = (delta: number) => {
    if (featuredItems.length === 0) return;
    setProgress(0);
    setActiveIdx((prev) => (prev + delta + featuredItems.length) % featuredItems.length);
  };

  if (!active) {
    return (
      <section className="relative rounded-[28px] overflow-hidden border border-white/10 glass-cinema p-12 text-center">
        <Sparkles className="w-10 h-10 text-accent-300 mx-auto mb-3 animate-float-y" />
        <h2 className="font-display text-2xl font-bold text-white">No Featured Reels Yet</h2>
        <p className="text-sm text-zinc-400 mt-1 max-w-md mx-auto">
          Upload a video with “Pin to Featured Hero” checked, or click the crown icon on any media card to auto-play it here non-stop.
        </p>
        <button
          onClick={onOpenUpload}
          className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-accent-400 to-accent-600 text-black font-semibold text-sm hover:brightness-110 transition"
        >
          <Upload className="w-4 h-4" />
          {dict.upload}
        </button>
      </section>
    );
  }

  // Duplicate marquee items so the infinite loop strip has zero seam
  const marqueeList = featuredItems.length >= 2 ? [...featuredItems, ...featuredItems, ...featuredItems] : [...featuredItems, ...featuredItems];

  return (
    <section id="featured-cinema" className="relative space-y-5">
      {/* MAIN CONTINUOUSLY AUTO-PLAYING HERO STAGE */}
      <div className="relative w-full h-[64vh] min-h-[440px] max-h-[680px] rounded-[30px] overflow-hidden border border-white/15 shadow-[0_32px_90px_-24px_rgba(0,0,0,0.9)] group bg-black">
        {/* Background auto-playing HD video / parallax photo */}
        <AnimatePresence mode="wait">
          <motion.div
            key={active.id}
            initial={{ opacity: 0, scale: 1.07 }}
            animate={{ opacity: 1, scale: 1.0 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-0"
          >
            {active.type === 'video' ? (
              <video
                ref={videoRef}
                data-testid="hero-featured-video"
                src={mediaStreamUrl(active.id)}
                poster={active.thumbAvailable ? mediaThumbUrl(active.id) : undefined}
                autoPlay
                muted={muted}
                loop
                playsInline
                preload="auto"
                className="w-full h-full object-cover"
              />
            ) : (
              <motion.img
                src={mediaStreamUrl(active.id)}
                alt={active.title}
                initial={{ scale: 1.02 }}
                animate={{ scale: 1.12 }}
                transition={{ duration: autoAdvanceSec + 2, ease: 'linear' }}
                className="w-full h-full object-cover"
              />
            )}
          </motion.div>
        </AnimatePresence>

        {/* Luxury cinematic vignette + bottom aurora fade */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#05060b] via-[#05060b]/35 to-black/35 pointer-events-none" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#05060b]/85 via-[#05060b]/25 to-transparent pointer-events-none" />

        {/* Animated glowing corner sheen */}
        <div
          className="absolute -inset-px rounded-[30px] pointer-events-none opacity-65"
          style={{
            background:
              'linear-gradient(125deg, rgb(var(--accent-300) / 0.22), transparent 28%, transparent 72%, rgb(var(--glow-secondary) / 0.22))',
            WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
            WebkitMaskComposite: 'xor',
            maskComposite: 'exclude',
            padding: '1.5px',
          }}
        />

        {/* Top bar inside Hero */}
        <div className="absolute top-5 left-5 right-5 z-10 flex items-center justify-between gap-3 flex-wrap">
          <motion.div
            initial={{ y: -12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-black/55 backdrop-blur-xl border border-accent-400/40 text-accent-200 text-[11px] font-semibold tracking-[0.18em] uppercase shadow-lg"
          >
            {/* Pulsing live beacon + 4-bar equalizer */}
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent-300 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-accent-400" />
            </span>
            <span className="flex items-end gap-[2px] h-3">
              <span className={`w-[2px] h-full bg-accent-300 rounded-full origin-bottom ${paused ? 'scale-y-25' : 'animate-eq-1'}`} />
              <span className={`w-[2px] h-full bg-accent-400 rounded-full origin-bottom ${paused ? 'scale-y-50' : 'animate-eq-2'}`} />
              <span className={`w-[2px] h-full bg-violet-300 rounded-full origin-bottom ${paused ? 'scale-y-25' : 'animate-eq-3'}`} />
              <span className={`w-[2px] h-full bg-accent-300 rounded-full origin-bottom ${paused ? 'scale-y-50' : 'animate-eq-4'}`} />
            </span>
            <span>{dict.featuredNowPlaying}</span>
            <span className="text-white/50 font-mono">
              {String(safeIdx + 1).padStart(2, '0')}/{String(featuredItems.length).padStart(2, '0')}
            </span>
          </motion.div>

          {/* Hero playback mini controls */}
          <div className="flex items-center gap-2">
            {active.cloud?.status === 'synced' && (
              <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-medium backdrop-blur-xl">
                <Cloud className="w-3.5 h-3.5" />
                {active.cloud.provider.toUpperCase()}
              </span>
            )}
            <button
              onClick={() => setPaused((p) => !p)}
              title={paused ? 'Resume auto-play' : 'Pause auto-play'}
              className="w-9 h-9 rounded-full bg-black/50 hover:bg-white/20 backdrop-blur-xl border border-white/15 flex items-center justify-center text-white transition active:scale-90"
            >
              {paused ? <Play className="w-4 h-4 fill-white translate-x-0.5" /> : <Pause className="w-4 h-4" />}
            </button>
            {active.type === 'video' && (
              <button
                onClick={() => setMuted((m) => !m)}
                title={muted ? 'Unmute video' : 'Mute video'}
                className="w-9 h-9 rounded-full bg-black/50 hover:bg-white/20 backdrop-blur-xl border border-white/15 flex items-center justify-center text-white transition active:scale-90"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-accent-300" />}
              </button>
            )}
            <button
              onClick={() => go(-1)}
              aria-label="Previous featured reel"
              className="w-9 h-9 rounded-full bg-black/50 hover:bg-white/20 backdrop-blur-xl border border-white/15 flex items-center justify-center text-white transition active:scale-90"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => go(1)}
              aria-label="Next featured reel"
              className="w-9 h-9 rounded-full bg-black/50 hover:bg-white/20 backdrop-blur-xl border border-white/15 flex items-center justify-center text-white transition active:scale-90"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Bottom Editorial Content + Slide Rail */}
        <div className="absolute bottom-0 inset-x-0 z-10 p-6 sm:p-9 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <AnimatePresence mode="wait">
            <motion.div
              key={`meta-${active.id}`}
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -14, opacity: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-2xl"
            >
              <div className="flex flex-wrap items-center gap-2 mb-3 text-[11px] font-medium text-zinc-200">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-accent-400/20 border border-accent-300/35 text-accent-200">
                  <Crown className="w-3 h-3" /> Featured Reel
                </span>
                {active.width > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 backdrop-blur-md font-mono">
                    {active.width}×{active.height}
                  </span>
                )}
                {active.duration > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 backdrop-blur-md font-mono">
                    {formatDuration(active.duration)} LOOP
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 backdrop-blur-md font-mono">
                  {formatBytes(active.size)}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 backdrop-blur-md">
                  <Eye className="w-3 h-3 text-accent-300" /> {(active.views || 0).toLocaleString()}
                </span>
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-extrabold leading-[1.06] tracking-tight text-white drop-shadow-xl">
                {active.title}
              </h1>

              {active.description && (
                <p className="mt-2.5 text-sm sm:text-base text-zinc-200/90 line-clamp-2 max-w-xl leading-relaxed">
                  {active.description}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-zinc-300/85">
                {active.camera && (
                  <span className="inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-accent-300" />
                    {active.camera}
                  </span>
                )}
                {active.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-violet-300" />
                    {active.location}
                  </span>
                )}
              </div>

              {/* Action buttons */}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onOpenLightbox(active)}
                  className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-gradient-to-r from-accent-300 via-accent-400 to-accent-500 text-black font-bold text-sm shadow-xl shadow-accent-500/35 hover:brightness-110 transition"
                >
                  <Expand className="w-4 h-4" />
                  <span>{dict.watchFullscreen}</span>
                </motion.button>

                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={onOpenUpload}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-xl border border-white/20 text-white font-semibold text-sm transition"
                >
                  <Upload className="w-4 h-4 text-accent-300" />
                  <span>{dict.upload}</span>
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.85 }}
                  onClick={() => onToggleFavorite(active)}
                  className={`w-11 h-11 rounded-full backdrop-blur-xl border flex items-center justify-center transition ${
                    active.favorite
                      ? 'bg-rose-500/25 border-rose-400/60 text-rose-300'
                      : 'bg-white/10 border-white/20 text-white hover:bg-white/20'
                  }`}
                  title="Favorite"
                >
                  <Heart className={`w-4 h-4 ${active.favorite ? 'fill-rose-400 text-rose-400' : ''}`} />
                </motion.button>
              </div>
            </motion.div>
          </AnimatePresence>

          {/* Interactive Featured Slide Selector Rail with live progress fill */}
          <div className="flex items-center gap-2.5 overflow-x-auto pb-1 max-w-full lg:max-w-[440px]">
            {featuredItems.map((it, i) => {
              const isCur = i === safeIdx;
              return (
                <motion.button
                  key={it.id}
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    setProgress(0);
                    setActiveIdx(i);
                  }}
                  className={`relative shrink-0 w-24 sm:w-28 h-16 rounded-xl overflow-hidden border transition-all text-left ${
                    isCur
                      ? 'border-accent-300 ring-2 ring-accent-400/40 shadow-lg shadow-accent-500/30 scale-[1.03]'
                      : 'border-white/20 opacity-65 hover:opacity-100'
                  }`}
                >
                  <img
                    src={it.thumbAvailable ? mediaThumbUrl(it.id) : mediaStreamUrl(it.id)}
                    alt={it.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                  <div className="absolute bottom-1.5 left-1.5 right-1.5 text-[10px] font-semibold text-white truncate">
                    {it.title}
                  </div>
                  {isCur && (
                    <div className="absolute top-0 inset-x-0 h-[3px] bg-white/20">
                      <div
                        className="h-full bg-gradient-to-r from-accent-200 via-accent-400 to-violet-400"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  )}
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>

      {/* INFINITE AUTO-SCROLLING FEATURED MARQUEE REEL STRIP (LIVE LOOPING VIDEOS!) */}
      <div className="relative overflow-hidden rounded-2xl py-2">
        <div className="flex items-center justify-between mb-2.5 px-1">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-accent-400">
            <Sparkles className="w-3.5 h-3.5 animate-spin-slow" />
            <span>{dict.featuredReelStrip}</span>
          </div>
          <span className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-zinc-400'}`}>
            Hover to pause · Click to expand
          </span>
        </div>

        {/* Soft edge fade masks */}
        <div
          className="relative overflow-hidden"
          style={{
            WebkitMaskImage: 'linear-gradient(90deg, transparent, black 5%, black 95%, transparent)',
            maskImage: 'linear-gradient(90deg, transparent, black 5%, black 95%, transparent)',
          }}
        >
          <div className="flex gap-3.5 w-max marquee-track animate-marquee-x">
            {marqueeList.map((item, idx) => (
              <button
                key={`${item.id}-${idx}`}
                onClick={() => onOpenLightbox(item)}
                className="group relative w-56 h-32 shrink-0 rounded-2xl overflow-hidden border border-white/12 bg-black shadow-lg hover:border-accent-400/60 transition-all hover:scale-[1.03]"
              >
                {item.type === 'video' ? (
                  <video
                    src={mediaStreamUrl(item.id)}
                    poster={item.thumbAvailable ? mediaThumbUrl(item.id) : undefined}
                    autoPlay
                    muted
                    loop
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                  />
                ) : (
                  <img
                    src={item.thumbAvailable ? mediaThumbUrl(item.id) : mediaStreamUrl(item.id)}
                    alt={item.title}
                    className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-700"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                <div className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-[9px] font-bold uppercase tracking-wider text-accent-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent-400 animate-pulse" />
                  LIVE LOOP
                </div>
                <div className="absolute bottom-2 left-2.5 right-2.5 text-left">
                  <div className="text-xs font-bold text-white truncate">{item.title}</div>
                  <div className="text-[10px] text-zinc-300/80 truncate">{item.location || formatBytes(item.size)}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
