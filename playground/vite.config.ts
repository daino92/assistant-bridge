import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Dev-only page for `assistant-bridge/chat-ui`; not part of the package.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  oxc: { jsx: { runtime: 'automatic' } },
  server: { port: 5173 },
});
