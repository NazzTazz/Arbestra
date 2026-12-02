// Dead-code inventory. Read-only: parses the tracked sources with the repository's TypeScript,
// follows static imports, re-exports, `import()` and `new URL(..., import.meta.url)`, then lists
// the files nothing reaches and the exports nothing imports. Style sheets count as files: one that
// no module, page or other sheet imports is listed too.
//
//   node scripts/audit-dead-code.mjs            summary and the short lists
//   node scripts/audit-dead-code.mjs --all      also the long lists (needless `export`, test-only)
//
// A finding is a candidate, not a verdict. Known blind spots: a path built at run time, a file
// read as text, a name reached through an object (`module[name]`), a component property that no
// caller passes any more, a CSS class. Check each candidate with a search of its name (code, docs,
// ops) before removing it.
import ts from 'typescript';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import console from 'node:console';

const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 1 << 28 })
  .split('\n')
  .filter(Boolean);
const trackedSet = new Set(tracked);
const isCode = (f) => /\.(ts|tsx|mts|mjs|js|jsx)$/.test(f) && !f.endsWith('.d.ts');
const files = tracked.filter(
  (f) => isCode(f) && !f.startsWith('docs/') && !f.includes('/public/') && !f.startsWith('blender-elements/'),
);
const isStyle = (f) => f.endsWith('.css');
const styles = tracked.filter((f) => isStyle(f) && f.startsWith('apps/') && !f.includes('/public/'));
const isTest = (f) =>
  /\.(test|spec)\.(ts|tsx)$/.test(f) ||
  /\.fixture\.ts$/.test(f) ||
  f.startsWith('tests/') ||
  /\/tests\//.test(f) ||
  /(^|\/)test-[a-z-]+\.ts$/.test(f);

// ---- resolution ---------------------------------------------------------------------------
const contracts = JSON.parse(readFileSync('packages/contracts/package.json', 'utf8')).exports;
function tryFile(base) {
  const stem = base.replace(/\.(js|jsx|mjs)$/, '');
  for (const c of [
    base,
    stem + '.ts',
    stem + '.tsx',
    stem + '.mts',
    base + '.mjs',
    base + '/index.ts',
    base + '/index.tsx',
  ])
    if (trackedSet.has(c) && (isCode(c) || isStyle(c))) return c;
  return null;
}
function resolve(from, spec) {
  const clean = spec.split('?')[0];
  if (clean.startsWith('@arbestra/contracts')) {
    const entry = contracts['.' + clean.slice('@arbestra/contracts'.length)];
    return entry ? path.posix.join('packages/contracts', entry.types) : null;
  }
  if (clean.startsWith('.')) return tryFile(path.posix.normalize(path.posix.join(path.posix.dirname(from), clean)));
  if (clean.startsWith('/src/')) {
    // A Vite-rooted path: the application of the importing file, or any application for a script.
    const apps = from.startsWith('apps/')
      ? [from.split('/').slice(0, 2).join('/')]
      : ['apps/world-web', 'apps/play-web', 'apps/admin-web'];
    for (const app of apps) {
      const hit = tryFile(app + clean);
      if (hit) return hit;
    }
  }
  return null; // an external package
}

// ---- parse --------------------------------------------------------------------------------
const mods = new Map();
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  const kind = f.endsWith('x') ? ts.ScriptKind.TSX : /\.m?ts$/.test(f) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, kind);
  const m = { imports: [], exports: new Map(), reexports: [], idents: new Map(), lines: text.split('\n').length };
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const addImport = (spec, names) => {
    const to = resolve(f, spec);
    if (to) m.imports.push({ to, names });
  };
  const flags = (n) => ts.getCombinedModifierFlags(n);
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
      const c = st.importClause;
      const names = new Set();
      let all = false;
      if (c?.name) names.add('default');
      if (c?.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) all = true;
        else for (const el of c.namedBindings.elements) names.add((el.propertyName ?? el.name).text);
      }
      addImport(st.moduleSpecifier.text, all ? '*' : names);
    } else if (ts.isExportDeclaration(st)) {
      if (st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
        const to = resolve(f, st.moduleSpecifier.text);
        if (!to) continue;
        if (!st.exportClause) m.reexports.push({ to, names: '*' });
        else if (ts.isNamespaceExport(st.exportClause)) {
          m.imports.push({ to, names: '*' });
          m.exports.set(st.exportClause.name.text, { line: line(st), kind: 'namespace' });
        } else {
          const map = new Map();
          for (const el of st.exportClause.elements) map.set(el.name.text, (el.propertyName ?? el.name).text);
          m.reexports.push({ to, names: map });
        }
      } else if (st.exportClause && ts.isNamedExports(st.exportClause)) {
        for (const el of st.exportClause.elements)
          m.exports.set(el.name.text, { line: line(el), kind: 'list', local: (el.propertyName ?? el.name).text });
      }
    } else if (ts.isExportAssignment(st)) {
      m.exports.set('default', { line: line(st), kind: 'default' });
    } else if (flags(st) & ts.ModifierFlags.Export) {
      const def = (flags(st) & ts.ModifierFlags.Default) !== 0;
      if (ts.isVariableStatement(st)) {
        const walk = (name, d) => {
          if (ts.isIdentifier(name)) m.exports.set(name.text, { line: line(d), kind: 'const' });
          else for (const e of name.elements) if (!ts.isOmittedExpression(e)) walk(e.name, d);
        };
        for (const d of st.declarationList.declarations) walk(d.name, d);
      } else if (st.name) {
        m.exports.set(def ? 'default' : st.name.text, {
          line: line(st),
          kind: ts.SyntaxKind[st.kind].replace('Declaration', '').toLowerCase(),
          local: st.name.text,
        });
      } else if (def) m.exports.set('default', { line: line(st), kind: 'default' });
    }
  }
  const literals = (n, out) => {
    if (ts.isStringLiteralLike(n)) out.push(n.text);
    // forEachChild stops at the first truthy return: keep the callback's result undefined.
    ts.forEachChild(n, (c) => void literals(c, out));
    return out;
  };
  const visit = (n) => {
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0])
      for (const s of literals(n.arguments[0], [])) addImport(s, '*');
    // new URL('./worker.js', import.meta.url), also with a conditional or a concatenated path.
    if (ts.isNewExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'URL' && n.arguments?.[0])
      for (const s of literals(n.arguments[0], [])) addImport(s, '*');
    if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal))
      addImport(n.argument.literal.text, '*');
    if (ts.isIdentifier(n)) m.idents.set(n.text, (m.idents.get(n.text) ?? 0) + 1);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  mods.set(f, m);
}

for (const f of styles) {
  const text = readFileSync(f, 'utf8');
  const imports = [];
  for (const hit of text.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) {
    const to = resolve(f, hit[1]);
    if (to) imports.push({ to, names: '*' });
  }
  mods.set(f, { imports, exports: new Map(), reexports: [], idents: new Map(), lines: text.split('\n').length });
}

// ---- roots --------------------------------------------------------------------------------
// prod: what a deployment runs. tool: commands an operator or a developer runs by hand, benches,
// configuration. test: test files and their fixtures.
const roots = { prod: new Set(), tool: new Set(), test: new Set() };
const builtPages = new Set([
  'apps/world-web/index.html',
  'apps/world-web/factory-preview.html',
  'apps/play-web/index.html',
  'apps/admin-web/index.html',
]);
for (const page of tracked.filter((f) => f.startsWith('apps/') && f.endsWith('.html')))
  for (const hit of readFileSync(page, 'utf8').matchAll(/<(?:script[^>]*src|link[^>]*href)="([^"]+)"/g)) {
    const to = resolve(page, hit[1]);
    if (to) (builtPages.has(page) ? roots.prod : roots.tool).add(to);
  }
const apiEntries = new Set(['server.ts', 'world-generator-worker.ts']);
for (const f of files) {
  if (isTest(f) || /(playwright|vitest)\.config\.ts$/.test(f) || /\/(server-e2e|migrate-test|reset-e2e)\.ts$/.test(f))
    roots.test.add(f);
  else if (/^apps\/api\/src\/[^/]+\.ts$/.test(f))
    (apiEntries.has(path.posix.basename(f)) ? roots.prod : roots.tool).add(f);
  else if (/^apps\/api\/src\/database\/(migrate|seed)\.ts$/.test(f)) roots.prod.add(f);
  else if (f.startsWith('scripts/') || f.startsWith('ops/') || /^apps\/load-test\/src\/[^/]+\.ts$/.test(f))
    roots.tool.add(f);
  else if (/\.benchmark\.ts$/.test(f) || /(^|\/)(vite|eslint)\.config\.(ts|js)$/.test(f)) roots.tool.add(f);
}
function reach(start) {
  const seen = new Set(start);
  const stack = [...start];
  while (stack.length) {
    const m = mods.get(stack.pop());
    for (const e of [...(m?.imports ?? []), ...(m?.reexports ?? [])])
      if (!seen.has(e.to)) {
        seen.add(e.to);
        stack.push(e.to);
      }
  }
  return seen;
}
const reached = { prod: reach(roots.prod), tool: reach(roots.tool), test: reach(roots.test) };
const scope = (f) =>
  reached.prod.has(f) ? 'prod' : reached.tool.has(f) ? 'tool' : reached.test.has(f) ? 'test' : 'none';

// ---- who imports which export ---------------------------------------------------------------
const uses = new Map();
const mark = (file, name, by) => {
  if (!uses.has(file)) uses.set(file, new Map());
  const u = uses.get(file);
  if (!u.has(name)) u.set(name, new Set());
  u.get(name).add(by);
};
function declaring(file, name, depth = 0) {
  const m = mods.get(file);
  if (!m || depth > 12) return [];
  if (m.exports.has(name)) return [[file, name]];
  const out = [];
  for (const r of m.reexports) {
    if (r.names === '*') {
      if (name !== 'default') out.push(...declaring(r.to, name, depth + 1));
    } else if (r.names.has(name)) out.push(...declaring(r.to, r.names.get(name), depth + 1));
  }
  return out;
}
function markAll(file, by, depth = 0) {
  const m = mods.get(file);
  if (!m || depth > 12) return;
  mark(file, '*', by);
  for (const r of m.reexports) {
    if (r.names === '*') markAll(r.to, by, depth + 1);
    else for (const orig of r.names.values()) for (const [df, dn] of declaring(r.to, orig)) mark(df, dn, by);
  }
}
for (const [f, m] of mods)
  for (const imp of m.imports) {
    if (imp.names === '*') markAll(imp.to, f);
    else for (const n of imp.names) for (const [df, dn] of declaring(imp.to, n)) mark(df, dn, f);
  }

// ---- report -------------------------------------------------------------------------------
const orphans = [];
const testOnly = [];
for (const f of [...files, ...styles]) {
  if (roots.test.has(f) || roots.tool.has(f) || roots.prod.has(f)) continue;
  const s = scope(f);
  if (s === 'none') orphans.push(f);
  else if (s === 'test') testOnly.push(f);
}
const dead = [];
const testOnlyExports = [];
const needless = [];
for (const [f, m] of mods) {
  if (scope(f) !== 'prod') continue;
  const u = uses.get(f) ?? new Map();
  for (const [name, info] of m.exports) {
    const by = new Set([...(u.get(name) ?? []), ...(u.get('*') ?? [])]);
    by.delete(f);
    const users = [...by];
    if (users.some((x) => !roots.test.has(x) && reached.prod.has(x))) continue;
    if (roots.prod.has(f) && name === 'default') continue;
    const local = info.local ?? name;
    const usedHere = (m.idents.get(local) ?? 0) - (info.kind === 'list' ? 2 : 1) > 0;
    const entry = `${f}:${info.line} ${name}`;
    if (users.some((x) => !roots.test.has(x))) continue; // used by a tool only: a tool's business
    if (users.length) testOnlyExports.push({ entry, usedHere, tests: users.length });
    else if (usedHere) needless.push(entry);
    else dead.push(entry);
  }
}
const all = process.argv.includes('--all');
const lines = (list) => list.reduce((sum, f) => sum + mods.get(f).lines, 0);
const print = (title, list) => {
  console.log(`\n${title} : ${list.length}`);
  for (const item of list) console.log('  ' + item);
};
console.log(
  `${files.length} fichiers de code et ${styles.length} feuilles de style lus ; atteints par la production ${reached.prod.size}, par les outils ${reached.tool.size}, par les tests ${reached.test.size}`,
);
print(`Fichiers que rien n'atteint (${lines(orphans)} lignes)`, orphans);
print(`Fichiers atteints seulement par des tests (${lines(testOnly)} lignes)`, testOnly);
print('Exports sans aucun importeur, inutilisés dans leur fichier', dead);
const unusedTested = testOnlyExports.filter((e) => !e.usedHere);
print(
  'Exports importés seulement par des tests, inutilisés dans leur fichier',
  unusedTested.map((e) => `${e.entry} (${e.tests} test${e.tests > 1 ? 's' : ''})`),
);
console.log(
  `\nExports importés seulement par des tests, utilisés dans leur fichier : ${testOnlyExports.length - unusedTested.length}`,
);
console.log(`Exports sans importeur, utilisés dans leur fichier (mot \`export\` superflu) : ${needless.length}`);
if (all) {
  print(
    'Détail : importés seulement par des tests, utilisés dans leur fichier',
    testOnlyExports.filter((e) => e.usedHere).map((e) => e.entry),
  );
  print('Détail : mot `export` superflu', needless);
}
