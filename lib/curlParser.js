// lib/curlParser.js
// 把一段 curl 文本解析为结构化对象，便于字段级 diff。
// 输出的对象大致为：
// {
//   method: 'POST',
//   rawUrl: 'https://api.example.com/v1/users?x=1',
//   url: { scheme, host, port, path, query:{k:v}, base:'scheme://host:port' },
//   headers: [{name, value}],
//   body: { raw, type:'json'|'text'|'form'|'multipart', parsed: any },
//   auth: { user, password } | null,
//   flags: [...]
// }

(function (global) {
  'use strict';

  /** 把 curl 文本先按反斜杠续行合并，再按 shell 规则分词。 */
  function tokenize(input) {
    if (!input) return [];
    // 1) 合并行尾反斜杠续行
    const joined = input.replace(/\\\r?\n/g, ' ');
    // 2) 用一个能识别单/双引号与转义的分词器
    const out = [];
    let i = 0;
    let buf = '';
    let quote = null; // 当前引号状态 ' " 或 null
    while (i < joined.length) {
      const c = joined[i];
      if (quote) {
        if (c === '\\' && quote === '"' && i + 1 < joined.length) {
          buf += joined[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          quote = null;
          i++;
          continue;
        }
        buf += c;
        i++;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        i++;
        continue;
      }
      if (/\s/.test(c)) {
        if (buf.length) {
          out.push(buf);
          buf = '';
        }
        i++;
        continue;
      }
      buf += c;
      i++;
    }
    if (buf.length) out.push(buf);
    return out;
  }

  function tryParseJson(s) {
    if (typeof s !== 'string') return null;
    const t = s.trim();
    if (!t) return null;
    if (!/^[\{\[]/.test(t)) return null;
    try {
      return JSON.parse(t);
    } catch (e) {
      return null;
    }
  }

  function parseQuery(qs) {
    const out = {};
    if (!qs) return out;
    // 不引入 URLSearchParams 以便 service worker 兼容性更稳
    const parts = qs.split('&').filter(Boolean);
    for (const part of parts) {
      const eq = part.indexOf('=');
      const k = decodeURIComponent(eq === -1 ? part : part.slice(0, eq));
      const v = decodeURIComponent(eq === -1 ? '' : part.slice(eq + 1));
      out[k] = v;
    }
    return out;
  }

  function splitUrl(rawUrl) {
    if (!rawUrl) {
      return { scheme: '', host: '', port: '', path: '', query: {}, base: '' };
    }
    let url;
    try {
      url = new URL(rawUrl);
    } catch (e) {
      return { scheme: '', host: rawUrl, port: '', path: '', query: {}, base: rawUrl };
    }
    const query = {};
    url.searchParams.forEach((v, k) => {
      query[k] = v;
    });
    return {
      scheme: url.protocol.replace(':', ''),
      host: url.hostname,
      port: url.port,
      path: url.pathname || '/',
      query,
      base: `${url.protocol}//${url.host}`,
      raw: rawUrl,
    };
  }

  function parseCurl(input) {
    const tokens = tokenize(input);
    if (!tokens.length) {
      throw new Error('curl 内容为空');
    }
    // 兼容 "curl '...'" / "curl -X POST ..." / 直接以 http 开头的裸 URL
    let idx = 0;
    if (tokens[0] && /^(curl|httpie)$/i.test(tokens[0])) idx = 1;

    let method = null;
    let rawUrl = null;
    const headers = [];
    let bodyRaw = null;
    let bodyFlag = null;
    let user = null;
    let password = null;
    const flags = [];

    while (idx < tokens.length) {
      const t = tokens[idx];
      const next = () => tokens[++idx];

      if (t === '-X' || t === '--request') {
        method = next();
      } else if (t === '-H' || t === '--header') {
        const h = next();
        const ci = h.indexOf(':');
        if (ci > 0) {
          headers.push({
            name: h.slice(0, ci).trim(),
            value: h.slice(ci + 1).trim(),
          });
        } else {
          flags.push({ name: t, value: h });
        }
      } else if (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary' || t === '--data-urlencode') {
        bodyFlag = t;
        bodyRaw = next();
      } else if (t === '-u' || t === '--user') {
        const v = next();
        const ci = v.indexOf(':');
        user = ci === -1 ? v : v.slice(0, ci);
        password = ci === -1 ? '' : v.slice(ci + 1);
      } else if (t === '--url') {
        rawUrl = next();
      } else if (t === '-F' || t === '--form') {
        bodyFlag = t;
        bodyRaw = next();
      } else if (t === '-G' || t === '--get') {
        // GET with body → 把 body 拼到 URL，简化处理：把 method 强制为 GET
        method = method || 'GET';
        flags.push({ name: t });
      } else if (t === '--compressed' || t === '-k' || t === '--insecure' || t === '-L' || t === '--location' || t === '-i' || t === '--include' || t === '-s' || t === '--silent' || t === '-v' || t === '--verbose') {
        flags.push({ name: t });
      } else if (t.startsWith('-')) {
        // 不识别的 flag：尝试把下一个 token 当作 value 吞掉（避免被误认成 URL）
        const v = next();
        flags.push({ name: t, value: v });
        continue;
      } else {
        // 第一个非 flag token 视为 URL
        if (!rawUrl) rawUrl = t;
        else flags.push({ name: 'arg', value: t });
      }
      idx++;
    }

    if (!rawUrl) {
      throw new Error('未在 curl 中找到 URL');
    }

    // 自动判断 body 类型
    let bodyType = 'none';
    let bodyParsed = null;
    if (bodyRaw != null) {
      if (bodyFlag === '-F' || bodyFlag === '--form') {
        bodyType = 'multipart';
      } else if (/^\w+=/.test(bodyRaw) && bodyRaw.includes('&')) {
        bodyType = 'form';
        bodyParsed = parseQuery(bodyRaw.replace(/^\?/, ''));
      } else {
        const j = tryParseJson(bodyRaw);
        if (j !== null) {
          bodyType = 'json';
          bodyParsed = j;
        } else {
          bodyType = 'text';
          bodyParsed = bodyRaw;
        }
      }
    }

    if (!method) {
      method = bodyRaw ? 'POST' : 'GET';
    }

    const urlObj = splitUrl(rawUrl);

    return {
      method: method.toUpperCase(),
      rawUrl,
      url: urlObj,
      headers,
      body: {
        raw: bodyRaw,
        type: bodyType,
        parsed: bodyParsed,
        flag: bodyFlag,
      },
      auth: user != null ? { user, password } : null,
      flags,
    };
  }

  global.CurlParser = { parseCurl, tokenize, splitUrl, parseQuery };
})(typeof self !== 'undefined' ? self : globalThis);
