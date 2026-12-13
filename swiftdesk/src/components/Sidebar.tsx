import React from 'react';
import {
  Zap,
  BookUser,
  KeyRound,
  Video,
  FolderSync,
  Download,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { BrandingConfig, LangCode, NavSection } from '../types';
import { t } from '../lib/i18n';

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  recordingsCount: number;
  devicesCount: number;
  unattendedEnabled: boolean;
  agentsCount: number;
  lang: LangCode;
  branding: BrandingConfig;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  active,
  onSelect,
  recordingsCount,
  devicesCount,
  unattendedEnabled,
  agentsCount,
  lang,
  branding,
  mobileOpen,
  onCloseMobile,
}) => {
  const items: {
    id: NavSection;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: string | number;
    badgeTone?: 'red' | 'emerald' | 'slate';
  }[] = [
    { id: 'home', label: t(lang, 'connect'), icon: Zap },
    {
      id: 'address-book',
      label: t(lang, 'addressBook'),
      icon: BookUser,
      badge: devicesCount || undefined,
      badgeTone: 'slate',
    },
    {
      id: 'unattended',
      label: t(lang, 'unattended'),
      icon: KeyRound,
      badge: unattendedEnabled ? 'ON' : undefined,
      badgeTone: 'emerald',
    },
    {
      id: 'recordings',
      label: t(lang, 'recordings'),
      icon: Video,
      badge: recordingsCount > 0 ? recordingsCount : undefined,
      badgeTone: 'red',
    },
    { id: 'files', label: t(lang, 'fileTransfer'), icon: FolderSync },
    {
      id: 'download',
      label: t(lang, 'downloadCenter'),
      icon: Download,
      badge: 'NEW',
      badgeTone: 'emerald',
    },
    {
      id: 'agent',
      label: t(lang, 'nativeAgent'),
      icon: Download,
      badge: agentsCount > 0 ? `${agentsCount} live` : undefined,
      badgeTone: 'emerald',
    },
    { id: 'settings', label: t(lang, 'settings'), icon: Settings },
  ];

  const navContent = (
    <div className="flex flex-col h-full justify-between py-3 px-2.5 bg-white dark:bg-[#11151e] border-r border-slate-200 dark:border-slate-800 w-[222px]">
      <div>
        <div className="flex items-center justify-between px-2 pb-2 mb-1 md:hidden">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Menu
          </span>
          <button
            onClick={onCloseMobile}
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onSelect(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[12.5px] font-medium transition-all text-left ${
                  isActive
                    ? 'bg-brand-50 dark:bg-brand-500/15 text-brand-600 dark:text-brand-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-brand-500' : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold leading-none shrink-0 ${
                      item.badgeTone === 'emerald'
                        ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : item.badgeTone === 'red'
                        ? 'bg-brand-100 dark:bg-brand-500/25 text-brand-600 dark:text-brand-300'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Security & Brand card */}
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          <span className="leading-tight">{t(lang, 'zeroTrust')}</span>
        </div>
        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
          {t(lang, 'zeroTrustDesc')}
        </p>
        <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-[10px] font-mono text-slate-400 gap-1">
          <span className="truncate">{branding?.companyName || 'Bala Software'}</span>
          <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0">
            /swiftdesk
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden md:block shrink-0 h-full">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="relative z-10 h-full shadow-2xl">{navContent}</div>
        </div>
      )}
    </>
  );
};
