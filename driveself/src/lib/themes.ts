import type { AccentPreset, ThemePreset } from '../types';

export const ACCENT_PALETTES: Record<
  AccentPreset,
  {
    name: string;
    swatch: string;
    secondary: string;
    vars: Record<string, string>;
  }
> = {
  gold: {
    name: 'Champagne Gold',
    swatch: '#e8c167',
    secondary: '139 92 246',
    vars: {
      '--accent-50': '254 251 240',
      '--accent-100': '252 243 212',
      '--accent-200': '248 228 164',
      '--accent-300': '243 207 110',
      '--accent-400': '234 182 68',
      '--accent-500': '218 158 46',
      '--accent-600': '186 125 32',
      '--accent-700': '148 94 26',
      '--accent-800': '118 74 26',
      '--accent-900': '96 60 24',
      '--glow-secondary': '139 92 246',
    },
  },
  violet: {
    name: 'Royal Violet',
    swatch: '#a78bfa',
    secondary: '236 72 153',
    vars: {
      '--accent-50': '245 243 255',
      '--accent-100': '237 233 254',
      '--accent-200': '221 214 254',
      '--accent-300': '196 181 253',
      '--accent-400': '167 139 250',
      '--accent-500': '139 92 246',
      '--accent-600': '124 58 237',
      '--accent-700': '109 40 217',
      '--accent-800': '91 33 182',
      '--accent-900': '76 29 149',
      '--glow-secondary': '236 72 153',
    },
  },
  cyan: {
    name: 'Arctic Cyan',
    swatch: '#22d3ee',
    secondary: '99 102 241',
    vars: {
      '--accent-50': '236 254 255',
      '--accent-100': '207 250 254',
      '--accent-200': '165 243 252',
      '--accent-300': '103 232 249',
      '--accent-400': '34 211 238',
      '--accent-500': '6 182 212',
      '--accent-600': '8 145 178',
      '--accent-700': '14 116 144',
      '--accent-800': '21 94 117',
      '--accent-900': '22 78 99',
      '--glow-secondary': '99 102 241',
    },
  },
  rose: {
    name: 'Crimson Velvet',
    swatch: '#fb7185',
    secondary: '245 158 11',
    vars: {
      '--accent-50': '255 241 242',
      '--accent-100': '255 228 230',
      '--accent-200': '254 205 211',
      '--accent-300': '253 164 175',
      '--accent-400': '251 113 133',
      '--accent-500': '244 63 94',
      '--accent-600': '225 29 72',
      '--accent-700': '190 18 60',
      '--accent-800': '159 18 57',
      '--accent-900': '136 19 55',
      '--glow-secondary': '245 158 11',
    },
  },
  emerald: {
    name: 'Aurora Emerald',
    swatch: '#34d399',
    secondary: '56 189 248',
    vars: {
      '--accent-50': '236 253 245',
      '--accent-100': '209 250 229',
      '--accent-200': '167 243 208',
      '--accent-300': '110 231 183',
      '--accent-400': '52 211 153',
      '--accent-500': '16 185 129',
      '--accent-600': '5 150 105',
      '--accent-700': '4 120 87',
      '--accent-800': '6 95 70',
      '--accent-900': '6 78 59',
      '--glow-secondary': '56 189 248',
    },
  },
};

export const THEME_STYLES: Record<
  ThemePreset,
  {
    name: string;
    bg: string;
    surface: string;
    isLight: boolean;
    orb1: string;
    orb2: string;
    orb3: string;
  }
> = {
  obsidian: {
    name: 'Obsidian Cinema',
    bg: '#05060b',
    surface: '#0c0f18',
    isLight: false,
    orb1: 'rgba(218, 158, 46, 0.16)',
    orb2: 'rgba(124, 58, 237, 0.14)',
    orb3: 'rgba(56, 189, 248, 0.10)',
  },
  midnight: {
    name: 'Midnight Sapphire',
    bg: '#040914',
    surface: '#091326',
    isLight: false,
    orb1: 'rgba(56, 189, 248, 0.16)',
    orb2: 'rgba(99, 102, 241, 0.15)',
    orb3: 'rgba(234, 182, 68, 0.10)',
  },
  velvet: {
    name: 'Noir Velvet',
    bg: '#09040c',
    surface: '#14091a',
    isLight: false,
    orb1: 'rgba(217, 70, 239, 0.15)',
    orb2: 'rgba(244, 63, 94, 0.13)',
    orb3: 'rgba(234, 182, 68, 0.11)',
  },
  pearl: {
    name: 'Gallery Pearl',
    bg: '#f4f2ed',
    surface: '#ffffff',
    isLight: true,
    orb1: 'rgba(218, 158, 46, 0.14)',
    orb2: 'rgba(139, 92, 246, 0.10)',
    orb3: 'rgba(14, 165, 233, 0.08)',
  },
};

export function applyThemeVars(accent: AccentPreset, theme: ThemePreset, animLevel: string) {
  const root = document.documentElement;
  const pal = ACCENT_PALETTES[accent] || ACCENT_PALETTES.gold;
  for (const [k, v] of Object.entries(pal.vars)) {
    root.style.setProperty(k, v);
  }
  const t = THEME_STYLES[theme] || THEME_STYLES.obsidian;
  document.body.style.backgroundColor = t.bg;
  root.classList.toggle('dark', !t.isLight);
  root.classList.toggle('anim-reduced', animLevel === 'reduced');
}
