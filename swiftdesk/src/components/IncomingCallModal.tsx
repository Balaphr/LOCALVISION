import React, { useState } from 'react';
import {
  Monitor,
  MousePointerClick,
  Volume2,
  Clipboard,
  FolderSync,
  EyeOff,
  Video,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  X,
  Check,
  Sparkles,
} from 'lucide-react';
import type { IncomingCall, PermissionSet } from '../types';
import { formatDeskId } from '../lib/format';

interface IncomingCallModalProps {
  call: IncomingCall;
  initialPermissions: PermissionSet;
  onAccept: (permissions: PermissionSet, source: 'screen' | 'virtual') => void;
  onReject: () => void;
}

export const IncomingCallModal: React.FC<IncomingCallModalProps> = ({
  call,
  initialPermissions,
  onAccept,
  onReject,
}) => {
  // All WebRTC permissions enabled by default (screen_only session mode is
  // the sole exception: keyboardMouse stays OFF there). Host can still
  // untoggle any item before accepting.
  const [perms, setPerms] = useState<PermissionSet>(() => {
    const base: PermissionSet = {
      audio: true,
      keyboardMouse: true,
      clipboard: true,
      fileManager: true,
      privacyMode: true,
      recordSession: true,
      lockOnEnd: true,
      blockUserInput: true,
      whiteboard: true,
    };
    const merged: PermissionSet = { ...base, ...initialPermissions };
    if (call.requestedMode === 'screen_only') merged.keyboardMouse = false;
    else Object.assign(merged, base);
    return merged;
  });

  const toggle = (k: keyof PermissionSet) => {
    setPerms((p) => ({ ...p, [k]: !p[k] }));
  };

  const items: { key: keyof PermissionSet; label: string; icon: React.FC<{ className?: string }> }[] = [
    { key: 'keyboardMouse', label: 'Pointer & Input', icon: MousePointerClick },
    { key: 'audio', label: 'System Audio', icon: Volume2 },
    { key: 'clipboard', label: 'Clipboard Sync', icon: Clipboard },
    { key: 'fileManager', label: 'File Transfer', icon: FolderSync },
    { key: 'privacyMode', label: 'Privacy Curtain', icon: EyeOff },
    { key: 'recordSession', label: 'Allow Recording', icon: Video },
    { key: 'whiteboard', label: 'Whiteboard Draw', icon: Pencil },
  ];

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#151a24] border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Top alert stripe */}
        <div
          className={`px-5 py-4 flex items-center justify-between ${
            call.unattendedAuthorized
              ? 'bg-emerald-600 text-white'
              : 'bg-brand-500 text-white'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {call.unattendedAuthorized ? (
              <ShieldCheck className="w-5 h-5" />
            ) : (
              <ShieldAlert className="w-5 h-5 animate-bounce" />
            )}
            <div>
              <h3 className="text-sm font-bold leading-tight">
                {call.unattendedAuthorized
                  ? 'Unattended Access Authorized'
                  : 'Incoming Remote Connection'}
              </h3>
              <p className="text-[11px] text-white/85">
                {call.unattendedAuthorized
                  ? 'Password/trusted device verified — choose share source'
                  : 'Another desk would like to connect to your screen'}
              </p>
            </div>
          </div>
          <button
            onClick={onReject}
            className="p-1 rounded-lg hover:bg-white/20 transition-colors"
            title="Dismiss"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Caller Identity */}
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
            <div className="w-11 h-11 rounded-xl bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
              <Monitor className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {call.fromName}
              </div>
              <div className="text-xs font-mono font-semibold text-brand-600 dark:text-brand-400">
                {formatDeskId(call.from)}
                {call.fromAlias ? ` · ${call.fromAlias}` : ''}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {call.fromOs} · Mode:{' '}
                <span className="font-medium capitalize">
                  {call.requestedMode.replace('_', ' ')}
                </span>
              </div>
            </div>
          </div>

          {/* Granular Permission Toggles */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
              Session Permissions
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {items.map((it) => {
                const Icon = it.icon;
                const enabled = perms[it.key];
                return (
                  <button
                    key={it.key}
                    type="button"
                    onClick={() => toggle(it.key)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border text-left transition-all ${
                      enabled
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate flex-1">{it.label}</span>
                    {enabled && <Check className="w-3 h-3 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Embedded previews cannot capture the screen (no display-capture allow) */}
          {typeof window !== 'undefined' && window.self !== window.top && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed flex items-start justify-between gap-2">
              <span>
                <strong>Embedded preview:</strong> the browser will block screen capture here.
                Open SwiftDesk in its own tab first (or install the agent for unattended access).
              </span>
              <button
                onClick={() => window.open(window.location.href, '_blank', 'noopener')}
                className="shrink-0 px-2 py-1 rounded bg-amber-400 text-slate-950 font-bold text-[10.5px]"
              >
                New tab
              </button>
            </div>
          )}

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            {/* PRIMARY: real screen — Desk ID sessions MUST show the target's
                actual screen. Browser picker (Entire Screen / Window / Tab)
                is unavoidable for real capture; user picks the source there.
                Virtual demo canvas stays as an explicit secondary test mode. */}
            <div className="flex gap-2">
              <button
                onClick={() => onAccept(perms, 'screen')}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-colors"
              >
                <Check className="w-4 h-4" />
                <span>Accept &amp; Share My Screen</span>
              </button>
              <button
                onClick={onReject}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
              >
                Dismiss
              </button>
            </div>
            <button
              onClick={() => onAccept(perms, 'virtual')}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11.5px] font-medium text-slate-600 dark:text-slate-300 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-brand-500" />
              <span>Demo test only: virtual desktop (operator sees demo, NOT your real screen)</span>
            </button>
            <p className="text-[11px] leading-snug text-slate-400 dark:text-slate-500">
              Real-screen share: the browser will ask you to pick Entire Screen, Window, or Tab —
              choose Entire Screen for the full desktop. Demo IDs (901 442 810…) always show the
              sandbox workstation.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
