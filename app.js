/* Golf league site. All numbers are calculated from data.json; edit data, not code. */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sum = a => a.reduce((x, y) => x + y, 0);
const fmt = n => n === 0 ? 'E' : (n > 0 ? '+' : '−') + Math.abs(Math.round(n * 100) / 100);
const fmtPts = n => n % 1 ? Math.floor(n) + '½' : String(n);
const dateStr = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
let D, sortKey = 'avg', map;
const TEE_COLORS = { black:'#1a1a1a', blue:'#1f5fbf', white:'#ffffff', gold:'#d4a017', yellow:'#e8c61a', red:'#c93a2e', green:'#2e8b57', teal:'#1aa6a0',
  purple:'#7a3fb0', silver:'#aab2b8', orange:'#e8812a', brown:'#7a5230', copper:'#b87333', pink:'#e66fa6', maroon:'#7a1f2b', burgundy:'#7a1f2b', gray:'#8a8f8c', grey:'#8a8f8c' };
// a tee's optional "color" in data.json wins; otherwise the first color word in its name ("Blue/White" -> blue)
const teeColor = t => t.color || TEE_COLORS[(t.name.toLowerCase().match(/[a-z]+/g) || []).find(w => TEE_COLORS[w])] || '#8a8f8c';
const dot = t => `<span class="dot" style="--d:${teeColor(t)}" title="${esc(t.name)}"></span>`;

async function load() {
  try {
    const r = await fetch('data.json?t=' + Date.now()); // cache-bust so scores are fresh
    if (!r.ok) throw new Error('Could not load data.json (' + r.status + ')');
    D = await r.json();
    const errs = validate();
    if (errs.length) return fail(errs);
    enrich();
    $('#title').textContent = D.league.name;
    document.title = D.league.name;
    D.teamKeys = Object.keys(D.teams);
    D.teamKeys.forEach(k => document.documentElement.style.setProperty('--' + k, D.teams[k].color));
    route();
  } catch (e) { fail([e.message + ' (a missing comma or quote in data.json is the usual cause)']); }
}
function fail(errs) { $('#app').innerHTML = '<div class="err"><b>Fix data.json:</b><ul>' + errs.map(e => '<li>' + esc(e) + '</li>').join('') + '</ul></div>'; }

function validate() {
  const e = [], P = D.players.map(p => p.name), C = D.courses.map(c => c.name);
  D.players.forEach(p => { if (!D.teams[p.team]) e.push(`Player "${p.name}" has unknown team "${p.team}"`); });
  D.courses.forEach(c => { if (c.par.length !== 18) e.push(`Course "${c.name}" needs 18 pars`); });
  D.rounds.forEach((r, i) => {
    const id = `Round #${i + 1} (${r.player} @ ${r.course})`, c = D.courses.find(c => c.name === r.course);
    if (!P.includes(r.player)) e.push(`${id}: unknown player`);
    if (!c) e.push(`${id}: unknown course`);
    else if (!c.tees.some(t => t.name === r.tee)) e.push(`${id}: unknown tee "${r.tee}"`);
    if (!r.holes || r.holes.length !== 18) e.push(`${id}: needs 18 hole scores`);
    if (!/^\d{4}-\d\d-\d\d$/.test(r.date || '')) e.push(`${id}: date must look like 2026-11-28`);
  });
  return e;
}

function enrich() {
  const L = D.league;
  D.rounds.forEach(r => {
    r.c = D.courses.find(c => c.name === r.course);
    r.p = D.players.find(p => p.name === r.player);
    r.t = r.c.tees.find(t => t.name === r.tee);
    r.par = sum(r.c.par);
    r.gross = sum(r.holes);
    const h = r.p.handicap * (L.handicapAllowance ?? 1);
    r.ch = Math.round(L.handicapMode === 'course' ? h * r.t.slope / 113 + (r.t.rating - r.par) : h);
    r.net = r.gross - r.ch;
    r.toPar = r.net - r.par;
  });
  // best round per player per course
  D.players.forEach(p => {
    p.rounds = D.rounds.filter(r => r.player === p.name);
    p.best = D.courses.map(c => p.rounds.filter(r => r.course === c.name).sort((a, b) => a.toPar - b.toPar)[0]).filter(Boolean);
    p.total = sum(p.best.map(r => r.toPar));
    p.avg = p.best.length ? p.total / p.best.length : null;
  });
  // course points
    D.cpts = D.courses.map(c => {
    D.teamKeys = Object.keys(D.teams);
    const TOP = D.league.scoresPerTeam ?? 2, top = {}, score = {}, pts = {}, complete = {};
    D.teamKeys.forEach(k => {
      const roster = D.players.filter(p => p.team === k);
      // each player's best round here, then the team's lowest TOP of those
      const bests = roster.map(p => D.rounds.filter(r => r.player === p.name && r.course === c.name).sort((a, b) => a.toPar - b.toPar)[0])
        .filter(Boolean).sort((a, b) => a.toPar - b.toPar);
      top[k] = bests.slice(0, TOP);
      // a team has a score once it has TOP rounds (or its whole roster, if smaller)
      score[k] = roster.length && top[k].length >= Math.min(TOP, roster.length) ? sum(top[k].map(r => r.toPar)) : null;
      complete[k] = roster.length > 0 && bests.length === roster.length; // everyone has played, so the score can't improve
      pts[k] = 0;
    });
    const scored = D.teamKeys.filter(k => score[k] !== null);
    let status = 'open';
    if (scored.length === D.teamKeys.length) {
      const low = Math.min(...scored.map(k => score[k])), w = scored.filter(k => score[k] === low);
      w.forEach(k => pts[k] = 1 / w.length);
      // decided when all rounds are in, or when the losing side(s) have every round in
      const decided = D.teamKeys.every(k => complete[k]) || (w.length === 1 && D.teamKeys.filter(k => k !== w[0]).every(k => complete[k]));
      status = decided ? 'done' : 'live';
    } else if (D.teamKeys.some(k => top[k].length)) status = 'pending';
    return { c, top, score, pts, status };
  });
}

/* ---------- views ---------- */
function scorecard(r) {
  const half = (a, b, label) => {
    const cell = i => { const d = r.holes[i] - r.c.par[i];
        const cls = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 1 ? 'bogey' : d >= 2 ? 'dbl' : '';
        const shape = d <= -2 ? 'ring2 rnd' : d === -1 ? 'ring rnd' : d === 1 ? 'ring' : d >= 2 ? 'ring2' : '';
        return `<td class="${cls}">${shape ? `<span class="mk ${shape}">${r.holes[i]}</span>` : r.holes[i]}</td>`; };    
    const idx = [...Array(b - a).keys()].map(i => i + a);
    return `<div class="tw"><table class="card9"><tr><th>Hole</th>${idx.map(i => `<th>${i + 1}</th>`).join('')}<th>${label}</th></tr>
      <tr><td>Par</td>${idx.map(i => `<td>${r.c.par[i]}</td>`).join('')}<td>${sum(idx.map(i => r.c.par[i]))}</td></tr>
      <tr><td>Score</td>${idx.map(cell).join('')}<td><b>${sum(idx.map(i => r.holes[i]))}</b></td></tr></table></div>`;
  };
  return half(0, 9, 'Out') + half(9, 18, 'In');
}
const roundLine = r => `<details class="sc"><summary><span><b>${esc(r.course)}</b> <span class="muted"> · ${dot(r.t)} ${esc(r.tee)} · Hcp ${r.ch} · ${dateStr(r.date)} · </span>
  <span>${r.gross} gross · ${r.net} net · <b>${fmt(r.toPar)}</b></span></summary>${scorecard(r)}</details>`;

function viewLeaderboard() {
  const ps = [...D.players].sort((a, b) => {
    if (sortKey === 'name') return a.name.localeCompare(b.name);
    if (sortKey === 'hcp') return a.handicap - b.handicap;
    const k = sortKey; if (a[k] === null) return 1; if (b[k] === null) return -1;
    return a[k] - b[k] || b.best.length - a.best.length;
  });
  const btn = (k, t) => `<button class="${sortKey === k ? 'on' : ''}" onclick="sortKey='${k}';render()">${t}</button>`;
  return `<h2>Player leaderboard</h2><div class="ctl"><span class="muted">Sort:</span>${btn('avg', 'Average')}${btn('total', 'Total')}${btn('hcp', 'Handicap')}${btn('name', 'Name')}</div>` +
    ps.map((p, i) => `<details class="row" style="--tc:${D.teams[p.team].color}"><summary>
      <span class="rank">${p.best.length ? i + 1 : '–'}</span>
      <span class="who"><b>${esc(p.name)}</b><span class="chip" style="--tc:${D.teams[p.team].color}">${esc(D.teams[p.team].name)}</span> <span class="muted">HCP ${p.handicap}</span></span>
      <span class="num">${p.avg === null ? '–' : fmt(sortKey === 'total' ? p.total : p.avg)}<small>${p.best.length} rd${p.best.length === 1 ? '' : 's'}</small></span></summary>
      <div class="body"><p class="muted">Average ${p.avg === null ? '–' : fmt(p.avg)} · Total ${fmt(p.total)} · Net to par, best round per course</p>
      ${p.rounds.length ? p.rounds.sort((a, b) => b.date.localeCompare(a.date)).map(roundLine).join('') : '<p class="muted">No rounds posted yet.</p>'}</div></details>`).join('');
}

function viewTeams() {
  const tot = {}, sure = {}; D.teamKeys.forEach(k => { tot[k] = sum(D.cpts.map(x => x.pts[k])); sure[k] = sum(D.cpts.filter(x => x.status === 'done').map(x => x.pts[k])); });
  const open = D.cpts.filter(x => x.status !== 'done').length, [a, b] = D.teamKeys, all = D.courses.length;
  const lead = tot[a] === tot[b] ? 'All square' : (tot[a] > tot[b] ? D.teams[a].name : D.teams[b].name) + ' leads';
  const need = all / 2;
  const winner = D.teamKeys.find(k => sure[k] > need);
  const side = k => `<div><div class="tn" style="color:${D.teams[k].color}">${esc(D.teams[k].name)}</div><div class="pts" style="color:${D.teams[k].color}">${fmtPts(tot[k])}</div></div>`;
  return `<h2>Team standings</h2><div class="card"><div class="board">${side(a)}<span class="vs">vs</span>${side(b)}</div>
    <div class="bar">${D.teamKeys.map(k => `<div style="flex:${tot[k] || 0.001};background:${D.teams[k].color}"></div>`).join('')}</div>
    <p class="muted" style="text-align:center;margin:0">${winner ? esc(D.teams[winner].name) + ' has clinched' : lead} · ${open} of ${all} courses still open · ${need} needed to clinch</p></div>
    <h2>Course by course</h2>` +
    D.cpts.map(x => `<div class="card"><b>${esc(x.c.name)}</b> <span class="muted">${{ done: 'Decided', live: 'In progress: current leader, not final', pending: 'Pending: waiting on more scores', open: 'Not played yet' }[x.status]}</span>
      <div class="split">${D.teamKeys.map(k => `<div class="side ${(x.status === 'done' || x.status === 'live') && x.pts[k] > 0 ? 'win' : ''}" style="--tc:${D.teams[k].color}">
        <div class="sh"><span class="chip">${esc(D.teams[k].name)}</span><b>${x.score[k] === null ? '–' : fmt(x.score[k])}</b></div>
        ${Array.from({ length: D.league.scoresPerTeam ?? 2 }, (_, i) => { const r = x.top[k][i]; return `<div class="rd"><span>${r ? esc(r.player) : '<span class="muted">–</span>'}</span><span>${r ? fmt(r.toPar) : ''}</span></div>`; }).join('')}
        ${x.status === 'done' || x.status === 'live' ? `<div class="muted">${fmtPts(x.pts[k])} pt</div>` : ''}</div>`).join('')}</div></div>`).join('');
}

function viewCourses() {
  return `<h2>Courses</h2><div id="map"></div>` + D.courses.map(c => `<div class="card"><b>${esc(c.name)}</b> <span class="muted">Par ${sum(c.par)}</span><br>
    <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}" target="_blank" rel="noopener">${esc(c.address)}</a>
    <div class="tw"><table class="gr"><tr><th>Tee</th><th>Rating</th><th>Slope</th><th>Yards</th></tr>
    ${c.tees.map(t => `<tr><td>${esc(t.name)}</td><td>${t.rating}</td><td>${t.slope}</td><td>${t.yards ?? '–'}</td></tr>`).join('')}</table></div></div>`).join('');
}
function initMap() {
  if (typeof L === 'undefined' || !$('#map')) { if ($('#map')) $('#map').remove(); return; }
  const pts = D.courses.filter(c => c.lat && c.lng);
  if (!pts.length) return $('#map').remove();
  map = L.map('map').fitBounds(pts.map(c => [c.lat, c.lng]), { padding: [30, 30] });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map);
  pts.forEach(c => L.marker([c.lat, c.lng]).addTo(map).bindPopup(`<b>${esc(c.name)}</b><br><a href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}" target="_blank" rel="noopener">Directions</a>`));
}

function viewProgress() {
  const end = D.league.endDate ? `<p class="muted">League ends ${dateStr(D.league.endDate)}</p>` : '';
  return `<h2>Progress</h2>${end}<div class="card tw"><table class="gr"><tr><th>Player</th>${D.courses.map(c => `<th>${esc(c.name)}</th>`).join('')}<th>Done</th></tr>
    ${D.players.map(p => `<tr><td><span class="chip" style="--tc:${D.teams[p.team].color}">&nbsp;</span> ${esc(p.name)}</td>
    ${D.courses.map(c => p.best.some(r => r.course === c.name) ? '<td class="done">✓</td>' : '<td class="muted">·</td>').join('')}<td>${p.best.length}/${D.courses.length}</td></tr>`).join('')}</table></div>`;
}

function viewActivity() {
  const rs = [...D.rounds].sort((a, b) => b.date.localeCompare(a.date));
  return `<h2>Recent activity</h2>` + (rs.length ? rs.slice(0, 25).map(r => `<div class="card" style="border-left:6px solid ${D.teams[r.p.team].color}">
    <b>${esc(r.player)}</b> posted ${r.gross} (${r.net} net, ${fmt(r.toPar)}) at ${esc(r.course)} <span class="muted">${dateStr(r.date)} · ${esc(r.tee)} tees</span></div>`).join('') : '<p class="muted">No rounds posted yet.</p>');
}

function viewRules() { return `<h2>Rules</h2>` + D.rules.map(x => `<div class="card"><b>${esc(x.title)}</b><p style="margin:4px 0 0">${esc(x.text)}</p></div>`).join(''); }

/* ---------- routing ---------- */
const views = { leaderboard: viewLeaderboard, teams: viewTeams, courses: viewCourses, progress: viewProgress, activity: viewActivity, rules: viewRules };
function render() {
  const name = (location.hash || '#leaderboard').slice(1), v = views[name] || viewLeaderboard;
  document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + (views[name] ? name : 'leaderboard')));
  if (map) { map.remove(); map = null; }
  $('#app').innerHTML = v();
  if (v === viewCourses) initMap();
}
function route() { render(); window.scrollTo(0, 0); }
window.addEventListener('hashchange', () => D && route());
load();