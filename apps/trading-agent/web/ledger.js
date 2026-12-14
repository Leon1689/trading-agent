/** Standalone human ledger interface; the existing deterministic ledger remains the sole write authority. */
export async function renderLedger(host, ui) {
  const { t, el, replace, button, notice, protect, ledger, form, valueView, table, raw, download } =
    ui;
  const summary = el('div', {});
  const workspace = el('div', {});
  const detail = el('div', {});
  const error = el('div', {});
  host.append(el('p', { class: 'help' }, t('ledgerHelp')), error, summary, workspace, detail);
  let current;
  const positionSchema = {
    type: 'object',
    required: ['symbol', 'shares', 'nominalCost', 'openingNetPremium', 'asOf'],
    properties: {
      symbol: { type: 'string', description: '例如 AAPL / e.g. AAPL' },
      shares: { type: 'number', description: '已核对的股数 / confirmed shares' },
      nominalCost: { type: 'string', description: '剩余股票名义总成本 USD / nominal total USD' },
      openingNetPremium: {
        type: 'string',
        description: '未逐笔录入的期初历史净额 USD / opening net premium',
      },
      asOf: { type: 'string', description: 'YYYY-MM-DD' },
      note: { type: 'string' },
    },
  };
  const tradeSchema = {
    type: 'object',
    required: [
      'symbol',
      'strategy',
      'status',
      'contracts',
      'openPremium',
      'buybackCost',
      'fees',
      'date',
    ],
    properties: {
      id: { type: 'string', description: '修改已有交易时保留ID / keep ID to edit' },
      symbol: { type: 'string' },
      strategy: { type: 'string', enum: ['CSP', 'CC'] },
      status: { type: 'string', enum: ['open', 'closed', 'expired', 'assigned'] },
      contracts: { type: 'integer' },
      openPremium: {
        type: 'string',
        description: '整笔已收到金额 USD，非每股 / total received USD',
      },
      buybackCost: {
        type: 'string',
        description: '整笔实际买回支出 USD，无支出填0 / actual total buyback; enter 0 if none',
      },
      fees: {
        type: 'string',
        description:
          '整笔实际期权费用 USD，无费用填0，勿含股票费用 / actual total option fees; enter 0 if none; exclude stock fees',
      },
      date: { type: 'string', description: 'YYYY-MM-DD' },
      note: { type: 'string' },
    },
  };
  const assignmentSchema = {
    type: 'object',
    required: ['tradeId', 'strike', 'multiplier', 'stockFees', 'assignedNominalCost', 'asOf'],
    properties: {
      tradeId: { type: 'string', description: '未平仓整笔交易ID / full open-trade ID' },
      strike: { type: 'string', description: '每股执行价 USD / strike per share' },
      multiplier: {
        type: 'integer',
        description: '每张交割股数；必须已核实 / verified deliverable shares per contract',
      },
      stockFees: { type: 'string', description: '整笔股票交割费 USD / assignment stock fees' },
      assignedNominalCost: {
        type: 'string',
        description:
          'CC实际交割批次的原名义总成本 USD；CSP填0 / assigned stock original total cost',
      },
      asOf: { type: 'string', description: '实际交割日期 YYYY-MM-DD / actual assignment date' },
    },
  };
  async function mutate(command) {
    replace(error);
    try {
      current = await ledger({ ...command, revision: current.revision });
      replace(workspace);
      draw();
    } catch (e) {
      replace(error, notice(e.message, 'error'));
      throw e;
    }
  }
  function edit(kind, initial = {}) {
    const spec =
      kind === 'savePosition'
        ? positionSchema
        : kind === 'saveTrade'
          ? tradeSchema
          : assignmentSchema;
    const f = form(spec, {
      asOf: new Date().toISOString().slice(0, 10),
      date: new Date().toISOString().slice(0, 10),
      openingNetPremium: '',
      buybackCost: '',
      fees: '',
      stockFees: '',
      assignedNominalCost: '0.00',
      ...initial,
    });
    const result = el('div', {});
    const card = el(
      'section',
      { class: 'card' },
      el(
        'div',
        { class: 'row' },
        el(
          'h2',
          {},
          t(kind === 'savePosition' ? 'position' : kind === 'saveTrade' ? 'trade' : 'assignment'),
        ),
        button(t('close'), () => replace(workspace), { class: 'btn small' }),
      ),
      f.element,
      result,
    );
    const submit = button(
      t(kind === 'assign' ? 'preview' : 'save'),
      async () => {
        replace(result);
        try {
          const data = f.read();
          if (kind === 'assign') {
            const revision = current.revision;
            const preview = await ledger({ action: 'previewAssignment', revision, data });
            const checked = el('input', { type: 'checkbox' });
            const confirm = button(
              t('approve'),
              async () => {
                confirm.disabled = true;
                try {
                  current = await ledger({ action: 'assign', revision, data });
                  replace(workspace);
                  draw();
                } catch (e) {
                  result.append(notice(e.message, 'error'));
                  confirm.disabled = false;
                }
              },
              { class: 'btn primary', disabled: true },
            );
            checked.addEventListener('change', () => (confirm.disabled = !checked.checked));
            result.append(
              valueView(preview),
              el('label', { class: 'check' }, checked, t('assignmentCheck')),
              el('div', { class: 'actions', style: 'margin-top:14px' }, confirm),
            );
          } else await mutate({ action: kind, data });
        } catch (e) {
          result.append(notice(e.message, 'error'));
        }
      },
      { class: 'btn primary' },
    );
    card.append(submit);
    replace(workspace, card);
    card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function draw() {
    const actions = el(
      'div',
      { class: 'actions' },
      button(t('refresh'), refresh, { class: 'btn small' }),
      button(
        t('backup'),
        () => download('options-ledger-backup.json', JSON.stringify(current, null, 2)),
        { class: 'btn small' },
      ),
      button(t('position'), () => edit('savePosition'), { class: 'btn primary' }),
      button(
        t('trade'),
        () => edit('saveTrade', { strategy: 'CSP', status: 'open', contracts: 1 }),
        { class: 'btn small' },
      ),
      button(t('assignment'), () => edit('assign'), { class: 'btn small' }),
    );
    const importFile = el('input', {
      type: 'file',
      accept: '.json,application/json',
      'aria-label': t('importLedger'),
    });
    importFile.addEventListener('change', () =>
      protect(async () => {
        const f = importFile.files?.[0];
        if (!f) return;
        if (f.size > 8 * 1024 * 1024) throw new Error(t('fileLarge'));
        const data = JSON.parse(await f.text());
        await mutate({ action: 'import', data });
      }),
    );
    replace(
      summary,
      el(
        'div',
        { class: 'row' },
        el('h2', {}, t('ledger')),
        el('span', { class: 'pill' }, `${t('revision')}: ${current.revision}`),
      ),
      el(
        'div',
        { class: 'ledger-summary' },
        ['holdingSymbols', 'nominalTotal', 'netPremium', 'actualTotal'].map((k) =>
          el(
            'div',
            { class: 'metric' },
            el('small', {}, ui.label(k)),
            el('strong', {}, ui.val(current.totals?.[k])),
          ),
        ),
      ),
      el('div', { class: 'ledger-tabs' }, actions),
      el('details', {}, el('summary', {}, t('importLedger')), importFile),
    );
    replace(detail);
    const pending = (current.proposals ?? []).filter((p) => p.status === 'pending');
    if (pending.length)
      detail.append(
        el(
          'section',
          { class: 'card' },
          el('h2', {}, t('proposals')),
          pending.map((p) =>
            el(
              'article',
              { class: 'proposal' },
              el('strong', {}, p.command.action),
              valueView(p.command.data),
              el(
                'div',
                { class: 'actions' },
                button(t('approve'), () => mutate({ action: 'approve', id: p.id }), {
                  class: 'btn primary',
                }),
                button(t('reject'), () => mutate({ action: 'reject', id: p.id }), { class: 'btn' }),
              ),
            ),
          ),
        ),
      );
    const holdings = el(
      'section',
      { class: 'card' },
      el('h2', {}, t('positions')),
      table(current.rows ?? []),
    );
    if (current.rows?.length)
      holdings.append(
        el(
          'div',
          { class: 'actions' },
          current.rows
            .filter((row) => current.positions[row.symbol])
            .map((row) =>
              button(
                `${t('position')} · ${row.symbol}`,
                () => {
                  const p = current.positions[row.symbol];
                  edit('savePosition', {
                    symbol: row.symbol,
                    shares: p.shares,
                    nominalCost: (p.nominalCostCents / 100).toFixed(2),
                    openingNetPremium: (p.openingNetCents / 100).toFixed(2),
                    asOf: p.asOf,
                    note: p.note,
                  });
                },
                { class: 'btn small' },
              ),
            ),
        ),
      );
    detail.append(holdings);
    const trades = el(
      'section',
      { class: 'card' },
      el('h2', {}, t('trades')),
      table(current.trades ?? []),
    );
    for (const tr of current.trades ?? [])
      trades.append(
        el(
          'div',
          { class: 'actions', style: 'margin-top:8px' },
          button(
            `${tr.symbol} · ${tr.strategy} · ${tr.id.slice(0, 8)}`,
            () =>
              edit('saveTrade', {
                id: tr.id,
                symbol: tr.symbol,
                strategy: tr.strategy,
                status: tr.status,
                contracts: tr.contracts,
                openPremium: (tr.grossCents / 100).toFixed(2),
                buybackCost: (tr.buybackCents / 100).toFixed(2),
                fees: (tr.feesCents / 100).toFixed(2),
                date: tr.date,
                note: tr.note,
              }),
            { class: 'btn small' },
          ),
          tr.status === 'open' &&
            !tr.assignment &&
            button(t('assignment'), () => edit('assign', { tradeId: tr.id }), {
              class: 'btn small',
            }),
          !tr.assignment &&
            button(
              t('remove'),
              () => {
                const area = el(
                  'div',
                  { class: 'notice warn' },
                  t('remove'),
                  raw(tr),
                  button(t('confirm'), () => mutate({ action: 'removeTrade', id: tr.id }), {
                    class: 'btn danger',
                  }),
                  button(t('cancel'), () => area.remove()),
                );
                trades.append(area);
              },
              { class: 'btn small' },
            ),
        ),
      );
    detail.append(
      trades,
      el(
        'section',
        { class: 'card' },
        el(
          'div',
          { class: 'row' },
          el('h2', {}, t('history')),
          button(t('undo'), () => mutate({ action: 'undo' }), {
            disabled: current.revision === 0,
            class: 'btn small',
          }),
        ),
        table(current.history ?? []),
      ),
    );
  }
  async function refresh() {
    current = await ledger();
    if (!host.isConnected) return;
    draw();
  }
  await refresh();
}
