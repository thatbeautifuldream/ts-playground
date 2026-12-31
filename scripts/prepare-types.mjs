import { cp, mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
const require = createRequire(import.meta.url);
const source = dirname(require.resolve('typescript'));
await mkdir('public/typescript', { recursive: true });
await Promise.all((await readdir(source)).filter(name => /^lib\..*\.d\.ts$/.test(name)).map(name => cp(join(source, name), join('public/typescript', name))));

const artifact = '@typescript/typescript-wasip1-wasm';
const { version } = require(`${artifact}/package.json`);
const host = require('@typescript/wasm-host/package.json');
if (host.version !== version) {
  throw new Error('The TypeScript WASM compiler and host must use the same version.');
}
const wasmDirectory = join('public/typescript', version);
await mkdir(wasmDirectory, { recursive: true });
await cp(require.resolve(`${artifact}/lib/tsc.wasm`), join(wasmDirectory, 'tsc.wasm'));
