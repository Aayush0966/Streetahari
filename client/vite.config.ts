import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { cachePlugin, versionless } from './cachePlugin.ts';

/**
 * Release pages get a strict Content Security Policy: only this site's own scripts (plus the Apogee analytics tracker),
 * styles, images, tiles and workers. Not in dev, where Vite injects inline HMR code.
 */
const csp: Plugin = {
  name: 'itahari-csp',
  apply: 'build',
  transformIndexHtml(html) {
    const policy = [
      "default-src 'self'",
      "script-src 'self' https://apogee.lowkeybuilds.dev",
      "style-src 'self' 'unsafe-inline'", // React style attributes on the labels
      "img-src 'self' data: blob:",
      "font-src 'self'",
      "connect-src 'self' https://apogee.lowkeybuilds.dev",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'none'",
    ].join('; ');
    return html.replace(
      '<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />`,
    );
  },
};

export default defineConfig({
  plugins: [react(), csp, cachePlugin()],
  server: { port: 5173 },
  worker: { format: 'es', plugins: () => [versionless()] },
  // three.js alone is ~600 kB minified; keep the initial download under about 4–6 MB.
  // No source maps in release builds: the shipped code stays minified only.
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1500 },
});
