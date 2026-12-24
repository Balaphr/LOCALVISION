import { memo } from "react";

interface Props { className?: string; }

export const MoiBookLogo = memo(function MoiBookLogo({ className }: Props) {
  return <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <rect x="3" y="3" width="42" height="42" rx="13" fill="var(--mb-pink, #f5c518)" />
    <path d="M12 13.5h10.2c2.2 0 3.8 1.5 3.8 3.8v17.2c0-2.1-1.7-3.5-3.8-3.5H12V13.5Z" fill="var(--mb-surface-raised, #fff9ef)" />
    <path d="M36 13.5H25.8c-2.2 0-3.8 1.5-3.8 3.8v17.2c0-2.1 1.7-3.5 3.8-3.5H36V13.5Z" fill="var(--mb-surface-soft, #f5ead8)" />
    <path d="M16 18h6M16 22h6M27 18h5M27 22h5" stroke="var(--mb-pink-bright, #7a5200)" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="35" cy="12" r="6" fill="var(--mb-surface-raised, #fff9ef)" stroke="var(--mb-pink-bright, #7a5200)" strokeWidth="2" />
    <path d="m32.2 12 1.8 1.8 3.8-4" fill="none" stroke="var(--mb-pink-bright, #7a5200)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
});
