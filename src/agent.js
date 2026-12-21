/* ===== Ask Jeeves — research agent + shared memory =====
   Any question, any depth. The AI works in rounds: it pulls FMP data, sees what came back, pulls more, and runs its own
   JavaScript over the FULL datasets (in a locked sandbox: no network, no storage, no keys), then writes the answer with
   tables and charts built from those results. Numbers come only from FMP or from the AI's code run on FMP data.
   Memory: after each question the AI writes short, reusable lessons (which endpoints worked, field units, fund universes,
   analysis recipes, corrections) to memory/jeeves.json in the repo. The relevant ones go into the next question's prompt,
   so every model, free or paid, gets better the more Jeeves is used. The repo is public: lessons are market methods only. */

const JA = { busy: false, stop: false, runs: {}, maxCalls: 400, pool: 8 };
const jaCfg = () => { const c = jvAiCfg(); c.agent = Object.assign({ rounds: 8, mem: true }, c.agent || {}); return c.agent; };

/* ---------- prompt ---------- */
function jaCatalog() {
  return Object.entries(JV_CAT || {}).map(([ep, x]) => `${ep} | e.g. ${JSON.stringify(x.p)} | ${(x.f || []).join(',')}`).join('\n');
}
function jaSys(mem) {
  const today = new Date().toISOString().slice(0, 10);
  return `You are Jeeves, a research agent inside a wealth advisor's market-research terminal. You answer ANY market-data question by pulling data from the Financial Modeling Prep (FMP) "stable" API and analyzing it with code. You never state a market number from memory: every figure must come from data you fetched this session or from your own code run on it. Today is ${today}. Market data only, never client or personal information.

HOW YOU WORK — rounds. Each reply is ONE JSON object:
{"thinking": "one or two sentences: what you're doing this round and why (shown to the user)",
 "fetch": [ {"id": "d1", "ep": "endpoint", "p": {params}, "each": ["SYM1","SYM2"] (optional: run once per symbol, sets p.symbol; rows get "_sym"), "fields": ["keep", "only", "these"] (optional), "list": max rows (optional), "label": "short label"} ],
 "compute": [ {"id": "c1", "code": "JavaScript function body. DATA.d1 is the array of rows; DATA.c1… earlier results. Helpers in H. return a JSON-able value."} ],
 "final": null}
The app runs every fetch, then every compute (in order, same round), and shows you the results next round. Ids must be new each round (d1, d2… c1, c2…). Up to 12 fetches per round; "each" takes up to 100 symbols. Big results are previewed to you, but compute sees ALL rows, so do overlaps, joins, rankings, attributions, growth rates, correlations in compute rather than by reading. Be efficient: fetch everything you can foresee needing in the same round.

When you have enough, reply with ONLY final (no fetch/compute in that reply):
{"thinking": "...", "final": {
  "title": "short title",
  "answer": "The analysis in plain English. Lead with the answer. Use '## ' headings, '- ' bullets, **bold**. Put the source id after every figure, like [d3] or [c2]. Say 'calculated' for figures your code derived and 'approximate'/'hypothetical' where a method is an approximation (e.g. current weights × YTD return is not true attribution). Note data gaps plainly. No investment advice, no filler.",
  "tables": [ {"title": "...", "from": "c2", "columns": ["key", {"key": "ytd", "label": "YTD", "fmt": "pct"}], "limit": 50} ],
  "charts": [ {"title": "...", "type": "bar" | "line", "from": "c3", "x": "key", "y": ["value"], "fmt": "pct"} ],
  "followups": ["2-4 good next questions"],
  "memory": [ {"kind": "tip" | "recipe" | "universe", "text": "...", "tags": ["words"]} ] }}
fmt: "pct" (already in percent units, 12.3 → 12.3%), "frac" (fraction, 0.123 → 12.3%), "usd", "big" ($1.2B), "num", "int", "text". "from" must be a compute or fetch id whose value is an array of objects.

MEMORY — what you write in final.memory is saved and shown to future runs (any model). Write 0–5 short lessons that will make the NEXT question faster or more accurate: endpoints/params that worked or failed and why; field meanings and units (e.g. whether a field is percent or fraction); universes you established with an as-of date (e.g. "Active large-cap growth ETFs by issuer as of ${today}: …"); a recipe for an analysis type; a correction to a lesson below that proved wrong. NEVER store market values as facts (prices, returns, weights go stale; they must be re-fetched), never opinions or recommendations, never anything about a person or client. One idea per lesson, under 300 characters.

COMPUTE SANDBOX: no network, no DOM, no storage, 10-second limit. async/await allowed. H has: sum(a), avg(a), median(a), stdev(a), min(a), max(a), round(x,d), pct(now,then) (percent change), cagr(start,end,years), corr(a,b), uniq(a), by(field) (accessor), groupBy(rows,keyOrFn), countBy(rows,keyOrFn), keyBy(rows,keyOrFn), sortBy(rows,keyOrFn,desc), top(rows,keyOrFn,n), overlap({name:[items]}) → [{item,count,in:[names]}] sorted by count, join(a,b,keyA,keyB) (left join, b's fields added), pick(rows,[fields]), num(x) (parse numbers like "12.3%").

SPECIAL ENDPOINTS (computed by the app):
- "toolret" p {symbol}: total & price returns 1D, 1M, 3M, 6M, YTD, 1Y, 3Y/5Y/10Y annualized, from daily closes (better than stock-price-change for total return; fractions: 0.12 = 12%).
- "tooltech" p {symbol}: 52-week high/low, SMA 50/200, RSI 14, distance from each.
- "transcript" p {symbol}, "filter": {"keyword": "words", "year": n, "quarter": n}: earnings-call paragraphs mentioning the keyword (latest call if no year).
- "fpe" p {symbol}: forward P/E = price ÷ next-fiscal-year consensus EPS.
Use real symbols (indexes ^GSPC ^IXIC ^DJI ^VIX ^TNX; ETFs by ticker). For statements use "period": "annual"|"quarter" and "limit". Dates YYYY-MM-DD. If a call fails or returns nothing, try another endpoint or params; search-name / search-symbol / company-screener find symbols you don't know; etf/info gives an ETF's issuer, AUM, expense ratio; etf/holdings its full holdings.

ENDPOINTS THIS SUBSCRIPTION HAS (params are examples; then the fields that come back). Other FMP stable endpoints usually work too:
${jaCatalog()}
Also: ratios, key-metrics (history; symbol, period, limit), profile (sector, industry, description), stock-price-change, historical-price-eod/full (symbol, from, to).`;
}
function jaMemText(hits) {
  if (!hits.length) return '';
  return `\n\nJEEVES MEMORY — lessons saved from earlier questions (verify; re-fetch any numbers; "you" = the advisor's own corrections, which outrank everything):\n${hits.map(m => `[m:${m.id}] (${m.kind}${m.by === 'you' ? ', from the advisor' : ''}, ${String(m.at).slice(0, 10)}${m.votes ? `, ${m.votes > 0 ? '+' : ''}${m.votes}` : ''}) ${m.text}`).join('\n')}`;
}
function jaUser(q, turns, forceFinal, page) {
  let hist = turns.map((t, i) => `--- ROUND ${i + 1} — you sent:\n${JSON.stringify(t.sent)}\n--- RESULTS:\n${t.obs}`);
  // keep the conversation inside a sane size: shrink the oldest results first
  let size = hist.reduce((a, h) => a + h.length, 0);
  for (let i = 0; i < hist.length - 1 && size > 140000; i++) { const cut = hist[i].slice(0, 2500) + '\n…(older results trimmed; the data is still in DATA for compute)'; size -= hist[i].length - cut.length; hist[i] = cut; }
  return `${page ? page.intro + '\n\n' : ''}QUESTION: ${q}\n\n${hist.length ? hist.join('\n\n') + '\n\n' : ''}${forceFinal ? 'You are out of rounds. Reply now with final only, from what you have, and say what is missing.' : `Round ${turns.length + 1}: reply with one JSON object.`}`;
}

/* ---------- fetch executor (shared cache across AIs; pooled) ---------- */
async function jaPool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const j = i++; out[j] = await fn(items[j], j); } })); return out; }
async function jaOne(S, ep, p) {
  const key = ep + '|' + JSON.stringify(p);
  if (!S.cache.has(key)) {
    if (++S.calls > JA.maxCalls) throw new Error(`call budget (${JA.maxCalls}) for this question used up`);
    S.cache.set(key, (async () => {
      if (['toolret', 'tooltech', 'transcript', 'fpe'].includes(ep)) {
        const st = { ep, p: { ...p }, filter: p._filter || {}, label: ep }; delete st.p._filter;
        await jvRun({ steps: [st] }); if (!st.ok && st.err) throw new Error(st.err);
        return { rows: st.rows || [], via: st.via || 'Calculated by the tool' };
      }
      return jvFetch(ep, jvFillDates(p));
    })());
  }
  return S.cache.get(key);
}
async function jaFetchItem(S, A, f) {
  const id = String(f.id || 'd' + (Object.keys(A.data).length + 1)).replace(/[^\w]/g, '');
  const ep = String(f.ep || '').replace(/^\/+|^stable\//g, '');
  const ds = { id, ep, p: f.p || {}, each: Array.isArray(f.each) ? f.each.slice(0, 100).map(s => String(s).toUpperCase()) : null, label: f.label || ep, rows: [], errs: [] };
  if (!ep) { ds.errs.push('no endpoint'); A.data[id] = ds; return ds; }
  const p0 = { ...(f.p || {}) }; if (f.filter) p0._filter = f.filter;
  const syms = ds.each || [null];
  const res = await jaPool(syms, JA.pool, async sym => {
    try { const r = await jaOne(S, ep, sym ? { ...p0, symbol: sym } : p0); return { sym, r }; } catch (e) { return { sym, err: e.message }; }
  });
  for (const x of res) {
    if (x.err) { ds.errs.push((x.sym ? x.sym + ': ' : '') + x.err); continue; }
    ds.via = x.r.via; let rows = (x.r.rows || []).filter(r => r && typeof r === 'object');
    if (x.sym) rows = rows.map(r => ({ _sym: x.sym, ...r }));
    ds.rows.push(...rows);
  }
  if (Array.isArray(f.fields) && f.fields.length) { const keep = new Set([...f.fields, 'symbol', '_sym', 'date']); ds.rows = ds.rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => keep.has(k)))); }
  if (f.list && !ds.each) ds.rows = ds.rows.slice(0, +f.list);
  ds.rows = ds.rows.slice(0, 20000);
  A.data[id] = ds; A.calls++;
  return ds;
}
function jaPreview(rows, max = 7000) {
  const clip = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && v.length > 280 ? v.slice(0, 280) + '…' : v]));
  const all = JSON.stringify(rows.map(clip));
  if (all.length <= max) return all;
  let n = rows.length; let s = all;
  while (n > 3 && s.length > max) { n = Math.floor(n / 2); s = JSON.stringify(rows.slice(0, n).map(clip)); }
  return s.slice(0, max) + ` …(preview: first ${n} of ${rows.length} rows; use compute for the rest)`;
}
function jaObsData(ds) {
  const fields = [...new Set(ds.rows.slice(0, 50).flatMap(r => Object.keys(r)))];
  return `[${ds.id}] ${ds.ep} ${JSON.stringify(ds.p)}${ds.each ? ` each ${ds.each.length} symbols` : ''} → ${ds.rows.length} rows${ds.via ? ' (' + ds.via + ')' : ''}${ds.errs.length ? `; errors: ${ds.errs.slice(0, 6).join(' | ')}${ds.errs.length > 6 ? ` (+${ds.errs.length - 6} more)` : ''}` : ''}${ds.rows.length ? `\nfields: ${fields.join(', ')}\n${jaPreview(ds.rows)}` : ''}`;
}

/* ---------- compute sandbox: sandboxed iframe (opaque origin) + CSP with no network ---------- */
const JA_HELPERS = `const H={};H.num=x=>typeof x==='number'?x:x==null?NaN:+String(x).replace(/[%,$\\s]/g,'');H.sum=a=>a.reduce((s,x)=>s+(+x||0),0);H.avg=a=>{a=a.filter(x=>x!=null&&isFinite(x));return a.length?H.sum(a)/a.length:null};H.median=a=>{a=a.filter(x=>x!=null&&isFinite(x)).sort((x,y)=>x-y);const n=a.length;return n?(n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2):null};H.stdev=a=>{a=a.filter(x=>x!=null&&isFinite(x));const m=H.avg(a);return a.length>1?Math.sqrt(H.sum(a.map(x=>(x-m)**2))/(a.length-1)):null};H.min=a=>Math.min(...a.filter(x=>x!=null&&isFinite(x)));H.max=a=>Math.max(...a.filter(x=>x!=null&&isFinite(x)));H.round=(x,d=2)=>x==null?null:Math.round(x*10**d)/10**d;H.pct=(a,b)=>b?(a/b-1)*100:null;H.cagr=(s,e,y)=>s>0&&y>0?((e/s)**(1/y)-1)*100:null;H.corr=(a,b)=>{const n=Math.min(a.length,b.length);if(n<3)return null;const ma=H.avg(a.slice(0,n)),mb=H.avg(b.slice(0,n));let x=0,y=0,z=0;for(let i=0;i<n;i++){x+=(a[i]-ma)*(b[i]-mb);y+=(a[i]-ma)**2;z+=(b[i]-mb)**2}return x/Math.sqrt(y*z)};H.uniq=a=>[...new Set(a)];H.by=k=>typeof k==='function'?k:r=>r[k];H.groupBy=(r,k)=>{const f=H.by(k),o={};for(const x of r){const g=f(x);(o[g]=o[g]||[]).push(x)}return o};H.countBy=(r,k)=>{const f=H.by(k),o={};for(const x of r){const g=f(x);o[g]=(o[g]||0)+1}return o};H.keyBy=(r,k)=>{const f=H.by(k),o={};for(const x of r)o[f(x)]=x;return o};H.sortBy=(r,k,d)=>{const f=H.by(k);return [...r].sort((a,b)=>{const x=f(a),y=f(b);return (x>y?1:x<y?-1:0)*(d?-1:1)})};H.top=(r,k,n=10)=>H.sortBy(r,k,true).slice(0,n);H.overlap=o=>{const m={};for(const[name,items]of Object.entries(o))for(const it of new Set(items)){(m[it]=m[it]||[]).push(name)}return Object.entries(m).map(([item,inn])=>({item,count:inn.length,in:inn})).sort((a,b)=>b.count-a.count||String(a.item).localeCompare(String(b.item)))};H.join=(a,b,ka,kb)=>{const ix=H.keyBy(b,kb||ka),f=H.by(ka);return a.map(r=>({...(ix[f(r)]||{}),...r}))};H.pick=(r,f)=>r.map(x=>Object.fromEntries(f.map(k=>[k,x[k]])));`;
function jaSandbox(code, data, ms = 10000) {
  return new Promise(res => {
    const f = document.createElement('iframe'), id = Math.random().toString(36).slice(2);
    f.setAttribute('sandbox', 'allow-scripts'); f.style.display = 'none';
    let t;
    const done = v => { clearTimeout(t); window.removeEventListener('message', on); f.remove(); res(v); };
    const on = e => {
      if (e.source !== f.contentWindow || !e.data || e.data.id !== id) return;
      if (e.data.ready) { f.contentWindow.postMessage({ id, code, data }, '*'); return; }
      done(e.data);
    };
    window.addEventListener('message', on);
    t = setTimeout(() => done({ err: `timed out after ${ms / 1000} s` }), ms);
    f.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'"><script>${JA_HELPERS}
addEventListener('message',async e=>{const m=e.data;if(!m||m.id!=='${id}'||!('code' in m))return;let out;try{const fn=new Function('DATA','H','return (async()=>{"use strict";\\n'+m.code+'\\n})()');let v=await fn(m.data,H);out={id:m.id,ok:1,v:JSON.parse(JSON.stringify(v===undefined?null:v,(k,x)=>typeof x==='number'&&!isFinite(x)?null:x))}}catch(er){out={id:m.id,err:String(er&&er.message||er)}}parent.postMessage(out,'*')});
parent.postMessage({id:'${id}',ready:1},'*');<\/script>`;
    document.body.appendChild(f);
  });
}
async function jaCompute(A, cmp) {
  const id = String(cmp.id || 'c' + (Object.keys(A.comp).length + 1)).replace(/[^\w]/g, '');
  const data = {}; for (const [k, d] of Object.entries(A.data)) data[k] = d.rows; for (const [k, c] of Object.entries(A.comp)) if (c.ok) data[k] = c.v;
  const r = await jaSandbox(String(cmp.code || ''), data);
  A.comp[id] = { id, code: cmp.code, ok: !!r.ok, v: r.v, err: r.err };
  const s = r.ok ? JSON.stringify(r.v) : '';
  return `[${id}] ${r.ok ? `${Array.isArray(r.v) ? `array of ${r.v.length}: ` : ''}${s.length > 9000 ? jaPreview(Array.isArray(r.v) ? r.v : [r.v], 9000) : s}` : 'ERROR: ' + r.err}`;
}

/* ---------- the loop (one AI) ---------- */
async function jaAgent(S, k, q) {
  const c = jvAiCfg(), cfg = jaCfg(), sys = jaSys() + (S.page ? (S.page.sys || JA_PAGE_SYS) : '') + jaMemText(S.mem);
  const A = { k, data: {}, comp: {}, turns: [], calls: 0, rounds: 0 };
  if (S.page) for (const d of S.page.datasets) A.data[d.id] = { ...d, rows: d.rows.slice(), errs: [], each: null, ep: 'on screen', p: {} };
  S.agents[k] = A;
  const rounds = Math.max(1, Math.min(20, +cfg.rounds || 8));
  for (let round = 1; round <= rounds + 1; round++) {
    if (JA.stop) { A.err = 'Stopped.'; break; }
    const last = round > rounds;
    S.log(k, last ? 'writing the answer (out of rounds)…' : `round ${round}: thinking…`);
    let msg;
    try { msg = jvJSON(await JV_AI[k].chat(jvKey(k), c[k].model, sys, jaUser(q, A.turns, last, S.page), true)); }
    catch (e) {
      if (/JSON|Unexpected|token/i.test(e.message) && !A.badJson) { A.badJson = 1; A.turns.push({ sent: { note: 'invalid JSON' }, obs: 'Your last reply was not a valid JSON object (' + e.message + '). Reply with exactly one JSON object.' }); continue; }
      A.err = e.message; break;
    }
    A.rounds = round;
    const fetches = (Array.isArray(msg.fetch) ? msg.fetch : []).slice(0, 12), comps = Array.isArray(msg.compute) ? msg.compute.slice(0, 8) : [];
    if (msg.thinking) S.log(k, String(msg.thinking).slice(0, 300), true);
    if (msg.final && (!(fetches.length || comps.length) || last)) { A.final = msg.final; break; }
    if (last) { A.err = 'No final answer after the last round.'; break; }
    if (!fetches.length && !comps.length) { A.turns.push({ sent: msg, obs: 'You sent no fetch, compute or final. Continue, or send final.' }); continue; }
    const obs = [];
    if (fetches.length) {
      S.log(k, `pulling ${fetches.map(f => (f.each ? `${f.ep} ×${f.each.length}` : f.ep)).join(', ')}…`);
      const ds = await Promise.all(fetches.map(f => jaFetchItem(S, A, f)));
      obs.push(...ds.map(jaObsData));
    }
    if (comps.length) { S.log(k, `running ${comps.length} calculation${comps.length > 1 ? 's' : ''}…`); for (const cm of comps) obs.push(await jaCompute(A, cm)); }
    if (msg.final) obs.push('NOTE: your final was ignored because this reply also fetched/computed. Look at these results, then send final alone.');
    const { final, ...sent } = msg; A.turns.push({ sent, obs: obs.join('\n\n') });
  }
  return A;
}

/* ---------- run a question (all enabled AIs in parallel, shared data cache) ---------- */
async function jaAsk(q, ais, o = {}) {
  const out = o.out || $('#jvOut'), runId = uid(), page = o.page || null;
  JA.stop = false;
  const mem = await JM.load().catch(() => JM.file || { entries: [] });
  const S = { id: runId, q, ais, cache: new Map(), calls: 0, agents: {}, mem: JM.retrieve((page ? page.name + ' ' : '') + q), lines: [], page };
  JA.runs[runId] = S;
  out.innerHTML = `<div class="card"><div class="row between"><b>${esc(q)}</b><button class="btn sm jaStopB" id="jaStop">Stop</button></div>
    <p class="tiny muted" style="margin:4px 0 8px">${ais.map(k => `<b style="color:${JV_AI[k].col}">${esc(jaName(k))}</b>`).join(' · ')} ${page ? `reading ${esc(page.name)} (${page.datasets.length} on-screen dataset${page.datasets.length === 1 ? '' : 's'})` : 'researching'} · ${S.mem.length} memory lesson${S.mem.length === 1 ? '' : 's'} in play${FMPX.on() ? '' : ' · <span class="down">no FMP key in this browser: only tickers the robot tracks</span>'}</p>
    <div class="jaLog small" style="max-height:260px;overflow:auto;line-height:1.5"></div></div>`;
  const stopB = out.querySelector('.jaStopB') || $('#jaStop', out); stopB.onclick = () => { JA.stop = true; stopB.textContent = 'Stopping…'; };
  S.log = (k, m, thought) => { S.lines.push({ k, m, thought }); const el = $('.jaLog', out); if (el) { el.innerHTML = S.lines.slice(-60).map(l => `<div><b style="color:${JV_AI[l.k].col}">${esc(jaName(l.k))}</b> ${l.thought ? `<i>${esc(l.m)}</i>` : `<span class="muted">${esc(l.m)}</span>`}</div>`).join(''); el.scrollTop = 1e6; } };
  const agents = await Promise.all(ais.map(k => jaAgent(S, k, q).catch(e => ({ k, err: e.message, data: {}, comp: {} }))));
  const done = agents.filter(a => a.final);
  // committee notes when more than one AI finished
  let notes = null; const lead = done[0] && done[0].k;
  if (done.length > 1 && !JA.stop) {
    S.log(lead, 'comparing everyone\'s answers…');
    const c = jvAiCfg();
    const brief = done.map(a => `${jaName(a.k)}:\n${a.final.answer}\nRESULTS IT CITED:\n${Object.values(a.comp).filter(x => x.ok).map(x => `[${x.id}] ${JSON.stringify(x.v).slice(0, 2500)}`).join('\n')}`).join('\n\n=====\n\n');
    try { notes = await JV_AI[lead].chat(jvKey(lead), c[lead].model, 'You lead a small AI research committee. Several AIs answered the same market-data question, each from data it pulled itself. In 3-6 sentences: where they agree, where their numbers or readings differ and which looks right given their cited results (each AI\'s own ids refer to its own data), anything one found that the others missed, and the best combined answer. Use only what is below. Plain text.', `Question: ${q}\n\n${brief.slice(0, 60000)}`, false); } catch (e) { }
  }
  // memory: collect lessons from every AI, save once
  const fresh = [];
  for (const a of done) for (const m of (Array.isArray(a.final.memory) ? a.final.memory : []).slice(0, 5)) { const e = JM.make(m, jaModel(a.k), (page ? `[${page.name}] ` : '') + q); if (e) fresh.push(e); }
  const added = JM.add(fresh); S.memNew = added.map(e => e.id);
  let memMsg = '';
  if (added.length) { const r = await JM.save(`jeeves memory: +${added.length} from "${q.slice(0, 60)}"`); memMsg = r; }
  // learned rule for the built-in index: a single round of plain fetches, no code
  let rule = null;
  if (!page) for (const a of done) {
    const t = a.turns || [];
    if (t.length === 1 && !(t[0].sent.compute || []).length && (t[0].sent.fetch || []).length <= 6 && (t[0].sent.fetch || []).every(f => !f.each && !['toolret', 'tooltech', 'transcript', 'fpe'].includes(f.ep))) {
      const steps = t[0].sent.fetch.map(f => ({ ep: f.ep, p: f.p || {}, fields: f.fields || [], label: f.label || f.ep, ...(f.list ? { list: f.list } : {}), ok: (a.data[f.id] || {}).rows && a.data[f.id].rows.length > 0 }));
      if (steps.every(s => s.ok)) { const T = await jvTickers(q); rule = rule || jvLearn(q, { title: a.final.title, tickers: T, steps }, [a.k]); }
    }
  }
  out.innerHTML = jaResultHTML(S, agents, notes, lead, memMsg, rule);
  if (!page) { jaSaveRun(q, out.innerHTML); jvHist(q, 'AI research'); }
  return { S, agents, notes, lead, html: out.innerHTML };   // "Ask about this page" saves this to its history
}
const jaModel = k => (jvAiCfg()[k] || {}).model || k;
const jaName = k => JV_AI[k].or ? (jvAiCfg()[k] || {}).model || JV_AI[k].nm : JV_AI[k].nm;

/* ---------- render ---------- */
function jaMd(t, k) {   // tiny, safe markdown: escape first, then headings / bullets / bold / citations
  const lines = esc(String(t || '')).split('\n'); let html = '', ul = false;
  for (let l of lines) {
    l = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[((?:d|c)\w*?|(?:p|h)\d\w*?)\]/g, (m, id) => `<a href="#" class="jaCite" data-k="${k}" data-id="${id}">[${id}]</a>`).replace(/\[m:(\w+)\]/g, '<span class="tiny muted">[memory]</span>');
    if (/^\s*[-•*]\s+/.test(l)) { if (!ul) { html += '<ul style="margin:4px 0 8px 18px;padding:0">'; ul = true; } html += `<li>${l.replace(/^\s*[-•*]\s+/, '')}</li>`; continue; }
    if (ul) { html += '</ul>'; ul = false; }
    if (/^#{1,4}\s+/.test(l)) html += `<h4 style="margin:12px 0 4px">${l.replace(/^#+\s+/, '')}</h4>`;
    else if (l.trim()) html += `<p style="margin:0 0 8px">${l}</p>`;
  }
  return html + (ul ? '</ul>' : '');
}
function jaVal(A, id) { if (A.comp[id] && A.comp[id].ok) return A.comp[id].v; if (A.data[id]) return A.data[id].rows; return null; }
function jaRows(v) { if (Array.isArray(v)) return v.map(r => r && typeof r === 'object' && !Array.isArray(r) ? r : { value: r }); if (v && typeof v === 'object') return Object.entries(v).map(([key, x]) => x && typeof x === 'object' && !Array.isArray(x) ? { key, ...x } : { key, value: x }); return []; }
function jaFmt(v, f, k) {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return esc(v.join(', '));
  if (typeof v === 'object') return esc(JSON.stringify(v).slice(0, 140));
  const n = typeof v === 'number' ? v : null;
  if (n == null || f === 'text') return jvFmt(k || '', v);
  const c = x => `<span class="${cls(n)}">${x}</span>`;
  switch (f) {
    case 'pct': return c((n > 0 ? '+' : '') + n.toFixed(Math.abs(n) < 10 ? 2 : 1) + '%');
    case 'frac': return c((n > 0 ? '+' : '') + (n * 100).toFixed(Math.abs(n) < 0.1 ? 2 : 1) + '%');
    case 'usd': return fmt.p(n);
    case 'big': return fmt.big(n);
    case 'int': return Math.round(n).toLocaleString();
    case 'num': return Number.isInteger(n) ? n.toLocaleString() : n.toFixed(2);
    default: return jvFmt(k || '', n);
  }
}
function jaTable(A, t) {
  const rows = jaRows(jaVal(A, t.from)).slice(0, Math.min(+t.limit || 100, 500));
  if (!rows.length) return `<p class="muted small">${esc(t.title || '')}: no rows in ${esc(t.from)}.</p>`;
  const cols = (Array.isArray(t.columns) && t.columns.length ? t.columns : [...new Set(rows.slice(0, 30).flatMap(r => Object.keys(r)))].slice(0, 10)).map(c => typeof c === 'string' ? { key: c } : c);
  return `<div style="margin-top:10px"><b class="small">${esc(t.title || '')}</b> <a href="#" class="jaCite tiny" data-k="${A.k}" data-id="${esc(t.from)}">[${esc(t.from)}]</a>${tbl(cols.map((c, j) => (j ? '' : '*') + esc(c.label || jvLbl(c.key))), rows.map(r => tr(cols.map((c, j) => { const h = jaFmt(r[c.key], c.fmt, c.key); return j === 0 || typeof r[c.key] === 'string' ? L(h) : h; }))))}</div>`;
}
function jaChart(A, ch) {
  const rows = jaRows(jaVal(A, ch.from)), ys = (Array.isArray(ch.y) ? ch.y : [ch.y]).filter(Boolean), x = ch.x || 'key';
  if (!rows.length || !ys.length) return '';
  const pal = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];
  const lab = v => jaFmt(v, ch.fmt, ys[0]).replace(/<[^>]+>/g, '');
  if (ch.type !== 'line') {   // horizontal bars, first y series
    const R = rows.filter(r => isNum(r[ys[0]])).slice(0, 40), mx = Math.max(...R.map(r => Math.abs(r[ys[0]]))) || 1, neg = R.some(r => r[ys[0]] < 0);
    return `<div style="margin-top:12px"><b class="small">${esc(ch.title || '')}</b> <a href="#" class="jaCite tiny" data-k="${A.k}" data-id="${esc(ch.from)}">[${esc(ch.from)}]</a>${R.map(r => { const v = r[ys[0]], w = Math.abs(v) / mx * (neg ? 50 : 100); return `<div class="bar-row" style="grid-template-columns:minmax(70px,30%) 1fr 70px"><span class="small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(String(r[x] ?? ''))}</span><div class="bar-track"><div class="bar-fill" style="left:${neg ? (v < 0 ? 50 - w : 50) : 0}%;width:${w}%;background:${v < 0 ? 'var(--down)' : 'var(--c1)'}"></div></div><span class="num small" style="text-align:right">${esc(lab(v))}</span></div>`; }).join('')}</div>`;
  }
  const R = rows.slice(0, 2000), W = 640, Hh = 220, pl = 52, pb = 22, vals = R.flatMap(r => ys.map(y => r[y])).filter(isNum);
  if (!vals.length) return '';
  let lo = Math.min(...vals), hi = Math.max(...vals); if (lo === hi) { lo -= 1; hi += 1; }
  const X = i => pl + i / Math.max(1, R.length - 1) * (W - pl - 8), Y = v => 8 + (hi - v) / (hi - lo) * (Hh - pb - 8);
  const paths = ys.map((y, j) => `<polyline fill="none" stroke="${pal[j % 5]}" stroke-width="1.8" points="${R.map((r, i) => isNum(r[y]) ? `${X(i).toFixed(1)},${Y(r[y]).toFixed(1)}` : '').filter(Boolean).join(' ')}"/>`).join('');
  const zero = lo < 0 && hi > 0 ? `<line x1="${pl}" x2="${W - 8}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)"/>` : '';
  return `<div style="margin-top:12px"><b class="small">${esc(ch.title || '')}</b> <a href="#" class="jaCite tiny" data-k="${A.k}" data-id="${esc(ch.from)}">[${esc(ch.from)}]</a>
    <svg viewBox="0 0 ${W} ${Hh}" style="width:100%;height:auto;display:block"><text x="4" y="14" font-size="11" fill="var(--muted)">${esc(lab(hi))}</text><text x="4" y="${Hh - pb}" font-size="11" fill="var(--muted)">${esc(lab(lo))}</text>${zero}${paths}
    <text x="${pl}" y="${Hh - 4}" font-size="11" fill="var(--muted)">${esc(String(R[0][x] ?? ''))}</text><text x="${W - 8}" y="${Hh - 4}" font-size="11" fill="var(--muted)" text-anchor="end">${esc(String(R[R.length - 1][x] ?? ''))}</text></svg>
    ${ys.length > 1 ? `<div class="row tiny" style="gap:10px">${ys.map((y, j) => `<span><span class="sw" style="display:inline-block;width:10px;height:3px;background:${pal[j % 5]}"></span> ${esc(jvLbl(y))}</span>`).join('')}</div>` : ''}</div>`;
}
function jaDataHTML(A) {
  const ds = Object.values(A.data), cs = Object.values(A.comp);
  if (!ds.length && !cs.length) return '';
  return `<details class="jaData" data-k="${A.k}"><summary class="tiny muted">Data & calculations behind this answer (${ds.length} dataset${ds.length === 1 ? '' : 's'}, ${cs.length} calculation${cs.length === 1 ? '' : 's'}, ${A.rounds || 0} round${A.rounds === 1 ? '' : 's'})</summary>
    ${ds.filter(d => d.prior).length ? `<div class="jaDs tiny muted" style="margin-top:10px;border-top:1px solid var(--line);padding-top:6px">From earlier questions in this conversation: ${ds.filter(d => d.prior).map(d => `<span id="ja-${A.k}-${esc(d.id)}">[${esc(d.id)}] ${esc(d.label)} (${d.rows.length} rows)</span>`).join(' · ')}. Their full rows are under those questions' cached data.</div>` : ''}
    ${ds.filter(d => !d.prior).map(d => { const cols = [...new Set(d.rows.slice(0, 40).flatMap(r => Object.keys(r)))].filter(k => !['_src', 'cik', 'link', 'finalLink'].includes(k)).slice(0, 12);
      return `<div class="jaDs" id="ja-${A.k}-${esc(d.id)}" style="margin-top:10px;border-top:1px solid var(--line);padding-top:6px"><b class="small">[${esc(d.id)}] ${esc(d.label)}</b> <span class="tiny muted">FMP <code>${esc(d.ep)}</code> ${esc(JSON.stringify(d.p))}${d.each ? ` × ${d.each.length} symbols` : ''} · ${d.rows.length} rows · ${esc(d.via || '')}${d.errs.length ? ` · <span class="down">${d.errs.length} error${d.errs.length > 1 ? 's' : ''}: ${esc(d.errs.slice(0, 3).join(' | '))}</span>` : ''}</span>
      ${d.rows.length ? tbl(cols.map((c, j) => (j ? '' : '*') + esc(jvLbl(c))), d.rows.slice(0, 150).map(r => tr(cols.map((c, j) => j === 0 || typeof r[c] === 'string' ? L(jvFmt(c, r[c])) : jvFmt(c, r[c]))))) + (d.rows.length > 150 ? `<p class="tiny muted">First 150 of ${d.rows.length} rows shown; the AI's code used all of them.</p>` : '') : ''}</div>`; }).join('')}
    ${cs.map(x => `<div class="jaDs" id="ja-${A.k}-${esc(x.id)}" style="margin-top:10px;border-top:1px solid var(--line);padding-top:6px"><b class="small">[${esc(x.id)}] Calculation</b> ${x.ok ? '' : `<span class="tiny down">error: ${esc(x.err)}</span>`}
      <pre class="tiny" style="white-space:pre-wrap;max-height:200px;overflow:auto;background:var(--panel2);padding:6px;border-radius:6px">${esc(x.code || '')}</pre>${x.ok && jaRows(x.v).length ? (() => { const R = jaRows(x.v), cols = [...new Set(R.slice(0, 30).flatMap(r => Object.keys(r)))].slice(0, 10); return tbl(cols.map((c, j) => (j ? '' : '*') + esc(jvLbl(c))), R.slice(0, 100).map(r => tr(cols.map((c, j) => j === 0 || typeof r[c] === 'string' ? L(jaFmt(r[c], null, c)) : jaFmt(r[c], null, c))))); })() : x.ok ? `<p class="small">Result: <b>${esc(JSON.stringify(x.v))}</b></p>` : ''}</div>`).join('')}</details>`;
}
function jaResultHTML(S, agents, notes, lead, memMsg, rule) {
  const multi = agents.length > 1;
  const cards = agents.map(A => {
    const col = JV_AI[A.k].col, f = A.final;
    if (!f) return `<div class="card" style="border-top:3px solid ${col}"><h3 style="margin:0 0 6px;color:${col}">${esc(jaName(A.k))}</h3><p class="small down">${esc(A.err || 'No answer.')}</p>${jaDataHTML(A)}</div>`;
    return `<div class="card" style="border-top:3px solid ${col}"><div class="row between" style="flex-wrap:wrap"><h3 style="margin:0 0 6px;color:${col}">${esc(f.title || jaName(A.k))}</h3><span class="tiny muted">${esc(jaName(A.k))} · ${A.rounds} round${A.rounds === 1 ? '' : 's'} · ${Object.keys(A.data).length} datasets</span></div>
      <div class="small" style="line-height:1.6">${jaMd(f.answer, A.k)}</div>
      ${(Array.isArray(f.tables) ? f.tables : []).slice(0, 8).map(t => jaTable(A, t)).join('')}
      ${(Array.isArray(f.charts) ? f.charts : []).slice(0, 6).map(ch => jaChart(A, ch)).join('')}
      ${Array.isArray(f.followups) && f.followups.length ? `<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px">${f.followups.slice(0, 4).map(x => `<button class="chip jaFollow" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
      ${jaDataHTML(A)}</div>`;
  }).join('');
  const used = S.mem.map(m => m.id).join(','), nw = (S.memNew || []).join(',');
  const memLine = (S.memNew || []).length ? `✓ ${(S.memNew || []).length} new lesson${S.memNew.length > 1 ? 's' : ''} saved to Jeeves memory${memMsg === 'github' ? ' on GitHub' : memMsg === 'local' ? ' on this device (will upload when GitHub sync is on)' : memMsg && memMsg !== 'github' ? ` on this device (GitHub: ${esc(memMsg)})` : ''}.` : 'No new lessons from this one.';
  return `${cards && multi ? `<div class="grid g${Math.min(2, agents.length)}">${cards}</div>` : cards}
    ${notes ? `<div class="card"><h3 style="margin:0 0 6px">Committee notes <span class="tiny muted">by ${esc(jaName(lead))}</span></h3><div class="small" style="line-height:1.55">${jaMd(notes, lead)}</div></div>` : ''}
    <div class="card jaFb" data-used="${esc(used)}" data-new="${esc(nw)}" data-q="${esc(S.q)}"><div class="row between" style="flex-wrap:wrap;gap:8px"><span class="small">Was this right? <button class="btn sm" data-fb="1">👍</button> <button class="btn sm" data-fb="-1">👎</button></span><span class="tiny muted">${memLine} ${S.mem.length} earlier lesson${S.mem.length === 1 ? '' : 's'} used. ${rule ? 'Also saved as a learned rule for the built-in index.' : ''}</span></div>
      <div class="row" style="gap:6px;margin-top:8px;align-items:flex-start"><textarea class="in jaGrow" data-teach rows="1" placeholder="Teach Jeeves: a correction or tip for next time (market methods only)" style="flex:1;font-size:16px"></textarea><button class="btn sm" data-teachgo>Save</button></div>
      <p class="tiny muted" style="margin:6px 0 0">Figures come from FMP or from the AI's code run on FMP data (each one cites its source; open "Data & calculations" to check). AI-generated research for internal use. Hypothetical and approximate methods are labeled as such.</p></div>`;
}
function jaSaveRun(q, html) { if (html.length > 600000) return; const r = LS.get('dmwp:jvruns', []).filter(x => x.q !== q); r.unshift({ q, at: new Date().toISOString(), html }); while (r.length > 6 || (r.length > 1 && !LS.set('dmwp:jvruns', r))) r.pop(); LS.set('dmwp:jvruns', r); }
/* delegated handlers on #jvOut (survive re-opening a saved analysis) */
function jaWire(out = $('#jvOut'), onFollow) {
  if (!out || out.dataset.ja) return; out.dataset.ja = 1;
  out.addEventListener('input', e => { if (e.target.matches && e.target.matches('textarea.jaGrow')) jaGrow.fit(e.target); });
  out.addEventListener('click', async e => {
    const cite = e.target.closest('.jaCite');
    if (cite) { e.preventDefault();
      // a saved/earlier question ([data-pxturn] without data-pxlive) cites its own data section, not whatever is on screen now
      const turn = cite.closest('[data-pxturn]'), onPage = document.getElementById('px-' + cite.dataset.id);
      if (onPage && out.closest('#pxSheet') && (!turn || turn.hasAttribute('data-pxlive'))) { PX.show(onPage); return; }
      const sel = '#' + CSS.escape(`ja-${cite.dataset.k}-${cite.dataset.id}`), el = (turn && turn.querySelector(sel)) || document.querySelector(sel); if (el) { const d = el.closest('details'); if (d) d.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); el.style.outline = '2px solid var(--accent)'; setTimeout(() => el.style.outline = '', 1600); } return; }
    const fol = e.target.closest('.jaFollow');
    if (fol && onFollow) { onFollow(fol.dataset.q); return; }
    if (fol) { $('#jvQ').value = fol.dataset.q; jaGrow.fit($('#jvQ')); window.scrollTo({ top: 0, behavior: 'smooth' }); jvAsk(fol.dataset.q); return; }
    const box = e.target.closest('.jaFb'); if (!box) return;
    const ids = [...box.dataset.used.split(','), ...box.dataset.new.split(',')].filter(Boolean);
    if (e.target.dataset.fb) {
      const d = +e.target.dataset.fb; JM.vote(ids, d);
      if (d < 0) { const t = box.querySelector('[data-teach]'); t.placeholder = 'What was wrong? Jeeves will remember the correction.'; t.focus(); }
      box.querySelectorAll('[data-fb]').forEach(b => b.disabled = true);
      const r = await JM.save(d > 0 ? 'jeeves memory: 👍' : 'jeeves memory: 👎'); toast(d > 0 ? 'Thanks — the lessons behind this answer got a boost' : 'Noted — tell Jeeves what was wrong below'); return;
    }
    if (e.target.hasAttribute('data-teachgo')) {
      const t = box.querySelector('[data-teach]'), txt = t.value.trim(); if (!txt) return;
      const m = JM.make({ kind: 'correction', text: txt }, 'you', box.dataset.q);
      if (!m) { toast('That looks like it has personal or client details — not saved (the memory file is public)'); return; }
      JM.add([m]); t.value = ''; const r = await JM.save('jeeves memory: correction from the advisor'); toast(r === 'github' ? 'Saved — every AI will see this next time' : 'Saved on this device');
    }
  });
}

/* ---------- memory: memory/jeeves.json in the repo (public) + a copy on each device ---------- */
const JM = {
  path: 'memory/jeeves.json', file: null, max: 800,
  blank: () => ({ v: 1, entries: [], tomb: [] }),
  merge(a, b) {
    a = a || JM.blank(); b = b || JM.blank();
    const tomb = [...new Set([...(a.tomb || []), ...(b.tomb || [])])].slice(-3000), dead = new Set(tomb), m = new Map();
    for (const e of [...(a.entries || []), ...(b.entries || [])]) { if (!e || !e.id || dead.has(e.id)) continue; const o = m.get(e.id); m.set(e.id, !o || (e.u || 0) > (o.u || 0) ? e : o); }
    return { v: 1, entries: [...m.values()].sort((x, y) => String(y.at).localeCompare(String(x.at))), tomb };
  },
  async load(force) {
    if (JM.file && !force && Date.now() - (JM.loadedAt || 0) < 120e3) return JM.file;
    let f = LS.get('dmwp:jvmem', null), remote = null;
    try {
      if (GH.ok()) { const r = await GH.req(JM.path); if (r) remote = await GH.decode(r); }
      else { const r = await fetch(JM.path + '?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) remote = await VAULT.openJSON(await r.text()); }
    } catch (e) { }
    JM.file = JM.merge(f, remote); JM.loadedAt = Date.now(); LS.set('dmwp:jvmem', JM.file); return JM.file;
  },
  toks(s) { const stop = new Set('the and for with what which that this from are was were has have how did does into over than then them they their there about between each your you any all can its it is of to in on a an by as or be at do vs'.split(' ')); return [...new Set(String(s || '').toLowerCase().replace(/[^a-z0-9$^.\- ]/g, ' ').split(/\s+/).map(w => w.replace(/^[$.]+|[.]+$/g, '')).filter(w => w.length > 1 && !stop.has(w)).map(w => w.length > 4 ? w.replace(/(ies|es|s)$/, '') : w))]; },
  retrieve(q, n = 16) {
    const E = (JM.file || LS.get('dmwp:jvmem', null) || JM.blank()).entries || [], qt = new Set(JM.toks(q));
    const sc = E.map(e => { const t = new Set([...JM.toks(e.text), ...(e.tags || []).flatMap(JM.toks), ...JM.toks(e.q)]); const hit = [...qt].filter(w => t.has(w)).length; return { e, s: hit ? hit / Math.sqrt(t.size + 3) + (e.by === 'you' ? 1 : 0) + (e.kind === 'correction' ? 0.6 : 0) + Math.max(-1, Math.min(1, (e.votes || 0) * 0.25)) : 0 }; });
    // always include the advisor's own corrections that share any word, plus the best matches
    return sc.filter(x => x.s > 0.15).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.e);
  },
  clean(t) {
    t = String(t || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    if (t.length < 8) return null;
    if (/\b(sk-[\w-]{10,}|ghp_\w+|github_pat_\w+|AIza[\w-]{20,})\b/.test(t) || /\b[A-Fa-f0-9]{32,}\b/.test(t)) return null;              // keys
    if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(t) || /\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/.test(t) || /\b\d{3}-\d{2}-\d{4}\b/.test(t)) return null;   // emails, phones, SSNs
    if (/\b(client|household|account (number|no)|my (wife|husband|son|daughter)|ssn|date of birth)\b/i.test(t)) return null;               // people, not markets
    return t;
  },
  make(m, by, q) {
    const text = JM.clean(m && m.text); if (!text) return null;
    const kind = ['tip', 'recipe', 'universe', 'correction'].includes(m.kind) ? m.kind : 'tip';
    return { id: uid(), kind, text, tags: (Array.isArray(m.tags) ? m.tags : []).map(x => String(x).toLowerCase().slice(0, 30)).slice(0, 8), by: String(by || '').slice(0, 80), q: String(q || '').slice(0, 200), at: new Date().toISOString(), u: Date.now(), votes: 0, uses: 0 };
  },
  add(list) {
    JM.file = JM.file || LS.get('dmwp:jvmem', null) || JM.blank();
    const E = JM.file.entries, added = [];
    for (const e of list) {
      const norm = e.text.toLowerCase().replace(/[^a-z0-9]/g, '');
      const dup = E.find(x => x.text.toLowerCase().replace(/[^a-z0-9]/g, '') === norm);
      if (dup) { dup.uses = (dup.uses || 0) + 1; dup.u = Date.now(); continue; }
      E.unshift(e); added.push(e);
    }
    if (E.length > JM.max) {   // forget the weakest: low votes, never reused, oldest; the advisor's own lessons are kept
      const keep = E.map((e, i) => ({ e, s: (e.by === 'you' ? 1e6 : 0) + (e.votes || 0) * 10 + (e.uses || 0) * 3 - i / 100 })).sort((a, b) => b.s - a.s).slice(0, JM.max).map(x => x.e);
      const kept = new Set(keep.map(e => e.id)); JM.file.tomb.push(...E.filter(e => !kept.has(e.id)).map(e => e.id)); JM.file.entries = E.filter(e => kept.has(e.id));
    }
    JM.dirty = true; LS.set('dmwp:jvmem', JM.file); return added;
  },
  vote(ids, d) { const s = new Set(ids); for (const e of (JM.file || JM.blank()).entries) if (s.has(e.id)) { e.votes = (e.votes || 0) + d; e.u = Date.now(); } JM.dirty = true; LS.set('dmwp:jvmem', JM.file); },
  del(id) { JM.file.entries = JM.file.entries.filter(e => e.id !== id); JM.file.tomb.push(id); JM.dirty = true; LS.set('dmwp:jvmem', JM.file); },
  async save(message) {
    if (!JM.file) return 'local';
    if (!jaCfg().mem || !GH.ok()) return 'local';
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const cur = await GH.req(JM.path);
        if (cur) JM.file = JM.merge(JM.file, await GH.decode(cur));
        const body = { message: message || 'jeeves memory: update', branch: WS.settings.gh.branch || 'main', content: await GH.encode(JM.file) };
        if (cur) body.sha = cur.sha;
        await GH.req(JM.path, { method: 'PUT', body: JSON.stringify(body) });
        JM.dirty = false; LS.set('dmwp:jvmem', JM.file); return 'github';
      } catch (e) {
        if (/409|422/.test(e.message) && attempt < 4) { await new Promise(r => setTimeout(r, 500 * (attempt + 1) + Math.random() * 400)); continue; }
        return e.message;
      }
    }
    return 'GitHub busy';
  },
};
function jaMemHTML() {
  const E = ((JM.file || LS.get('dmwp:jvmem', null) || JM.blank()).entries || []);
  const kinds = { correction: 'Corrections', universe: 'Universes', recipe: 'Recipes', tip: 'Tips' };
  return E.length ? Object.entries(kinds).map(([k, nm]) => { const R = E.filter(e => e.kind === k); return R.length ? `<div style="margin-top:8px"><div class="tiny muted" style="text-transform:uppercase;letter-spacing:.04em">${nm} (${R.length})</div>${tbl(['*Lesson', '*From', 'Score', 'Saved', ''], R.slice(0, 200).map(e => tr([L(esc(e.text)), L(`<span class="tiny">${esc(e.by === 'you' ? 'You' : e.by)}</span>`), String((e.votes || 0) + (e.uses || 0)), esc(String(e.at).slice(0, 10)), `<button class="btn sm" data-mdel="${esc(e.id)}">Delete</button>`])))}</div>` : ''; }).join('')
    : '<p class="muted small">Empty so far. After each AI answer, the AI saves what it learned (endpoints that work, field units, fund universes, analysis recipes). Your 👍/👎 and corrections go here too.</p>';
}
function jaMemWire() {
  const el = $('#jaMemList'); if (!el) return;
  el.innerHTML = jaMemHTML();
  $$('[data-mdel]', el).forEach(b => b.onclick = async () => { JM.del(b.dataset.mdel); jaMemWire(); const r = await JM.save('jeeves memory: delete a lesson'); if (r !== 'github' && r !== 'local') toast('Deleted here; GitHub: ' + r); });
}

/* expanding text boxes: grow with the text (up to ~12 lines, then scroll; drag the corner for more).
   Enter sends; Shift/Alt/Ctrl+Enter adds a new line. */
function jaGrow(el, send) {
  if (!el) return;
  el.addEventListener('input', () => jaGrow.fit(el));
  if (send) el.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.isComposing) { e.preventDefault(); send(); } });
  jaGrow.fit(el);
}
jaGrow.fit = el => { if (!el || el.tagName !== 'TEXTAREA') return; el.style.height = 'auto'; const max = Math.round(window.innerHeight * 0.45); el.style.height = Math.min(el.scrollHeight + 2, Math.max(160, max)) + 'px'; el.style.overflowY = el.scrollHeight + 2 > Math.max(160, max) ? 'auto' : 'hidden'; };

const JA_PAGE_SYS = `

THIS QUESTION IS ABOUT THE SCREEN THE ADVISOR IS LOOKING AT. Everything on that screen is preloaded: datasets p1, p2… (tables, chart series, the model being viewed) are already in DATA for compute, and the page's visible text is in the first message. Answer from them first and cite them like [p2]. Chart series may be thinned to keep size down (the note says so); fetch the full history only if the question needs it. Fetch more from FMP whenever the screen doesn't hold what's needed (e.g. sector or factor data to explain a move, holdings behind a fund, a benchmark), and say what you added. Numbers on screen may be formatted text (e.g. "+12.3%", "$1.2B"): use H.num() to parse.`;
