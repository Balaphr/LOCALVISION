import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Play, Sparkles } from 'lucide-react';

interface Props {
  visible: boolean;
  brandName: string;
  tagline: string;
  onDone: () => void;
}

export const IntroPreloader: React.FC<Props> = ({ visible, brandName, tagline, onDone }) => {
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(onDone, 950);
    return () => clearTimeout(t);
  }, [visible, onDone]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="preloader"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.06 }}
          transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
          onClick={onDone}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#04050a] cursor-pointer overflow-hidden"
        >
          {/* Animated radial iris glow */}
          <motion.div
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: [0.4, 1.25, 1.05], opacity: [0, 0.85, 0.55] }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
            className="absolute w-[420px] h-[420px] rounded-full blur-3xl pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, rgb(var(--accent-400) / 0.35), rgb(var(--glow-secondary) / 0.22) 48%, transparent 72%)',
            }}
          />

          {/* Dual spinning lens aperture rings */}
          <div className="relative w-28 h-28 flex items-center justify-center">
            <motion.div
              initial={{ scale: 0.5, rotate: -90, opacity: 0 }}
              animate={{ scale: 1, rotate: 270, opacity: 1 }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  'conic-gradient(from 0deg, transparent 0%, rgb(var(--accent-300)) 35%, transparent 55%, rgb(var(--glow-secondary)) 85%, transparent 100%)',
                padding: '2px',
                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                WebkitMaskComposite: 'xor',
                maskComposite: 'exclude',
              }}
            />
            <motion.div
              initial={{ scale: 0.7, rotate: 90, opacity: 0 }}
              animate={{ scale: 1, rotate: -180, opacity: 0.7 }}
              transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-2.5 rounded-full border border-white/15 border-dashed"
            />
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.45, delay: 0.1, type: 'spring', stiffness: 260, damping: 18 }}
              className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-accent-300 via-accent-500 to-violet-600 flex items-center justify-center shadow-2xl shadow-accent-500/40"
            >
              <Play className="w-7 h-7 text-black fill-black translate-x-0.5" />
            </motion.div>
          </div>

          <motion.div
            initial={{ y: 18, opacity: 0, letterSpacing: '0.35em' }}
            animate={{ y: 0, opacity: 1, letterSpacing: '0.14em' }}
            transition={{ duration: 0.55, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
            className="mt-6 font-display text-3xl sm:text-4xl font-extrabold uppercase text-grand-gradient"
          >
            {brandName}
          </motion.div>

          <motion.div
            initial={{ y: 10, opacity: 0 }}
            animate={{ y: 0, opacity: 0.75 }}
            transition={{ duration: 0.45, delay: 0.28 }}
            className="mt-2 flex items-center gap-2 text-xs uppercase tracking-[0.28em] text-zinc-300"
          >
            <Sparkles className="w-3.5 h-3.5 text-accent-300" />
            <span>{tagline}</span>
          </motion.div>

          {/* Animated gold sweep bar */}
          <div className="mt-7 w-44 h-0.5 rounded-full bg-white/10 overflow-hidden">
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: '0%' }}
              transition={{ duration: 0.82, ease: [0.22, 1, 0.36, 1] }}
              className="h-full bg-gradient-to-r from-accent-300 via-accent-500 to-violet-400"
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
