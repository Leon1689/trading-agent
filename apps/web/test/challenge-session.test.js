import test from 'node:test';
import assert from 'node:assert/strict';
import { ChallengeSession, reviewsForClient } from '../src/features/inbox/challenge-session.ts';
import { UiInputError } from '../src/shared/input-error.ts';
const card = { id: 'draft1', revision: 3, challengeId: 'one' };
const second = { id: 'draft2', revision: 5, challengeId: 'two' };
test('review release and acceptance take the same browser handle only once without leaking the order or accepting through the exit path', async () => {
  const calls = [];
  const session = new ChallengeSession({
    write: async (path, body, schema) => {
      calls.push({ path, body });
      return schema.parse({
        id: card.id,
        revision: 4,
        reviewReleased: true,
        orderSubmitted: false,
      });
    },
  });
  session.hold({ ...card, order: { private: 'never' } });
  assert.equal(session.take({ ...card, id: 'other' }), false);
  assert.equal(session.take({ ...card, revision: 2 }), false);
  const releasing = session.release(card);
  assert.equal(session.take(card), false);
  await Promise.all([releasing, session.release(card), session.releaseAll()]);
  assert.deepEqual(calls, [
    { path: '/api/human/order-drafts/draft1/release', body: { revision: 3, challengeId: 'one' } },
  ]);
  session.hold(second);
  assert.equal(session.take(second), true);
  await session.release(second);
  assert.equal(calls.length, 1);
});
test('refresh waits for all open reviews even if one release fails and cannot re-enable an old confirmation', async () => {
  const writes = [];
  let resolve;
  const signal = new Promise((r) => {
    resolve = r;
  });
  const session = new ChallengeSession({
    write: async (path, body) => {
      writes.push(path);
      if (body.challengeId === 'one') throw Error('offline');
      await signal;
      return { id: second.id, revision: 6, reviewReleased: true, orderSubmitted: false };
    },
  });
  session.hold(card);
  session.hold(second);
  let done = false;
  const pending = session.releaseAll().finally(() => (done = true));
  assert.equal(session.take(card), false);
  assert.equal(session.take(second), false);
  await new Promise((r) => setImmediate(r));
  assert.equal(done, false);
  resolve();
  await assert.rejects(pending, UiInputError);
  assert.equal(writes.length, 2);
  await session.releaseAll();
  assert.equal(writes.length, 2);
});
test('release acknowledgement must match the exact draft and next version, and late completion leaves newer handles alone', async () => {
  for (const result of [
    { id: 'another', revision: 4 },
    { id: card.id, revision: 5 },
  ]) {
    const s = new ChallengeSession({
      write: async () => ({ ...result, reviewReleased: true, orderSubmitted: false }),
    });
    s.hold(card);
    const old = s.release(card);
    const fresh = { ...card, revision: 6, challengeId: 'fresh' };
    s.hold(fresh);
    await assert.rejects(old, UiInputError);
    assert.equal(s.take(card), false);
    assert.equal(s.take(fresh), true);
  }
});

test('a remounted inbox waits for a late-issued review to be returned and released, scoped to one client', async () => {
  let allowIssue;
  let allowRelease;
  const delayed = new Promise((resolve) => (allowIssue = resolve));
  const closed = new Promise((resolve) => (allowRelease = resolve));
  const client = {
    write: async () => {
      await closed;
      return { id: card.id, revision: 4, reviewReleased: true, orderSubmitted: false };
    },
  };
  const initial = reviewsForClient(client);
  let loaded = false;
  const late = initial.issuingReview(async () => {
    await delayed;
    initial.hold(card);
    await initial.release(card);
  });
  const waiting = reviewsForClient(client)
    .settled()
    .then(() => {
      loaded = true;
    });
  await reviewsForClient({ ...client }).settled();
  assert.equal(loaded, false);
  allowIssue();
  await new Promise((r) => setImmediate(r));
  assert.equal(loaded, false);
  assert.equal(initial.take(card), false);
  allowRelease();
  await Promise.all([late, waiting]);
  assert.equal(loaded, true);
});
