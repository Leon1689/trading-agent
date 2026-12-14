/* Native Harness client entry. The Host supplies locale dictionaries and operation schemas. */
window.__ModuleLoader__.load({
  id: '@local/trading-workbench',
  factory: (require) => {
    const React = require('react');
    const { createElement: h, useState, useEffect, useRef } = React;
    const NS = 'localTradingWorkbench';
    const GROUPS = [
      'research',
      'options',
      'portfolios',
      'predict',
      'orders',
      'alerts',
      'files',
      'conversations',
      'settings',
    ];
    const json = (value) => JSON.stringify(value, null, 2);
    const isObject = (value) =>
      value !== null && typeof value === 'object' && !Array.isArray(value);
    const selectCopy = (value, language) =>
      isObject(value) ? value[language] || value.zh || value.en || '' : value || '';
    const operationTitle = (item, t, language) =>
      language === 'en'
        ? item.titleEn || t('operationTitles')?.[item.operation] || item.operation
        : selectCopy(item.title, language) || item.operation;
    const styles = `
  .tw-page{--tw-bg:#f3f6f8;--tw-card:#fff;--tw-text:#172b36;--tw-muted:#617984;--tw-border:#dbe5e9;--tw-accent:#006c67;--tw-soft:#e8f5f1;color:var(--tw-text);background:var(--tw-bg);height:100%;overflow:auto;padding:28px;font:inherit;box-sizing:border-box}.tw-page *{box-sizing:border-box}.tw-wrap{max-width:1480px;margin:auto}.tw-head,.tw-row{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}.tw-head{align-items:flex-start;margin-bottom:22px}.tw-brand{color:var(--tw-accent);font-size:11px;font-weight:750;letter-spacing:.13em}.tw-page h1{font-size:28px;letter-spacing:-.03em;margin:7px 0}.tw-page h2{font-size:17px;margin:0 0 12px}.tw-page h3{font-size:14px;margin:12px 0}.tw-help{color:var(--tw-muted);font-size:12px;line-height:1.7;margin:7px 0}.tw-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tw-btn{font:inherit;font-size:12px;border:1px solid var(--tw-border);border-radius:7px;padding:9px 12px;cursor:pointer;background:var(--tw-card);color:var(--tw-text)}.tw-btn:hover{border-color:var(--tw-accent);color:var(--tw-accent)}.tw-btn:disabled{opacity:.5;cursor:default}.tw-btn-primary{background:var(--tw-accent);border-color:var(--tw-accent);color:#fff}.tw-btn-primary:hover{color:#fff;filter:brightness(1.08)}.tw-nav{display:flex;gap:5px;overflow-x:auto;padding:7px;background:var(--tw-card);border:1px solid var(--tw-border);border-radius:12px;margin-bottom:18px;flex-wrap:wrap}.tw-tab{border:0;background:transparent;white-space:nowrap;padding:10px 13px;cursor:pointer;font:inherit;font-size:12px;color:var(--tw-muted);border-radius:7px}.tw-tab[aria-selected=true]{background:var(--tw-soft);color:var(--tw-accent);font-weight:750}.tw-panel{border:1px solid var(--tw-border);background:var(--tw-card);padding:21px;border-radius:12px;margin-bottom:16px;min-width:0}.tw-grid{display:grid;grid-template-columns:minmax(280px,.8fr) minmax(0,1.6fr);gap:18px;align-items:start}.tw-field{display:flex;flex-direction:column;gap:6px;font-size:12px;min-width:0}.tw-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;margin:17px 0}.tw-input,.tw-page textarea{font:inherit;font-size:13px;color:var(--tw-text);background:var(--tw-card);padding:10px;border:1px solid var(--tw-border);border-radius:7px;min-width:0;width:100%}.tw-page textarea{line-height:1.55;resize:vertical;min-height:86px}.tw-input:focus,.tw-page textarea:focus{outline:2px solid var(--tw-accent);outline-offset:1px}.tw-wide{grid-column:1/-1}.tw-code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace!important;font-size:11px!important;white-space:pre-wrap;overflow-wrap:anywhere}.tw-pre{max-height:450px;overflow:auto;background:var(--tw-bg);padding:13px;border-radius:8px;line-height:1.55;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}.tw-label{display:block;font-size:11px;color:var(--tw-muted);margin-bottom:6px}.tw-pills{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}.tw-pill{padding:4px 8px;border-radius:5px;background:var(--tw-soft);color:var(--tw-accent);font-size:11px;overflow-wrap:anywhere}.tw-warning{background:#fff3dc;color:#785119}.tw-error{background:#fff0ef;color:#a42c30}.tw-notice{padding:12px 14px;border-radius:8px;margin:12px 0;font-size:12px;line-height:1.65;overflow-wrap:anywhere}.tw-empty{padding:55px 15px;text-align:center;color:var(--tw-muted)}.tw-empty strong{display:block;color:var(--tw-text);font-size:18px;margin-bottom:8px}.tw-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;margin:13px 0}.tw-metric{padding:12px;border:1px solid var(--tw-border);border-radius:8px;min-width:0}.tw-metric strong{display:block;font-size:15px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.tw-scroll{overflow:auto}.tw-page table{width:100%;border-collapse:collapse;font-size:12px;margin:8px 0}.tw-page th,.tw-page td{text-align:left;padding:10px;border-bottom:1px solid var(--tw-border);vertical-align:top;max-width:350px;overflow-wrap:anywhere}.tw-page th{color:var(--tw-muted);font-size:11px;font-weight:600;white-space:nowrap}.tw-page details{margin:12px 0}.tw-page summary{cursor:pointer;font-size:12px;color:var(--tw-accent);padding:6px 0}.tw-value{margin:12px 0;padding-left:12px;border-left:2px solid var(--tw-border)}.tw-chart{width:100%;height:auto;display:block;background:var(--tw-bg);border-radius:8px}.tw-chatgrid{display:grid;grid-template-columns:245px minmax(0,1fr);gap:16px}.tw-history{max-height:65vh;overflow:auto}.tw-history-item{display:block;width:100%;text-align:left;border:0;background:transparent;padding:12px 9px;font:inherit;font-size:12px;color:var(--tw-text);cursor:pointer;border-radius:6px;overflow-wrap:anywhere}.tw-history-item[aria-current=true]{background:var(--tw-soft);color:var(--tw-accent)}.tw-history-item small{display:block;color:var(--tw-muted);margin-top:5px}.tw-messages{min-height:270px;max-height:58vh;overflow:auto;padding-right:8px;scroll-behavior:smooth}.tw-message{border:1px solid var(--tw-border);border-radius:10px;padding:14px;margin:12px 0;overflow-wrap:anywhere}.tw-message-user{margin-left:35px;background:var(--tw-soft)}.tw-message-content{white-space:pre-wrap;font-size:13px;line-height:1.75}.tw-message-meta{display:flex;gap:10px;font-size:11px;color:var(--tw-muted);margin-bottom:8px}.tw-composer{padding-top:14px;border-top:1px solid var(--tw-border)}.tw-check{font-size:11px;display:flex;align-items:center;gap:6px;line-height:1.5}.tw-check input{accent-color:var(--tw-accent)}.tw-scopes{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}.tw-alert-title{font-weight:750;margin-bottom:8px}.tw-order{border:2px solid var(--tw-accent);background:var(--tw-soft)}.tw-images{display:flex;gap:12px;flex-wrap:wrap;margin:10px 0}.tw-images img{max-width:130px;max-height:95px;border-radius:6px;object-fit:contain}.tw-filelist{display:flex;flex-direction:column;gap:8px}.tw-foot{font-size:11px;line-height:1.7;color:var(--tw-muted);padding-bottom:20px}.tw-checklist{display:grid;gap:7px}.tw-formerror{font-size:12px;color:#a42c30}.tw-field code{font-size:10px;color:var(--tw-muted)}
  @media(max-width:1050px){.tw-grid{grid-template-columns:1fr}.tw-page{padding:19px}.tw-chatgrid{grid-template-columns:210px minmax(0,1fr)}}@media(max-width:680px){.tw-page{padding:12px}.tw-panel{padding:15px}.tw-fields,.tw-chatgrid{grid-template-columns:1fr}.tw-history{max-height:170px}.tw-message-user{margin-left:12px}.tw-nav{flex-wrap:nowrap}.tw-head h1{font-size:24px}.tw-messages{max-height:52vh}}
  @media(prefers-color-scheme:dark){.tw-page{--tw-bg:#111c23;--tw-card:#192832;--tw-text:#edf5f5;--tw-muted:#adc1ca;--tw-border:#314852;--tw-accent:#65d5bd;--tw-soft:#173c37}.tw-btn-primary{color:#112b25}.tw-warning{background:#3e311c;color:#ffe4ad}.tw-error{background:#4b252a;color:#ffbdc4}}
  `;

    function Icon() {
      return h(
        'svg',
        {
          width: 20,
          height: 20,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          'aria-hidden': true,
        },
        h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 4 }),
        h('path', { d: 'M7 16v-4m5 4V7m5 9v-7M6 18h12' }),
      );
    }
    function operationGroup(item) {
      if (GROUPS.includes(item.group)) return item.group;
      const op = item.operation || '';
      if (/^(chat|session)\./.test(op)) return 'conversations';
      if (/^(file|report|attachment)\./.test(op)) return 'files';
      if (/^(settings|audit|health|capability)\./.test(op)) return 'settings';
      if (/^(alert|notification|schedule|monitor)\./.test(op)) return 'alerts';
      if (/^(predict|watchlist)\./.test(op)) return 'predict';
      if (/^(order|paper|execution)\./.test(op)) return 'orders';
      if (/backtest|portfolio/.test(op)) return 'portfolios';
      if (/^(quant|wheel|option|risk)\./.test(op) || /options|greeks/.test(op)) return 'options';
      return 'research';
    }
    const label = (key, t) => t('fieldLabels')?.[key] || key;
    const timeText = (value, t) =>
      typeof value === 'string' &&
      /^\d{4}-\d{2}-\d{2}T/.test(value) &&
      Number.isFinite(Date.parse(value))
        ? new Intl.DateTimeFormat(t.language === 'en' ? 'en-US' : 'zh-CN', {
            dateStyle: 'medium',
            timeStyle: 'medium',
            timeZone: t.timezone || 'Asia/Shanghai',
          }).format(new Date(value)) +
          ' (' +
          (t.timezone || 'Asia/Shanghai') +
          ')'
        : String(value);
    const valueText = (value, t) =>
      value === null || value === undefined
        ? t('unknown')
        : typeof value === 'boolean'
          ? t(value ? 'true' : 'false')
          : typeof value === 'number' && Number.isFinite(value)
            ? new Intl.NumberFormat(t.language === 'en' ? 'en-US' : 'zh-CN', {
                maximumSignificantDigits: 9,
              }).format(value)
            : typeof value === 'object'
              ? json(value)
              : timeText(value, t);
    const download = (name, content, mime = 'application/json') => {
      const url = URL.createObjectURL(new Blob([content], { type: mime }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    function publicResult(value) {
      if (Array.isArray(value)) return value.map(publicResult);
      if (isObject(value))
        return Object.fromEntries(
          Object.entries(value)
            .filter(
              ([k]) => !['confirmationToken', 'apiKey', 'accessToken', 'refreshToken'].includes(k),
            )
            .map(([k, v]) => [k, publicResult(v)]),
        );
      return value;
    }
    function useTask(request) {
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const controllers = useRef(new Set());
      const alive = useRef(true);
      useEffect(() => {
        alive.current = true;
        return () => {
          alive.current = false;
          for (const c of controllers.current) c.abort();
          controllers.current.clear();
        };
      }, []);
      const call = async (operation, args = {}) => {
        const c = new AbortController();
        controllers.current.add(c);
        if (alive.current) {
          setBusy(true);
          setError('');
        }
        try {
          return await request(operation, args, c.signal);
        } finally {
          controllers.current.delete(c);
          if (alive.current) setBusy(controllers.current.size > 0);
        }
      };
      const attempt = async (fn) => {
        setError('');
        try {
          return await fn();
        } catch (e) {
          if (alive.current && e.name !== 'AbortError') setError(e.message);
          return undefined;
        }
      };
      const stop = () => {
        for (const c of controllers.current) c.abort();
      };
      return { call, attempt, busy, error, setError, stop };
    }
    function DataTable({ rows, t }) {
      const [expanded, setExpanded] = useState(false);
      if (!rows.length) return h('p', { className: 'tw-help' }, t('noRows'));
      const keys = [
        ...new Set(rows.flatMap((row) => (isObject(row) ? Object.keys(row) : []))),
      ].filter((k) => k !== 'confirmationToken');
      if (!keys.length)
        return h(
          'ul',
          null,
          rows
            .slice(0, expanded ? rows.length : 30)
            .map((r, i) => h('li', { key: i }, valueText(r, t))),
        );
      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'tw-scroll' },
          h(
            'table',
            null,
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                keys.map((k) => h('th', { key: k, scope: 'col' }, label(k, t))),
              ),
            ),
            h(
              'tbody',
              null,
              rows.slice(0, expanded ? rows.length : 30).map((row, i) =>
                h(
                  'tr',
                  { key: row.id || i },
                  keys.map((k) =>
                    h(
                      'td',
                      { key: k },
                      typeof row[k] === 'object' && row[k] !== null
                        ? h(
                            'details',
                            null,
                            h('summary', null, t('detail')),
                            h('pre', { className: 'tw-code' }, json(publicResult(row[k]))),
                          )
                        : valueText(row[k], t),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        rows.length > 30 &&
          !expanded &&
          h(
            'button',
            { className: 'tw-btn', onClick: () => setExpanded(true) },
            `${t('moreRows')} (${rows.length})`,
          ),
      );
    }
    function EquityChart({ rows, t }) {
      if (!Array.isArray(rows) || rows.length < 2) return null;
      const key = [
        'equity',
        'portfolioValue',
        'portfolio_value',
        'nav',
        'value',
        'balance',
        'portfolio',
      ].find((k) =>
        rows.every((r) => r && r[k] !== null && r[k] !== '' && Number.isFinite(Number(r[k]))),
      );
      if (!key) return null;
      const values = rows.map((r) => Number(r[key]));
      const low = Math.min(...values);
      const high = Math.max(...values);
      const range = high - low || 1;
      const points = values
        .map((v, i) => `${52 + (i / (values.length - 1)) * 648},${200 - ((v - low) / range) * 168}`)
        .join(' ');
      return h(
        'section',
        null,
        h('h3', null, t('chart')),
        h(
          'svg',
          { className: 'tw-chart', viewBox: '0 0 730 250', role: 'img', 'aria-label': t('chart') },
          h('path', { d: 'M52 25V200H700', fill: 'none', stroke: 'var(--tw-border)' }),
          h('polyline', { points, fill: 'none', stroke: 'var(--tw-accent)', strokeWidth: 2.5 }),
          h('text', { x: 4, y: 35, fill: 'var(--tw-muted)', fontSize: 11 }, high.toFixed(2)),
          h('text', { x: 4, y: 200, fill: 'var(--tw-muted)', fontSize: 11 }, low.toFixed(2)),
          h(
            'text',
            { x: 52, y: 228, fill: 'var(--tw-muted)', fontSize: 11 },
            String(rows[0].date || rows[0].time || 1),
          ),
          h(
            'text',
            { x: 700, y: 228, textAnchor: 'end', fill: 'var(--tw-muted)', fontSize: 11 },
            String(rows.at(-1).date || rows.at(-1).time || rows.length),
          ),
        ),
        h('p', { className: 'tw-help' }, t('chartHelp')),
      );
    }
    function ValueView({ data, t, depth = 0 }) {
      if (data === null || typeof data !== 'object') return h('span', null, valueText(data, t));
      if (depth > 4) return h('pre', { className: 'tw-pre tw-code' }, json(publicResult(data)));
      if (Array.isArray(data))
        return h(
          React.Fragment,
          null,
          h(EquityChart, { rows: data, t }),
          h(DataTable, { rows: data, t }),
        );
      const entries = Object.entries(data).filter(
        ([k]) => !['confirmationToken', 'apiKey', 'accessToken', 'refreshToken'].includes(k),
      );
      const flat = entries.filter(([, v]) => v === null || typeof v !== 'object');
      const nested = entries.filter(([, v]) => v !== null && typeof v === 'object');
      return h(
        React.Fragment,
        null,
        flat.length > 0 &&
          h(
            'div',
            { className: 'tw-metrics' },
            flat.map(([k, v]) =>
              h(
                'div',
                { className: 'tw-metric', key: k },
                h('span', { className: 'tw-label' }, label(k, t)),
                h('strong', null, valueText(v, t)),
              ),
            ),
          ),
        nested.map(([k, v]) =>
          h(
            'section',
            { className: 'tw-value', key: k },
            h('h3', null, label(k, t)),
            h(ValueView, { data: v, t, depth: depth + 1 }),
          ),
        ),
      );
    }
    function ResultView({ result, t, request, onResult }) {
      const task = useTask(request);
      const [notice, setNotice] = useState('');
      const [confirmed, setConfirmed] = useState(false);
      useEffect(() => {
        setConfirmed(false);
        setNotice('');
      }, [result]);
      if (!result)
        return h(
          'div',
          { className: 'tw-panel tw-empty' },
          h('strong', null, t('empty')),
          h('span', { className: 'tw-help' }, t('emptyHelp')),
        );
      const data = result.data;
      const meta = isObject(data) ? data : {};
      const preview = meta.confirmationToken && meta.id && meta.order ? meta : null;
      const canConfirm =
        preview &&
        preview.executionEnabled === true &&
        typeof preview.order.accountId === 'string' &&
        preview.order.accountId.length > 0;
      const expired =
        preview &&
        (!preview.expiresAt ||
          !Number.isFinite(Date.parse(preview.expiresAt)) ||
          Date.parse(preview.expiresAt) <= Date.now());
      const safe = publicResult(data);
      const hasMeta = 'source' in meta || 'asOf' in meta || 'mode' in meta;
      const stale =
        meta.stale === true || meta.quality === 'STALE' || meta.quality?.status === 'STALE';
      return h(
        'section',
        { className: 'tw-panel' },
        h(
          'div',
          { className: 'tw-row' },
          h('h2', null, t('result')),
          h(
            'div',
            { className: 'tw-actions' },
            h(
              'button',
              {
                className: 'tw-btn',
                onClick: () => {
                  download('trading-result.json', json(safe));
                  setNotice(t('exportNotice'));
                },
              },
              t('download'),
            ),
            h(
              'button',
              {
                className: 'tw-btn',
                onClick: () =>
                  task.attempt(async () => {
                    await navigator.clipboard.writeText(json(safe));
                    setNotice(t('copied'));
                  }),
              },
              t('copy'),
            ),
          ),
        ),
        result.traceId && h('p', { className: 'tw-help' }, `${t('trace')}: ${result.traceId}`),
        hasMeta &&
          h(
            'div',
            { className: 'tw-pills' },
            ['source', 'mode', 'asOf', 'receivedAt']
              .filter((k) => k in meta)
              .map((k) =>
                h(
                  'span',
                  { className: 'tw-pill', key: k },
                  `${t(k)}: ${valueText(k === 'mode' && ['synthetic', 'live', 'delayed'].includes(meta[k]) ? t(meta[k]) : meta[k], t)}`,
                ),
              ),
          ),
        meta.mode === 'synthetic' &&
          h('p', { className: 'tw-notice tw-warning' }, t('syntheticNote')),
        hasMeta && meta.asOf === null && h('p', { className: 'tw-help' }, t('unknownTime')),
        stale && h('p', { className: 'tw-notice tw-warning' }, t('stale')),
        notice && h('p', { className: 'tw-help', role: 'status' }, notice),
        task.error && h('p', { className: 'tw-notice tw-error', role: 'alert' }, task.error),
        h(ValueView, { data: safe, t }),
        preview &&
          !confirmed &&
          h(
            'section',
            { className: 'tw-panel tw-order' },
            h('h3', null, t('confirmTitle')),
            h('p', { className: 'tw-help' }, t('confirmHelp')),
            h(
              'p',
              { className: 'tw-help' },
              `${t('previewExpiry')}: ${preview.expiresAt || t('unknown')}`,
            ),
            !canConfirm
              ? h(
                  'p',
                  { className: 'tw-notice tw-warning', role: 'status' },
                  t(preview.executionEnabled !== true ? 'executionDisabled' : 'accountRequired'),
                )
              : expired
                ? h('p', { role: 'alert' }, t('expiredPreview'))
                : h(
                    'button',
                    {
                      className: 'tw-btn tw-btn-primary',
                      disabled: task.busy,
                      onClick: () =>
                        task.attempt(async () => {
                          const next = await task.call('order.confirm', {
                            id: preview.id,
                            confirmationToken: preview.confirmationToken,
                          });
                          setConfirmed(true);
                          onResult(next);
                        }),
                    },
                    t(task.busy ? 'working' : 'confirmOrder'),
                  ),
          ),
        h(
          'details',
          null,
          h('summary', null, t('raw')),
          h('pre', { className: 'tw-pre tw-code' }, json(safe)),
        ),
      );
    }
    function schemaType(schema, value) {
      const type = Array.isArray(schema.type) ? schema.type.find((t) => t !== 'null') : schema.type;
      return (
        type ||
        (Array.isArray(value)
          ? 'array'
          : isObject(value)
            ? 'object'
            : typeof value === 'number'
              ? 'number'
              : 'string')
      );
    }
    function OperationForm({ item, t, language, onRun, busy, disabled = false }) {
      const [values, setValues] = useState(item.example || {});
      const [advanced, setAdvanced] = useState(false);
      const [raw, setRaw] = useState(json(item.example || {}));
      const [error, setError] = useState('');
      useEffect(() => {
        const v = item.example || {};
        setValues(v);
        setRaw(json(v));
        setAdvanced(false);
        setError('');
      }, [item.operation]);
      const props = item.inputSchema?.properties || {};
      const keys = [...new Set([...Object.keys(props), ...Object.keys(values)])];
      const required = item.inputSchema?.required || [];
      const toggle = () => {
        if (advanced) {
          try {
            const v = JSON.parse(raw);
            if (!isObject(v)) throw Error(t('mustObject'));
            setValues(v);
            setError('');
            setAdvanced(false);
          } catch (e) {
            setError(e.message);
          }
        } else {
          setRaw(json(values));
          setAdvanced(true);
        }
      };
      const submit = (e) => {
        e.preventDefault();
        setError('');
        try {
          const v = advanced
            ? JSON.parse(raw)
            : Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined));
          if (!isObject(v)) throw Error(t('mustObject'));
          for (const k of required)
            if (v[k] === undefined || v[k] === '') throw Error(`${label(k, t)}: ${t('required')}`);
          onRun(v);
        } catch (e) {
          setError(e instanceof SyntaxError ? t('invalidJSON') : e.message);
        }
      };
      const field = (key) => {
        const schema = props[key] || {};
        const type = schemaType(schema, values[key]);
        const title = selectCopy(schema.title, language) || label(key, t);
        const enumValues = schema.enum;
        const changed = (value) => setValues((old) => ({ ...old, [key]: value }));
        let control;
        if (enumValues || type === 'boolean')
          control = h(
            'select',
            {
              className: 'tw-input',
              value: values[key] === undefined ? '' : String(values[key]),
              onChange: (e) =>
                changed(
                  e.target.value === ''
                    ? undefined
                    : type === 'boolean'
                      ? e.target.value === 'true'
                      : enumValues.find((v) => String(v) === e.target.value),
                ),
              disabled: busy,
            },
            h('option', { value: '' }, t('optional')),
            (enumValues || [true, false]).map((v) =>
              h(
                'option',
                { key: String(v), value: String(v) },
                type === 'boolean' ? t(v ? 'true' : 'false') : String(v),
              ),
            ),
          );
        else if (type === 'object' || type === 'array')
          control = h(JsonField, {
            value: values[key],
            onChange: changed,
            type,
            t,
            disabled: busy,
          });
        else
          control = h('input', {
            className: 'tw-input',
            type:
              type === 'number' || type === 'integer'
                ? 'number'
                : schema.format === 'date'
                  ? 'date'
                  : 'text',
            step: type === 'integer' ? '1' : type === 'number' ? 'any' : undefined,
            required: required.includes(key),
            value: values[key] ?? '',
            disabled: busy,
            onChange: (e) => {
              const v = e.target.value;
              changed(
                v === '' ? undefined : type === 'number' || type === 'integer' ? Number(v) : v,
              );
            },
          });
        return h(
          'label',
          {
            className: 'tw-field' + (type === 'array' || type === 'object' ? ' tw-wide' : ''),
            key,
          },
          h('span', null, title, required.includes(key) ? ' *' : ''),
          control,
          (language === 'zh' ? schema.description : schema.descriptionEn) &&
            h(
              'span',
              { className: 'tw-help' },
              selectCopy(language === 'zh' ? schema.description : schema.descriptionEn, language),
            ),
          title !== key && h('code', null, key),
        );
      };
      return h(
        'form',
        { onSubmit: submit },
        h(
          'div',
          { className: 'tw-row' },
          h('h3', null, t('parameters')),
          h(
            'button',
            {
              type: 'button',
              className: 'tw-btn',
              disabled: busy,
              onClick: () => {
                setValues(item.example || {});
                setRaw(json(item.example || {}));
                setError('');
              },
            },
            t('example'),
          ),
        ),
        h('p', { className: 'tw-help' }, t('exampleNote')),
        !keys.length && !advanced
          ? h('p', { className: 'tw-help' }, t('noParameters'))
          : advanced
            ? h(
                'label',
                { className: 'tw-field' },
                t('advanced'),
                h('textarea', {
                  className: 'tw-code',
                  rows: 14,
                  value: raw,
                  disabled: busy,
                  onChange: (e) => {
                    setRaw(e.target.value);
                    if (!advanced) setAdvanced(true);
                  },
                }),
              )
            : h('div', { className: 'tw-fields' }, keys.map(field)),
        keys.length > 0 &&
          h(
            'button',
            { type: 'button', className: 'tw-btn', disabled: busy, onClick: toggle },
            advanced ? t('parameters') : t('advanced'),
          ),
        error && h('p', { className: 'tw-formerror', role: 'alert' }, error),
        h(
          'div',
          { className: 'tw-actions', style: { marginTop: 16 } },
          h(
            'button',
            { type: 'submit', className: 'tw-btn tw-btn-primary', disabled: busy || disabled },
            t(busy ? 'working' : item.kind === 'write' ? 'save' : 'run'),
          ),
        ),
      );
    }
    function JsonField({ value, onChange, type, t, disabled }) {
      const [raw, setRaw] = useState(value === undefined ? '' : json(value));
      const [invalid, setInvalid] = useState(false);
      useEffect(() => {
        setRaw(value === undefined ? '' : json(value));
        setInvalid(false);
      }, [value]);
      return h(
        React.Fragment,
        null,
        h('textarea', {
          className: 'tw-code',
          rows: 5,
          disabled,
          value: raw,
          'aria-invalid': invalid,
          onChange: (e) => {
            setRaw(e.target.value);
            try {
              const next = e.target.value.trim() === '' ? undefined : JSON.parse(e.target.value);
              if (next !== undefined && (type === 'array' ? !Array.isArray(next) : !isObject(next)))
                throw Error();
              setInvalid(false);
              e.target.setCustomValidity('');
              onChange(next);
            } catch (error) {
              setInvalid(true);
              e.target.setCustomValidity(t('invalidJSON'));
            }
          },
        }),
        invalid && h('span', { className: 'tw-formerror' }, t('invalidJSON')),
      );
    }
    function ToolPanel({ catalog, group, t, language, request, capabilities }) {
      const list = catalog.filter(
        (x) => operationGroup(x) === group && x.operation !== 'order.confirm',
      );
      const [selected, setSelected] = useState('');
      const [result, setResult] = useState(null);
      const task = useTask(request);
      const item = list.find((x) => x.operation === selected) || list[0];
      const provider = capabilities?.providers?.find((x) => x.operation === item?.operation);
      const disabled =
        provider?.configured === false ||
        (['paper.create', 'paper.fill', 'order.cancel'].includes(item?.operation) &&
          capabilities?.execution !== 'LOCAL_PAPER');
      useEffect(() => {
        setSelected('');
        setResult(null);
        task.setError('');
      }, [group]);
      const run = (args) =>
        task.attempt(async () => {
          if (disabled) throw Error(t('unavailable'));
          if (item.kind === 'human' && !window.confirm(t('confirmHuman'))) return;
          setResult(await task.call(item.operation, args));
        });
      return h(
        'div',
        { className: 'tw-grid' },
        h(
          'section',
          { className: 'tw-panel' },
          h('h2', null, t(group)),
          !item
            ? h('p', { className: 'tw-help' }, t('noTools'))
            : h(
                React.Fragment,
                null,
                h(
                  'label',
                  { className: 'tw-field' },
                  t('chooseTool'),
                  h(
                    'select',
                    {
                      className: 'tw-input',
                      value: item.operation,
                      disabled: task.busy,
                      onChange: (e) => {
                        setSelected(e.target.value);
                        setResult(null);
                        task.setError('');
                      },
                    },
                    list.map((x) =>
                      h(
                        'option',
                        { value: x.operation, key: x.operation },
                        operationTitle(x, t, language),
                      ),
                    ),
                  ),
                ),
                h(
                  'p',
                  { className: 'tw-help' },
                  language === 'en'
                    ? item.descriptionEn || operationTitle(item, t, language)
                    : selectCopy(item.description, language),
                ),
                disabled &&
                  h('p', { className: 'tw-notice tw-warning', role: 'status' }, t('unavailable')),
                h(OperationForm, {
                  key: item.operation,
                  item,
                  t,
                  language,
                  busy: task.busy,
                  disabled,
                  onRun: run,
                }),
              ),
          task.error && h('div', { className: 'tw-notice tw-error', role: 'alert' }, task.error),
        ),
        h(ResultView, { result, t, request, onResult: setResult }),
      );
    }
    function ChatPanel({ request, t, language, capabilities, limits }) {
      const task = useTask(request);
      const [chats, setChats] = useState([]);
      const [session, setSession] = useState(null);
      const [query, setQuery] = useState('');
      const [archived, setArchived] = useState(false);
      const [message, setMessage] = useState('');
      const [title, setTitle] = useState('');
      const [scopes, setScopes] = useState([]);
      const [attachments, setAttachments] = useState([]);
      const [listening, setListening] = useState(false);
      const [notice, setNotice] = useState('');
      const recognition = useRef(null);
      const bottom = useRef(null);
      const reading = useRef(false);
      const scopeLabels = {
        broker: 'brokerScope',
        ledger: 'ledgerScope',
        files: 'filesScope',
        portfolio: 'portfolioScope',
      };
      const historyScopes = Array.isArray(session?.historyScopes)
        ? session.historyScopes.filter((scope) => scope in scopeLabels)
        : [];
      const missingHistoryScopes = historyScopes.filter((scope) => !scopes.includes(scope));
      const supportsVoice =
        typeof window.SpeechRecognition === 'function' ||
        typeof window.webkitSpeechRecognition === 'function';
      const imagesEnabled = capabilities?.chat?.images === true;
      const chatEnabled = capabilities?.chat?.enabled === true;
      const imageLimit = limits?.imageBytes ?? 2 * 1024 * 1024;
      const rows = (result) =>
        Array.isArray(result.data) ? result.data : result.data?.items || result.data?.chats || [];
      const refresh = async () => {
        const result = await task.call('chat.list', { query, includeArchived: archived });
        setChats(rows(result));
      };
      useEffect(() => {
        task.attempt(refresh);
        return () => {
          recognition.current?.stop();
          if (reading.current) window.speechSynthesis?.cancel();
        };
      }, []);
      useEffect(() => {
        bottom.current?.scrollIntoView({ block: 'nearest' });
      }, [session?.messages?.length, task.busy]);
      const load = async (id) => {
        const result = await task.call('chat.get', { id });
        setSession(result.data);
        setTitle(result.data.title || '');
        setNotice('');
      };
      const create = () =>
        task.attempt(async () => {
          const result = await task.call('chat.create', { title: t('untitled') });
          await load(result.data.id);
          await refresh();
        });
      const recover = () =>
        task.attempt(async () => {
          if (!session || !window.confirm(t('recoverConfirm'))) return;
          await task.call('chat.recover', { id: session.id, revision: session.revision });
          await load(session.id);
          await refresh();
        });
      const change = (values) =>
        task.attempt(async () => {
          if (!session) return;
          await task.call('chat.update', { id: session.id, revision: session.revision, ...values });
          await load(session.id);
          await refresh();
        });
      const exportChat = () =>
        task.attempt(async () => {
          if (!session) return;
          const result = await task.call('chat.export', { id: session.id });
          if (typeof result.data?.content !== 'string') throw Error(t('noValue'));
          download(
            result.data.name || 'chat.md',
            result.data.content,
            result.data.mimeType || 'text/markdown',
          );
          setNotice(t('exportNotice'));
        });
      const feedback = (messageIndex, rating) =>
        task.attempt(async () => {
          await task.call('chat.feedback', { id: session.id, messageIndex, rating });
          setNotice(t('feedbackSaved'));
        });
      const send = (e) => {
        e.preventDefault();
        if (
          !message.trim() ||
          task.busy ||
          !chatEnabled ||
          session?.status === 'RUNNING' ||
          missingHistoryScopes.length
        )
          return;
        task.attempt(async () => {
          let id = session?.id;
          if (!id) {
            const created = await task.call('chat.create', { title: message.trim().slice(0, 70) });
            id = created.data.id;
          }
          await task.call('chat.send', {
            id,
            message: message.trim(),
            allowedScopes: ['market', 'compute', 'predict', ...scopes],
            ...(attachments.length ? { attachments } : {}),
          });
          await load(id);
          setMessage('');
          setScopes([]);
          setAttachments([]);
          await refresh();
        });
      };
      const toggleVoice = () => {
        if (listening) {
          recognition.current?.stop();
          return;
        }
        if (!supportsVoice) {
          task.setError(t('speechUnavailable'));
          return;
        }
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        const next = new SpeechRecognition();
        next.lang = language === 'zh' ? 'zh-CN' : 'en-US';
        next.interimResults = false;
        next.continuous = false;
        next.onresult = (e) => {
          const text = Array.from(e.results)
            .map((r) => r[0]?.transcript || '')
            .join(' ');
          setMessage((old) => `${old}${old ? ' ' : ''}${text}`);
        };
        next.onerror = () => {
          task.setError(t('speechError'));
          setListening(false);
        };
        next.onend = () => {
          setListening(false);
          recognition.current = null;
        };
        recognition.current = next;
        try {
          next.start();
          setListening(true);
        } catch (error) {
          task.setError(t('speechError'));
        }
      };
      const addImage = (e) =>
        task.attempt(async () => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (!imagesEnabled) throw Error(t('imageUnavailable'));
          if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
            throw Error(t('invalidImage'));
          if (file.size > imageLimit) throw Error(t('fileTooLarge'));
          const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(Error(t('error')));
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.readAsDataURL(file);
          });
          setAttachments([{ name: file.name, mimeType: file.type, dataBase64: base64 }]);
          setNotice(t('imageAttached'));
        });
      const contentOf = (m) =>
        typeof m.content === 'string'
          ? m.content
          : Array.isArray(m.content)
            ? m.content
                .filter((x) => x.type === 'text')
                .map((x) => x.text)
                .join('\n')
            : m.text || '';
      const speak = (text) => {
        if (!window.speechSynthesis) {
          task.setError(t('speechOutputUnavailable'));
          return;
        }
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = language === 'zh' ? 'zh-CN' : 'en-US';
        utterance.onend = () => {
          reading.current = false;
        };
        utterance.onerror = () => {
          reading.current = false;
        };
        reading.current = true;
        window.speechSynthesis.speak(utterance);
      };
      return h(
        'div',
        { className: 'tw-chatgrid' },
        h(
          'aside',
          { className: 'tw-panel' },
          h(
            'div',
            { className: 'tw-row' },
            h('h2', null, t('history')),
            h(
              'button',
              { className: 'tw-btn', disabled: task.busy, onClick: create },
              t('newChat'),
            ),
          ),
          h(
            'form',
            {
              onSubmit: (e) => {
                e.preventDefault();
                task.attempt(refresh);
              },
            },
            h(
              'label',
              { className: 'tw-field' },
              t('search'),
              h('input', {
                className: 'tw-input',
                value: query,
                onChange: (e) => setQuery(e.target.value),
              }),
            ),
            h(
              'label',
              { className: 'tw-check', style: { margin: '12px 0' } },
              h('input', {
                type: 'checkbox',
                checked: archived,
                onChange: (e) => setArchived(e.target.checked),
              }),
              t('showArchived'),
            ),
            h('button', { type: 'submit', className: 'tw-btn', disabled: task.busy }, t('search')),
          ),
          h(
            'div',
            { className: 'tw-history' },
            chats.map((c) =>
              h(
                'button',
                {
                  key: c.id,
                  className: 'tw-history-item',
                  'aria-current': session?.id === c.id,
                  disabled: task.busy,
                  onClick: () => task.attempt(() => load(c.id)),
                },
                c.pinned ? '★ ' : '',
                c.title || t('untitled'),
                h('small', null, timeText(c.updatedAt || c.createdAt || '', t)),
              ),
            ),
          ),
        ),
        h(
          'section',
          { className: 'tw-panel' },
          h(
            'div',
            { className: 'tw-row' },
            h('h2', null, session?.title || t('emptyChat')),
            session &&
              h(
                'div',
                { className: 'tw-actions' },
                h(
                  'button',
                  { className: 'tw-btn', disabled: task.busy, onClick: exportChat },
                  t('exportChat'),
                ),
                h(
                  'button',
                  {
                    className: 'tw-btn',
                    disabled: task.busy,
                    onClick: () => change({ pinned: !session.pinned }),
                  },
                  t(session.pinned ? 'unpin' : 'pin'),
                ),
                h(
                  'button',
                  {
                    className: 'tw-btn',
                    disabled: task.busy,
                    onClick: () => {
                      if (session.archived || window.confirm(t('archiveConfirm')))
                        change({ archived: !session.archived });
                    },
                  },
                  t(session.archived ? 'restore' : 'archive'),
                ),
              ),
          ),
          session &&
            h(
              'form',
              {
                className: 'tw-actions',
                onSubmit: (e) => {
                  e.preventDefault();
                  change({ title: title.trim() || t('untitled') });
                },
              },
              h('input', {
                className: 'tw-input',
                style: { maxWidth: 380 },
                'aria-label': t('chatTitle'),
                value: title,
                disabled: task.busy,
                onChange: (e) => setTitle(e.target.value),
              }),
              h(
                'button',
                { className: 'tw-btn', type: 'submit', disabled: task.busy },
                t('rename'),
              ),
            ),
          session?.status === 'RUNNING' &&
            h(
              'div',
              { className: 'tw-notice tw-warning', role: 'status' },
              h('p', null, t('chatRunning')),
              h(
                'button',
                {
                  className: 'tw-btn',
                  disabled: task.busy,
                  onClick: () => task.attempt(() => load(session.id)),
                },
                t('refreshChat'),
              ),
              Number.isFinite(session.runExpiresAt) &&
                session.runExpiresAt < Date.now() &&
                h(
                  'button',
                  { className: 'tw-btn', disabled: task.busy, onClick: recover },
                  t('recoverChat'),
                ),
            ),
          h('p', { className: 'tw-help' }, t('chatHelp')),
          !chatEnabled &&
            h('p', { className: 'tw-notice tw-warning', role: 'status' }, t('chatUnconfigured')),
          task.error && h('div', { className: 'tw-notice tw-error', role: 'alert' }, task.error),
          notice && h('p', { className: 'tw-help', role: 'status' }, notice),
          h(
            'div',
            { className: 'tw-messages', 'aria-live': 'polite' },
            (session?.messages || []).map((m, i) =>
              h(
                'article',
                {
                  className: 'tw-message' + (m.role === 'user' ? ' tw-message-user' : ''),
                  key: m.id || i,
                },
                h(
                  'div',
                  { className: 'tw-message-meta' },
                  h(
                    'strong',
                    null,
                    ['user', 'assistant', 'tool', 'system'].includes(m.role) ? t(m.role) : m.role,
                  ),
                  m.createdAt && h('time', null, timeText(m.createdAt, t)),
                ),
                h('div', { className: 'tw-message-content' }, contentOf(m)),
                m.blocks &&
                  h(
                    'details',
                    null,
                    h('summary', null, t('detail')),
                    h(ValueView, { data: m.blocks, t }),
                  ),
                m.role === 'assistant' &&
                  h(
                    'div',
                    { className: 'tw-actions', style: { marginTop: 10 } },
                    h(
                      'button',
                      {
                        className: 'tw-btn',
                        onClick: () =>
                          task.attempt(async () => {
                            await navigator.clipboard.writeText(contentOf(m));
                            setNotice(t('copied'));
                          }),
                      },
                      t('copy'),
                    ),
                    h(
                      'button',
                      {
                        className: 'tw-btn',
                        disabled: task.busy,
                        onClick: () => feedback(i, 'good'),
                      },
                      t('feedbackGood'),
                    ),
                    h(
                      'button',
                      {
                        className: 'tw-btn',
                        disabled: task.busy,
                        onClick: () => feedback(i, 'bad'),
                      },
                      t('feedbackBad'),
                    ),
                    h(
                      'button',
                      { className: 'tw-btn', onClick: () => speak(contentOf(m)) },
                      t('readAloud'),
                    ),
                    h(
                      'button',
                      {
                        className: 'tw-btn',
                        onClick: () => {
                          window.speechSynthesis?.cancel();
                          reading.current = false;
                        },
                      },
                      t('stopReading'),
                    ),
                  ),
              ),
            ),
            task.busy && h('p', { className: 'tw-help', role: 'status' }, t('working')),
            h('div', { ref: bottom }),
          ),
          h(
            'form',
            { className: 'tw-composer', onSubmit: send },
            h(
              'label',
              { className: 'tw-field' },
              t('message'),
              h('textarea', {
                rows: 4,
                value: message,
                disabled: task.busy,
                required: true,
                onChange: (e) => setMessage(e.target.value),
              }),
            ),
            h(
              'div',
              { className: 'tw-scopes' },
              [
                ['broker', 'brokerScope'],
                ['ledger', 'ledgerScope'],
                ['files', 'filesScope'],
                ['portfolio', 'portfolioScope'],
                ['researchWrite', 'researchWriteScope'],
              ].map(([scope, key]) =>
                h(
                  'label',
                  { className: 'tw-check', key },
                  h('input', {
                    type: 'checkbox',
                    checked: scopes.includes(scope),
                    disabled: task.busy,
                    onChange: (e) =>
                      setScopes((old) =>
                        e.target.checked ? [...old, scope] : old.filter((x) => x !== scope),
                      ),
                  }),
                  t(key),
                ),
              ),
            ),
            h('p', { className: 'tw-help' }, t('permissionHelp')),
            historyScopes.length > 0 &&
              h(
                'p',
                { className: 'tw-notice tw-warning', role: 'status' },
                t('historyScopeRequired'),
                ' ',
                historyScopes.map((scope) => t(scopeLabels[scope])).join(' · '),
              ),
            attachments.length > 0 &&
              h(
                'div',
                { className: 'tw-images' },
                attachments.map((a) =>
                  h(
                    'div',
                    { key: a.name },
                    h('img', { src: `data:${a.mimeType};base64,${a.dataBase64}`, alt: a.name }),
                    h('p', { className: 'tw-help' }, a.name),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tw-btn',
                        disabled: task.busy,
                        onClick: () => setAttachments([]),
                      },
                      t('removeAttachment'),
                    ),
                  ),
                ),
              ),
            h(
              'div',
              { className: 'tw-actions' },
              h(
                'button',
                {
                  type: 'submit',
                  className: 'tw-btn tw-btn-primary',
                  disabled:
                    task.busy ||
                    !message.trim() ||
                    !chatEnabled ||
                    session?.status === 'RUNNING' ||
                    missingHistoryScopes.length > 0,
                },
                t('send'),
              ),
              task.busy &&
                h('button', { type: 'button', className: 'tw-btn', onClick: task.stop }, t('stop')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tw-btn',
                  disabled: task.busy || !supportsVoice,
                  onClick: toggleVoice,
                },
                t(listening ? 'speechStop' : 'speechStart'),
              ),
              h(
                'label',
                { className: 'tw-btn', style: { opacity: imagesEnabled ? 1 : 0.5 } },
                t('attachment'),
                h('input', {
                  type: 'file',
                  accept: 'image/png,image/jpeg,image/webp',
                  disabled: task.busy || !imagesEnabled,
                  onChange: addImage,
                  style: { display: 'none' },
                }),
              ),
            ),
            h(
              'p',
              { className: 'tw-help' },
              supportsVoice ? t('speechDisclosure') : t('speechUnavailable'),
            ),
            h(
              'p',
              { className: 'tw-help' },
              imagesEnabled
                ? t('imageHelp') +
                    ' ' +
                    t('maxSize') +
                    ': ' +
                    (imageLimit / 1048576).toFixed(1) +
                    ' MB'
                : t('imageUnavailable'),
            ),
          ),
        ),
      );
    }
    function FilesPanel({ request, t, catalog, language, limits, capabilities }) {
      const fileLimit = limits?.textFileBytes ?? 1024 * 1024;
      const task = useTask(request);
      const [files, setFiles] = useState([]);
      const [incoming, setIncoming] = useState(null);
      const [current, setCurrent] = useState(null);
      const [notice, setNotice] = useState('');
      const refresh = async () => {
        const r = await task.call('file.list');
        setFiles(Array.isArray(r.data) ? r.data : r.data?.items || r.data?.files || []);
      };
      useEffect(() => {
        task.attempt(refresh);
      }, []);
      const read = (e) =>
        task.attempt(async () => {
          setIncoming(null);
          setNotice('');
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (file.size > fileLimit) throw Error(t('fileTooLarge'));
          if (!/\.(csv|json|txt|md)$/i.test(file.name)) throw Error(t('unsupportedFile'));
          const content = await file.text();
          setIncoming({
            name: file.name,
            content,
            mimeType:
              file.type ||
              (/\.csv$/i.test(file.name)
                ? 'text/csv'
                : /\.json$/i.test(file.name)
                  ? 'application/json'
                  : 'text/plain'),
            size: file.size,
          });
          setNotice(t('fileLoaded'));
        });
      const save = () =>
        task.attempt(async () => {
          if (!incoming) return;
          const { name, content, mimeType } = incoming;
          const r = await task.call('file.import', { name, content, mimeType });
          setCurrent(r);
          setIncoming(null);
          setNotice(t('importDone'));
          await refresh();
        });
      const exportFile = (id) =>
        task.attempt(async () => {
          const r = await task.call('file.export', { id });
          const f = r.data;
          if (typeof f.content === 'string')
            download(f.name || 'file.txt', f.content, f.mimeType || 'text/plain');
          else if (typeof f.dataBase64 === 'string') {
            const bytes = Uint8Array.from(atob(f.dataBase64), (c) => c.charCodeAt(0));
            download(f.name || 'file', bytes, f.mimeType || 'application/octet-stream');
          } else throw Error(t('noValue'));
          setNotice(t('exportNotice'));
        });
      const extra = catalog.filter(
        (x) =>
          operationGroup(x) === 'files' &&
          !['file.import', 'file.list', 'file.get', 'file.export'].includes(x.operation),
      );
      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'tw-grid' },
          h(
            'section',
            { className: 'tw-panel' },
            h('h2', null, t('upload')),
            h(
              'p',
              { className: 'tw-help' },
              t('uploadHelp') +
                ' ' +
                t('maxSize') +
                ': ' +
                (fileLimit / 1048576).toFixed(1) +
                ' MB',
            ),
            h(
              'label',
              { className: 'tw-field' },
              t('selectFile'),
              h('input', {
                className: 'tw-input',
                type: 'file',
                accept: '.csv,.json,.txt,.md,text/csv,application/json,text/plain,text/markdown',
                disabled: task.busy,
                onChange: read,
              }),
            ),
            incoming &&
              h(
                React.Fragment,
                null,
                h('h3', null, `${incoming.name} · ${incoming.size} B`),
                h('pre', { className: 'tw-pre tw-code' }, incoming.content.slice(0, 6000)),
                h(
                  'button',
                  { className: 'tw-btn tw-btn-primary', disabled: task.busy, onClick: save },
                  t('importFile'),
                ),
              ),
            notice && h('p', { className: 'tw-help', role: 'status' }, notice),
            task.error && h('p', { className: 'tw-notice tw-error', role: 'alert' }, task.error),
            h('hr'),
            h(
              'div',
              { className: 'tw-row' },
              h('h2', null, t('selectStoredFile')),
              h(
                'button',
                { className: 'tw-btn', disabled: task.busy, onClick: () => task.attempt(refresh) },
                t('refresh'),
              ),
            ),
            h(
              'div',
              { className: 'tw-filelist' },
              !files.length
                ? h('p', { className: 'tw-help' }, t('noFiles'))
                : files.map((f) =>
                    h(
                      'article',
                      { className: 'tw-metric', key: f.id },
                      h('strong', null, f.name || f.id),
                      h(
                        'p',
                        { className: 'tw-help' },
                        `${f.mimeType || ''} ${f.size ?? f.bytes ?? ''}`,
                      ),
                      h(
                        'div',
                        { className: 'tw-actions' },
                        h(
                          'button',
                          {
                            className: 'tw-btn',
                            disabled: task.busy,
                            onClick: () =>
                              task.attempt(async () =>
                                setCurrent(await task.call('file.get', { id: f.id })),
                              ),
                          },
                          t('openFile'),
                        ),
                        h(
                          'button',
                          {
                            className: 'tw-btn',
                            disabled: task.busy,
                            onClick: () => exportFile(f.id),
                          },
                          t('exportFile'),
                        ),
                      ),
                    ),
                  ),
            ),
          ),
          h(ResultView, { result: current, t, request, onResult: setCurrent }),
        ),
        extra.length > 0 &&
          h(ToolPanel, { catalog: extra, group: 'files', t, language, request, capabilities }),
      );
    }
    function SettingsPanel({ bootstrap, request, t, language, onSettings, catalog }) {
      const task = useTask(request);
      const [timezone, setTimezone] = useState(bootstrap.settings?.timezone || 'Asia/Shanghai');
      const [nextLanguage, setLanguage] = useState(language);
      const [notice, setNotice] = useState('');
      const save = (e) => {
        e.preventDefault();
        task.attempt(async () => {
          try {
            new Intl.DateTimeFormat('en', { timeZone: timezone });
          } catch (error) {
            throw Error(t('invalidTimezone'));
          }
          const result = await task.call('settings.update', {
            revision: bootstrap.settings?.revision ?? 0,
            language: nextLanguage,
            timezone,
          });
          onSettings(result.data);
          setNotice(t('settingsSaved'));
        });
      };
      const extra = catalog.filter(
        (x) =>
          operationGroup(x) === 'settings' &&
          !['settings.get', 'settings.update'].includes(x.operation),
      );
      return h(
        React.Fragment,
        null,
        h(
          'div',
          { className: 'tw-grid' },
          h(
            'section',
            { className: 'tw-panel' },
            h('h2', null, t('localSettings')),
            h('p', { className: 'tw-help' }, t('applicationScope')),
            h(
              'form',
              { onSubmit: save },
              h(
                'div',
                { className: 'tw-fields' },
                h(
                  'label',
                  { className: 'tw-field' },
                  t('language'),
                  h(
                    'select',
                    {
                      className: 'tw-input',
                      value: nextLanguage,
                      disabled: task.busy,
                      onChange: (e) => setLanguage(e.target.value),
                    },
                    h('option', { value: 'zh' }, t('languageZh')),
                    h('option', { value: 'en' }, t('languageEn')),
                  ),
                ),
                h(
                  'label',
                  { className: 'tw-field' },
                  t('timezone'),
                  h('input', {
                    className: 'tw-input',
                    value: timezone,
                    required: true,
                    disabled: task.busy,
                    onChange: (e) => setTimezone(e.target.value),
                  }),
                ),
              ),
              h(
                'button',
                { className: 'tw-btn tw-btn-primary', type: 'submit', disabled: task.busy },
                t('save'),
              ),
            ),
            notice && h('p', { className: 'tw-help', role: 'status' }, notice),
            task.error && h('div', { className: 'tw-notice tw-error', role: 'alert' }, task.error),
            h('p', { className: 'tw-help' }, t('providerHelp')),
          ),
          h(
            'section',
            { className: 'tw-panel' },
            h('h2', null, t('capabilities')),
            h(ValueView, { data: bootstrap.capabilities || {}, t }),
          ),
        ),
        extra.length > 0 &&
          h(ToolPanel, {
            catalog: extra,
            group: 'settings',
            t,
            language,
            request,
            capabilities: bootstrap.capabilities,
          }),
      );
    }
    function Workbench({ bootstrap: initial, request, load, openLedger, copy }) {
      const [bootstrap, setBootstrap] = useState(initial);
      const [group, setGroup] = useState('research');
      const [language, setLanguage] = useState(initial.settings?.language === 'en' ? 'en' : 'zh');
      const task = useTask(request);
      const t = (key) => copy[language]?.[key] ?? copy.zh[key] ?? key;
      t.language = language;
      t.timezone = bootstrap.settings?.timezone || 'Asia/Shanghai';
      const refresh = () =>
        task.attempt(async () => {
          const result = await load();
          setBootstrap(result.data);
        });
      const catalog = Array.isArray(bootstrap.catalog) ? bootstrap.catalog : [];
      return h(
        'main',
        { className: 'tw-page' },
        h(
          'div',
          { className: 'tw-wrap' },
          h(
            'header',
            { className: 'tw-head' },
            h(
              'div',
              null,
              h('div', { className: 'tw-brand' }, t('brand')),
              h('h1', null, t('title')),
              h('p', { className: 'tw-help' }, t('subtitle')),
            ),
            h(
              'div',
              { className: 'tw-actions' },
              h('button', { className: 'tw-btn', onClick: openLedger }, t('openLedger')),
              h(
                'button',
                { className: 'tw-btn', disabled: task.busy, onClick: refresh },
                t('refresh'),
              ),
            ),
          ),
          h(
            'nav',
            { className: 'tw-nav', role: 'tablist', 'aria-label': t('group') },
            GROUPS.map((g) =>
              h(
                'button',
                {
                  key: g,
                  className: 'tw-tab',
                  role: 'tab',
                  'aria-selected': g === group,
                  onClick: () => setGroup(g),
                },
                t(g),
              ),
            ),
          ),
          task.error && h('p', { className: 'tw-notice tw-error', role: 'alert' }, task.error),
          !catalog.length && h('p', { className: 'tw-notice tw-warning' }, t('noCatalog')),
          group === 'conversations'
            ? h(ChatPanel, {
                request,
                t,
                language,
                capabilities: bootstrap.capabilities,
                limits: bootstrap.limits,
              })
            : group === 'files'
              ? h(FilesPanel, {
                  request,
                  t,
                  catalog,
                  language,
                  limits: bootstrap.limits,
                  capabilities: bootstrap.capabilities,
                })
              : group === 'settings'
                ? h(SettingsPanel, {
                    bootstrap,
                    request,
                    t,
                    language,
                    catalog,
                    onSettings: (settings) => {
                      setLanguage(settings.language);
                      setBootstrap((old) => ({ ...old, settings }));
                    },
                  })
                : h(ToolPanel, {
                    key: group,
                    catalog,
                    group,
                    t,
                    language,
                    request,
                    capabilities: bootstrap.capabilities,
                  }),
          h('footer', { className: 'tw-foot' }, t('readOnly'), h('br'), t('noFallback')),
        ),
      );
    }
    return {
      inject: ['slots', 'locale', 'layout'],
      async apply(ctx) {
        const controller = new AbortController();
        ctx.effect(() => () => controller.abort(), 'trading-workbench: abort bootstrap');
        let requestLimits;
        let dictionary;
        const transport = async (options = {}) => {
          if (
            options.body &&
            requestLimits &&
            new Blob([options.body]).size > requestLimits.requestBytes
          )
            throw Error(dictionary.zh.fileTooLarge);
          const signal =
            requestLimits?.requestTimeoutMs &&
            typeof AbortSignal.any === 'function' &&
            typeof AbortSignal.timeout === 'function'
              ? AbortSignal.any([
                  ...(options.signal ? [options.signal] : []),
                  AbortSignal.timeout(requestLimits.requestTimeoutMs),
                ])
              : options.signal;
          let response;
          try {
            response = await fetch(new URL('api/trading-workbench', document.baseURI), {
              credentials: 'same-origin',
              ...options,
              signal,
            });
          } catch (error) {
            if (error.name === 'TimeoutError')
              throw Error(dictionary?.zh.requestTimeout || 'Request timed out');
            throw error;
          }
          let value;
          try {
            value = await response.json();
          } catch (error) {
            if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error;
            throw Error(`HTTP ${response.status}`);
          }
          if (!response.ok || value.ok !== true) {
            const error = Error(value.error?.message || value.error || `HTTP ${response.status}`);
            error.code = value.error?.code;
            throw error;
          }
          return value;
        };
        const load = (signal) => transport({ signal });
        const bootstrap = await load(controller.signal);
        controller.signal.throwIfAborted();
        const copy = bootstrap.data.locales;
        dictionary = copy;
        requestLimits = bootstrap.data.limits;
        if (!copy?.zh || !copy?.en)
          throw Error('Trading workbench locale dictionaries are missing');
        ctx.effect(() => ctx.locale.register(NS, copy), 'trading-workbench: locale');
        const t = ctx.locale.bind(NS);
        ctx.effect(() => {
          const element = document.createElement('style');
          element.dataset.plugin = '@local/trading-workbench';
          element.textContent = styles;
          document.head.appendChild(element);
          return () => element.remove();
        }, 'trading-workbench: styles');
        const request = (operation, args = {}, signal) =>
          transport({
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: json({ operation, args }),
            signal,
          });
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'trading-workbench',
              locale: NS,
              inject: () => ({
                bootstrap: bootstrap.data,
                request,
                load,
                copy,
                openLedger: () => ctx.layout.selectPanel('options-ledger'),
              }),
            },
            Workbench,
          ),
        );
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'trading-workbench',
              order: 4,
              label: () => t('title'),
              locale: NS,
            },
            Icon,
          ),
        );
      },
    };
  },
});
