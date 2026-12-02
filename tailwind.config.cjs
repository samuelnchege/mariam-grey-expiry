module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Segoe UI Variable"', '"Segoe UI"', 'system-ui', 'sans-serif'] },
      colors: {
        brand: { 50: '#effaf4', 100: '#d8f3e3', 600: '#1f7a55', 700: '#186546', 800: '#14523a' }
      }
    }
  },
  plugins: []
};
