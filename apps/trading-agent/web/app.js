import { renderInvestmentPlans } from './investment-plans.js';
import { DesktopNotifications } from './desktop-notifications.js';
import { renderReconciliation } from './reconciliation.js';
import {
  renderableChildren,
  GROUPS,
  formValues,
  visibleResult,
  canConfirmOrder,
  formatNumber,
  operationAvailable,
  chartSeries,
  newsCategory,
  safeExternalURL,
  downloadPayload,
} from './ui-model.js';
import { translate, traditionalize } from './copy.js';
import { renderTradeCards } from './trades.js';
import { renderConversations } from './conversations.js';
import { renderLedger } from './ledger.js';
const S = {
  boot: null,
  group: 'home',
  language: localStorage.getItem('pi-trader-language') || 'zh',
  selection: {},
  draft: {},
  generation: 0,
  installPrompt: null,
};
const t = (key) => translate(key, S.language);
const dict = () => S.boot?.locales?.[S.language === 'en' ? 'en' : 'zh'] ?? {};
const text = (value) => (S.language === 'zh-TW' ? traditionalize(value) : String(value));
const label = (key) =>
  text(
    dict().fieldLabels?.[key] ??
      {
        grossPremium: '卖出权利金',
        netPremium: '累计净权利金',
        nominalTotal: '名义总成本',
        actualTotal: '剩余实际成本',
        actualPerShare: '每股实际成本',
        nominalPerShare: '每股名义成本',
        holdingSymbols: '持仓标的',
        positionKnown: '持仓已核对',
        shares: '股数',
        openContracts: '未平仓合约',
        openingNetPremium: '期初净权利金',
        buyback: '买回支出',
        grossCents: '整笔收入（分）',
        buybackCents: '买回支出（分）',
        feesCents: '费用（分）',
      }[key] ??
      key,
  );
const title = (o) =>
  S.language === 'en'
    ? (dict().operationTitles?.[o.operation] ?? o.titleEn ?? o.operation)
    : text(o.title ?? o.operation);
const val = (value) =>
  value === null || value === undefined
    ? t('unknown')
    : typeof value === 'boolean'
      ? t(value ? 'yes' : 'no')
      : typeof value === 'number'
        ? formatNumber(value, S.language)
        : String(value);
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'disabled', 'selected'].includes(k)) n[k] = v;
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of renderableChildren(...children))
    n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
function replace(parent, ...children) {
  parent.replaceChildren(...renderableChildren(...children));
}
const button = (name, action, extra = {}) =>
  el('button', { type: 'button', class: 'btn', onclick: () => protect(action), ...extra }, name);
function notice(message, type = 'warn') {
  return el(
    'div',
    { class: `notice ${type}`, role: type === 'error' ? 'alert' : 'status' },
    message,
  );
}
function toast(message) {
  document.querySelector('.toast')?.remove();
  const n = el('div', { class: 'toast', role: 'status' }, message);
  document.body.append(n);
  setTimeout(() => n.remove(), 4500);
}
async function protect(fn) {
  try {
    return await fn();
  } catch (error) {
    toast(error.message ?? t('error'));
    console.error('Trading UI operation failed', error.code ?? error.name);
  }
}
async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: {
      ...(options.body ? { 'content-type': 'application/json', 'x-pi-trader': '1' } : {}),
      ...options.headers,
    },
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`${response.status}: ${t('error')}`);
  }
  if (!response.ok || result?.ok === false || typeof result?.error === 'string') {
    const e = new Error(
      typeof result.error === 'string'
        ? result.error
        : `${result.error?.code ?? response.status}: ${result.error?.message ?? t('error')}`,
    );
    e.code = result.error?.code;
    e.details = result.error?.details;
    throw e;
  }
  return result;
}
async function op(operation, args = {}, signal) {
  const result = await request('/api/operations', {
    method: 'POST',
    body: JSON.stringify({ operation, args }),
    signal,
  });
  return result.data;
}
async function ledger(command) {
  return request('/api/ledger', command ? { method: 'POST', body: JSON.stringify(command) } : {});
}
function download(name, content, mime = 'application/json') {
  const u = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = el('a', { href: u, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
function downloadFile(file) {
  const v = downloadPayload(file);
  download(
    v.name,
    v.base64 ? Uint8Array.from(atob(v.base64), (c) => c.charCodeAt(0)) : v.content,
    v.mime,
  );
}
const json = (value) => JSON.stringify(visibleResult(value), null, 2);
function field(name, spec, value, required = false) {
  const id = `f-${crypto.randomUUID()}`;
  let input;
  if (spec.enum || spec.type === 'boolean') {
    const options = spec.enum ?? [true, false];
    input = el(
      'select',
      { id, name },
      el('option', { value: '' }, t('optional')),
      ...options.map((v) =>
        el(
          'option',
          { value: String(v) },
          typeof v === 'boolean' ? t(v ? 'yes' : 'no') : String(v),
        ),
      ),
    );
    input.value = value === undefined ? '' : String(value);
  } else if (spec.type === 'object' || spec.type === 'array') {
    input = el('textarea', {
      id,
      name,
      rows: 5,
      value: value === undefined ? '' : JSON.stringify(value, null, 2),
    });
  } else {
    input = el('input', {
      id,
      name,
      type: spec.type === 'number' || spec.type === 'integer' ? 'number' : 'text',
      step: spec.type === 'integer' ? '1' : 'any',
      value: value ?? '',
    });
  }
  input.required = required;
  const container = el(
    'label',
    { class: `field ${spec.type === 'object' || spec.type === 'array' ? 'wide' : ''}`, for: id },
    el('span', {}, label(name) + (required ? ' *' : '')),
    input,
    spec.description && el('small', {}, text(spec.description)),
  );
  return { container, input };
}
function form(schema, initial = {}) {
  const fields = el('div', { class: 'fields' });
  const inputs = {};
  for (const [name, spec] of Object.entries(schema.properties ?? {})) {
    const f = field(name, spec, initial[name], schema.required?.includes(name));
    inputs[name] = f.input;
    fields.append(f.container);
  }
  return {
    element: fields,
    read: () =>
      formValues(schema, Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value]))),
    inputs,
  };
}
function raw(data) {
  return el('details', {}, el('summary', {}, t('json')), el('pre', {}, json(data)));
}
function table(rows) {
  rows = visibleResult(rows);
  if (!rows.length) return el('p', { class: 'help' }, t('noRows'));
  if (rows.some((x) => !x || typeof x !== 'object' || Array.isArray(x)))
    return el(
      'ul',
      {},
      rows.map((x) => el('li', {}, val(x))),
    );
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter(
    (k) => !['confirmationToken', 'tokenHash', 'raw', 'piMessages'].includes(k),
  );
  const wrap = el('div', { class: 'scroll' });
  let shown = 30;
  const draw = () => {
    const body = el(
      'tbody',
      {},
      rows.slice(0, shown).map((row) =>
        el(
          'tr',
          {},
          keys.map((k) =>
            el(
              'td',
              {},
              row[k] && typeof row[k] === 'object'
                ? el('details', {}, el('summary', {}, label(k)), el('pre', {}, json(row[k])))
                : val(row[k]),
            ),
          ),
        ),
      ),
    );
    replace(
      wrap,
      el(
        'table',
        {},
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            keys.map((k) => el('th', { scope: 'col' }, label(k))),
          ),
        ),
        body,
      ),
    );
    if (shown < rows.length)
      wrap.append(
        button(
          `${t('more')} (${rows.length})`,
          () => {
            shown = Math.min(rows.length, shown + 100);
            draw();
          },
          { class: 'btn small' },
        ),
      );
  };
  draw();
  return wrap;
}
function chart(rows) {
  const series = chartSeries(rows);
  if (!series) return null;
  const wrap = el('section', {});
  const select = el(
    'select',
    { 'aria-label': t('metric') },
    series.keys.map((k) => el('option', { value: k }, label(k))),
  );
  const canvas = el('div', {});
  const draw = () => {
    const key = select.value;
    const values = series.rows.map((r) => Number(r[key]));
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = hi - lo || 1;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 720 230');
    svg.setAttribute('class', 'chart');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${label(key)}: ${values.length} ${t('result')}`);
    const node = (tag, attrs, content) => {
      const n = document.createElementNS(svg.namespaceURI, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (content !== undefined) n.textContent = content;
      return n;
    };
    svg.append(node('path', { d: 'M65 25V190H695', fill: 'none', stroke: '#dce4db' }));
    const xy = values.map((v, i) => [
      65 +
        (series.timeKey === 'spot'
          ? (series.rows[i].spot - series.rows[0].spot) /
            (series.rows.at(-1).spot - series.rows[0].spot || 1)
          : i / (values.length - 1)) *
          630,
      190 - ((v - lo) / span) * 155,
    ]);
    svg.append(
      node('polyline', {
        points: xy.map((p) => p.join(',')).join(' '),
        fill: 'none',
        stroke: '#287b61',
        'stroke-width': 2.5,
      }),
    );
    xy.forEach(([x, y], i) => {
      const dot = node('circle', { cx: x, cy: y, r: 3, fill: '#287b61', tabindex: 0 });
      dot.append(
        node(
          'title',
          {},
          `${series.timeKey ? series.rows[i][series.timeKey] : i + 1}: ${values[i]}`,
        ),
      );
      svg.append(dot);
    });
    svg.append(
      node('text', { x: 5, y: 35, fill: '#6b7c73', 'font-size': 10 }, formatNumber(hi, S.language)),
      node(
        'text',
        { x: 5, y: 190, fill: '#6b7c73', 'font-size': 10 },
        formatNumber(lo, S.language),
      ),
      node(
        'text',
        { x: 65, y: 215, fill: '#6b7c73', 'font-size': 10 },
        String(series.timeKey ? series.rows[0][series.timeKey] : 1),
      ),
      node(
        'text',
        { x: 695, y: 215, 'text-anchor': 'end', fill: '#6b7c73', 'font-size': 10 },
        String(series.timeKey ? series.rows.at(-1)[series.timeKey] : rows.length),
      ),
    );
    replace(canvas, svg);
  };
  select.addEventListener('change', draw);
  wrap.append(
    el('label', { class: 'chart-label' }, t('metric'), select),
    canvas,
    el('p', { class: 'help' }, t('chartHelp')),
  );
  draw();
  return wrap;
}
const metadata = new Set([
  'greekUnits',
  'calculationId',
  'calculationVersion',
  'inputHash',
  'traceId',
  'checksum',
  'updatedAt',
  'createdAt',
  'revision',
  'immutable',
  'inputAuthority',
  'orderSubmissionEnabled',
  'executableQuote',
  'modelVersion',
  'sessionFile',
  'piSessionFile',
  'piSessionId',
  'historyScopesPolicy',
  'tokenHash',
  'confirmationToken',
  'raw',
]);
function valueView(data, depth = 0) {
  if (data === null || typeof data !== 'object') return el('span', {}, val(data));
  if (depth > 4) return raw(data);
  if (Array.isArray(data)) {
    if (
      data.length &&
      data.every((r) => r && r.title && (r.url || r.summary || r.publisher || r.source))
    )
      return newsCards(data);
    return el('div', {}, chart(data), table(data));
  }
  const safe = visibleResult(data);
  const entries = Object.entries(safe);
  const flat = entries.filter(
    ([k, v]) => !metadata.has(k) && (v === null || typeof v !== 'object'),
  );
  const nested = entries.filter(
    ([k, v]) => !metadata.has(k) && v !== null && typeof v === 'object',
  );
  const wrap = el('div', {});
  if (flat.length)
    wrap.append(
      el(
        'div',
        { class: 'metrics' },
        flat.map(([k, v]) =>
          el(
            'div',
            { class: typeof v === 'string' && v.length > 160 ? 'metric metric-wide' : 'metric' },
            el('small', {}, label(k)),
            typeof v === 'string' && v.length > 160
              ? el('pre', { class: 'text-content' }, v)
              : el('strong', {}, val(v)),
          ),
        ),
      ),
    );
  for (const [k, v] of nested)
    wrap.append(
      el('section', { class: 'nested' }, el('h3', {}, label(k)), valueView(v, depth + 1)),
    );
  return wrap;
}
function renderResult(host, data, operation) {
  const card = el('section', { class: 'card' });
  const tools = el(
    'div',
    { class: 'actions' },
    button(t('download'), () => download(`${operation || 'result'}.json`, json(data)), {
      class: 'btn small',
    }),
    button(
      t('copy'),
      async () => {
        await navigator.clipboard.writeText(json(data));
        toast(t('copied'));
      },
      { class: 'btn small' },
    ),
  );
  card.append(el('div', { class: 'result-title' }, el('h2', {}, t('result')), tools));
  if (data?.mode === 'synthetic' || data?.synthetic)
    card.append(notice(`${t('paper')} · ${dict().syntheticNote ?? 'Synthetic input'}`));
  if (data?.source)
    card.append(
      el(
        'div',
        { class: 'pills' },
        el('span', { class: 'pill' }, `${t('source')}: ${data.source}`),
        el('span', { class: 'pill' }, `${t('asOf')}: ${data.asOf ?? t('unknown')}`),
      ),
    );
  if (data?.name && (typeof data.content === 'string' || typeof data.dataBase64 === 'string')) {
    card.append(button(t('downloadSaved'), () => downloadFile(data), { class: 'btn primary' }));
  }
  if (data?.greekUnits) card.append(el('p', { class: 'help' }, data.greekUnits));
  card.append(valueView(data));
  const preview = data?.confirmationToken ? data : data?.draft;
  if (preview?.confirmationToken && preview?.order) {
    const confirmation = el('div', { class: 'order-confirm' }, el('h3', {}, t('confirmPaper')));
    if (canConfirmOrder(preview)) {
      const checked = el('input', { type: 'checkbox' });
      const submit = button(
        t('confirmPaper'),
        async () => {
          submit.disabled = true;
          try {
            renderResult(
              host,
              await op('order.confirm', {
                id: preview.id,
                confirmationToken: preview.confirmationToken,
              }),
              'order.confirm',
            );
          } catch (error) {
            submit.disabled = false;
            confirmation.append(notice(error.message, 'error'));
          }
        },
        { class: 'btn primary', disabled: true },
      );
      checked.addEventListener(
        'change',
        () => (submit.disabled = !checked.checked || !canConfirmOrder(preview)),
      );
      confirmation.append(
        el('label', { class: 'check' }, checked, t('paperCheck')),
        el('p', { class: 'help' }, preview.expiresAt),
        submit,
      );
    } else
      confirmation.append(notice(preview.executionEnabled ? t('paperExpired') : t('paperOff')));
    card.append(confirmation);
  }
  if (operation?.startsWith('plan.') && data?.status === 'READY') {
    const check = el('input', { type: 'checkbox' });
    const accept = button(
      '确认保存这个研究组合',
      async () =>
        renderResult(
          host,
          await op('plan.accept', { id: data.id, revision: data.revision }),
          'plan.accept',
        ),
      { class: 'btn primary', disabled: true },
    );
    check.addEventListener('change', () => (accept.disabled = !check.checked));
    card.append(
      el(
        'section',
        { class: 'order-confirm' },
        el(
          'label',
          { class: 'check' },
          check,
          '已核对目标、预算、风险偏好、期限与配置权重；本操作只保存研究计划。',
        ),
        accept,
      ),
    );
  }
  if (data?.researchPrompt)
    card.append(button(t('researchThis'), () => startPrompt(data.researchPrompt)));
  if (operation === 'research.opportunities' && Array.isArray(data?.data))
    for (const row of data.data)
      card.append(
        button(
          `${row.symbol ?? row.ticker ?? ''} · ${t('researchThis')}`,
          () => startPrompt(row.researchPrompt),
          { class: 'btn small' },
        ),
      );
  card.append(raw(data));
  replace(host, card);
}
function newsCards(rows) {
  const wrap = el('div', {});
  const query = el('input', { placeholder: t('filter'), 'aria-label': t('filter') });
  const category = el(
    'select',
    { 'aria-label': t('filter') },
    ['all', 'macro', 'industry', 'company', 'unclassified'].map((k) =>
      el('option', { value: k }, t(k)),
    ),
  );
  const grid = el('div', { class: 'news-grid' });
  const draw = () => {
    const shown = rows.filter(
      (r) =>
        (category.value === 'all' || newsCategory(r) === category.value) &&
        JSON.stringify([r.title, r.symbol, r.symbols, r.summary, r.text, r.source, r.publisher])
          .toLowerCase()
          .includes(query.value.toLowerCase()),
    );
    replace(
      grid,
      ...shown.map((row) => {
        const link = safeExternalURL(row.url);
        return el(
          'article',
          { class: 'news-card' },
          el('span', { class: 'eyebrow' }, t(newsCategory(row))),
          el('h3', {}, row.title),
          el(
            'span',
            { class: 'meta' },
            [row.publisher ?? row.source, row.symbol ?? row.symbols?.join(', '), row.publishedAt]
              .filter(Boolean)
              .join(' · '),
          ),
          (row.summary || row.text) && el('p', {}, String(row.summary ?? row.text).slice(0, 330)),
          el(
            'div',
            { class: 'actions' },
            link &&
              el(
                'a',
                { class: 'btn small', href: link, target: '_blank', rel: 'noopener noreferrer' },
                t('openSource'),
              ),
            button(
              t('researchThis'),
              () => startPrompt(`${t('researchThis')}: ${row.title}\n${row.url ?? ''}`),
              { class: 'btn small' },
            ),
          ),
        );
      }),
    );
    if (!shown.length) grid.append(el('p', { class: 'help' }, t('noRows')));
  };
  query.addEventListener('input', draw);
  category.addEventListener('change', draw);
  wrap.append(
    el('div', { class: 'filter-row' }, query, category),
    el('p', { class: 'help' }, t('classification')),
    grid,
  );
  draw();
  return wrap;
}
function actionLabel(descriptor) {
  if (/preview/i.test(descriptor.operation)) return t('preview');
  return descriptor.kind === 'write' ||
    /\.(create|save|update|fork|trash|restore|replaceDraft|revoke)$/.test(descriptor.operation)
    ? t('save')
    : t('run');
}
function operationsPage(host, group, only) {
  const operations = S.boot.catalog
    .filter((o) => (only ? only.includes(o.operation) : o.group === group))
    .filter((o) => o.operation !== 'order.confirm');
  if (!operations.length) {
    host.append(notice(t('noRows')));
    return;
  }
  const selected = operations.find((o) => o.operation === S.selection[group]) ?? operations[0];
  S.selection[group] = selected.operation;
  const controls = el('section', { class: 'card' });
  const result = el('div', {});
  const select = el(
    'select',
    { 'aria-label': t('tool') },
    operations.map((o) => el('option', { value: o.operation }, title(o))),
  );
  select.value = selected.operation;
  const formHost = el('div', {});
  const grid = el('div', { class: 'workspace-grid' }, controls, result);
  controls.append(
    el('h2', {}, t(group)),
    el('label', { class: 'field' }, el('span', {}, t('tool')), select),
    formHost,
  );
  select.addEventListener('change', () => {
    S.selection[group] = select.value;
    draw();
    replace(result, empty());
  });
  const draw = () => {
    const descriptor = operations.find((o) => o.operation === select.value);
    const initial = S.draft[descriptor.operation] ?? descriptor.example ?? {};
    const f = form(descriptor.inputSchema, initial);
    const advanced = el('textarea', {
      rows: 12,
      value: JSON.stringify(initial, null, 2),
      class: 'wide',
      'aria-label': t('advanced'),
    });
    const advancedBox = el('details', {}, el('summary', {}, t('advanced')), advanced);
    const error = el('div', {});
    let busy = false;
    let controller;
    const submit = button(
      actionLabel(descriptor),
      async () => {
        if (busy) return;
        replace(error);
        try {
          const args = advancedBox.open ? JSON.parse(advanced.value) : f.read();
          if (!args || typeof args !== 'object' || Array.isArray(args))
            throw new Error('Parameters must be an object');
          S.draft[descriptor.operation] = args;
          busy = true;
          controller = new AbortController();
          submit.disabled = true;
          submit.textContent = t('working');
          cancel.disabled = false;
          const data = await op(descriptor.operation, args, controller.signal);
          if (result.isConnected) renderResult(result, data, descriptor.operation);
        } catch (e) {
          replace(error, notice(e.message, 'error'));
        } finally {
          busy = false;
          submit.disabled = !operationAvailable(descriptor.operation, S.boot.capabilities);
          submit.textContent = actionLabel(descriptor);
          cancel.disabled = true;
        }
      },
      {
        class: 'btn primary',
        disabled: !operationAvailable(descriptor.operation, S.boot.capabilities),
      },
    );
    const cancel = button(t('stop'), () => controller?.abort(), { disabled: true });
    replace(
      formHost,
      el('p', { class: 'help' }, text(descriptor.description ?? '')),
      !operationAvailable(descriptor.operation, S.boot.capabilities) && notice(t('disabledHelp')),
      button(
        t('example'),
        () => {
          S.draft[descriptor.operation] = structuredClone(descriptor.example ?? {});
          draw();
        },
        { class: 'btn small' },
      ),
      el('p', { class: 'help' }, t('exampleHelp')),
      Object.keys(descriptor.inputSchema.properties ?? {}).length
        ? f.element
        : el('p', { class: 'help' }, t('noParameters')),
      advancedBox,
      error,
      el('div', { class: 'actions', style: 'margin-top:16px' }, submit, cancel),
    );
  };
  draw();
  result.append(empty());
  host.append(grid);
}
function empty() {
  return el(
    'div',
    { class: 'card empty' },
    el('strong', {}, t('empty')),
    el('p', { class: 'help' }, t('emptyHelp')),
  );
}
function startPrompt(prompt) {
  S.chatDraft = prompt;
  navigate('conversations');
}
function selectOperation(group, operation, args) {
  S.selection[group] = operation;
  if (args) S.draft[operation] = args;
  navigate(group);
}
function home(host) {
  host.append(
    el(
      'section',
      { class: 'hero' },
      el(
        'div',
        {},
        el('div', { class: 'eyebrow' }, 'trading agent'),
        el('h2', {}, t('heroTitle')),
        el('p', {}, t('heroText')),
      ),
      el(
        'div',
        { class: 'hero-side' },
        el(
          'div',
          {},
          el('b', {}, String(S.boot.catalog.length)),
          el('span', {}, t('toolsAvailable')),
        ),
        el('div', {}, el('b', {}, '3.5.0'), el('span', {}, t('standalone'))),
      ),
    ),
  );
  const quick = [
    ['◉', 'quickResearch', 'quickResearchText', 'research', 'research.stock'],
    ['Δ', 'quickWheel', 'quickWheelText', 'options', 'quant.price'],
    ['◫', 'quickPortfolio', 'quickPortfolioText', 'portfolios', 'portfolio.save'],
    ['◇', 'quickPredict', 'quickPredictText', 'predict', 'predict.markets'],
  ];
  host.append(
    el(
      'div',
      { class: 'quick-grid' },
      quick.map(([icon, name, desc, group, operation]) =>
        el(
          'button',
          { class: 'quick', onclick: () => selectOperation(group, operation) },
          el('span', {}, icon),
          el('h3', {}, t(name)),
          el('p', {}, t(desc)),
        ),
      ),
    ),
  );
  host.append(
    el(
      'section',
      { class: 'card' },
      el('h2', {}, t('starter')),
      el(
        'div',
        { class: 'actions' },
        ['askCompare', 'askWheel', 'askPortfolio'].map((k) =>
          button(t(k), () => startPrompt(t(k))),
        ),
      ),
      !S.boot.capabilities.chat?.enabled && el('p', { class: 'help' }, t('piOff')),
    ),
  );
  const newsHost = el('div', {}, el('p', { class: 'help' }, t('disabledHelp')));
  const load = button(
    t('loadNews'),
    async () => {
      load.disabled = true;
      try {
        const data = await op('market.news', { limit: 30 });
        replace(
          newsHost,
          el(
            'p',
            { class: 'help' },
            `${t('source')}: ${data.source ?? t('unknown')} · ${t('asOf')}: ${data.asOf ?? t('unknown')}`,
          ),
          newsCards(data.data ?? []),
        );
      } catch (error) {
        replace(newsHost, notice(error.message, 'error'));
      } finally {
        load.disabled = !operationAvailable('market.news', S.boot.capabilities);
      }
    },
    { disabled: !operationAvailable('market.news', S.boot.capabilities) },
  );
  host.append(el('div', { class: 'section-head' }, el('h2', {}, t('news')), load), newsHost);
}
function research(host) {
  const symbol = el('input', {
    value: 'AAPL',
    placeholder: t('symbol'),
    'aria-label': t('symbol'),
  });
  const stock = button(
    t('stockPage'),
    () => {
      const operation = S.boot.catalog.some((o) => o.operation === 'research.stock')
        ? 'research.stock'
        : 'research.compare';
      selectOperation(
        'research',
        operation,
        operation === 'research.stock'
          ? {
              symbol: symbol.value.toUpperCase(),
              from: new Date().getFullYear() + '-01-01',
              to: new Date().toISOString().slice(0, 10),
            }
          : {
              symbols: [symbol.value.toUpperCase()],
              sections: ['quote', 'profile', 'financials', 'analysts', 'news'],
            },
      );
    },
    { class: 'btn primary' },
  );
  host.append(el('div', { class: 'stock-strip' }, symbol, stock));
  operationsPage(host, 'research');
}
async function files(host) {
  const fileInput = el('input', {
    type: 'file',
    accept: '.csv,.json,.txt,.md,.markdown,image/png,image/jpeg,image/webp',
    'aria-label': t('upload'),
  });
  const saved = el('section', { class: 'card' });
  const result = el('div', {});
  const error = el('div', {});
  const shareFile = (file) => {
    const panel = el(
      'section',
      { class: 'card' },
      el('h2', {}, t('share')),
      el('strong', {}, file.name),
      notice(t('shareHelp')),
    );
    panel.append(
      button(
        t('confirm'),
        async () => {
          const shared = await op('share.create', {
            sourceType: 'file',
            sourceId: file.id,
            expiresInHours: 24,
          });
          renderResult(result, shared, 'share.create');
          const address = new URL(shared.urlPath, location.origin);
          if (address.origin === location.origin)
            result.prepend(
              el(
                'a',
                { class: 'btn', href: address.href, target: '_blank', rel: 'noopener noreferrer' },
                address.href,
              ),
            );
        },
        { class: 'btn primary' },
      ),
    );
    replace(result, panel);
  };
  const refresh = async () => {
    const rows = await op('file.list');
    if (!saved.isConnected) return;
    replace(
      saved,
      el(
        'div',
        { class: 'row' },
        el('h2', {}, t('files')),
        button(t('refresh'), refresh, { class: 'btn small' }),
      ),
      ...rows.map((f) =>
        el(
          'div',
          { class: 'file-row' },
          el('strong', {}, f.name),
          el('small', {}, `${f.mimeType} · ${f.bytes ?? ''}`),
          el(
            'div',
            { class: 'actions', style: 'margin-top:10px' },
            button(
              t('open'),
              async () => renderResult(result, await op('file.get', { id: f.id }), 'file.get'),
              { class: 'btn small' },
            ),
            button(t('download'), async () => downloadFile(await op('file.export', { id: f.id })), {
              class: 'btn small',
            }),
            !f.mimeType?.startsWith('image/') &&
              button(t('share'), () => shareFile(f), { class: 'btn small' }),
            !f.mimeType?.startsWith('image/') &&
              button(
                t('inspect'),
                async () =>
                  renderResult(
                    result,
                    await op('file.inspectEvents', { id: f.id }),
                    'file.inspectEvents',
                  ),
                { class: 'btn small' },
              ),
          ),
        ),
      ),
    );
    if (!rows.length) saved.append(el('p', { class: 'help' }, t('noRows')));
  };
  fileInput.addEventListener('change', () =>
    protect(async () => {
      replace(error);
      const f = fileInput.files?.[0];
      if (!f) return;
      const image = f.type.startsWith('image/');
      if (f.size > (image ? S.boot.limits.imageBytes : S.boot.limits.textFileBytes))
        throw new Error(t('fileLarge'));
      const args = image
        ? { name: f.name, mimeType: f.type, dataBase64: await toBase64(f) }
        : { name: f.name, content: await f.text() };
      const data = await op('file.import', args);
      renderResult(result, data, 'file.import');
      fileInput.value = '';
      await refresh();
    }),
  );
  const name = el('input', { value: 'notes.md', 'aria-label': t('name') });
  const content = el('textarea', { rows: 6, 'aria-label': t('content') });
  const paste = el(
    'details',
    {},
    el('summary', {}, t('pasteFile')),
    el(
      'div',
      { class: 'fields' },
      el('label', { class: 'field wide' }, t('name'), name),
      el('label', { class: 'field wide' }, t('content'), content),
    ),
    button(
      t('import'),
      async () => {
        const data = await op('file.import', { name: name.value, content: content.value });
        renderResult(result, data, 'file.import');
        await refresh();
      },
      { class: 'btn primary' },
    ),
  );
  host.append(
    el(
      'div',
      { class: 'workspace-grid' },
      el(
        'div',
        {},
        el(
          'section',
          { class: 'card' },
          el('h2', {}, t('upload')),
          el('p', { class: 'help' }, t('uploadHelp')),
          fileInput,
          paste,
          error,
        ),
        saved,
      ),
      result,
    ),
  );
  await refresh();
  host.append(el('div', { class: 'section-head' }, el('h2', {}, t('tool'))));
  operationsPage(
    host,
    'files',
    S.boot.catalog
      .filter(
        (o) =>
          o.group === 'files' &&
          !['file.import', 'file.list', 'file.get', 'file.export'].includes(o.operation),
      )
      .map((o) => o.operation),
  );
}
async function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}
const desktopNotifications = new DesktopNotifications({
  api: (name) => op(name),
  NotificationClass: window.Notification,
  onOpen: () => {
    window.focus?.();
    navigate('alerts');
  },
});
function settings(host) {
  host.append(
    el(
      'section',
      { class: 'card' },
      el('h2', {}, '桌面通知'),
      el(
        'p',
        { class: 'help' },
        '由您开启浏览器通知权限，仅当前工作台保持打开时运行；锁屏不显示账户明细。',
      ),
      button('启用本次桌面通知', async () => {
        await desktopNotifications.enable();
        toast('桌面通知已启用');
      }),
      button('暂停桌面通知', () => {
        desktopNotifications.stop();
        toast('桌面通知已暂停');
      }),
    ),
  );
  host.append(
    button(
      t('logout'),
      async () => {
        desktopNotifications.stop();
        await request('/api/logout', { method: 'POST', body: '{}' });
        replace(
          document.getElementById('app'),
          el('main', { class: 'startup' }, el('h1', {}, 'trading agent'), notice(t('logout'))),
        );
      },
      { class: 'btn small' },
    ),
  );
  const caps = S.boot.capabilities;
  const runtime = S.boot.runtime ?? {};
  host.append(
    el(
      'section',
      { class: 'card' },
      el('h2', {}, t('capabilities')),
      el('p', { class: 'help' }, t('settingsHelp')),
      valueView({
        application: 'trading agent',
        applicationVersion: runtime.applicationVersion ?? '3.5.0',
        standalone: runtime.standalone === true,
        brokerAccess: caps.brokerAccess,
        execution: caps.execution,
        modelEnabled: caps.chat?.enabled,
        images: caps.chat?.images,
        computer: caps.computer,
      }),
      table(caps.providers ?? []),
      raw(runtime),
    ),
  );
  host.append(
    el(
      'section',
      { class: 'card' },
      el('h2', {}, t('nativeTitle')),
      el('p', { class: 'help' }, t('nativeHelp')),
      valueView(caps.native?.effective ?? {}),
      table(caps.native?.capabilities ?? []),
      raw(caps.native),
    ),
  );
  operationsPage(host, 'settings');
}
const icons = {
  home: '⌂',
  research: '◉',
  options: 'Δ',
  portfolios: '◫',
  predict: '◇',
  reconciliation: '≋',
  orders: '⇄',
  alerts: '◷',
  files: '▤',
  conversations: '◌',
  ledger: '▦',
  settings: '⚙',
};
function navigate(group) {
  S.group = group;
  S.generation++;
  draw();
  window.scrollTo(0, 0);
}
function languageSelect() {
  const select = el(
    'select',
    { 'aria-label': t('language') },
    el('option', { value: 'zh' }, '简体中文'),
    el('option', { value: 'en' }, 'English'),
    el('option', { value: 'zh-TW' }, '繁體中文'),
  );
  select.value = S.language;
  select.addEventListener('change', () => {
    S.language = select.value;
    localStorage.setItem('pi-trader-language', S.language);
    draw();
  });
  return select;
}
function draw() {
  const sidebar = el(
    'aside',
    { class: 'sidebar' },
    el(
      'div',
      { class: 'brand' },
      el('img', { class: 'brand-mark', src: '/icon.svg', alt: '' }),
      el('div', {}, el('b', {}, 'trading agent'), el('small', {}, 'PERSONAL WORKSPACE')),
    ),
    el(
      'nav',
      { class: 'nav', 'aria-label': 'Workspace' },
      GROUPS.map((group) =>
        el(
          'button',
          { 'aria-current': S.group === group ? 'page' : null, onclick: () => navigate(group) },
          el('span', { class: 'nav-symbol', 'aria-hidden': 'true' }, icons[group]),
          t(group),
        ),
      ),
    ),
    el('div', { class: 'sidebar-bottom' }, t('standalone'), languageSelect()),
  );
  const main = el('main', { class: 'main' });
  const caps = S.boot.capabilities;
  const actions = el(
    'div',
    { class: 'actions' },
    el('span', { class: 'pill accent' }, 'trading agent'),
    el(
      'span',
      { class: 'pill' },
      caps.execution === 'IBKR_PAPER'
        ? 'IBKR模拟 · 人工确认'
        : t(caps.execution === 'LOCAL_PAPER' ? 'paper' : 'readOnly'),
    ),
    button(t('refresh'), bootstrap, { class: 'btn small' }),
    el('span', { class: 'mobile-language' }, languageSelect()),
  );
  if (S.installPrompt)
    actions.append(
      button(
        t('install'),
        async () => {
          await S.installPrompt.prompt();
          S.installPrompt = null;
          draw();
        },
        { class: 'btn small' },
      ),
    );
  main.append(
    el(
      'header',
      { class: 'topbar' },
      el(
        'div',
        {},
        el('div', { class: 'eyebrow' }, 'trading agent · ' + t('local')),
        el('h1', {}, t(S.group)),
        el('p', {}, t('subtitle')),
      ),
      actions,
    ),
  );
  const host = el('div', { id: 'page' });
  main.append(host);
  replace(document.getElementById('app'), el('div', { class: 'shell' }, sidebar, main));
  document.documentElement.lang =
    S.language === 'en' ? 'en' : S.language === 'zh-TW' ? 'zh-TW' : 'zh-CN';
  const ui = {
    startPrompt,
    S,
    t,
    text,
    label,
    val,
    title,
    el,
    replace,
    button,
    notice,
    toast,
    protect,
    op,
    ledger,
    download,
    downloadFile,
    form,
    table,
    valueView,
    renderResult,
    raw,
    navigate,
    toBase64,
    operationsPage,
  };
  if (S.group === 'home') home(host);
  else if (S.group === 'research') research(host);
  else if (S.group === 'files') protect(() => files(host));
  else if (S.group === 'conversations') protect(() => renderConversations(host, ui));
  else if (S.group === 'ledger') protect(() => renderLedger(host, ui));
  else if (S.group === 'settings') settings(host);
  else if (S.group === 'portfolios') {
    protect(() => renderInvestmentPlans(host, ui));
    operationsPage(host, S.group);
  } else if (S.group === 'reconciliation') protect(() => renderReconciliation(host, ui));
  else if (S.group === 'orders') {
    protect(() => renderTradeCards(host, ui));
    operationsPage(host, S.group);
  } else operationsPage(host, S.group);
}
async function bootstrap() {
  const response = await request('/api/bootstrap');
  S.boot = response.data;
  if (!S.boot?.catalog) throw new Error('Invalid bootstrap data');
  if (!['zh', 'en', 'zh-TW'].includes(S.language)) S.language = 'zh';
  draw();
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  S.installPrompt = event;
  if (S.boot) draw();
});
window.addEventListener('pagehide', () => {
  window.speechSynthesis?.cancel();
  desktopNotifications.stop();
});
bootstrap().catch((error) =>
  replace(
    document.getElementById('app'),
    el(
      'main',
      { class: 'startup' },
      el('img', { class: 'brand-mark', src: '/icon.svg', alt: '' }),
      el('h1', {}, 'trading agent'),
      notice(error.message, 'error'),
      button(t('refresh'), bootstrap),
    ),
  ),
);
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('/sw.js')
    .catch((error) => console.info('PWA unavailable:', error.name));
