import { renderTradeCards } from './trades.js';
import { historyScopeRequirements, missingScopes } from './ui-model.js';
/** Native Pi conversation view. Every permission is chosen by the user and checked again by the service. */
export async function renderConversations(host, ui) {
  const {
    S,
    t,
    el,
    replace,
    button,
    notice,
    toast,
    protect,
    op,
    downloadFile,
    form,
    raw,
    toBase64,
  } = ui;
  const has = (name) => S.boot.catalog.some((o) => o.operation === name);
  const fit = (name, args) => {
    const schema = S.boot.catalog.find((o) => o.operation === name)?.inputSchema;
    return Object.fromEntries(
      Object.entries(args).filter(
        ([key, value]) => value !== undefined && (!schema || key in (schema.properties ?? {})),
      ),
    );
  };
  const left = el('section', { class: 'card' });
  const pane = el('section', { class: 'card' });
  const list = el('div', { class: 'chat-history' });
  const search = el('input', {
    'aria-label': t('searchChats'),
    placeholder: t('searchChats'),
    value: '',
  });
  const archived = el('input', { type: 'checkbox' });
  const trashed = el('input', { type: 'checkbox' });
  let current = null;
  let controller = null;
  const searchOp = has('chat.search') ? 'chat.search' : 'chat.list';
  async function refreshList() {
    const response = await op(
      searchOp,
      fit(searchOp, {
        query: search.value,
        includeArchived: archived.checked,
        includeDeleted: trashed.checked,
        limit: 100,
        offset: 0,
      }),
    );
    const rows = Array.isArray(response) ? response : (response.items ?? []);
    if (!list.isConnected) return;
    replace(
      list,
      ...rows.map((row) =>
        button(`${row.pinned ? '★ ' : ''}${row.title}`, () => open(row.id), {
          class: `chat-item ${row.id === S.chatId ? 'active' : ''}`,
        }),
      ),
    );
    for (let i = 0; i < rows.length; i++)
      list.children[i].append(
        el(
          'small',
          {},
          `${rows[i].status ?? ''} · ${new Date(rows[i].updatedAt).toLocaleString()}`,
        ),
      );
    if (!rows.length) list.append(el('p', { class: 'help' }, t('noRows')));
  }
  async function open(id) {
    const chat = await op('chat.get', { id });
    if (!pane.isConnected) return;
    S.chatId = id;
    current = chat;
    drawChat(chat);
    await refreshList();
  }
  async function create() {
    const chat = await op('chat.create', { title: t('untitled') });
    S.chatId = chat.id;
    await open(chat.id);
  }
  left.append(
    el(
      'div',
      { class: 'row' },
      el('h2', {}, t('conversations')),
      button('+', create, { 'aria-label': t('newChat'), class: 'btn small primary' }),
    ),
    search,
    el(
      'div',
      { class: 'checks' },
      el('label', { class: 'check' }, archived, t('includeArchived')),
      has('chat.trash') && el('label', { class: 'check' }, trashed, t('includeTrashed')),
    ),
    button(t('search'), refreshList, { class: 'btn small' }),
    list,
  );
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') protect(refreshList);
  });
  host.append(el('div', { class: 'chat-grid' }, left, pane));
  function askConfirmation(message, action) {
    const area = el('div', { class: 'notice warn' }, el('p', {}, message));
    const yes = button(
      t('confirm'),
      async () => {
        yes.disabled = true;
        try {
          await action();
          area.remove();
        } catch (error) {
          yes.disabled = false;
          area.append(notice(error.message, 'error'));
        }
      },
      { class: 'btn primary' },
    );
    area.append(
      el(
        'div',
        { class: 'actions' },
        yes,
        button(t('cancel'), () => area.remove()),
      ),
    );
    pane.prepend(area);
  }
  function branch(messageIndex, message) {
    const descriptor = S.boot.catalog.find((o) => o.operation === 'chat.fork');
    if (!descriptor) return;
    const initial = fit('chat.fork', {
      id: current.id,
      chatId: current.id,
      revision: current.revision,
      messageIndex,
      index: messageIndex,
      message: message.content,
      content: message.content,
      editedMessage: message.content,
      replacement: message.content,
      newTitle: current.title + ' · branch',
      title: current.title + ' · branch',
    });
    const f = form(descriptor.inputSchema, initial);
    const area = el(
      'div',
      { class: 'card' },
      el('h3', {}, t('fork')),
      el('p', { class: 'help' }, t('forkHelp')),
      f.element,
    );
    area.append(
      button(
        t('fork'),
        async () => {
          const made = await op('chat.fork', f.read());
          await open(made.id ?? made.chat?.id);
        },
        { class: 'btn primary' },
      ),
      button(t('cancel'), () => area.remove()),
    );
    pane.prepend(area);
  }
  function drawChat(chat) {
    current = chat;
    replace(pane);
    const heading = el('div', { class: 'chat-heading' });
    const name = el('input', { 'aria-label': t('title'), value: chat?.title ?? t('untitled') });
    heading.append(name);
    if (chat) {
      const update = async (patch) => {
        await op('chat.update', { id: chat.id, revision: chat.revision, ...patch });
        await open(chat.id);
      };
      heading.append(
        button(t('rename'), () => update({ title: name.value }), { class: 'btn small' }),
        button(t(chat.pinned ? 'unpin' : 'pin'), () => update({ pinned: !chat.pinned }), {
          class: 'btn small',
        }),
        button(
          t(chat.archived ? 'restore' : 'archive'),
          () => update({ archived: !chat.archived }),
          { class: 'btn small' },
        ),
        button(t('export'), async () => downloadFile(await op('chat.export', { id: chat.id })), {
          class: 'btn small',
        }),
      );
      if (has('chat.trash'))
        heading.append(
          button(
            t(chat.deleted ? 'restore' : 'trash'),
            () =>
              askConfirmation(t(chat.deleted ? 'restore' : 'trash'), async () => {
                const operation = chat.deleted ? 'chat.restore' : 'chat.trash';
                await op(operation, fit(operation, { id: chat.id, revision: chat.revision }));
                S.chatId = null;
                drawChat(null);
                await refreshList();
              }),
            { class: 'btn small' },
          ),
        );
      if (has('share.create'))
        heading.append(
          button(
            t('share'),
            () =>
              askConfirmation(t('shareHelp'), async () => {
                const value = await op(
                  'share.create',
                  fit('share.create', {
                    sourceType: 'chat',
                    sourceId: chat.id,
                    expiresInHours: 24,
                  }),
                );
                const block = el(
                  'div',
                  { class: 'notice' },
                  el('p', {}, t('shareHelp')),
                  raw(value),
                );
                if (value.urlPath || value.url || value.path) {
                  const address = new URL(
                    value.urlPath ?? value.url ?? value.path,
                    location.origin,
                  );
                  if (address.origin === location.origin)
                    block.append(
                      el(
                        'a',
                        { href: address.href, target: '_blank', rel: 'noopener noreferrer' },
                        address.href,
                      ),
                    );
                }
                pane.prepend(block);
              }),
            { class: 'btn small' },
          ),
        );
    }
    pane.append(heading);
    if (!S.boot.capabilities.chat?.enabled) pane.append(notice(t('piOff')));
    if (chat?.lastError)
      pane.append(notice(`${chat.lastError.code}: ${chat.lastError.message}`, 'error'));
    if (chat?.status === 'RUNNING') {
      pane.append(
        notice(
          `${chat.status} · ${chat.runExpiresAt ? new Date(chat.runExpiresAt).toLocaleString() : ''}`,
        ),
        button(t('refresh'), () => open(chat.id), { class: 'btn small' }),
      );
      if (has('chat.recover') && Date.now() > chat.runExpiresAt)
        pane.append(
          button(
            t('recover'),
            () =>
              askConfirmation(t('recoverHelp'), async () => {
                await op('chat.recover', { id: chat.id, revision: chat.revision });
                await open(chat.id);
              }),
            { class: 'btn small' },
          ),
        );
    }
    const messages = el('div', { class: 'messages', 'aria-live': 'polite' });
    for (const [index, m] of (chat?.messages ?? []).entries()) {
      const content =
        typeof m.content === 'string'
          ? m.content
          : (Array.isArray(m.content) ? m.content : [])
              .filter((b) => b.type === 'text')
              .map((b) => b.text)
              .join('\n');
      const block = el(
        'article',
        { class: `message ${m.role === 'user' ? 'user' : ''}` },
        el(
          'div',
          { class: 'meta' },
          el('span', {}, t(m.role === 'user' ? 'user' : 'assistant')),
          el('span', {}, m.createdAt ? new Date(m.createdAt).toLocaleString() : ''),
        ),
        el('div', {}, content),
      );
      const actions = el(
        'div',
        { class: 'actions' },
        button(
          t('copy'),
          async () => {
            await navigator.clipboard.writeText(content);
            toast(t('copied'));
          },
          { class: 'btn small ghost' },
        ),
      );
      if (m.role === 'assistant') {
        actions.append(
          button(
            '↑',
            async () => {
              await op('chat.feedback', { id: chat.id, messageIndex: index, rating: 'good' });
              toast(t('saved'));
            },
            { class: 'btn small ghost', 'aria-label': t('feedbackGood') },
          ),
          button(
            '↓',
            async () => {
              await op('chat.feedback', { id: chat.id, messageIndex: index, rating: 'bad' });
              toast(t('saved'));
            },
            { class: 'btn small ghost', 'aria-label': t('feedbackBad') },
          ),
        );
        if ('speechSynthesis' in window)
          actions.append(
            button(
              t('speak'),
              () => {
                speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(content);
                u.lang = S.language === 'en' ? 'en-US' : S.language === 'zh-TW' ? 'zh-TW' : 'zh-CN';
                speechSynthesis.speak(u);
              },
              { class: 'btn small ghost' },
            ),
            button(t('stopSpeech'), () => speechSynthesis.cancel(), { class: 'btn small ghost' }),
          );
      } else if (has('chat.fork'))
        actions.append(
          button(t('fork'), () => branch(index, { ...m, content }), { class: 'btn small ghost' }),
        );
      if (m.attachments?.length)
        block.append(el('p', { class: 'help' }, m.attachments.map((a) => a.name).join(' · ')));
      if (m.blocks) block.append(raw(m.blocks));
      block.append(actions);
      messages.append(block);
    }
    if (!chat?.messages?.length)
      messages.append(
        el(
          'div',
          { class: 'empty' },
          el('strong', {}, t('starter')),
          el('p', { class: 'help' }, t('heroText')),
        ),
      );
    pane.append(messages);
    if (chat && has('trade.list')) protect(() => renderTradeCards(pane, ui, { chatId: chat.id }));
    const composer = el('div', { class: 'composer' });
    const input = el('textarea', {
      'aria-label': t('message'),
      placeholder: t('message'),
      value: S.chatDraft || chat?.draft || '',
      rows: 5,
    });
    const scopes = new Map();
    const checklist = el('div', { class: 'checks' });
    S.chatDraft = '';
    const scopeKeys = {
      broker: 'broker',
      ledger: 'ledgerScope',
      files: 'filesScope',
      portfolio: 'portfolioScope',
      localRead: 'localRead',
      localWrite: 'localWrite',
      shell: 'shell',
      resources: 'resourcesScope',
      trade: 'tradeScope',
    };
    for (const [scope, k] of Object.entries(scopeKeys)) {
      const check = el('input', { type: 'checkbox' });
      scopes.set(scope, check);
      checklist.append(el('label', { class: 'check' }, check, t(k)));
    }
    const required = historyScopeRequirements(chat);
    if (required.length)
      composer.append(
        notice(`${t('historyScope')} ${required.map((k) => t(scopeKeys[k])).join(', ')}`),
      );
    const errors = el('div', {});
    const attachments = el('div', { class: 'attachment-preview' });
    let image = null;
    let busy = false;
    let recognition = null;
    const allowed = () => [
      'market',
      'compute',
      'predict',
      ...[...scopes.entries()].filter(([, checkbox]) => checkbox.checked).map(([scope]) => scope),
    ];
    const send = button(
      t('send'),
      async () => {
        if (busy) return;
        replace(errors);
        try {
          if (!input.value.trim()) return;
          if (image && !scopes.get('files').checked) throw new Error(t('attachmentScope'));
          if (missingScopes(chat, allowed()).length) throw new Error(t('historyScope'));
          busy = true;
          updateState();
          controller = new AbortController();
          if (!chat) {
            chat = await op('chat.create', { title: input.value.trim().slice(0, 60) });
            S.chatId = chat.id;
          }
          const result = await op(
            'chat.send',
            {
              id: chat.id,
              message: input.value,
              allowedScopes: allowed(),
              ...(image ? { attachments: [image] } : {}),
            },
            controller.signal,
          );
          if (pane.isConnected && S.chatId === chat.id) {
            await open(result.id);
            const liveMessages = pane.querySelector('.messages');
            if (liveMessages) liveMessages.scrollTop = liveMessages.scrollHeight;
          } else if (pane.isConnected) await refreshList();
        } catch (error) {
          if (pane.isConnected && (!chat || S.chatId === chat.id)) {
            replace(errors, notice(error.message, 'error'));
            if (chat) {
              const latest = await op('chat.get', { id: chat.id });
              S.chatDraft = input.value;
              chat = latest;
              drawChat(latest);
              pane.prepend(notice(error.message, 'error'));
              await refreshList();
            }
          }
        } finally {
          busy = false;
          controller = null;
          updateState();
        }
      },
      { class: 'btn primary' },
    );
    const stop = button(t('stop'), () => controller?.abort(), { disabled: true });
    function updateState() {
      input.disabled = busy;
      for (const checkbox of scopes.values()) checkbox.disabled = busy;
      imageInput.disabled = busy || !S.boot.capabilities.chat?.images;
      voice.disabled = busy;
      send.disabled =
        busy ||
        !S.boot.capabilities.chat?.enabled ||
        !!chat?.archived ||
        !!chat?.deleted ||
        chat?.status === 'RUNNING' ||
        !input.value.trim() ||
        (!!image && !scopes.get('files').checked) ||
        missingScopes(chat, allowed()).length > 0;
      send.textContent = busy ? t('working') : t('send');
      stop.disabled = !busy;
    }
    input.addEventListener('input', updateState);
    for (const check of scopes.values()) check.addEventListener('change', updateState);
    const imageInput = el('input', {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp',
      'aria-label': t('image'),
      disabled: !S.boot.capabilities.chat?.images,
    });
    imageInput.addEventListener('change', () =>
      protect(async () => {
        const f = imageInput.files?.[0];
        if (!f) return;
        if (f.size > S.boot.limits.imageBytes) throw new Error(t('fileLarge'));
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type))
          throw new Error('PNG/JPEG/WebP required');
        const dataBase64 = await toBase64(f);
        image = { name: f.name, mimeType: f.type, dataBase64 };
        replace(
          attachments,
          el('img', { src: `data:${f.type};base64,${dataBase64}`, alt: f.name }),
          el('span', {}, f.name),
          notice(t('attachmentScope')),
          button(
            t('remove'),
            () => {
              image = null;
              imageInput.value = '';
              replace(attachments);
              updateState();
            },
            { class: 'btn small' },
          ),
        );
        updateState();
      }),
    );
    const voice = button(
      t('voice'),
      () => {
        const Speech = window.SpeechRecognition ?? window.webkitSpeechRecognition;
        if (!Speech) throw new Error(t('voiceUnavailable'));
        if (recognition) {
          recognition.stop();
          return;
        }
        recognition = new Speech();
        recognition.lang =
          S.language === 'en' ? 'en-US' : S.language === 'zh-TW' ? 'zh-TW' : 'zh-CN';
        recognition.interimResults = false;
        recognition.onresult = (event) => {
          input.value +=
            (input.value ? '\n' : '') + [...event.results].map((r) => r[0].transcript).join(' ');
          updateState();
        };
        recognition.onerror = (event) => replace(errors, notice(event.error, 'error'));
        recognition.onend = () => {
          recognition = null;
          voice.textContent = t('voice');
        };
        recognition.start();
        voice.textContent = t('stop');
      },
      { class: 'btn small' },
    );
    composer.append(
      input,
      checklist,
      el('p', { class: 'help' }, t('computerHelp')),
      el(
        'p',
        { class: 'help' },
        t('workspaceLabel') + ': ' + (S.boot.capabilities.computer?.workspace ?? '—'),
      ),
      el('p', { class: 'help' }, t('scopeHelp')),
      el('p', { class: 'help' }, t('nativeHelp')),
      attachments,
      errors,
      el(
        'div',
        { class: 'actions' },
        send,
        stop,
        voice,
        el('label', { class: 'field' }, t('image'), imageInput),
      ),
      el('p', { class: 'help' }, t('voiceHelp')),
    );
    pane.append(composer);
    updateState();
  }
  drawChat(null);
  await refreshList();
  if (S.chatId) await open(S.chatId);
  // New local management operations remain available as typed forms, without hidden privileged calls.
  const extras = S.boot.catalog
    .filter(
      (o) =>
        o.group === 'conversations' &&
        ![
          'chat.create',
          'chat.list',
          'chat.search',
          'chat.get',
          'chat.update',
          'chat.send',
          'chat.export',
          'chat.feedback',
          'chat.recover',
          'chat.trash',
          'chat.restore',
          'chat.fork',
          'share.create',
        ].includes(o.operation),
    )
    .map((o) => o.operation);
  if (extras.length) {
    const section = el('details', {}, el('summary', {}, t('tool')));
    const inside = el('div', {});
    section.append(inside);
    host.append(section);
    ui.operationsPage(inside, 'conversations', extras);
  }
}
