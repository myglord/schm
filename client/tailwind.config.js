/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#05090F',
        abyss: '#0A1220',
        surface: '#0E1826',
        panel: '#111E2E',
        line: 'rgba(139,164,190,0.14)',
        signal: {
          DEFAULT: '#34E7FF', // electric cyan — telemetry
          soft: '#7DF0FF',
          deep: '#0E7C93',
        },
        vital: {
          DEFAULT: '#26E0A6', // emerald — healthy vital sign
          soft: '#7BF0CE',
        },
        alert: {
          DEFAULT: '#FF5C4E', // high band — vet review
          soft: '#FF8C82',
        },
        // Critical needs to be unmistakably NOT "high". Pushing it to crimson
        // rather than a deeper orange keeps the two separable at a glance in a
        // list, on the 3D twin, and for red-weak viewers.
        danger: {
          DEFAULT: '#FF2D6F',
          soft: '#FF749B',
        },
        amber: '#FFB454',
        bone: '#E9F1F4',
        muted: '#7C8C9E',
      },
      fontFamily: {
        display: ['"Clash Display"', 'system-ui', 'sans-serif'],
        sans: ['"Satoshi"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      letterSpacing: {
        eyebrow: '0.34em',
      },
      maxWidth: {
        shell: '1240px',
      },
      keyframes: {
        'pulse-ring': {
          '0%': { transform: 'scale(0.9)', opacity: '0.7' },
          '100%': { transform: 'scale(2.4)', opacity: '0' },
        },
        drift: {
          '0%,100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-14px)' },
        },
        scan: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100%)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '0% 50%' },
          '100%': { backgroundPosition: '200% 50%' },
        },
      },
      animation: {
        drift: 'drift 7s ease-in-out infinite',
        scan: 'scan 4s linear infinite',
        shimmer: 'shimmer 8s linear infinite',
      },
    },
  },
  plugins: [],
}
