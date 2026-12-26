import { build } from 'vite';
import { buildMain } from './build-main.mjs';

await Promise.all([buildMain(), build({ logLevel: 'warn' })]);
console.log('built to dist/');
