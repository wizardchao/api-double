// lib/comparator.js
// 字段级 diff，颜色状态用统一枚举：
//   'same'    绿 - 完全一致
//   'diff'    黄 - 两侧都有但值不同
//   'onlyA'   红 - 仅 A 有
//   'onlyB'   红 - 仅 B 有
//   'context' 灰 - 公共结构容器，不算差异
//   'extra'   灰 - 数组等容器中的额外项提示

(function (global) {
  'use strict';

  const STATUS = {
    SAME: 'same',
    DIFF: 'diff',
    ONLY_A: 'onlyA',
    ONLY_B: 'onlyB',
    CONTEXT: 'context',
    EXTRA: 'extra',
  };

  function isObject(v) {
    return v && typeof v === 'object' && !Array.isArray(v);
  }

  function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (a == null || b == null) return a === b;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    if (isObject(a) && isObject(b)) {
      const ak = Object.keys(a), bk = Object.keys(b);
      if (ak.length !== bk.length) return false;
      for (const k of ak) {
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEqual(a[k], b[k])) return false;
      }
      return true;
    }
    return false;
  }

  function leaf(a, b) {
    if (a === undefined && b === undefined) return { status: STATUS.SAME, a, b };
    if (a === undefined) return { status: STATUS.ONLY_B, a, b };
    if (b === undefined) return { status: STATUS.ONLY_A, a, b };
    if (deepEqual(a, b)) return { status: STATUS.SAME, a, b };
    return { status: STATUS.DIFF, a, b };
  }

  // 递归对比 JSON-like 结构
  function diffTree(a, b) {
    if (Array.isArray(a) && Array.isArray(b)) {
      const len = Math.max(a.length, b.length);
      const children = [];
      for (let i = 0; i < len; i++) {
        children.push({ key: `[${i}]`, ...diffTree(a[i], b[i]) });
      }
      return { status: STATUS.CONTEXT, kind: 'array', children };
    }
    if (isObject(a) && isObject(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      const children = [];
      for (const k of keys) {
        children.push({ key: k, ...diffTree(a[k], b[k]) });
      }
      return { status: STATUS.CONTEXT, kind: 'object', children };
    }
    return leaf(a, b);
  }

  function diffHeaders(aHeaders, bHeaders) {
    // 视作有序列表，但以 name 为主键做对比
    const aMap = new Map();
    const bMap = new Map();
    aHeaders.forEach((h) => aMap.set(h.name.toLowerCase(), h));
    bHeaders.forEach((h) => bMap.set(h.name.toLowerCase(), h));

    const names = new Set([...aMap.keys(), ...bMap.keys()]);
    const out = [];
    for (const k of names) {
      const a = aMap.get(k);
      const b = bMap.get(k);
      const displayName = (a && a.name) || (b && b.name) || k;
      if (!a) {
        out.push({ key: displayName, status: STATUS.ONLY_B, a: undefined, b: b.value });
      } else if (!b) {
        out.push({ key: displayName, status: STATUS.ONLY_A, a: a.value, b: undefined });
      } else {
        // header 名字比较大小写不敏感；value 比较做 trim
        const av = (a.value || '').trim();
        const bv = (b.value || '').trim();
        if (av === bv) {
          out.push({ key: displayName, status: STATUS.SAME, a: av, b: bv });
        } else {
          out.push({ key: displayName, status: STATUS.DIFF, a: av, b: bv });
        }
      }
    }
    // 顺序也保留原顺序以便于人眼查看
    out.sort((x, y) => {
      const order = { [STATUS.ONLY_A]: 0, [STATUS.ONLY_B]: 1, [STATUS.DIFF]: 2, [STATUS.SAME]: 3 };
      return order[x.status] - order[y.status];
    });
    return out;
  }

  function diffUrl(aUrl, bUrl) {
    return {
      scheme: leaf(aUrl.scheme, bUrl.scheme),
      host: leaf(aUrl.host, bUrl.host),
      port: leaf(aUrl.port, bUrl.port),
      path: leaf(aUrl.path, bUrl.path),
      base: leaf(aUrl.base, bUrl.base),
      query: diffQuery(aUrl.query || {}, bUrl.query || {}),
      raw: leaf(aUrl.raw, bUrl.raw),
    };
  }

  function diffQuery(a, b) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    const out = [];
    for (const k of keys) {
      const av = a[k], bv = b[k];
      if (av === undefined) {
        out.push({ key: k, status: STATUS.ONLY_B, a: undefined, b: bv });
      } else if (bv === undefined) {
        out.push({ key: k, status: STATUS.ONLY_A, a: av, b: undefined });
      } else if (av === bv) {
        out.push({ key: k, status: STATUS.SAME, a: av, b: bv });
      } else {
        out.push({ key: k, status: STATUS.DIFF, a: av, b: bv });
      }
    }
    out.sort((x, y) => {
      const order = { [STATUS.ONLY_A]: 0, [STATUS.ONLY_B]: 1, [STATUS.DIFF]: 2, [STATUS.SAME]: 3 };
      return order[x.status] - order[y.status];
    });
    return out;
  }

  function diffBody(aBody, bBody) {
    const out = {
      type: leaf(aBody.type, bBody.type),
      flag: leaf(aBody.flag, bBody.flag),
      raw: leaf(aBody.raw, bBody.raw),
      parsed: null,
    };
    // 尝试同时做树状对比
    const aIsObj = isObject(aBody.parsed) || Array.isArray(aBody.parsed);
    const bIsObj = isObject(bBody.parsed) || Array.isArray(bBody.parsed);
    if (aIsObj && bIsObj) {
      out.parsed = diffTree(aBody.parsed, bBody.parsed);
    } else {
      out.parsed = leaf(aBody.parsed, bBody.parsed);
    }
    return out;
  }

  function summarize(diff) {
    let added = 0, removed = 0, changed = 0, same = 0;
    const walk = (n) => {
      if (!n) return;
      if (typeof n.status === 'string') {
        if (n.status === STATUS.ONLY_A) removed++;
        else if (n.status === STATUS.ONLY_B) added++;
        else if (n.status === STATUS.DIFF) changed++;
        else if (n.status === STATUS.SAME) same++;
      }
      if (Array.isArray(n.children)) n.children.forEach(walk);
    };
    // 顶层逐字段扫一遍
    walk(diff.method);
    walk(diff.url);
    walk(diff.body && diff.body.type);
    walk(diff.body && diff.body.flag);
    walk(diff.body && diff.body.raw);
    walk(diff.body && diff.body.parsed);
    walk(diff.auth);
    // 列表/树（headers / url.query）走里面 children
    if (Array.isArray(diff.headers)) diff.headers.forEach(walk);
    if (diff.url && Array.isArray(diff.url.query)) diff.url.query.forEach(walk);
    return { added, removed, changed, same };
  }

  function compare(parsedA, parsedB) {
    return {
      method: leaf(parsedA.method, parsedB.method),
      url: diffUrl(parsedA.url, parsedB.url),
      headers: diffHeaders(parsedA.headers, parsedB.headers),
      body: diffBody(parsedA.body, parsedB.body),
      auth: leaf(parsedA.auth, parsedB.auth),
      summary: null,
    };
  }

  // 给一个 diff 打 summary
  function withSummary(diff) {
    diff.summary = summarize(diff);
    return diff;
  }

  global.Comparator = { compare, withSummary, diffTree, diffHeaders, diffUrl, diffBody, STATUS };
})(typeof self !== 'undefined' ? self : globalThis);
