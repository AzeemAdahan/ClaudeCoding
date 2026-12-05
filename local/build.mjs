import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '..', 'client', 'dist-local', 'engine');
const shim = (n) => path.join(here, 'src', 'shims', n);
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.join(here, 'src', 'browser.ts')],
  outfile: path.join(out, 'engine.js'),
  bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'none',
  inject: [shim('buffer-inject.ts')],
  alias: {
    express: shim('express.ts'),
    'cookie-parser': shim('cookie-parser.ts'),
    'node:sqlite': shim('sqlite.ts'),
    'node:crypto': shim('crypto.ts'),
    'node:fs': shim('fs.ts'),
    'node:path': shim('path.ts'),
    'node:url': shim('url.ts'),
    'node:os': shim('os.ts'),
  },
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  logLevel: 'info',
});
cpSync(path.join(here, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm'), path.join(out, 'sql-wasm.wasm'));
