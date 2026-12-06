/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#eff6ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          800: '#1e40af',
          900: '#1e3a8a',
        },
        navy: '#0F172A',
        appbg: '#F4F6F8',
      },
      // Text only (WCAG 2.1 AA, 4.5:1): these stock text shades fail on the app
      // background (#F4F6F8) and on their own tinted badges (green-50, amber-100, red-50). Backgrounds and borders keep
      // the stock shades. Found by axe on the staff and family pages, 2026-12-06.
      textColor: {
        slate: { 400: '#616d80', 500: '#4f5b6e' },
        gray:   { 500: '#555f6d' },
        green:  { 400: '#15803d', 500: '#15803d', 600: '#15803d' },
        amber:  { 400: '#b45309', 500: '#b45309', 600: '#b45309' },
        red:    { 400: '#b91c1c', 500: '#b91c1c', 600: '#b91c1c' },
        blue:   { 400: '#1d4ed8', 500: '#1d4ed8' },
        purple: { 500: '#7e22ce' },
        brand:  { 400: '#2563eb', 500: '#2563eb' },
      },
      borderRadius: {
        card: '16px',
        btn: '10px',
      },
      boxShadow: {
        card: '0 1px 3px 0 rgba(0,0,0,0.07), 0 1px 2px -1px rgba(0,0,0,0.05)',
        'card-md': '0 4px 6px -1px rgba(0,0,0,0.07), 0 2px 4px -2px rgba(0,0,0,0.05)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
