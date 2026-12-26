import { cpSync, mkdirSync } from 'node:fs';
import { build } from 'vite';

const EXTERNAL = [/^node:/, 'electron', 'node-pty'];

function bundle(entry, outDir, format, extension, watch) {
    return build({
        configFile: false,
        logLevel: 'warn',
        publicDir: false,
        ssr: { noExternal: true, external: ['electron', 'node-pty'] },
        build: {
            ssr: true,
            target: 'node22',
            outDir,
            emptyOutDir: true,
            minify: false,
            watch,
            rollupOptions: { input: entry, external: EXTERNAL, output: { format, entryFileNames: `[name].${extension}`, chunkFileNames: `[name].${extension}` } },
        },
    });
}

/** Hand detection ships ready to use, so that nothing is loaded from the network later. */
function copyHands() {
    mkdirSync('dist/hands', { recursive: true });
    cpSync('node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', 'dist/hands/vision.wasm');
    cpSync('assets/hands/hand_landmarker.task', 'dist/hands/hand_landmarker.task');
}

/** The Dock takes no drawings, only pictures. */
function copyIcons() {
    for (const name of ['mask', 'guardian', 'beam']) cpSync(`assets/icons/${name}.png`, `dist/icons/${name}.png`);
}

export async function buildMain(watch = null) {
    copyHands();
    copyIcons();
    await bundle({ index: 'src/main/index.ts', 'transcript-worker': 'src/main/transcripts/transcript-worker.ts' }, 'dist/main', 'es', 'js', watch);
    await bundle({ index: 'src/preload/index.ts' }, 'dist/preload', 'cjs', 'cjs', watch);
}
