import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import ts from 'typescript';

// Source-level guard for explicit Prisma media reads and named relation selections.
// This is a conservative syntax check, not a proof of runtime authorization.
const UNKNOWN = Symbol('unresolved expression');
const methods = new Set(['findMany', 'findFirst', 'findUnique', 'findFirstOrThrow', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);
const name = node => node && (ts.isIdentifier(node) || ts.isStringLiteral(node)) ? node.text : undefined;
const member = node => node && (ts.isPropertyAccessExpression(node) ? name(node.name) : ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : undefined);
function unwrap(node) {
  while (node && node !== UNKNOWN && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node))) node = node.expression;
  return node;
}
function scanner(program) {
  const checker = program.getTypeChecker();
  // Follow const initializers and shared projection properties; dynamic mutation
  // and aliased delegates are outside this static check's proof boundary.
  function resolve(node, depth = 0) {
    node = unwrap(node);
    if (!node || node === UNKNOWN || depth > 32) return [node === undefined ? undefined : UNKNOWN];
    if (ts.isConditionalExpression(node)) return [...resolve(node.whenTrue, depth + 1), ...resolve(node.whenFalse, depth + 1)];
    if (ts.isIdentifier(node)) {
      let symbol = checker.getSymbolAtLocation(node);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      const decl = symbol?.valueDeclaration;
      return decl && ts.isVariableDeclaration(decl) && decl.parent.flags & ts.NodeFlags.Const && decl.initializer
        ? resolve(decl.initializer, depth + 1) : [UNKNOWN];
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const key = member(node);
      return key === undefined ? [UNKNOWN] : field(node.expression, key, depth + 1).flatMap(value => resolve(value, depth + 1));
    }
    return [node];
  }
  function field(expr, key, depth = 0) {
    if (depth > 32) return [UNKNOWN];
    return resolve(expr, depth + 1).flatMap(node => {
      if (node === undefined) return [undefined];
      if (node === UNKNOWN || !ts.isObjectLiteralExpression(node)) return [UNKNOWN];
      let values = [undefined];
      for (const prop of node.properties) {
        if (ts.isSpreadAssignment(prop)) {
          const spread = field(prop.expression, key, depth + 1);
          values = spread.flatMap(value => value === undefined ? values : [value]);
        } else if (name(prop.name) === key) {
          values = [ts.isPropertyAssignment(prop) ? prop.initializer : UNKNOWN];
        } else if (prop.name && name(prop.name) === undefined) {
          // Computed keys may override any earlier value.
          values = [UNKNOWN];
        }
      }
      return values;
    });
  }
  function all(expr, predicate) {
    const values = resolve(expr);
    return values.length > 0 && values.every(v => v !== undefined && v !== UNKNOWN && predicate(v));
  }
  function approved(where) {
    return all(where, value => field(value, 'isPublic').every(v => all(v, n => n.kind === ts.SyntaxKind.TrueKeyword)) &&
      field(value, 'privacyApprovedAt').every(v => all(v, n => field(n, 'not').every(x => all(x, k => k.kind === ts.SyntaxKind.NullKeyword)))));
  }
  function hasApprovedWhere(expr) {
    return field(expr, 'where').every(approved);
  }
  function check(source) {
    const errors = [];
    const fail = (node, why) => errors.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${why}`);
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const callee = node.expression;
        if (member(callee) && methods.has(member(callee)) && member(callee.expression) === 'mediaAsset' && !hasApprovedWhere(node.arguments[0])) {
          fail(node, 'mediaAsset read lacks proven publication predicates');
        }
      }
      if (ts.isPropertyAssignment(node) && name(node.name) === 'mediaAssets') {
        const parent = node.parent.parent;
        const context = ts.isPropertyAssignment(parent) ? name(parent.name) : undefined;
        if (context === 'select' || context === 'include') {
          if (!all(node.initializer, value => value.kind === ts.SyntaxKind.FalseKeyword || hasApprovedWhere(value))) fail(node, 'mediaAssets relation lacks proven publication predicates');
        } else if (context === 'where') {
          for (const op of ['some', 'every', 'none']) {
            const values = field(node.initializer, op);
            if (values.some(value => value !== undefined) && !values.every(approved)) fail(node, `mediaAssets.${op} lacks proven publication predicates`);
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    return errors;
  }
  return check;
}
function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sources(path) : /[.]tsx?$/.test(entry.name) && !/[.](?:test|spec)[.]tsx?$/.test(entry.name) ? [path] : [];
  });
}
function makeProgram(files, root) {
  return ts.createProgram(files, { noLib: true, types: [], noEmit: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.Preserve, baseUrl: root, paths: { '@/*': ['src/*'] } });
}
function fixture(source, shared = '') {
  const root = mkdtempSync(join(tmpdir(), 'amaana-media-guard-'));
  try {
    mkdirSync(join(root, 'src'));
    const main = join(root, 'src', 'fixture.ts');
    const other = join(root, 'src', 'shared.ts');
    writeFileSync(main, source);
    writeFileSync(other, shared);
    const program = makeProgram([main, other], root);
    return scanner(program)(program.getSourceFile(main));
  } finally { rmSync(root, { recursive: true, force: true }); }
}
const where = '{ isPublic: true, privacyApprovedAt: { not: null } }';
const approved = `prisma.mediaAsset.findMany({ where: ${where} })`;
const cases = [
  ['approved literal', approved, true],
  ['missing filters', 'prisma.mediaAsset.findMany({ where: { kind: "IMAGE" } })', false],
  ['unfiltered second query', `${approved}; prisma.mediaAsset.findMany({})`, false],
  ['reversed filters', 'prisma.mediaAsset.findMany({ where: { isPublic: false, privacyApprovedAt: null } })', false],
  ['comment-only names', '// isPublic privacyApprovedAt\nprisma.mediaAsset.findMany({})', false],
  ['unfiltered nested relation', `${approved}; prisma.story.findMany({ select: { mediaAssets: { select: { id: true } } } })`, false],
  ['approved nested relation', `prisma.story.findMany({ include: { mediaAssets: { where: ${where} } } })`, true],
  ['unfiltered true relation', 'prisma.story.findMany({ include: { mediaAssets: true } })', false],
  ['disabled relation', 'prisma.story.findMany({ include: { mediaAssets: false } })', true],
  ['later override', `prisma.mediaAsset.findMany({ where: { ...${where}, isPublic: false } })`, false],
  ['unknown spread after filters', `prisma.mediaAsset.findMany({ where: { ...${where}, ...unknown } })`, false],
  ['explicit filters after unknown spread', `prisma.mediaAsset.findMany({ where: { ...unknown, ...${where} } })`, true],
  ['disjoint conditional spread', `const relation = flag ? { initiative: {} } : { story: {} }; prisma.mediaAsset.findMany({ where: { ...${where}, ...relation } })`, true],
  ['unsafe conditional spread', `const relation = flag ? { initiative: {} } : { isPublic: false }; prisma.mediaAsset.findMany({ where: { ...${where}, ...relation } })`, false],
  ['shared imported projection', 'import { projection } from "@/shared"; prisma.story.findMany({ select: { mediaAssets: projection } }); const mediaWhere = projection.where; prisma.mediaAsset.findMany({ where: { ...mediaWhere, kind: "IMAGE" } });', true, `export const projection = { where: ${where} } as const;`],
  ['shared imported unsafe projection', 'import { projection } from "@/shared"; prisma.story.findMany({ select: { mediaAssets: projection } })', false, 'export const projection = { where: { isPublic: false, privacyApprovedAt: { not: null } } };'],
  ['relation predicate', `prisma.story.findMany({ where: { mediaAssets: { some: ${where} } } })`, true],
  ['unfiltered relation predicate', 'prisma.story.findMany({ where: { mediaAssets: { some: {} } } })', false],
  ['non-query return value', 'const record = { mediaAssets: [] };', true],
  ['bracket access', 'prisma["mediaAsset"]["findUnique"]({ where: { id: "x" } })', false],
];
for (const [label, source, safe, shared] of cases) test(label, () => assert.equal(fixture(source, shared).length === 0, safe));

const ROOT = fileURLToPath(new URL('../', import.meta.url));
test('every explicit public media query has approved publication predicates', () => {
  const files = sources(join(ROOT, 'src'));
  assert.ok(files.length > 0, 'no source files');
  const program = makeProgram(files, ROOT);
  const check = scanner(program);
  const offenders = files.flatMap(file => {
    const key = relative(ROOT, file).replaceAll('\\', '/');
    if (key.includes('/admin/') || key.startsWith('src/app/api/admin/')) return [];
    const text = readFileSync(file, 'utf8');
    // Retain the prior broad filename-level coverage as a secondary tripwire.
    const legacy = /mediaAsset[.](?:findMany|findFirst|findUnique)|mediaAssets:\s*[{]/.test(text)
      ? ['isPublic', 'privacyApprovedAt'].filter(token => !text.includes(token)).map(token => `legacy guard missing ${token}`) : [];
    return [...check(program.getSourceFile(file)), ...legacy].map(error => `${key}:${error}`);
  });
  assert.deepEqual(offenders, []);
});
