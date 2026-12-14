import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

async function browserSession(runtime) {
  const origin = 'http://127.0.0.1:3100';
  const token = 'explicit-synthetic-roll-ledger-acceptance-token';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const request = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await request('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await request('/api/session', { headers: { cookie } })).json()).data
    .csrfToken;
  const post = (path, data) =>
    request(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(data),
    });
  const get = (path) => request(path, { headers: { cookie } });
  const ok = async (response) => {
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return { post, get, ok };
}
for (const scenario of [
  { first: 'close', openingGross: 12300, net: 8000, label: 'close first / net credit' },
  { first: 'open', openingGross: 2000, net: -2300, label: 'open first / net debit' },
])
  test(`W08 complete local journey: ${scenario.label}, independent cash, partial cancellation and cost recheck`, async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'roll-ledger-acceptance-'));
    let calls = 0;
    let accountReads = 0;
    const make = () =>
      createStandaloneRuntime({
        home,
        runner: async () => {
          calls++;
          throw Error('No model in deterministic acceptance');
        },
        providers: {
          readAccountIds: () => ['DU1'],
          capabilities: () => [],
          request: async (name) => {
            if (name === 'broker.accounts') {
              accountReads++;
              return {
                source: 'explicit synthetic account',
                mode: 'synthetic',
                asOf: null,
                receivedAt: '2026-12-10T01:01:00Z',
                data: [{ accountId: 'DU1', currency: 'USD' }],
                missing: [],
              };
            }
            calls++;
            throw Error('Unexpected provider call in deterministic acceptance');
          },
        },
        config: {
          scheduler: { enabled: false },
          strategyMonitoring: { enabled: false },
          orderMonitoring: { enabled: false },
          providers: {
            mode: 'synthetic',
            ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1'] },
          },
          execution: {
            mode: 'IBKR_PAPER',
            ibkr: {
              baseUrl: 'http://127.0.0.1:59999/v1/api',
              environment: 'PAPER',
              accountIds: ['DU1'],
            },
          },
        },
      });
    let runtime = await make();
    t.after(async () => {
      await runtime.close();
      rmSync(home, { recursive: true, force: true });
    });
    const ledger = runtime.ledger;
    const store = runtime.service.store;
    ledger.change({
      action: 'savePosition',
      revision: 0,
      data: {
        symbol: 'TEST',
        shares: 300,
        nominalCost: '15000',
        openingNetPremium: '400',
        asOf: '2026-12-08',
        openingCoverage: {
          throughDate: '2026-12-07',
          scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
          sourceRef: 'synthetic cutoff',
        },
      },
    });
    ledger.change({
      action: 'saveTrade',
      revision: 1,
      data: {
        id: 'old-ledger-trade',
        symbol: 'TEST',
        strategy: 'CC',
        status: 'open',
        contracts: 3,
        openPremium: '300',
        buybackCost: '0',
        fees: '3',
        date: '2026-12-08',
        note: 'original raw note',
      },
    });
    const fields = {
      accountId: 'DU1',
      symbol: 'TEST',
      assetClass: 'OPTION',
      right: 'CALL',
      quantity: 2,
      multiplier: 100,
      strike: '55',
      expiration: '2027-01-15',
      type: 'LIMIT',
      currency: 'USD',
      timeInForce: 'DAY',
      session: 'REGULAR',
    };
    const openingPrice = (scenario.openingGross / 10000).toFixed(2);
    for (const [role, extra] of [
      ['close', { side: 'BUY', positionEffect: 'CLOSE', conid: 1, limitPrice: '0.40' }],
      [
        'open',
        {
          side: 'SELL',
          positionEffect: 'OPEN',
          conid: 2,
          limitPrice: openingPrice,
          expiration: '2027-02-19',
        },
      ],
    ])
      store.put(
        'tradeIntent',
        'synthetic-' + role,
        {
          clientOrderId: 'synthetic-' + role,
          brokerOrderId: 'synthetic-' + role,
          status: 'ACKNOWLEDGED',
          fields: { ...fields, ...extra },
          receipt: {
            orderId: 'synthetic-' + role,
            snapshot: true,
            status: 'Submitted',
            filledQuantity: 0,
            remainingQuantity: 2,
          },
          warnings: ['Explicit synthetic observation; no order submitted'],
        },
        0,
      );
    let api = await browserSession(runtime);
    let bindingRevision = 0;
    async function bind() {
      await api.ok(
        await api.post('/api/human/ledger-bindings', {
          symbol: 'TEST',
          accountId: 'DU1',
          currency: 'USD',
          ledgerRevision: ledger.read().revision,
          expectedBindingRevision: bindingRevision,
        }),
      );
      bindingRevision++;
    }
    await bind();
    const original = ledger.read();
    const initialP = ledger.view().rows[0].netPremium;
    const created = await api.ok(
      await api.post('/api/human/wheel-rolls', {
        accountId: 'DU1',
        closeOrderId: 'synthetic-close',
        openOrderId: 'synthetic-open',
        closeRevision: 1,
        openRevision: 1,
        closeEstimatedFeesCents: '100',
        openEstimatedFeesCents: '200',
      }),
    );
    const path = '/api/human/wheel-rolls/' + created.record.id;
    const list = async () =>
      (await api.ok(await api.get('/api/human/wheel-rolls?accountId=DU1')))[0];
    const review = (view) =>
      api.post(path + '/recheck', {
        accountId: 'DU1',
        revision: view.record.revision,
        observationHash: view.observationHash,
      });
    assert.equal(created.progress, 'NO_FILLS');
    const observe = (role, status, filled, remaining) => {
      const old = store.require('tradeIntent', 'synthetic-' + role);
      store.put(
        'tradeIntent',
        old.id,
        {
          ...old,
          receipt: { ...old.receipt, status, filledQuantity: filled, remainingQuantity: remaining },
        },
        old.revision,
      );
    };
    const actualSources = [];
    async function record(role) {
      const source = {
        kind: 'HUMAN_RECONCILED',
        accountId: 'DU1',
        eventId: 'synthetic-fill-' + role,
        sourceRef: 'Explicit synthetic execution / ' + role,
      };
      const common = {
        revision: ledger.read().revision,
        bindingRevision,
        symbol: 'TEST',
        source,
        asOf: '2026-12-10',
        contracts: 1,
      };
      const input =
        role === 'close'
          ? {
              ...common,
              tradeId: 'old-ledger-trade',
              openingGrossCents: 10000,
              openingFeesCents: 100,
              buybackCents: 4000,
              closingFeesCents: 100,
            }
          : {
              ...common,
              strategy: 'CC',
              grossCents: scenario.openingGross,
              feesCents: 200,
              contractRef: 'Synthetic TEST CALL new contract',
              relatedTradeId: 'old-ledger-trade',
              note: 'new leg raw note',
            };
      const base = '/api/human/ledger-option-' + role;
      const access = {
        accountId: 'DU1',
        expectedBindingRevision: bindingRevision,
        allowedScopes: ['ledger', 'broker'],
      };
      const preview = await api.ok(await api.post(base + '/preview', { ...access, input }));
      const result = await api.ok(
        await api.post(base + '/save', {
          ...access,
          input: {
            ...input,
            digest: preview.digest,
            humanReviewed: true,
            ...(role === 'close'
              ? { actualBuybackConfirmed: true }
              : { actualOpeningConfirmed: true }),
          },
        }),
      );
      actualSources.push(result.eventId);
      assert.equal(
        (
          await api.post(base + '/save', {
            ...access,
            input: {
              ...input,
              digest: preview.digest,
              humanReviewed: true,
              ...(role === 'close'
                ? { actualBuybackConfirmed: true }
                : { actualOpeningConfirmed: true }),
            },
          })
        ).status,
        409,
      );
      observe(role, 'Submitted', 1, 1);
    }
    await record(scenario.first);
    const first = await list();
    assert.equal(first.progress, scenario.first === 'close' ? 'CLOSE_ONLY' : 'OPEN_ONLY');
    assert.equal(first.needsRecheck, true);
    assert.ok(first.changes.includes('LEDGER'));
    assert.equal(first.ledgerUpdated, false);
    assert.equal(first.executionAuthorized, false);
    assert.equal((await review(created)).status, 409);
    const reviewed = await api.ok(await review(first));
    assert.equal(reviewed.record.revision, 2);
    assert.equal(reviewed.needsRecheck, false);
    await bind();
    await record(scenario.first === 'close' ? 'open' : 'close');
    const partial = await list();
    assert.equal(partial.progress, 'PARTIAL');
    assert.ok(partial.changes.includes('LEDGER'));
    assert.equal((await review(reviewed)).status, 409);
    const executions = ['close', 'open'].map((role) => ({
      executionId: 'synthetic-fill-' + role,
      accountId: 'DU1',
      orderRef: 'synthetic-' + role,
      instrumentId: role === 'close' ? '1' : '2',
      side: role === 'close' ? 'BUY' : 'SELL',
      currency: 'USD',
      quantity: '1',
      price: role === 'close' ? '0.40' : openingPrice,
      commission: role === 'close' ? '1.00' : '2.00',
      asOf: '2026-12-10T01:00:00Z',
    }));
    store.put(
      'snapshot',
      'synthetic-cash',
      {
        immutable: true,
        accountId: 'DU1',
        source: 'explicit-synthetic-executions',
        mode: 'synthetic',
        inputAuthority: 'SYNTHETIC_FIXTURE',
        asOf: '2026-12-10T01:00:00Z',
        receivedAt: '2026-12-10T01:01:00Z',
        data: { accountId: 'DU1', positions: [], cash: [], executions },
      },
      0,
    );
    const cashInput = (view) => ({
      accountId: 'DU1',
      revision: view.record.revision,
      observationHash: view.observationHash,
      snapshotId: 'synthetic-cash',
      snapshotRevision: 1,
      priceUnit: 'PER_UNDERLYING_UNIT',
      commissionUnit: 'PER_EXECUTION_TOTAL',
      commissionCurrency: 'USD',
      semanticsConfirmed: true,
    });
    const report = await api.ok(await api.post(path + '/execution-cash', cashInput(partial)));
    assert.equal(report.close.netCashCents, '-4100');
    assert.equal(report.open.netCashCents, String(scenario.openingGross - 200));
    assert.equal(report.observedNetCashCents, String(scenario.net));
    assert.equal(report.observedFeesCents, '300');
    assert.equal(report.finalSettlementVerified, false);
    assert.equal(report.ledgerUpdated, false);
    assert.equal(Math.round((ledger.view().rows[0].netPremium - initialP) * 100), scenario.net);
    assert.deepEqual(ledger.read().positions, original.positions);
    const old = ledger.read().trades.find((x) => x.id === 'old-ledger-trade');
    assert.equal(old.contracts, 2);
    assert.equal(old.status, 'open');
    assert.equal(ledger.read().trades.filter((x) => x.closeEvidence).length, 1);
    assert.equal(ledger.read().trades.filter((x) => x.openEvidence).length, 1);
    assert.deepEqual(
      ledger.readEvents({ after: 2 }).map((x) => x.eventId),
      actualSources,
    );
    assert.equal(ledger.readEvents({ after: 2 }).filter((x) => x.payload.optionClose).length, 1);
    assert.equal(ledger.readEvents({ after: 2 }).filter((x) => x.payload.optionOpen).length, 1);
    observe('close', 'Cancelled', 1, 0);
    observe('open', 'Cancelled', 1, 0);
    const cancelled = await list();
    assert.equal(cancelled.progress, 'PARTIAL');
    assert.equal(cancelled.current.close.terminal, true);
    assert.equal(cancelled.current.open.terminal, true);
    assert.equal((await api.post(path + '/execution-cash', cashInput(partial))).status, 409);
    const final = await api.ok(await review(cancelled));
    assert.equal(final.record.revision, 3);
    const auditCount = store
      .events(1000)
      .filter((x) => x.operation === 'wheel.roll.leg.observed').length;
    assert.equal(auditCount, 6);
    assert.equal((await api.ok(await review(final))).record.revision, 3);
    assert.equal(
      store.events(1000).filter((x) => x.operation === 'wheel.roll.leg.observed').length,
      6,
    );
    const state = ledger.read();
    const sourceEvents = ledger.readEvents();
    const orders = store.list('tradeIntent');
    await runtime.close();
    runtime = await make();
    api = await browserSession(runtime);
    assert.deepEqual(runtime.ledger.read(), state);
    assert.deepEqual(runtime.ledger.readEvents(), sourceEvents);
    assert.deepEqual(runtime.service.store.list('tradeIntent'), orders);
    // Re-enter through the positions page. The cash projection alone accepts a narrower view.
    const accounts = await api.ok(await api.get('/api/accounts'));
    assert.deepEqual(
      accounts.accounts.map((item) => item.accountId),
      ['DU1'],
    );
    assert.deepEqual(
      accounts.snapshots.map(({ id, accountId }) => [id, accountId]),
      [['synthetic-cash', 'DU1']],
    );
    assert.equal(accountReads, 1);
    assert.deepEqual(await list(), final);
    const replayedCash = await api.ok(await api.post(path + '/execution-cash', cashInput(final)));
    assert.equal(replayedCash.observedNetCashCents, String(scenario.net));
    assert.equal(runtime.service.store.paperOrders().length, 0);
    assert.equal(calls, 0);
  });
