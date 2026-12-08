import React from 'react';
import type { AnimationLevel, ThemePreset } from '../types';
import { THEME_STYLES } from '../lib/themes';

interface Props {
  enabled: boolean;
  level: AnimationLevel;
  theme: ThemePreset;
}

// A static, lightweight vector landscape replaces the particle canvas and
// animated blurred orbs. No animation frame loop or mouse tracking is needed.
export const AmbientCanvas: React.FC<Props> = ({ enabled, theme }) => {
  if (!enabled) return null;
  const light = THEME_STYLES[theme]?.isLight;
  return (
    <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
      <svg className="absolute inset-0 w-full h-full" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="mountain-sky" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={light ? '#d7d9ed' : '#11112b'} />
            <stop offset="0.48" stopColor={light ? '#f0d4cb' : '#382044'} />
            <stop offset="1" stopColor={light ? '#dbebed' : '#123540'} />
          </linearGradient>
          <linearGradient id="mountain-distant" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={light ? '#a49abb' : '#79547e'} />
            <stop offset="1" stopColor={light ? '#ccc6d1' : '#24223f'} />
          </linearGradient>
          <linearGradient id="mountain-near" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor={light ? '#8faeb4' : '#274b57'} />
            <stop offset="0.5" stopColor={light ? '#a8a2b9' : '#343353'} />
            <stop offset="1" stopColor={light ? '#d0bac4' : '#151b31'} />
          </linearGradient>
          <linearGradient id="mountain-fade" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={light ? '#f4f2ed' : '#08090f'} stopOpacity=".14" />
            <stop offset="1" stopColor={light ? '#f4f2ed' : '#08090f'} stopOpacity=".78" />
          </linearGradient>
        </defs>
        <rect width="1440" height="900" fill="url(#mountain-sky)" />
        <circle cx="1110" cy="210" r="90" fill={light ? '#fff1c6' : '#e2a96c'} opacity={light ? '.35' : '.19'} />
        <path d="M0 580 L135 451 224 509 395 286 545 475 644 367 785 535 930 330 1082 511 1209 384 1440 566 V900 H0Z" fill="url(#mountain-distant)" />
        <path d="M0 679 L156 543 245 612 397 429 526 579 676 467 789 636 960 453 1090 595 1245 494 1440 642 V900 H0Z" fill="url(#mountain-near)" />
        <path d="M0 754 L170 641 298 705 430 589 587 732 735 606 876 734 1021 612 1191 727 1306 624 1440 710 V900 H0Z" fill={light ? '#91a5ac' : '#141d31'} opacity=".8" />
        <rect width="1440" height="900" fill="url(#mountain-fade)" />
      </svg>
    </div>
  );
};
