import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const result = spawnSync(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.recovery.config.ts'], {
  cwd: root, stdio: 'inherit', env: { ...process.env,
    CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false', CLOUDFLARE_INCLUDE_PROCESS_ENV: 'false',
    WRANGLER_WRITE_LOGS: 'false', WRANGLER_SEND_METRICS: 'false' },
});
if (result.status !== 0) process.exit(result.status || 1);
// Vinext emits dist/server. Remove only known, generated development metadata.
for (const name of ['server/.dev.vars', '.openai']) {
  const target = resolve(dist, name);
  if (relative(dist, target).startsWith('..')) throw new Error('Invalid cleanup path');
  if (existsSync(target)) rmSync(target, { recursive: name === '.openai', force: true });
}
const source = JSON.parse(readFileSync(resolve(root, 'wrangler.recovery.json'), 'utf8'));
const built = JSON.parse(readFileSync(resolve(dist, 'server/wrangler.json'), 'utf8'));
for (const field of ['name', 'account_id']) if (built[field] !== source[field]) throw new Error('Recovery build target mismatch');
if (JSON.stringify(built.routes) !== JSON.stringify(source.routes)) throw new Error('Recovery domain target mismatch');
if (JSON.stringify(built.triggers) !== JSON.stringify(source.triggers)) throw new Error('Recovery schedule mismatch');
if (JSON.stringify(built.version_metadata) !== JSON.stringify(source.version_metadata)) throw new Error('Recovery version metadata mismatch');
if (JSON.stringify(built.observability) !== JSON.stringify(source.observability)) throw new Error('Recovery observability mismatch');
if (JSON.stringify(built.d1_databases) !== JSON.stringify(source.d1_databases) ||
    JSON.stringify(built.r2_buckets) !== JSON.stringify(source.r2_buckets)) throw new Error('Recovery storage mismatch');
if (JSON.stringify(Object.keys(built.vars).sort()) !== JSON.stringify(Object.keys(source.vars).sort())) throw new Error('Unexpected build variables');
for (const [key, value] of Object.entries(source.vars)) if (built.vars[key] !== value) throw new Error('Recovery build variable value mismatch');
function checkAssets(folder) {
  for (const item of readdirSync(folder, { withFileTypes: true })) {
    if (/^(?:\.env|\.dev\.vars|\.openai|\.git)|\.(?:dpapi|aes|sqlite|db|pdf)$/i.test(item.name)) throw new Error('Private file in deployment assets');
    if (item.isDirectory()) checkAssets(resolve(folder, item.name));
  }
}
checkAssets(resolve(dist, 'client'));

// Vinext can snapshot a preload before the client chunk receives its final
// hash. Resolve only an unambiguous TickLearn portal entry, never an SSR file.
// Other missing assets must fail the build instead of shipping a broken link.
function reconcileClientPreloads() {
  const client = resolve(dist, 'client');
  const chunks = resolve(client, '_next/static/chunks');
  const portal = /^ticklearn-portal-[\w-]+\.js$/;
  const entries = readdirSync(chunks).filter(name => portal.test(name));
  const manifests = ['server', 'server/ssr']
    .map(folder => resolve(dist, folder, '__vite_rsc_assets_manifest.js'))
    .filter(file => existsSync(file));
  for (const file of manifests) {
    const source = readFileSync(file, 'utf8');
    const output = source.replace(/\/_next\/static\/(?:css|chunks)\/[\w.-]+\.(?:js|css)\b/g, href => {
      if (existsSync(resolve(client, href.slice(1)))) return href;
      const name = href.slice('/_next/static/chunks/'.length);
      if (!portal.test(name) || entries.length !== 1) {
        throw new Error('Unresolved public asset in RSC manifest: ' + href);
      }
      return '/_next/static/chunks/' + entries[0];
    });
    if (output !== source) writeFileSync(file, output);
  }
}
reconcileClientPreloads();

console.log('PASS recovery build: expected account, D1/R2 bindings, no local credentials or backup files in assets.');
