import React, { useState } from 'react';
import { KeyRound, Lock, X, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { formatDeskId } from '../lib/format';

interface PasswordPromptModalProps {
  targetId: string;
  targetName: string;
  hint?: string;
  error?: string;
  loading?: boolean;
  onSubmit: (password: string) => void;
  onCancel: () => void;
  onInteractiveFallback?: () => void;
}

export const PasswordPromptModal: React.FC<PasswordPromptModalProps> = ({
  targetId,
  targetName,
  hint,
  error,
  loading,
  onSubmit,
  onCancel,
  onInteractiveFallback,
}) => {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    onSubmit(password);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#151a24] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Authorization Required
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {targetName} · <span className="font-mono">{formatDeskId(targetId)}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onCancel}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            This machine has <strong>Unattended Access</strong> enabled. Enter the remote access
            password or PIN to connect immediately without waiting.
          </p>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
              Unattended Password / PIN
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
                placeholder="Enter password..."
                className="w-full pl-9 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500 font-mono"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {hint && (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1.5 font-medium">
                Hint: {hint}
              </p>
            )}
            {error && (
              <p className="text-[11px] text-red-500 mt-1.5 font-medium">{error}</p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <button
              type="submit"
              disabled={loading || !password.trim()}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-xs font-bold transition-colors"
            >
              <span>{loading ? 'Verifying scrypt hash...' : 'Unlock & Connect'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            {onInteractiveFallback && (
              <button
                type="button"
                onClick={onInteractiveFallback}
                className="w-full py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Request Interactive Accept Instead
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
