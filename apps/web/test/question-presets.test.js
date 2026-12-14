import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QUESTION_PRESETS, appendQuestionPreset } from '../src/features/chat/question-presets.ts';

test('research presets preserve explicit user conditions without supplying financial defaults or granting scopes', () => {
  const original = '仅研究，预算10000，不接受25%默认回撤，使用下一交易日09:30。';
  for (const preset of QUESTION_PRESETS) {
    const result = appendQuestionPreset(original, preset, 'DU-test');
    assert.ok(result.startsWith(original + '\n\n'));
    assert.ok(result.includes(preset.question));
    assert.equal(result.includes('DU-test'), preset.accountContext === true);
    assert.ok(!preset.question.includes('100000'));
  }
  const screen = QUESTION_PRESETS.find((preset) => preset.id === 'screen');
  assert.ok(screen);
  assert.match(screen.question, /筛选依据/);
  assert.match(screen.question, /先确认/);
  assert.throws(() => appendQuestionPreset('x'.repeat(20_000), screen, ''), /20000/);
});

test('account-scoped questions retain exact selected identifier and no selection invents no account', () => {
  const wheel = QUESTION_PRESETS.find((preset) => preset.id === 'wheel');
  assert.ok(wheel);
  const account = 'DU\n"review"';
  assert.ok(appendQuestionPreset('', wheel, account).includes(JSON.stringify(account)));
  assert.equal(appendQuestionPreset('', wheel, ''), wheel.question);
});
