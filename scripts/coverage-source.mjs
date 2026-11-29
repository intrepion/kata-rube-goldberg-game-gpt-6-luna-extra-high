import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import coverage from 'istanbul-lib-coverage';
import instrument from 'istanbul-lib-instrument';
import ts from 'typescript';
import { runCoverageScenario } from './coverage-scenario.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
execFileSync(process.execPath, ['scripts/build-game.mjs', '--check'], { cwd: root, stdio: 'inherit' });
const load = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const filename = 'src/game.ts';
const source = load(filename);
const html = load('index.html');
const instrumenter = instrument.createInstrumenter({
  coverageVariable: '__longWayCoverage__',
  parserPlugins: ['typescript'],
  esModules: false,
});
const instrumented = instrumenter.instrumentSync(source, filename);
const layout = instrumenter.lastFileCoverage();
assert.equal(layout.path, filename);
const compiled = ts.transpileModule(instrumented, {
  fileName: filename,
  compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022, strict: true },
  reportDiagnostics: true,
});
assert.deepEqual(compiled.diagnostics, []);
assert.doesNotMatch(compiled.outputText, /<\/?script(?=[\s/>])|<!--/i);
const startMarker = '  <!-- Generated from src/game.ts; run npm run build. -->\n  <script>\n';
const endMarker = '  </script>\n  <!-- End generated game script. -->';
const start = html.indexOf(startMarker);
const end = html.indexOf(endMarker);
const insertion = start + startMarker.length;
assert.ok(start >= 0 && end > insertion && start === html.lastIndexOf(startMarker) && end === html.lastIndexOf(endMarker),
  'Expected exactly one generated script boundary');
const browserData = await runCoverageScenario(html.slice(0, insertion) + compiled.outputText + html.slice(end));
assert.deepEqual(Object.keys(browserData), [filename], 'Count only the one authored application source');
const covered = coverage.createFileCoverage(browserData[filename]);
for (const kind of ['statementMap', 'fnMap', 'branchMap']) assert.deepEqual(covered[kind], layout[kind]);

// Calibrate source coordinates and report semantics against known exercised and unexercised paths.
const sourceLines = source.split(/\r?\n/);
const lineFor = fragment => {
  const lines = sourceLines.flatMap((line, i) => line.includes(fragment) ? [i + 1] : []);
  assert.equal(lines.length, 1, 'Expected a unique source line for ' + fragment);
  return lines[0];
};
const lineHits = covered.getLineCoverage();
assert.ok(lineHits[lineFor('body.angle += Math.PI / 12')] > 0);
assert.ok(lineHits[lineFor('won = true;')] > 0);
const normalLine = lineFor('if (!normal) return null;');
const normalGuardIds = Object.keys(covered.branchMap).filter(id => {
  const branch = covered.branchMap[id];
  return branch.type === 'if' && branch.loc.start.line === normalLine;
});
assert.equal(normalGuardIds.length, 1);
const normalGuard = covered.b[normalGuardIds[0]];
assert.equal(normalGuard[0], 0, 'No missing collision normal was observed');
assert.ok(normalGuard[1] > 0, 'The normal collision path executed');

const summary = covered.toSummary().toJSON();
const result = {
  file: filename,
  metric: 'Istanbul on authored TypeScript before transpilation',
  ...summary,
  uncoveredLines: covered.getUncoveredLines(),
  uncoveredBranches: Object.entries(covered.branchMap).flatMap(([id, branch]) =>
    covered.b[id].flatMap((count, alternative) => count ? [] : [{
      line: branch.loc.start.line, type: branch.type, alternative,
      ...(branch.locations[alternative]?.start?.line ? { alternativeLine: branch.locations[alternative].start.line } : {}),
    }])
  ),
  mode: 'report-only',
};
console.log(JSON.stringify(result, null, 2));
