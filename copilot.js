/* CampusFest Growth Center: AI copilot.
   Claude answers through page tools only: every number comes from a tool call (SQL views, the 2027
   forecast, or the calculator) and is cited [S#]. Tools that change things only PROPOSE; the user
   confirms on a card, and the card runs the same save path as the Execute tab. */
(() => {
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const MEM_KEY = 'campusfest-copilot-chat-v1', MAX_TURNS = 16;
let sample = null, turns = [], sources = [], proposals = {}, busy = null, nextSrc = 1, nextProp = 1;

const QUESTIONS = [
  'How many unique external people attended?', 'Did we hit the revised target?', 'Total marketing spend vs budget?',
  'Which campaign has the lowest cost per attendee?', 'Which campaign has the lowest show-up rate?', 'How many registrations ended waitlisted?',
  'How many confirmed external registrants had denied or pending scans and no verified admission?', 'How many people came on both days?',
  'How many duplicate records were removed?', 'What was the age split of attendees?',
  'Where would ₹20,000 for the squad-perk test come from without dropping the forecast below target?',
  'Create a task for Dev Malhotra to run the squad-perk test by 20 Feb 2027.'
];

const RULES = `You are the CampusFest Growth Center copilot for the growth team. Answer questions about the CampusFest 2025 attendee data (a synthetic past edition, 15 Jan–20 Apr 2025, fest 12–13 Apr 2025) and the 2027 plan (fest 10–11 Apr 2027, target 2,600 attendees, ₹3,00,000 committed budget).

Hard rules:
1. Never state a number from memory. Get every figure from a tool. For any arithmetic beyond reading a value (differences, ratios, percentages, sums), call calculate.
2. Each tool result carries a source id like "S3". Put the id in square brackets right after every number you use, e.g. "2,050 attendees [S1]". A number with no tool behind it must not appear.
3. If the tools cannot answer (the data has no such field, or it is outside scope), say plainly that the data can't answer it, name what is missing, and what would be needed. Do not guess or estimate around it. Not in the data: age, gender, college names, demographics, ticket revenue, sponsorship (out of scope), weather, reasons for gate denials or cancellations, and any 2027 actuals (the 2027 campaign starts 18 Jan 2027).
4. You cannot change anything yourself. To create a task, call propose_task; to move money, call propose_transfer. Both only show a card; the user must click to confirm. Say that it is waiting for their confirmation; never say it is done unless an [Action log] line says the user confirmed it. Creating a task never moves money.
5. Before proposing a transfer, check the available balance with simulate_budget_shift or get_plan_2027. If one source is short, say so and propose a split from other lines with the forecast effect.
6. Keep answers short: lead with the answer, then 1–3 lines of support. Use plain sentences; bullets only for lists. Indian number format (₹2,74,000).

Definitions (shared with the dashboard): Attendee = unique external person with at least one admitted AND verified check-in (repeat scans count once; internal, staff and test people excluded). Walk-in = attendee with no campaign. Show-up rate = confirmed people who became attendees ÷ people whose latest status is confirmed. Cost per attendee = net spend ÷ attendees from that campaign. "As of" a date = end of that day IST; statuses use the latest version effective by then. Defaults: as_of 2025-04-20 (final).

SQL (run_sql, SQLite, read-only, as of the snapshot date):
- Snapshot tables: s_people_ext(person_id, person_type, first_seen_at, first_touch_source, first_campaign_id), s_reg_status(registration_id, person_id, campaign_id, registered_at, status), s_attendees(person_id, first_admit, days_attended, campaign_id ['WALKIN' for walk-ins], first_touch_source), s_gate(person_id, campaign_id, result), s_activity(campaign_id, spend, impressions, clicks, lp_sessions, reg_starts).
- Views: v_funnel, v_channel (campaign_id, campaign_name, spend, identified, registered, confirmed, cancelled, waitlisted, interested, attended, confirmed_attended, show_rate, cost_per_attendee, cost_per_confirmed …), v_leaks, v_target, v_projection_total, v_daily_regs(d, n, cum_total), v_weekly_regs(week, campaign_id, registrations), v_engagement.
- Raw tables (all dates, deduplicated): people, registrations, reg_history(history_id, registration_id, person_id, campaign_id, effective_at, status), checkins(event_id, person_id, registration_id, campaign_id, occurred_at, result, verification, source), interactions(person_id, campaign_id, occurred_at, event_type), marketing(campaign_id, activity_date, impressions, clicks, reach, lp_sessions, reg_starts, spend), campaigns, targets, data_quality(table, rows_in, duplicates_removed, rows_out).
Campaign ids: C01 Campus Ambassadors, C02 Paid Social, C03 Creator Partners, C04 College Partnerships, C05 Student Referrals, C06 Organic Search, C07 Community Groups. 2027 budget line ids: C05 Squad Referrals, C04 Campus Alliance, C01 Ambassadors 2.0, C07 Community Groups, C06 Organic Search, C02 Paid Social (retargeting only), C03 Creator Partners, ENGINE Show-up Engine, CLASH Campus Clash, CONT Contingency (plus any new campaign ids get_plan_2027 lists).`;

// ---- Safe calculator ----
function calc(expr) {
  const s = String(expr).replace(/,/g, '').replace(/₹/g, ''); let i = 0;
  const peek = () => s[i], skip = () => { while (s[i] === ' ') i++; };
  const num = () => { skip(); const m = /^\d*\.?\d+(e[+-]?\d+)?/i.exec(s.slice(i)); if (!m) throw new Error('Expected a number at "' + s.slice(i, i + 8) + '"'); i += m[0].length; return parseFloat(m[0]); };
  const atom = () => { skip(); if (peek() === '(') { i++; const v = add(); skip(); if (peek() !== ')') throw new Error('Missing )'); i++; return v; } if (peek() === '-') { i++; return -atom(); } return num(); };
  const pow = () => { let v = atom(); skip(); if (peek() === '^') { i++; v = Math.pow(v, pow()); } return v; };
  const mul = () => { let v = pow(); for (;;) { skip(); const c = peek(); if (c === '*') { i++; v *= pow(); } else if (c === '/') { i++; v /= pow(); } else if (c === '%') { i++; v %= pow(); } else return v; } };
  const add = () => { let v = mul(); for (;;) { skip(); const c = peek(); if (c === '+') { i++; v += mul(); } else if (c === '-') { i++; v -= mul(); } else return v; } };
  const v = add(); skip(); if (i < s.length) throw new Error('Unexpected "' + s.slice(i) + '"');
  if (!isFinite(v)) throw new Error('Result is not finite (division by zero?)');
  return v;
}

// ---- Tools ----
const sql = () => window.GCSQL;
const asOf = x => { const d = String(x || '2025-04-20'); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < '2025-01-15' || d > '2025-04-20') throw new Error('as_of must be a date between 2025-01-15 and 2025-04-20 (YYYY-MM-DD).'); return d; };
const r1 = o => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toFixed(4) : v));
function cite(tool, input, label, data) {
  const id = 'S' + nextSrc++;
  sources.push({id, tool, input, label, data});
  return {source_id: id, source: label, ...data};
}
const CH_FIELDS = ['campaign_id', 'campaign_name', 'spend', 'identified', 'registered', 'confirmed', 'cancelled', 'waitlisted', 'interested', 'attended', 'confirmed_attended', 'gate_issues', 'show_rate', 'cost_per_attendee', 'cost_per_confirmed', 'cost_per_registration'];
const pick = (r, f) => Object.fromEntries(f.map(k => [k, r[k]]));
const TOOLS = [
  {name: 'get_funnel', description: 'Totals for the 2025 edition as of a date: impressions, sessions, identified, registered, confirmed, attendees (campaign + walk-ins), people on both days, spend, the target version in force, and the replay projection. Returns small JSON with a source_id.',
    inputSchema: {type: 'object', properties: {as_of: {type: 'string', description: 'YYYY-MM-DD, default 2025-04-20'}}},
    run: i => { const d = asOf(i.as_of); return sql().at(d, q => cite('get_funnel', {as_of: d}, `v_funnel, v_target, v_projection_total as of ${d}`, r1({funnel: q('SELECT * FROM v_funnel')[0], target: q('SELECT target_version, identified_goal, registration_goal, visitors_goal, budget_inr, effective_at FROM v_target')[0], replay_projection: q('SELECT * FROM v_projection_total')[0]}))); }},
  {name: 'get_channel_metrics', description: 'Per-campaign 2025 metrics as of a date: spend, identified, registered, confirmed, cancelled, waitlisted, attended, show_rate, cost_per_attendee, cost_per_confirmed. Optionally one campaign_id.',
    inputSchema: {type: 'object', properties: {as_of: {type: 'string'}, campaign_id: {type: 'string'}}},
    run: i => { const d = asOf(i.as_of); return sql().at(d, q => { let rows = q('SELECT * FROM v_channel ORDER BY campaign_id').map(r => pick(r, CH_FIELDS)); if (i.campaign_id) rows = rows.filter(r => r.campaign_id === String(i.campaign_id)); if (!rows.length) throw new Error('No such campaign_id. Use C01–C07.'); return cite('get_channel_metrics', {as_of: d, campaign_id: i.campaign_id || null}, `v_channel as of ${d}`, r1({channels: rows})); }); }},
  {name: 'get_leaks', description: 'Where registered people did not become attendees, as of a date: confirmed with no verified admission, waitlisted, cancelled, still interested, and denied/pending gate scans by campaign (recorded outcome, no cause).',
    inputSchema: {type: 'object', properties: {as_of: {type: 'string'}}},
    run: i => { const d = asOf(i.as_of); return sql().at(d, q => cite('get_leaks', {as_of: d}, `v_leaks, s_gate as of ${d}`, r1({leaks: q('SELECT * FROM v_leaks')[0], gate_by_campaign: q('SELECT campaign_id, result, COUNT(*) AS people FROM s_gate GROUP BY 1, 2')}))); }},
  {name: 'run_sql', description: 'Read-only SQLite SELECT (or WITH … SELECT) over the cleaned 2025 data, using the snapshot tables and views for the as_of date. Returns at most 50 rows. Use for anything the other tools do not cover.',
    inputSchema: {type: 'object', properties: {sql: {type: 'string'}, as_of: {type: 'string'}}, required: ['sql']},
    run: i => {
      const text = String(i.sql || '').trim().replace(/;\s*$/, '');
      if (!/^(select|with)\b/i.test(text)) throw new Error('Only SELECT or WITH … SELECT queries are allowed.');
      if (/;|\b(insert|update|delete|drop|create|alter|attach|detach|pragma|replace|vacuum|reindex)\b/i.test(text.replace(/'[^']*'/g, "''"))) throw new Error('Read-only: one SELECT statement, no data changes.');
      const d = asOf(i.as_of);
      return sql().at(d, q => { const rows = q(`SELECT * FROM (${text}) LIMIT 51`); return cite('run_sql', {sql: text, as_of: d}, `SQL as of ${d}: ${text.slice(0, 140)}`, r1({rows: rows.slice(0, 50), truncated: rows.length > 50})); });
    }},
  {name: 'calculate', description: 'Exact arithmetic: + - * / ^ % and parentheses on numbers (commas allowed). Use for every difference, ratio, percentage or sum you state.',
    inputSchema: {type: 'object', properties: {expression: {type: 'string'}, what: {type: 'string', description: 'what the result means'}}, required: ['expression']},
    run: i => { const v = calc(i.expression); return cite('calculate', i, `calculation: ${i.expression} = ${+v.toFixed(6)}${i.what ? ' (' + i.what + ')' : ''}`, {result: +v.toFixed(6)}); }},
  {name: 'get_plan_2027', description: 'The live 2027 plan: forecast total and gap to the 2,600 target, each budget line (id, name, balance, status, forecast attendees, scale/change/stop rule status), venue policy and recovery, contingency, transfers made, experiment results.',
    run: () => {
      const G = window.GC, {bal, f} = G.current;
      const lines = G.lines().map(l => { const r = f.rows.find(x => x.id === l.id) || {}; const c = G.campaigns().find(x => x.id === l.id); return r1({id: l.id, name: l.name, balance: bal[l.id], owner: c?.owner, status: c?.status, decision: c?.decision || null, rule: c ? G.ruleFor(c).v : null, forecast_attendees: r.kind ? null : r.attended ?? null}); });
      return cite('get_plan_2027', {}, 'Decide tab: 2027 forecast (frozen workbook formulas) and saved plan state', r1({forecast_total: f.total, target: 2600, gap: f.gap, committed_budget: f.budget, venue_policy: G.settings.venue, venue_recovery: f.recovery, walkins: f.walkins, show_up_lift_points: f.lift * 100, lines, transfers: G.transfers.length, experiments: G.exp}));
    }},
  {name: 'simulate_budget_shift', description: 'Preview moving money between 2027 budget lines WITHOUT changing anything: available balance, shortfall if any, attendees lost and gained, forecast before and after.',
    inputSchema: {type: 'object', properties: {from: {type: 'string'}, to: {type: 'string'}, amount: {type: 'number'}}, required: ['from', 'to', 'amount']},
    run: i => { const c = window.GC.checkTransfer(String(i.from), String(i.to), +i.amount); return cite('simulate_budget_shift', i, `forecast simulation: ₹${i.amount} ${i.from} → ${i.to}`, r1(c)); }},
  {name: 'list_tasks', description: 'Saved tasks (title, owner, deadline, campaign, status), optionally for one campaign id.',
    inputSchema: {type: 'object', properties: {campaign_id: {type: 'string'}}},
    run: i => { const t = window.GC.tasks.filter(x => !i.campaign_id || x.campaign_id === i.campaign_id).map(x => pick(x, ['title', 'owner', 'deadline', 'campaign_id', 'campaign_name', 'status'])); return cite('list_tasks', i, 'saved tasks', {count: t.length, tasks: t.slice(0, 40)}); }},
  {name: 'propose_task', description: 'Show the user a task card to confirm. Does NOT create the task; it is created only if the user clicks Create. Use owner names as given by the user.',
    inputSchema: {type: 'object', properties: {title: {type: 'string'}, owner: {type: 'string'}, deadline: {type: 'string', description: 'YYYY-MM-DD'}, campaign_id: {type: 'string'}, metric: {type: 'string', description: 'success metric'}, notes: {type: 'string'}}, required: ['title', 'owner']},
    run: i => { if (!String(i.title || '').trim() || !String(i.owner || '').trim()) throw new Error('A task needs a title and an owner; ask the user for the owner.'); const id = 'P' + nextProp++; proposals[id] = {type: 'task', id, data: i, state: 'pending'}; addCard(id); return {proposal_id: id, status: 'waiting for the user to click Create on the card; nothing has been saved'}; }},
  {name: 'propose_transfer', description: 'Show the user a budget-transfer card to confirm. Does NOT move money; it moves only if the user clicks Confirm. Fails if the source lacks the money.',
    inputSchema: {type: 'object', properties: {from: {type: 'string'}, to: {type: 'string'}, amount: {type: 'number'}, reason: {type: 'string'}}, required: ['from', 'to', 'amount']},
    run: i => { const c = window.GC.checkTransfer(String(i.from), String(i.to), +i.amount); if (!c.ok) throw new Error(c.error); const id = 'P' + nextProp++; proposals[id] = {type: 'transfer', id, data: {...i, check: c}, state: 'pending'}; addCard(id); return {proposal_id: id, preview: r1(c), status: 'waiting for the user to click Confirm on the card; no money has moved'}; }}
];

// ---- Rendering ----
function fmt(text) {
  let h = esc(text);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/\[(S\d+(?:\s*,\s*S\d+)*)\]/g, (m, ids) => ids.split(/\s*,\s*/).map(id => `<button class="cite" data-src="${id}" title="Show source ${id}">${id}</button>`).join(''));
  h = h.split(/\n{2,}/).map(p => /^\s*[-•*] /m.test(p) ? '<ul>' + p.split('\n').filter(l => l.trim()).map(l => '<li>' + l.replace(/^\s*[-•*]\s*/, '') + '</li>').join('') + '</ul>' : '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('');
  return h;
}
function bubble(role, html, cls) { const d = document.createElement('div'); d.className = 'msg ' + role + (cls ? ' ' + cls : ''); d.innerHTML = html; $('chatLog').append(d); d.scrollIntoView({block: 'end', behavior: 'smooth'}); return d; }
function addCard(id) {
  const p = proposals[id], d = document.createElement('div'); d.className = 'msg card-p'; d.id = 'card-' + id;
  const G = window.GC;
  if (p.type === 'task') {
    const t = p.data;
    d.innerHTML = `<b>Proposed task ${id}</b> <span class="pill p-watch">waiting for you</span><dl class="pd"><dt>Title</dt><dd>${esc(t.title)}</dd><dt>Owner</dt><dd>${esc(t.owner)}</dd><dt>Deadline</dt><dd>${esc(t.deadline || '–')}</dd><dt>Campaign</dt><dd>${esc(t.campaign_id ? G.campaignName(t.campaign_id) : '–')}</dd><dt>Success metric</dt><dd>${esc(t.metric || '–')}</dd></dl>
      <div class="pact"><button class="btn sm" data-ok="${id}">Create task</button> <button class="btn ghost sm" data-no="${id}">Dismiss</button></div><p class="note">Creating a task does not move any money.</p>`;
  } else {
    const c = p.data.check;
    d.innerHTML = `<b>Proposed transfer ${id}</b> <span class="pill p-watch">waiting for you</span><dl class="pd"><dt>Move</dt><dd>₹${c.amount.toLocaleString('en-IN')} from ${esc(c.from_name)} to ${esc(c.to_name)}</dd><dt>Balances after</dt><dd>${esc(c.from_name)} ₹${c.after.from.toLocaleString('en-IN')} · ${esc(c.to_name)} ₹${c.after.to.toLocaleString('en-IN')}</dd><dt>Forecast</dt><dd>${c.forecast_before} → ${c.forecast_after} (${c.net_change >= 0 ? '+' : ''}${c.net_change})</dd><dt>Total budget</dt><dd>₹${c.total_budget_after.toLocaleString('en-IN')}</dd>${p.data.reason ? `<dt>Reason</dt><dd>${esc(p.data.reason)}</dd>` : ''}</dl>
      <div class="pact"><button class="btn sm" data-ok="${id}">Confirm transfer</button> <button class="btn ghost sm" data-no="${id}">Dismiss</button></div><p class="note">Nothing moves until you confirm. The balances are re-checked at that moment.</p>`;
  }
  $('chatLog').append(d); d.scrollIntoView({block: 'end', behavior: 'smooth'});
}
function showSource(id) {
  const s = sources.find(x => x.id === id), box = $('srcBox');
  if (!s) { box.innerHTML = `<p class="note">Source ${esc(id)} is from an earlier session; its numbers were read then.</p>`; box.hidden = false; return; }
  box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(s.id)} · ${esc(s.tool)}</b><button class="btn ghost sm" id="srcClose">Close</button></div><p class="mut">${esc(s.label)}</p><p class="mut">Input: ${esc(JSON.stringify(s.input))}</p><pre>${esc(JSON.stringify(s.data, null, 1).slice(0, 4000))}</pre>`;
  box.hidden = false; $('srcClose').onclick = () => { box.hidden = true; };
}
function save() { try { localStorage.setItem(MEM_KEY, JSON.stringify(turns.slice(-MAX_TURNS))); } catch (e) { /* memory only */ } }
function restore() {
  try { const t = JSON.parse(localStorage.getItem(MEM_KEY) || '[]'); if (Array.isArray(t)) turns = t.filter(x => x && (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string' && x.content.trim()).slice(-MAX_TURNS); } catch (e) { turns = []; }
  for (const t of turns) { if (t.content.startsWith('[Action log]')) bubble('sys', esc(t.content.slice(13))); else bubble(t.role === 'user' ? 'me' : 'ai', t.role === 'user' ? esc(t.content) : fmt(t.content)); }
}
function log(text) { turns.push({role: 'user', content: '[Action log] ' + text}); save(); bubble('sys', esc(text)); }

// ---- Ask ----
async function ask(q) {
  q = String(q || '').trim(); if (!q || busy) return;
  if (!sample) { bubble('sys', 'The copilot needs Claude, which is available when this page is open on claude.ai while signed in.'); return; }
  $('chatIn').value = ''; bubble('me', esc(q)); turns.push({role: 'user', content: q}); save();
  const out = bubble('ai', '<span class="thinking">Thinking…</span>'), steps = document.createElement('div'); steps.className = 'steps'; out.before(steps);
  const ctl = new AbortController(); busy = ctl; $('chatStop').hidden = false; $('chatSend').disabled = true;
  let lim = null; try { lim = await sample.limits(); } catch (e) { lim = null; }
  const max = lim?.tools?.maxCount || TOOLS.length;
  const tools = TOOLS.slice(0, max).map(t => ({name: t.name, description: t.description, ...(t.inputSchema ? {inputSchema: t.inputSchema} : {}),
    execute: async (input) => { const st = document.createElement('div'); st.className = 'step'; st.textContent = 'Using ' + t.name.replace(/_/g, ' ') + '…'; steps.append(st); try { const r = await t.run(input || {}); st.textContent = '✓ ' + t.name.replace(/_/g, ' ') + (r?.source_id ? ' · ' + r.source_id : r?.proposal_id ? ' · card ' + r.proposal_id : ''); return r; } catch (e) { st.textContent = '✕ ' + t.name.replace(/_/g, ' ') + ': ' + e.message; throw e; } }}));
  const today = new Date().toISOString().slice(0, 10);
  const input = [{role: 'user', content: RULES + `\n\nToday is ${today}. The dashboard's as-of date is ${window.GCSQL?.current() || '2025-04-20'}; use it unless the user asks for another date. Next source ids start at S${nextSrc}.`}, ...turns.slice(-MAX_TURNS)];
  if (input[1]?.role === 'assistant') input.splice(1, 1);
  try {
    const {text, truncated} = await sample(input, {tools, signal: ctl.signal, onText: ({text}) => { out.innerHTML = fmt(text); }});
    out.innerHTML = fmt(text) + (truncated ? '<p class="note">Cut short. Ask for less at a time.</p>' : '');
    turns.push({role: 'assistant', content: text}); save();
  } catch (e) {
    const keep = e.text ? fmt(e.text) : '';
    const msg = {cancelled: 'Stopped.', not_granted: 'Claude was not allowed for this page, so the copilot is off. Allow it from the page’s permission prompt to use it.', sampling_disabled: 'Claude is not available for this account.', tools_unavailable: 'This view cannot run the copilot’s data tools, so it cannot answer with cited numbers here.', rate_limited: 'Too many requests just now. Try again in a minute.', session_expired: 'Your session expired. Sign in again.', refused: 'Claude declined that request.'}[e.code] || 'Something went wrong (' + (e.code || 'error') + '). Try again.';
    out.innerHTML = keep + `<p class="note">${esc(msg)}</p>`;
    if (e.text) { turns.push({role: 'assistant', content: e.text}); save(); }
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled'].includes(e.code)) { sample = null; $('chatSend').disabled = true; }
  } finally { busy = null; $('chatStop').hidden = true; if (sample) $('chatSend').disabled = false; }
}

async function onCard(e) {
  const ok = e.target.dataset.ok, no = e.target.dataset.no, src = e.target.dataset.src;
  if (src) { showSource(src); return; }
  const id = ok || no; if (!id) return; const p = proposals[id]; if (!p || p.state !== 'pending') return;
  const card = $('card-' + id); const pend = card.querySelector('.pill'); if (pend) pend.remove();
  if (no) { p.state = 'dismissed'; card.querySelector('.pact').innerHTML = '<span class="pill p-info">Dismissed</span>'; log(`User dismissed proposal ${id}; nothing was saved.`); return; }
  e.target.disabled = true;
  try {
    if (p.type === 'task') { const t = await window.GC.createTask(p.data); p.state = 'done'; card.querySelector('.pact').innerHTML = '<span class="pill p-scale">Created</span> <a href="#execute">See it in Execute</a>'; log(`User confirmed proposal ${id}: task "${t.title}" created for ${t.owner}. No money moved.`); }
    else { const c = await window.GC.executeTransfer(p.data, p.data.reason); p.state = 'done'; card.querySelector('.pact').innerHTML = '<span class="pill p-scale">Transferred</span> <a href="#decide">See the forecast</a>'; log(`User confirmed proposal ${id}: moved ₹${c.amount} from ${c.from_name} to ${c.to_name}; forecast ${c.forecast_before} → ${c.forecast_after}.`); }
  } catch (err) { e.target.disabled = false; card.querySelector('.note').textContent = 'Not done: ' + (err.message || 'error'); }
}

async function init() {
  $('chatChips').innerHTML = QUESTIONS.map(q => `<button class="chip2">${esc(q)}</button>`).join('');
  $('chatChips').addEventListener('click', e => { if (e.target.classList.contains('chip2')) ask(e.target.textContent); });
  $('chatForm').addEventListener('submit', e => { e.preventDefault(); ask($('chatIn').value); });
  $('chatIn').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask($('chatIn').value); } });
  $('chatStop').addEventListener('click', () => busy?.abort());
  $('chatClear').addEventListener('click', () => { turns = []; save(); $('chatLog').innerHTML = ''; sources = []; $('srcBox').hidden = true; });
  $('chatLog').addEventListener('click', onCard);
  restore();
  try { sample = window.claude?.use ? await claude.use('sample') : null; } catch (e) { sample = null; }
  if (!sample) { $('chatOff').hidden = false; $('chatSend').disabled = true; }
}
window.GCCopilot = {calc, TOOLS, ask};
init();
})();
