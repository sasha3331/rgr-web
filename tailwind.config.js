/** @type {import('tailwindcss').Config} */
module.exports = {
  // Tailwind шукає класи в HTML і в JS (частину розмітки генерує JavaScript)
  content: ['./*.html', './js/**/*.js'],
  darkMode: 'class',            // темна тема вмикається класом .dark на <html>
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#2f4bff', dark: '#2238d6', light: '#8a98ff' },
        accent: '#ffd23f'
      },
      fontFamily: {
        display: ['"Bricolage Grotesque"', 'system-ui', 'sans-serif'],
        sans: ['"DM Sans"', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
};
