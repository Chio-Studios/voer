import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Only the development server needs scripts in the HTML, the finished app does not. */
const strictScripts: Plugin = {
    name: 'strict-scripts',
    apply: 'build',
    transformIndexHtml(html) {
        const strict = html.replace("'wasm-unsafe-eval' 'unsafe-inline'", "'wasm-unsafe-eval'").replace(' ws://127.0.0.1:5290', '');
        if (/script-src[^;]*'unsafe-inline'|ws:/.test(strict)) throw new Error('The finished app would allow scripts in the HTML, please check the policy in index.html.');
        return strict;
    },
};

const LOG_ADDRESS = 'https://odml.pa.googleapis.com/v1/log';

/** MediaPipe would otherwise send usage numbers to Google. If the address is missing after an update, the build breaks so that it gets noticed. */
const noTelemetry: Plugin = {
    name: 'no-telemetry',
    transform(code, id) {
        if (!id.includes('@mediapipe/tasks-vision/vision_bundle')) return;
        if (!code.includes(LOG_ADDRESS)) throw new Error('MediaPipe: logging address not found, please check again where it sends data.');
        return { code: code.replaceAll(LOG_ADDRESS, 'about:blank'), map: null };
    },
};

export default defineConfig({
    root: 'src/renderer',
    base: './',
    plugins: [react(), strictScripts, noTelemetry],
    optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
    server: { port: 5290, strictPort: true, host: '127.0.0.1' },
    build: { outDir: '../../dist/renderer', emptyOutDir: true, chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
});
