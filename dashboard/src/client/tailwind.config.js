/** @type {import('tailwindcss').Config} */
// Every colour has a meaning and lives in index.css, once for the dark and once for the light look.
const c = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;
const colours = ['page', 'side', 'surface', 'inset', 'raise', 'line', 'line-strong', 'ink', 'muted', 'subtle', 'faint', 'act', 'act-hover', 'act-ink', 'ok', 'warn', 'bad', 'info', 'violet', 'accent', 'term', 'term-ink'];
const sans = ['IBM Plex Sans Arabic', 'system-ui', 'sans-serif'];

module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: Object.fromEntries(colours.map((n) => [n, c(n)])),
      fontFamily: { sans, head: ['Alexandria Variable', ...sans], code: ['JetBrains Mono', 'IBM Plex Sans Arabic', 'ui-monospace', 'monospace'] },
      // Arabic letters reach higher and lower than Latin ones: a little more room between the lines
      fontSize: { xs: ['0.8125rem', '1.3rem'], sm: ['0.875rem', '1.45rem'], base: ['1rem', '1.7rem'], lg: ['1.125rem', '1.8rem'], xl: ['1.3125rem', '1.95rem'], '2xl': ['1.5625rem', '2.2rem'], '3xl': ['1.9375rem', '2.6rem'] },
      borderRadius: { sm: '0.5rem', DEFAULT: '0.5rem', md: '0.625rem', lg: '0.875rem', xl: '1.125rem' },
    },
  },
  plugins: [require('@tailwindcss/forms')({ strategy: 'base' })],
};
