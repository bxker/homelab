'use strict';
/* ================= sheets ================= */
let sheetFocus = null;
function openSheet(html) { sheetFocus = document.activeElement; $('sheet-in').innerHTML = '<div class="grab"></div>' + html; $('sheet').classList.add('on'); document.body.style.overflow = 'hidden'; const f = $('sheet-in').querySelector('input[type=text]:not([type=hidden])'); setTimeout(() => (f || $('sheet-title')).focus(), 40); }
function closeSheet() { $('sheet').classList.remove('on'); document.body.style.overflow = ''; U.sheet = null; if (sheetFocus && document.contains(sheetFocus)) sheetFocus.focus({ preventScroll: true }); }
const shead = t => `<div class="shead"><h1 id="sheet-title" tabindex="-1">${t}</h1><button type="button" class="round" data-act="close" aria-label="Close">${icon('x', 20)}</button></div>`;
const whoPick = sel => `<div class="field"><span>Who</span><div class="who" role="group" aria-label="Who">${HOME.people.map(p => `<button type="button" class="${pc(p.id)}" data-act="toggle-who" data-id="${esc(p.id)}" aria-pressed="${whoList(sel).includes(p.id)}">${shape(p.id, 18)}${esc(p.name)}</button>`).join('')}</div><input type="hidden" name="who" value="${esc(whoList(sel).join(','))}"></div>`;
const readWho = f => (f.who ? f.who.value : '').split(',').filter(Boolean);
const linkField = ids => `<div class="field"><span>Linked to</span><div class="links" data-linkbox="__form" id="flinks">${formChips(ids)}</div><input type="hidden" name="links" id="flinks-v" value="${esc(ids.join(','))}"></div>`;
function formChips(ids) { return ids.map(id => R.get(id)).filter(Boolean).map(r => chip(r, true)).join('') + `<button type="button" class="lchip add" data-act="pick-link" data-id="__form">${icon('link')}<span>Link something</span></button>`; }
const readLinks = f => (f.links ? f.links.value : '').split(',').filter(id => id && R.has(id));
const notesField = (md, label) => `<div class="field"><span>${label || 'Notes'}</span>${rte('f-notes', md, { label: label || 'Notes' })}</div>`;
const readNotes = () => { const ed = $('ed-f-notes'); return ed ? edToMd(ed) : ''; };
const sel = (name, opts, cur) => `<select name="${name}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(cur ?? '') === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const delBtn = id => id ? '<button type="button" class="btn danger" data-act="del-rec">Delete</button>' : '';

function sheetQuick() {
 const q = (act, cls, ic, l) => `<button type="button" class="${cls}" data-act="${act}">${icon(ic)}${l}</button>`;
 openSheet(`${shead('Add')}${captureBox('cap-sheet')}<div class="qa">${q('new-task', 'p4', 'task', 'Task')}${q('new-event', 'p0', 'cal', 'Event')}${q('quick-item', 'p2', 'cart', 'To a list')}${q('new-bill', 'p1', 'bill', 'Bill')}${q('new-routine', 'p2', 'tool', 'House job')}${q('new-project', 'p3', 'project', 'Project')}${q('new-trip', 'p0', 'plane', 'Trip')}${q('new-goal', 'p4', 'goal', 'Goal')}${q('new-meal', 'p3', 'meal', 'Dinner')}${q('new-page', 'p1', 'page', 'Page')}</div>`);
}
function sheetEvent(id, o = {}) {
 const e = id ? R.get(id) : { title: '', date: o.date || U.calDay || today(), start: '', end: '', who: [], repeat: '', where: '', notes: '', alert: '', links: o.links || [] };
 U.sheet = { kind: 'event', id };
 openSheet(`${shead(id ? 'Event' : 'New event')}<form data-form="event" autocomplete="off">
<label class="field"><span>What</span><input type="text" name="title" value="${esc(e.title)}" maxlength="120" placeholder="Dentist, date night, flight…" required></label>
<label class="field"><span>Date</span><input type="date" name="date" value="${esc(e.date)}" required></label>
<div class="two"><label class="field"><span>Starts</span><input type="time" name="start" value="${esc(e.start || '')}"></label><label class="field"><span>Ends</span><input type="time" name="end" value="${esc(e.end || '')}"></label></div>
${whoPick(e.who)}
<div class="two"><label class="field"><span>Repeats</span>${sel('repeat', [['', 'Doesn’t repeat'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['yearly', 'Every year']], e.repeat || '')}</label>
<label class="field"><span>Reminder</span>${sel('alert', [['', 'Default'], ['0', 'At the time'], ['10', '10 min before'], ['30', '30 min before'], ['60', '1 hour before'], ['1440', '1 day before'], ['none', 'No reminder']], e.alert ?? '')}</label></div>
<label class="field"><span>Where</span><input type="text" name="where" value="${esc(e.where || '')}" maxlength="120"></label>
${linkField(linksOf(e).concat(o.links || []).filter((x, i, a) => a.indexOf(x) === i))}
${notesField(e.notes)}
<p class="err" id="ferr" hidden></p>
<div class="btns"><button type="submit" class="btn primary">Save</button>${delBtn(id)}</div>${e.source ? `<p class="note">Imported from ${esc(e.source)}</p>` : ''}</form>`);
}
function sheetTask(id, o = {}) {
 const k = id ? R.get(id) : { title: o.title || '', due: o.due || '', time: '', who: U.who === 'all' ? [me()] : [U.who], project: o.project || U.taskProject || '', notes: '', links: o.links || [] };
 U.sheet = { kind: 'task', id };
 openSheet(`${shead(id ? 'Task' : 'New task')}<form data-form="task" autocomplete="off">
<label class="field"><span>Task</span><input type="text" name="title" value="${esc(k.title)}" maxlength="140" required></label>
<div class="two"><label class="field"><span>Due</span><input type="date" name="due" value="${esc(k.due || '')}"></label><label class="field"><span>Time</span><input type="time" name="time" value="${esc(k.time || '')}"></label></div>
${whoPick(k.who)}
<label class="field"><span>Project</span>${sel('project', [['', 'No project'], ...projects().filter(p => p.status !== 'Done' || p.id === k.project).map(p => [p.id, p.title])], k.project || '')}</label>
${linkField(linksOf(k))}
${notesField(k.notes)}
<div class="btns"><button type="submit" class="btn primary">Save</button>${id ? `<button type="button" class="btn" data-act="task-tick" data-id="${id}" data-close="1">${k.done ? 'Mark not done' : 'Mark done'}</button>` : ''}${delBtn(id)}</div>${id && k.createdBy ? `<p class="note">Added by ${esc(pName(k.createdBy))}${k.done && k.doneBy ? ' · done by ' + esc(pName(k.doneBy)) : ''}</p>` : ''}</form>`);
}
function sheetGoal(id) {
 const g = id ? R.get(id) : { title: '', category: U.lastArea || 'Health', who: U.who === 'all' ? [] : [U.who], status: 'Planned', due: '', start: '', cadence: '', target: '', progress: 0, notes: '', priority: 'Medium', links: [] };
 U.sheet = { kind: 'goal', id };
 const areas = [...new Set([...Object.keys(AREAS), ...goals().map(x => x.category).filter(Boolean)])];
 openSheet(`${shead(id ? 'Goal' : 'New goal')}<form data-form="goal" autocomplete="off">
<label class="field"><span>Goal</span><input type="text" name="title" value="${esc(g.title)}" maxlength="120" required></label>
<div class="two"><label class="field"><span>Area</span>${sel('category', areas.map(a => [a, a]), g.category)}</label><label class="field"><span>Status</span>${sel('status', STATUS.map(s => [s, s]), g.status || 'Planned')}</label></div>
${whoPick(g.who)}
<div class="two"><label class="field"><span>Repeats</span>${sel('cadence', CAD.map(c => [c, c || 'One-time goal']), g.cadence || '')}</label><label class="field"><span>Priority</span>${sel('priority', ['Urgent', 'High', 'Medium', 'Low'].map(s => [s, s]), g.priority || 'Medium')}</label></div>
<div class="two"><label class="field"><span>Start</span><input type="date" name="start" value="${esc(g.start || '')}"></label><label class="field"><span>Deadline</span><input type="date" name="due" value="${esc(g.due || '')}"></label></div>
<label class="field"><span>Target</span><input type="text" name="target" value="${esc(g.target || '')}" maxlength="120" placeholder="How you’ll know it’s done"></label>
${g.cadence ? `<div class="field"><span>Check-ins</span><p class="note" style="margin:0">${Object.keys(g.log || {}).length} so far · streak ${streak(g)} ${UNIT[g.cadence]}${streak(g) === 1 ? '' : 's'}</p></div>` : `<label class="field"><span>Progress: <output id="pout">${Number(g.progress) || 0}%</output></span><input type="range" name="progress" min="0" max="100" step="5" value="${Number(g.progress) || 0}"></label>`}
${linkField(linksOf(g))}
${notesField(g.notes)}
<div class="btns"><button type="submit" class="btn primary">Save</button>${id ? '<button type="button" class="btn" data-act="goal-to-task">Add a task for this</button>' : ''}${delBtn(id)}</div></form>`);
}
function sheetMeal(id, day) {
 const m = id ? R.get(id) : { title: '', date: day || today(), cook: '', ingredients: '', recipe: '' };
 U.sheet = { kind: 'meal', id };
 const rs = of('recipe').sort((a, b) => a.title.localeCompare(b.title));
 openSheet(`${shead(id ? 'Dinner' : 'Plan dinner')}<form data-form="meal" autocomplete="off">
${rs.length ? `<label class="field"><span>From a recipe</span><select name="recipe" data-change="meal-recipe"><option value="">Not from a recipe</option>${rs.map(r => `<option value="${r.id}"${m.recipe === r.id ? ' selected' : ''}>${esc(r.title)}</option>`).join('')}</select></label>` : ''}
<label class="field"><span>What’s for dinner</span><input type="text" name="title" value="${esc(m.title)}" maxlength="80" required></label>
<div class="two"><label class="field"><span>Date</span><input type="date" name="date" value="${esc(m.date)}" required></label><label class="field"><span>Who’s cooking</span>${sel('cook', [['', 'Not decided'], ...HOME.people.map(p => [p.id, p.name])], m.cook || '')}</label></div>
<label class="field"><span>Ingredients, one per line</span><textarea name="ingredients" rows="5" maxlength="1500">${esc(m.ingredients || '')}</textarea></label>
<div class="btns"><button type="submit" class="btn primary">Save</button>${!m.recipe ? '<button type="button" class="btn" data-act="meal-to-recipe">Save as a recipe too</button>' : ''}${delBtn(id)}</div></form>`);
}
function sheetRecipe(id) {
 const r = id ? R.get(id) : { title: '', ingredients: '', steps: '', tags: '' };
 U.sheet = { kind: 'recipe', id };
 openSheet(`${shead(id ? 'Recipe' : 'New recipe')}<form data-form="recipe" autocomplete="off">
<label class="field"><span>Name</span><input type="text" name="title" value="${esc(r.title)}" maxlength="80" required></label>
<label class="field"><span>Ingredients, one per line</span><textarea name="ingredients" rows="6" maxlength="2000">${esc(r.ingredients || '')}</textarea></label>
${notesField(r.steps, 'Steps')}
<label class="field"><span>Tags</span><input type="text" name="tags" value="${esc(r.tags || '')}" maxlength="60" placeholder="quick, vegetarian, grill…"></label>
${id ? `<div class="field"><span>Plan it</span><div class="inline" style="margin:0"><label class="vh" for="rplan">Date</label><input type="date" id="rplan" value="${esc(today())}"><button type="button" class="btn" data-act="recipe-plan" data-id="${id}">Plan dinner</button></div></div>` : ''}
<div class="btns"><button type="submit" class="btn primary">Save</button>${delBtn(id)}</div>${r.made ? `<p class="note">Planned ${r.made} times.</p>` : ''}</form>`);
}
function sheetItem(id, listId) {
 const i = id ? R.get(id) : { title: '', qty: '', list: listId || U.listId || (lists()[0] || {}).id, section: '' };
 U.sheet = { kind: 'item', id };
 const l = R.get(i.list);
 openSheet(`${shead(id ? 'Item' : 'Add to a list')}<form data-form="item" autocomplete="off">
<label class="field"><span>Item</span><input type="text" name="title" value="${esc(i.title)}" maxlength="120" required></label>
<label class="field"><span>Amount or note</span><input type="text" name="qty" value="${esc(i.qty || '')}" maxlength="60" placeholder="2 bags, the big one…"></label>
<div class="two"><label class="field"><span>List</span>${sel('list', lists().map(x => [x.id, x.title]), i.list)}</label>${isGroceryList(l) || !id ? `<label class="field"><span>Aisle</span>${sel('section', [['', 'Guess for me'], ...SECTIONS.map(s => [s, s])], i.section || '')}</label>` : ''}</div>
<div class="btns"><button type="submit" class="btn primary">${id ? 'Save' : 'Add'}</button>${id ? '<button type="button" class="btn" data-act="item-to-task">Make it a task</button>' : ''}${delBtn(id)}</div></form>`);
}
function sheetList(id) {
 const l = id ? R.get(id) : { title: '', kind: '' };
 U.sheet = { kind: 'list', id };
 openSheet(`${shead(id ? 'List settings' : 'New list')}<form data-form="list" autocomplete="off"><label class="field"><span>Name</span><input type="text" name="title" value="${esc(l.title)}" maxlength="40" required placeholder="Groceries, Costco, Home Depot…"></label>
<label class="field"><span>Kind</span>${sel('kind', [['', 'Regular list'], ['grocery', 'Grocery store, sorted by aisle']], l.kind || (isGroceryList(l) && id ? 'grocery' : ''))}</label>
<div class="btns"><button type="submit" class="btn primary">Save</button>${id ? '<button type="button" class="btn danger" data-act="del-list">Delete list</button>' : ''}</div></form>`);
}
function sheetRoutine(id, o = {}) {
 const r = id ? R.get(id) : { title: o.title || '', every: o.every || 3, unit: o.unit || 'months', next: today(), who: [], area: o.area || '', notes: '', links: [] };
 U.sheet = { kind: 'routine', id };
 openSheet(`${shead(id ? 'House job' : 'New house job')}<form data-form="routine" autocomplete="off">
<label class="field"><span>Job</span><input type="text" name="title" value="${esc(r.title)}" maxlength="100" required placeholder="Replace HVAC filter"></label>
<div class="two"><label class="field"><span>Every</span><input type="number" name="every" min="1" max="99" value="${esc(r.every)}" required></label><label class="field"><span>&nbsp;</span>${sel('unit', [['days', 'days'], ['weeks', 'weeks'], ['months', 'months'], ['years', 'years']], r.unit)}</label></div>
<div class="two"><label class="field"><span>Next due</span><input type="date" name="next" value="${esc(r.next || '')}" required></label><label class="field"><span>Room or area</span><input type="text" name="area" value="${esc(r.area || '')}" maxlength="40" placeholder="Kitchen, outside…"></label></div>
${whoPick(r.who)}
${linkField(linksOf(r))}
${notesField(r.notes, 'Notes, sizes, how-to')}
<div class="btns"><button type="submit" class="btn primary">Save</button>${id ? `<button type="button" class="btn" data-act="routine-done" data-id="${id}" data-close="1">Done today</button>` : ''}${delBtn(id)}</div>
${(r.history || []).length ? `<h2>History</h2><ul class="rows">${r.history.slice().reverse().map(h => `<li>${shape(h.by, 18)}<div class="rb">${esc(shortDate(h.d))}<small>${esc(pName(h.by))}</small></div></li>`).join('')}</ul>` : ''}</form>`);
}
function sheetBill(id, preset) {
 const b = id ? R.get(id) : { title: preset || '', amount: 0, due: '', repeat: 'monthly', autopay: false, who: [], notes: '', links: [] };
 U.sheet = { kind: 'bill', id };
 openSheet(`${shead(id ? 'Bill' : 'New bill')}<form data-form="bill" autocomplete="off">
<label class="field"><span>Bill</span><input type="text" name="title" value="${esc(b.title)}" maxlength="80" required></label>
<div class="two"><label class="field"><span>Amount</span><input type="text" name="amount" inputmode="decimal" value="${b.amount ? esc((b.amount / 100).toFixed(2)) : ''}" placeholder="0.00"></label><label class="field"><span>Next due</span><input type="date" name="due" value="${esc(b.due || '')}" required></label></div>
<div class="two"><label class="field"><span>Repeats</span>${sel('repeat', Object.entries(BILLREP), b.repeat || '')}</label><label class="field"><span>Paid how</span>${sel('autopay', [['', 'We pay it'], ['1', 'Autopay']], b.autopay ? '1' : '')}</label></div>
${whoPick(b.who)}
${linkField(linksOf(b))}
${notesField(b.notes)}
<div class="btns"><button type="submit" class="btn primary">Save</button>${id && !b.paidFor ? `<button type="button" class="btn" data-act="bill-paid" data-id="${id}" data-close="1">Mark paid</button>` : ''}${delBtn(id)}</div>
${(b.history || []).length ? `<h2>Payments</h2><ul class="rows">${b.history.slice().reverse().map(h => `<li>${shape(h.by, 18)}<div class="rb">${esc(shortDate(h.d))}<small>${esc(pName(h.by))}</small></div><span class="amt">${money(h.amt)}</span></li>`).join('')}</ul>` : ''}</form>`);
}
function sheetProject(id) {
 const p = id ? R.get(id) : { title: '', status: 'Planning', area: '', start: '', due: '', budget: 0, who: [], links: [] };
 U.sheet = { kind: 'project', id };
 openSheet(`${shead(id ? 'Project details' : 'New project')}<form data-form="project" autocomplete="off">
<label class="field"><span>Project</span><input type="text" name="title" value="${esc(p.title)}" maxlength="100" required placeholder="Renovate guest bath"></label>
<div class="two"><label class="field"><span>Status</span>${sel('status', PSTATUS.map(s => [s, s]), p.status || 'Planning')}</label><label class="field"><span>Room or area</span><input type="text" name="area" value="${esc(p.area || '')}" maxlength="40"></label></div>
<div class="two"><label class="field"><span>Start</span><input type="date" name="start" value="${esc(p.start || '')}"></label><label class="field"><span>Finish by</span><input type="date" name="due" value="${esc(p.due || '')}"></label></div>
<label class="field"><span>Budget</span><input type="text" name="budget" inputmode="decimal" value="${p.budget ? esc((p.budget / 100).toFixed(0)) : ''}" placeholder="$"></label>
${whoPick(p.who)}
${id ? '' : linkField([])}
<div class="btns"><button type="submit" class="btn primary">Save</button>${delBtn(id)}</div></form>`);
}
function sheetTrip(id) {
 const t = id ? R.get(id) : { title: '', start: '', end: '', where: '', who: [], links: [] };
 U.sheet = { kind: 'trip', id };
 openSheet(`${shead(id ? 'Trip details' : 'New trip')}<form data-form="trip" autocomplete="off">
<label class="field"><span>Trip</span><input type="text" name="title" value="${esc(t.title)}" maxlength="100" required></label>
<div class="two"><label class="field"><span>Leave</span><input type="date" name="start" value="${esc(t.start || '')}"></label><label class="field"><span>Back</span><input type="date" name="end" value="${esc(t.end || '')}"></label></div>
<label class="field"><span>Where</span><input type="text" name="where" value="${esc(t.where || '')}" maxlength="100"></label>
${whoPick(t.who)}
<div class="btns"><button type="submit" class="btn primary">Save</button>${delBtn(id)}</div></form>`);
}

/* ================= link picker ================= */
let pickCb = null;
function openPicker(exclude, cb) {
 pickCb = cb; U.pickQ = ''; U.pickT = '';
 $('picker-in').innerHTML = `<div class="shead"><h1 id="picker-title" tabindex="-1" style="font-size:24px">Link to…</h1><button type="button" class="round" data-act="pick-close" aria-label="Close">${icon('x', 20)}</button></div><div class="inline"><label class="vh" for="pickq">Search</label><input type="text" id="pickq" placeholder="Search tasks, events, goals, pages…" autocomplete="off"></div><div class="seg" role="group" aria-label="Type" id="pickt"></div><div id="picklist" data-ex="${esc(exclude.join(','))}"></div>`;
 $('picker').classList.add('on'); drawPicker(); setTimeout(() => $('pickq').focus(), 40);
}
function drawPicker() {
 const ex = new Set(($('picklist').dataset.ex || '').split(','));
 const q = ($('pickq').value || '').toLowerCase(), tf = U.pickT;
 const types = LINKABLE.filter(k => of(k).length);
 $('pickt').innerHTML = `<button type="button" data-act="pick-type" data-id="" aria-pressed="${!tf}">All</button>` + types.map(k => `<button type="button" data-act="pick-type" data-id="${k}" aria-pressed="${tf === k}">${tName(k)}s</button>`).join('');
 const rs = [...R.values()].filter(r => LINKABLE.includes(r.type) && !ex.has(r.id) && (!tf || r.type === tf) && (!q || String(r.title || '').toLowerCase().includes(q))).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 40);
 $('picklist').innerHTML = rs.length ? rs.map(r => `<button type="button" class="pick ${tCls(r)}" data-act="pick-one" data-id="${r.id}"><span class="ic">${icon(tIcon(r.type))}</span><span><b>${esc(r.title || 'Untitled')}</b><small>${esc(tName(r.type))} · ${esc(subOf(r))}</small></span></button>`).join('') : '<p class="empty" style="margin-top:12px">Nothing matches.</p>';
}
const closePicker = () => { $('picker').classList.remove('on'); pickCb = null; };

/* ================= calendar import / export ================= */
function parseIcs(text) {
 const lines = String(text).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/), out = []; let cur = null;
 const un = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
 for (const raw of lines) {
  const line = raw.trim();
  if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
  if (line === 'END:VEVENT') { if (cur && cur.title && cur.date) out.push(cur); cur = null; continue; }
  if (!cur) continue;
  const i = line.indexOf(':'); if (i < 0) continue;
  const key = line.slice(0, i).split(';')[0].toUpperCase(), val = line.slice(i + 1);
  if (key === 'SUMMARY') cur.title = un(val).slice(0, 140);
  else if (key === 'LOCATION') cur.where = un(val).slice(0, 120);
  else if (key === 'UID') cur.uid = val.slice(0, 200);
  else if (key === 'RRULE') { const f = /FREQ=(\w+)/.exec(val), n = /INTERVAL=(\d+)/.exec(val); const fr = f && f[1]; cur.repeat = fr === 'WEEKLY' ? (n && n[1] === '2' ? 'biweekly' : 'weekly') : fr === 'MONTHLY' ? 'monthly' : fr === 'YEARLY' ? 'yearly' : ''; const u = /UNTIL=(\d{8})/.exec(val); if (u) cur.until = `${u[1].slice(0, 4)}-${u[1].slice(4, 6)}-${u[1].slice(6, 8)}`; }
  else if (key === 'DTSTART' || key === 'DTEND') {
   const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z)?)?/.exec(val); if (!m) continue;
   let d = `${m[1]}-${m[2]}-${m[3]}`, tm = '';
   if (m[4]) { if (m[6]) { const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])); d = ymd(dt); tm = pad(dt.getHours()) + ':' + pad(dt.getMinutes()); } else tm = m[4] + ':' + m[5]; }
   if (key === 'DTSTART') { cur.date = d; cur.start = tm; } else cur.end = tm;
  }
 }
 return out;
}
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
function sheetImport() {
 U.sheet = { kind: 'import' }; U.imp = null;
 openSheet(`${shead('Import a calendar')}<p class="lede" style="margin-top:6px">Export an .ics file from Google Calendar, Outlook or Apple Calendar and choose it here. Events from the last month onward come in, and importing the same file again updates them instead of doubling up.</p>
<label class="btn primary wide filebtn">${icon('ul', 18)} Choose .ics file<input type="file" accept=".ics,text/calendar" data-ics="1"></label>
<div id="impprev"></div>`);
}
function drawImport() {
 const p = U.imp; if (!p) return;
 $('impprev').innerHTML = `<form data-form="import"><p class="note"><b>${p.events.length}</b> events found in ${esc(p.name)}${p.skipped ? ` (${p.skipped} older ones skipped)` : ''}.</p>${whoPick([])}<label class="field"><span>Label</span><input type="text" name="source" value="${esc(p.name.replace(/\.ics$/i, ''))}" maxlength="40"></label><div class="btns"><button type="submit" class="btn primary"${p.events.length ? '' : ' disabled'}>Import ${p.events.length} events</button></div></form>`;
}
function sheetExport() {
 U.sheet = { kind: 'export' };
 const o = HOME.exportOpts || { tasks: true, bills: true, routines: true, goals: true, habits: true, daily: false, ev: '30' };
 const cb = (k, l) => `<label><input type="checkbox" name="${k}"${o[k] ? ' checked' : ''}> ${l}</label>`;
 openSheet(`${shead('Export to your calendar')}<p class="lede" style="margin-top:6px">Creates one .ics file. Open it on your phone or computer to add everything to Google, Apple or Outlook Calendar, with reminders, so your phone does the nudging.</p>
<form data-form="export"><div class="checks">${cb('tasks', 'Tasks with due dates (9am reminder)')}${cb('bills', 'Bills (reminder the day before)')}${cb('routines', 'House jobs (9am reminder)')}${cb('goals', 'Goal deadlines')}${cb('habits', 'Weekly and monthly habits')}${cb('daily', 'Daily habits too')}</div>
<label class="field"><span>Default reminder for events</span>${sel('ev', [['none', 'No reminder'], ['10', '10 min before'], ['30', '30 min before'], ['60', '1 hour before']], o.ev)}</label>
<div class="btns"><button type="submit" class="btn primary">${icon('dl', 18)} Download calendar file</button></div>
<p class="note">Re-export after big changes. Importing the new file updates the same events instead of adding copies in most calendar apps.</p></form>`);
}
function buildIcs(o) {
 const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Eavesfold Home//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:' + (HOME.name || 'Our home')];
 const ie = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
 const dt = (d, t) => d.replace(/-/g, '') + (t ? 'T' + t.replace(':', '') + '00' : '');
 const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '').slice(0, 15) + 'Z';
 const RR = { weekly: 'FREQ=WEEKLY', biweekly: 'FREQ=WEEKLY;INTERVAL=2', monthly: 'FREQ=MONTHLY', yearly: 'FREQ=YEARLY', quarterly: 'FREQ=MONTHLY;INTERVAL=3', Daily: 'FREQ=DAILY', Weekly: 'FREQ=WEEKLY', Biweekly: 'FREQ=WEEKLY;INTERVAL=2', Monthly: 'FREQ=MONTHLY', Quarterly: 'FREQ=MONTHLY;INTERVAL=3' };
 const alarm = (trig, title) => ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + ie(title), 'TRIGGER' + trig, 'END:VALARM'];
 const allDay = (uidv, date, title, desc, trig, rrule) => { L.push('BEGIN:VEVENT', 'UID:' + uidv + '@eavesfold', 'DTSTAMP:' + stamp, 'SUMMARY:' + ie(title), 'DTSTART;VALUE=DATE:' + dt(date), 'DTEND;VALUE=DATE:' + dt(addDays(date, 1)), 'TRANSP:TRANSPARENT'); if (rrule) L.push('RRULE:' + rrule); if (desc) L.push('DESCRIPTION:' + ie(desc)); if (trig) L.push(...alarm(trig, title)); L.push('END:VEVENT'); };
 for (const e of of('event')) {
  L.push('BEGIN:VEVENT', 'UID:' + e.id + '@eavesfold', 'DTSTAMP:' + stamp, 'SUMMARY:' + ie(e.title));
  if (e.start) L.push('DTSTART:' + dt(e.date, e.start), 'DTEND:' + dt(e.date, e.end && e.end > e.start ? e.end : addMin(e.start, 60))); else L.push('DTSTART;VALUE=DATE:' + dt(e.date), 'DTEND;VALUE=DATE:' + dt(addDays(e.date, 1)));
  if (e.repeat && RR[e.repeat]) L.push('RRULE:' + RR[e.repeat] + (e.until ? ';UNTIL=' + dt(e.until) : ''));
  if (e.where) L.push('LOCATION:' + ie(e.where));
  L.push('DESCRIPTION:' + ie([whoText(e.who), related(e).map(r => tName(r.type) + ': ' + r.title).join('\n'), e.notes].filter(Boolean).join('\n')));
  const a = e.alert === 'none' ? null : e.alert !== '' && e.alert != null ? e.alert : e.start ? o.ev : null;
  if (a && a !== 'none') L.push(...alarm(':-PT' + (+a) + 'M', e.title));
  L.push('END:VEVENT');
 }
 if (o.tasks) for (const k of openTasks()) if (k.due) allDay(k.id, k.due, 'To do: ' + k.title, whoText(k.who) + (k.project && R.get(k.project) ? '\nProject: ' + R.get(k.project).title : ''), ';RELATED=START:PT9H');
 if (o.bills) for (const b of bills()) if (!b.paidFor && b.due) allDay(b.id, b.due, 'Pay ' + b.title + (b.amount ? ' ' + money(b.amount) : '') + (b.autopay ? ' (autopay)' : ''), '', ';RELATED=START:-PT15H', b.repeat && RR[b.repeat] ? RR[b.repeat] : '');
 if (o.routines) for (const r of routines()) if (r.next) allDay(r.id, r.next, r.title, 'Every ' + r.every + ' ' + r.unit + (r.area ? ' · ' + r.area : ''), ';RELATED=START:PT9H');
 for (const g of goals()) {
  if (g.status === 'Done') continue;
  if (g.cadence) { if (!o.habits || (g.cadence === 'Daily' && !o.daily)) continue; const s = g.start && g.start > today() ? g.start : today(); allDay(g.id + '-r', s, '↻ ' + g.title, g.category + ' · ' + whoText(g.who), '', RR[g.cadence] + (g.due ? ';UNTIL=' + dt(g.due) : '')); }
  else if (o.goals && g.due) allDay(g.id, g.due, 'Goal: ' + g.title, [g.category, whoText(g.who), g.target].filter(Boolean).join(' · '), ';RELATED=START:-PT15H');
 }
 for (const tr of trips()) if (tr.start) { L.push('BEGIN:VEVENT', 'UID:' + tr.id + '@eavesfold', 'DTSTAMP:' + stamp, 'SUMMARY:' + ie('Trip: ' + tr.title), 'DTSTART;VALUE=DATE:' + dt(tr.start), 'DTEND;VALUE=DATE:' + dt(addDays(tr.end || tr.start, 1)), 'END:VEVENT'); }
 L.push('END:VCALENDAR');
 return L.map(l => { if (l.length <= 74) return l; const parts = []; for (let i = 0; i < l.length; i += 73) parts.push((i ? ' ' : '') + l.slice(i, i + 73)); return parts.join('\r\n'); }).join('\r\n');
}
const addMin = (t, n) => { const [h, m] = t.split(':').map(Number); const x = Math.min(23 * 60 + 59, h * 60 + m + n); return pad(Math.floor(x / 60)) + ':' + pad(x % 60); };
async function saveFile(name, text, type) {
 try { const d = window.claude && claude.use ? await claude.use('downloads') : null; if (!d) throw 0; await d.save({ filename: name, data: new Blob([text], { type }) }); toast('Saved ' + name); }
 catch (e) { try { await navigator.clipboard.writeText(text); toast('Downloads aren’t available here, so it was copied instead.'); } catch (e2) { toast('Couldn’t save or copy the file in this view.'); } }
}
function sheetFolder(id) {
 const f = id ? (HOME.folders || []).find(x => x.id === id) : null;
 U.sheet = { kind: 'folder', id: id || null };
 openSheet(`${shead(f ? 'Edit folder' : 'New folder')}<form data-form="folder" data-id="${esc(id || '')}" autocomplete="off"><label class="field"><span>Name</span><input type="text" name="name" value="${esc(f ? f.name : '')}" maxlength="40" required placeholder="Recipes, House, Ideas…"></label>
<div class="btns"><button type="submit" class="btn primary">${f ? 'Save' : 'Add folder'}</button>${f ? `<button type="button" class="btn danger" data-act="folder-del" data-id="${esc(f.id)}">Delete folder</button>` : ''}</div>${f ? '<p class="note">Deleting a folder keeps its notes: they move to Notes.</p>' : ''}</form>`);
}
/* Import a file: the app's own backup ({home, items}), the server's export ({docs}),
   or an import file made elsewhere ({eavesfold: 'import', home: {folders}, items}).
   Only adds: an id that's already here is skipped, so the same file can be imported twice. */
function readImportFile(text) {
 let j; try { j = JSON.parse(text); } catch (e) { return { error: 'That isn’t a JSON file.' }; }
 let items = [], home = null;
 if (Array.isArray(j.items)) { items = j.items; home = j.home || null; }
 else if (j.docs && typeof j.docs === 'object') { for (const [k, v] of Object.entries(j.docs)) { if (k.startsWith('items/') && v && v.type) items.push({ ...v, id: k.slice(6) }); else if (k === 'home/settings') home = v; } }
 else return { error: 'This file doesn’t look like an Eavesfold backup or import file.' };
 items = items.filter(r => r && typeof r === 'object' && r.id && TYPE[r.type]);
 return { items, home };
}
function sheetImportFile(name, text) {
 const r = readImportFile(text);
 if (r.error) { toast(r.error); return; }
 const fresh = r.items.filter(x => !R.has(x.id));
 // A list that's already here still gets the file's "Buy again" suggestions.
 const recents = r.items.filter(x => x.type === 'list' && R.has(x.id) && Array.isArray(x.recent)).map(x => ({ id: x.id, add: x.recent.filter(t => !(R.get(x.id).recent || []).some(y => String(y).toLowerCase() === String(t).toLowerCase())) })).filter(x => x.add.length);
 const newFolders = ((r.home && r.home.folders) || []).filter(f => f && f.id && f.name && !(HOME.folders || []).some(x => x.id === f.id));
 const counts = {}; for (const x of fresh) counts[x.type] = (counts[x.type] || 0) + 1;
 const plural = (t, n) => { const w = TYPE[t][0].toLowerCase(); return n + ' ' + (n === 1 ? w : w === 'house job' ? 'house jobs' : w === 'dinner' ? 'meals' : w.endsWith('y') ? w.slice(0, -1) + 'ies' : w + 's'); };
 U.impFile = { name, items: fresh, folders: newFolders, recents };
 U.sheet = { kind: 'import-file' };
 openSheet(`${shead('Import ' + esc(name))}${fresh.length || newFolders.length || recents.length ? `<p>This adds:</p><ul style="margin:6px 0 0;padding-left:20px;line-height:1.7">${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<li>${esc(plural(t, n))}</li>`).join('')}${newFolders.length ? `<li>${newFolders.length} page ${newFolders.length === 1 ? 'folder' : 'folders'}</li>` : ''}${recents.length ? `<li>${recents.reduce((n, x) => n + x.add.length, 0)} “Buy again” suggestions</li>` : ''}</ul>${r.items.length > fresh.length ? `<p class="note">${r.items.length - fresh.length} already here, so they’re skipped.</p>` : ''}<div class="btns"><button type="button" class="btn primary" data-act="import-file-go">Import</button></div>` : `<p>Everything in this file is already here. Nothing to add.</p>`}`);
}
function doImportFile() {
 const p = U.impFile; if (!p) return;
 if (p.folders.length) { const h = JSON.parse(JSON.stringify(HOME)); h.folders = [...(h.folders || []), ...p.folders]; saveHome(h, false); }
 for (const x of p.recents || []) { const l = R.get(x.id); if (l) patch(l.id, { recent: [...(l.recent || []), ...x.add].slice(-60) }, false); }
 let n = 0; for (const x of p.items) { if (R.has(x.id)) continue; const { by, updatedAt, ...rest } = x; put(rest, false); n++; }
 logAct('imported', { id: 'home', type: 'home', title: n + ' things from ' + p.name });
 U.impFile = null; closeSheet(); toast('Imported ' + n + (n === 1 ? ' thing' : ' things'));
}
