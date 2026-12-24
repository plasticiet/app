/* Plasticiet · Today. Installable app on top of the Apps Script backend (doPost boot/rpc). */
(function () {
'use strict';
var EXEC = window.PL_EXEC;
var S = { k: '', token: '', user: null, db: null, today: '', who: '', openSet: {}, edit: null, ticked: {}, busy: 0 };
var N = null;

// ---------- small helpers ----------
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function T(m) { return (S.db && S.db[m]) || []; }
function dt(iso) { return new Date(iso + 'T12:00:00Z'); }
function iso(d) { return d.toISOString().slice(0, 10); }
var WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
var MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function short(v) { if (!v) return 'Backlog'; var d = dt(v); return WD[d.getUTCDay()].slice(0, 3) + ' ' + d.getUTCDate() + ' ' + MO[d.getUTCMonth()].slice(0, 3); }
function newId(p) { return p + '_x' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36); }
var toastT;
function toast(m) { var e = $('toast'); e.textContent = m; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { e.classList.remove('on'); }, 2600); }
function syncing(on) { S.busy += on ? 1 : -1; if (S.busy < 0) S.busy = 0; document.body.classList.toggle('syncing', S.busy > 0); }

// ---------- backend ----------
function post(body) {
  return fetch(EXEC, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' })
    .then(function (r) { return r.json(); })
    .then(function (j) { if (!j.ok) throw new Error(j.error || 'Error'); return j; });
}
function rpc(fn, args) { return post({ a: 'rpc', fn: fn, k: S.k, token: S.token, args: args || [] }).then(function (j) { return j.r; }); }

var CK = '';
function cacheGet() { try { var c = JSON.parse(localStorage.getItem(CK) || 'null'); return c && c.db ? c : null; } catch (e) { return null; } }
function cachePut() { try { localStorage.setItem(CK, JSON.stringify({ db: S.db, user: S.user, today: S.today, at: Date.now() })); } catch (e) {} }

function apply(res) {
  if (!res || !res.db) return;
  S.db = res.db; if (res.user) S.user = res.user; if (res.today) S.today = res.today;
  if (!S.who) S.who = S.user.name;
  cachePut(); render();
}
function save(changes, msg) {
  // show it right away, then write
  changes.forEach(function (c) {
    var l = S.db[c.model] = S.db[c.model] || [], i = -1;
    l.forEach(function (r, j) { if (r.id === c.row.id) i = j; });
    if (i >= 0) l[i] = c.row; else l.push(c.row);
  });
  render(); syncing(true);
  return rpc('save', [changes]).then(function (res) { syncing(false); apply(res); if (msg) toast(msg); })
    .catch(function (e) { syncing(false); toast('Not saved: ' + e.message); refresh(); });
}
function refresh() {
  syncing(true);
  return rpc('load').then(function (res) { syncing(false); apply(res); })
    .catch(function (e) { syncing(false); toast(navigator.onLine ? e.message : 'Offline: showing the last known data'); });
}

// ---------- days ----------
function windowDays() {
  var out = [{ key: S.today, label: WD[dt(S.today).getUTCDay()] }], d = dt(S.today);
  while (out.length < 5) { d.setUTCDate(d.getUTCDate() + 1); var w = d.getUTCDay(); if (w && w < 6) out.push({ key: iso(d), label: WD[w] }); }
  out.push({ key: 'backlog', label: 'Backlog' });
  return out;
}
function people() {
  var names = T('res.users').map(function (u) { return u.name; }).filter(Boolean);
  if (S.user && names.indexOf(S.user.name) < 0) names.unshift(S.user.name);
  return names;
}
function taskDate(t) { return t.x_planned_date || t.date_deadline || ''; }
function bucket(person) {
  var days = windowDays(), keys = {}, b = {};
  days.forEach(function (d) { keys[d.key] = 1; b[d.key] = { tasks: [], events: [] }; });
  var last = days[days.length - 2].key;
  T('project.task').forEach(function (t) {
    if (t.user_id !== person) return;
    var gone = t.stage === 'Done' || t.stage === 'Cancelled';
    if (gone && !S.ticked[t.id]) return;
    var d = taskDate(t), key, em = '';
    if (t.stage === 'Waiting') { key = 'backlog'; em = 'waiting'; }
    else if (!d) key = 'backlog';
    else if (d < S.today) { key = S.today; em = 'since ' + short(d).slice(0, 3); }
    else if (keys[d]) key = d;
    else { key = 'backlog'; em = short(d); }
    if (t.x_time && key !== 'backlog') em = em ? em + ' · ' + t.x_time : t.x_time;
    b[key].tasks.push({ r: t, em: em, done: gone });
  });
  T('calendar.event').forEach(function (e) {
    if (e.user_id !== person) return;
    var d = e.start_date || '', key;
    if (d && d < S.today) return;
    key = !d ? 'backlog' : keys[d] ? d : (d > last ? 'backlog' : null);
    if (!key) return;
    b[key].events.push({ r: e, em: (key === 'backlog' && d ? short(d) + (e.x_time ? ' ' + e.x_time : '') : e.x_time || '') });
  });
  days.forEach(function (d) {
    b[d.key].events.sort(function (x, y) { return String(x.r.x_time || '').localeCompare(String(y.r.x_time || '')); });
    b[d.key].tasks.sort(function (x, y) { return (x.done - y.done) || ((+y.r.priority || 0) - (+x.r.priority || 0)) || taskDate(x.r).localeCompare(taskDate(y.r)); });
  });
  return { days: days, b: b };
}

// ---------- render ----------
function render() {
  if (!S.db) return;
  var td = dt(S.today);
  $('dn').textContent = td.getUTCDate();
  $('dw').innerHTML = '<b>' + WD[td.getUTCDay()] + '</b>' + MO[td.getUTCMonth()];
  $('who').textContent = S.who;
  var x = bucket(S.who);
  if (!S.openInit) { S.openSet[S.today] = 1; S.openInit = true; }
  $('cards').innerHTML = x.days.map(function (d) {
    var key = d.key, l = x.b[key], isOpen = !!S.openSet[key];
    var open = l.tasks.filter(function (t) { return !t.done; }).length;
    var notes = l.events.map(function (e) { return '<span>' + esc(e.r.name) + (e.r.x_time ? ' ' + esc(e.r.x_time) : '') + '</span>'; })
      .concat(l.tasks.filter(function (t) { return !t.done && t.r.date_deadline && !t.r.x_planned_date && key !== 'backlog' && t.r.date_deadline === key; })
        .map(function (t) { return '<span>' + (/^deadline/i.test(t.r.name) ? '' : 'Deadline ') + esc(t.r.name) + '</span>'; })).join('');
    var body = '';
    if (isOpen) {
      var rows = '<div class="sec">Agenda</div>' + l.events.map(function (e) { return evRow(e, key); }).join('') + agendaAdd(key) +
        '<div class="sec">To do</div>' + l.tasks.map(function (t) { return taskRow(t, key); }).join('');
      body = rows + '<label class="add"><i></i><input data-add="' + key + '" placeholder="+" enterkeyhint="done" autocomplete="off"></label>';
    }
    return '<div class="card' + (isOpen ? ' isopen' : '') + '"><button class="ch" data-day="' + key + '">' + d.label +
      '<span class="r">' + (notes ? '<span class="notes">' + notes + '</span>' : '') + '<span class="c">' + (open + l.events.length || '') + '</span></span></button>' +
      '<div class="cb"><div class="in">' + body + '</div></div></div>';
  }).join('');
  $('pick').innerHTML = people().map(function (p) {
    var n = bucket(p).b[S.today]; n = n.tasks.filter(function (t) { return !t.done; }).length + n.events.length;
    return '<button data-p="' + esc(p) + '" class="' + (p === S.who ? 'on' : '') + '">' + esc(p) + '<span>' + n + '</span></button>';
  }).join('');
  var e = $('edt'); if (e && S.edit && S.edit.focus) { e.focus(); S.edit.focus = false; }
}
// Add an appointment straight on a day: time and people, the date is the day itself.
function agendaAdd(key) {
  var Q = S.qa;
  if (!Q || Q.key !== key) return '<button class="add addm" data-qa="' + key + '"><i></i><span>+</span></button>';
  var who = people().map(function (x) { return '<button data-qw="' + esc(x) + '" class="' + (Q.many.indexOf(x) > -1 ? 'on' : '') + '">' + esc(x) + '</button>'; }).join('');
  return '<div class="ed"><input id="qat" placeholder="What, with whom" value="' + esc(Q.t) + '" enterkeyhint="done" autocomplete="off">' +
    '<div class="dt"><label class="fld"><small>Time</small><b>' + (Q.time || '\u2014') + '</b><input type="time" id="qatm" step="300" value="' + esc(Q.time) + '"></label></div>' +
    '<div class="eo"><span>Who</span>' + who + '</div>' +
    '<div class="eb"><button data-qcx="1" class="cx">Cancel</button><button data-qadd="1">Add</button></div></div>';
}
function keepQ() { var f = $('qat'); if (f && S.qa) S.qa.t = f.value; }
function qaAdd() {
  keepQ(); var Q = S.qa; if (!Q.t.trim()) { $('qat').focus(); return; }
  var d = Q.key === 'backlog' ? '' : Q.key, ch = [];
  Q.many.forEach(function (p) {
    var oth = Q.many.filter(function (q) { return q !== p; });
    ch.push({ model: 'calendar.event', row: { id: newId('event'), name: Q.t.trim(), start_date: d, x_time: Q.time || '', user_id: p, 'partner_id/id': '', description: oth.length ? 'with ' + oth.join(', ') : '' } });
  });
  S.qa = null; save(ch, 'Added');
}
function evRow(e, key) {
  var r = e.r;
  if (S.edit && S.edit.id === r.id) return editBlock(r, 'calendar.event', key);
  var w = /^with /i.test(r.description || '') ? r.description.split('\n')[0] : '';
  return '<div class="mt"><button class="tt" data-ed="' + r.id + '" data-m="calendar.event"><span>' + esc(r.name) + '</span>' + (w ? '<em class="with">' + esc(w) + '</em>' : '') + '</button><b>' + esc(e.em) + '</b></div>';
}
function taskRow(t, key) {
  var r = t.r;
  if (S.edit && S.edit.id === r.id) return editBlock(r, 'project.task', key);
  return '<div class="tk' + (t.done ? ' done' : '') + '"><button class="box" data-tick="' + r.id + '"></button><button class="tt" data-ed="' + r.id + '" data-m="project.task"><span>' + esc(r.name) + '</span>' + (t.em ? '<em>' + esc(t.em) + '</em>' : '') + '</button></div>';
}
function editBlock(r, model, key) {
  var E = S.edit, ev = model === 'calendar.event';
  var date = E.date !== undefined ? E.date : (ev ? r.start_date : (r.x_planned_date || r.date_deadline || ''));
  var tm = E.time !== undefined ? E.time : (r.x_time || '');
  if (!E.who) E.who = ev ? [r.user_id].concat(withList(r)) : [r.user_id];
  var giveTo = people().map(function (p) { return '<button data-who="' + esc(p) + '" class="' + (E.who.indexOf(p) > -1 ? 'on' : '') + '">' + esc(p) + '</button>'; }).join('');
  return '<div class="ed"><input id="edt" value="' + esc(E.txt !== undefined ? E.txt : r.name) + '">' +
    (ev ? '' : '<input id="ede" value="' + esc(E.note !== undefined ? E.note : (r.description || '')) + '" placeholder="note">') +
    '<div class="dt"><label class="fld"><small>Date</small><b>' + short(date) + '</b><input type="date" id="edd" value="' + esc(date) + '"></label>' +
    (ev ? '<label class="fld"><small>Time</small><b>' + (tm || '—') + '</b><input type="time" id="edtime" step="300" value="' + esc(tm) + '"></label>' : '') +
    '<button class="nod" data-bl="1">Backlog</button></div>' +
    '<div class="eo"><span>Who</span>' + giveTo + '</div>' +
    '<div class="eb"><button data-del="1" class="del">Delete</button><button data-done="1">Done</button></div></div>';
}
// A shared appointment is one calendar.event per person, each with 'with A, B' in its description.
function withList(r) { var m = /^with (.*)$/i.exec(String(r.description || '').split('\n')[0]); return m ? m[1].split(/,\s*/).filter(Boolean) : []; }
function copiesOf(r) {
  var w = withList(r);
  return T('calendar.event').filter(function (x) { return x.id !== r.id && w.indexOf(x.user_id) > -1 && x.name === r.name && x.start_date === r.start_date && String(x.x_time || '') === String(r.x_time || ''); });
}
// Who is in an appointment: every chosen person keeps or gets their own copy; people taken off lose theirs.
function finishGroup(orig, r, who) {
  var ch = [], group = [orig].concat(copiesOf(orig));
  function desc(p) { var o = who.filter(function (q) { return q !== p; }); return o.length ? 'with ' + o.join(', ') : ''; }
  who.forEach(function (p) {
    var c = group.filter(function (x) { return x.user_id === p; })[0];
    c = c ? clone(c) : { id: newId('event'), user_id: p, 'partner_id/id': '' };
    c.name = r.name; c.start_date = r.start_date; c.x_time = r.x_time || ''; c.description = desc(p);
    ch.push({ model: 'calendar.event', row: c });
  });
  group.forEach(function (x) { if (who.indexOf(x.user_id) < 0) { var d = clone(x); d.start_date = '1900-01-01'; d.name = '[deleted] ' + d.name; ch.push({ model: 'calendar.event', row: d }); } });
  return ch;
}
function keepEdit() { var a = $('edt'), b = $('ede'); if (a) S.edit.txt = a.value; if (b) S.edit.note = b.value; }
function findRow(model, id) { return T(model).filter(function (r) { return r.id === id; })[0]; }

function finishEdit() {
  keepEdit();
  var E = S.edit, r = clone(findRow(E.model, E.id)), ev = E.model === 'calendar.event', changed = false;
  function set(f, v) { if (v !== undefined && String(r[f] || '') !== String(v)) { r[f] = v; changed = true; } }
  if (E.txt !== undefined && E.txt.trim()) set('name', E.txt.trim());
  if (!ev && E.note !== undefined) set('description', E.note);
  if (E.date !== undefined) {
    if (ev) set('start_date', E.date);
    else if (E.date) set('x_planned_date', E.date);
    else { set('x_planned_date', ''); set('date_deadline', ''); }
  }
  if (ev && E.time !== undefined) set('x_time', E.time);
  S.edit = null;
  var orig = findRow(E.model, E.id), whoNow = ev ? [orig.user_id].concat(withList(orig)) : [orig.user_id];
  var whoSame = whoNow.slice().sort().join(',') === E.who.slice().sort().join(',');
  if (!changed && whoSame) { render(); return; }
  if (ev) { save(finishGroup(orig, r, E.who), 'Saved'); return; }
  // A task belongs to one person: it stays with its owner if still chosen, else moves; each extra person gets their own copy.
  var ch = [];
  if (E.who.indexOf(r.user_id) < 0) r.user_id = E.who[0];
  ch.push({ model: 'project.task', row: r });
  E.who.forEach(function (p) { if (p !== r.user_id) { var c = clone(r); c.id = newId('task'); c.user_id = p; ch.push({ model: 'project.task', row: c }); } });
  save(ch, whoSame ? 'Saved' : 'Saved for ' + E.who.join(', '));
}
function nextOccurrence(t) {
  var day = { MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5 }[(t.x_recurrence || '').split(':')[1]];
  if (!day) return null;
  var d = dt(t.x_planned_date && t.x_planned_date > S.today ? t.x_planned_date : S.today);
  do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== day);
  var n = clone(t); n.id = newId('task'); n.stage = 'To do'; n.x_planned_date = iso(d); n.date_deadline = '';
  return n;
}

// ---------- new item ----------
function renderNew() {
  var p = $('newp'); if (!N) { p.innerHTML = ''; return; }
  var sel = N.many;
  var who = people().map(function (x) { return '<button data-nw="' + esc(x) + '" class="' + (sel.indexOf(x) > -1 ? 'on' : '') + '">' + esc(x) + '</button>'; }).join('');
  p.innerHTML = '<div class="hd"><b>New</b><button class="cx" data-ncx="1">Cancel</button></div>' +
    '<div class="typ"><button data-ny="task" class="' + (N.type === 'task' ? 'on' : '') + '">Task</button><button data-ny="appt" class="' + (N.type === 'appt' ? 'on' : '') + '">Appointment</button></div>' +
    '<input id="nt" placeholder="' + (N.type === 'appt' ? 'What, with whom' : 'What needs to happen') + '" value="' + esc(N.t) + '" enterkeyhint="done">' +
    '<div class="dt"><label class="fld"><small>Date</small><b>' + short(N.date) + '</b><input type="date" id="nd" value="' + N.date + '"></label>' +
    (N.type === 'appt' ? '<label class="fld"><small>Time</small><b>' + (N.time || '—') + '</b><input type="time" id="ntm" step="300" value="' + N.time + '"></label>' : '') +
    '<button class="nod" data-nnd="1">Backlog</button></div>' +
    '<div class="eo"><span>Who</span>' + who + '</div>' +
    '<div class="eb"><span></span><button class="go" data-nadd="1">Add</button></div>';
}
function openNew() { N = { type: 'task', t: '', date: S.today, time: '', who: S.who, many: [S.who] }; document.body.classList.add('adding'); renderNew(); setTimeout(function () { var f = $('nt'); if (f) f.focus(); }, 50); }
function closeNew() { N = null; document.body.classList.remove('adding'); renderNew(); }
function keepN() { var f = $('nt'); if (f) N.t = f.value; }
function addNew() {
  keepN(); if (!N.t.trim()) { $('nt').focus(); return; }
  var name = N.t.trim(), ch = [], list = N.many;
  if (N.type === 'appt') {
    list.forEach(function (p) {
      var oth = list.filter(function (q) { return q !== p; });
      ch.push({ model: 'calendar.event', row: { id: newId('event'), name: name, start_date: N.date, x_time: N.time || '', user_id: p, 'partner_id/id': '', description: oth.length ? 'with ' + oth.join(', ') : '' } });
    });
  } else {
    list.forEach(function (p) { ch.push({ model: 'project.task', row: { id: newId('task'), name: name, user_id: p, 'partner_id/id': '', 'x_sale_order_id/id': '', date_deadline: '', x_planned_date: N.date, x_time: '', stage: 'To do', priority: '', x_recurrence: '', tag_ids: '', description: '', 'project_id/id': '' } }); });
  }
  var key = !N.date ? 'backlog' : N.date, w = list.indexOf(S.who) > -1 ? S.who : list[0];
  closeNew(); S.who = w; S.openSet = {}; S.openSet[windowDays().some(function (d) { return d.key === key; }) ? key : 'backlog'] = 1;
  save(ch, 'Added');
}

// Close the phone keyboard: after Enter, and when tapping anywhere outside a text field.
function hideKeyboard() { var a = document.activeElement; if (a && a.blur && /INPUT|TEXTAREA/.test(a.tagName)) a.blur(); }
document.addEventListener('touchstart', function (e) { if (!e.target.closest('input,textarea,label.fld,button')) hideKeyboard(); }, { passive: true });

// Add a task straight on a day: for the person shown, on that day (Backlog = no date).
function quickAdd(inp) {
  var name = inp.value.trim(); if (!name) return;
  var key = inp.dataset.add, d = key === 'backlog' ? '' : key;
  save([{ model: 'project.task', row: { id: newId('task'), name: name, user_id: S.who, 'partner_id/id': '', 'x_sale_order_id/id': '', date_deadline: '', x_planned_date: d, x_time: '', stage: 'To do', priority: '', x_recurrence: '', tag_ids: '', description: '', 'project_id/id': '' } }], 'Added');
  hideKeyboard();
}

// ---------- events ----------
document.addEventListener('click', function (e) {
  var b = e.target.closest('button,#dim');
  if (!b) return;
  setTimeout(hideKeyboard, 0);
  if (b.id === 'dim') { document.body.classList.remove('picking', 'menuing'); if (N) closeNew(); return; }
  if (b.id === 'who') { document.body.classList.toggle('picking'); return; }
  if (b.id === 'menub') { document.body.classList.toggle('menuing'); return; }
  if (b.id === 'addbtn') { openNew(); return; }
  if (b.id === 'reload') { document.body.classList.remove('menuing'); refresh(); return; }
  if (b.dataset.p) { S.who = b.dataset.p; S.edit = null; document.body.classList.remove('picking'); render(); return; }
  if (N) {
    if (b.dataset.ncx) { closeNew(); return; }
    if (b.dataset.ny) { keepN(); N.type = b.dataset.ny; renderNew(); return; }
    if (b.dataset.nw) { keepN(); var x = b.dataset.nw; var i = N.many.indexOf(x); if (i > -1) { if (N.many.length > 1) N.many.splice(i, 1); } else N.many.push(x); renderNew(); return; }
    if (b.dataset.nnd) { keepN(); N.date = ''; renderNew(); return; }
    if (b.dataset.nadd) { addNew(); return; }
    return;
  }
  if (b.dataset.day) {
    var k = b.dataset.day, was = !!S.openSet[k]; S.openSet = {}; if (!was) S.openSet[k] = 1; S.edit = null; S.qa = null; render(); return;
  }
  if (b.dataset.qa) { if (S.edit) finishEdit(); S.qa = { key: b.dataset.qa, t: '', time: '', many: [S.who] }; render(); setTimeout(function () { var f = $('qat'); if (f) f.focus(); }, 30); return; }
  if (S.qa) {
    if (b.dataset.qw) { keepQ(); var q = b.dataset.qw, qi = S.qa.many.indexOf(q); if (qi > -1) { if (S.qa.many.length > 1) S.qa.many.splice(qi, 1); } else S.qa.many.push(q); render(); return; }
    if (b.dataset.qcx) { S.qa = null; render(); return; }
    if (b.dataset.qadd) { qaAdd(); return; }
  }
  if (b.dataset.tick) {
    var t = clone(findRow('project.task', b.dataset.tick)), ch = [];
    if (t.stage === 'Done') { t.stage = 'To do'; delete S.ticked[t.id]; ch.push({ model: 'project.task', row: t }); save(ch, 'Back on the list'); return; }
    t.stage = 'Done'; S.ticked[t.id] = 1; ch.push({ model: 'project.task', row: t });
    var n = nextOccurrence(t); if (n) ch.push({ model: 'project.task', row: n });
    save(ch, n ? 'Done · next one on ' + short(n.x_planned_date) : 'Done'); return;
  }
  if (b.dataset.ed) { if (S.edit && S.edit.id !== b.dataset.ed) finishEdit(); S.edit = { id: b.dataset.ed, model: b.dataset.m, focus: true }; render(); return; }
  if (S.edit) {
    if (b.dataset.who) { keepEdit(); var sp = b.dataset.who, si = S.edit.who.indexOf(sp); if (si > -1) { if (S.edit.who.length > 1) S.edit.who.splice(si, 1); } else S.edit.who.push(sp); render(); return; }
    if (b.dataset.give) { keepEdit(); S.edit.give = S.edit.give === b.dataset.give ? '' : b.dataset.give; render(); return; }
    if (b.dataset.bl) { keepEdit(); S.edit.date = ''; render(); return; }
    if (b.dataset.done) { finishEdit(); return; }
    if (b.dataset.del) {
      var E = S.edit, r = clone(findRow(E.model, E.id)); S.edit = null;
      if (E.model === 'calendar.event') { r.start_date = '1900-01-01'; r.name = '[deleted] ' + r.name; } else r.stage = 'Cancelled';
      save([{ model: E.model, row: r }], 'Deleted'); return;
    }
  }
}, true);
// Date and time pickers: iOS sends a change for every turn of the wheel and may move focus while the
// picker is open, so the screen is never redrawn here: only the label next to the field changes.
function pickVal(e) {
  var id = e.target.id, v = e.target.value, lab = e.target.previousElementSibling;
  if (N && id === 'nd') N.date = v;
  else if (N && id === 'ntm') N.time = v;
  else if (S.edit && id === 'edd') S.edit.date = v;
  else if (S.edit && id === 'edtime') S.edit.time = v;
  else if (S.qa && id === 'qatm') S.qa.time = v;
  else return false;
  if (lab) lab.textContent = /date/.test(e.target.type) ? short(v) : (v || '\u2014');
  return true;
}
document.addEventListener('input', pickVal);
document.addEventListener('change', pickVal);
document.addEventListener('keydown', function (e) {
  if (e.key !== 'Enter') return;
  setTimeout(hideKeyboard, 0);
  if (N && e.target.id === 'nt') { e.preventDefault(); addNew(); }
  else if (e.target.dataset && e.target.dataset.add !== undefined) { e.preventDefault(); quickAdd(e.target); }
  else if (S.qa && e.target.id === 'qat') { e.preventDefault(); qaAdd(); }
  else if (S.edit && (e.target.id === 'edt' || e.target.id === 'ede')) { e.preventDefault(); finishEdit(); }
});
document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && S.user && !N && !S.edit) refresh(); });

// ---------- house font ----------
// Neuzeit comes from the Apps Script backend, only with a valid personal key, and is kept on the phone after that.
var FONT_KEY = 'pl-font-v1';
function useFont(f) {
  if (!f || !window.FontFace || !document.fonts) return;
  [['book', '400'], ['heavy', '700']].forEach(function (x) {
    if (!f[x[0]]) return;
    new FontFace('Neuzeit', 'url(data:font/otf;base64,' + f[x[0]] + ')', { weight: x[1] }).load()
      .then(function (l) { document.fonts.add(l); }).catch(function () {});
  });
}
function cachedFont() { try { return JSON.parse(localStorage.getItem(FONT_KEY) || 'null'); } catch (e) { return null; } }
function loadFont() {
  if (cachedFont()) return;
  rpc('font').then(function (f) { try { localStorage.setItem(FONT_KEY, JSON.stringify(f)); } catch (e) {} useFont(f); }).catch(function () {});
}

// ---------- start ----------
function gate(title, text) { $('main').innerHTML = '<div class="gate"><b>' + esc(title) + '</b>' + esc(text) + '</div>'; }
function start() {
  var u = new URL(location.href);
  S.k = (u.searchParams.get('k') || '').trim();
  try { if (S.k) localStorage.setItem('pl-k', S.k); else S.k = localStorage.getItem('pl-k') || ''; } catch (e) {}
  if (!S.k) { gate('Open your personal link', 'Open the link Marten sent you once; after that this app remembers it.'); return; }
  try { S.token = u.searchParams.get('s') || localStorage.getItem('pl-s-' + S.k.slice(0, 8)) || ''; } catch (e) {}
  if (u.searchParams.get('k') !== S.k) { u.searchParams.set('k', S.k); history.replaceState(null, '', u.toString()); }
  CK = 'pl-today-' + S.k.slice(0, 8);
  var full = $('fullapp'); if (full) full.href = EXEC + '?k=' + encodeURIComponent(S.k);
  useFont(cachedFont());
  var c = cacheGet();
  if (c) { S.db = c.db; S.user = c.user; S.today = c.today; S.who = c.user.name; render(); }
  syncing(true);
  post({ a: 'boot', k: S.k, s: S.token }).then(function (j) {
    S.user = j.boot.user; S.token = j.boot.token || ''; if (!S.who) S.who = S.user.name;
    $('uname').textContent = 'Signed in as ' + S.user.name + ' \u00b7 v5';
    return rpc('load');
  }).then(function (res) { syncing(false); apply(res); loadFont(); })
    .catch(function (e) {
      syncing(false);
      if (/not valid/i.test(e.message)) { try { localStorage.removeItem('pl-k'); } catch (x) {} }
      if (!S.db) gate(/not valid/i.test(e.message) ? 'This link does not work' : 'Could not load', e.message);
      else toast(navigator.onLine ? e.message : 'Offline: showing the last known data');
    });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
start();
})();
