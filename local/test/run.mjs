// Re-runs the server's own manual-first tests on top of the browser build (sql.js + the Express stand-in).
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const shim = (n) => path.join(here, '..', 'src', 'shims', n);
const gen = path.join(here, '.gen');
mkdirSync(gen, { recursive: true });

let src = readFileSync(path.join(root, 'server', 'test', 'manual.test.ts'), 'utf8');
src = src.replace(/import \{ loadConfig \} from '\.\.\/src\/config\.js';\nimport \{ openDb \} from '\.\.\/src\/db\.js';\nimport \{ createApp \} from '\.\.\/src\/app\.js';/,
  `import { loadConfig, openDb, createApp } from '${path.join(here, 'harness.ts')}';`)
  .replace(/'\.\.\/src\//g, `'${path.join(root, 'server', 'src')}/`);
writeFileSync(path.join(gen, 'manual.test.ts'), src);

await build({
  entryPoints: { 'manual.test': path.join(gen, 'manual.test.ts'), 'engine.test': path.join(here, 'engine.test.ts') },
  outdir: path.join(gen, 'out'), bundle: true, format: 'esm', platform: 'node', target: 'node22', outExtension: { '.js': '.mjs' },
  external: ['node:test', 'node:assert/strict', 'node:assert', 'node:fs', 'node:path', 'node:url', 'node:child_process'],
  inject: [shim('buffer-inject.ts')],
  alias: {
    express: shim('express.ts'), 'cookie-parser': shim('cookie-parser.ts'), 'node:sqlite': shim('sqlite.ts'), 'node:crypto': shim('crypto.ts'), 'node:os': shim('os.ts'),
  },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  define: { __WASM__: JSON.stringify(path.join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm')) },
  logLevel: 'warning',
});
const r = spawnSync('node', ['--no-warnings', '--test', path.join(gen, 'out', 'manual.test.mjs'), path.join(gen, 'out', 'engine.test.mjs')], { stdio: 'inherit' });
process.exit(r.status ?? 1);
