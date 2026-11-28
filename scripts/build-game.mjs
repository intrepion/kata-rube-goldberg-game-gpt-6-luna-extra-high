import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const page = join(root, 'index.html');
const start = '  <!-- Generated from src/game.ts; run npm run build. -->\n  <script>\n';
const end = '  </script>\n  <!-- End generated game script. -->';

const temp = mkdtempSync(join(tmpdir(), 'long-way-build-'));
try {
  const script = join(temp, 'game.js');
  const tsc = join(root, 'node_modules', 'typescript', 'lib', 'tsc.js');
  const result = spawnSync(process.execPath, [tsc, '--project', 'tsconfig.json', '--outFile', script], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('TypeScript compilation failed');

  const js = readFileSync(script, 'utf8');
  if (/<\/?script|<!--/i.test(js)) throw new Error('Compiler output is not safe to inline in a script element');
  const original = readFileSync(page, 'utf8').replace(/\r\n/g, '\n');
  const from = original.indexOf(start);
  const to = original.indexOf(end, from + start.length);
  if (from < 0 || to < 0 || from !== original.lastIndexOf(start) || to !== original.lastIndexOf(end)) {
    throw new Error('Expected exactly one generated script boundary');
  }
  const next = original.slice(0, from + start.length)
    + js.trimEnd().split('\n').map(line => line ? '    ' + line : '').join('\n') + '\n'
    + original.slice(to);
  if (process.argv.includes('--check')) {
    if (next !== original) throw new Error('index.html has a stale game script; run npm run build');
  } else if (next !== original) {
    writeFileSync(page, next);
  }
} finally {
  rmSync(temp, { recursive: true });
}
