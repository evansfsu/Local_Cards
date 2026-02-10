/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Rainbet-inspired dark palette
        casino: {
          bg: '#0a0e13',
          panel: '#111820',
          card: '#171e28',
          border: '#1e2a38',
          hover: '#1c2636',
          input: '#0d1218',
        },
        accent: {
          cyan: '#00d4ff',
          green: '#00e676',
          red: '#ff4757',
          amber: '#ffab00',
          purple: '#b388ff',
          pink: '#ff6b9d',
        },
        text: {
          primary: '#e8edf3',
          secondary: '#7b8a9e',
          muted: '#4a5568',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 20px rgba(0, 212, 255, 0.15)',
        'glow-green': '0 0 20px rgba(0, 230, 118, 0.15)',
        'glow-red': '0 0 20px rgba(255, 71, 87, 0.15)',
      },
      animation: {
        'pulse-slow': 'pulse 3s ease-in-out infinite',
        'slide-up': 'slideUp 0.3s ease-out',
        'fade-in': 'fadeIn 0.2s ease-out',
      },
      keyframes: {
        slideUp: {
          '0%': { transform: 'translateY(8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
      },
    },
  },
  plugins: [],
};
