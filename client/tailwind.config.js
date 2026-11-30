/* Helloooo v2 scales built around the logo colours. */
const brandPurple = {
  50: '#F4EFFF', 100: '#E9DFFF', 200: '#D3BFFF', 300: '#B897FF', 400: '#9466FF',
  500: '#6E2CF2', 600: '#5A1ED1', 700: '#4816A8', 800: '#42128F', 900: '#380E63', 950: '#1E0838',
};
const coral = {
  50: '#FFF1F1', 100: '#FFE1E0', 200: '#FFC4C3', 300: '#FF9F9D', 400: '#FF7C79',
  500: '#FF5E5B', 600: '#E8433F', 700: '#C2302D', 800: '#9C2725', 900: '#7E2321', 950: '#450E0D',
};
const sunny = {
  50: '#FFFBEB', 100: '#FFF1C2', 200: '#FFE699', 300: '#FFD84D', 400: '#FFC800',
  500: '#F0B400', 600: '#C99700', 700: '#9E7600', 800: '#7A5B00', 900: '#5C4400', 950: '#332600',
};

/* rose stays the "danger" scale: 500+ are deep enough for white text (4.8:1). */
const roseDanger = { ...coral, 500: '#D92D3A', 600: '#C0242F', 700: '#9E1D27' };

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Outfit', 'system-ui', 'sans-serif'],
        display: ['Syne', 'Outfit', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      colors: {
        /* Helloooo v2 brand palette (from the logo). Legacy names are remapped so
           existing utility classes pick up the new identity without churn. */
        /* "white" follows the theme ink: real white in dark mode, deep plum in
           light mode (theme-light.css sets --hl-ink-rgb). Translucent
           white-on-dark utilities (bg-white/5, border-white/10, text-white/60)
           therefore read as plum-on-light without touching every component. */
        white: 'rgb(var(--hl-ink-rgb, 255 255 255) / <alpha-value>)',
        brand: {
          purple: '#6E2CF2',
          coral: '#FF5E5B',
          yellow: '#FFC800',
          plum: '#380E63',
          offwhite: '#F7F6F2',
        },
        hl: brandPurple,
        realm: {
          void: '#0B0614',
          surface: '#140B24',
          card: '#1B1030',
          border: 'rgba(184, 151, 255, 0.14)',
          muted: 'rgba(247, 246, 242, 0.62)',
          teal: '#B897FF',
          mint: '#D3BFFF',
          coral: '#FF7C79',
          gold: '#FFC800',
          amber: '#FFC800',
          glow: 'rgba(184, 151, 255, 0.18)',
        },
        violet: brandPurple,
        purple: brandPurple,
        indigo: brandPurple,
        fuchsia: coral,
        pink: coral,
        rose: roseDanger,
        amber: sunny,
        yellow: sunny,
        teal: brandPurple,
        cyan: brandPurple,
        sky: brandPurple,
        blue: brandPurple,
      },
      backgroundImage: {
        'gradient-accent': 'linear-gradient(135deg, #6E2CF2, #FF5E5B)',
        'gradient-teal': 'linear-gradient(135deg, #9466FF, #B897FF)',
        'gradient-hero': 'radial-gradient(ellipse 80% 60% at 50% -20%, rgba(184,151,255,0.18), transparent)',
        'mm-noise':
          'radial-gradient(ellipse 100% 80% at 50% -20%, rgba(110,44,242,0.2), transparent 55%)',
      },
      animation: {
        'fade-in': 'fade-in 0.6s ease-out both',
        'fade-in-up': 'fade-in-up 0.6s ease-out both',
        'pulse-ring': 'pulse-ring 1.8s cubic-bezier(0.215, 0.61, 0.355, 1) infinite',
        'bounce-dot': 'bounce-dot 1.2s ease-in-out infinite',
        'slide-in-right': 'slide-in-right 0.4s ease-out both',
        'message-pop': 'message-pop 0.25s ease-out both',
        'gradient-shift': 'gradient-shift 3s ease infinite',
        connecting: 'connecting-pulse 2s ease infinite',
        shimmer: 'shimmer 1.5s linear infinite',
        'dot-pulse': 'dot-pulse 3s ease-in-out infinite',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'fade-in-up': {
          from: { opacity: '0', transform: 'translateY(24px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.95)', opacity: '0.8' },
          '70%': { transform: 'scale(1.15)', opacity: '0' },
          '100%': { transform: 'scale(1.15)', opacity: '0' },
        },
        'bounce-dot': {
          '0%, 100%': { transform: 'translateY(0)', opacity: '0.5' },
          '50%': { transform: 'translateY(-8px)', opacity: '1' },
        },
        'slide-in-right': {
          from: { opacity: '0', transform: 'translateX(30px)' },
          to: { opacity: '1', transform: 'translateX(0)' },
        },
        'message-pop': {
          from: { opacity: '0', transform: 'translateY(8px) scale(0.96)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'gradient-shift': {
          '0%, 100%': { backgroundPosition: '0% 50%' },
          '50%': { backgroundPosition: '100% 50%' },
        },
        'connecting-pulse': {
          '0%, 100%': { boxShadow: '0 0 0 0 rgba(184, 151, 255, 0.5)' },
          '50%': { boxShadow: '0 0 0 16px rgba(184, 151, 255, 0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'dot-pulse': {
          '0%, 100%': { opacity: '0.3', transform: 'scale(1)' },
          '50%': { opacity: '0.9', transform: 'scale(1.2)' },
        },
      },
      boxShadow: {
        'glow-indigo': '0 0 22px rgba(184, 151, 255, 0.32)',
        'glow-teal': '0 0 20px rgba(184, 151, 255, 0.3)',
        'glow-red': '0 0 20px rgba(255, 94, 91, 0.3)',
        card: '0 8px 32px rgba(0, 0, 0, 0.4)',
      },
    },
  },
  plugins: [],
};
