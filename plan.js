/* CampusFest Growth Center: Plan 2027, Campaigns and Tasks (Decide and Execute).
   Forecast formulas mirror the operating column of CampusFest_2027_Frozen_Model.xlsx
   (Model!24:35, Venue cases, Thresholds). 2025 channel inputs come from the same SQL views
   as the dashboard; levers below are the workbook's operating values.

   Saved state (one shape, two back ends):
     claude.ai artifact database when the page runs there (shared, survives reloads), or
     this browser's localStorage when it runs as a standalone site (survives reloads in that browser).
   Collections:
     campaigns/{id}   campaign records: edits to the 2027 plan lines and new campaigns
     tasks/{id}       tests and to-dos linked to a campaign (never move money)
     transfers/{id}   executed budget moves (the ledger; balances = plan budget + ledger)
     plan/settings    venue policy and pass holders
     experiments/{k}  referral and clash results                                              */
(() => {
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const nf = v => v == null || isNaN(v) ? '–' : Math.round(v).toLocaleString('en-IN');
const n1 = v => v == null || isNaN(v) ? '–' : (Math.round(v * 10) / 10).toLocaleString('en-IN');
const rs = v => v == null || !isFinite(v) ? '–' : '₹' + Math.round(v).toLocaleString('en-IN');
const pc = v => v == null || isNaN(v) ? '–' : (v * 100).toFixed(1) + '%';
const sgn = v => (v >= 0 ? '+' : '−') + n1(Math.abs(v));
const day = d => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}) : '–';

// ---- Workbook levers (operating column) ----
const L = {
  target: 2600, exponent: 0.6, lift: 0.04, cap: 0.93, engineFull: 20000, walkins: 125,
  clash: {costPerHeat: 2000, competitors: 50, audience: 100, compRate: 0.5, audRate: 0.15, overlap: 0.55, confirm: 0.91, show: 0.89, lift: 0, delivery: 1},
  venue: {waitlist: 88, release: 0.04, accept: 0.8, offerShow: 0.85, directShow: 0.87},
  thr: {scale: 150, stop: 300, refGapRelease: 0.091, refGapStop: 0.046, refPerkCost: 30000, refInviters: 2800, clashLift: 17, clashStop: 8, clashPace: 16},
  evidence: {refInvitersPerArm: 300, refRegs: 40, clashHeats: 5},
  pacing: [['20 Feb 2027', 900], ['13 Mar 2027', 1670], ['27 Mar 2027', 2440]]
};
// Default 2027 campaigns = the workbook's budget lines (Inputs!D17:D25). model: how the forecast treats the line.
const START = '2027-01-18', END = '2027-04-11';
const DEFAULTS = [
  {id: 'C05', name: 'Squad Referrals', model: 'C05', owner: 'Dev Malhotra', budget: 45000, target: 483},
  {id: 'C04', name: 'Campus Alliance', model: 'C04', owner: 'Meera Iyer', budget: 65000, target: 609},
  {id: 'C01', name: 'Ambassadors 2.0', model: 'C01', owner: 'Meera Iyer', budget: 50000, target: 454},
  {id: 'C07', name: 'Community Groups', model: 'C07', owner: 'Arjun Verma', budget: 20000, target: 197},
  {id: 'C06', name: 'Organic Search', model: 'C06', owner: 'Arjun Verma', budget: 15000, target: 213},
  {id: 'C02', name: 'Paid Social (retargeting only)', model: 'C02', owner: 'Arjun Verma', budget: 35000, target: 202},
  {id: 'C03', name: 'Creator Partners', model: 'C03', owner: 'Arjun Verma', budget: 0, target: 0, status: 'Stopped', decision: 'Stop'},
  {id: 'ENGINE', name: 'Show-up Engine', model: 'ENGINE', owner: 'Dev Malhotra', budget: 20000, target: 0},
  {id: 'CLASH', name: 'Campus Clash', model: 'CLASH', owner: 'Nisha Rao', budget: 40000, target: 292, start: '2027-01-25', end: '2027-03-14'}
].map(c => ({status: 'Planned', decision: '', start: START, end: END, ...c, builtin: true}));
const CONT = {id: 'CONT', name: 'Contingency', budget: 10000};
const STATUSES_C = ['Planned', 'Live', 'Paused', 'Stopped'];
const DECISIONS = ['', 'Scale', 'Change', 'Stop'];
const VENUE = {
  'A': 'Capped festival-entry pass: released passes go to the waitlist',
  'A-max': 'Capped pass, ceiling: every waitlisted person gets a released pass',
  'B': 'No cap on general entry: waitlisted people confirmed directly',
  'C': 'No recovery, or a zone-only cap'
};
const TESTS = {
  C05: ['Test squad perks against the plain referral link', 'New verified registrations per eligible inviter, perk group minus plain-link group. Release the full perk budget at a gap of 0.091 or more; stop perks below 0.046 (needs 300+ inviters per group first).'],
  C04: ['Test tiered Campus Alliance rewards against the current partner terms', 'Extra confirmed people per partner college vs matched colleges on current terms; scale only below ₹150 per extra attendee.'],
  C01: ['Test a pre-verified gate list for ambassador registrants', 'Denied or pending scans among ambassador registrants (2025: 60), and confirmed-to-admitted show-up vs 81.3% in 2025.'],
  C07: ['Test an always-on community post plus reminder sequence', 'Extra confirmed people per ₹ vs groups without the sequence; scale only below ₹150 per extra attendee.'],
  C06: ['Test a refreshed festival landing page for organic search', 'Registrations per landing-page session vs the 2025 page; keep if cost per extra attendee stays below ₹150.'],
  C02: ['Test retargeting-only paid social against a no-ads holdout', 'Cost per confirmed person. Pause retargeting if above ₹225 for two weeks.'],
  C03: ['Test removing creator posts on holdout campuses', 'Registrations lost on holdout campuses per ₹ saved; the cut holds if each lost attendee would have cost over ₹300.'],
  CLASH: ['Run the Campus Clash pilot against matched control campuses', 'Additional registrations per campus over control: expand at 17 or more, stop at 8 or fewer, after at least 5 heats.']
};
const STATUSES = ['To do', 'In progress', 'Done', 'Blocked'];

const G = window.GC = {base: {}, names: {}, tasks: [], transfers: [], campDocs: {}, settings: {venue: 'A-max', holders: 1000}, exp: {}, me: null, user: null, mode: 'memory'};

// ---- Campaigns: defaults merged with saved records ----
function campaigns() {
  const out = DEFAULTS.map(d => ({...d, ...(G.campDocs[d.id] || {}), id: d.id, model: d.model, builtin: true}));
  for (const [id, c] of Object.entries(G.campDocs)) if (!DEFAULTS.some(d => d.id === id)) out.push({status: 'Planned', decision: '', ...c, id, model: null, builtin: false});
  return out;
}
const lines = () => [...campaigns(), CONT];
function lineName(k) { return (lines().find(l => l.id === k) || {}).name || k; }

// ---- Forecast ----
function balances(transfers) {
  const b = Object.fromEntries(lines().map(l => [l.id, +l.budget || 0]));
  for (const t of transfers) { if (t.amount > 0) { b[t.from] = (b[t.from] || 0) - t.amount; b[t.to] = (b[t.to] || 0) + t.amount; } }
  return b;
}
function recovery(policy, holders) {
  const v = L.venue;
  if (policy === 'A') return Math.min(holders * v.release, v.waitlist) * v.accept * v.offerShow;
  if (policy === 'A-max') return v.waitlist * v.accept * v.offerShow;
  if (policy === 'B') return v.waitlist * v.directShow;
  return 0;
}
const active = c => c.status !== 'Stopped' && c.status !== 'Paused';
function forecast(bal, settings) {
  const cs = campaigns(), byModel = Object.fromEntries(cs.filter(c => c.model).map(c => [c.model, c]));
  const engine = byModel.ENGINE && active(byModel.ENGINE) ? bal.ENGINE || 0 : 0;
  const lift = L.lift * Math.min(1, engine / L.engineFull);
  const rows = cs.map(c => {
    const budget = bal[c.id] || 0, on = active(c);
    if (c.model === 'ENGINE') return {id: c.id, name: c.name, budget, kind: 'engine', on, attended: 0};
    if (c.model === 'CLASH') {
      const k = L.clash, campuses = on ? budget / k.costPerHeat : 0;
      const regs = (campuses * k.competitors * k.compRate + campuses * k.audience * k.audRate) * (1 - k.overlap) * k.delivery;
      const conf = regs * k.confirm, show = Math.min(k.show + k.lift, L.cap);
      return {id: c.id, name: c.name, budget, on, confirmed: conf, show, attended: conf * show, regs, campuses};
    }
    if (c.model && G.base[c.model]) {
      const b = G.base[c.model], show25 = b.confirmed_attended / b.confirmed;
      const confirmed = on ? b.confirmed * Math.pow(budget / b.spend, L.exponent) : 0;
      const show = show25 >= L.cap ? show25 : Math.min(show25 + lift, L.cap);
      return {id: c.id, name: c.name, budget, on, confirmed, show, attended: confirmed * show};
    }
    return {id: c.id, name: c.name, budget, on, kind: 'new', target: +c.target || 0, attended: 0};
  });
  const rec = recovery(settings.venue, settings.holders);
  const campaign = rows.reduce((s, r) => s + r.attended, 0);
  const total = campaign + rec + L.walkins;
  const budget = Object.values(bal).reduce((s, v) => s + v, 0);
  return {rows, recovery: rec, walkins: L.walkins, campaign, total, gap: total - L.target, budget, lift, cpa: budget / total};
}
G.forecast = forecast; G.balances = balances; G.recovery = recovery; G.L = L; G.campaigns = campaigns;

// ---- Storage back ends ----
const COLS = ['tasks', 'transfers', 'campaigns', 'plan', 'experiments'];
const LS_KEY = 'campusfest-growth-center-v1';
const local = {
  state: Object.fromEntries(COLS.map(c => [c, {}])), durable: false,
  load() { try { const raw = localStorage.getItem(LS_KEY); if (raw) { const v = JSON.parse(raw); for (const c of COLS) if (v && typeof v[c] === 'object') this.state[c] = v[c]; } localStorage.setItem(LS_KEY, JSON.stringify(this.state)); this.durable = true; } catch (e) { this.durable = false; } },
  save() { if (!this.durable) return; try { localStorage.setItem(LS_KEY, JSON.stringify(this.state)); } catch (e) { this.durable = false; throw new Error('This browser refused to save (storage full or blocked).'); } },
  emit(c) { const docs = Object.entries(this.state[c]).map(([id, d]) => ({id, ...d})); handlers[c](docs); }
};
let DB = null;
const newId = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const store = {
  async add(c, data) { if (DB) return DB.collection(c).add(data); const id = newId(c[0]); local.state[c][id] = data; local.save(); local.emit(c); return id; },
  async set(c, id, data) { if (DB) return DB.doc(c + '/' + id).set(data); local.state[c][id] = data; local.save(); local.emit(c); },
  async update(c, id, patch) { if (DB) return DB.doc(c + '/' + id).update(patch); local.state[c][id] = {...local.state[c][id], ...patch}; local.save(); local.emit(c); },
  async del(c, id) { if (DB) return DB.doc(c + '/' + id).delete(); delete local.state[c][id]; local.save(); local.emit(c); }
};
const handlers = {
  tasks: docs => { G.tasks = docs; renderTasks(); renderDiagTests(); },
  transfers: docs => { G.transfers = docs.sort((a, b) => String(a.at).localeCompare(String(b.at))); renderPlan(); },
  campaigns: docs => { G.campDocs = Object.fromEntries(docs.map(d => { const {id, ...rest} = d; return [id, rest]; })); renderPlan(); renderCampaigns(); renderTaskOptions(); },
  plan: docs => { const v = docs.find(d => d.id === 'settings'); if (v) G.settings = {venue: VENUE[v.venue] ? v.venue : 'A-max', holders: Math.max(0, +v.holders || 0)}; renderPlan(); },
  experiments: docs => { G.exp = Object.fromEntries(docs.map(d => [d.id, d])); renderExperiments(); renderIdeas(); renderCampaigns(); }
};
function saveNote(msg, bad) { const n = $('saveNote'); n.textContent = msg; n.className = 'savenote' + (bad ? ' bad' : ''); clearTimeout(saveNote.t); saveNote.t = setTimeout(() => { n.textContent = ''; }, 4000); }
async function guard(p, ok) { try { const r = await p; if (ok) saveNote(ok); return r; } catch (e) { saveNote(e?.code === 'quota_exceeded' ? 'The database is full: delete old tasks to add more.' : 'Not saved: ' + (e?.message || e?.code || 'error'), true); throw e; } }
function banner(t) { $('persist').textContent = t; $('persist').hidden = !t; }
function storageBadge() {
  const t = G.mode === 'db' ? 'Saved to the shared claude.ai database' : G.mode === 'local' ? 'Saved in this browser' : 'Not saved: changes end on reload';
  document.querySelectorAll('.storebadge').forEach(e => { e.textContent = t; e.dataset.mode = G.mode; });
}

async function connect() {
  let db = null, user = null;
  const hasClaude = !!(window.claude && window.claude.use);
  if (hasClaude) {
    try { db = await claude.use('db'); } catch (e) { db = null; }
    try { user = await claude.use('user'); G.user = user; G.me = user ? await user.id() : null; } catch (e) { G.user = null; }
  }
  if (!db) {
    local.load();
    G.mode = local.durable ? 'local' : 'memory';
    banner(local.durable ? (hasClaude ? 'The shared database is not available in this view (are you signed in?). Changes are saved in this browser only.' : '') : 'This browser blocks storage, so changes last until you reload.');
    for (const c of COLS) local.emit(c);
    storageBadge(); return;
  }
  DB = db; G.mode = 'db'; storageBadge();
  let loaded = new Set();
  const timer = setTimeout(() => { if (loaded.size < COLS.length) banner('Saved data cannot be reached yet; what you see may be out of date.'); }, 10000);
  const fail = e => { clearTimeout(timer); banner('Saved data is unavailable (' + (e.code || 'error') + ').'); };
  for (const c of COLS) db.collection(c).onSnapshot(s => {
    handlers[c](s.docs.map(d => ({id: d.id, ...d.data()})));
    if (!s.metadata.fromCache) { loaded.add(c); if (loaded.size === COLS.length) { clearTimeout(timer); banner(''); } }
  }, fail);
}

// ---- Plan 2027 ----
function renderPlan() {
  if (!G.ready) return;
  const bal = balances(G.transfers), f = forecast(bal, G.settings);
  G.current = {bal, f};
  const st = f.gap >= 0 ? `${nf(Math.round(f.gap))} above` : `${nf(Math.round(-f.gap))} below`;
  $('pTitle').textContent = `Forecast ${nf(f.total)} attendees, ${st} the ${nf(L.target)} target`;
  $('pSub').textContent = `2025 rates from the dataset × the 2027 campaigns, budgets and venue policy below, using the frozen workbook's formulas. ${G.transfers.length ? G.transfers.length + ' executed transfer' + (G.transfers.length > 1 ? 's are' : ' is') + ' included.' : 'No transfers executed yet.'}`;
  $('pKpis').innerHTML = [
    ['Forecast attendees', nf(f.total), `unrounded ${f.total.toFixed(2)}`],
    ['Gap to 2,600 target', (f.gap >= 0 ? '+' : '−') + nf(Math.abs(Math.round(f.gap))), f.gap >= 0 ? 'above target' : 'below target', f.gap >= 0 ? 'up' : 'dn'],
    ['Committed budget', rs(f.budget), Math.round(f.budget) === 300000 ? 'total unchanged by transfers' : 'differs from ₹3,00,000: check campaign budgets', Math.round(f.budget) === 300000 ? '' : 'dn'],
    ['Available contingency', rs(bal.CONT), bal.CONT > 0 ? 'unallocated' : 'fully used'],
    ['Cost per attendee', rs(f.cpa), 'budget ÷ forecast']
  ].map(([l, v, d, c]) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d ${c || ''}">${d}</div></div>`).join('');
  const rows = f.rows.map(r => {
    const off = !r.on ? ` <span class="pill p-stop">${esc((campaigns().find(c => c.id === r.id) || {}).status)}</span>` : '';
    if (r.kind === 'engine') return `<tr><td>${esc(r.name)}${off}</td><td>${rs(r.budget)}</td><td colspan="4" class="mutedcell">adds ${(f.lift * 100).toFixed(1)} pts show-up to channels below the 93% cap</td></tr>`;
    if (r.kind === 'new') return `<tr><td>${esc(r.name)}${off}</td><td>${rs(r.budget)}</td><td colspan="4" class="mutedcell">new campaign, no history: target ${nf(r.target)} attendees is not counted in the forecast until a test shows results</td></tr>`;
    return `<tr><td>${esc(r.name)}${off}</td><td>${rs(r.budget)}</td><td>${nf(r.confirmed)}</td><td>${pc(r.show)}</td><td>${n1(r.attended)}</td><td>${r.attended > 0.5 ? rs(r.budget / r.attended) : '–'}</td></tr>`;
  }).join('');
  $('pTable').innerHTML = `<thead><tr><th>Budget line</th><th>Budget</th><th>Confirmed</th><th>Show-up</th><th>Attendees</th><th>₹ / attendee</th></tr></thead><tbody>${rows}
    <tr><td>Venue recovery (policy ${esc(G.settings.venue)})</td><td>–</td><td></td><td></td><td>${n1(f.recovery)}</td><td></td></tr>
    <tr><td>Walk-ins</td><td>–</td><td></td><td></td><td>${nf(f.walkins)}</td><td></td></tr>
    <tr><td>Contingency</td><td>${rs(bal.CONT)}</td><td colspan="4" class="mutedcell">not forecast to produce attendees</td></tr>
    <tr class="tot"><td>Total</td><td>${rs(f.budget)}</td><td></td><td></td><td>${n1(f.total)}</td><td>${rs(f.cpa)}</td></tr></tbody>`;
  $('venueSel').value = G.settings.venue; if (document.activeElement !== $('holders')) $('holders').value = G.settings.holders;
  $('holdersRow').hidden = G.settings.venue !== 'A';
  $('venueCases').innerHTML = Object.keys(VENUE).map(k => {
    const t = forecast(bal, {...G.settings, venue: k}), g = t.total - L.target;
    return `<tr class="${k === G.settings.venue ? 'sel' : ''}"><td><b>${k}</b> ${esc(VENUE[k])}</td><td>${n1(t.recovery)}</td><td>${n1(t.total)}</td><td class="${g >= 0 ? 'up' : 'dn'}">${g >= 0 ? nf(Math.round(g)) + ' above' : nf(Math.round(-g)) + ' below'}</td></tr>`;
  }).join('');
  $('pacing').innerHTML = L.pacing.map(([d, n]) => `<div class="row"><span>${d}</span><div class="bar"><i style="width:${n / 2800 * 100}%;background:var(--amber)"></i></div><span class="n">${nf(n)}</span></div>`).join('') +
    '<p class="note">Registration checkpoints from the frozen model. The 2027 campaign starts on 18 Jan 2027, so there are no 2027 registrations to compare yet; actuals will plot against these lines once they arrive.</p>';
  renderTransferForm(); renderLedger(); renderCampaigns(); renderIdeas();
}

function renderTransferForm() {
  const opts = lines().map(l => `<option value="${esc(l.id)}">${esc(l.name)} · ${rs(G.current.bal[l.id])}</option>`).join('');
  for (const id of ['trFrom', 'trTo']) { const s = $(id), v = s.value; s.innerHTML = opts; s.value = v && G.current.bal[v] != null ? v : (id === 'trFrom' ? 'CONT' : 'C05'); }
  preview();
}
function preview() {
  const {bal, f} = G.current, from = $('trFrom').value, to = $('trTo').value, amt = Math.round(+$('trAmt').value || 0), box = $('trPreview'), btn = $('trGo');
  const avail = bal[from] || 0;
  let err = '';
  if (from === to) err = 'Choose two different budget lines.';
  else if (amt <= 0) err = 'Enter an amount above ₹0.';
  else if (avail <= 0) err = `${lineName(from)} has nothing left to move. Choose another source line.`;
  else if (amt > avail) err = `${lineName(from)} has ${rs(avail)} available; ${rs(amt)} requested, so the transfer is ${rs(amt - avail)} short. Move ${rs(avail)} from here and the rest from another line.`;
  btn.disabled = !!err; $('trConfirm').hidden = true;
  if (err) { box.innerHTML = `<div class="err">${esc(err)}</div>`; G.pending = null; return; }
  const nb = {...bal, [from]: bal[from] - amt, [to]: (bal[to] || 0) + amt}, f2 = forecast(nb, G.settings);
  const att = (fc, k) => (fc.rows.find(r => r.id === k) || {}).attended || 0;
  const kind = k => (f.rows.find(r => r.id === k) || {}).kind;
  const lost = att(f, from) - att(f2, from), gained = att(f2, to) - att(f, to), net = f2.total - f.total;
  const lab = (k, v, s) => kind(k) === 'engine' ? 'via show-up' : kind(k) === 'new' ? 'not modelled' : v < 0.05 ? '0' : s + n1(v);
  G.pending = {from, to, amount: amt, before: {from: bal[from], to: bal[to] || 0}, after: {from: nb[from], to: nb[to]}, forecast_before: f.total, forecast_after: f2.total};
  box.innerHTML = `<table class="mini"><tr><th></th><th>Before</th><th>After</th></tr>
    <tr><td>${esc(lineName(from))} <span class="mut">(available ${rs(avail)})</span></td><td>${rs(bal[from])}</td><td>${rs(nb[from])}</td></tr>
    <tr><td>${esc(lineName(to))}</td><td>${rs(bal[to] || 0)}</td><td>${rs(nb[to])}</td></tr>
    <tr><td>Total budget</td><td>${rs(f.budget)}</td><td>${rs(f2.budget)}</td></tr></table>
    <div class="impact"><div><b>${lab(from, lost, '−')}</b><span>attendees lost at ${esc(lineName(from))}</span></div>
    <div><b>${lab(to, gained, '+')}</b><span>attendees gained at ${esc(lineName(to))}</span></div>
    <div><b class="${net >= 0 ? 'up' : 'dn'}">${sgn(net)}</b><span>net: forecast ${n1(f.total)} → ${n1(f2.total)}</span></div></div>
    <p class="note">Preview only. Nothing moves until you confirm and execute.</p>`;
}
async function execute() {
  const p = G.pending; if (!p) return;
  const bal = balances(G.transfers);
  if (p.amount > (bal[p.from] || 0)) { preview(); return; }
  const rec = {...p, from_name: lineName(p.from), to_name: lineName(p.to), at: new Date().toISOString(), by: G.me || null, note: $('trNote').value.slice(0, 200)};
  $('trGo').disabled = true; $('trExec').disabled = true;
  try { await guard(store.add('transfers', rec), `Moved ${rs(p.amount)} from ${lineName(p.from)} to ${lineName(p.to)}. Balances and forecast updated.`); $('trNote').value = ''; }
  finally { $('trExec').disabled = false; $('trConfirm').hidden = true; preview(); }
}
async function renderLedger() {
  const el = $('ledger');
  if (!G.transfers.length) { el.innerHTML = '<p class="note">No transfers yet. Executed transfers are logged here with who made them and the forecast before and after.</p>'; return; }
  let names = {};
  try { const ids = [...new Set(G.transfers.map(t => t.by).filter(Boolean))]; if (G.user && ids.length) { const ps = await G.user.profiles(ids); for (const id of ids) names[id] = ps?.[id]?.name || ''; } } catch (e) { names = {}; }
  el.innerHTML = '<table class="mini"><tr><th>When</th><th>Move</th><th>Amount</th><th>Forecast</th><th>By</th></tr>' + G.transfers.slice().reverse().map(t => `<tr><td>${esc(new Date(t.at).toLocaleString('en-IN', {dateStyle: 'medium', timeStyle: 'short'}))}</td><td>${esc(t.from_name || t.from)} → ${esc(t.to_name || t.to)}${t.note ? `<br><span class="mut">${esc(t.note)}</span>` : ''}</td><td>${rs(t.amount)}</td><td>${n1(t.forecast_before)} → ${n1(t.forecast_after)}</td><td>${esc(names[t.by] || (t.by ? 'Someone' : G.mode === 'db' ? '–' : 'this browser'))}</td></tr>`).join('') + '</table>';
}

// ---- Experiments: evidence first, economics second ----
function renderExperiments() {
  if (!G.ready) return;
  const T = L.thr, E = L.evidence, b = G.base.C05, conf = b.confirmed / b.registered, show = b.confirmed_attended / b.confirmed;
  const r = G.exp.referral, c = G.exp.clash;
  if (r && document.activeElement?.closest('#expRef') == null) { $('rPi').value = r.perk_inviters; $('rPr').value = r.perk_regs; $('rLi').value = r.plain_inviters; $('rLr').value = r.plain_regs; }
  if (c && document.activeElement?.closest('#expClash') == null) { $('cH').value = c.heats; $('cS').value = c.signups_per_heat; $('cL').value = c.lift_per_campus; }
  let out = '';
  if (r && r.perk_inviters > 0 && r.plain_inviters > 0) {
    const pr = r.perk_regs / r.perk_inviters, lr = r.plain_regs / r.plain_inviters, gap = pr - lr;
    const cost = gap > 0 ? T.refPerkCost / (gap * T.refInviters * conf * show) : null;
    const minArm = Math.min(r.perk_inviters, r.plain_inviters), regs = r.perk_regs + r.plain_regs;
    const enough = minArm >= E.refInvitersPerArm && regs >= E.refRegs;
    const [cls, verdict] = !enough ? ['p-watch', 'Continue collecting results'] : gap >= T.refGapRelease ? ['p-scale', 'Release the full perk budget'] : gap < T.refGapStop ? ['p-stop', 'Stop perks; keep the plain link'] : ['p-watch', 'Hold: keep testing at the current size'];
    const why = !enough ? `Not enough evidence yet: ${nf(minArm)} inviters in the smaller group (need ${E.refInvitersPerArm}) and ${nf(regs)} new registrations in total (need ${E.refRegs}). The thresholds apply once both are met.` : gap >= T.refGapRelease ? `The gap of ${gap.toFixed(3)} clears ${T.refGapRelease}, so each extra attendee costs under ₹150.` : gap < T.refGapStop ? `The gap of ${gap.toFixed(3)} is below ${T.refGapStop}, so each extra attendee costs over ₹300.` : `The gap of ${gap.toFixed(3)} sits between ${T.refGapStop} and ${T.refGapRelease}.`;
    out += `<div class="exp"><h3>Squad perks vs plain link</h3><div class="expg"><div><b>${pr.toFixed(3)}</b><span>new verified registrations per inviter, perk group (${nf(r.perk_inviters)} inviters)</span></div><div><b>${lr.toFixed(3)}</b><span>plain-link group (${nf(r.plain_inviters)} inviters)</span></div><div><b>${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(3)}</b><span>gap; release at ${T.refGapRelease}, stop below ${T.refGapStop}</span></div><div><b>${cost ? rs(cost) : 'n/a'}</b><span>cost per extra attendee from perks${enough ? '' : ' (provisional)'}</span></div></div>
      <p><span class="pill ${cls}">${verdict}</span></p><p class="note">${esc(why)}</p></div>`;
  } else out += '<div class="exp"><h3>Squad perks vs plain link</h3><p class="note">No results entered yet.</p></div>';
  if (c && c.heats > 0) {
    const lift = +c.lift_per_campus, cost = lift > 0 ? L.clash.costPerHeat / (lift * L.clash.confirm * L.clash.show) : null, paced = c.signups_per_heat >= T.clashPace;
    const enough = c.heats >= E.clashHeats;
    const [cls, verdict] = !enough ? ['p-watch', 'Continue collecting results'] : lift >= T.clashLift ? ['p-scale', 'Expand the pilot'] : lift <= T.clashStop ? ['p-stop', 'Stop Campus Clash'] : ['p-watch', 'Hold the pilot at its current size'];
    const why = !enough ? `${nf(c.heats)} heat${c.heats === 1 ? '' : 's'} run; decisions need at least ${E.clashHeats} heats with matched control campuses. Keep the pilot at its current size until then.` : lift >= T.clashLift ? `${n1(lift)} extra registrations per campus clears the ${T.clashLift} needed for expansion.` : lift <= T.clashStop ? `${n1(lift)} extra registrations per campus is at or below the stop line of ${T.clashStop}.` : `Expansion needs ${T.clashLift} additional registrations per campus over the control; the pilot shows ${n1(lift)}.${paced ? ` Sign-ups are healthy (${n1(c.signups_per_heat)} per heat vs ${T.clashPace} pacing), but sign-ups alone do not prove extra attendees.` : ''}`;
    out += `<div class="exp"><h3>Campus Clash pilot vs matched control campuses</h3><div class="expg"><div><b>${n1(c.signups_per_heat)}</b><span>sign-ups per heat (pacing line ${T.clashPace}) ${paced ? '· on pace' : '· behind pace'}</span></div><div><b>${n1(lift)}</b><span>additional registrations per campus over control (expand at ${T.clashLift}, stop at ${T.clashStop} or fewer)</span></div><div><b>${nf(c.heats)}</b><span>heats run (need ${E.clashHeats})</span></div><div><b>${cost ? rs(cost) : 'n/a'}</b><span>cost per extra attendee${enough ? '' : ' (provisional)'}</span></div></div>
      <p><span class="pill ${cls}">${verdict}</span></p><p class="note">${esc(why)}</p></div>`;
  } else out += '<div class="exp"><h3>Campus Clash pilot</h3><p class="note">No results entered yet.</p></div>';
  $('expOut').innerHTML = out;
}

// ---- Scale / change / stop: one rule for every idea ----
const VERDICT = {Scale: 'p-scale', Change: 'p-watch', Stop: 'p-stop', 'Collecting evidence': 'p-info', 'Stopped': 'p-stop', 'Paused': 'p-watch'};
function ruleFor(c) {
  const T = L.thr, E = L.evidence;
  if (c.model === 'C05') {
    const r = G.exp.referral;
    if (!r || !(r.perk_inviters > 0 && r.plain_inviters > 0)) return {v: 'Collecting evidence', why: 'Squad-perk test not reported yet: release at a gap of 0.091 new verified registrations per inviter, stop below 0.046.'};
    const gap = r.perk_regs / r.perk_inviters - r.plain_regs / r.plain_inviters;
    if (Math.min(r.perk_inviters, r.plain_inviters) < E.refInvitersPerArm || r.perk_regs + r.plain_regs < E.refRegs) return {v: 'Collecting evidence', why: `Gap ${gap.toFixed(3)} so far, but the sample is below 300 inviters per group or 40 registrations.`};
    return gap >= T.refGapRelease ? {v: 'Scale', why: `Perk gap ${gap.toFixed(3)} ≥ 0.091: release the full perk budget.`} : gap < T.refGapStop ? {v: 'Stop', why: `Perk gap ${gap.toFixed(3)} < 0.046: stop perks, keep the plain link.`} : {v: 'Change', why: `Perk gap ${gap.toFixed(3)} is between 0.046 and 0.091: hold at the current size.`};
  }
  if (c.model === 'CLASH') {
    const k = G.exp.clash;
    if (!k || !(k.heats > 0)) return {v: 'Collecting evidence', why: 'Pilot not reported yet: expand at 17 extra registrations per campus over control, stop at 8 or fewer.'};
    if (k.heats < E.clashHeats) return {v: 'Collecting evidence', why: `${k.heats} heat${k.heats > 1 ? 's' : ''} run; a verdict needs 5.`};
    const lift = +k.lift_per_campus;
    return lift >= T.clashLift ? {v: 'Scale', why: `${n1(lift)} extra registrations per campus ≥ 17: expand.`} : lift <= T.clashStop ? {v: 'Stop', why: `${n1(lift)} extra registrations per campus ≤ 8: stop.`} : {v: 'Change', why: `${n1(lift)} extra registrations per campus, below the 17 needed: hold the pilot at its size.`};
  }
  if (c.model === 'C02' && c.cpc_2wk > 0) {
    return c.cpc_2wk > 225 ? {v: 'Stop', why: `Retargeting at ${rs(c.cpc_2wk)} per confirmed for two weeks, above ₹225: pause it.`} : {v: 'Change', why: `Retargeting at ${rs(c.cpc_2wk)} per confirmed, within ₹225: keep it retargeting-only at its budget.`};
  }
  if (c.model === 'C03' && !(c.test_extra > 0)) return {v: 'Stop', why: 'Cut in the plan: ₹337 per attendee in 2025; each attendee it would add costs over ₹300.'};
  if (c.test_spend > 0 && c.test_extra > 0) {
    const cost = c.test_spend / c.test_extra;
    if (!c.test_ok) return {v: 'Collecting evidence', why: `${rs(cost)} per extra attendee so far, but the sample is not yet the planned size.`};
    return cost < T.scale ? {v: 'Scale', why: `${rs(cost)} per extra attendee, under ₹150.`} : cost > T.stop ? {v: 'Stop', why: `${rs(cost)} per extra attendee, over ₹300.`} : {v: 'Change', why: `${rs(cost)} per extra attendee, between ₹150 and ₹300: adjust before adding money.`};
  }
  if (c.model === 'ENGINE') return {v: 'Collecting evidence', why: 'Reminder test not reported: record spend and extra attendees (show-up lift × confirmed) on the campaign.'};
  return {v: 'Collecting evidence', why: c.builtin ? 'Run as budgeted; no test result recorded yet.' : 'New idea: no test result yet, so it is not in the forecast.'};
}
G.ruleFor = ruleFor;
function renderIdeas() {
  if (!G.ready) return;
  const f = G.current?.f;
  $('ideas').innerHTML = campaigns().map(c => {
    const r = ruleFor(c), off = c.status === 'Stopped' || c.status === 'Paused';
    const fr = f?.rows.find(x => x.id === c.id) || {};
    const fc = fr.kind === 'engine' ? 'show-up lift' : fr.kind === 'new' ? 'not modelled' : n1(fr.attended) + ' att.';
    const mis = c.decision && c.decision !== r.v && r.v !== 'Collecting evidence' ? `<span class="mis">Recorded "${esc(c.decision)}" differs from the rule</span>` : '';
    const btn = ['Scale', 'Change', 'Stop'].includes(r.v) && c.decision !== r.v ? `<button class="btn ghost sm" data-apply="${esc(c.id)}" data-v="${r.v}">Record "${r.v}"</button>` : '';
    return `<div class="idea"><div><span class="big">${esc(c.name)}</span><br><span class="mut">${esc(c.owner || '–')} · ${rs(G.current?.bal[c.id])} · ${fc}</span>${off ? ` <span class="pill p-stop">${esc(c.status)}</span>` : ''}</div>
      <div class="why">${esc(r.why)}</div>
      <div><span class="mut">Rule</span><br><span class="pill ${VERDICT[r.v]}">${esc(r.v)}</span></div>
      <div><span class="mut">Recorded decision</span><br>${c.decision ? `<span class="pill ${VERDICT[c.decision]}">${esc(c.decision)}</span>` : '<span class="mut">none yet</span>'} ${btn}${mis}</div></div>`;
  }).join('');
}
async function applyDecision(id, v) {
  const c = campaigns().find(x => x.id === id); if (!c) return;
  const prev = G.campDocs[id] || {};
  await guard(store.set('campaigns', id, {...prev, decision: v, decided_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...(c.builtin ? {} : {name: c.name, owner: c.owner})}), `${c.name}: decision recorded as ${v}.`);
}

// ---- Campaign records ----
function renderCampaigns() {
  if (!G.ready) return;
  const bal = G.current?.bal || balances(G.transfers), f = G.current?.f || forecast(bal, G.settings);
  const cs = campaigns();
  $('campList').innerHTML = '<div class="scroll"><table class="tasks"><thead><tr><th>Campaign</th><th>Owner</th><th>Dates</th><th>Plan budget</th><th>Budget now</th><th>Target</th><th>Forecast</th><th>Status</th><th>Rule</th><th>Decision</th><th></th></tr></thead><tbody>' + cs.map(c => {
    const r = f.rows.find(x => x.id === c.id) || {};
    const fc = r.kind === 'engine' ? 'show-up lift' : r.kind === 'new' ? 'not modelled' : n1(r.attended);
    return `<tr><td class="wrap"><b>${esc(c.name)}</b>${c.builtin ? '' : ' <span class="pill p-watch">new</span>'}${c.channel ? `<br><span class="mut">${esc(c.channel)}</span>` : ''}</td><td>${esc(c.owner)}</td><td>${esc(day(c.start))} – ${esc(day(c.end))}</td><td>${rs(c.budget)}</td><td>${rs(bal[c.id])}</td><td>${c.target ? nf(c.target) : '–'}</td><td>${fc}</td>
      <td><span class="pill ${c.status === 'Live' ? 'p-scale' : c.status === 'Planned' ? 'p-watch' : 'p-stop'}">${esc(c.status)}</span></td><td><span class="pill ${VERDICT[ruleFor(c).v]}" title="${esc(ruleFor(c).why)}">${esc(ruleFor(c).v)}</span></td><td>${c.decision ? `<span class="pill ${c.decision === 'Scale' ? 'p-scale' : c.decision === 'Stop' ? 'p-stop' : 'p-watch'}">${esc(c.decision)}</span>` : '–'}</td>
      <td><button class="btn ghost sm" data-cedit="${esc(c.id)}">Edit</button></td></tr>`;
  }).join('') + '</tbody></table></div><p class="note">Targets on the built-in campaigns are the frozen model\'s operating attendees per line. "Plan budget" is the campaign record; transfers move "Budget now". Paused or stopped campaigns drop out of the forecast.</p>';
}
function openCampaign(id) {
  const c = id ? campaigns().find(x => x.id === id) : {name: '', owner: '', start: START, end: END, budget: 0, target: 0, status: 'Planned', decision: '', channel: ''};
  $('cmId').value = id || ''; $('cmName').value = c.name || ''; $('cmOwner').value = c.owner || ''; $('cmStart').value = c.start || ''; $('cmEnd').value = c.end || '';
  $('cmTarget').value = c.target || 0; $('cmStatus').value = c.status || 'Planned'; $('cmDecision').value = c.decision || ''; $('cmChannel').value = c.channel || '';
  $('cmTSpend').value = c.test_spend || ''; $('cmTExtra').value = c.test_extra || ''; $('cmTOk').checked = !!c.test_ok; $('cmCpc').value = c.cpc_2wk || '';
  $('cmCpcRow').hidden = c.model !== 'C02';
  $('cmBudgetNote').textContent = id ? 'To change this campaign\'s money, use Move budget below so the ₹3,00,000 total and the log stay intact.' : 'New campaigns start at ₹0. Fund them with Move budget below.';
  $('cmBudget').value = id ? c.budget : 0; $('cmBudget').disabled = true;
  $('cmHead').textContent = id ? `Edit ${c.name}` : 'Add a campaign'; $('cmErr').textContent = '';
  $('cmodal').hidden = false; $('cmName').focus();
}
async function saveCampaign(e) {
  e.preventDefault();
  const id = $('cmId').value;
  const v = {name: $('cmName').value.trim().slice(0, 80), owner: $('cmOwner').value.trim().slice(0, 60), start: $('cmStart').value, end: $('cmEnd').value, target: Math.max(0, Math.round(+$('cmTarget').value || 0)), status: $('cmStatus').value, decision: $('cmDecision').value, channel: $('cmChannel').value.trim().slice(0, 80), test_spend: Math.max(0, +$('cmTSpend').value || 0), test_extra: Math.max(0, +$('cmTExtra').value || 0), test_ok: $('cmTOk').checked, cpc_2wk: Math.max(0, +$('cmCpc').value || 0), updated_at: new Date().toISOString()};
  if (!v.name) { $('cmErr').textContent = 'Name the campaign.'; return; }
  if (!v.owner) { $('cmErr').textContent = 'Assign an owner.'; return; }
  if (v.start && v.end && v.end < v.start) { $('cmErr').textContent = 'The end date is before the start date.'; return; }
  $('cmSave').disabled = true;
  try {
    if (id) { const prev = G.campDocs[id] || {}; await guard(store.set('campaigns', id, {...prev, ...v}), `${v.name} saved.`); }
    else await guard(store.add('campaigns', {...v, budget: 0, created_at: v.updated_at, created_by: G.me || null}), `${v.name} added at ₹0. Fund it with Move budget.`);
    $('cmodal').hidden = true;
  } catch (err) { $('cmErr').textContent = 'Not saved. ' + (err?.message || ''); }
  finally { $('cmSave').disabled = false; }
}

// ---- Tasks ----
function campaignName(id) { return (campaigns().find(c => c.id === id) || {}).name || G.names[id] || id || '—'; }
function renderTaskOptions() {
  if (!G.ready) return;
  const opts = campaigns().map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  const keep = [$('tkCampaign').value, $('taskFilter').value];
  $('tkCampaign').innerHTML = '<option value="">No campaign</option>' + opts;
  $('taskFilter').innerHTML = '<option value="">All campaigns</option>' + opts;
  $('tkCampaign').value = keep[0]; $('taskFilter').value = keep[1];
}
function openTask(campaignId, task) {
  const t = task || {title: (TESTS[campaignId] || ['New task'])[0], metric: (TESTS[campaignId] || ['', ''])[1], campaign_id: campaignId || '', owner: '', deadline: '2027-02-20', status: 'To do', notes: ''};
  $('tkId').value = task ? task.id : '';
  $('tkTitle').value = t.title || ''; $('tkOwner').value = t.owner || ''; $('tkDeadline').value = t.deadline || '';
  $('tkCampaign').value = t.campaign_id || ''; $('tkMetric').value = t.metric || ''; $('tkStatus').value = t.status || 'To do'; $('tkNotes').value = t.notes || '';
  $('tkHead').textContent = task ? 'Edit task' : campaignId ? `Create a test for ${campaignName(campaignId)}` : 'New task';
  $('tkErr').textContent = '';
  $('modal').hidden = false; $('tkTitle').focus();
}
G.openTask = openTask;
async function saveTask(e) {
  e.preventDefault();
  const v = {title: $('tkTitle').value.trim().slice(0, 160), owner: $('tkOwner').value.trim().slice(0, 60), deadline: $('tkDeadline').value, campaign_id: $('tkCampaign').value, metric: $('tkMetric').value.trim().slice(0, 400), status: $('tkStatus').value, notes: $('tkNotes').value.trim().slice(0, 600)};
  if (!v.title) { $('tkErr').textContent = 'Give the task a title.'; return; }
  if (!v.owner) { $('tkErr').textContent = 'Assign an owner.'; return; }
  v.campaign_name = campaignName(v.campaign_id); v.updated_at = new Date().toISOString();
  const id = $('tkId').value;
  $('tkSave').disabled = true;
  try {
    if (id) await guard(store.update('tasks', id, v), 'Task updated.');
    else await guard(store.add('tasks', {...v, created_at: v.updated_at, created_by: G.me || null}), `Task saved for ${v.owner}. No budget was moved.`);
    $('modal').hidden = true;
  } catch (err) { $('tkErr').textContent = 'Not saved. ' + (err?.message || ''); }
  finally { $('tkSave').disabled = false; }
}
function renderTasks() {
  if (!G.ready) return;
  const el = $('taskList'), f = $('taskFilter').value;
  const list = G.tasks.filter(t => !f || t.campaign_id === f).sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)));
  $('taskCount').textContent = `${G.tasks.length} task${G.tasks.length === 1 ? '' : 's'} · ${G.tasks.filter(t => t.status === 'In progress').length} in progress · ${G.tasks.filter(t => t.status === 'Done').length} done`;
  if (!list.length) { el.innerHTML = `<p class="note">${G.tasks.length ? 'No tasks for this campaign.' : 'No tasks yet. Use "Create test" on a channel in Diagnose, or New task.'}</p>`; return; }
  el.innerHTML = '<div class="scroll"><table class="tasks"><thead><tr><th>Task</th><th>Campaign</th><th>Owner</th><th>Deadline</th><th>Status</th><th></th></tr></thead><tbody>' + list.map(t => `<tr>
    <td class="wrap"><b>${esc(t.title)}</b><br><span class="mut">Success metric: ${esc(t.metric)}</span>${t.notes ? `<br><span class="mut">${esc(t.notes)}</span>` : ''}</td>
    <td>${esc(campaignName(t.campaign_id))}</td><td>${esc(t.owner)}</td><td>${esc(day(t.deadline))}</td>
    <td><select data-status="${esc(t.id)}" aria-label="Status">${STATUSES.map(s => `<option${s === t.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
    <td><button class="btn ghost sm" data-edit="${esc(t.id)}">Edit</button> <button class="btn ghost sm" data-del="${esc(t.id)}">Delete</button></td></tr>`).join('') + '</tbody></table></div>';
}
function renderDiagTests() {
  document.querySelectorAll('[data-test]').forEach(b => {
    const n = G.tasks.filter(t => t.campaign_id === b.dataset.test).length;
    const tag = b.parentElement.querySelector('.tcount');
    if (tag) tag.textContent = n ? `${n} task${n > 1 ? 's' : ''}` : '';
  });
}
G.renderDiagTests = renderDiagTests;

// ---- Hooks for the copilot (the same paths the buttons use) ----
G.lineName = lineName; G.lines = lines; G.campaignName = campaignName;
G.createTask = async v => {
  const t = {title: String(v.title || '').slice(0, 160), owner: String(v.owner || '').slice(0, 60), deadline: String(v.deadline || ''), campaign_id: String(v.campaign_id || ''), metric: String(v.metric || '').slice(0, 400), status: 'To do', notes: String(v.notes || '').slice(0, 600)};
  if (!t.title || !t.owner) throw new Error('A task needs a title and an owner.');
  t.campaign_name = campaignName(t.campaign_id); t.updated_at = t.created_at = new Date().toISOString(); t.created_by = G.me || null; t.via = 'copilot';
  await guard(store.add('tasks', t), `Task saved for ${t.owner}. No budget was moved.`);
  return t;
};
G.checkTransfer = (from, to, amount) => {
  const bal = balances(G.transfers), f = forecast(bal, G.settings), amt = Math.round(+amount || 0), ids = lines().map(l => l.id);
  if (!ids.includes(from) || !ids.includes(to)) return {ok: false, error: `Unknown budget line. Valid ids: ${ids.join(', ')}`};
  if (from === to) return {ok: false, error: 'Source and destination are the same.'};
  if (amt <= 0) return {ok: false, error: 'Amount must be above 0.'};
  const avail = bal[from] || 0;
  if (amt > avail) return {ok: false, error: `${lineName(from)} has ₹${avail} available; ₹${amt} requested; short by ₹${amt - avail}.`, available: avail, shortfall: amt - avail};
  const nb = {...bal, [from]: bal[from] - amt, [to]: (bal[to] || 0) + amt}, f2 = forecast(nb, G.settings);
  const att = (fc, k) => (fc.rows.find(r => r.id === k) || {}).attended || 0;
  return {ok: true, from, to, amount: amt, from_name: lineName(from), to_name: lineName(to), available: avail, before: {from: bal[from], to: bal[to] || 0}, after: {from: nb[from], to: nb[to]},
    attendees_lost_at_source: +(att(f, from) - att(f2, from)).toFixed(1), attendees_gained_at_destination: +(att(f2, to) - att(f, to)).toFixed(1),
    forecast_before: +f.total.toFixed(1), forecast_after: +f2.total.toFixed(1), net_change: +(f2.total - f.total).toFixed(1), total_budget_after: f2.budget};
};
G.executeTransfer = async (p, note) => {
  const c = G.checkTransfer(p.from, p.to, p.amount);
  if (!c.ok) throw new Error(c.error);
  const rec = {from: c.from, to: c.to, amount: c.amount, before: c.before, after: c.after, forecast_before: c.forecast_before, forecast_after: c.forecast_after, from_name: c.from_name, to_name: c.to_name, at: new Date().toISOString(), by: G.me || null, note: String(note || '').slice(0, 200), via: 'copilot'};
  await guard(store.add('transfers', rec), `Moved ₹${c.amount.toLocaleString('en-IN')} from ${c.from_name} to ${c.to_name}.`);
  return c;
};

// ---- Init (called by the dashboard once the database is loaded) ----
G.init = (base, names) => {
  G.base = base; G.names = names; G.ready = true;
  $('ownerList').innerHTML = ['Dev Malhotra', 'Meera Iyer', 'Nisha Rao', 'Arjun Verma'].map(o => `<option value="${o}">`).join('');
  $('venueSel').innerHTML = Object.keys(VENUE).map(k => `<option value="${k}">${k}: ${esc(VENUE[k])}</option>`).join('');
  $('cmStatus').innerHTML = STATUSES_C.map(s => `<option>${s}</option>`).join('');
  $('cmDecision').innerHTML = DECISIONS.map(s => `<option value="${s}">${s || 'No decision yet'}</option>`).join('');
  $('venueSel').addEventListener('change', () => guard(store.set('plan', 'settings', {...G.settings, venue: $('venueSel').value}), 'Venue policy saved.'));
  let ht; $('holders').addEventListener('input', () => { clearTimeout(ht); ht = setTimeout(() => { const h = Math.max(0, Math.round(+$('holders').value || 0)); if (h !== G.settings.holders) guard(store.set('plan', 'settings', {...G.settings, holders: h}), 'Pass holders saved.'); }, 500); });
  ['trFrom', 'trTo', 'trAmt'].forEach(id => $(id).addEventListener('input', preview));
  $('trGo').addEventListener('click', () => { if (!G.pending) return; $('trConfirmTxt').textContent = `Move ${rs(G.pending.amount)} from ${lineName(G.pending.from)} to ${lineName(G.pending.to)}? Balances become ${rs(G.pending.after.from)} and ${rs(G.pending.after.to)}; the forecast moves from ${n1(G.pending.forecast_before)} to ${n1(G.pending.forecast_after)}. The transfer is logged.`; $('trConfirm').hidden = false; $('trExec').focus(); });
  $('trCancel').addEventListener('click', () => { $('trConfirm').hidden = true; });
  $('trExec').addEventListener('click', execute);
  $('expRef').addEventListener('submit', e => { e.preventDefault(); const v = {perk_inviters: Math.max(0, +$('rPi').value || 0), perk_regs: Math.max(0, +$('rPr').value || 0), plain_inviters: Math.max(0, +$('rLi').value || 0), plain_regs: Math.max(0, +$('rLr').value || 0), updated_at: new Date().toISOString()}; guard(store.set('experiments', 'referral', v), 'Referral results saved.'); });
  $('expClash').addEventListener('submit', e => { e.preventDefault(); const v = {heats: Math.max(0, +$('cH').value || 0), signups_per_heat: Math.max(0, +$('cS').value || 0), lift_per_campus: +$('cL').value || 0, updated_at: new Date().toISOString()}; guard(store.set('experiments', 'clash', v), 'Clash results saved.'); });
  $('tkForm').addEventListener('submit', saveTask);
  $('tkCancel').addEventListener('click', () => { $('modal').hidden = true; });
  $('cmForm').addEventListener('submit', saveCampaign);
  $('cmCancel').addEventListener('click', () => { $('cmodal').hidden = true; });
  for (const m of ['modal', 'cmodal']) $(m).addEventListener('keydown', e => { if (e.key === 'Escape') $(m).hidden = true; });
  $('newTask').addEventListener('click', () => openTask(''));
  $('newCamp').addEventListener('click', () => openCampaign(''));
  $('campList').addEventListener('click', e => { const id = e.target.dataset.cedit; if (id) openCampaign(id); });
  $('ideas').addEventListener('click', e => { const id = e.target.dataset.apply; if (id) applyDecision(id, e.target.dataset.v); });
  $('taskFilter').addEventListener('change', renderTasks);
  $('taskList').addEventListener('change', e => { const id = e.target.dataset.status; if (id) guard(store.update('tasks', id, {status: e.target.value, updated_at: new Date().toISOString()}), 'Status saved.'); });
  $('taskList').addEventListener('click', e => {
    const ed = e.target.dataset.edit, del = e.target.dataset.del;
    if (ed) openTask('', G.tasks.find(t => t.id === ed));
    if (del) { if (e.target.dataset.armed) guard(store.del('tasks', del), 'Task deleted.'); else { e.target.dataset.armed = '1'; e.target.textContent = 'Confirm delete'; } }
  });
  renderTaskOptions(); renderPlan(); renderCampaigns(); renderExperiments(); renderTasks(); storageBadge();
  connect();
};
})();
