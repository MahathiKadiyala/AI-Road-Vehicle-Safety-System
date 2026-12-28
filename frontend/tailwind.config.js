const petrol = {
  50: '#eaf6f4', 100: '#ceede8', 200: '#a7dad4', 300: '#76c4bd', 400: '#40aaa5',
  500: '#168983', 600: '#087672', 700: '#076761', 800: '#105351', 900: '#103b40', 950: '#092d32',
};

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: petrol,
        blue: petrol,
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
