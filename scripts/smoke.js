// scripts/smoke.js
// 在 Node 里跑解析器+对比器，看默认示例能否正确分出 4 类状态。
global.self = global;
require('../lib/curlParser.js');
require('../lib/comparator.js');
const { parseCurl } = global.self.CurlParser;
const { compare, withSummary, STATUS } = global.self.Comparator;

const A = `curl -X POST 'https://api.staging.example.com/v1/orders?trace=1' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer staging-token-abc' \\
  -H 'X-Region: us-east-1' \\
  -d '{
    "orderId": "ord_001",
    "amount": 1999,
    "currency": "USD",
    "items": [{ "sku": "A-001", "qty": 2 }],
    "customer": { "id": "cus_42", "tier": "gold" }
  }'`;

const B = `curl -X POST 'https://api.example.com/v1/orders?trace=1' \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer prod-token-xyz' \\
  -H 'X-Region: us-east-1' \\
  -d '{
    "orderId": "ord_001",
    "amount": 1999,
    "currency": "USD",
    "items": [{ "sku": "A-001", "qty": 2 }],
    "customer": { "id": "cus_42", "tier": "platinum" }
  }'`;

const a = parseCurl(A);
const b = parseCurl(B);
const diff = withSummary(compare(a, b));
console.log('A.method=', a.method, 'A.host=', a.url.host);
console.log('B.method=', b.method, 'B.host=', b.url.host);
console.log('A.headers=', a.headers.map(h=>h.name));
console.log('B.headers=', b.headers.map(h=>h.name));
console.log('A.body.type=', a.body.type, 'A.body.parsed.tier=', a.body.parsed.customer.tier);
console.log('B.body.type=', b.body.type, 'B.body.parsed.tier=', b.body.parsed.customer.tier);
console.log('---');
console.log('diff.method=', diff.method);
console.log('diff.url.host=', diff.url.host);
console.log('diff.url.scheme=', diff.url.scheme);
console.log('diff.url.path=', diff.url.path);
console.log('diff.headers:');
diff.headers.forEach(h => console.log('  ', h.status, h.key, '|', h.a, '|', h.b));
console.log('diff.body.type=', diff.body.type);
console.log('diff.body.parsed.children:');
diff.body.parsed.children.forEach(c => console.log('  ', c.status, c.key, '|', JSON.stringify(c.a), '|', JSON.stringify(c.b)));
console.log('summary=', diff.summary);

// 断言
function assert(cond, msg) { if (!cond) { console.error('❌', msg); process.exit(1); } else { console.log('✓', msg); } }
assert(diff.method.status === STATUS.SAME, 'method 应一致');
assert(diff.url.host.status === STATUS.DIFF, 'host 应不同');
assert(diff.url.scheme.status === STATUS.SAME, 'scheme 应一致');
assert(diff.url.path.status === STATUS.SAME, 'path 应一致');
assert(diff.url.port.status === STATUS.SAME, 'port 都缺省应一致');
assert(diff.headers.find(h => h.key.toLowerCase() === 'authorization' && h.status === STATUS.DIFF), 'Authorization 应不同');
assert(diff.headers.find(h => h.key.toLowerCase() === 'x-region' && h.status === STATUS.SAME), 'X-Region 应一致');
assert(diff.headers.find(h => h.key.toLowerCase() === 'content-type' && h.status === STATUS.SAME), 'Content-Type 应一致');
assert(diff.body.parsed.children.find(c => c.key === 'customer' && c.status === STATUS.CONTEXT), 'customer 是 context');
const tier = diff.body.parsed.children.find(c => c.key === 'customer').children.find(c => c.key === 'tier');
assert(tier.status === STATUS.DIFF, 'customer.tier 应不同');
assert(diff.summary.changed >= 2, '至少有 host + Authorization + tier 三处变更');
