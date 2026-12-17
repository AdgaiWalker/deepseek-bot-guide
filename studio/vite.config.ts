import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/@milkdown') || id.includes('node_modules/prosemirror')) {
            return 'milkdown-vendor';
          }
          if (id.includes('node_modules/@codemirror') || id.includes('node_modules/@lezer')) {
            return 'codemirror-vendor';
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/lucide-react')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 4175,
  },
  test: {
    environment: 'jsdom',
  },
});
