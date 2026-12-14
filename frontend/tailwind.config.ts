import type { Config } from 'tailwindcss';
import typography from '@tailwindcss/typography';

const SHADES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
/** Escala de cor ligada a CSS vars (padrão em globals.css; o admin sobrescreve em .admin-theme). */
const varScale = (name: string) =>
  Object.fromEntries(SHADES.map((s) => [s, `rgb(var(--tk-${name}-${s}) / <alpha-value>)`]));
const tk = (name: string) => `rgb(var(--tk-${name}) / <alpha-value>)`;

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        cdl: {
          blue: tk('cdl-blue'),
          'blue-dark': tk('cdl-blue-dark'),
          'blue-light': tk('cdl-blue-light'),
          gray: tk('cdl-gray'),
          'gray-text': tk('cdl-gray-text'),
        },
        gray: varScale('gray'),
        neutral: varScale('neutral'),
        slate: varScale('slate'),
        emerald: varScale('emerald'),
        green: varScale('green'),
        blue: varScale('blue'),
        indigo: varScale('indigo'),
        sky: varScale('sky'),
        /* Paleta do painel admin */
        cobalto: { DEFAULT: '#1D3FD6', dark: '#1833B0', soft: '#EEF2FE' },
        menta: { DEFAULT: '#2ED1A2', dark: '#178A6B', soft: '#E9FBF5' },
        noite: '#0B1220',
        gelo: '#F2F4FB',
      },
      fontFamily: {
        sans: ['var(--font-geist-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'var(--font-geist-sans)', 'system-ui', 'sans-serif'],
      },
      animation: {
        'fade-in': 'fadeIn 0.4s ease-out',
        'slide-up': 'slideUp 0.5s ease-out',
      },
      keyframes: {
        fadeIn: { from: { opacity: '0' }, to: { opacity: '1' } },
        slideUp: { from: { opacity: '0', transform: 'translateY(12px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
      },
    },
  },
  plugins: [typography],
};

export default config;
