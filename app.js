/* Local, read-only library navigation. No network requests. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const source = window.PROBLEM_LIBRARY || window.PROBLEM_LIBRARY_INDEX;
  const records = source && Array.isArray(source.problems) ? source.problems : [];
  const problems = records.slice().sort((a, b) => Number(a.position || a.number) - Number(b.position || b.number));
  const byId = new Map(problems.map((p) => [String(p.id), p]));
  const historicalSource = window.PROBLEM_HISTORY_INDEX;
  const historyRecords = historicalSource && Array.isArray(historicalSource.rows) ? historicalSource.rows : [];
  const historyById = new Map(historyRecords.map((p) => [String(p.id), p]));
  const pageType = document.body.dataset.page;
  const asText = (value) => value == null ? '' : String(value);
  const labelOf = (p, key) => asText(p[key + '_label'] || p[key]);
  const formatCount = (n) => Number(n).toLocaleString('en-US');
  const make = (tag, cls, value) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (value != null) el.textContent = String(value);
    return el;
  };
  const readableTitle = (p) => {
    const title = asText(p.title).replace(/^#+\s*/, '').trim();
    const generic = !title || /^(problem\s*(setting|statement)?|mathematical\s*problem|题目|问题设定|problem\s*#?\s*\d+)[\s:：.。-]*$/i.test(title);
    return generic ? [labelOf(p, 'domain'), labelOf(p, 'track'), '候选 ' + p.candidate_id].filter(Boolean).join(' · ') : title;
  };
  const searchFor = (p) => [p.id, Number(p.number), p.candidate_id, p.title, p.domain, p.domain_label, p.track, p.track_label, p.raw_index, p.recipe_id, p.search_text].map(asText).join(' ').toLocaleLowerCase();
  const query = new URLSearchParams(window.location.search);
  const safeIndexQuery = (raw) => {
    const q = new URLSearchParams(asText(raw).replace(/^\?/, ''));
    const keep = new URLSearchParams();
    ['q', 'domain', 'track', 'size', 'page'].forEach((key) => { if (q.has(key)) keep.set(key, q.get(key)); });
    return keep.toString();
  };
  const problemUrl = (p, from) => {
    const params = new URLSearchParams({id: p.id});
    if (from) params.set('from', from);
    return 'problem.html?' + params.toString();
  };
  const indexUrl = (from) => 'index.html' + (from ? '?' + safeIndexQuery(from) : '') + '#problems';
  const showDataError = () => {
    const target = pageType === 'problem' ? $('problem-error') : $('problem-list');
    if (!target) return;
    target.hidden = false;
    target.append(make('h2', '', '未能读取本地题库'));
    target.append(make('p', '', '请保持整个 site 文件夹结构完整，再重新打开本页面。题目数据应与页面放在同一目录中。'));
    if (pageType === 'problem') $('problem-layout').hidden = true;
    else {
      $('featured-problems').replaceChildren();
      $('results-count').textContent = '本地数据未就绪';
      $('pagination').hidden = true;
    }
  };
  if (!problems.length && !(pageType === 'problem' && historyRecords.length)) { showDataError(); return; }

  function initLibrary() {
    const state = {
      q: query.get('q') || '', domain: query.get('domain') || '', track: query.get('track') || '',
      size: query.get('size') === '48' ? 48 : 24,
      page: Math.max(1, parseInt(query.get('page'), 10) || 1)
    };
    const search = $('search');
    const domainSelect = $('domain-filter');
    const trackSelect = $('track-filter');
    const pageSize = $('page-size');
    const searchCache = new Map(problems.map((p) => [p.id, searchFor(p)]));
    const fromState = () => {
      const q = new URLSearchParams();
      if (state.q.trim()) q.set('q', state.q.trim());
      if (state.domain) q.set('domain', state.domain);
      if (state.track) q.set('track', state.track);
      if (state.size !== 24) q.set('size', String(state.size));
      if (state.page > 1) q.set('page', String(state.page));
      return q.toString();
    };
    const addOptions = (select, key, entries) => {
      const seen = new Set();
      const ordered = [];
      (Array.isArray(entries) ? entries : []).forEach((item) => {
        const id = typeof item === 'string' ? item : item.id;
        const label = typeof item === 'string' ? item : item.label;
        if (id && !seen.has(id)) { seen.add(id); ordered.push([id, label || id]); }
      });
      problems.forEach((p) => {
        if (p[key] && !seen.has(p[key])) { seen.add(p[key]); ordered.push([p[key], labelOf(p, key)]); }
      });
      ordered.forEach(([value, label]) => {
        const option = make('option', '', label);
        option.value = value;
        select.append(option);
      });
      return seen;
    };
    const domainIds = addOptions(domainSelect, 'domain', source.domains);
    const trackIds = addOptions(trackSelect, 'track', source.tracks);
    if (!domainIds.has(state.domain)) state.domain = '';
    if (!trackIds.has(state.track)) state.track = '';
    search.value = state.q;
    domainSelect.value = state.domain;
    trackSelect.value = state.track;
    pageSize.value = String(state.size);

    const featured = $('featured-problems');
    featured.replaceChildren();
    problems.slice(0, 3).forEach((p) => {
      const card = make('a', 'problem-card');
      card.href = problemUrl(p, '');
      const meta = make('div', 'card-meta');
      meta.append(make('span', 'mono', '稳定号 ' + p.id), make('span', 'tag', labelOf(p, 'track')));
      card.append(meta, make('h3', 'card-title', readableTitle(p)));
      const footer = make('div', 'card-footer');
      footer.append(make('span', '', labelOf(p, 'domain')), make('span', '', '阅读题目 →'));
      card.append(footer);
      featured.append(card);
    });

    function updateUrl() {
      const nextQuery = fromState();
      const url = window.location.pathname + (nextQuery ? '?' + nextQuery : '') + window.location.hash;
      try { window.history.replaceState(null, '', url); } catch (_) { /* Some file viewers disallow history changes. */ }
    }
    function render(shouldScroll) {
      const words = state.q.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
      const filtered = problems.filter((p) => (!state.domain || p.domain === state.domain) && (!state.track || p.track === state.track) && words.every((word) => searchCache.get(p.id).includes(word)));
      const totalPages = Math.max(1, Math.ceil(filtered.length / state.size));
      state.page = Math.max(1, Math.min(state.page, totalPages));
      const start = (state.page - 1) * state.size;
      const visible = filtered.slice(start, start + state.size);
      const from = fromState();
      const list = $('problem-list');
      list.replaceChildren();
      visible.forEach((p) => {
        const row = make('a', 'problem-row');
        row.href = problemUrl(p, from);
        row.setAttribute('aria-label', '题目 ' + p.id + '，' + readableTitle(p));
        const number = make('span', 'problem-number mono', p.position || problems.indexOf(p) + 1);
        number.title = '当前有效列表位置；稳定阅读号 ' + p.id;
        const main = make('div', 'problem-main');
        main.append(make('h3', 'problem-title', readableTitle(p)));
        const meta = make('div', 'problem-meta');
        meta.append(make('span', '', labelOf(p, 'domain')), make('span', 'meta-separator', '·'), make('span', '', labelOf(p, 'track')), make('span', 'meta-separator', '·'), make('span', 'mono', '稳定号 ' + p.id), make('span', 'meta-separator', '·'), make('span', 'mono', '原 ID ' + p.candidate_id));
        main.append(meta);
        row.append(number, main, make('span', 'problem-open', '阅读 →'));
        list.append(row);
      });
      $('empty-state').hidden = filtered.length > 0;
      list.hidden = filtered.length === 0;
      $('pagination').hidden = filtered.length === 0;
      const filteredNote = filtered.length === problems.length ? '' : ' / 全部 ' + formatCount(problems.length) + ' 道';
      $('results-count').textContent = '共 ' + formatCount(filtered.length) + ' 道' + filteredNote + (filtered.length ? ' · 当前 ' + formatCount(start + 1) + '–' + formatCount(Math.min(start + state.size, filtered.length)) : '');
      $('page-status').textContent = '第 ' + state.page + ' / ' + totalPages + ' 页';
      $('prev-page').disabled = state.page <= 1;
      $('next-page').disabled = state.page >= totalPages;
      updateUrl();
      if (shouldScroll) $('problems').scrollIntoView({behavior: 'smooth', block: 'start'});
    }
    let timer;
    search.addEventListener('input', () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { state.q = search.value; state.page = 1; render(false); }, 120);
    });
    $('filter-form').addEventListener('submit', (event) => { event.preventDefault(); window.clearTimeout(timer); state.q = search.value; state.page = 1; render(false); });
    domainSelect.addEventListener('change', () => { state.domain = domainSelect.value; state.page = 1; render(false); });
    trackSelect.addEventListener('change', () => { state.track = trackSelect.value; state.page = 1; render(false); });
    pageSize.addEventListener('change', () => { state.size = Number(pageSize.value); state.page = 1; render(false); });
    const reset = () => { window.clearTimeout(timer); Object.assign(state, {q: '', domain: '', track: '', page: 1}); search.value = ''; domainSelect.value = ''; trackSelect.value = ''; render(false); };
    $('reset-filters').addEventListener('click', reset);
    $('empty-reset').addEventListener('click', reset);
    $('prev-page').addEventListener('click', () => { state.page--; render(true); });
    $('next-page').addEventListener('click', () => { state.page++; render(true); });
    render(false);
  }

  async function initProblem() {
    const rawId = query.get('id') || (problems[0] ? problems[0].id : '0001');
    const normalizedId = /^\d{1,4}$/.test(rawId) ? rawId.padStart(4, '0') : rawId;
    const p = byId.get(normalizedId);
    const from = safeIndexQuery(query.get('from'));
    const returnUrl = indexUrl(from);
    $('back-to-library').href = returnUrl;
    $('bottom-back').href = returnUrl;
    if (!p) {
      $('problem-layout').hidden = true;
      const error = $('problem-error');
      error.hidden = false;
      const historical = historyById.get(normalizedId);
      if (historical) {
        const statusLabels = {
          'remove-solver-reported-solved': '已移出：试解报告完整解',
          'definition-defect': '已移出：定义缺陷',
          'repair-failed': '已移出：修订后未入库',
          'scope-hold': '待决：参数范围', 'scope-unresolved': '待决：参数范围',
          'pending': '待决：检查未完成', 'review-inconclusive': '待决：检查未结束',
          'technical-incomplete': '待决：运行未完成',
          'not-selected-in-this-library': '未纳入当前有效列表'
        };
        const status = asText(historical.status || 'not-selected-in-this-library');
        error.append(make('h1', '', '稳定阅读号 ' + normalizedId + ' · 历史记录'));
        error.append(make('p', '', '原候选 ID：' + asText(historical.candidate_id)));
        error.append(make('p', '', (statusLabels[status] || '当前不在有效列表') + '（' + status + '）'));
        if (historical.reason) error.append(make('p', '', asText(historical.reason)));
        const path = asText(historical.original_api_path);
        if (/^data\/original\/\d{4}\.json$/.test(path)) {
          const original = make('a', 'button button-secondary', '查看同一原身份的原版题面与合同 JSON');
          original.href = path; error.append(original);
        }
        document.title = '历史题目 ' + normalizedId + ' · 优化理论题库';
      } else {
        error.append(make('h1', '', '没有找到这个稳定阅读号'), make('p', '', '稳定阅读号允许空缺。请从当前目录选择题目，或核对原链接。'));
        document.title = '未找到题目 · 优化理论题库';
      }
      const back = make('a', 'button button-primary', '返回当前有效题库'); back.href = returnUrl; error.append(back);
      return;
    }
    const position = problems.findIndex((item) => item.id === p.id);
    document.title = '题目 ' + p.id + ' · ' + readableTitle(p) + ' · 优化理论题库';
    $('breadcrumb-number').textContent = '题目 ' + p.id;
    $('detail-id').textContent = p.id;
    $('detail-position').textContent = (p.position || position + 1) + ' / ' + formatCount(problems.length);
    $('detail-parameters').textContent = (p.selected_parameters || []).join(', ');
    $('detail-batch').textContent = asText(p.batch_id || '见来源记录');
    const scope = p.parameter_scope || {};
    const selected = p.selected_parameters || [];
    $('scope-selected').textContent = selected.join(', ');
    $('scope-count').textContent = selected.length + ' 项联合求阶参数';
    const budget = p.admission && p.admission.budget_parameter_evidence;
    $('scope-budget').textContent = budget && Array.isArray(budget.parameters)
      ? budget.parameters.join(', ') : '见题面预算与资源约定';
    const fixed = Array.isArray(scope.fixed_parameters) ? scope.fixed_parameters : [];
    const fixedList = $('scope-background-list');
    fixedList.replaceChildren();
    fixed.forEach(function(item) {
      const row = make('div', 'scope-background-item');
      if (item && typeof item === 'object') {
        row.append(make('dt', 'mono', asText(item.parameter)),
          make('dd', '', asText(item.value)));
        if (item.reason) row.append(make('dd', 'scope-reason', asText(item.reason)));
      } else row.append(make('dd', '', asText(item)));
      fixedList.append(row);
    });
    if (!fixed.length) fixedList.append(make('dd', '', '具体固定背景与取值以完整题面和合同为准。'));
    $('scope-uniformity').textContent = asText(scope.constant_uniformity || '比较常数的允许依赖，以完整题面和合同为准。');
    $('detail-candidate').textContent = asText(p.candidate_id);
    $('detail-domain').textContent = labelOf(p, 'domain');
    $('detail-track').textContent = labelOf(p, 'track');
    $('detail-version').textContent = asText(p.statement_version || '原始存档');
    $('statement-sha').textContent = asText(p.statement_sha256 || '原始记录未提供');
    $('contract-sha').textContent = asText(p.contract_sha256 || '原始记录未提供');
    $('problem-number-label').textContent = 'PROBLEM ' + p.id;
    $('problem-track-tag').textContent = labelOf(p, 'track');
    $('problem-title').textContent = readableTitle(p);
    $('problem-subtitle').textContent = labelOf(p, 'domain') + ' · 原候选 ID ' + p.candidate_id;
    $('problem-position').textContent = '有效列表 ' + (p.position || position + 1) + ' / ' + formatCount(problems.length);
    const apiPath = /^data\/problems\/\d{4}\.json$/.test(asText(p.api_path)) ? p.api_path : 'data/problems/' + p.id + '.json';
    $('api-link').href = apiPath;
    const originalId = p.lineage && asText(p.lineage.original_reading_id);
    const originalLink = $('original-version-link');
    if (/^\d{4}$/.test(originalId || '')) {
      originalLink.href = 'data/original/' + originalId + '.json';
      originalLink.hidden = false;
    }
    const setAdjacent = (id, item, endText) => {
      const el = $(id);
      if (item) { el.href = problemUrl(item, from); el.title = '题目 ' + item.id; }
      else { el.removeAttribute('href'); el.setAttribute('aria-disabled', 'true'); el.classList.add('disabled'); if (endText) el.textContent = endText; }
    };
    setAdjacent('prev-problem', problems[position - 1], '已是第一题');
    setAdjacent('next-problem', problems[position + 1], '已是最后一题');
    setAdjacent('bottom-next', problems[position + 1], '已到题库末尾');
    const statement = typeof p.statement_md === 'string' ? p.statement_md : '';
    const stringify = (value) => typeof value === 'string' ? value : JSON.stringify(value == null ? null : value, null, 2);
    $('statement-source').textContent = statement;
    $('bound-contract').textContent = stringify(p.bound_contract);
    $('source-metadata').textContent = stringify({metadata: p.metadata, source: p.source, selected_parameters: p.selected_parameters, admission: p.admission, lineage: p.lineage, recipe_id: p.recipe_id, raw_index: p.raw_index});
    const target = $('statement');
    const fallback = (message) => {
      const raw = make('pre', 'raw-source', statement || '本地数据未提供题面正文，请查看独立 JSON 接口。');
      target.replaceChildren(raw);
      $('render-notice').textContent = message;
      $('render-notice').hidden = false;
    };
    if (!statement) { fallback('题面正文未能载入，原始数据接口仍可查看。'); return; }
    if (!window.OptRender || typeof window.OptRender.render !== 'function') {
      fallback('公式渲染组件未能载入，以下完整显示题面原文。');
      return;
    }
    try {
      const result = await window.OptRender.render(target, statement);
      if (result && result.error) {
        fallback('排版组件暂时不可用，以下完整显示题面原文。');
      } else if (result && result.mathErrors > 0) {
        $('render-notice').textContent = '有 ' + result.mathErrors + ' 处公式保留原式显示，完整原文也可在页末查看。';
        $('render-notice').hidden = false;
      }
    } catch (_) {
      fallback('公式排版暂时不可用，以下完整显示题面原文。');
    }
  }
  if (pageType === 'library') initLibrary();
  if (pageType === 'problem') initProblem();
})();
