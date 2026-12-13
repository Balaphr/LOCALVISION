import React from 'react';
import type { BrandingConfig } from '../types';

interface BrandLogoProps {
  branding?: BrandingConfig;
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ branding, size = 'sm' }) => {
  const box =
    size === 'lg'
      ? 'w-12 h-12 rounded-2xl'
      : size === 'md'
      ? 'w-8 h-8 rounded-xl'
      : 'w-6 h-6 rounded-md';
  const icon = size === 'lg' ? 'w-7 h-7' : size === 'md' ? 'w-5 h-5' : 'w-4 h-4';

  if (branding?.logoDataUrl) {
    return (
      <span
        className={`${box} overflow-hidden flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shrink-0 shadow-xs`}
      >
        <img
          src={branding.logoDataUrl}
          alt={branding.appName || 'SwiftDesk'}
          className="w-full h-full object-contain p-0.5"
        />
      </span>
    );
  }

  return (
    <span
      className={`${box} bg-brand-500 flex items-center justify-center shadow-sm shadow-brand-500/30 shrink-0`}
    >
      <svg viewBox="0 0 64 64" className={icon} fill="none">
        <path d="M25 14L43 32L25 50L7 32Z" fill="white" />
        <path d="M40 14L58 32L40 50L33 43L44 32L33 21Z" fill="white" fillOpacity="0.86" />
      </svg>
    </span>
  );
};
