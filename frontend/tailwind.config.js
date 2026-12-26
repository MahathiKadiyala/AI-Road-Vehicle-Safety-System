/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eff6ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          500: '#3b82f6',
          600: '#2563eb',
          700: '#1d4ed8',
          900: '#1e3a8a',
        },
        hazard: {
          low: '#10b981',
          medium: '#f59e0b',
          high: '#f97316',
          critical: '#ef4444',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        'page-title': ['2rem', { lineHeight: '1.2', fontWeight: '700' }],
        'section-title': ['1.5rem', { lineHeight: '1.3', fontWeight: '700' }],
        'card-title': ['1.1875rem', { lineHeight: '1.35', fontWeight: '600' }],
        body: ['1rem', { lineHeight: '1.55' }],
        secondary: ['0.875rem', { lineHeight: '1.5' }],
      },
      borderRadius: {
        control: '0.75rem',
        card: '1rem',
        modal: '1.25rem',
      },
      minHeight: {
        control: '2.875rem',
        button: '2.875rem',
      },
      boxShadow: {
        panel: '0 1px 3px rgb(20 33 61 / 5%)',
        popover: '0 12px 32px rgb(15 23 42 / 14%)',
      },
    },
  },
  plugins: [],
}
