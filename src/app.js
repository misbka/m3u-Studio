'use strict';

(function () {
  const parser = window.M3UParser;
  const { t, setLang, apply: applyI18n } = window.I18N;
  const ALL = '__all__';
  // Must match --row-h in styles.css
  const ROW_H = 60;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // ---------- Helpers ----------
  const uid = () => 'c' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  const escHtml = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  const debounce = (fn, ms) => {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  };

  const groupLabel = (g) => (g === '' ? t('noGroup') : g);
  const stripExt = (name) => String(name || '').replace(/\.(m3u8?|txt)$/i, '');

  function initials(name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    const a = parts[0][0] || '';
    const b = parts.length > 1 ? parts[parts.length - 1][0] || '' : '';
    return (a + b).toUpperCase();
  }

  function shortUrl(url) {
    return String(url || '').replace(/^https?:\/\//i, '');
  }

  function statusClass(status) {
    return status && status.state ? status.state : 'idle';
  }

  function statusLabel(status) {
    return status && status.label ? status.label : '—';
  }

  function bigLogoSvg() {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="sumGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#7b8bff"/><stop offset="100%" stop-color="#22d3ee"/></linearGradient></defs><rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="url(#sumGrad)" opacity="0.16"/><rect x="1.5" y="1.5" width="21" height="21" rx="6.5" fill="none" stroke="url(#sumGrad)" stroke-opacity="0.55"/><path d="M7.2 7.2 L14.6 12 L7.2 16.8 Z" fill="url(#sumGrad)"/><path d="M16.2 8.8h2.4M16.2 12h2.4M16.2 15.2h2.4" stroke="#9aa7c7" stroke-width="1.4" stroke-linecap="round"/></svg>`;
  }

  // ---------- State ----------
  const state = {
    headerLines: ['#EXTM3U'],
    groups: [],
    channels: [],
    activeGroup: ALL,
    search: '',
    selected: new Set(),
    lastSelectedId: null,
    checking: false,
    projectName: '',
    sort: { key: null, dir: 1 },
    settings: { language: 'pt-BR', vlcPath: '' }
  };

  const els = {
    projectName: $('#projectName'),
    btnOpen: $('#btnOpen'),
    btnSave: $('#btnSave'),
    btnImport: $('#btnImport'),
    btnExport: $('#btnExport'),
    btnHeader: $('#btnHeader'),
    btnCheck: $('#btnCheck'),
    btnRename: $('#btnRename'),
    btnClear: $('#btnClear'),
    btnSettings: $('#btnSettings'),
    btnAddGroup: $('#btnAddGroup'),
    btnSortGroups: $('#btnSortGroups'),
    btnAddChannel: $('#btnAddChannel'),
    search: $('#search'),
    sortName: $('#sortName'),
    sortStatus: $('#sortStatus'),
    groupList: $('#groupList'),
    tableWrap: $('#tableWrap'),
    channelList: $('#channelList'),
    details: $('#details'),
    viewTitle: $('#viewTitle'),
    viewCount: $('#viewCount'),
    emptyState: $('#emptyState'),
    statGroups: $('#statGroups'),
    statChannels: $('#statChannels'),
    statSelected: $('#statSelected'),
    statTask: $('#statTask'),
    modalBackdrop: $('#modalBackdrop'),
    modal: $('#modal'),
    loadingOverlay: $('#loadingOverlay'),
    loadingText: $('#loadingText'),
    dropOverlay: $('#dropOverlay'),
    toasts: $('#toasts')
  };

  // ---------- Channel index + view list ----------
  const channelById = new Map();
  let viewList = [];
  let viewIndex = new Map();
  let renderedStart = -1;
  let renderedEnd = -1;
  let lastViewKey = '';
  let scrollRaf = 0;

  function reindexChannels() {
    channelById.clear();
    for (const ch of state.channels) channelById.set(ch.id, ch);
  }

  // ---------- Toasts / overlays ----------
  function toast(message, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    els.toasts.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  const showLoading = (text) => {
    els.loadingText.textContent = text || t('loading');
    els.loadingOverlay.classList.remove('hidden');
  };
  const hideLoading = () => els.loadingOverlay.classList.add('hidden');
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  // ---------- Persistence ----------
  function projectJson(pretty = false) {
    const data = {
      version: 1,
      app: 'm3u-studio',
      savedAt: new Date().toISOString(),
      projectName: state.projectName,
      headerLines: state.headerLines,
      groups: state.groups,
      channels: state.channels
    };
    return pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
  }

  const SAVE_DEBOUNCE_MS = 1500;

  function buildStateJson() {
    return JSON.stringify({
      version: 1,
      savedAt: Date.now(),
      projectName: state.projectName,
      headerLines: state.headerLines,
      groups: state.groups,
      channels: state.channels,
      activeGroup: state.activeGroup,
      settings: state.settings
    });
  }

  const persist = debounce(() => {
    try {
      const json = buildStateJson();
      window.api.saveState(json).catch((err) => console.error('Falha ao salvar estado', err));
    } catch (err) {
      console.error('Falha ao salvar estado', err);
    }
  }, SAVE_DEBOUNCE_MS);

  function flushStateSync() {
    try {
      window.api.saveStateSync(buildStateJson());
    } catch (err) {
      console.error('Falha ao salvar estado', err);
    }
  }

  async function backupProject(silent = false) {
    try {
      const file = await window.api.backupState(projectJson());
      if (!silent) toast(t('backupSaved', { file }), 'info');
      return file;
    } catch (err) {
      console.error('Falha ao criar backup', err);
      return null;
    }
  }

  // ---------- Channel model ----------
  function sanitizeStatus(s) {
    if (!s || typeof s !== 'object') return null;
    if (s.state === 'busy') return null;
    if (!['ok', 'warn', 'fail'].includes(s.state)) return null;
    return { state: s.state, label: String(s.label == null ? '' : s.label) };
  }

  function normalizeChannel(raw) {
    return {
      id: raw && raw.id ? String(raw.id) : uid(),
      name: String(raw && raw.name != null ? raw.name : ''),
      url: String(raw && raw.url != null ? raw.url : ''),
      duration: raw && Number.isFinite(Number(raw.duration)) ? Number(raw.duration) : -1,
      tvgId: String(raw && raw.tvgId != null ? raw.tvgId : ''),
      tvgName: String(raw && raw.tvgName != null ? raw.tvgName : ''),
      tvgLogo: String(raw && raw.tvgLogo != null ? raw.tvgLogo : ''),
      group: String(raw && raw.group != null ? raw.group : ''),
      attrs: Array.isArray(raw && raw.attrs)
        ? raw.attrs.map((a) => ({ key: String(a && a.key != null ? a.key : ''), value: String(a && a.value != null ? a.value : '') }))
        : [],
      extras: Array.isArray(raw && raw.extras) ? raw.extras.map(String) : [],
      status: sanitizeStatus(raw && raw.status)
    };
  }

  const getChannel = (id) => channelById.get(id) || null;

  function singleSelected() {
    if (state.selected.size !== 1) return null;
    const id = state.selected.values().next().value;
    return getChannel(id);
  }

  function ensureGroup(name) {
    if (!state.groups.includes(name)) state.groups.push(name);
  }

  function ensureGroups() {
    for (const ch of state.channels) {
      if (!state.groups.includes(ch.group)) state.groups.push(ch.group);
    }
    if (state.groups.includes('') && !state.channels.some((c) => c.group === '')) {
      state.groups = state.groups.filter((g) => g !== '');
    }
    if (state.activeGroup !== ALL && !state.groups.includes(state.activeGroup)) {
      state.activeGroup = ALL;
    }
  }

  function compareGroupNames(a, b) {
    if (a === '' || b === '') return a === b ? 0 : (a === '' ? 1 : -1);
    return groupLabel(a).localeCompare(groupLabel(b), 'pt-BR', { sensitivity: 'base', numeric: true });
  }

  // The .m3u has no group list: group order is read from the channel order.
  // Cluster channels by state.groups (stable inside each group) so the saved
  // playlist keeps the same group order shown in the sidebar.
  function orderChannelsByGroups() {
    const rank = new Map();
    state.groups.forEach((g, i) => rank.set(g, i));
    const fallback = state.groups.length;
    const sorted = state.channels
      .map((ch, i) => ({ ch, i, r: rank.has(ch.group) ? rank.get(ch.group) : fallback }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.ch);
    state.channels.length = 0;
    for (const ch of sorted) state.channels.push(ch);
    reindexChannels();
  }

  function sortGroupsAZ() {
    state.groups.sort(compareGroupNames);
    orderChannelsByGroups();
    renderGroups();
    renderList();
    persist();
    toast(t('sortedGroups'), 'info');
  }

  function hydrate(data) {
    state.headerLines = Array.isArray(data.headerLines) && data.headerLines.length
      ? data.headerLines.map(String)
      : ['#EXTM3U'];

    const rawGroups = Array.isArray(data.groups) ? data.groups : [];
    state.groups = [];
    for (const g of rawGroups) {
      const name = String(g && typeof g === 'object' ? (g.name != null ? g.name : '') : (g != null ? g : ''));
      if (!state.groups.includes(name)) state.groups.push(name);
    }

    state.channels = Array.isArray(data.channels) ? data.channels.map(normalizeChannel) : [];
    const seen = new Set();
    for (const ch of state.channels) {
      if (!ch.id || seen.has(ch.id)) ch.id = uid();
      seen.add(ch.id);
    }

    state.selected.clear();
    state.lastSelectedId = null;
    state.checking = false;
    state.projectName = typeof data.projectName === 'string' ? data.projectName : '';
    const rawSettings = data.settings && typeof data.settings === 'object' ? data.settings : {};
    state.settings = {
      language: ['pt-BR', 'en', 'es'].includes(rawSettings.language) ? rawSettings.language : state.settings.language,
      vlcPath: typeof rawSettings.vlcPath === 'string' ? rawSettings.vlcPath : state.settings.vlcPath
    };
    state.search = '';
    if (els.search) els.search.value = '';
    lastViewKey = '';
    renderedStart = -1;
    renderedEnd = -1;
    state.sort = { key: null, dir: 1 };

    const savedGroup = typeof data.activeGroup === 'string' ? data.activeGroup : ALL;
    state.activeGroup = savedGroup === ALL || state.groups.includes(savedGroup) ? savedGroup : ALL;

    ensureGroups();
  }

  // ---------- View ----------
  function getViewChannels() {
    const q = state.search.trim().toLowerCase();
    let list = state.channels;
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      list = list.filter((ch) => {
        const hay = `${ch.name} ${ch.group} ${ch.url} ${ch.tvgName} ${ch.tvgId}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
    } else if (state.activeGroup !== ALL) {
      list = list.filter((ch) => ch.group === state.activeGroup);
    }
    return list;
  }

  function isGroupBadgeVisible() {
    return state.search.trim() !== '' || state.activeGroup === ALL;
  }

  function updateTitle() {
    const name = state.projectName || t('newPlaylist');
    els.projectName.textContent = `${name} · ${t('channelsCount', { n: state.channels.length })}`;
    document.title = `${name} — M3U Studio`;
  }

  function updateCounts() {
    els.statGroups.textContent = t('groupsCount', { n: state.groups.length });
    els.statChannels.textContent = t('channelsCount', { n: state.channels.length });
    els.statSelected.textContent = t('selectedCount', { n: state.selected.size });
    els.btnCheck.disabled = state.checking;
    if (!state.checking) els.statTask.textContent = t('ready');
    updateTitle();
  }

  function renderGroups() {
    const counts = new Map();
    for (const ch of state.channels) counts.set(ch.group, (counts.get(ch.group) || 0) + 1);

    const items = [];
    const allActive = state.activeGroup === ALL;
    items.push(`<li class="group-item ${allActive ? 'active' : ''}" data-group="${ALL}" title="${escHtml(t('allChannels'))}">
      <span class="group-ico">▦</span>
      <span class="group-name">${escHtml(t('allChannels'))}</span>
      <span class="group-count">${state.channels.length}</span>
    </li>`);

    for (const g of state.groups) {
      const active = state.activeGroup === g;
      const count = counts.get(g) || 0;
      items.push(`<li class="group-item ${active ? 'active' : ''}" data-group="${escHtml(g)}" draggable="true" title="${escHtml(groupLabel(g))}">
        <span class="drag-dots" title="Arrastar">⋮⋮</span>
        <span class="group-name">${escHtml(groupLabel(g))}</span>
        <span class="group-count">${count}</span>
        <span class="group-actions">
          <button class="mini-btn" data-action="rename-group" title="${escHtml(t('renameGroup'))}">✎</button>
          <button class="mini-btn danger" data-action="delete-group" title="${escHtml(t('deleteGroup'))}">✕</button>
        </span>
      </li>`);
    }
    els.groupList.innerHTML = items.join('');
  }

  function rowHtml(ch, showGroup, index) {
    const selected = state.selected.has(ch.id);
    const letter = escHtml(initials(ch.name));
    const logo = ch.tvgLogo
      ? `<div class="ch-logo-wrap" data-letter="${letter}"><img src="${escHtml(ch.tvgLogo)}" alt="" loading="lazy" decoding="async"></div>`
      : `<div class="ch-logo-wrap no-img" data-letter="${letter}"></div>`;
    const name = ch.name || t('noName');
    const url = ch.url || t('noUrl');
    return `<div class="ch-row ${selected ? 'selected' : ''}" data-id="${ch.id}" data-index="${index}" draggable="true" style="top:${index * ROW_H}px">
      <input type="checkbox" ${selected ? 'checked' : ''} tabindex="-1" aria-label="${escHtml(t('titleSelectChannel'))}">
      ${logo}
      <div class="ch-main">
        <div class="ch-name" title="${escHtml(name)}">${escHtml(name)}</div>
        <div class="ch-url" title="${escHtml(url)}">${escHtml(url)}</div>
      </div>
      ${showGroup ? `<span class="ch-group" title="${escHtml(groupLabel(ch.group))}">${escHtml(groupLabel(ch.group))}</span>` : ''}
      <span class="status-badge ${statusClass(ch.status)}">${escHtml(statusLabel(ch.status))}</span>
    </div>`;
  }

  function renderEmptyState(q) {
    let html;
    if (q) {
      html = `<div class="empty-icon">${bigLogoSvg()}</div>
        <h3>${escHtml(t('noResults'))}</h3>
        <p>${t('noResultsDesc', { q: escHtml(q) })}</p>`;
    } else if (!state.channels.length) {
      html = `<div class="empty-icon">${bigLogoSvg()}</div>
        <h3>${escHtml(t('startTitle'))}</h3>
        <p>${escHtml(t('startDesc'))}</p>
        <div class="empty-actions">
          <button class="btn btn-primary" data-action="open">${escHtml(t('openPlaylist'))}</button>
          <button class="btn" data-action="sample">${escHtml(t('loadSample'))}</button>
        </div>`;
    } else {
      html = `<div class="empty-icon">${bigLogoSvg()}</div>
        <h3>${escHtml(t('emptyGroupTitle'))}</h3>
        <p>${escHtml(t('emptyGroupDesc'))}</p>`;
    }
    els.emptyState.innerHTML = html;
  }

  function renderList() {
    const q = state.search.trim();
    const list = getViewChannels();

    viewList = list;
    viewIndex = new Map();
    for (let i = 0; i < list.length; i++) viewIndex.set(list[i].id, i);

    if (q) els.viewTitle.textContent = t('searchResults');
    else if (state.activeGroup === ALL) els.viewTitle.textContent = t('allChannels');
    else els.viewTitle.textContent = groupLabel(state.activeGroup);

    els.viewCount.textContent = String(list.length);

    const viewKey = q + '|' + state.activeGroup;
    if (viewKey !== lastViewKey) {
      lastViewKey = viewKey;
      els.tableWrap.scrollTop = 0;
    }

    if (!list.length) {
      els.channelList.innerHTML = '';
      els.channelList.style.height = '0px';
      renderedStart = -1;
      renderedEnd = -1;
      renderEmptyState(q);
      els.emptyState.classList.remove('hidden');
      return;
    }

    els.emptyState.classList.add('hidden');
    els.channelList.style.height = (list.length * ROW_H) + 'px';
    renderWindow(true);
  }

  // Virtual list: only the rows near the viewport exist in the DOM.
  function renderWindow(force = false) {
    const total = viewList.length;
    if (!total) return;
    const wrap = els.tableWrap;
    const viewportH = wrap.clientHeight || 600;
    const start = Math.max(0, Math.floor(wrap.scrollTop / ROW_H) - 6);
    const end = Math.min(total, start + Math.ceil(viewportH / ROW_H) + 12);
    if (!force && start === renderedStart && end === renderedEnd) return;
    renderedStart = start;
    renderedEnd = end;
    const showGroup = isGroupBadgeVisible();
    const parts = [];
    for (let i = start; i < end; i++) parts.push(rowHtml(viewList[i], showGroup, i));
    els.channelList.innerHTML = parts.join('');
  }

  function summaryHtml() {
    const total = state.channels.length;
    let ok = 0, bad = 0;
    for (const ch of state.channels) {
      if (!ch.status) continue;
      if (ch.status.state === 'ok') ok++;
      else if (ch.status.state === 'fail' || ch.status.state === 'warn') bad++;
    }
    return `
    <div class="details-head"><div class="details-title">${escHtml(t('summary'))}</div></div>
    <div class="summary-card">
      <div class="summary-logo">${bigLogoSvg()}</div>
      <div class="summary-name">${escHtml(state.projectName || t('newPlaylist'))}</div>
      <div class="summary-sub">${escHtml(total ? t('playlistLoaded') : t('noPlaylist'))}</div>
    </div>
    <div class="stat-grid">
      <div class="stat-box"><span class="stat-num">${total}</span><span class="stat-lbl">${escHtml(t('channels'))}</span></div>
      <div class="stat-box"><span class="stat-num">${state.groups.length}</span><span class="stat-lbl">${escHtml(t('groups'))}</span></div>
      <div class="stat-box ok"><span class="stat-num">${ok}</span><span class="stat-lbl">OK</span></div>
      <div class="stat-box bad"><span class="stat-num">${bad}</span><span class="stat-lbl">${escHtml(t('withProblem'))}</span></div>
    </div>
    <div class="hint-card">
      <h4>${escHtml(t('header'))}</h4>
      <pre class="header-preview">${escHtml(state.headerLines.join('\n'))}</pre>
      <div class="details-actions"><button class="btn btn-sm" data-action="header">${escHtml(t('editHeader'))}</button></div>
    </div>
    <div class="hint-card">
      <h4>${escHtml(t('tips'))}</h4>
      <ul>
        <li>${escHtml(t('tip1'))}</li>
        <li>${escHtml(t('tip2'))}</li>
        <li>${escHtml(t('tip3'))}</li>
        <li>${escHtml(t('tip4'))}</li>
        <li>${escHtml(t('tip5'))}</li>
      </ul>
    </div>
    <div class="details-actions">
      <button class="btn btn-primary" data-action="open">${escHtml(t('openPlaylist'))}</button>
      ${total === 0 ? `<button class="btn" data-action="sample">${escHtml(t('loadSample'))}</button>` : ''}
    </div>`;
  }

  function channelFormHtml(ch) {
    const groupOptions = state.groups
      .map((g) => `<option value="${escHtml(g === '' ? t('noGroup') : g)}"></option>`)
      .join('');
    const letter = escHtml(initials(ch.name));
    const logoImg = ch.tvgLogo ? `<img data-logo-img src="${escHtml(ch.tvgLogo)}" alt="">` : '';
    const attrs = ch.attrs.map((a, i) => `
      <div class="attr-row">
        <input class="input-sm" data-attr-index="${i}" data-attr-part="key" value="${escHtml(a.key)}" placeholder="${escHtml(t('key'))}" spellcheck="false">
        <input class="input-sm" data-attr-index="${i}" data-attr-part="value" value="${escHtml(a.value)}" placeholder="${escHtml(t('value'))}" spellcheck="false">
        <button class="icon-btn danger" data-action="remove-attr" data-index="${i}" title="${escHtml(t('removeAttr'))}">✕</button>
      </div>`).join('');

    return `
    <div class="details-head">
      <div class="details-title">${escHtml(t('channel'))}</div>
      <span class="status-badge ${statusClass(ch.status)}" data-status-badge>${escHtml(statusLabel(ch.status))}</span>
    </div>
    <div class="logo-row">
      <div class="logo-preview ${ch.tvgLogo ? '' : 'no-img'}" data-letter="${letter}">${logoImg}</div>
      <div class="logo-meta">
        <div class="logo-name">${escHtml(ch.name || t('noName'))}</div>
        <div class="logo-sub">${ch.url ? escHtml(shortUrl(ch.url)) : escHtml(t('noUrl'))}</div>
      </div>
    </div>
    <div class="form-grid">
      <label class="field span-2"><span>${escHtml(t('name'))}</span>
        <input data-field="name" value="${escHtml(ch.name)}" placeholder="${escHtml(t('namePlaceholder'))}" spellcheck="false">
      </label>
      <label class="field span-2"><span>${escHtml(t('group'))}</span>
        <input data-field="group" list="groupOptions" value="${escHtml(ch.group)}" placeholder="${escHtml(t('noGroup'))}" spellcheck="false">
        <datalist id="groupOptions">${groupOptions}</datalist>
      </label>
      <label class="field span-2"><span>${escHtml(t('urlStream'))}</span>
        <div class="input-with-actions">
          <input data-field="url" value="${escHtml(ch.url)}" placeholder="http://..." spellcheck="false">
          <button class="icon-btn" data-action="copy-url" title="${escHtml(t('copyUrl'))}">⧉</button>
          <button class="icon-btn" data-action="open-url" title="${escHtml(t('openInBrowser'))}">↗</button>
        </div>
      </label>
      <label class="field"><span>tvg-id</span><input data-field="tvgId" value="${escHtml(ch.tvgId)}" spellcheck="false"></label>
      <label class="field"><span>tvg-name</span><input data-field="tvgName" value="${escHtml(ch.tvgName)}" spellcheck="false"></label>
      <label class="field span-2"><span>tvg-logo</span>
        <div class="input-with-actions">
          <input data-field="tvgLogo" value="${escHtml(ch.tvgLogo)}" placeholder="https://.../logo.png" spellcheck="false">
          <button class="icon-btn" data-action="search-logo" title="${escHtml(t('searchLogo'))}" aria-label="${escHtml(t('searchLogo'))}">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M15 15l4.5 4.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>
          </button>
        </div>
      </label>
      <label class="field"><span>${escHtml(t('duration'))}</span><input data-field="duration" type="number" step="any" value="${Number.isFinite(ch.duration) ? ch.duration : -1}"></label>
    </div>
    <div class="section">
      <div class="section-head">
        <span>${escHtml(t('extraAttrs'))}</span>
        <button class="btn btn-sm btn-ghost" data-action="add-attr">${escHtml(t('add'))}</button>
      </div>
      ${attrs || `<div class="muted-note">${escHtml(t('noAttrs'))}</div>`}
    </div>
    ${ch.extras.length ? `<details class="extras-block"><summary>${escHtml(t('extraLines', { n: ch.extras.length }))}</summary><textarea data-field="extras" rows="${Math.min(6, ch.extras.length + 1)}" spellcheck="false">${escHtml(ch.extras.join('\n'))}</textarea></details>` : ''}
    <div class="details-actions">
      <button class="btn btn-sm" data-action="check-one">${escHtml(t('check'))}</button>
      <button class="btn btn-sm" data-action="duplicate">${escHtml(t('duplicate'))}</button>
      <span class="spacer"></span>
      <button class="btn btn-sm btn-danger-ghost" data-action="delete-one">${escHtml(t('delete'))}</button>
    </div>`;
  }

  function multiHtml(ids) {
    const options = state.groups
      .map((g) => `<option value="${escHtml(g)}">${escHtml(groupLabel(g))}</option>`)
      .join('');
    return `
    <div class="details-head"><div class="details-title">${escHtml(t('multiTitle', { n: ids.length }))}</div></div>
    <div class="section">
      <div class="section-head"><span>${escHtml(t('moveToGroup'))}</span></div>
      <div class="move-row">
        <select id="moveGroupSelect">${options || `<option value="">${escHtml(t('noGroup'))}</option>`}</select>
        <button class="btn btn-sm" data-action="move-group">${escHtml(t('move'))}</button>
      </div>
    </div>
    <div class="multi-actions">
      <button class="btn" data-action="bulk-rename">${escHtml(t('bulkRename'))}</button>
      <button class="btn" data-action="check-selected">${escHtml(t('checkSelected'))}</button>
      <button class="btn btn-danger-ghost" data-action="delete-selected">${escHtml(t('deleteSelected'))}</button>
    </div>
    <div class="hint-card">
      <h4>${escHtml(t('multiHintTitle'))}</h4>
      <p>${escHtml(t('multiHint'))}</p>
    </div>`;
  }

  function renderDetails() {
    const ids = Array.from(state.selected).filter((id) => getChannel(id));
    if (ids.length === 0) {
      els.details.innerHTML = summaryHtml();
      return;
    }
    if (ids.length === 1) {
      els.details.innerHTML = channelFormHtml(getChannel(ids[0]));
      return;
    }
    els.details.innerHTML = multiHtml(ids);
  }

  function renderAll() {
    ensureGroups();
    reindexChannels();
    renderGroups();
    renderList();
    renderDetails();
    updateCounts();
  }

  function updateStatusbarNow() {
    if (!state.checking) els.statTask.textContent = t('ready');
    updateTitle();
  }

  // ---------- Row partial updates ----------
  function updateRow(ch) {
    const index = viewIndex.get(ch.id);
    if (index === undefined) return;
    if (index < renderedStart || index >= renderedEnd) return;
    const row = els.channelList.querySelector(`.ch-row[data-id="${ch.id}"]`);
    if (!row) return;
    row.outerHTML = rowHtml(ch, isGroupBadgeVisible(), index);
  }

  function syncDetailsMeta(ch) {
    const nameEl = els.details.querySelector('.logo-name');
    if (nameEl) nameEl.textContent = ch.name || t('noName');
    const subEl = els.details.querySelector('.logo-sub');
    if (subEl) subEl.textContent = ch.url ? shortUrl(ch.url) : t('noUrl');
    const prev = els.details.querySelector('.logo-preview');
    if (prev) prev.dataset.letter = initials(ch.name);
  }

  function setDetailsStatusBadge(ch) {
    const el = els.details.querySelector('[data-status-badge]');
    if (!el) return;
    el.className = 'status-badge ' + statusClass(ch.status);
    el.textContent = statusLabel(ch.status);
  }

  function refreshLogoPreview(ch) {
    const wrap = els.details.querySelector('.logo-preview');
    if (!wrap) return;
    wrap.dataset.letter = initials(ch.name);
    wrap.classList.toggle('no-img', !ch.tvgLogo);
    if (ch.tvgLogo) {
      let img = wrap.querySelector('img');
      if (!img) {
        img = document.createElement('img');
        img.dataset.logoImg = '';
        img.alt = '';
        wrap.prepend(img);
      }
      img.src = ch.tvgLogo;
    } else {
      const img = wrap.querySelector('img');
      if (img) img.remove();
    }
  }

  function syncRowSelection() {
    $$('.ch-row', els.channelList).forEach((row) => {
      const on = state.selected.has(row.dataset.id);
      row.classList.toggle('selected', on);
      const cb = row.querySelector('input[type="checkbox"]');
      if (cb) cb.checked = on;
    });
  }

  function selectRange(fromId, toId) {
    const a = viewIndex.get(fromId);
    const b = viewIndex.get(toId);
    if (a === undefined || b === undefined) {
      state.selected.add(toId);
      return;
    }
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    for (let i = lo; i <= hi; i++) state.selected.add(viewList[i].id);
  }

  // ---------- Modal ----------
  function openModal({ title, bodyHtml, actions = [], onMount }) {
    return new Promise((resolve) => {
      els.modal.innerHTML = `
        <div class="modal-head">
          <h3>${escHtml(title)}</h3>
          <button class="icon-btn" data-modal-close title="${escHtml(t('close'))}">✕</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.className || ''}" data-action-index="${i}">${escHtml(a.label)}</button>`).join('')}</div>`;
      els.modalBackdrop.classList.remove('hidden');

      let closed = false;
      const close = (value) => {
        if (closed) return;
        closed = true;
        els.modalBackdrop.classList.add('hidden');
        els.modal.innerHTML = '';
        document.removeEventListener('keydown', onKey);
        resolve(value);
      };
      els.modal._close = close;

      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close(null);
        }
      };
      document.addEventListener('keydown', onKey);

      els.modal.querySelector('[data-modal-close]').addEventListener('click', () => close(null));
      els.modal.querySelectorAll('[data-action-index]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const a = actions[Number(btn.dataset.actionIndex)];
          if (a.onClick) a.onClick(els.modal, close);
          else close(a.value !== undefined ? a.value : a.label);
        });
      });
      els.modalBackdrop.onclick = (e) => {
        if (e.target === els.modalBackdrop) close(null);
      };

      if (onMount) onMount(els.modal);
    });
  }

  function openConfirm({ title, message, buttons }) {
    return openModal({ title, bodyHtml: `<p class="modal-note">${message}</p>`, actions: buttons });
  }

  function openPrompt(opts) {
    const submit = (root, close) => {
      const input = root.querySelector('#promptInput');
      const err = root.querySelector('#promptError');
      const value = input.value.trim();
      if (opts.validate) {
        const msg = opts.validate(value);
        if (msg) {
          err.textContent = msg;
          err.classList.remove('hidden');
          input.focus();
          input.select();
          return;
        }
      }
      close(value);
    };
    return openModal({
      title: opts.title,
      bodyHtml: `<label class="field span-2"><span>${escHtml(opts.label)}</span><input id="promptInput" value="${escHtml(opts.value || '')}" placeholder="${escHtml(opts.placeholder || '')}" autocomplete="off"></label><div class="field-error hidden" id="promptError"></div>`,
      actions: [
        { label: t('cancel'), className: 'btn-ghost', value: null },
        { label: opts.confirmLabel || t('save'), className: 'btn-primary', onClick: (root, close) => submit(root, close) }
      ],
      onMount(root) {
        const input = root.querySelector('#promptInput');
        input.focus();
        input.select();
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit(root, root._close);
          }
        });
      }
    });
  }

  // ---------- Open / save playlists ----------
  async function processLoadedPlaylists(files) {
    const valid = files.filter((f) => f && typeof f.content === 'string');
    if (!valid.length) {
      toast(t('errReadFiles'), 'error');
      return;
    }

    showLoading(t('analyzing'));
    await nextFrame();

    const parsed = [];
    let invalid = 0;
    for (const f of valid) {
      try {
        const p = parser.parse(f.content);
        if (!p.channels.length) {
          invalid++;
          continue;
        }
        parsed.push({ name: f.name, header: p.header, groups: p.groups, channels: p.channels });
      } catch (err) {
        invalid++;
      }
    }

    hideLoading();

    if (!parsed.length) {
      toast(t('emptyInvalid'), 'error');
      return;
    }

    const incoming = parsed.reduce((n, p) => n + p.channels.length, 0);
    let mode = 'replace';
    if (state.channels.length > 0) {
      const choice = await openModal({
        title: t('openPlaylistTitle'),
        bodyHtml: `<p class="modal-note">${t('openPlaylistNote', { current: state.channels.length, incoming })}</p>`,
        actions: [
          { label: t('cancel'), className: 'btn-ghost', value: null },
          { label: t('merge'), value: 'merge' },
          { label: t('replace'), className: 'btn-primary', value: 'replace' }
        ]
      });
      if (!choice) return;
      mode = choice;
    }

    applyParsed(parsed, valid, mode);
    if (invalid) toast(t('ignoredInvalid', { n: invalid }), 'info');
    toast(mode === 'replace' ? t('playlistOpened', { n: incoming }) : t('playlistMerged', { n: incoming }), 'success');
  }

  function applyParsed(parsedList, files, mode) {
    if (mode === 'replace') {
      state.headerLines = parsedList[0].header && parsedList[0].header.length
        ? parsedList[0].header.slice()
        : ['#EXTM3U'];
      state.groups = [];
      state.channels = [];
      state.selected.clear();
      state.lastSelectedId = null;
      state.activeGroup = ALL;
      state.search = '';
      els.search.value = '';
      lastViewKey = '';
      renderedStart = -1;
      renderedEnd = -1;
      els.tableWrap.scrollTop = 0;
      state.projectName = files && files[0] ? stripExt(files[0].name) : '';
      if (!state.projectName || /^m3u8?$/i.test(state.projectName)) state.projectName = t('defaultPlaylistName');
    } else if (state.headerLines.length <= 1 && parsedList[0].header && parsedList[0].header.length > 1) {
      state.headerLines = parsedList[0].header.slice();
    }

    for (const p of parsedList) {
      for (const g of p.groups) ensureGroup(g);
      for (const c of p.channels) state.channels.push(normalizeChannel({ ...c, id: uid() }));
    }
    state.sort = { key: null, dir: 1 };
    ensureGroups();
    renderAll();
    updateStatusbarNow();
    persist();
  }

  async function openPlaylistFlow() {
    try {
      const files = await window.api.openPlaylists();
      if (!files || !files.length) return;
      const failed = files.filter((f) => f.error);
      if (failed.length) toast(t('filesNotRead', { n: failed.length }), 'error');
      const ok = files.filter((f) => !f.error);
      if (ok.length) await processLoadedPlaylists(ok);
    } catch (err) {
      console.error(err);
      toast(t('errOpenPlaylist'), 'error');
    }
  }

  async function handleDroppedFiles(files) {
    const out = [];
    let ignored = 0;
    for (const f of files) {
      try {
        if (f.size > 300 * 1024 * 1024) {
          ignored++;
          continue;
        }
        if (f.size > 100 * 1024 * 1024) {
          const ok = await openConfirm({
            title: t('bigFileTitle'),
            message: t('bigFileMsg', { name: escHtml(f.name), size: (f.size / 1048576).toFixed(0) }),
            buttons: [
              { label: t('skip'), className: 'btn-ghost', value: null },
              { label: t('open'), className: 'btn-primary', value: 'open' }
            ]
          });
          if (ok !== 'open') {
            ignored++;
            continue;
          }
        }
        out.push({ name: f.name, size: f.size, content: await f.text() });
      } catch (err) {
        ignored++;
      }
    }
    if (ignored) toast(t('filesIgnored', { n: ignored }), 'info');
    if (out.length) await processLoadedPlaylists(out);
  }

  async function savePlaylist() {
    if (!state.channels.length) {
      toast(t('nothingToSave'), 'info');
      return;
    }
    const content = parser.serialize({ headerLines: state.headerLines, channels: state.channels });
    try {
      const res = await window.api.savePlaylist((state.projectName || 'playlist') + '.m3u', content);
      if (!res) return;
      if (res.error) {
        toast(t('errSavePrefix', { error: res.error }), 'error');
        return;
      }
      state.projectName = res.name.replace(/\.m3u8?$/i, '');
      updateTitle();
      renderDetails();
      persist();
      toast(t('playlistSaved', { path: res.path }), 'success');
    } catch (err) {
      console.error(err);
      toast(t('errSavePlaylist'), 'error');
    }
  }

  // ---------- Project import / export ----------
  async function exportProjectFlow() {
    try {
      const res = await window.api.saveProject((state.projectName || 'projeto-m3u') + '.m3uproj.json', projectJson(true));
      if (!res) return;
      if (res.error) {
        toast(t('errExportPrefix', { error: res.error }), 'error');
        return;
      }
      toast(t('projectExported', { name: res.name }), 'success');
    } catch (err) {
      console.error(err);
      toast(t('errExportProject'), 'error');
    }
  }

  async function importProjectFlow() {
    try {
      const res = await window.api.openProject();
      if (!res) return;
      if (res.error) {
        toast(t('errReadFilePrefix', { error: res.error }), 'error');
        return;
      }
      let data;
      try {
        data = JSON.parse(res.content);
      } catch {
        toast(t('invalidProject'), 'error');
        return;
      }
      if (!data || !Array.isArray(data.channels)) {
        toast(t('invalidProject'), 'error');
        return;
      }
      if (state.channels.length) await backupProject(true);
      hydrate(data);
      renderAll();
      updateStatusbarNow();
      persist();
      toast(t('projectImported', { n: state.channels.length }), 'success');
    } catch (err) {
      console.error(err);
      toast(t('errImportProject'), 'error');
    }
  }

  // ---------- Groups ----------
  async function addGroupFlow() {
    const name = await openPrompt({
      title: t('newGroup'),
      label: t('groupName'),
      placeholder: t('groupPlaceholder'),
      confirmLabel: t('create'),
      validate: (v) => {
        if (!v) return t('errEmptyName');
        if (v === t('noGroup')) return t('errReservedName');
        if (state.groups.includes(v)) return t('errGroupExists');
        return '';
      }
    });
    if (!name) return;
    ensureGroup(name);
    state.activeGroup = name;
    renderAll();
    persist();
  }

  async function renameGroupFlow(oldName) {
    const name = await openPrompt({
      title: t('renameGroup'),
      label: t('groupName'),
      value: groupLabel(oldName),
      confirmLabel: t('rename'),
      validate: (v) => {
        if (!v) return t('errEmptyName');
        if (oldName !== '' && v === t('noGroup')) return t('errReservedName');
        if (v !== oldName && v !== groupLabel(oldName) && state.groups.includes(v)) return t('errGroupExists');
        return '';
      }
    });
    if (name == null) return;
    if (name === groupLabel(oldName)) return;
    const idx = state.groups.indexOf(oldName);
    if (idx === -1) return;
    state.groups[idx] = name;
    for (const ch of state.channels) {
      if (ch.group === oldName) ch.group = name;
    }
    if (state.activeGroup === oldName) state.activeGroup = name;
    renderAll();
    persist();
  }

  async function deleteGroupFlow(groupName) {
    const count = state.channels.filter((c) => c.group === groupName).length;
    const label = groupLabel(groupName);
    let choice;

    if (groupName === '' || count === 0) {
      const message = count === 0
        ? t('deleteGroupEmptyMsg', { label: escHtml(label) })
        : t('deleteGroupNoGroupMsg', { label: escHtml(label), n: count });
      choice = await openConfirm({
        title: t('deleteGroup'),
        message,
        buttons: [
          { label: t('cancel'), className: 'btn-ghost', value: null },
          { label: count === 0 ? t('delete') : t('deleteChannelsBtn'), className: 'btn-danger', value: 'delete' }
        ]
      });
    } else {
      choice = await openConfirm({
        title: t('deleteGroup'),
        message: t('deleteGroupMsg', { label: escHtml(label), n: count }),
        buttons: [
          { label: t('cancel'), className: 'btn-ghost', value: null },
          { label: t('moveToNoGroup'), value: 'move' },
          { label: t('deleteGroupAndChannels'), className: 'btn-danger', value: 'delete' }
        ]
      });
    }
    if (!choice) return;

    if (choice === 'move') {
      for (const ch of state.channels) {
        if (ch.group === groupName) ch.group = '';
      }
      ensureGroup('');
      state.groups = state.groups.filter((g) => g !== groupName);
    } else {
      if (count > 0) await backupProject(true);
      const removed = new Set(state.channels.filter((c) => c.group === groupName).map((c) => c.id));
      state.channels = state.channels.filter((c) => c.group !== groupName);
      for (const id of removed) state.selected.delete(id);
      state.groups = state.groups.filter((g) => g !== groupName);
    }
    if (state.activeGroup === groupName) state.activeGroup = ALL;
    ensureGroups();
    renderAll();
    persist();
  }

  function moveChannelsToGroup(ids, groupName) {
    let moved = 0;
    for (const id of ids) {
      const ch = getChannel(id);
      if (ch && ch.group !== groupName) {
        ch.group = groupName;
        moved++;
      }
    }
    if (!moved) return;
    ensureGroup(groupName);
    if (state.activeGroup !== ALL && state.activeGroup !== groupName) {
      // keep the current group view
    }
    renderAll();
    persist();
    toast(t('movedToGroup', { n: moved, group: groupLabel(groupName) }), 'success');
  }

  function moveSelectedToGroup(groupName) {
    const ids = Array.from(state.selected).filter((id) => getChannel(id));
    if (!ids.length) return;
    if (!state.groups.includes(groupName)) {
      // selecting a group that no longer exists
      renderDetails();
      return;
    }
    const movedIds = ids.filter((id) => { const ch = getChannel(id); return ch && ch.group !== groupName; });
    if (!movedIds.length) {
      toast(t('alreadyInGroup'), 'info');
      return;
    }
    moveChannelsToGroup(movedIds, groupName);
  }

  // ---------- Channels ----------
  function addChannelFlow() {
    const group = state.activeGroup === ALL ? '' : state.activeGroup;
    const ch = normalizeChannel({ id: uid(), name: t('newChannel'), url: '', duration: -1, group });
    state.channels.push(ch);
    ensureGroup(group);
    if (state.search.trim()) {
      state.search = '';
      els.search.value = '';
    }
    state.selected.clear();
    state.selected.add(ch.id);
    state.lastSelectedId = ch.id;
    renderAll();
    persist();
    const input = els.details.querySelector('[data-field="name"]');
    if (input) {
      input.focus();
      input.select();
    }
  }

  function duplicateChannel(ch) {
    const copy = normalizeChannel({
      id: uid(),
      name: (ch.name || t('channel')) + t('copySuffix'),
      url: ch.url,
      duration: ch.duration,
      tvgId: ch.tvgId,
      tvgName: ch.tvgName,
      tvgLogo: ch.tvgLogo,
      group: ch.group,
      attrs: ch.attrs.map((a) => ({ key: a.key, value: a.value })),
      extras: ch.extras.slice(),
      status: null
    });
    const idx = state.channels.indexOf(ch);
    state.channels.splice(idx >= 0 ? idx + 1 : state.channels.length, 0, copy);
    ensureGroup(copy.group);
    state.selected.clear();
    state.selected.add(copy.id);
    state.lastSelectedId = copy.id;
    renderAll();
    persist();
    toast(t('channelDuplicated'), 'success');
  }

  function removeChannels(ids) {
    const set = new Set(ids);
    state.channels = state.channels.filter((c) => !set.has(c.id));
    for (const id of ids) state.selected.delete(id);
    state.lastSelectedId = null;
    ensureGroups();
    renderAll();
    persist();
  }

  async function deleteSelectedFlow() {
    const ids = Array.from(state.selected).filter((id) => getChannel(id));
    if (!ids.length) return;
    const choice = await openConfirm({
      title: t('deleteChannelsTitle'),
      message: t('deleteChannelsMsg', { n: ids.length }),
      buttons: [
        { label: t('cancel'), className: 'btn-ghost', value: null },
        { label: t('delete'), className: 'btn-danger', value: 'delete' }
      ]
    });
    if (choice !== 'delete') return;
    removeChannels(ids);
    toast(t('channelsDeleted', { n: ids.length }), 'success');
  }

  // ---------- Stream check ----------
  function applyCheckResult(ch, res) {
    if (!res) {
      ch.status = { state: 'fail', label: t('statusError') };
    } else if (res.status === 'Bad URL') {
      ch.status = { state: 'fail', label: t('statusBadUrl') };
    } else if (!res.code) {
      ch.status = res.status === 'Timeout'
        ? { state: 'warn', label: t('statusTimeout') }
        : { state: 'fail', label: t('statusError') };
    } else if (res.code >= 200 && res.code < 400) {
      ch.status = { state: 'ok', label: String(res.code) };
    } else if (res.code === 401 || res.code === 403) {
      ch.status = { state: 'warn', label: String(res.code) };
    } else {
      ch.status = { state: 'fail', label: String(res.code) };
    }
  }

  async function checkChannels(list) {
    if (state.checking) {
      toast(t('checkRunning'), 'info');
      return;
    }
    list = list.filter(Boolean);
    if (!list.length) {
      toast(t('nothingToCheck'), 'info');
      return;
    }

    const aliveIds = new Set(state.channels.map((c) => c.id));
    state.checking = true;
    els.btnCheck.disabled = true;
    for (const ch of list) ch.status = { state: 'busy', label: t('statusQueued') };
    renderList();
    if (state.selected.size === 1) renderDetails();

    let idx = 0;
    let done = 0;
    let ok = 0;
    let fail = 0;
    els.statTask.textContent = t('checkingProgress', { done: 0, total: list.length });

    const refreshSelectedDetails = (ch) => {
      if (state.selected.size === 1 && state.selected.has(ch.id)) setDetailsStatusBadge(ch);
    };

    const worker = async () => {
      while (idx < list.length) {
        const ch = list[idx++];
        if (!aliveIds.has(ch.id)) {
          done++;
          continue;
        }
        if (!ch.url || !ch.url.trim()) {
          ch.status = { state: 'fail', label: t('statusNoUrl') };
        } else if (!/^https?:\/\//i.test(ch.url.trim())) {
          ch.status = { state: 'fail', label: t('statusBadUrl') };
        } else {
          ch.status = { state: 'busy', label: t('statusChecking') };
          updateRow(ch);
          refreshSelectedDetails(ch);
          let res = null;
          try {
            res = await window.api.checkStream(ch.url.trim());
          } catch (err) {
            res = null;
          }
          applyCheckResult(ch, res);
        }
        if (ch.status && ch.status.state === 'ok') ok++;
        else fail++;
        updateRow(ch);
        refreshSelectedDetails(ch);
        done++;
        els.statTask.textContent = t('checkingProgressOk', { done, total: list.length, ok });
      }
    };

    const workerCount = Math.min(5, list.length);
    await Promise.all(Array.from({ length: workerCount }, worker));

    state.checking = false;
    els.btnCheck.disabled = false;
    renderAll();
    updateCounts();
    persist();
    toast(t('checkDone', { ok, fail }), fail === 0 ? 'success' : 'info');
  }

  function checkSelectedOrView() {
    if (state.checking) {
      toast(t('checkRunning'), 'info');
      return;
    }
    const selected = state.channels.filter((c) => state.selected.has(c.id));
    const list = selected.length ? selected : getViewChannels();
    if (!list.length) {
      toast(t('nothingToCheck'), 'info');
      return;
    }
    checkChannels(list);
  }

  // ---------- Sorting ----------
  function statusRank(ch) {
    const s = ch.status;
    if (!s) return 5;
    if (s.state === 'ok') return 1;
    if (s.state === 'warn') return 2;
    if (s.state === 'fail') return 3;
    if (s.state === 'busy') return 4;
    return 5;
  }

  function compareChannels(key, dir) {
    const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR', { sensitivity: 'base', numeric: true });
    return (a, b) => {
      let r;
      if (key === 'name') r = byName(a, b);
      else if (key === 'status') {
        r = statusRank(a) - statusRank(b);
        if (r === 0) r = byName(a, b);
      } else {
        r = 0;
      }
      return r * dir;
    };
  }

  function toggleSort(key) {
    if (state.checking) return;
    if (state.sort.key === key) state.sort.dir *= -1;
    else state.sort = { key, dir: 1 };

    const scope = getViewChannels();
    const ids = new Set(scope.map((c) => c.id));
    const indices = [];
    const items = [];
    state.channels.forEach((c, i) => {
      if (ids.has(c.id)) {
        indices.push(i);
        items.push(c);
      }
    });
    items.sort(compareChannels(key, state.sort.dir));
    indices.forEach((idx, k) => { state.channels[idx] = items[k]; });

    renderList();
    persist();
    if (key === 'name') {
      toast(t('sortedName', { dir: state.sort.dir === 1 ? t('sortAsc') : t('sortDesc') }), 'info');
    } else {
      toast(t('sortedStatus', { dir: state.sort.dir === 1 ? t('sortBest') : t('sortWorst') }), 'info');
    }
  }

  // ---------- Bulk rename ----------
  function renameChannel(name, index, v) {
    let n = name;
    if (v.find) n = n.split(v.find).join(v.replace);
    if (v.numbering) {
      const num = String(v.start + index);
      n = v.position === 'before' ? `${num}${v.sep}${n}` : `${n}${v.sep}${num}`;
    }
    return v.prefix + n + v.suffix;
  }

  async function openRenameModal() {
    const ids = Array.from(state.selected).filter((id) => getChannel(id));
    if (!ids.length) {
      toast(t('selectFirst'), 'info');
      return;
    }
    const vals = {
      prefix: '',
      suffix: '',
      find: '',
      replace: '',
      numbering: false,
      start: 1,
      position: 'after',
      sep: ' - '
    };

    const body = `
      <div class="form-grid">
        <label class="field"><span>${escHtml(t('prefix'))}</span><input id="rnPrefix" autocomplete="off"></label>
        <label class="field"><span>${escHtml(t('suffix'))}</span><input id="rnSuffix" autocomplete="off"></label>
        <label class="field"><span>${escHtml(t('find'))}</span><input id="rnFind" placeholder="${escHtml(t('findPlaceholder'))}" autocomplete="off"></label>
        <label class="field"><span>${escHtml(t('replaceBy'))}</span><input id="rnReplace" placeholder="${escHtml(t('replacePlaceholder'))}" autocomplete="off"></label>
        <label class="check-field span-2"><input type="checkbox" id="rnNumbering"><span>${escHtml(t('numbering'))}</span></label>
        <label class="field"><span>${escHtml(t('startNumber'))}</span><input type="number" id="rnStart" value="1" min="0"></label>
        <label class="field"><span>${escHtml(t('numberPos'))}</span><select id="rnPosition"><option value="after">${escHtml(t('posAfter'))}</option><option value="before">${escHtml(t('posBefore'))}</option></select></label>
        <label class="field span-2"><span>${escHtml(t('separator'))}</span><input id="rnSep" value=" - " autocomplete="off"></label>
      </div>
      <div class="preview-box">
        <div class="preview-title">${escHtml(t('previewTitle', { shown: Math.min(ids.length, 3), total: ids.length }))}</div>
        <div id="rnPreview" class="preview-list"></div>
      </div>`;

    const choice = await openModal({
      title: t('renameTitle'),
      bodyHtml: body,
      actions: [
        { label: t('cancel'), className: 'btn-ghost', value: null },
        { label: t('apply'), className: 'btn-primary', value: 'apply' }
      ],
      onMount(root) {
        const read = () => {
          vals.prefix = root.querySelector('#rnPrefix').value;
          vals.suffix = root.querySelector('#rnSuffix').value;
          vals.find = root.querySelector('#rnFind').value;
          vals.replace = root.querySelector('#rnReplace').value;
          vals.numbering = root.querySelector('#rnNumbering').checked;
          vals.start = Number(root.querySelector('#rnStart').value) || 0;
          vals.position = root.querySelector('#rnPosition').value;
          vals.sep = root.querySelector('#rnSep').value;

          ['#rnStart', '#rnPosition', '#rnSep'].forEach((sel) => {
            const el = root.querySelector(sel);
            el.disabled = !vals.numbering;
            const field = el.closest('.field');
            if (field) field.classList.toggle('disabled', !vals.numbering);
          });

          const preview = root.querySelector('#rnPreview');
          preview.innerHTML = ids.slice(0, 3).map((id, i) => {
            const ch = getChannel(id);
            if (!ch) return '';
            const before = ch.name || '';
            const after = renameChannel(before, i, vals);
            return `<div class="preview-row"><span class="old">${escHtml(before || t('emptyVal'))}</span><span class="arrow">→</span><span class="new">${escHtml(after || t('emptyVal'))}</span></div>`;
          }).join('');
        };

        root.querySelectorAll('input, select').forEach((el) => el.addEventListener('input', read));
        root.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
            e.preventDefault();
            const applyBtn = root.querySelector('[data-action-index="1"]');
            if (applyBtn) applyBtn.click();
          }
        });
        root.querySelector('#rnPrefix').focus();
        read();
      }
    });

    if (choice !== 'apply') return;

    let changed = 0;
    ids.forEach((id, i) => {
      const ch = getChannel(id);
      if (!ch) return;
      const before = ch.name || '';
      const after = renameChannel(before, i, vals);
      if (after && after !== before) {
        ch.name = after;
        changed++;
      }
    });
    renderAll();
    persist();
    toast(t('renamedCount', { n: changed }), 'success');
  }

  // ---------- Header ----------
  async function openHeaderModal() {
    const vals = { text: state.headerLines.join('\n') };
    const choice = await openModal({
      title: t('headerTitle'),
      bodyHtml: `<p class="modal-note">${t('headerNote')}</p>
        <textarea id="headerText" class="code-area" rows="6" spellcheck="false">${escHtml(vals.text)}</textarea>`,
      actions: [
        { label: t('cancel'), className: 'btn-ghost', value: null },
        { label: t('save'), className: 'btn-primary', value: 'save' }
      ],
      onMount(root) {
        const ta = root.querySelector('#headerText');
        ta.addEventListener('input', () => { vals.text = ta.value; });
        ta.focus();
      }
    });
    if (choice !== 'save') return;
    let lines = vals.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) lines = ['#EXTM3U'];
    state.headerLines = lines;
    persist();
    renderDetails();
    toast(t('headerUpdated'), 'success');
  }

  // ---------- Clear ----------
  async function clearFlow() {
    if (!state.channels.length && !state.groups.length) {
      toast(t('alreadyEmpty'), 'info');
      return;
    }
    const choice = await openConfirm({
      title: t('clearTitle'),
      message: t('clearMsg', { channels: state.channels.length, groups: state.groups.length }),
      buttons: [
        { label: t('cancel'), className: 'btn-ghost', value: null },
        { label: t('clear'), className: 'btn-danger', value: 'clear' }
      ]
    });
    if (choice !== 'clear') return;
    await backupProject(true);
    state.channels = [];
    state.groups = [];
    state.selected.clear();
    state.lastSelectedId = null;
    state.activeGroup = ALL;
    state.search = '';
    els.search.value = '';
    state.headerLines = ['#EXTM3U'];
    state.projectName = '';
    ensureGroups();
    renderAll();
    persist();
    toast(t('playlistCleared'), 'success');
  }

  // ---------- Sample playlist ----------
  function sampleLogo(text, colorA, colorB) {
    const letters = initials(text);
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='96' height='96' viewBox='0 0 96 96'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${colorA}'/><stop offset='1' stop-color='${colorB}'/></linearGradient></defs><rect width='96' height='96' rx='20' fill='url(#g)'/><text x='48' y='59' font-family='Arial, sans-serif' font-size='34' font-weight='700' fill='white' text-anchor='middle'>${letters}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  const SAMPLE_M3U = `#EXTM3U url-tvg="https://exemplo.com/epg.xml"
#EXTINF:-1 tvg-id="noticias24.br" tvg-name="Notícias 24h" group-title="Notícias",Notícias 24h
http://exemplo.com/live/noticias24/index.m3u8
#EXTINF:-1 tvg-id="esportes.br" tvg-name="Esportes Total" group-title="Esportes",Esportes Total
http://exemplo.com/live/esportes/index.m3u8
#EXTINF:-1 tvg-id="cinema.br" tvg-name="Cine Clássicos" group-title="Filmes",Cine Clássicos
http://exemplo.com/live/cinema/index.m3u8
#EXTINF:-1 tvg-id="series.br" tvg-name="Séries Mania" group-title="Séries",Séries Mania
http://exemplo.com/live/series/index.m3u8
#EXTINF:-1 tvg-id="kids.br" tvg-name="Kids Club" group-title="Infantil",Kids Club
http://exemplo.com/live/kids/index.m3u8
#EXTINF:-1 tvg-id="docs.br" tvg-name="Docs & Natureza" group-title="Documentários",Docs & Natureza
http://exemplo.com/live/docs/index.m3u8
#EXTINF:-1 tvg-id="musica.br" tvg-name="Música Hits" group-title="Música",Música Hits
http://exemplo.com/live/musica/index.m3u8
#EXTINF:-1 tvg-id="noticias2.br" tvg-name="Global News" group-title="Notícias",Global News catchup="append" catchup-days="7"
http://exemplo.com/live/globalnews/index.m3u8
#EXTINF:-1 tvg-id="esportes2.br" tvg-name="Futebol Live" group-title="Esportes",Futebol Live
http://exemplo.com/live/futebol/index.m3u8
#EXTINF:-1 tvg-id="cinema2.br" tvg-name="Ação Total" group-title="Filmes",Ação Total
http://exemplo.com/live/acao/index.m3u8
`;

  function loadSample() {
    const p = parser.parse(SAMPLE_M3U);
    const palette = [
      ['#6d7dff', '#22d3ee'],
      ['#f472b6', '#fb923c'],
      ['#34d399', '#0ea5e9'],
      ['#f59e0b', '#ef4444'],
      ['#a78bfa', '#ec4899'],
      ['#2dd4bf', '#6366f1']
    ];
    p.channels.forEach((c, i) => {
      const pair = palette[i % palette.length];
      c.tvgLogo = sampleLogo(c.name, pair[0], pair[1]);
    });
    applyParsed([{ name: 'exemplo.m3u', header: p.header, groups: p.groups, channels: p.channels }], [{ name: 'exemplo.m3u' }], 'replace');
    state.projectName = t('sampleName');
    renderAll();
    updateStatusbarNow();
    persist();
    toast(t('sampleLoaded'), 'success');
  }

  // ---------- Field editing ----------
  function applyField(ch, field, value) {
    switch (field) {
      case 'name':
        ch.name = value;
        updateRow(ch);
        syncDetailsMeta(ch);
        break;
      case 'group': {
        let g = value.trim();
        if (g === t('noGroup')) g = '';
        ch.group = g;
        updateRow(ch);
        break;
      }
      case 'url':
        if (ch.url !== value.trim()) {
          ch.url = value.trim();
          if (ch.status) {
            ch.status = null;
            setDetailsStatusBadge(ch);
          }
        }
        updateRow(ch);
        syncDetailsMeta(ch);
        break;
      case 'tvgId':
        ch.tvgId = value;
        break;
      case 'tvgName':
        ch.tvgName = value;
        break;
      case 'tvgLogo':
        ch.tvgLogo = value.trim();
        refreshLogoPreview(ch);
        updateRow(ch);
        break;
      case 'duration': {
        const n = value === '' ? -1 : Number(value);
        ch.duration = Number.isFinite(n) ? n : -1;
        break;
      }
      case 'extras':
        ch.extras = value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        break;
      default:
        break;
    }
    persist();
  }

  // ---------- Drag & drop: channels ----------
  let dragChannelId = null;
  let dragGroupName = null;
  let dropAfter = false;
  let groupDropAfter = false;

  function clearRowDropIndicators() {
    $$('.ch-row.drop-before, .ch-row.drop-after', els.channelList).forEach((r) => r.classList.remove('drop-before', 'drop-after'));
  }

  function clearGroupDropIndicators() {
    $$('.group-item', els.groupList).forEach((el) => el.classList.remove('drop-before', 'drop-after', 'drop-target'));
  }

  function reorderChannel(id, targetId, after) {
    const from = state.channels.findIndex((c) => c.id === id);
    if (from === -1) return;
    const [ch] = state.channels.splice(from, 1);
    let to = state.channels.findIndex((c) => c.id === targetId);
    if (to === -1) {
      state.channels.splice(from, 0, ch);
      return;
    }
    if (after) to += 1;
    state.channels.splice(to, 0, ch);
    renderList();
    persist();
  }

  // ---------- Settings / VLC ----------
  async function openSettingsModal() {
    const vals = { language: state.settings.language, vlcPath: state.settings.vlcPath };
    const langOptions = window.I18N.langs
      .map((l) => `<option value="${l.code}" ${l.code === vals.language ? 'selected' : ''}>${escHtml(l.label)}</option>`)
      .join('');
    const body = `
      <div class="form-grid">
        <label class="field span-2"><span>${escHtml(t('language'))}</span>
          <select id="setLanguage">${langOptions}</select>
        </label>
      </div>
      <div class="section">
        <div class="section-head"><span>${escHtml(t('vlcSection'))}</span></div>
        <label class="field span-2"><span>${escHtml(t('vlcPathLabel'))}</span>
          <div class="input-with-actions">
            <input id="setVlcPath" value="${escHtml(vals.vlcPath)}" placeholder="${escHtml(t('vlcPathPlaceholder'))}" spellcheck="false">
            <button class="btn btn-sm" data-settings-action="browse" type="button">${escHtml(t('browse'))}</button>
            <button class="btn btn-sm" data-settings-action="detect" type="button">${escHtml(t('detect'))}</button>
          </div>
        </label>
        <div class="muted-note">${escHtml(t('vlcHint'))}</div>
      </div>`;

    const choice = await openModal({
      title: t('settingsTitle'),
      bodyHtml: body,
      actions: [
        { label: t('cancel'), className: 'btn-ghost', value: null },
        { label: t('save'), className: 'btn-primary', value: 'save' }
      ],
      onMount(root) {
        const langSel = root.querySelector('#setLanguage');
        const pathInput = root.querySelector('#setVlcPath');
        langSel.addEventListener('change', () => { vals.language = langSel.value; });
        pathInput.addEventListener('input', () => { vals.vlcPath = pathInput.value; });
        root.querySelector('[data-settings-action="browse"]').addEventListener('click', async () => {
          try {
            const picked = await window.api.chooseVlc();
            if (picked) {
              pathInput.value = picked;
              vals.vlcPath = picked;
            }
          } catch (err) {
            console.error(err);
          }
        });
        root.querySelector('[data-settings-action="detect"]').addEventListener('click', async () => {
          try {
            const found = await window.api.detectVlc();
            if (found) {
              pathInput.value = found;
              vals.vlcPath = found;
              toast(t('vlcDetected', { path: found }), 'success');
            } else {
              toast(t('vlcNotDetected'), 'info');
            }
          } catch (err) {
            console.error(err);
          }
        });
      }
    });
    if (choice !== 'save') return;

    state.settings.language = vals.language;
    state.settings.vlcPath = vals.vlcPath.trim();
    setLang(state.settings.language);
    applyI18n();
    window.api.setLanguage(state.settings.language);
    renderAll();
    updateStatusbarNow();
    persist();
    toast(t('settingsSaved'), 'success');
  }

  async function openInVlc(ch) {
    if (!ch) return;
    const url = (ch.url || '').trim();
    if (!url) {
      toast(t('vlcNoUrl'), 'error');
      return;
    }
    const vlcPath = (state.settings.vlcPath || '').trim();
    if (!vlcPath) {
      toast(t('vlcNotConfigured'), 'info');
      openSettingsModal();
      return;
    }
    try {
      const res = await window.api.openVlc(vlcPath, url);
      if (res && res.ok) toast(t('vlcOpening', { name: ch.name || t('noName') }), 'success');
      else toast(t('vlcError', { error: (res && res.error) || '' }), 'error');
    } catch (err) {
      toast(t('vlcError', { error: String(err && err.message ? err.message : err) }), 'error');
    }
  }

  function openLogoSearch(ch) {
    if (!ch) return;
    const q = (ch.name || ch.tvgName || '').trim();
    if (!q) {
      toast(t('logoSearchNoName'), 'info');
      return;
    }
    window.api.openExternal('https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q + ' logo png'));
  }

  // ---------- Events ----------
  function bindEvents() {
    // Toolbar
    els.btnSettings.addEventListener('click', openSettingsModal);
    els.btnOpen.addEventListener('click', openPlaylistFlow);
    els.btnSave.addEventListener('click', savePlaylist);
    els.btnImport.addEventListener('click', importProjectFlow);
    els.btnExport.addEventListener('click', exportProjectFlow);
    els.btnHeader.addEventListener('click', openHeaderModal);
    els.btnCheck.addEventListener('click', checkSelectedOrView);
    els.btnRename.addEventListener('click', openRenameModal);
    els.btnClear.addEventListener('click', clearFlow);
    els.btnAddGroup.addEventListener('click', addGroupFlow);
    els.btnSortGroups.addEventListener('click', sortGroupsAZ);
    els.btnAddChannel.addEventListener('click', addChannelFlow);
    els.sortName.addEventListener('click', () => toggleSort('name'));
    els.sortStatus.addEventListener('click', () => toggleSort('status'));
    els.search.addEventListener('input', () => {
      state.search = els.search.value;
      renderList();
    });

    // Empty state buttons
    els.emptyState.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'open') openPlaylistFlow();
      else if (btn.dataset.action === 'sample') loadSample();
    });

    // ----- Groups sidebar -----
    els.groupList.addEventListener('click', (e) => {
      const li = e.target.closest('.group-item');
      if (!li) return;
      const action = e.target.closest('[data-action]');
      const g = li.dataset.group;
      if (action) {
        e.stopPropagation();
        if (action.dataset.action === 'rename-group') renameGroupFlow(g);
        else if (action.dataset.action === 'delete-group') deleteGroupFlow(g);
        return;
      }
      state.activeGroup = g;
      renderGroups();
      renderList();
      updateCounts();
      persist();
    });

    els.groupList.addEventListener('dblclick', (e) => {
      const li = e.target.closest('.group-item');
      if (!li || li.dataset.group === ALL) return;
      renameGroupFlow(li.dataset.group);
    });

    els.groupList.addEventListener('dragstart', (e) => {
      const li = e.target.closest('.group-item');
      if (!li) return;
      const g = li.dataset.group;
      if (g === ALL) {
        e.preventDefault();
        return;
      }
      dragGroupName = g;
      dragChannelId = null;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-m3u-group', g);
      e.dataTransfer.setData('text/plain', 'group:' + g);
      li.classList.add('dragging');
    });

    els.groupList.addEventListener('dragend', () => {
      dragGroupName = null;
      $$('.group-item', els.groupList).forEach((el) => el.classList.remove('dragging', 'drop-before', 'drop-after', 'drop-target'));
    });

    els.groupList.addEventListener('dragover', (e) => {
      const li = e.target.closest('.group-item');
      if (!li) return;
      const g = li.dataset.group;
      if (dragGroupName !== null) {
        if (g === ALL || g === dragGroupName) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = li.getBoundingClientRect();
        groupDropAfter = e.clientY > rect.top + rect.height / 2;
        clearGroupDropIndicators();
        li.classList.add(groupDropAfter ? 'drop-after' : 'drop-before');
      } else if (dragChannelId) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearGroupDropIndicators();
        if (g !== ALL) li.classList.add('drop-target');
      }
    });

    els.groupList.addEventListener('dragleave', (e) => {
      if (!els.groupList.contains(e.relatedTarget)) clearGroupDropIndicators();
    });

    els.groupList.addEventListener('drop', (e) => {
      const li = e.target.closest('.group-item');
      if (!li) return;
      const g = li.dataset.group;

      if (dragGroupName !== null) {
        if (g === ALL || g === dragGroupName) return;
        e.preventDefault();
        const from = state.groups.indexOf(dragGroupName);
        if (from !== -1) {
          state.groups.splice(from, 1);
          let to = state.groups.indexOf(g);
          if (to === -1) to = state.groups.length;
          if (groupDropAfter) to += 1;
          state.groups.splice(to, 0, dragGroupName);
        }
        dragGroupName = null;
        clearGroupDropIndicators();
        orderChannelsByGroups();
        renderGroups();
        renderList();
        persist();
      } else if (dragChannelId) {
        if (g === ALL) return;
        e.preventDefault();
        const id = dragChannelId;
        const ids = state.selected.has(id) ? Array.from(state.selected) : [id];
        clearGroupDropIndicators();
        moveChannelsToGroup(ids, g);
      }
    });

    // ----- Channel list -----
    els.tableWrap.addEventListener('scroll', () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        renderWindow(false);
      });
    }, { passive: true });

    window.addEventListener('resize', debounce(() => renderWindow(true), 120));

    els.channelList.addEventListener('click', (e) => {
      const row = e.target.closest('.ch-row');
      if (!row) return;
      const id = row.dataset.id;
      if (!getChannel(id)) return;
      const checkbox = e.target.closest('input[type="checkbox"]');
      if (checkbox && e.shiftKey && state.lastSelectedId) {
        selectRange(state.lastSelectedId, id);
      } else if (checkbox) {
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);
      } else if (e.shiftKey && state.lastSelectedId) {
        selectRange(state.lastSelectedId, id);
      } else if (e.ctrlKey || e.metaKey) {
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);
      } else {
        state.selected.clear();
        state.selected.add(id);
      }
      state.lastSelectedId = id;
      syncRowSelection();
      renderDetails();
      updateCounts();
    });

    els.channelList.addEventListener('dblclick', (e) => {
      const row = e.target.closest('.ch-row');
      if (!row) return;
      openInVlc(getChannel(row.dataset.id));
    });

    // Logo fallback for broken images
    els.channelList.addEventListener('error', (e) => {
      const img = e.target;
      if (img && img.tagName === 'IMG') {
        const wrap = img.closest('.ch-logo-wrap');
        if (wrap) {
          wrap.classList.add('no-img');
          img.remove();
        }
      }
    }, true);

    els.details.addEventListener('error', (e) => {
      const img = e.target;
      if (img && img.matches && img.matches('[data-logo-img]')) {
        const wrap = img.closest('.logo-preview');
        if (wrap) {
          wrap.classList.add('no-img');
          img.remove();
        }
      }
    }, true);

    // Channel row drag reorder
    els.channelList.addEventListener('dragstart', (e) => {
      const row = e.target.closest('.ch-row');
      if (!row) return;
      dragChannelId = row.dataset.id;
      dragGroupName = null;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-m3u-channel', dragChannelId);
      e.dataTransfer.setData('text/plain', 'channel:' + dragChannelId);
      row.classList.add('dragging');
    });

    els.channelList.addEventListener('dragend', () => {
      dragChannelId = null;
      $$('.ch-row.dragging', els.channelList).forEach((r) => r.classList.remove('dragging'));
      clearRowDropIndicators();
    });

    els.channelList.addEventListener('dragover', (e) => {
      if (!dragChannelId) return;
      const row = e.target.closest('.ch-row');
      if (!row) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearRowDropIndicators();
      if (row.dataset.id === dragChannelId) return;
      const rect = row.getBoundingClientRect();
      dropAfter = e.clientY > rect.top + rect.height / 2;
      row.classList.add(dropAfter ? 'drop-after' : 'drop-before');
    });

    els.channelList.addEventListener('drop', (e) => {
      if (!dragChannelId) return;
      const row = e.target.closest('.ch-row');
      if (!row) return;
      e.preventDefault();
      const id = dragChannelId;
      const targetId = row.dataset.id;
      const after = dropAfter;
      dragChannelId = null;
      clearRowDropIndicators();
      if (targetId === id) return;
      reorderChannel(id, targetId, after);
    });

    // ----- Details pane -----
    els.details.addEventListener('input', (e) => {
      const target = e.target;
      if (!target || !target.dataset) return;
      if (target.dataset.attrIndex !== undefined) {
        const ch = singleSelected();
        if (!ch) return;
        const attr = ch.attrs[Number(target.dataset.attrIndex)];
        if (!attr) return;
        attr[target.dataset.attrPart === 'key' ? 'key' : 'value'] = target.value;
        persist();
        return;
      }
      const field = target.dataset.field;
      if (!field) return;
      const ch = singleSelected();
      if (!ch) return;
      applyField(ch, field, target.value);
    });

    els.details.addEventListener('change', (e) => {
      const field = e.target.dataset ? e.target.dataset.field : null;
      if (field !== 'group') return;
      const ch = singleSelected();
      if (!ch) return;
      let g = e.target.value.trim();
      if (g === t('noGroup')) g = '';
      ch.group = g;
      if (state.activeGroup !== ALL && state.activeGroup !== g) state.activeGroup = ALL;
      ensureGroup(g);
      renderGroups();
      renderList();
      renderDetails();
      updateCounts();
      persist();
    });

    els.details.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'open') {
        openPlaylistFlow();
        return;
      }
      if (action === 'sample') {
        loadSample();
        return;
      }
      if (action === 'header') {
        openHeaderModal();
        return;
      }
      const ch = singleSelected();
      switch (action) {
        case 'copy-url':
          if (ch && ch.url) {
            navigator.clipboard.writeText(ch.url)
              .then(() => toast(t('urlCopied'), 'success'))
              .catch(() => toast(t('urlCopyFail'), 'error'));
          }
          break;
        case 'open-url':
          if (ch && ch.url) {
            if (/^https?:\/\//i.test(ch.url.trim())) window.api.openExternal(ch.url.trim());
            else toast(t('urlNotHttp'), 'error');
          }
          break;
        case 'search-logo':
          openLogoSearch(ch);
          break;
        case 'add-attr': {
          if (!ch) break;
          ch.attrs.push({ key: '', value: '' });
          renderDetails();
          persist();
          const rows = $$('.attr-row', els.details);
          const last = rows[rows.length - 1];
          const input = last && last.querySelector('input');
          if (input) input.focus();
          break;
        }
        case 'remove-attr': {
          if (!ch) break;
          ch.attrs.splice(Number(btn.dataset.index), 1);
          renderDetails();
          persist();
          break;
        }
        case 'check-one':
          if (ch) checkChannels([ch]);
          break;
        case 'duplicate':
          if (ch) duplicateChannel(ch);
          break;
        case 'delete-one':
          if (ch) removeChannels([ch.id]);
          break;
        case 'move-group': {
          const select = $('#moveGroupSelect', els.details);
          if (select) moveSelectedToGroup(select.value);
          break;
        }
        case 'bulk-rename':
          openRenameModal();
          break;
        case 'check-selected':
          checkSelectedOrView();
          break;
        case 'delete-selected':
          deleteSelectedFlow();
          break;
        default:
          break;
      }
    });

    // ----- File drag & drop on the window -----
    const hasFiles = (e) => {
      const dt = e.dataTransfer;
      if (!dt) return false;
      return Array.from(dt.types || []).includes('Files');
    };
    let dragDepth = 0;
    document.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      els.dropOverlay.classList.remove('hidden');
    });
    document.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    });
    document.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) els.dropOverlay.classList.add('hidden');
    });
    document.addEventListener('drop', async (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      els.dropOverlay.classList.add('hidden');
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length) await handleDroppedFiles(files);
    });

    window.addEventListener('beforeunload', () => {
      flushStateSync();
    });

    // ----- Keyboard shortcuts -----
    document.addEventListener('keydown', (e) => {
      if (!els.modalBackdrop.classList.contains('hidden')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl) return;
      const key = e.key.toLowerCase();
      if (key === 'o') {
        e.preventDefault();
        openPlaylistFlow();
      } else if (key === 's') {
        e.preventDefault();
        savePlaylist();
      } else if (key === 'f') {
        e.preventDefault();
        els.search.focus();
        els.search.select();
      }
    });
  }

  // ---------- Init ----------
  async function init() {
    try {
      const raw = await window.api.loadState();
      if (raw) {
        const data = JSON.parse(raw);
        if (data && Array.isArray(data.channels)) hydrate(data);
      }
    } catch (err) {
      console.error('Falha ao carregar estado', err);
    }
    setLang(state.settings.language);
    applyI18n();
    bindEvents();
    window.api.setLanguage(state.settings.language);
    renderAll();
    updateStatusbarNow();
  }

  init();
})();
