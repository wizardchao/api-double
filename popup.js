// popup.js - 主控制器
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const taA = $('curlA');
  const taB = $('curlB');
  const baseA = $('baseA');
  const baseB = $('baseB');
  const basePathA = $('basePathA');
  const basePathB = $('basePathB');
  const baseDotA = $('baseDotA');
  const baseDotB = $('baseDotB');
  const resultEl = $('result');
  const diffView = $('diffView');
  const summaryEl = $('summary');
  const errorEl = $('error');
  const respSection = $('responseSection');
  const respView = $('respView');
  const respMeta = $('respMeta');

  const STATUS = window.Comparator.STATUS;

  const DEFAULT_A =
`curl -X POST 'https://api.staging.example.com/v1/orders?trace=1' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer staging-token-abc' \\
  -H 'X-Region: us-east-1' \\
  -d '{
    "orderId": "ord_001",
    "amount": 1999,
    "currency": "USD",
    "items": [
      { "sku": "A-001", "qty": 2 }
    ],
    "customer": {
      "id": "cus_42",
      "tier": "gold"
    }
  }'`;

  const DEFAULT_B =
`curl -X POST 'https://api.example.com/v1/orders?trace=1' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer prod-token-xyz' \\
  -H 'X-Region: us-east-1' \\
  -d '{
    "orderId": "ord_001",
    "amount": 1999,
    "currency": "USD",
    "items": [
      { "sku": "A-001", "qty": 2 }
    ],
    "customer": {
      "id": "cus_42",
      "tier": "platinum"
    }
  }'`;

  function showError(msg) {
    errorEl.hidden = false;
    errorEl.textContent = msg;
  }
  function clearError() {
    errorEl.hidden = true;
    errorEl.textContent = '';
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function kvRow(status, keyLabel, valA, valB) {
    const row = el('div', `diff-row ${statusClass(status)}`);
    row.style.gridTemplateColumns = '28px 1fr 1fr';
    row.appendChild(el('div', 'marker', marker(status)));
    const a = el('div', 'v', keyLabel + ' → A: ' + stringify(valA));
    const b = el('div', 'v', keyLabel + ' → B: ' + stringify(valB));
    a.style.borderLeft = '1px solid #f0f2f7';
    b.style.borderLeft = '1px solid #f0f2f7';
    row.appendChild(a);
    row.appendChild(b);
    return row;
  }

  function marker(s) {
    if (s === STATUS.SAME) return '═';
    if (s === STATUS.DIFF) return '≠';
    if (s === STATUS.ONLY_A) return '−';
    if (s === STATUS.ONLY_B) return '+';
    if (s === STATUS.CONTEXT) return '·';
    return '·';
  }
  function stringify(v) {
    if (v === undefined) return '∅';
    if (v === null) return 'null';
    if (typeof v === 'object') {
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }
    return String(v);
  }

  function statusClass(s) { return `row-${s}`; }

  // ============== Base URL 同步逻辑（Postman 式） ==============
  function normalizeEditableUrl(s) {
    return (s || '').trim();
  }

  function displayUrlStatus(parsed, suffixEl) {
    if (!parsed || !parsed.url || !parsed.url.raw) {
      suffixEl.textContent = '';
      suffixEl.title = '';
      return;
    }
    const method = parsed.method || 'GET';
    suffixEl.textContent = method;
    suffixEl.title = '可在左侧输入框直接修改完整 URL（包含 path/query）';
  }

  // 从 curl 文本解析出完整 URL，并把结果同步到对应的输入框
  function syncBaseFromCurl(ta, baseInput, suffixEl) {
    if (!ta.value.trim()) {
      baseInput.value = '';
      baseInput.classList.remove('base-diff', 'base-same');
      baseInput.classList.add('base-empty');
      suffixEl.textContent = '';
      suffixEl.title = '';
      return;
    }
    try {
      const parsed = window.CurlParser.parseCurl(ta.value);
      const fullUrl = parsed.rawUrl || '';
      // 只有在用户没在改输入框时才覆盖，避免输入过程中被抢回
      if (document.activeElement !== baseInput && baseInput.value !== fullUrl) {
        baseInput.value = fullUrl;
      }
      displayUrlStatus(parsed, suffixEl);
    } catch (e) {
      // 解析失败时不动输入框
    }
  }

  // 把新的完整 URL 写回 curl 文本（保留 curl 其余部分与引号）
  function applyBaseToCurl(ta, newUrl) {
    const fullUrl = normalizeEditableUrl(newUrl);
    if (!fullUrl) return false;
    let parsed;
    try { parsed = window.CurlParser.parseCurl(ta.value); }
    catch (e) { return false; }
    if (!parsed.rawUrl) return false;
    const idx = ta.value.indexOf(parsed.rawUrl);
    if (idx === -1) return false;
    const replaced = ta.value.substring(0, idx) + fullUrl + ta.value.substring(idx + parsed.rawUrl.length);
    if (replaced === ta.value) return false;
    const cursorDelta = fullUrl.length - parsed.rawUrl.length;
    const selStart = ta.selectionStart;
    const selEnd = ta.selectionEnd;
    ta.value = replaced;
    if (selStart != null && selStart >= idx) {
      ta.selectionStart = Math.max(idx + fullUrl.length, selStart + cursorDelta);
      ta.selectionEnd = Math.max(ta.selectionStart, selEnd + cursorDelta);
    }
    return true;
  }

  // 更新 A/B 的完整 URL 差异状态点
  function updateBaseStatus() {
    const a = normalizeEditableUrl(baseA.value);
    const b = normalizeEditableUrl(baseB.value);
    const setDot = (dot, state) => {
      dot.classList.remove('dot-same', 'dot-diff');
      if (state) dot.classList.add('dot-' + state);
    };
    const setInputClass = (input, state) => {
      input.classList.remove('base-diff', 'base-same', 'base-empty');
      if (state) input.classList.add('base-' + state);
      else input.classList.add('base-empty');
    };
    if (!a && !b) {
      setDot(baseDotA, null);
      setDot(baseDotB, null);
      setInputClass(baseA, null);
      setInputClass(baseB, null);
      return;
    }
    if (a === b) {
      setDot(baseDotA, 'same');
      setDot(baseDotB, 'same');
      setInputClass(baseA, 'same');
      setInputClass(baseB, 'same');
    } else {
      setDot(baseDotA, 'diff');
      setDot(baseDotB, 'diff');
      setInputClass(baseA, 'diff');
      setInputClass(baseB, 'diff');
    }
  }

  // 渲染 URL 区
  function renderUrl(url) {
    const block = el('div', 'diff-block');
    const head = el('div', 'diff-head');
    head.appendChild(el('span', 'name', '🔗 URL'));
    block.appendChild(head);

    const fields = ['scheme', 'host', 'port', 'path'];
    for (const f of fields) {
      const d = url[f];
      block.appendChild(kvRow(d.status, f, d.a, d.b));
    }

    // query
    if (url.query && url.query.length) {
      const qhead = el('div', 'diff-row context');
      qhead.style.gridTemplateColumns = '28px 1fr 1fr';
      qhead.appendChild(el('div', 'marker', '?'));
      const qvals = el('div', 'v');
      qvals.textContent = 'Query 参数';
      qvals.style.gridColumn = '1 / span 2';
      qvals.style.color = 'var(--muted)';
      qhead.appendChild(qvals);
      block.appendChild(qhead);
      for (const q of url.query) {
        block.appendChild(kvRow(q.status, q.key, q.a, q.b));
      }
    }
    return block;
  }

  // 渲染 headers
  function renderHeaders(headers) {
    const block = el('div', 'diff-block');
    const head = el('div', 'diff-head');
    head.appendChild(el('span', 'name', `📨 Headers (${headers.length})`));
    block.appendChild(head);
    if (!headers.length) {
      block.appendChild(el('div', 'empty', '两个请求均无自定义 Header'));
      return block;
    }
    for (const h of headers) {
      block.appendChild(kvRow(h.status, h.key, h.a, h.b));
    }
    return block;
  }

  // 渲染 body
  function renderBody(body) {
    const block = el('div', 'diff-block');
    const head = el('div', 'diff-head');
    head.appendChild(el('span', 'name', `📦 Body (${body.type.status === STATUS.SAME ? body.type.a : body.type.a + ' → ' + body.type.b})`));
    block.appendChild(head);

    // type / flag 状态行
    if (body.type && (body.type.a != null || body.type.b != null)) {
      block.appendChild(kvRow(body.type.status, 'type', body.type.a, body.type.b));
    }
    if (body.flag && (body.flag.a != null || body.flag.b != null)) {
      block.appendChild(kvRow(body.flag.status, 'flag', body.flag.a, body.flag.b));
    }

    // raw
    if (body.raw.a != null || body.raw.b != null) {
      block.appendChild(kvRow(body.raw.status, 'raw', body.raw.a, body.raw.b));
    }

    // parsed tree
    if (body.parsed && body.parsed.kind) {
      block.appendChild(renderTree(body.parsed, 0));
    } else if (body.parsed) {
      block.appendChild(kvRow(body.parsed.status, 'parsed', body.parsed.a, body.parsed.b));
    }
    return block;
  }

  function renderTree(node, depth) {
    const wrap = el('div', 'tree');
    if (!node || !node.children) return wrap;
    for (const c of node.children) {
      const row = el('div', 'tree-row');
      const cls = `row-${c.status}`;
      row.classList.add(cls);
      row.appendChild(el('div', 'marker', marker(c.status)));
      const key = el('div', 'key', (c.key || '') + (c.kind === 'array' ? ' (array)' : c.kind === 'object' ? ' (object)' : ''));
      key.style.paddingLeft = (8 + depth * 14) + 'px';
      const a = el('div', 'v-a', stringify(c.a));
      const b = el('div', 'v', stringify(c.b));
      row.appendChild(key);
      row.appendChild(a);
      row.appendChild(b);
      wrap.appendChild(row);
      if (c.kind === 'array' || c.kind === 'object') {
        const sub = renderTree(c, depth + 1);
        if (sub.firstChild) wrap.appendChild(sub);
      }
    }
    return wrap;
  }

  function renderAuth(auth) {
    const block = el('div', 'diff-block');
    const head = el('div', 'diff-head');
    head.appendChild(el('span', 'name', '🔐 Auth'));
    block.appendChild(head);
    block.appendChild(kvRow(auth.status, 'auth', auth.a, auth.b));
    return block;
  }

  function renderMethod(m) {
    const block = el('div', 'diff-block');
    const head = el('div', 'diff-head');
    head.appendChild(el('span', 'name', '🧭 HTTP Method'));
    block.appendChild(head);
    block.appendChild(kvRow(m.status, 'method', m.a, m.b));
    return block;
  }

  function fmtJson(raw) {
    if (raw == null || raw === '') return '';
    try { return JSON.stringify(JSON.parse(raw), null, 2); }
    catch (e) { return String(raw); }
  }

  function appendStyledText(parent, text, className, searchState) {
    const content = String(text || '');
    if (!content) return;
    const term = searchState && searchState.term ? searchState.term : '';
    const appendSpan = (value) => {
      if (!value) return;
      const span = document.createElement('span');
      if (className) span.className = className;
      span.textContent = value;
      parent.appendChild(span);
    };

    if (!term) {
      appendSpan(content);
      return;
    }

    const lowerContent = content.toLowerCase();
    const lowerTerm = term.toLowerCase();
    let offset = 0;
    let foundAt = lowerContent.indexOf(lowerTerm, offset);
    while (foundAt !== -1) {
      appendSpan(content.slice(offset, foundAt));
      const mark = document.createElement('mark');
      mark.className = 'body-search-hit';
      mark.textContent = content.slice(foundAt, foundAt + term.length);
      parent.appendChild(mark);
      searchState.hits.push(mark);
      offset = foundAt + Math.max(term.length, 1);
      foundAt = lowerContent.indexOf(lowerTerm, offset);
    }
    appendSpan(content.slice(offset));
  }

  function renderHighlightedJson(pre, rawText, searchState) {
    const formatted = fmtJson(rawText);
    pre.textContent = '';
    const tokenPattern = /("(?:\\u[\da-fA-F]{4}|\\[^u]|[^\\"])*"\s*:?|\btrue\b|\bfalse\b|\bnull\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g;
    let cursor = 0;
    let match = tokenPattern.exec(formatted);
    while (match) {
      appendStyledText(pre, formatted.slice(cursor, match.index), '', searchState);
      const token = match[0];
      let tokenClass = 'json-number';
      if (/^"/.test(token)) tokenClass = /:\s*$/.test(token) ? 'json-key' : 'json-string';
      else if (token === 'true' || token === 'false') tokenClass = 'json-boolean';
      else if (token === 'null') tokenClass = 'json-null';
      appendStyledText(pre, token, tokenClass, searchState);
      cursor = match.index + token.length;
      match = tokenPattern.exec(formatted);
    }
    appendStyledText(pre, formatted.slice(cursor), '', searchState);
  }

  function renderHighlightedText(pre, rawText, searchState) {
    pre.textContent = '';
    appendStyledText(pre, rawText == null ? '' : String(rawText), '', searchState);
  }

  function refreshSearchHits(searchState, shouldScroll) {
    const total = searchState.hits.length;
    if (searchState.countEl) {
      searchState.countEl.textContent = searchState.term ? `${total} 个匹配` : '';
    }
    if (!total) return;
    if (searchState.activeIndex >= total) searchState.activeIndex = 0;
    if (searchState.activeIndex < 0) searchState.activeIndex = total - 1;
    searchState.hits.forEach((hit, index) => {
      hit.classList.toggle('current', index === searchState.activeIndex);
    });
    if (shouldScroll) {
      searchState.hits[searchState.activeIndex].scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }

  function repaintRawPanels(searchState, shouldScroll) {
    searchState.hits = [];
    const render = searchState.mode === 'json' ? renderHighlightedJson : renderHighlightedText;
    render(searchState.preA, searchState.rawA, searchState);
    render(searchState.preB, searchState.rawB, searchState);
    refreshSearchHits(searchState, shouldScroll);
  }

  function renderRawBodyPanel(rawA, rawB, mode, searchState) {
    const grid = el('div', 'json-raw-grid');
    const panelA = el('div', 'json-raw-panel');
    panelA.appendChild(el('div', 'raw-panel-title', 'A Response Body'));
    const preA = document.createElement('pre');
    panelA.appendChild(preA);

    const panelB = el('div', 'json-raw-panel');
    panelB.appendChild(el('div', 'raw-panel-title', 'B Response Body'));
    const preB = document.createElement('pre');
    panelB.appendChild(preB);

    searchState.preA = preA;
    searchState.preB = preB;
    searchState.rawA = rawA || '';
    searchState.rawB = rawB || '';
    searchState.mode = mode;
    grid.appendChild(panelA);
    grid.appendChild(panelB);
    repaintRawPanels(searchState, false);
    return grid;
  }

  function parseFieldPath(path) {
    const source = (path || '').trim();
    if (!source || source === '$') return [];
    const parts = [];
    let index = source[0] === '$' ? 1 : 0;
    while (index < source.length) {
      const char = source[index];
      if (char === '.') {
        index++;
        continue;
      }
      if (char === '[') {
        const closeAt = source.indexOf(']', index + 1);
        if (closeAt === -1) return null;
        let token = source.slice(index + 1, closeAt).trim();
        const quote = token[0];
        if ((quote === '"' || quote === "'") && token[token.length - 1] === quote) {
          token = token.slice(1, -1).replace(/\\(["'])/g, '$1');
        }
        if (!token) return null;
        parts.push(token);
        index = closeAt + 1;
        continue;
      }
      let nextIndex = index;
      while (nextIndex < source.length && source[nextIndex] !== '.' && source[nextIndex] !== '[') {
        nextIndex++;
      }
      const token = source.slice(index, nextIndex).trim();
      if (!token) return null;
      parts.push(token);
      index = nextIndex;
    }
    return parts;
  }

  function resolveFieldPath(root, path) {
    const parts = parseFieldPath(path);
    if (!parts) return { found: false, value: undefined, error: '字段路径格式错误' };
    let current = root;
    for (const part of parts) {
      if (current == null || !Object.prototype.hasOwnProperty.call(Object(current), part)) {
        return { found: false, value: undefined };
      }
      current = current[part];
    }
    return { found: true, value: current };
  }

  function comparableValue(value) {
    if (value === undefined) return undefined;
    if (value === null) return 'null';
    if (typeof value === 'object') {
      try { return JSON.stringify(value); } catch (e) { return String(value); }
    }
    return String(value);
  }

  function selectedFieldStatus(fieldA, fieldB) {
    if (!fieldA.found && !fieldB.found) return STATUS.SAME;
    if (!fieldA.found) return STATUS.ONLY_B;
    if (!fieldB.found) return STATUS.ONLY_A;
    return comparableValue(fieldA.value) === comparableValue(fieldB.value) ? STATUS.SAME : STATUS.DIFF;
  }

  function renderSelectedFieldCompare(bodyDiff, pathA, pathB, outputEl) {
    outputEl.innerHTML = '';
    outputEl.classList.remove('empty');
    if (bodyDiff.kind !== 'json' || bodyDiff.parsedA === undefined || bodyDiff.parsedB === undefined) {
      outputEl.classList.add('empty');
      outputEl.textContent = '仅 JSON 响应支持指定字段对比';
      return;
    }
    const finalPathA = (pathA || pathB || '').trim();
    const finalPathB = (pathB || pathA || '').trim();
    const fieldA = resolveFieldPath(bodyDiff.parsedA, finalPathA);
    const fieldB = resolveFieldPath(bodyDiff.parsedB, finalPathB);
    if (fieldA.error || fieldB.error) {
      outputEl.classList.add('empty');
      outputEl.textContent = fieldA.error || fieldB.error;
      return;
    }
    const status = selectedFieldStatus(fieldA, fieldB);
    outputEl.appendChild(el('div', 'field-compare-title', `字段对比：A.${finalPathA || '$'} ↔ B.${finalPathB || '$'}`));
    outputEl.appendChild(kvRow(status, 'value', fieldA.value, fieldB.value));
  }

  function renderResponseBodyTools(bodyDiff, searchState) {
    const wrap = el('div', 'response-body-tools-wrap');
    const toolbar = el('div', 'response-body-tools');

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'body-search-input';
    searchInput.placeholder = '搜索 Response Body';
    searchInput.spellcheck = false;
    toolbar.appendChild(el('span', 'tool-label', '搜索'));
    toolbar.appendChild(searchInput);

    const prevButton = el('button', 'ghost mini-btn', '↑');
    const nextButton = el('button', 'ghost mini-btn', '↓');
    const countEl = el('span', 'search-count', '');
    toolbar.appendChild(prevButton);
    toolbar.appendChild(nextButton);
    toolbar.appendChild(countEl);

    const fieldAInput = document.createElement('input');
    fieldAInput.type = 'text';
    fieldAInput.className = 'field-path-input';
    fieldAInput.placeholder = 'A 字段，如 data.items[0].id';
    fieldAInput.spellcheck = false;
    const fieldBInput = document.createElement('input');
    fieldBInput.type = 'text';
    fieldBInput.className = 'field-path-input';
    fieldBInput.placeholder = 'B 字段，留空则同 A';
    fieldBInput.spellcheck = false;
    const compareButton = el('button', 'ghost field-compare-btn', '字段对比');
    const jsonDisabled = bodyDiff.kind !== 'json';
    fieldAInput.disabled = jsonDisabled;
    fieldBInput.disabled = jsonDisabled;
    compareButton.disabled = jsonDisabled;

    toolbar.appendChild(el('span', 'tool-label field-label', '字段'));
    toolbar.appendChild(fieldAInput);
    toolbar.appendChild(fieldBInput);
    toolbar.appendChild(compareButton);

    const fieldResult = el('div', 'field-compare-result empty', jsonDisabled ? '当前响应不是 JSON，无法指定字段对比' : '输入 A/B JSON 字段路径后点击“字段对比”');
    wrap.appendChild(toolbar);
    wrap.appendChild(fieldResult);

    searchState.countEl = countEl;
    searchInput.addEventListener('input', () => {
      searchState.term = searchInput.value.trim();
      searchState.activeIndex = 0;
      repaintRawPanels(searchState, true);
    });
    prevButton.addEventListener('click', () => {
      if (!searchState.hits.length) return;
      searchState.activeIndex -= 1;
      refreshSearchHits(searchState, true);
    });
    nextButton.addEventListener('click', () => {
      if (!searchState.hits.length) return;
      searchState.activeIndex += 1;
      refreshSearchHits(searchState, true);
    });
    compareButton.addEventListener('click', () => {
      renderSelectedFieldCompare(bodyDiff, fieldAInput.value, fieldBInput.value, fieldResult);
    });
    fieldAInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') renderSelectedFieldCompare(bodyDiff, fieldAInput.value, fieldBInput.value, fieldResult);
    });
    fieldBInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') renderSelectedFieldCompare(bodyDiff, fieldAInput.value, fieldBInput.value, fieldResult);
    });
    return wrap;
  }

  function renderResponse(responseDiff) {
    const block = el('div', 'resp-card');
    block.appendChild(kvRow(responseDiff.status.status, '🟢 Status', responseDiff.status.a, responseDiff.status.b));
    block.appendChild(kvRow(responseDiff.timeMs.status, '⏱ 耗时 (ms)', responseDiff.timeMs.a, responseDiff.timeMs.b));
    block.appendChild(kvRow(responseDiff.ok.status, '🔁 ok', responseDiff.ok.a, responseDiff.ok.b));
    block.appendChild(kvRow(responseDiff.url.status, '📍 URL', responseDiff.url.a, responseDiff.url.b));

    // headers
    const hBlock = el('div', 'diff-block');
    const hh = el('div', 'diff-head');
    hh.appendChild(el('span', 'name', `📨 Response Headers (${responseDiff.headers.length})`));
    hBlock.appendChild(hh);
    if (!responseDiff.headers.length) {
      hBlock.appendChild(el('div', 'empty', '无响应头'));
    } else {
      for (const headerDiff of responseDiff.headers) {
        hBlock.appendChild(kvRow(headerDiff.status, headerDiff.key, headerDiff.a, headerDiff.b));
      }
    }
    block.appendChild(hBlock);

    // body
    const bodyBlock = el('div', 'diff-block');
    const bodyHead = el('div', 'diff-head');
    bodyHead.appendChild(el('span', 'name', `📦 Response Body (${responseDiff.body.kind || 'text'})`));
    let rawPanel = null;
    let treePanel = null;
    if (responseDiff.body.kind === 'json') {
      const toggle = el('button', 'ghost tab-toggle', '字段对比');
      toggle.dataset.view = 'tree';
      bodyHead.appendChild(toggle);
    }
    bodyBlock.appendChild(bodyHead);

    const searchState = { term: '', activeIndex: 0, hits: [], mode: responseDiff.body.kind === 'json' ? 'json' : 'text' };
    bodyBlock.appendChild(renderResponseBodyTools(responseDiff.body, searchState));
    rawPanel = renderRawBodyPanel(responseDiff.body.rawA, responseDiff.body.rawB, searchState.mode, searchState);
    rawPanel.classList.add('json-view-raw');
    bodyBlock.appendChild(rawPanel);

    if (responseDiff.body.kind === 'json') {
      treePanel = el('div', 'json-view-tree');
      treePanel.hidden = true;
      if (responseDiff.body.children) {
        treePanel.appendChild(renderTree(responseDiff.body, 0));
      } else {
        treePanel.appendChild(el('div', 'empty', '无字段可对比'));
      }
      bodyBlock.appendChild(treePanel);
      const toggle = bodyHead.querySelector('.tab-toggle');
      toggle.addEventListener('click', () => {
        const isTree = toggle.dataset.view === 'tree';
        toggle.dataset.view = isTree ? 'raw' : 'tree';
        toggle.textContent = isTree ? '格式化原文' : '字段对比';
        rawPanel.hidden = isTree;
        treePanel.hidden = !isTree;
      });
    }

    if (responseDiff.body.kind === 'lines' && responseDiff.body.children) {
      const linesPanel = el('div', 'line-diff-panel');
      linesPanel.appendChild(el('div', 'raw-panel-title', '逐行对比'));
      for (const lineDiff of responseDiff.body.children) {
        linesPanel.appendChild(kvRow(lineDiff.status, '#' + lineDiff.key, lineDiff.a, lineDiff.b));
      }
      bodyBlock.appendChild(linesPanel);
    }
    block.appendChild(bodyBlock);
    return block;
  }

  function showSummary(diff) {
    summaryEl.hidden = false;
    $('sumAdded').textContent = diff.summary.added;
    $('sumRemoved').textContent = diff.summary.removed;
    $('sumChanged').textContent = diff.summary.changed;
    $('sumSame').textContent = diff.summary.same;
  }

  function renderDiff(diff) {
    diffView.innerHTML = '';
    resultEl.hidden = false;
    diffView.appendChild(renderMethod(diff.method));
    diffView.appendChild(renderUrl(diff.url));
    diffView.appendChild(renderHeaders(diff.headers));
    diffView.appendChild(renderBody(diff.body));
    diffView.appendChild(renderAuth(diff.auth));
  }

  function doCompare() {
    clearError();
    try {
      const a = window.CurlParser.parseCurl(taA.value);
      const b = window.CurlParser.parseCurl(taB.value);
      const diff = window.Comparator.withSummary(window.Comparator.compare(a, b));
      showSummary(diff);
      renderDiff(diff);
      respSection.hidden = true;
      respView.innerHTML = '';
    } catch (e) {
      showError(e.message || String(e));
    }
  }

  // 通过 background service worker 发起请求，绕过 popup 内 fetch 的某些限制
  async function doRun() {
    clearError();
    try {
      const a = window.CurlParser.parseCurl(taA.value);
      const b = window.CurlParser.parseCurl(taB.value);
      const diff = window.Comparator.withSummary(window.Comparator.compare(a, b));
      showSummary(diff);
      renderDiff(diff);

      // 并行发起
      const [ra, rb] = await Promise.all([
        runOne(a, 'A'),
        runOne(b, 'B'),
      ]);
      const rdiff = window.ResponseComparator.compare(ra, rb);
      respSection.hidden = false;
      respMeta.textContent = `A: ${ra.status} (${ra.timeMs}ms) · B: ${rb.status} (${rb.timeMs}ms)`;
      respView.innerHTML = '';
      respView.appendChild(renderResponse(rdiff));
    } catch (e) {
      showError(e.message || String(e));
    }
  }

  function runOne(parsed, label) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      const headers = parsed.headers.reduce((acc, h) => {
        // 不要把一些浏览器/代理会自动加的伪 header 透传
        acc[h.name] = h.value;
        return acc;
      }, {});
      const init = { method: parsed.method, headers };
      if (parsed.body.raw != null && parsed.method !== 'GET' && parsed.method !== 'HEAD') {
        init.body = parsed.body.raw;
      }
      // 让 background 走 fetch，避免 popup 在某些环境下因 CORS 提前失败；
      // 仍由 background 返回完整响应头与 body
      chrome.runtime.sendMessage({ type: 'fetch', url: parsed.rawUrl, init, label }, async (resp) => {
        const t1 = performance.now();
        if (!resp || !resp.ok) {
          // 兜底直接在 popup 内 fetch
          try {
            const r = await fetch(parsed.rawUrl, init);
            const obj = await window.ResponseComparator.readResponse(r, Math.round(t1 - t0));
            resolve(obj);
          } catch (e) {
            resolve({
              status: 0, statusText: String(e && e.message || e), ok: false,
              url: parsed.rawUrl, redirected: false, timeMs: Math.round(t1 - t0),
              headers: [], body: { kind: 'text', raw: '', parsed: null },
            });
          }
          return;
        }
        const fakeResp = new Response(resp.body, {
          status: resp.status,
          statusText: resp.statusText,
          headers: resp.headers,
        });
        const obj = await window.ResponseComparator.readResponse(fakeResp, Math.round(t1 - t0));
        resolve(obj);
      });
    });
  }

  // 工具按钮
  function swap() {
    const a = taA.value, b = taB.value;
    taA.value = b; taB.value = a;
    const ba = baseA.value, bb = baseB.value;
    baseA.value = bb; baseB.value = ba;
    syncBaseFromCurl(taA, baseA, basePathA);
    syncBaseFromCurl(taB, baseB, basePathB);
    updateBaseStatus();
  }
  function loadDefault() {
    autoFillB = false;
    taA.value = DEFAULT_A;
    taB.value = DEFAULT_B;
    syncBaseFromCurl(taA, baseA, basePathA);
    syncBaseFromCurl(taB, baseB, basePathB);
    updateBaseStatus();
  }
  async function pasteInto(ta) {
    try {
      const text = await navigator.clipboard.readText();
      if (text) ta.value = text;
    } catch (e) { /* ignore */ }
  }
  function clearInto(ta) {
    ta.value = '';
    if (ta === taA) { baseA.value = ''; basePathA.textContent = ''; }
    if (ta === taB) { baseB.value = ''; basePathB.textContent = ''; }
    updateBaseStatus();
  }

  function buildReport(diff, rdiff) {
    const lines = [];
    lines.push('# API Double · Curl Diff 报告');
    lines.push('');
    lines.push(`汇总: +${diff.summary.added} −${diff.summary.removed} ≠${diff.summary.changed} =${diff.summary.same}`);
    lines.push('');
    lines.push('## Method');
    lines.push(`  A: ${diff.method.a}`);
    lines.push(`  B: ${diff.method.b}`);
    lines.push(`  状态: ${diff.method.status}`);
    lines.push('');
    lines.push('## URL');
    for (const f of ['scheme', 'host', 'port', 'path']) {
      lines.push(`  ${f}: A=${diff.url[f].a} | B=${diff.url[f].b} | ${diff.url[f].status}`);
    }
    lines.push('');
    lines.push('## Headers');
    for (const h of diff.headers) {
      lines.push(`  [${h.status}] ${h.key}: A=${stringify(h.a)} | B=${stringify(h.b)}`);
    }
    lines.push('');
    lines.push('## Body');
    lines.push(`  type: A=${diff.body.type.a} | B=${diff.body.type.b} | ${diff.body.type.status}`);
    if (diff.body.raw.a != null || diff.body.raw.b != null) {
      lines.push(`  raw 状态: ${diff.body.raw.status}`);
    }
    if (rdiff) {
      lines.push('');
      lines.push('## 响应');
      lines.push(`  A: ${rdiff.status.a} (${rdiff.timeMs.a}ms)`);
      lines.push(`  B: ${rdiff.status.b} (${rdiff.timeMs.b}ms)`);
    }
    return lines.join('\n');
  }

  // 双向同步：curl → URL, URL → curl
  function onCurlInput(ta, baseInput, suffixEl) {
    syncBaseFromCurl(ta, baseInput, suffixEl);
    updateBaseStatus();
  }
  function onBaseInput(ta, baseInput, suffixEl) {
    if (applyBaseToCurl(ta, baseInput.value)) {
      syncBaseFromCurl(ta, baseInput, suffixEl);
    }
    updateBaseStatus();
  }
  // 默认不自动填充 B，点击图标进入时 A/B 保持独立清空
  let autoFillB = false;
  taA.addEventListener('input', () => {
    onCurlInput(taA, baseA, basePathA);
    if (autoFillB && taA.value.trim() && !taB.value.trim()) {
      taB.value = taA.value;
      syncBaseFromCurl(taB, baseB, basePathB);
      updateBaseStatus();
    }
  });
  taB.addEventListener('input', () => {
    if (taB.value.trim() && autoFillB) {
      autoFillB = false;
    }
    onCurlInput(taB, baseB, basePathB);
  });
  baseA.addEventListener('input', () => onBaseInput(taA, baseA, basePathA));
  baseB.addEventListener('input', () => onBaseInput(taB, baseB, basePathB));
  // 失焦时把空值也同步进去
  baseA.addEventListener('blur', () => onBaseInput(taA, baseA, basePathA));
  baseB.addEventListener('blur', () => onBaseInput(taB, baseB, basePathB));

  document.addEventListener('click', (ev) => {
    // 折叠 / 展开 diff-block
    const head = ev.target.closest('.diff-head');
    if (head && !ev.target.closest('button')) {
      head.closest('.diff-block').classList.toggle('collapsed');
      return;
    }

    const t = ev.target.closest('button[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    if (act === 'compare') doCompare();
    else if (act === 'run') doRun();
    else if (act === 'swap') swap();
    else if (act === 'default') { loadDefault(); }
    else if (act === 'pasteA') {
      pasteInto(taA).then(() => {
        if (autoFillB && taA.value.trim() && !taB.value.trim()) {
          taB.value = taA.value;
          syncBaseFromCurl(taB, baseB, basePathB);
          updateBaseStatus();
        }
      });
    }
    else if (act === 'pasteB') pasteInto(taB);
    else if (act === 'clearA') clearInto(taA);
    else if (act === 'clearB') clearInto(taB);
    else if (act === 'copyDiff') {
      try {
        const a = window.CurlParser.parseCurl(taA.value);
        const b = window.CurlParser.parseCurl(taB.value);
        const diff = window.Comparator.withSummary(window.Comparator.compare(a, b));
        navigator.clipboard.writeText(buildReport(diff));
        t.textContent = '✓ 已复制';
        setTimeout(() => { t.textContent = '📋 复制 Diff 报告'; }, 1200);
      } catch (e) { showError(e.message || String(e)); }
    }
  });

  function resetWorkbench() {
    autoFillB = false;
    clearError();
    taA.value = '';
    taB.value = '';
    baseA.value = '';
    baseB.value = '';
    basePathA.textContent = '';
    basePathA.title = '';
    basePathB.textContent = '';
    basePathB.title = '';
    resultEl.hidden = true;
    diffView.innerHTML = '';
    summaryEl.hidden = true;
    respSection.hidden = true;
    respView.innerHTML = '';
    respMeta.textContent = '';
    updateBaseStatus();
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'resetWorkbench') resetWorkbench();
    });
  }

  // 启动时保持 A / B 清空，默认示例可通过按钮手动加载
  resetWorkbench();
})();
