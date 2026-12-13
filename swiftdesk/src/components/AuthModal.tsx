import React, { useState } from 'react';
import {
  X,
  Mail,
  Lock,
  User,
  LogOut,
  ShieldCheck,
  KeyRound,
  ArrowRight,
  Languages,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { api } from '../lib/api';
import type { BrandingConfig, LangCode, UserProfile } from '../types';

interface AuthModalProps {
  isGate?: boolean; // full-screen required login lock when requireLogin=true
  user: UserProfile | null;
  branding: BrandingConfig;
  lang: LangCode;
  onToggleLang: () => void;
  onAuthSuccess: (user: UserProfile) => void;
  onLogout: () => void;
  onClose?: () => void;
  onNotify: (title: string, desc?: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isGate = false,
  user,
  branding,
  lang,
  onToggleLang,
  onAuthSuccess,
  onLogout,
  onClose,
  onNotify,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('admin@balasoftware.in');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Change password fields when logged in
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(name, email, password);
      onAuthSuccess(res.user);
      onNotify(
        mode === 'login' ? 'Signed in' : 'Account created',
        `${res.user.name} (${res.user.role})`,
        'success'
      );
      onClose?.();
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.changePassword(curPass, newPass);
      setCurPass('');
      setNewPass('');
      onNotify('Password updated', 'Your scrypt password hash has been rotated.', 'success');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const card = (
    <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141924] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
      <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandLogo branding={branding} size="md" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
              {branding.appName || 'SwiftDesk'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {branding.companyName || 'Bala Software'} · {branding.publicDomain?.replace(/^https?:\/\//, '')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
          >
            <Languages className="w-3 h-3" />
            <span>{lang === 'en' ? 'தமிழ்' : 'EN'}</span>
          </button>
          {!isGate && onClose && (
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {user ? (
        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full bg-brand-500 text-white font-bold text-sm flex items-center justify-center shrink-0">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {user.name}
                </div>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                  {user.email}
                </div>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase shrink-0">
              {user.role}
            </span>
          </div>

          <form onSubmit={handleChangePassword} className="space-y-3 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-slate-200">
              <KeyRound className="w-3.5 h-3.5 text-brand-500" />
              <span>{lang === 'ta' ? 'கடவுச்சொல் மாற்றுக' : 'Change Account Password'}</span>
            </div>
            <input
              type="password"
              required
              value={curPass}
              onChange={(e) => setCurPass(e.target.value)}
              placeholder={lang === 'ta' ? 'தற்போதைய கடவுச்சொல்' : 'Current password'}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newPass}
              onChange={(e) => setNewPass(e.target.value)}
              placeholder={lang === 'ta' ? 'புதிய கடவுச்சொல் (குறைந்தது 6 எழுத்து)' : 'New password (min 6 chars)'}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            {error && <p className="text-red-500 font-medium">{error}</p>}
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold"
            >
              {loading ? 'Updating...' : lang === 'ta' ? 'கடவுச்சொல் புதுப்பி' : 'Update Password'}
            </button>
          </form>

          <button
            onClick={() => {
              onLogout();
              onClose?.();
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-red-200 dark:border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 text-xs font-bold transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{lang === 'ta' ? 'வெளியேறு (Sign Out)' : 'Sign Out'}</span>
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {isGate && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {lang === 'ta'
                  ? 'இந்த சர்வரை அணுக உள்நுழையவும்.'
                  : 'Private server lock is active. Sign in to access remote desks.'}
              </span>
            </div>
          )}

          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`py-1.5 rounded-lg transition-colors ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#141924] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              {lang === 'ta' ? 'உள்நுழைக' : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setEmail('');
                setPassword('');
                setError('');
              }}
              className={`py-1.5 rounded-lg transition-colors ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#141924] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              {lang === 'ta' ? 'புதிய கணக்கு' : 'Create Account'}
            </button>
          </div>

          {mode === 'register' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                {lang === 'ta' ? 'முழுப் பெயர்' : 'Full Name'}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Bala Murugan"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'ta' ? 'மின்னஞ்சல்' : 'Email Address'}
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@balasoftware.in"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {lang === 'ta' ? 'கடவுச்சொல்' : 'Password'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? 'Enter password' : 'Min 6 characters'}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-brand-500"
              />
            </div>
          </div>

          {mode === 'login' && (
            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
              Default admin: <strong className="text-slate-700 dark:text-slate-200">admin@balasoftware.in</strong> /{' '}
              <strong className="text-slate-700 dark:text-slate-200">admin1234</strong>
              <span className="block font-sans text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                Change this password before production use!
              </span>
            </div>
          )}

          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-colors"
          >
            <span>
              {loading
                ? 'Please wait...'
                : mode === 'login'
                ? lang === 'ta'
                  ? 'உள்நுழைக'
                  : 'Sign In'
                : lang === 'ta'
                ? 'கணக்கு உருவாக்கு'
                : 'Create Account'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>
      )}
    </div>
  );

  if (isGate) {
    return (
      <div className="h-screen w-screen flex items-center justify-center p-4 bg-[#f4f6f9] dark:bg-[#0b0e14]">
        {card}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm">
      {card}
    </div>
  );
};
