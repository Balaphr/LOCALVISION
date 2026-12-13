import React, { useEffect } from 'react';
import { EyeOff, Shield, Unlock } from 'lucide-react';
import { formatDeskId } from '../lib/format';
import { BrandLogo } from './BrandLogo';
import type { BrandingConfig } from '../types';

interface PrivacyCurtainProps {
  active: boolean;
  operatorId: string;
  message: string;
  branding?: BrandingConfig;
  onUnlock: () => void;
}

export const PrivacyCurtain: React.FC<PrivacyCurtainProps> = ({
  active,
  operatorId,
  message,
  branding,
  onUnlock,
}) => {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.altKey && e.key.toLowerCase() === 'p') || e.key === 'Escape') {
        e.preventDefault();
        onUnlock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, onUnlock]);

  if (!active) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-[#04060a] text-slate-200 flex flex-col items-center justify-center p-6 select-none">
      <div className="max-w-md w-full text-center space-y-5">
        <div className="flex items-center justify-center gap-3">
          <BrandLogo branding={branding} size="lg" />
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <EyeOff className="w-6 h-6" />
          </div>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 text-[11px] font-semibold uppercase tracking-wider">
          <Shield className="w-3.5 h-3.5" />
          <span>{branding?.appName || 'SwiftDesk'} Privacy Mode Active</span>
        </div>
        <h2 className="text-xl font-bold text-white">Local Screen Hidden</h2>
        <p className="text-sm text-slate-400 leading-relaxed">
          {message || 'Your screen is currently hidden by the authorized remote operator.'}
        </p>
        <div className="text-xs font-mono text-slate-500">
          Operator ID: {formatDeskId(operatorId)} · {branding?.companyName || 'Bala Software'}
        </div>
        <div className="pt-3">
          <button
            onClick={onUnlock}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-300 transition-colors"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>Emergency Unlock (Ctrl + Alt + P)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
