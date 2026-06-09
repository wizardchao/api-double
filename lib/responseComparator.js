// lib/responseComparator.js
// 把两个 fetch 的 Response 转成结构化对象，再做字段级 diff。

(function (global) {
  'use strict';

  const STATUS = global.Comparator.STATUS;

  function leaf(a, b) {
    if (a === undefined && b === undefined) return { status: STATUS.SAME, a, b };
    if (a === undefined) return { status: STATUS.ONLY_B, a, b };
    if (b === undefined) return { status: STATUS.ONLY_A, a, b };
    if (a === b) return { status: STATUS.SAME, a, b };
    return { status: STATUS.DIFF, a, b };
  }

  async function readResponse(resp, timeMs) {
    const headers = [];
    resp.headers.forEach((v, k) => headers.push({ name: k, value: v }));
    const ct = resp.headers.get('content-type') || '';
    let bodyKind = 'text';
    let parsed = null;
    let raw = '';
    try {
      raw = await resp.text();
    } catch (e) {
      raw = '';
    }
    if (raw && (/json/i.test(ct) || /^[\s\r\n]*[\[{]/.test(raw))) {
      try {
        parsed = JSON.parse(raw);
        bodyKind = 'json';
      } catch (e) { /* fall through */ }
    }
    return {
      status: resp.status,
      statusText: resp.statusText,
      ok: resp.ok,
      url: resp.url,
      redirected: resp.redirected,
      timeMs,
      headers,
      body: { kind: bodyKind, raw, parsed },
    };
  }

  function diffRespHeaders(a, b) {
    const aMap = new Map(a.map((h) => [h.name.toLowerCase(), h.value]));
    const bMap = new Map(b.map((h) => [h.name.toLowerCase(), h.value]));
    const names = new Set([...aMap.keys(), ...bMap.keys()]);
    const out = [];
    for (const k of names) {
      const av = aMap.get(k), bv = bMap.get(k);
      if (av === undefined) out.push({ key: k, status: STATUS.ONLY_B, a: '', b: bv });
      else if (bv === undefined) out.push({ key: k, status: STATUS.ONLY_A, a: av, b: '' });
      else if (av === bv) out.push({ key: k, status: STATUS.SAME, a: av, b: bv });
      else out.push({ key: k, status: STATUS.DIFF, a: av, b: bv });
    }
    out.sort((x, y) => {
      const order = { [STATUS.ONLY_A]: 0, [STATUS.ONLY_B]: 1, [STATUS.DIFF]: 2, [STATUS.SAME]: 3 };
      return order[x.status] - order[y.status];
    });
    return out;
  }

  function diffBody(aBody, bBody) {
    if (aBody.kind === 'json' && bBody.kind === 'json' && aBody.parsed != null && bBody.parsed != null) {
      const tree = global.Comparator.diffTree(aBody.parsed, bBody.parsed);
      return {
        kind: 'json',
        status: tree.status,
        children: tree.children,
        rawA: aBody.raw,
        rawB: bBody.raw,
        parsedA: aBody.parsed,
        parsedB: bBody.parsed,
      };
    }
    // 文本逐行 diff
    return {
      ...lineDiff(aBody.raw, bBody.raw),
      rawA: aBody.raw,
      rawB: bBody.raw,
    };
  }

  function lineDiff(a, b) {
    const aLines = (a || '').split(/\r?\n/);
    const bLines = (b || '').split(/\r?\n/);
    const max = Math.max(aLines.length, bLines.length);
    const rows = [];
    let sa = 0, sb = 0, sd = 0;
    for (let i = 0; i < max; i++) {
      const av = aLines[i];
      const bv = bLines[i];
      let status;
      if (av === undefined) status = STATUS.ONLY_B;
      else if (bv === undefined) status = STATUS.ONLY_A;
      else if (av === bv) status = STATUS.SAME;
      else status = STATUS.DIFF;
      if (status === STATUS.SAME) sa++;
      else if (status === STATUS.DIFF) sd++;
      else if (status === STATUS.ONLY_A) sa++;
      else sb++;
      rows.push({ key: String(i + 1), status, a: av, b: bv });
    }
    return { status: STATUS.CONTEXT, kind: 'lines', children: rows, same: sa, changed: sd };
  }

  function compare(a, b) {
    return {
      status: leaf(a.status, b.status),
      statusText: leaf(a.statusText, b.statusText),
      ok: leaf(a.ok, b.ok),
      timeMs: leaf(a.timeMs, b.timeMs),
      url: leaf(a.url, b.url),
      headers: diffRespHeaders(a.headers, b.headers),
      body: diffBody(a.body, b.body),
    };
  }

  global.ResponseComparator = { readResponse, compare, lineDiff, diffBody };
})(typeof self !== 'undefined' ? self : globalThis);
