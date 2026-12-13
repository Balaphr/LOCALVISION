export interface BrandPreset {
  name: string;
  hex: string;
}

export const BRAND_PRESETS: BrandPreset[] = [
  { name: 'AnyDesk Coral Red', hex: '#ef443b' },
  { name: 'Bala Royal Blue', hex: '#2563eb' },
  { name: 'Emerald Relay', hex: '#059669' },
  { name: 'Indigo Pro', hex: '#4f46e5' },
  { name: 'Violet Studio', hex: '#7c3aed' },
  { name: 'Amber Shield', hex: '#d97706' },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [239, 68, 59];
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function mix(
  c1: [number, number, number],
  c2: [number, number, number],
  weight: number
): string {
  const r = Math.round(c1[0] * (1 - weight) + c2[0] * weight);
  const g = Math.round(c1[1] * (1 - weight) + c2[1] * weight);
  const b = Math.round(c1[2] * (1 - weight) + c2[2] * weight);
  return `${r} ${g} ${b}`;
}

export function applyBrandColor(hex: string) {
  if (typeof document === 'undefined') return;
  const base = hexToRgb(hex || '#ef443b');
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [10, 12, 18];
  const root = document.documentElement.style;
  root.setProperty('--brand-50', mix(base, white, 0.92));
  root.setProperty('--brand-100', mix(base, white, 0.82));
  root.setProperty('--brand-200', mix(base, white, 0.68));
  root.setProperty('--brand-300', mix(base, white, 0.48));
  root.setProperty('--brand-400', mix(base, white, 0.22));
  root.setProperty('--brand-500', `${base[0]} ${base[1]} ${base[2]}`);
  root.setProperty('--brand-600', mix(base, black, 0.14));
  root.setProperty('--brand-700', mix(base, black, 0.28));
  root.setProperty('--brand-800', mix(base, black, 0.42));
  root.setProperty('--brand-900', mix(base, black, 0.56));
}
