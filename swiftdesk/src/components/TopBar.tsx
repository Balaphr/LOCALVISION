import React from 'react';
import {
  Home,
  X,
  Plus,
  Moon,
  Sun,
  ShieldCheck,
  Settings,
  EyeOff,
  Wifi,
  WifiOff,
  Menu,
  UserCircle2,
  Languages,
} from 'lucide-react';
import type { BrandingConfig, LangCode, SessionTab, UserProfile } from '../types';
import { formatDeskId } from '../lib/format';
import { BrandLogo } from './BrandLogo';
import { t } from '../lib/i18n';

interface TopBarProps {
  sessions: SessionTab[];
  activeTabId: 'home' | string;
  onSelectTab: (id: 'home' | string) => void;
  onCloseTab: (id: string) => void;
  onOpenSettings: () => void;
  relayStatus: 'connecting' | 'online' | 'offline';
  rttMs: number | null;
  onlineCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  lang: LangCode;
  onToggleLang: () => void;
  branding: BrandingConfig;
  user: UserProfile | null;
  onOpenAuth: () => void;
  onToggleMobileMenu: () => void;
  hostingPeerId: string | null;
  onStopHosting: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  sessions,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onOpenSettings,
  relayStatus,
  rttMs,
  onlineCount,
  theme,
  onToggleTheme,
  lang,
  onToggleLang,
  branding,
  user,
  onOpenAuth,
  onToggleMobileMenu,
  hostingPeerId,
  onStopHosting,
}) => {
  const isSessionActive = activeTabId !== 'home';
  const appName = branding?.appName || 'SwiftDesk';

  return (
    <header
      className={`h-11 flex items-center justify-between border-b px-2 select-none shrink-0 z-30 transition-colors ${
        isSessionActive
          ? 'bg-[#0c1017] border-white/10 text-slate-100'
          : 'bg-white dark:bg-[#11151e] border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
      }`}
    >
      {/* Left: Mobile burger + Custom Brand + Dynamic Session Tabs */}
      <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto">
        {!isSessionActive && (
          <button
            onClick={onToggleMobileMenu}
            className="md:hidden p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            title="Menu"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => onSelectTab('home')}
          className="flex items-center gap-2 pl-1.5 pr-2 py-1 rounded-md hover:bg-slate-100/70 dark:hover:bg-white/5 shrink-0"
          title={`${appName} — ${branding?.companyName || 'Bala Software'}`}
        >
          <BrandLogo branding={branding} size="sm" />
          <span className="font-bold text-[13.5px] tracking-tight hidden sm:inline">
            {appName === 'SwiftDesk' ? (
              <>
                Swift<span className="text-brand-500">Desk</span>
              </>
            ) : (
              appName
            )}
          </span>
        </button>

        <div
          className={`h-4 w-px mx-1 shrink-0 ${
            isSessionActive ? 'bg-white/10' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        />

        {/* Home Tab */}
        <button
          onClick={() => onSelectTab('home')}
          className={`flex items-center gap-1.5 px-2.5 h-8 rounded-md text-xs font-medium transition-colors shrink-0 ${
            activeTabId === 'home'
              ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white shadow-inner'
              : isSessionActive
              ? 'text-slate-400 hover:text-white hover:bg-white/10'
              : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/60'
          }`}
        >
          <Home className="w-3.5 h-3.5 text-brand-500" />
          <span>{t(lang, 'home')}</span>
        </button>

        {/* Active Remote Session Tabs */}
        {sessions.map((s) => {
          const active = activeTabId === s.tabId;
          return (
            <div
              key={s.tabId}
              onClick={() => onSelectTab(s.tabId)}
              className={`group flex items-center gap-1.5 pl-2.5 pr-1.5 h-8 rounded-md text-xs font-medium cursor-pointer transition-all shrink-0 max-w-[220px] border ${
                active
                  ? 'bg-[#1a2130] border-brand-500/40 text-white shadow-sm'
                  : isSessionActive
                  ? 'bg-white/5 border-transparent text-slate-300 hover:bg-white/10'
                  : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-slate-300'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  s.status === 'connected'
                    ? 'bg-emerald-500'
                    : s.status === 'connecting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-400'
                }`}
              />
              <span className="truncate">{s.remoteName || formatDeskId(s.remoteId)}</span>
              {s.isPrivacyActive && (
                <span title="Privacy Mode active">
                  <EyeOff className="w-3 h-3 text-amber-400 shrink-0" />
                </span>
              )}
              {s.isRecording && (
                <span
                  className="w-2 h-2 rounded-full bg-red-500 animate-rec shrink-0"
                  title="Recording session"
                />
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(s.tabId);
                }}
                className={`p-0.5 rounded transition-colors ${
                  active
                    ? 'text-slate-400 hover:text-white hover:bg-white/15'
                    : 'text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-black/10 dark:hover:bg-white/10'
                }`}
                title="Close session"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          onClick={() => onSelectTab('home')}
          className={`p-1.5 rounded-md transition-colors shrink-0 ${
            isSessionActive
              ? 'text-slate-400 hover:text-white hover:bg-white/10'
              : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="New remote connection"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right: Hosting + Relay + Language + Account + Theme + Settings */}
      <div className="flex items-center gap-1.5 shrink-0 ml-2">
        {hostingPeerId && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-500/15 border border-brand-500/30 text-brand-500 text-[11px] font-semibold">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-pulse" />
            <span className="hidden lg:inline">
              {t(lang, 'sharingTo')} {formatDeskId(hostingPeerId)}
            </span>
            <button
              onClick={onStopHosting}
              className="ml-1 px-1.5 py-0.5 rounded bg-brand-500 text-white hover:bg-brand-600 text-[10px]"
            >
              {t(lang, 'stop')}
            </button>
          </div>
        )}

        <div
          className={`hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-mono ${
            relayStatus === 'online'
              ? isSessionActive
                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                : 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-500/20'
              : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-500/20'
          }`}
          title={`${onlineCount} peer(s) currently connected to relay`}
        >
          {relayStatus === 'online' ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          <span>
            {relayStatus === 'online'
              ? `${t(lang, 'ready')}${rttMs !== null ? ` · ${rttMs}ms` : ''}`
              : relayStatus === 'connecting'
              ? t(lang, 'connecting')
              : t(lang, 'reconnecting')}
          </span>
        </div>

        <div
          className={`hidden xl:flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium ${
            isSessionActive
              ? 'text-slate-400 bg-white/5'
              : 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800/80'
          }`}
          title="TLS 1.3 Signaling & DTLS-SRTP WebRTC Encryption"
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
          <span>E2EE</span>
        </div>

        {/* EN / தமிழ் Switcher */}
        <button
          onClick={onToggleLang}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors border ${
            isSessionActive
              ? 'bg-white/5 border-white/10 text-slate-200 hover:bg-white/10'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-brand-400'
          }`}
          title="Switch English / Tamil (தமிழ்)"
        >
          <Languages className="w-3 h-3 text-brand-500" />
          <span>{lang === 'en' ? 'தமிழ்' : 'EN'}</span>
        </button>

        {/* User Account / Sign In Button */}
        <button
          onClick={onOpenAuth}
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
            user
              ? isSessionActive
                ? 'bg-brand-500/20 text-brand-300 border border-brand-500/30'
                : 'bg-brand-50 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-500/30'
              : isSessionActive
              ? 'text-slate-300 hover:bg-white/10'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title={user ? `${user.name} (${user.email})` : 'Sign in or create account'}
        >
          {user ? (
            <>
              <span className="w-4 h-4 rounded-full bg-brand-500 text-white text-[9px] font-bold flex items-center justify-center">
                {user.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden sm:inline max-w-[90px] truncate">{user.name.split(' ')[0]}</span>
            </>
          ) : (
            <>
              <UserCircle2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t(lang, 'signIn')}</span>
            </>
          )}
        </button>

        <button
          onClick={onToggleTheme}
          className={`p-1.5 rounded-md transition-colors ${
            isSessionActive
              ? 'text-slate-400 hover:text-white hover:bg-white/10'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        <button
          onClick={onOpenSettings}
          className={`p-1.5 rounded-md transition-colors ${
            isSessionActive
              ? 'text-slate-400 hover:text-white hover:bg-white/10'
              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title={t(lang, 'settings')}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
