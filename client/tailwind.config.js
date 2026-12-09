/** Design tokens from the Phase 1 proposal. */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: { DEFAULT: '#1E3A5F', dark: '#16304F', soft: '#E8EEF6' },
        secondary: '#2563EB',
        accent: { DEFAULT: '#0D9488', dark: '#0B7A70', soft: '#E0F4F1' },
        surface: '#F8FAFC',
        ink: { DEFAULT: '#0F172A', soft: '#475569' },
        line: '#CBD5E1',
        muted: '#E9EEF5',
        ok: { DEFAULT: '#15803D', soft: '#DCFCE7' },
        warn: { DEFAULT: '#B45309', soft: '#FEF3C7' },
        bad: { DEFAULT: '#DC2626', soft: '#FEE2E2' },
      },
      fontFamily: {
        sans: ['"Fira Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"Fira Code"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      borderRadius: { DEFAULT: '8px' },
    },
  },
  plugins: [],
};
