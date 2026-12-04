import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths so the build works when served from a Zoho CRM widget bundle.
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    // The widget ships as one JS file (widget.html loads a single script); ~830 kB is expected.
    chunkSizeWarningLimit: 1500,
  },
});
