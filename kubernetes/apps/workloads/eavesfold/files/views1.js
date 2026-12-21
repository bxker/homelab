'use strict';
/* ================= shell ================= */
const NAV = [['today', 'Today', 'today'], ['calendar', 'Calendar', 'cal'], ['tasks', 'Tasks', 'task'], ['lists', 'Lists', 'list'], ['house', 'House', 'tool'], ['money', 'Bills', 'bill'], ['projects', 'Projects', 'project'], ['goals', 'Goals', 'goal'], ['meals', 'Meals', 'meal'], ['trips', 'Trips', 'plane'], ['pages', 'Pages', 'page']];
function counts() {
 const t = today(), mine = r => U.who === 'all' || whoList(r.who).includes(U.who);
 const lt = openTasks().filter(k => k.due && k.due < t && mine(k)).length, td = openTasks().filter(k => k.due === t && mine(k)).length;
 return { tasks: [lt, td], house: [routines().filter(r => routineLate(r) && mine(r)).length, routines().filter(r => r.next === t && mine(r)).length], money: [bills().filter(b => billLate(b)).length, bills().filter(b => !b.paidFor && b.due === t).length] };
}
function cntHtml(c) { if (!c) return ''; const [late, due] = c; return late ? `<span class="cnt" aria-label="${late} late">${late}</span>` : due ? `<span class="cnt soft" aria-label="${due} due today">${due}</span>` : ''; }
function renderShell() {
 const v = U.view, C = counts();
 const sync = mode === 'shared' ? (stale ? '<span class="dot wait"></span>Can’t reach the shared space yet' : readOnly ? '<span class="dot off"></span>View only' : '<span class="dot"></span>Shared' + (ME ? ' · you’re ' + esc(pName(ME)) : '')) : mode === 'local' ? '<span class="dot wait"></span>Saving on this device only' : mode === 'gone' ? '<span class="dot off"></span>Disconnected' : 'Connecting…';
 const openCount = lid => itemsOf(lid).filter(i => !i.done).length;
 $('side').innerHTML = `<div class="ws"><span class="mark">${icon('home')}</span><b>${esc(HOME.name || 'Our home')}</b>${HOME.people.map(p => shape(p.id, 18, p.name)).join('')}</div>
${NAV.map(([k, l, ic]) => `<button type="button" class="sl" data-act="nav" data-v="${k}"${v === k ? ' aria-current="page"' : ''}>${icon(ic)}${l}${cntHtml(C[k])}</button>`).join('')}
<div class="sh"><span>Lists</span><button type="button" data-act="new-list" aria-label="New list">${icon('plus')}</button></div>
${lists().map(l => `<button type="button" class="sl" data-act="open-list" data-id="${l.id}">${icon(isGroceryList(l) ? 'cart' : 'list')}${esc(l.title)}<small>${openCount(l.id) || ''}</small></button>`).join('')}
<div class="sh"><span>Pages</span><button type="button" data-act="new-page" aria-label="New page">${icon('plus')}</button></div>
${pages().slice(0, 8).map(p => `<button type="button" class="sl" data-act="open-rec" data-id="${p.id}"${U.detail === p.id ? ' aria-current="page"' : ''}>${icon(p.icon || 'page')}${esc(p.title || 'Untitled')}</button>`).join('')}
<div class="sh"><span>Household</span></div>
${[['reset', 'Sunday reset', 'reset'], ['activity', 'Activity', 'activity'], ['family', 'Family & settings', 'people']].map(([k, l, ic]) => `<button type="button" class="sl" data-act="nav" data-v="${k}"${v === k ? ' aria-current="page"' : ''}>${icon(ic)}${l}</button>`).join('')}
<div class="sfoot">${sync}<br>${themeBtn()}</div>`;
 const dockNav = [['today', 'Today', 'today'], ['calendar', 'Calendar', 'cal'], ['tasks', 'Tasks', 'task'], ['lists', 'Lists', 'list'], ['more', 'More', 'more']];
 const inMore = !['today', 'calendar', 'tasks', 'lists'].includes(v);
 const moreLate = C.house[0] + C.money[0];
 $('dock').innerHTML = dockNav.map(([k, l, ic]) => { const b = k === 'tasks' ? C.tasks[0] : k === 'more' ? moreLate : 0; return `<button type="button" data-act="nav" data-v="${k}"${v === k || (k === 'more' && inMore) ? ' aria-current="page"' : ''}><span class="pill">${icon(ic)}${b ? `<i class="bub" aria-label="${b} late">${b}</i>` : ''}</span>${l}</button>`; }).join('');
 return `<div class="top"><span class="sy">${sync}</span><span class="r"><span>${esc(dayLabel(today()))}, ${esc(shortDate(today()))}</span><span class="thtop">${themeBtn()}</span></span></div>`;
}
function whoFilter() {
 return `<div class="seg" role="group" aria-label="Show things for"><button type="button" data-act="who" data-id="all" aria-pressed="${U.who === 'all'}">Everyone</button>${HOME.people.map(p => `<button type="button" data-act="who" data-id="${esc(p.id)}" aria-pressed="${U.who === p.id}">${shape(p.id, 16)}${esc(p.id === ME ? 'Me' : p.name)}</button>`).join('')}</div>`;
}
const section = (t, body, n, extra) => `<h2><span>${esc(t)}</span>${extra || (n != null ? `<small>${n}</small>` : '')}</h2>${body}`;

/* ================= cards ================= */
function projChip(pid) { const p = pid && R.get(pid); return p ? `<span class="badge">${icon('project', 12)} ${esc(p.title)}</span>` : ''; }
function card(x, o = {}) {
 const r = x.r, t = today();
 const late = o.late;
 if (x.k === 'event') return `<li class="card ${whoCls(r.who)}"><span class="time">${r.start ? esc(hm(r.start)) : 'All<small>day</small>'}${r.end && r.start ? `<small>${esc(hm(r.end))}</small>` : ''}</span><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub">${esc(whoText(r.who))}${r.repeat ? ' · repeats ' + esc(r.repeat) : ''}${r.where ? ' · ' + esc(r.where) : ''} ${linkBadge(r)}</span></button>${shapes(r.who, 20)}</li>`;
 if (x.k === 'task') return `<li class="card ${whoCls(r.who)}${r.done ? ' done' : ''}"><button type="button" class="tick" data-act="task-tick" data-id="${r.id}" aria-label="${r.done ? 'Undo' : 'Done'}: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${late ? ' late' : ''}">${r.done ? 'Done' + (r.doneBy ? ' by ' + esc(pName(r.doneBy)) : '') : r.due ? (late ? 'Late since ' : '') + esc(dayLabel(r.due)) + (r.time ? ' ' + esc(hm(r.time)) : '') : 'No date'} · ${esc(whoText(r.who))} ${projChip(r.project)} ${linkBadge(r)}</span>${late ? `<span class="minis"><button type="button" class="mini" data-act="task-snooze" data-id="${r.id}" data-n="1">Tomorrow</button><button type="button" class="mini" data-act="task-snooze" data-id="${r.id}" data-n="7">Next week</button></span>` : ''}</button>${shapes(r.who, 20)}</li>`;
 if (x.k === 'routine') return `<li class="card ${whoCls(r.who)}"><button type="button" class="tick" data-act="routine-done" data-id="${r.id}" aria-label="Done: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${late ? ' late' : ''}">${late ? 'Late since ' + esc(shortDate(r.next)) : r.next ? 'Next ' + esc(dayLabel(r.next)) : 'No date'} · every ${esc(r.every)} ${esc(r.unit)}${r.area ? ' · ' + esc(r.area) : ''}${r.lastDone ? ' · last ' + esc(shortDate(r.lastDone)) + (r.lastBy ? ' by ' + esc(pName(r.lastBy)) : '') : ''}</span>${late ? `<span class="minis"><button type="button" class="mini" data-act="routine-snooze" data-id="${r.id}">Push a week</button></span>` : ''}</button>${shapes(r.who, 20)}</li>`;
 if (x.k === 'bill') return `<li class="card ${whoCls(r.who)}${r.paidFor ? ' done' : ''}"><button type="button" class="tick" data-act="bill-paid" data-id="${r.id}" aria-label="Paid: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${late ? ' late' : ''}">${r.paidFor ? 'Paid' : r.due ? (late ? 'Late since ' : 'Due ') + esc(dayLabel(r.due)) : 'No date'}${r.repeat ? ' · ' + esc(BILLREP[r.repeat].toLowerCase()) : ''} ${r.autopay ? '<span class="badge">Autopay</span>' : ''} ${linkBadge(r)}</span></button><span class="amt">${money(r.amount)}</span></li>`;
 if (x.k === 'goal') return `<li class="card ${areaCls(r.category)}"><button type="button" class="tick" data-act="goal-done" data-id="${r.id}" aria-label="Done: ${esc(r.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub${r.due < t ? ' late' : ''}">${icon('flag', 14)} Goal deadline · ${esc(r.category || '')}</span></button>${shapes(r.who, 20)}</li>`;
 if (x.k === 'trip') return `<li class="card p0"><span class="kind">${icon('plane')}</span><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub">${o.day === r.start ? 'Trip starts' : o.day === r.end ? 'Trip ends' : 'On the trip'}${r.where ? ' · ' + esc(r.where) : ''}</span></button></li>`;
 return `<li class="card ${whoCls(x.who)}"><span class="kind">${icon('meal')}</span><button type="button" class="body" data-act="open-rec" data-id="${r.id}"><span class="ttl" dir="auto">${esc(r.title)}</span><span class="sub">Dinner${r.cook ? ' · ' + esc(pName(r.cook)) + ' cooking' : ''}</span></button></li>`;
}
const cards = (xs, o) => `<ul class="cards">${xs.map(x => card(x, o)).join('')}</ul>`;
function habitCard(g) {
 const on = doneNow(g), s = streak(g);
 return `<li class="habit ${areaCls(g.category)}"><button type="button" class="tick${on ? ' on' : ''}" data-act="habit" data-id="${g.id}" aria-pressed="${on}" aria-label="${on ? 'Undo check-in' : 'Check in'}: ${esc(g.title)}">${TICK}</button><button type="button" class="body" data-act="open-rec" data-id="${g.id}"><span class="ttl" dir="auto">${esc(g.title)}</span><span class="sub">${esc(g.cadence)} · ${on ? 'done ' + PER[g.cadence] : 'not yet ' + PER[g.cadence]}</span><span class="weeks" aria-hidden="true">${lastPeriods(g, 10).map(b => `<i${b ? ' class="on"' : ''}></i>`).join('')}</span></button><span class="streak">${s}<small>${UNIT[g.cadence]}${s === 1 ? '' : 's'}</small></span></li>`;
}

/* ================= quick capture ================= */
const DOWS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function parseCapture(raw, noList) {
 let s = ' ' + String(raw || '').trim() + ' ', date = '', time = '', list = null, kind = null;
 const t = today(), cut = re => { s = s.replace(re, ' '); };
 let m;
 if ((m = /\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=[\s,.]|$)/i.exec(s))) { let h = +m[1] % 12; if (/p/i.test(m[3])) h += 12; time = pad(h) + ':' + pad(+(m[2] || 0)); cut(m[0]); }
 else if ((m = /\s(?:at\s+)?(noon|midday)\b/i.exec(s))) { time = '12:00'; cut(m[0]); }
 else if ((m = /\sat\s+(\d{1,2}):(\d{2})\b/i.exec(s))) { time = pad(+m[1]) + ':' + m[2]; cut(m[0]); }
 if ((m = /\s(today|tonight)\b/i.exec(s))) { date = t; if (/tonight/i.test(m[1]) && !time) time = '19:00'; cut(m[0]); }
 else if ((m = /\s(tomorrow|tmrw|tmr)\b/i.exec(s))) { date = addDays(t, 1); cut(m[0]); }
 else if ((m = /\s(?:on\s+)?(next\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday)?\b/i.exec(s))) { const dow = DOWS.indexOf(m[2].slice(0, 3).toLowerCase()); let n = (dow - new Date().getDay() + 7) % 7; if (n === 0) n = 7; if (m[1]) n += n < 7 ? 7 : 0; date = addDays(t, n); cut(m[0]); }
 else if ((m = /\s(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(s))) { const mo = MO.findIndex(x => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()); let y = new Date().getFullYear(); let d = ymd(new Date(y, mo, +m[2])); if (d < t) d = ymd(new Date(y + 1, mo, +m[2])); date = d; cut(m[0]); }
 else if ((m = /\s(?:on\s+)?(\d{1,2})\/(\d{1,2})\b/.exec(s))) { let y = new Date().getFullYear(); let d = ymd(new Date(y, +m[1] - 1, +m[2])); if (d < t) d = ymd(new Date(y + 1, +m[1] - 1, +m[2])); date = d; cut(m[0]); }
 else if ((m = /\s(next week)\b/i.exec(s))) { date = addDays(startOfWeek(t), 7); cut(m[0]); }
 if (!noList) for (const l of lists()) { const re = new RegExp('\\s(?:to|for|on|at)\\s+(?:the\\s+)?' + l.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:\\s+list)?\\b', 'i'); if (re.test(s)) { list = l; s = s.replace(re, ' '); break; } }
 if (!noList && (m = /^\s*(we('re| are)\s+out of|we('re| are)\s+low on|out of|low on|buy|need to buy|need|pick up|add)\s+/i.exec(s))) { if (!list) list = /^\s*add/i.test(m[0]) ? null : groceryList(); if (list || !/^\s*add/i.test(m[0])) cut(m[0]); }
 // A time with no day means today ("call mom at 3pm"), so reminders know when to fire.
 if (time && !date) date = t;
 let title = s.replace(/\s+/g, ' ').trim().replace(/^[,.\-–]+|[,.\-–]+$/g, '').trim();
 title = title.charAt(0).toUpperCase() + title.slice(1);
 kind = list ? 'item' : time ? 'event' : 'task';
 return { title, date, time, list, kind };
}
function captureBox(id) {
 return `<form data-form="capture" autocomplete="off" class="capbox"><div class="capture"><label class="vh" for="${id}">Add anything</label><input type="text" id="${id}" name="t" placeholder="Add anything: “Dentist Tue 3pm”, “out of coffee”" enterkeyhint="done"><button type="submit" class="btn primary">Add</button></div><div class="cprev" id="${id}-prev" aria-live="polite"></div></form>`;
}
function capPreview(inp) {
 const box = $(inp.id + '-prev'); if (!box) return;
 const v = inp.value.trim(); if (!v) { box.innerHTML = ''; U.cap.kind = null; return; }
 const p = parseCapture(v); const k = U.cap.kind || p.kind;
 const when = p.date ? dayLabel(p.date) + (p.time ? ' ' + hm(p.time) : '') : p.time ? 'Today ' + hm(p.time) : '';
 const kinds = [['task', 'Task'], ['event', 'Event'], ['item', 'List'], ['page', 'Note']];
 box.innerHTML = `<span>Adds:</span>${kinds.map(([x, l]) => `<button type="button" data-act="cap-kind" data-id="${x}" aria-pressed="${k === x}">${l}</button>`).join('')}<span>“${esc(p.title || '…')}”${k === 'item' ? ' to ' + esc((p.list || groceryList() || { title: 'a list' }).title) : when ? ' · ' + esc(when) : ''}</span>`;
}
function doCapture(inp) {
 const v = inp.value.trim(); if (!v) return;
 const p = parseCapture(v); const k = U.cap.kind || p.kind;
 if (!p.title) return;
 if (k === 'item') { const l = p.list || groceryList(); if (!l) { toast('Make a list first.'); return; } put({ id: uid('it'), type: 'item', list: l.id, title: p.title, done: false, order: Date.now(), qty: '', section: guessSection(p.title) }, 'added'); toast('Added to ' + l.title); }
 else if (k === 'event') { const d = p.date || today(); put({ id: uid('ev'), type: 'event', title: p.title, date: d, start: p.time, end: '', who: U.who === 'all' ? [] : [U.who], repeat: '', where: '', notes: '', links: [] }, 'added'); toast('Added to the calendar, ' + dayLabel(d)); }
 else if (k === 'page') { put({ id: uid('pg'), type: 'page', title: p.title, body: '', icon: 'page', links: [] }, 'added'); toast('Page created'); }
 else { put({ id: uid('tk'), type: 'task', title: p.title, due: p.date, time: p.time, who: U.who === 'all' ? [me()] : [U.who], done: false, links: [], notes: '' }, 'added'); toast('Task added' + (p.date ? ' for ' + dayLabel(p.date) : '')); }
 inp.value = ''; U.cap.kind = null; capPreview(inp);
}

/* ================= Today ================= */
function viewToday() {
 const t = today(), d = new Date(), hr = d.getHours();
 const part = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
 const its = itemsOn(t), nowHm = `${pad(hr)}:${pad(d.getMinutes())}`;
 const mine = r => forF(r);
 const lateT = openTasks().filter(k => taskLate(k) && mine(k)).sort((a, b) => a.due.localeCompare(b.due));
 const lateR = routines().filter(r => routineLate(r) && mine(r));
 const lateB = bills().filter(b => billLate(b) && mine(b));
 const lateN = lateT.length + lateR.length + lateB.length;
 const habits = goals().filter(g => g.cadence && g.status !== 'Done' && mine(g));
 const focusH = habits.filter(g => !doneNow(g) && ['Daily', 'Weekly', 'Biweekly'].includes(g.cadence)).sort((a, b) => CAD.indexOf(a.cadence) - CAD.indexOf(b.cadence));
 const nextEv = its.find(x => x.k === 'event' && x.r.start && x.r.start >= nowHm);
 let hero;
 if (nextEv) { const e = nextEv.r; hero = `<section class="hero ${whoCls(e.who)}"><div class="for">${shapes(e.who, 20)}Next, at ${esc(hm(e.start))}</div><button type="button" class="ttl" data-act="open-rec" data-id="${e.id}" dir="auto">${esc(e.title)}</button><div class="sub">${esc(whoText(e.who))}${e.where ? ' · ' + esc(e.where) : ''}</div></section>`; }
 else if (lateN) hero = `<section class="hero p1"><div class="for">${icon('clock', 18)} Needs attention</div><div class="ttl">${lateN} ${lateN === 1 ? 'thing is' : 'things are'} late</div><div class="sub">${[lateT.length && lateT.length + ' ' + (lateT.length === 1 ? 'task' : 'tasks'), lateR.length && lateR.length + ' house ' + (lateR.length === 1 ? 'job' : 'jobs'), lateB.length && lateB.length + ' ' + (lateB.length === 1 ? 'bill' : 'bills')].filter(Boolean).join(', ')}. Tick them off or push them back below.</div></section>`;
 else { const nt = openTasks().filter(k => k.due && k.due >= t && mine(k)).sort((a, b) => a.due.localeCompare(b.due))[0]; hero = nt ? `<section class="hero ${whoCls(nt.who)}"><div class="for">${icon('task', 18)} Next up</div><button type="button" class="ttl" data-act="open-rec" data-id="${nt.id}" dir="auto">${esc(nt.title)}</button><div class="sub">${esc(dayLabel(nt.due))} · ${esc(whoText(nt.who))}</div><div class="chips"><button type="button" class="chip" data-act="task-tick" data-id="${nt.id}">Mark done</button></div></section>` : `<section class="hero pn"><div class="for">Nothing pressing</div><div class="ttl">All clear</div><div class="sub">Add something above when it comes up.</div></section>`; }
 const week = Array.from({ length: 7 }, (_, i) => addDays(t, i));
 const strip = `<div class="strip" role="group" aria-label="This week">${week.map(dd => { const n = itemsOn(dd); const dt = pd(dd); return `<button type="button" class="day${dd === t ? ' on' : ''}" data-act="cal-day" data-id="${dd}" aria-label="${WDL[dt.getDay()]} ${dt.getDate()}, ${n.length} things"><span>${WD[dt.getDay()]}</span><b>${dt.getDate()}</b><span class="pips">${n.slice(0, 3).map(x => `<i class="${x.k === 'goal' ? areaCls(x.r.category) : whoCls(x.who)}"></i>`).join('')}</span></button>`; }).join('')}</div>`;
 const groc = groceryList(); const gl = groc ? itemsOf(groc.id).filter(i => !i.done) : [];
 const tonight = of('meal').find(m => m.date === t);
 const due30 = bills().filter(b => !b.paidFor && b.due && b.due <= addDays(t, 30));
 const activeP = projects().filter(p => p.status === 'In progress' || p.status === 'Planning');
 const q = quarterOf(addDays(t, 12)), [qs, qe] = qRange(q.y, q.q);
 const qGoals = goals().filter(g => !g.cadence && g.status !== 'Done' && g.due && g.due >= qs && (g.start || g.due) <= qe);
 const nextTrip = trips().find(x => (x.end || x.start || '9') >= t);
 const tile = (cls, ic, act, v, id, name, big, small) => `<button type="button" class="tile ${cls}" data-act="${act}"${v ? ` data-v="${v}"` : ''}${id ? ` data-id="${id}"` : ''}><span class="gi">${icon(ic)}</span><span class="gn">${esc(name)}</span><span class="gb" dir="auto">${esc(big)}</span><span class="gs">${esc(small)}</span></button>`;
 const lastReset = HOME.lastReset ? diffDays(t, HOME.lastReset) : 99;
 const showReset = [0, 6, 1].includes(d.getDay()) || lastReset > 7;
 return `<div class="headrow"><div><div class="hello">${part}${ME ? ', ' + esc(pName(ME)) : ''}</div><h1 id="screen-title" tabindex="-1">${WDL[d.getDay()]}</h1></div><button type="button" class="people" data-act="nav" data-v="family" aria-label="Family: ${esc(HOME.people.map(p => p.name).join(', '))}">${HOME.people.map(p => shape(p.id, 22)).join('')}</button></div>
${captureBox('cap-today')}
${whoFilter()}
${hero}
${lateN ? section('Late', cards([...lateT.map(r => ({ k: 'task', r })), ...lateR.map(r => ({ k: 'routine', r })), ...lateB.map(r => ({ k: 'bill', r }))], { late: true }), lateN) : ''}
${section('Today', its.length ? `<ul class="cards">${its.map(x => card(x, { day: t })).join('')}</ul>` : '<p class="empty">Nothing scheduled today.</p>', its.length || null)}
${showReset ? `<button type="button" class="spacecard tile p4" style="width:100%;margin-top:14px;min-height:0;flex-direction:row;align-items:center;gap:14px" data-act="nav" data-v="reset"><span class="gi">${icon('reset')}</span><span style="flex:1;text-align:left"><span class="gb" style="display:block">Sunday reset</span><span class="gs">${HOME.lastReset ? 'Last done ' + esc(dayLabel(HOME.lastReset)) : '10 minutes to plan the week together'}</span></span></button>` : ''}
<h2><span>Next 7 days</span><button type="button" class="linkish" data-act="nav" data-v="calendar">Calendar</button></h2>${strip}
${focusH.length ? section('Habits to check in', `<ul class="cards">${focusH.slice(0, 5).map(habitCard).join('')}</ul>${focusH.length > 5 || habits.length > focusH.length ? `<button type="button" class="btn wide" data-act="gview" data-id="habits">All ${habits.length} habits</button>` : ''}`, focusH.length) : ''}
${section('At a glance', `<div class="tiles">
${tile('p2', 'cart', 'open-list', '', groc && groc.id, groc ? groc.title : 'Shopping', gl.length + (gl.length === 1 ? ' item' : ' items'), gl.slice(0, 3).map(i => i.title).join(', ') || 'All got')}
${tile('p3', 'meal', 'nav', 'meals', '', 'Dinner tonight', tonight ? tonight.title : 'Not planned', tonight ? (tonight.cook ? pName(tonight.cook) + ' cooking' : 'Planned') : 'Plan the week')}
${tile('p1', 'bill', 'nav', 'money', '', 'Bills, next 30 days', money(due30.reduce((s, b) => s + (+b.amount || 0), 0)), due30.length ? due30.length + (due30.length === 1 ? ' bill' : ' bills') + ', next ' + due30[0].title : bills().length ? 'Nothing due' : 'Add your bills')}
${tile('p3', 'project', 'nav', 'projects', '', 'Projects', activeP.length + ' active', activeP[0] ? activeP[0].title : projects().length ? 'None active' : 'Start one')}
${tile('p4', 'goal', 'gview', '', 'quarter', 'Goals this quarter', qGoals.length + ' in Q' + q.q, qGoals[0] ? 'Next: ' + qGoals.sort((a, b) => a.due.localeCompare(b.due))[0].title : 'Nothing due')}
${tile('p0', 'plane', nextTrip ? 'open-rec' : 'nav', nextTrip ? '' : 'trips', nextTrip && nextTrip.id, 'Next trip', nextTrip ? nextTrip.title : 'Plan a trip', nextTrip && nextTrip.start ? (diffDays(nextTrip.start, t) > 0 ? diffDays(nextTrip.start, t) + ' days away' : 'Happening now') : nextTrip ? 'Dates not set' : trips().length + ' trips')}
</div>`)}`;
}

/* ================= Calendar ================= */
function viewCalendar() {
 const sel = U.calDay || today();
 const mStart = U.calMonth || sel.slice(0, 8) + '01';
 const m0 = pd(mStart), first = (m0.getDay() + 6) % 7, daysIn = new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate();
 const seg = `<div class="seg" role="group" aria-label="Calendar view"><button type="button" data-act="cal-mode" data-id="month" aria-pressed="${U.calMode === 'month'}">Month</button><button type="button" data-act="cal-mode" data-id="week" aria-pressed="${U.calMode === 'week'}">Week</button><button type="button" data-act="import-ics">${icon('ul', 16)} Import</button><button type="button" data-act="export">${icon('dl', 16)} Export with reminders</button></div>`;
 let body;
 if (U.calMode === 'week') {
  const ws = startOfWeek(sel);
  body = `<div class="monthbar"><button type="button" class="round" data-act="cal-week" data-id="-7" aria-label="Previous week">‹</button><b>Week of ${esc(shortDate(ws))}</b><button type="button" class="round" data-act="cal-week" data-id="7" aria-label="Next week">›</button></div>` +
   Array.from({ length: 7 }, (_, i) => addDays(ws, i)).map(dd => { const its = itemsOn(dd); return `<h2><span>${esc(dayLabel(dd))}</span><small>${esc(shortDate(dd))}</small></h2>${its.length ? `<ul class="cards">${its.map(x => card(x, { day: dd })).join('')}</ul>` : `<button type="button" class="empty" style="width:100%;text-align:left;border:0" data-act="new-event" data-id="${dd}">Free · add something</button>`}`; }).join('');
 } else {
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<span></span>');
  for (let dn = 1; dn <= daysIn; dn++) {
   const dd = ymd(new Date(m0.getFullYear(), m0.getMonth(), dn)); const its = itemsOn(dd);
   const cls = x => x.k === 'goal' ? areaCls(x.r.category) : x.k === 'trip' ? 'p0' : x.k === 'bill' ? 'p1' : whoCls(x.who);
   cells.push(`<button type="button" class="cd${dd === sel ? ' sel' : ''}${dd === today() ? ' now' : ''}" data-act="cal-day" data-id="${dd}" aria-label="${MOL[m0.getMonth()]} ${dn}, ${its.length} things"${dd === sel ? ' aria-current="date"' : ''}><b>${dn}</b><span class="pips">${its.slice(0, 3).map(x => `<i class="${cls(x)}"></i>`).join('')}</span><span class="lbl">${its.slice(0, 2).map(x => `<span class="${cls(x)}">${esc(x.title)}</span>`).join('')}${its.length > 2 ? `<span class="pn">+${its.length - 2} more</span>` : ''}</span></button>`);
  }
  const its = itemsOn(sel);
  body = `<div class="monthbar"><button type="button" class="round" data-act="cal-month" data-id="-1" aria-label="Previous month">‹</button><b>${MOL[m0.getMonth()]} ${m0.getFullYear()}</b><button type="button" class="round" data-act="cal-month" data-id="1" aria-label="Next month">›</button></div>
<div class="month"><div class="wd">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div><div class="cells">${cells.join('')}</div></div>
<h2><span>${esc(dayLabel(sel))}</span><button type="button" class="linkish" data-act="new-event" data-id="${sel}">Add event</button></h2>${its.length ? `<ul class="cards">${its.map(x => card(x, { day: sel, late: x.k !== 'event' && sel < today() })).join('')}</ul>` : '<p class="empty">Nothing on this day.</p>'}`;
 }
 return `<h1 id="screen-title" tabindex="-1">Calendar</h1>${whoFilter()}${seg}${body}`;
}

/* ================= Tasks ================= */
function viewTasks() {
 const t = today(), all = tasks().filter(forF), pf = U.taskProject || '';
 const list = all.filter(k => !pf || k.project === pf);
 const open = list.filter(k => !k.done), done = list.filter(k => k.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
 const wkEnd = addDays(t, 7);
 const groups = [['Late', open.filter(k => k.due && k.due < t), true], ['Today', open.filter(k => k.due === t)], ['This week', open.filter(k => k.due > t && k.due <= wkEnd)], ['Later', open.filter(k => k.due > wkEnd)], ['No date', open.filter(k => !k.due)]];
 const ps = projects().filter(p => tasks().some(k => k.project === p.id));
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Tasks</h1><button type="button" class="btn sm primary" data-act="new-task">${icon('plus', 16)} Task</button></div>
<p class="lede">${open.length} open${groups[0][1].length ? ` · <span class="late">${groups[0][1].length} late</span>` : ''} · ${done.filter(k => k.doneAt && Date.now() - k.doneAt < 7 * 864e5).length} done this week</p>
${whoFilter()}
${ps.length ? `<div class="seg" role="group" aria-label="Project"><button type="button" data-act="task-proj" data-id="" aria-pressed="${!pf}">All projects</button>${ps.map(p => `<button type="button" data-act="task-proj" data-id="${p.id}" aria-pressed="${pf === p.id}">${icon('project', 16)}${esc(p.title)}</button>`).join('')}</div>` : ''}
<form data-form="task-inline" autocomplete="off"><div class="inline"><label for="newtask" class="vh">New task</label><input type="text" id="newtask" name="t" placeholder="New task… try “call plumber Friday”"><button class="btn primary" type="submit">Add</button></div></form>
${groups.map(([n, g, late]) => g.length ? section(n, cards(g.sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).map(r => ({ k: 'task', r })), { late }), g.length) : '').join('')}
${!open.length ? '<p class="empty" style="margin-top:16px">No open tasks. Nice.</p>' : ''}
${done.length ? `<details class="more"><summary>Done (${done.length})</summary>${cards(done.slice(0, 40).map(r => ({ k: 'task', r })))}</details>` : ''}`;
}

/* ================= Lists ================= */
const SECTIONS = ['Produce', 'Dairy & eggs', 'Meat & fish', 'Bakery', 'Pantry', 'Frozen', 'Drinks', 'Household', 'Other'];
function guessSection(t) {
 t = String(t).toLowerCase();
 const m = [[/milk|cream|yog|cheese|butter|egg/, 1], [/chicken|beef|pork|steak|salmon|fish|shrimp|turkey|bacon|sausage|ground/, 2], [/bread|bagel|tortilla|bun|roll|croissant/, 3], [/frozen|ice cream|pizza/, 5], [/water|juice|soda|coffee|tea\b|wine|beer|sparkling/, 6], [/paper|towel|soap|detergent|bleach|trash|foil|wrap|sponge|toilet|battery|bulb|filter/, 7], [/apple|banana|berr|avocado|lettuce|spinach|kale|onion|garlic|tomato|pepper|lime|lemon|carrot|potato|cilantro|herb|broccoli|fruit|veg/, 0], [/rice|pasta|bean|flour|sugar|oil|sauce|salt|spice|cereal|oat|stock|broth|can|noodle|salsa/, 4]];
 for (const [rx, i] of m) if (rx.test(t)) return SECTIONS[i];
 return 'Other';
}
function itemPic(t) {
 t = String(t).toLowerCase();
 const m = [[/milk|cream|yogurt/, 'milk'], [/egg/, 'egg'], [/bread|tortilla|bagel|bun/, 'bread'], [/apple|banana|fruit|berr|avocado/, 'apple'], [/coffee|tea\b/, 'cup'], [/spinach|lettuce|salad|herb|cilantro|kale|onion|pepper/, 'leaf'], [/water|juice|lime|lemon/, 'drop'], [/bulb|batter|charger/, 'bolt'], [/fish|salmon|tuna|shrimp/, 'fish'], [/chicken|beef|pork|steak|meat/, 'meat'], [/frozen|ice/, 'snow'], [/soap|detergent|bleach|cleaner/, 'soap'], [/screw|nail|tape|paint|caulk|filter|guard|wood/, 'tool'], [/rice|bean|pasta|sauce|stock|can/, 'can'], [/book|card|paper/, 'book']];
 for (const [rx, k] of m) if (rx.test(t)) return k;
 return 'bag';
}
function viewLists() {
 const ls = lists();
 let cur = ls.find(l => l.id === U.listId) || ls[0];
 if (cur) U.listId = cur.id;
 const tabs = `<div class="listtabs" role="group" aria-label="Lists">${ls.map(l => `<button type="button" data-act="open-list" data-id="${l.id}" aria-pressed="${cur && l.id === cur.id}">${icon(isGroceryList(l) ? 'cart' : 'list', 18)}${esc(l.title)} <small>${itemsOf(l.id).filter(i => !i.done).length}</small></button>`).join('')}<button type="button" data-act="new-list" aria-pressed="false">${icon('plus', 18)}New list</button></div>`;
 if (!cur) return `<h1 id="screen-title" tabindex="-1">Lists</h1>${tabs}<p class="empty" style="margin-top:16px">No lists yet. Make one for groceries, the hardware store or errands.</p>`;
 const its = itemsOf(cur.id), open = its.filter(i => !i.done), got = its.filter(i => i.done), groc = isGroceryList(cur);
 const row = i => `<li class="item${i.done ? ' done' : ''}"><span class="pic">${icon(itemPic(i.title))}</span><button type="button" class="ib" data-act="open-rec" data-id="${i.id}"><span class="ttl" dir="auto">${esc(i.title)}</span>${i.qty || i.by ? `<span class="sub">${esc(i.qty || '')}${i.qty && i.by ? ' · ' : ''}${i.by ? 'added by ' + esc(pName(i.createdBy || i.by)) : ''}</span>` : ''}</button><button type="button" class="ctick ${i.doneBy ? pc(i.doneBy) : 'p2'}${i.done ? ' on' : ''}" data-act="item-tick" data-id="${i.id}" aria-label="${i.done ? 'Put back' : 'Got it'}: ${esc(i.title)}">${TICK}</button><button type="button" class="xbtn" data-act="item-del" data-id="${i.id}" aria-label="Remove ${esc(i.title)}">${icon('x')}</button></li>`;
 const openHtml = !open.length ? '<p class="empty" style="margin-top:14px">Everything’s got. Nice.</p>' : groc ? SECTIONS.map(s => { const g = open.filter(i => (i.section || guessSection(i.title)) === s); return g.length ? `<p class="sectionrow">${esc(s)}</p><ul class="items" style="margin-top:0">${g.map(row).join('')}</ul>` : ''; }).join('') : `<ul class="items">${open.map(row).join('')}</ul>`;
 const have = new Set(open.map(i => i.title.toLowerCase()));
 const again = (cur.recent || []).filter(t => !have.has(String(t).toLowerCase())).slice(0, 16);
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Lists</h1><button type="button" class="btn sm" data-act="list-menu" data-id="${cur.id}">List settings</button></div>${tabs}
<form data-form="add-item" autocomplete="off"><div class="inline"><label for="newitem" class="vh">Add to ${esc(cur.title)}</label><input type="text" id="newitem" name="t" placeholder="Add to ${esc(cur.title)}…" enterkeyhint="done"><button class="btn primary" type="submit">Add</button></div></form>
${again.length ? `<div class="again" role="group" aria-label="Buy again">${again.map(t => `<button type="button" data-act="again" data-id="${esc(t)}">${icon('plus')}${esc(t)}</button>`).join('')}</div>` : ''}
${openHtml}
${got.length ? `<h2><span>Got</span><button type="button" class="linkish" data-act="clear-got" data-id="${cur.id}">Clear ${got.length}</button></h2><ul class="items">${got.map(row).join('')}</ul>` : ''}`;
}

/* ================= House ================= */
const SUGGESTED_ROUTINES = [['Replace HVAC filter', 3, 'months', 'Utility'], ['Check foundation and door frames for new cracks', 3, 'months', 'Whole house'], ['Test smoke and CO alarms', 6, 'months', 'Whole house'], ['Clean gutters', 6, 'months', 'Outside'], ['Pest control', 3, 'months', 'Outside'], ['Flush water heater', 12, 'months', 'Garage'], ['Clean dryer vent', 12, 'months', 'Laundry'], ['Clean fridge coils', 12, 'months', 'Kitchen'], ['Clean dishwasher filter', 1, 'months', 'Kitchen'], ['Deep clean bathrooms', 2, 'weeks', 'Bathrooms'], ['Change bed sheets', 1, 'weeks', 'Bedroom'], ['Mow and edge the lawn', 1, 'weeks', 'Outside']];
function viewHouse() {
 const rs = routines().filter(forF), t = today();
 const late = rs.filter(routineLate), soon = rs.filter(r => !routineLate(r) && r.next && r.next <= addDays(t, 14)), later = rs.filter(r => !routineLate(r) && (!r.next || r.next > addDays(t, 14)));
 const book = pages().find(p => p.kind === 'housebook');
 const areas = [...new Set(rs.map(r => r.area).filter(Boolean))];
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">House</h1><button type="button" class="btn sm primary" data-act="new-routine">${icon('plus', 16)} House job</button></div>
<p class="lede">Jobs that come back. Tick one off and its next date sets itself.</p>
${whoFilter()}
<div class="tiles" style="margin-top:16px">
<button type="button" class="tile p1" data-act="${book ? 'open-rec' : 'house-book'}"${book ? ` data-id="${book.id}"` : ''}><span class="gi">${icon('book')}</span><span class="gn">House book</span><span class="gb">${book ? 'Open' : 'Create it'}</span><span class="gs">Filters, paint, appliances, warranties, contacts</span></button>
<button type="button" class="tile p3" data-act="nav" data-v="projects"><span class="gi">${icon('project')}</span><span class="gn">Projects</span><span class="gb">${projects().filter(p => p.status !== 'Done').length} open</span><span class="gs">Renovations and repairs</span></button>
</div>
${rs.length ? '' : `<div class="empty" style="margin-top:16px">No house jobs yet. <button type="button" class="btn primary wide" data-act="routines-suggest">Add ${SUGGESTED_ROUTINES.length} common homeowner jobs</button><p class="note">HVAC filter, smoke alarms, gutters, water heater, dryer vent and more, spread over the next few weeks. Delete any you don’t need.</p></div>`}
${late.length ? section('Late', cards(late.map(r => ({ k: 'routine', r })), { late: true }), late.length) : ''}
${soon.length ? section('Next two weeks', cards(soon.map(r => ({ k: 'routine', r }))), soon.length) : ''}
${later.length ? section('Later', cards(later.map(r => ({ k: 'routine', r }))), later.length) : ''}
${areas.length > 1 ? `<p class="note">Rooms: ${areas.map(esc).join(', ')}</p>` : ''}`;
}

/* ================= Bills ================= */
const COMMON_BILLS = ['Mortgage', 'Electric', 'Water', 'Gas', 'Internet', 'Phones', 'Car insurance', 'Home insurance', 'Property tax', 'Trash', 'Streaming'];
function viewMoney() {
 const t = today(), bs = bills();
 const open = bs.filter(b => !b.paidFor), late = open.filter(billLate), d30 = open.filter(b => b.due && b.due <= addDays(t, 30));
 const rest = open.filter(b => !billLate(b));
 const paid = bs.flatMap(b => (b.history || []).map(h => ({ b, h }))).sort((a, b) => b.h.d.localeCompare(a.h.d)).slice(0, 12);
 const monthly = bs.filter(b => b.repeat && !b.paidFor).reduce((s, b) => s + (+b.amount || 0) * ({ monthly: 1, quarterly: 1 / 3, yearly: 1 / 12, biweekly: 26 / 12, weekly: 52 / 12 }[b.repeat] || 0), 0);
 const budget = goals().find(g => /budget/i.test(g.title) && g.cadence);
 return `<div class="headrow"><h1 id="screen-title" tabindex="-1">Bills</h1><button type="button" class="btn sm primary" data-act="new-bill">${icon('plus', 16)} Bill</button></div>
<section class="hero p1"><div class="for">${icon('bill', 18)} Due in the next 30 days</div><div class="ttl">${money(d30.reduce((s, b) => s + (+b.amount || 0), 0))}</div><div class="sub">${d30.length} ${d30.length === 1 ? 'bill' : 'bills'}${monthly ? ' · about ' + money(monthly) + ' a month in recurring bills' : ''}</div>${budget ? `<div class="chips"><button type="button" class="chip${doneNow(budget) ? '' : ' ghost'}" data-act="habit" data-id="${budget.id}">${doneNow(budget) ? 'Budget check-in done' : 'Do this week’s budget check-in'}</button></div>` : ''}</section>
${late.length ? section('Late', cards(late.map(r => ({ k: 'bill', r })), { late: true }), late.length) : ''}
${section('To pay', rest.length ? cards(rest.map(r => ({ k: 'bill', r }))) : '<p class="empty">Nothing to pay.</p>', rest.length || null)}
${!bs.length ? `<p class="note">Quick add:</p><div class="chipsrow">${COMMON_BILLS.map(n => `<button type="button" class="pillbtn" data-act="new-bill" data-id="${n}">${n}</button>`).join('')}</div>` : `<div class="chipsrow">${COMMON_BILLS.filter(n => !bs.some(b => b.title === n)).slice(0, 6).map(n => `<button type="button" class="pillbtn" data-act="new-bill" data-id="${n}">+ ${n}</button>`).join('')}</div>`}
${paid.length ? section('Paid recently', `<ul class="rows">${paid.map(({ b, h }) => `<li><span class="kind p1" style="width:40px;height:40px">${shape(h.by, 18)}</span><div class="rb"><b>${esc(b.title)}</b><small>${esc(shortDate(h.d))}${h.by ? ' · paid by ' + esc(pName(h.by)) : ''}</small></div><span class="amt">${money(h.amt)}</span></li>`).join('')}</ul>`) : ''}
<p class="note">This tracks bills. It never connects to a bank or pays anything.</p>`;
}
