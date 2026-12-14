import test from 'node:test';
import assert from 'node:assert/strict';
import { DesktopDelivery, desktopReadTimeoutMs } from '../src/features/inbox/desktop-delivery.ts';
import {
  createNotificationPrivacy,
  watchDesktopPage,
  watchNotificationPrivacy,
} from '../src/features/inbox/notification-lifecycle.ts';
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
function fixture(overrides = {}) {
  const state = {
    rows: [{ id: 'old', read: false }],
    shown: [],
    reads: 0,
    permission: 'granted',
    scheduled: 0,
    opens: 0,
    deadlines: [],
  };
  const ports = {
    permission: () => state.permission,
    requestPermission: async () => state.permission,
    read: async (signal) => {
      state.reads++;
      state.signal = signal;
      return state.rows;
    },
    show: (tag, onOpen, onError, onShow) => {
      const notice = { tag, onOpen, onError, onShow, closed: false };
      state.shown.push(notice);
      return () => {
        notice.closed = true;
      };
    },
    schedule: () => {
      state.scheduled++;
      return () => state.scheduled--;
    },
    deadline: (work, milliseconds) => {
      const timer = { work, milliseconds, cancelled: false };
      state.deadlines.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    onOpen: () => state.opens++,
    changed: (next) => {
      state.latest = next;
    },
    ...overrides,
  };
  return { state, ports, delivery: new DesktopDelivery(ports) };
}

test('delivery requires opt-in, skips the initial backlog and never forwards notification content', async () => {
  const f = fixture();
  await f.delivery.poll();
  assert.equal(f.state.reads, 0);
  await f.delivery.enable();
  assert.equal(f.state.shown.length, 0);
  f.state.rows = [
    { id: 'new', read: false, message: 'PRIVATE_ACCOUNT_VALUE' },
    { id: 'read', read: true },
    { id: 'old', read: false },
  ];
  await f.delivery.poll();
  assert.equal(f.state.shown.length, 1);
  assert.match(f.state.shown[0].tag, /^trading-notice-\d+-1$/);
  assert.equal(JSON.stringify(f.state.shown).includes('PRIVATE_ACCOUNT_VALUE'), false);
  f.state.shown[0].onOpen();
  assert.equal(f.state.opens, 1);
  await f.delivery.poll();
  assert.equal(f.state.shown.length, 1);
  f.delivery.stop();
  assert.equal(f.state.shown[0].closed, true);
  f.state.shown[0].onOpen();
  assert.equal(f.state.opens, 1);
  assert.equal(f.state.scheduled, 0);
});

test('stopping permission or feed waits cannot re-enable or deliver late responses', async () => {
  const permission = deferred();
  const f = fixture({ requestPermission: () => permission.promise });
  const enabling = f.delivery.enable();
  f.delivery.stop();
  permission.resolve('granted');
  await enabling;
  assert.equal(f.state.reads, 0);
  assert.equal(f.delivery.snapshot().status, 'OFF');
  const g = fixture();
  await g.delivery.enable();
  const feed = deferred();
  g.ports.read = async (signal) => {
    g.state.signal = signal;
    return feed.promise;
  };
  const polling = g.delivery.poll();
  g.delivery.stop();
  assert.equal(g.state.signal.aborted, true);
  feed.resolve([{ id: 'late', read: false }]);
  await polling;
  assert.equal(g.state.shown.length, 0);
  assert.equal(g.delivery.snapshot().status, 'OFF');
});

test('an older enable completion cannot replace a newer baseline', async () => {
  const pending = deferred();
  let reads = 0;
  const f = fixture({
    read: async () => (++reads === 1 ? pending.promise : [{ id: 'new-baseline', read: false }]),
  });
  const first = f.delivery.enable();
  await Promise.resolve();
  await f.delivery.enable();
  pending.resolve([{ id: 'wrong-baseline', read: false }]);
  await first;
  f.ports.read = async () => [{ id: 'new-baseline', read: false }];
  await f.delivery.poll();
  assert.equal(f.state.shown.length, 0);
  assert.equal(f.delivery.snapshot().status, 'ACTIVE');
  f.delivery.stop();
});

test('unsupported, denied, revoked and read failures are explicit stopped states', async () => {
  for (const permission of ['unsupported', 'denied']) {
    const f = fixture({ permission: () => permission, requestPermission: async () => permission });
    await f.delivery.enable();
    assert.equal(f.state.reads, 0);
    assert.equal(
      f.delivery.snapshot().error,
      permission === 'unsupported' ? 'UNSUPPORTED' : 'PERMISSION_DENIED',
    );
  }
  const f = fixture();
  await f.delivery.enable();
  f.state.permission = 'denied';
  await f.delivery.poll();
  assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
  assert.equal(f.state.scheduled, 0);
  const g = fixture({
    read: async () => {
      throw Error('PRIVATE_RESPONSE');
    },
  });
  await g.delivery.enable();
  assert.equal(g.delivery.snapshot().error, 'READ_FAILED');
  assert.equal(JSON.stringify(g.delivery.snapshot()).includes('PRIVATE'), false);
});

test('constructor and asynchronous OS failures stop further delivery without sending private diagnostics', async () => {
  const f = fixture({
    show: () => {
      throw Error('PRIVATE_OS_FAILURE');
    },
  });
  await f.delivery.enable();
  f.state.rows = [{ id: 'new', read: false }];
  await f.delivery.poll();
  assert.equal(f.delivery.snapshot().error, 'DELIVERY_FAILED');
  const g = fixture();
  await g.delivery.enable();
  g.state.rows = [{ id: 'new', read: false }];
  await g.delivery.poll();
  g.state.shown[0].onError();
  assert.equal(g.delivery.snapshot().error, 'DELIVERY_FAILED');
  assert.equal(g.state.shown[0].closed, true);
  assert.equal(g.state.scheduled, 0);
});

test('one outstanding read, session-wide dedupe and full-window gaps do not become duplicate or invented notifications', async () => {
  const f = fixture();
  await f.delivery.enable();
  const gate = deferred();
  let reads = 0;
  f.ports.read = async () => {
    reads++;
    return gate.promise;
  };
  const first = f.delivery.poll();
  await f.delivery.poll();
  assert.equal(reads, 1);
  gate.resolve([{ id: 'new', read: false }]);
  await first;
  f.ports.read = async () => [];
  await f.delivery.poll();
  f.ports.read = async () => [{ id: 'new', read: false }];
  await f.delivery.poll();
  assert.equal(f.state.shown.length, 1);
  f.ports.read = async () =>
    Array.from({ length: 200 }, (_, i) => ({ id: `gap-${i}`, read: false }));
  await f.delivery.poll();
  assert.equal(f.delivery.snapshot().error, 'FEED_GAP');
  assert.equal(f.state.shown.length, 1);
});

test('retained desktop handles and dedupe memory are bounded', async () => {
  const f = fixture();
  await f.delivery.enable();
  f.state.rows = Array.from({ length: 41 }, (_, i) => ({ id: `notice-${i}`, read: false }));
  await f.delivery.poll();
  assert.equal(f.state.shown.length, 41);
  assert.equal(f.state.shown[0].closed, true);
  assert.equal(f.state.shown.at(-1).closed, false);
  for (let batch = 0; batch < 50; batch++) {
    f.state.rows = Array.from({ length: 199 }, (_, i) => ({
      id: `read-${batch}-${i}`,
      read: true,
    }));
    await f.delivery.poll();
  }
  f.state.rows = Array.from({ length: 199 }, (_, i) => ({ id: `over-${i}`, read: true }));
  await f.delivery.poll();
  assert.equal(f.delivery.snapshot().error, 'HISTORY_LIMIT');
  assert.equal(
    f.state.shown.every((n) => n.closed),
    true,
  );
});

test('permission revoked during baseline or polling prevents desktop delivery and active status', async () => {
  for (const baseline of [true, false]) {
    const f = fixture();
    if (!baseline) await f.delivery.enable();
    const pending = deferred();
    f.ports.read = () => pending.promise;
    const polling = baseline ? f.delivery.enable() : f.delivery.poll();
    await Promise.resolve();
    f.state.permission = 'denied';
    pending.resolve([{ id: 'private-late', read: false }]);
    await polling;
    assert.equal(f.state.shown.length, 0);
    assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
    assert.equal(f.state.scheduled, 0);
  }
});

test(
  'baseline timeout aborts a noncooperative read, settles enable and requires a fresh manual baseline',
  { timeout: 1000 },
  async () => {
    const stalled = deferred();
    const f = fixture({
      read: (signal) => {
        f.state.signal = signal;
        return stalled.promise;
      },
    });
    const enabling = f.delivery.enable();
    await Promise.resolve();
    assert.equal(f.delivery.snapshot().status, 'STARTING');
    const deadline = f.state.deadlines.at(-1);
    assert.equal(deadline.milliseconds, desktopReadTimeoutMs);
    assert.equal(deadline.milliseconds, 30000);
    deadline.work();
    await enabling;
    assert.equal(f.state.signal.aborted, true);
    assert.equal(deadline.cancelled, true);
    assert.equal(f.delivery.snapshot().status, 'FAILED');
    assert.equal(f.delivery.snapshot().error, 'READ_TIMEOUT');
    assert.equal(f.state.scheduled, 0);
    assert.equal(f.state.shown.length, 0);
    f.ports.read = async () => [{ id: 'new-baseline', read: false }];
    await f.delivery.enable();
    assert.equal(f.delivery.snapshot().status, 'ACTIVE');
    stalled.resolve([{ id: 'late-old-response', read: false }]);
    await Promise.resolve();
    await f.delivery.poll();
    assert.equal(f.state.shown.length, 0);
    assert.equal(f.delivery.snapshot().error, null);
    f.delivery.stop();
  },
);

test(
  'poll timeout closes notices and schedules no retry; a late rejected transport cannot overwrite recovery',
  { timeout: 1000 },
  async () => {
    const f = fixture();
    await f.delivery.enable();
    f.state.rows = [{ id: 'shown', read: false }];
    await f.delivery.poll();
    const stalled = Promise.withResolvers();
    f.ports.read = (signal) => {
      f.state.signal = signal;
      return stalled.promise;
    };
    const polling = f.delivery.poll();
    f.state.deadlines.at(-1).work();
    await polling;
    assert.equal(f.state.signal.aborted, true);
    assert.equal(f.delivery.snapshot().error, 'READ_TIMEOUT');
    assert.equal(f.state.shown[0].closed, true);
    assert.equal(f.state.scheduled, 0);
    const readCount = f.state.deadlines.length;
    await f.delivery.poll();
    assert.equal(f.state.deadlines.length, readCount);
    f.ports.read = async () => [{ id: 'missed-while-stopped', read: false }];
    await f.delivery.enable();
    stalled.reject(new Error('PRIVATE_LATE_TRANSPORT_FAILURE'));
    await Promise.resolve();
    await f.delivery.poll();
    assert.equal(f.delivery.snapshot().status, 'ACTIVE');
    assert.equal(f.delivery.snapshot().delivered, 0);
    assert.equal(f.state.shown.length, 1);
    f.delivery.stop();
  },
);

test(
  'stop settles ignored-abort reads immediately and removes each pending deadline without changing newer state',
  { timeout: 1000 },
  async () => {
    for (const baseline of [true, false]) {
      const f = fixture();
      if (!baseline) await f.delivery.enable();
      const pending = deferred();
      f.ports.read = (signal) => {
        f.state.signal = signal;
        return pending.promise;
      };
      const work = baseline ? f.delivery.enable() : f.delivery.poll();
      await Promise.resolve();
      f.delivery.stop();
      await work;
      assert.equal(f.state.signal.aborted, true);
      assert(f.state.deadlines.every((timer) => timer.cancelled));
      assert.equal(f.delivery.snapshot().status, 'OFF');
      assert.equal(f.delivery.snapshot().error, null);
      pending.resolve([{ id: 'late', read: false }]);
      await Promise.resolve();
      assert.equal(f.state.shown.length, 0);
      assert.equal(f.state.scheduled, 0);
    }
  },
);

test('successful and failed reads cancel their deadlines so only an outstanding read can time out', async () => {
  const f = fixture();
  await f.delivery.enable();
  assert(f.state.deadlines.every((timer) => timer.cancelled));
  await f.delivery.poll();
  assert(f.state.deadlines.every((timer) => timer.cancelled));
  f.ports.read = async () => {
    throw new Error('PRIVATE_READ_FAILURE');
  };
  await f.delivery.poll();
  assert(f.state.deadlines.every((timer) => timer.cancelled));
  assert.equal(f.delivery.snapshot().error, 'READ_FAILED');
  assert.equal(f.state.scheduled, 0);
  assert(!JSON.stringify(f.delivery.snapshot()).includes('PRIVATE'));
});

test('desktop show and click observations are counted separately from attempts and never mark a notice read', async () => {
  const f = fixture();
  await f.delivery.enable();
  f.state.rows = [
    { id: 'first', read: false },
    { id: 'second', read: false },
  ];
  await f.delivery.poll();
  const counts = () => {
    const { delivered, shown, opened } = f.delivery.snapshot();
    return [delivered, shown, opened];
  };
  assert.deepEqual(counts(), [2, 0, 0]);
  const [a, b] = f.state.shown;
  a.onShow();
  a.onShow();
  assert.deepEqual(counts(), [2, 1, 0]);
  b.onOpen();
  b.onOpen();
  assert.deepEqual(counts(), [2, 1, 1]);
  assert.equal(f.state.opens, 1);
  assert(f.state.rows.every((item) => !item.read));
  f.delivery.stop();
  b.onShow();
  a.onOpen();
  b.onError();
  assert.deepEqual(counts(), [2, 1, 1]);
  assert.equal(f.delivery.snapshot().status, 'OFF');
  await f.delivery.enable();
  assert.deepEqual(counts(), [0, 0, 0]);
  a.onOpen();
  b.onShow();
  assert.deepEqual(counts(), [0, 0, 0]);
});
test('desktop callbacks from released handles or revoked permissions cannot open a private view', async () => {
  const f = fixture();
  await f.delivery.enable();
  f.state.rows = Array.from({ length: 42 }, (_, n) => ({ id: 'entry-' + n, read: false }));
  await f.delivery.poll();
  const [removed] = f.state.shown;
  assert.equal(removed.closed, true);
  removed.onShow();
  removed.onOpen();
  removed.onError();
  assert.equal(f.delivery.snapshot().shown, 0);
  assert.equal(f.delivery.snapshot().status, 'ACTIVE');
  f.state.permission = 'denied';
  f.state.shown.at(-1).onOpen();
  assert.equal(f.state.opens, 0);
  assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
});
test('desktop events during platform construction cannot report more shows than attempts', async () => {
  const f = fixture({
    show: (_, click, error, shown) => {
      shown();
      shown();
      click();
      return () => {};
    },
  });
  await f.delivery.enable();
  f.state.rows = [{ id: 'sync', read: false }];
  await f.delivery.poll();
  assert.equal(f.delivery.snapshot().shown, 1);
  assert.equal(f.delivery.snapshot().opened, 1);
  assert.equal(f.delivery.snapshot().delivered, 1);
});

function browserFixture(query) {
  const page = new EventTarget();
  const f = fixture({
    watchPage: (signal, leave, check) => watchDesktopPage(page, query, signal, leave, check),
  });
  return { ...f, page };
}
test('desktop permission changes close handles and abort pending reads without awaiting another poll', async () => {
  const permission = new EventTarget();
  const f = browserFixture(async () => permission);
  await f.delivery.enable();
  f.state.rows = [{ id: 'shown', read: false }];
  await f.delivery.poll();
  const pending = deferred();
  f.ports.read = (signal) => {
    f.state.signal = signal;
    return pending.promise;
  };
  const polling = f.delivery.poll();
  f.state.permission = 'default';
  permission.dispatchEvent(new Event('change'));
  assert.equal(f.state.signal.aborted, true);
  assert.equal(f.state.shown[0].closed, true);
  assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
  f.state.permission = 'granted';
  permission.dispatchEvent(new Event('change'));
  pending.resolve([{ id: 'late', read: false }]);
  await polling;
  assert.equal(f.state.scheduled, 0);
  assert.equal(f.state.shown.length, 1);
  assert.equal(f.delivery.snapshot().status, 'FAILED');
});

test('unsupported permissions queries fall back to checking the grant on focus', async () => {
  for (const query of [
    () => {
      throw new TypeError('permissions unavailable');
    },
    async () => {
      throw new TypeError('unsupported name');
    },
  ]) {
    const f = browserFixture(query);
    await f.delivery.enable();
    assert.equal(f.delivery.snapshot().status, 'ACTIVE');
    f.state.permission = 'denied';
    f.page.dispatchEvent(new Event('focus'));
    assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
    assert.equal(f.state.scheduled, 0);
  }
});

test('page navigation cancels a prompt or a baseline and cannot reactivate a cached page', async () => {
  for (const prompt of [true, false]) {
    const pending = deferred();
    const f = browserFixture(async () => new EventTarget());
    if (prompt) {
      f.state.permission = 'default';
      f.ports.requestPermission = () => pending.promise;
    } else {
      f.ports.read = (signal) => {
        f.state.signal = signal;
        return pending.promise;
      };
    }
    const enabling = f.delivery.enable();
    await Promise.resolve();
    f.page.dispatchEvent(new Event('focus'));
    assert.equal(f.delivery.snapshot().status, 'STARTING');
    f.page.dispatchEvent(new Event('pagehide'));
    if (!prompt) assert.equal(f.state.signal.aborted, true);
    f.state.permission = 'granted';
    pending.resolve(prompt ? 'granted' : []);
    await enabling;
    f.page.dispatchEvent(new Event('pageshow'));
    assert.equal(f.delivery.snapshot().status, 'OFF');
    assert.equal(f.state.scheduled, 0);
    assert.equal(f.state.reads, 0);
  }
});

test('revocation before the grant response prevents the initial read', async () => {
  const grant = deferred();
  const f = browserFixture(async () => new EventTarget());
  f.ports.requestPermission = () => grant.promise;
  const enabling = f.delivery.enable();
  f.state.permission = 'denied';
  grant.resolve('granted');
  await enabling;
  assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
  assert.equal(f.state.reads, 0);
});

test('late permission queries and previous page observers cannot stop a newer opt-in', async () => {
  const old = deferred();
  const former = new EventTarget();
  const current = new EventTarget();
  const queries = [Promise.resolve(former), old.promise, Promise.resolve(current)];
  const f = browserFixture(() => queries.shift());
  assert.equal(queries.length, 3);
  await f.delivery.enable();
  await f.delivery.enable();
  await f.delivery.enable();
  f.state.permission = 'denied';
  old.resolve(former);
  await Promise.resolve();
  former.dispatchEvent(new Event('change'));
  assert.equal(f.delivery.snapshot().status, 'ACTIVE');
  current.dispatchEvent(new Event('change'));
  assert.equal(f.delivery.snapshot().error, 'PERMISSION_DENIED');
});

test('peer privacy changes hide notices on storage updates and page return, without auto-reveal', () => {
  const page = new EventTarget();
  let saved = 'false';
  let hidden = false;
  const stop = watchNotificationPrivacy(
    page,
    () => {
      hidden = true;
    },
    {
      getItem: (key) => (key === 'trading.notifications-hidden' ? saved : null),
    },
  );
  for (const name of ['storage', 'focus', 'pageshow']) {
    hidden = false;
    saved = 'true';
    page.dispatchEvent(new Event(name));
    assert.equal(hidden, true);
    saved = 'false';
    page.dispatchEvent(new Event(name));
    assert.equal(hidden, true);
  }
  stop();
  hidden = false;
  saved = 'true';
  page.dispatchEvent(new Event('storage'));
  assert.equal(hidden, false);
});

test('search and inbox keep a shared hidden choice across remounts when browser storage is denied', () => {
  const page = new EventTarget();
  const denied = () => {
    throw new Error('storage denied');
  };
  const privacy = createNotificationPrivacy({ getItem: denied, setItem: denied });
  const inbox = [];
  const search = [];
  const stopInbox = privacy.subscribe(() => inbox.push(privacy.snapshot().hidden), page);
  const stopSearch = privacy.subscribe(() => search.push(privacy.snapshot().hidden), page);
  privacy.setHidden(true);
  stopInbox();
  stopSearch();
  assert.deepEqual(inbox, [true]);
  assert.deepEqual(search, [true]);
  const stop = privacy.subscribe(() => search.push(privacy.snapshot().hidden), page);
  assert.deepEqual(privacy.snapshot(), { hidden: true, preferenceFailed: true });
  privacy.setHidden(false);
  assert.deepEqual(inbox, [true]);
  assert.deepEqual(search, [true, false]);
  stop();
});
