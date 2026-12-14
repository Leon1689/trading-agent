import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import ts from 'typescript';
import { messages } from '../src/shared/messages.ts';
const src = fileURLToPath(new URL('../src/', import.meta.url));
const cjk = /[\u3400-\u9fff]/u;
function directlyVisibleStrings(file, body) {
  const tree = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const raw = [];
  function walk(n) {
    if (
      (ts.isJsxText(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) &&
      cjk.test(n.text)
    ) {
      const parent = n.parent;
      const field =
        ts.isJsxAttribute(parent) &&
        parent.name.getText() === 'label' &&
        parent.parent.parent.tagName?.getText() === 'StudyInput' &&
        Object.hasOwn(messages, n.text);
      if (!field && (ts.isJsxText(n) || ts.isJsxAttribute(parent) || ts.isJsxExpression(parent)))
        raw.push([file, tree.getLineAndCharacterOfPosition(n.getStart()).line + 1, n.text.trim()]);
    }
    ts.forEachChild(n, walk);
  }
  walk(tree);
  return raw;
}
test('visible JSX labels and native attributes use translations, including typed study field labels', () => {
  const files = readdirSync(src, { recursive: true }).filter((p) => p.endsWith('.tsx'));
  assert(files.includes(join('features', 'chat', 'OrderStudyForm.tsx')));
  assert.deepEqual(
    files.flatMap((f) => directlyVisibleStrings(f, readFileSync(join(src, f), 'utf8'))),
    [],
  );
  assert.equal(
    directlyVisibleStrings(
      'negative.tsx',
      '<label title="直接属性">未翻译{"未翻译"}<StudyInput label="不存在的新键"/></label>',
    ).length,
    4,
  );
});
function digits(s) {
  return (
    s
      .replace(/\{[\w]+\}/g, '')
      .replaceAll(',', '')
      .match(/\d+(?:\.\d+)?%?/g) ?? []
  ).sort();
}
function tradingTerms(s) {
  return (
    s.match(
      /(?<![A-Z0-9_])(?:PAPER|LIVE|LOCAL_SIM|IBKR|OCO|DU|UTC|CC|CSP|BUY|SELL|GTC|DAY)(?![A-Z0-9_])/g,
    ) ?? []
  ).sort();
}
test('trading modes, directions, time references and numeric literals remain stable across the whole message catalogue', () => {
  for (const [key, locales] of Object.entries(messages)) {
    for (const [language, translated] of Object.entries(locales)) {
      assert.ok(translated.trim(), key);
      assert.deepEqual(digits(translated), digits(key), language + ' ' + key);
      assert.deepEqual(tradingTerms(translated), tradingTerms(key), language + ' ' + key);
    }
  }
});
