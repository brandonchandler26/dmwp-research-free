// Node check of the table sorter's number parsing: node tests/test_tablekit.js
const fs = require('fs'); const src = fs.readFileSync(__dirname + '/../src/tablekit.js', 'utf8');
global.debounce = f => f; eval(src.replace('const TK =', 'global.TK ='));
const cases = { '+1.60%': 1.6, '−$22.5M': -22.5e6, '$1,001 - $15,000': 1001, 'Over $50,000,000': 5e7, '2026-11-25': null, 'S&P 500 GSPC': null, '(3.1)': -3.1, '+$41.2M': 41.2e6,
  '7,297.49': 7297.49, '$2.13T': 2.13e12, '8:30 AM': null, '—': null, '25 bp': 25, 'Nasdaq-100': null, '10.0M': 1e7, '0.04%': 0.04 };
let bad = 0;
for (const [k, v] of Object.entries(cases)) { const g = TK.num(k); const ok = v === null ? g === null : Math.abs(g - v) < 1e-6 * Math.max(1, Math.abs(v)); console.log((ok ? 'PASS ' : 'FAIL ') + JSON.stringify(k) + ' -> ' + g); if (!ok) bad++; }
process.exitCode = bad ? 1 : 0;
