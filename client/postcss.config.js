import lightTheme from './postcss-light-theme.js';

export default {
  plugins: [
    (await import('tailwindcss')).default(),
    lightTheme(),
    (await import('autoprefixer')).default(),
  ],
};
