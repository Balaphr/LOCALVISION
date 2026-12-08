/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Syne', 'Plus Jakarta Sans', 'Noto Sans Tamil', 'sans-serif'],
        serif: ['Playfair Display', 'Georgia', 'serif'],
        sans: ['Plus Jakarta Sans', 'Inter', 'Noto Sans Tamil', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        accent: {
          50: 'rgb(var(--accent-50) / <alpha-value>)',
          100: 'rgb(var(--accent-100) / <alpha-value>)',
          200: 'rgb(var(--accent-200) / <alpha-value>)',
          300: 'rgb(var(--accent-300) / <alpha-value>)',
          400: 'rgb(var(--accent-400) / <alpha-value>)',
          500: 'rgb(var(--accent-500) / <alpha-value>)',
          600: 'rgb(var(--accent-600) / <alpha-value>)',
          700: 'rgb(var(--accent-700) / <alpha-value>)',
          800: 'rgb(var(--accent-800) / <alpha-value>)',
          900: 'rgb(var(--accent-900) / <alpha-value>)',
        },
        gold: {
          300: '#f5dc99',
          400: '#e8c167',
          500: '#d4a33d',
        },
      },
      animation: {
        'aurora-slow': 'auroraShift 18s ease-in-out infinite alternate',
        'marquee-x': 'marqueeX 38s linear infinite',
        'marquee-x-slow': 'marqueeX 52s linear infinite',
        'eq-1': 'eqBar 0.72s ease-in-out infinite alternate',
        'eq-2': 'eqBar 0.52s ease-in-out 0.15s infinite alternate',
        'eq-3': 'eqBar 0.88s ease-in-out 0.3s infinite alternate',
        'eq-4': 'eqBar 0.62s ease-in-out 0.08s infinite alternate',
        'shimmer': 'shimmerSlide 2.8s linear infinite',
        'spin-slow': 'spin 18s linear infinite',
        'float-y': 'floatY 6s ease-in-out infinite',
        'pulse-ring': 'pulseRing 2.2s cubic-bezier(0.22, 1, 0.36, 1) infinite',
      },
      keyframes: {
        auroraShift: {
          '0%': { transform: 'translate3d(-6%, -4%, 0) scale(1) rotate(0deg)' },
          '50%': { transform: 'translate3d(4%, 6%, 0) scale(1.08) rotate(3deg)' },
          '100%': { transform: 'translate3d(-3%, 2%, 0) scale(1.03) rotate(-2deg)' },
        },
        marqueeX: {
          '0%': { transform: 'translate3d(0, 0, 0)' },
          '100%': { transform: 'translate3d(-50%, 0, 0)' },
        },
        eqBar: {
          '0%': { transform: 'scaleY(0.22)' },
          '100%': { transform: 'scaleY(1)' },
        },
        shimmerSlide: {
          '0%': { backgroundPosition: '-200% center' },
          '100%': { backgroundPosition: '200% center' },
        },
        floatY: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        pulseRing: {
          '0%': { transform: 'scale(0.95)', opacity: '0.75' },
          '100%': { transform: 'scale(1.65)', opacity: '0' },
        },
      },
    },
  },
  plugins: [],
};
