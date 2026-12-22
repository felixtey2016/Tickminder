import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

// Inspect the actual production-format client graph, not source file sizes.
// Dynamic imports are intentionally excluded from a page's initial set.
const client = resolve(process.env.RECOVERY_COMPILED_CLIENT || 'dist/client');
const manifest = JSON.parse(readFileSync(resolve(client, '.vite/manifest.json'), 'utf8'));
const layout = ['virtual:vinext-app-browser-entry', 'app/global-error.tsx', 'app/error.tsx',
  'components/app-select-host.tsx', 'components/action-toast.tsx', 'components/diagnostics-reporter.tsx'];
const login = 'app/scheduler-entry.tsx';
const shell = [login, 'app/scheduler.tsx'];
const budgets = [
  ['Sign-in', [login], 22, 270, false],
  ['TickLearn', ['app/ticklearn/ticklearn-portal.tsx'], 24, 280, false],
  ['TickGame', ['components/tickgame-cover.tsx', 'components/game-study-links.tsx', 'components/ticklearn-preferences.tsx'], 19, 250, false],
  ['Quiz', [login, 'app/tikquiz-entry.tsx', 'app/quiz-workspace.tsx'], 45, 350, false],
  ['Workspace', shell, 38, 380, true],
  ['Family', [...shell, 'app/parent-shell.tsx', 'app/parents-workspace.tsx'], 52, 410, true],
  ['Teacher', [...shell, 'app/teacher-course-portal.tsx'], 60, 430, true],
];
for (const [name, entries, maxFiles, maxKB, needsShell] of budgets) {
  const visited = new Set(), assets = new Set();
  function visit(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const chunk = manifest[key];
    assert.ok(chunk?.file, 'Missing client entry ' + key);
    assets.add(chunk.file);
    for (const css of chunk.css || []) assets.add(css);
    for (const dep of chunk.imports || []) visit(dep);
  }
  [...layout, ...entries].forEach(visit);
  const bytes = [...assets].reduce((sum, file) => sum + gzipSync(readFileSync(resolve(client, file))).length, 0);
  console.log(name, assets.size, bytes);
  assert.ok(assets.size <= maxFiles, name + ' starts too many requests');
  assert.ok(bytes <= maxKB * 1000, name + ' exceeds the compressed size budget');
  assert.equal([...assets].some(file => file.includes('/tm-shell-')), needsShell, name + ' scheduler boundary');
  for (const key of ['app/scheduler-roster-pages.tsx', 'app/finance-workspace.tsx', 'components/tickgame-studio.tsx']) {
    assert.ok(!visited.has(key), name + ' unexpectedly includes ' + key);
  }
}
