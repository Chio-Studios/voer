import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';
import { buildMain } from './build-main.mjs';

const server = await createServer();
await server.listen();
await buildMain();
const url = server.resolvedUrls.local[0];
const app = spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, VOER_DEV_URL: url } });
app.on('exit', async (code) => {
    await server.close();
    process.exit(code ?? 0);
});
