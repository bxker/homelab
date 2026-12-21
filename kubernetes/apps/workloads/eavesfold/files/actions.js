'use strict';
/* ================= routing ================= */
function route() {
 const h = decodeURIComponent(location.hash.slice(1)); const [v, id] = h.split('-p-');
 U.view = VIEWS.includes(v) ? v : 'today'; U.detail = ['projects', 'trips', 'pages'].includes(U.view) && id ? id : null;
 render(true);
}
window.addEventListener('hashchange', route);
const go = (v, id) => { const h = '#' + v + (id ? '-p-' + id : ''); if (location.hash === h) route(); else location.hash = h; };
function openRec(id) {
 const r = R.get(id); if (!r) { toast('That was deleted.'); return; }
 closePicker();
 if (r.type === 'page') { closeSheet(); go('pages', id); }
 else if (r.type === 'project') { closeSheet(); go('projects', id); }
 else if (r.type === 'trip') { closeSheet(); go('trips', id); }
 else if (r.type === 'pack') { closeSheet(); go('trips', r.trip); }
 else if (r.type === 'list') { closeSheet(); U.listId = id; go('lists'); }
 else ({ task: sheetTask, event: sheetEvent, goal: sheetGoal, meal: sheetMeal, item: sheetItem, routine: sheetRoutine, bill: sheetBill, recipe: sheetRecipe }[r.type] || (() => {}))(id);
}

/* ================= helpers ================= */
function addLinks(owner, ids) {
 if (owner === '__form') { const v = $('flinks-v'); const cur = v.value.split(',').filter(Boolean); ids.forEach(i => { if (!cur.includes(i)) cur.push(i); }); v.value = cur.join(','); $('flinks').innerHTML = formChips(cur); return; }
 const r = R.get(owner); if (!r) return; const cur = linksOf(r); ids.forEach(i => { if (!cur.includes(i)) cur.push(i); });
 patch(owner, { links: cur }, 'edited', 'Linked ' + ids.map(i => (R.get(i) || {}).title).join(', '));
}
function finishTask(id) {
 const k = R.get(id); if (!k) return;
 if (k.done) { patch(id, { done: false, doneAt: 0, doneBy: '' }, 'reopened'); return; }
 patch(id, { done: true, doneAt: Date.now(), doneBy: me() }, 'completed');
 toast('Done: ' + k.title, () => patch(id, { done: false, doneAt: 0, doneBy: '' }, 'reopened'));
}
function routineDone(id) {
 const r = R.get(id); if (!r) return; const prev = { next: r.next, lastDone: r.lastDone, lastBy: r.lastBy, history: r.history };
 const next = stepDate(today(), +r.every || 1, r.unit || 'months');
 patch(id, { next, lastDone: today(), lastBy: me(), history: [...(r.history || []), { d: today(), by: me() }].slice(-12) }, 'done', 'Next ' + shortDate(next));
 toast(`Done. Next ${r.title.toLowerCase()} is ${shortDate(next)}`, () => patch(id, prev, 'reopened'));
}
function billPaid(id) {
 const b = R.get(id); if (!b) return; const prev = { due: b.due, paidFor: b.paidFor, history: b.history };
 const hist = [...(b.history || []), { d: today(), amt: +b.amount || 0, by: me() }].slice(-24);
 const nx = b.repeat ? billNext(b.due || today(), b.repeat) : '';
 patch(id, nx ? { due: nx, history: hist } : { paidFor: true, history: hist }, 'paid', money(b.amount) + (nx ? ' · next due ' + shortDate(nx) : ''));
 toast(`Paid ${b.title}${nx ? '. Next due ' + shortDate(nx) : ''}`, () => patch(id, prev, 'reopened'));
}
function shopWeek(base) {
 const groc = groceryList(); if (!groc) { toast('Make a list first.'); return; }
 const ms = of('meal').filter(m => m.date >= base && m.date < addDays(base, 7) && !m.shopped);
 const have = new Set(itemsOf(groc.id).filter(i => !i.done).map(i => i.title.toLowerCase())); let n = 0, o = Date.now();
 for (const m of ms) { for (const raw of String(m.ingredients || '').split(/\n|,/)) { const t = raw.trim(); if (!t || have.has(t.toLowerCase())) continue; have.add(t.toLowerCase()); put({ id: uid('it'), type: 'item', list: groc.id, title: t, done: false, order: o++, qty: 'for ' + m.title, section: guessSection(t) }, false); n++; } patch(m.id, { shopped: true }, false); }
 if (n) logAct('added', { id: groc.id, type: 'list', title: groc.title }, n + ' ingredients from the meal plan');
 toast(n ? `Added ${n} ${n === 1 ? 'item' : 'items'} to ${groc.title}` : 'Everything was already on the list.');
}
async function shrink(f) {
 try { const bmp = await createImageBitmap(f); const sc = Math.min(1, 1800 / Math.max(bmp.width, bmp.height)); if (sc === 1 && f.size < 2e6 && /^image\/(jpeg|png|webp|gif)$/.test(f.type)) return f; const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return await new Promise(r => c.toBlob(b => r(b || f), 'image/jpeg', .85)); } catch (e) { return f; }
}
const csvCell = v => { v = Array.isArray(v) ? v.map(x => person(x) ? pName(x) : x).join(' & ') : String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };

/* ================= actions ================= */
function act(a, el) {
 const id = el.dataset.id;
 switch (a) {
  case 'nav': closeSheet(); go(el.dataset.v); break;
  case 'who': U.who = id; saveUi(); render(); break;
  case 'close': closeSheet(); break;
  case 'open-rec': openRec(id); break;
  case 'edit-rec': { const r = R.get(id); if (r) ({ project: sheetProject, trip: sheetTrip }[r.type] || (() => {}))(id); break; }
  case 'claim': claim(id); logAct('claimed', { id: 'home', type: 'home', title: pName(id) }); toast('Hi ' + pName(id) + '! Your changes are now credited to you.'); if (window.EF_PUSH) EF_PUSH.refresh(); break;
  case 'push-on': EF_PUSH.on(); break;
  case 'push-off': EF_PUSH.off(); break;
  case 'push-test': EF_PUSH.test(); break;
  case 'push-pref': EF_PUSH.pref(id); break;
  case 'push-refresh': EF_PUSH.refresh(); break;
  /* capture */
  case 'cap-kind': { U.cap.kind = id; const inp = el.closest('form').querySelector('input'); capPreview(inp); inp.focus(); break; }
  /* calendar */
  case 'cal-day': U.calDay = id; U.calMonth = id.slice(0, 8) + '01'; if (U.view !== 'calendar') { U.calMode = 'month'; go('calendar'); } else render(); break;
  case 'cal-month': { const m = U.calMonth || (U.calDay || today()).slice(0, 8) + '01'; U.calMonth = addMonths(m, +id); render(); break; }
  case 'cal-week': U.calDay = addDays(U.calDay || today(), +id); render(); break;
  case 'cal-mode': U.calMode = id; saveUi(); render(); break;
  case 'new-event': closeSheet(); sheetEvent(null, { date: id }); break;
  case 'export': closeSheet(); sheetExport(); break;
  case 'import-ics': closeSheet(); sheetImport(); break;
  case 'import-file-go': doImportFile(); break;
  /* tasks */
  case 'new-task': closeSheet(); sheetTask(null, { project: U.view === 'projects' && U.detail ? U.detail : '' }); break;
  case 'task-tick': finishTask(id); if (el.dataset.close) closeSheet(); break;
  case 'task-snooze': { const k = R.get(id); if (k) { const d = addDays(today(), +el.dataset.n); patch(id, { due: d }, 'snoozed', 'to ' + shortDate(d)); toast('Moved to ' + dayLabel(d), () => patch(id, { due: k.due }, 'snoozed')); } break; }
  case 'task-proj': U.taskProject = id; render(); break;
  /* lists */
  case 'open-list': U.listId = id; saveUi(); closeSheet(); if (U.view !== 'lists') go('lists'); else render(); break;
  case 'new-list': closeSheet(); sheetList(null); break;
  case 'list-menu': sheetList(id); break;
  case 'quick-item': closeSheet(); sheetItem(null, U.listId); break;
  case 'item-tick': { const r = R.get(id); if (!r) break; patch(id, { done: !r.done, doneBy: !r.done ? me() : '' }, r.done ? 'reopened' : 'got'); if (!r.done) { const l = R.get(r.list); if (l) { const rec = [r.title, ...(l.recent || []).filter(t => t.toLowerCase() !== r.title.toLowerCase())].slice(0, 24); patch(l.id, { recent: rec }, false); } } break; }
  case 'item-del': { const r = del(id); if (r) toast('Removed ' + r.title, () => put(r, 'restored')); break; }
  case 'again': { const l = R.get(U.listId); if (l) put({ id: uid('it'), type: 'item', list: l.id, title: id, done: false, order: Date.now(), qty: '', section: guessSection(id) }, 'added'); break; }
  case 'clear-got': { const gone = itemsOf(id).filter(i => i.done); gone.forEach(i => del(i.id, true)); logAct('deleted', { id, type: 'list', title: (R.get(id) || {}).title }, `Cleared ${gone.length} items`); toast(`Cleared ${gone.length} ${gone.length === 1 ? 'item' : 'items'}`, () => gone.forEach(g => put(g, false))); break; }
  case 'item-to-task': { const s = U.sheet; const r = s && R.get(s.id); if (!r) break; put({ id: uid('tk'), type: 'task', title: r.title, due: '', who: [me()], done: false, links: [], notes: r.qty || '' }, 'added', 'from a list'); del(r.id, true); closeSheet(); toast('Moved to Tasks'); break; }
  /* house */
  case 'new-routine': closeSheet(); sheetRoutine(null); break;
  case 'routine-done': routineDone(id); if (el.dataset.close) closeSheet(); break;
  case 'routine-snooze': { const r = R.get(id); if (r) { const d = addDays(today(), 7); patch(id, { next: d }, 'snoozed', 'to ' + shortDate(d)); toast('Pushed to ' + shortDate(d), () => patch(id, { next: r.next }, 'snoozed')); } break; }
  case 'routines-suggest': { const t = today(); SUGGESTED_ROUTINES.forEach(([title, every, unit, area], i) => put({ id: uid('rt'), type: 'routine', title, every, unit, area, next: addDays(t, 1 + i * 3), who: [], notes: '', links: [] }, false)); logAct('added', { id: 'house', type: 'routine', title: SUGGESTED_ROUTINES.length + ' house jobs' }); toast('Added ' + SUGGESTED_ROUTINES.length + ' house jobs'); break; }
  case 'house-book': { const p = put({ id: uid('pg'), type: 'page', kind: 'housebook', title: 'House book', icon: 'home', pinned: true, body: HOUSE_BOOK, links: [] }, 'added'); go('pages', p.id); break; }
  /* bills */
  case 'new-bill': closeSheet(); sheetBill(null, id || ''); break;
  case 'bill-paid': billPaid(id); if (el.dataset.close) closeSheet(); break;
  /* projects */
  case 'new-project': closeSheet(); sheetProject(null); break;
  case 'projects-from-goals': { const gs = goals().filter(g => g.category === 'Home' && !g.cadence && !projects().some(p => (p.links || []).includes(g.id))); gs.forEach(g => put({ id: uid('pj'), type: 'project', title: g.title, status: g.status === 'Done' ? 'Done' : 'Planning', area: '', start: g.start || '', due: g.due || '', budget: 0, who: g.who || [], links: [g.id], expenses: [], quotes: [], photos: [], notes: g.notes || '' }, false)); logAct('added', { id: 'projects', type: 'project', title: gs.length + ' projects from Home goals' }); toast('Created ' + gs.length + ' projects'); break; }
  case 'quote-pick': { const p = R.get(id); if (!p) break; const qs = (p.quotes || []).map(q => ({ ...q, chosen: q.id === el.dataset.q ? !q.chosen : false })); const c = qs.find(q => q.chosen); patch(id, { quotes: qs }, 'edited', c ? 'Chose ' + c.who + ' ' + money(c.amt) : 'Unchose quote'); break; }
  case 'quote-del': { const p = R.get(id); if (p) patch(id, { quotes: (p.quotes || []).filter(q => q.id !== el.dataset.q) }, 'edited', 'Removed a quote'); break; }
  case 'exp-del': { const p = R.get(id); if (p) { const e = (p.expenses || []).find(x => x.id === el.dataset.q); patch(id, { expenses: (p.expenses || []).filter(x => x.id !== el.dataset.q) }, 'edited', e ? 'Removed ' + e.label + ' ' + money(e.amt) : ''); } break; }
  case 'photo-del': { const p = R.get(id); if (p) patch(id, { photos: (p.photos || []).filter(x => x !== el.dataset.q) }, 'edited', 'Removed a photo'); break; }
  case 'del-detail': { const r = del(id); const v = U.view; go(v); if (r) toast('Deleted ' + (r.title || ''), () => put(r, 'restored')); break; }
  /* goals */
  case 'gview': U.gview = id; saveUi(); if (U.view !== 'goals') go('goals'); else render(); break;
  case 'tq': { const [y, q] = id.split('-').map(Number); U.tq = { y, q }; render(); break; }
  case 'sort': U.sort = [id, U.sort[0] === id ? -U.sort[1] : 1]; saveUi(); render(); break;
  case 'new-goal': closeSheet(); sheetGoal(null); break;
  case 'goal-done': { const g = R.get(id); if (!g) break; const was = { status: g.status, progress: g.progress }; const done = g.status !== 'Done'; patch(id, done ? { status: 'Done', progress: 100 } : { status: 'In progress', progress: Number(g.progress) === 100 ? 0 : g.progress }, done ? 'completed' : 'reopened'); toast(done ? 'Done: ' + g.title : 'Back in progress', () => patch(id, was, 'reopened')); break; }
  case 'habit': { const g = R.get(id); if (!g) break; const k = periodKey(g.cadence, today()); const log = { ...(g.log || {}) }; const on = !log[k]; if (on) log[k] = me() || true; else delete log[k]; patch(id, { log, status: g.status === 'Planned' || g.status === 'Backlog' ? 'In progress' : g.status }, on ? 'checked in' : 'reopened'); break; }
  case 'goal-to-task': { const g = R.get(U.sheet && U.sheet.id); if (!g) break; closeSheet(); sheetTask(null, { title: '', links: [g.id] }); break; }
  /* meals */
  case 'meal-tab': U.mealTab = id; render(); break;
  case 'new-meal': closeSheet(); sheetMeal(null, today()); break;
  case 'edit-meal': sheetMeal(null, el.dataset.day); break;
  case 'meal-week': U.mealWeek = addDays(U.mealWeek || startOfWeek(today()), +id); render(); break;
  case 'go-meals-week': U.mealWeek = id; U.mealTab = 'week'; go('meals'); break;
  case 'meals-shop': shopWeek(U.mealWeek || startOfWeek(today())); break;
  case 'meals-shop-week': shopWeek(id); break;
  case 'meal-idea': { const [t, ing] = IDEAS[+id]; const d = freeNight(); if (!d) { toast('Every night this week is planned.'); break; } put({ id: uid('meal'), type: 'meal', title: t, date: d, cook: '', ingredients: ing }, 'planned'); toast(`${t} planned for ${dayLabel(d)}`); break; }
  case 'plan-recipe': { const r = R.get(id); const d = freeNight(); if (!r || !d) { toast('Every night this week is planned.'); break; } put({ id: uid('meal'), type: 'meal', title: r.title, date: d, cook: '', ingredients: r.ingredients || '', recipe: r.id }, 'planned'); patch(r.id, { made: (+r.made || 0) + 1 }, false); toast(`${r.title} planned for ${dayLabel(d)}`); break; }
  case 'recipe-plan': { const r = R.get(id); const d = $('rplan').value || today(); if (!r) break; put({ id: uid('meal'), type: 'meal', title: r.title, date: d, cook: '', ingredients: r.ingredients || '', recipe: r.id }, 'planned'); patch(r.id, { made: (+r.made || 0) + 1 }, false); closeSheet(); toast(`${r.title} planned for ${dayLabel(d)}`); break; }
  case 'new-recipe': closeSheet(); sheetRecipe(null); break;
  case 'meal-to-recipe': { const f = el.closest('form'); const t = f.title.value.trim(); if (!t) break; const r = put({ id: uid('rc'), type: 'recipe', title: t, ingredients: f.ingredients.value, steps: '', tags: '' }, 'added'); const rsel = f.recipe; toast('Saved to recipes'); el.remove(); if (rsel) { rsel.insertAdjacentHTML('beforeend', `<option value="${r.id}" selected>${esc(t)}</option>`); } else f.insertAdjacentHTML('afterbegin', `<input type="hidden" name="recipe" value="${r.id}">`); break; }
  /* trips */
  case 'new-trip': closeSheet(); sheetTrip(null); break;
  case 'trips-from-goals': { const gs = goals().filter(g => g.category === 'Travel' && !g.cadence && !trips().some(t => (t.links || []).includes(g.id))); gs.forEach(g => put({ id: uid('tr'), type: 'trip', title: g.title.replace(/^Mexico trip: |^Europe trip: /, m => m.replace(' trip: ', ': ')), start: '', end: '', where: '', who: g.who || [], links: [g.id], notes: g.notes || '' }, false)); logAct('added', { id: 'trips', type: 'trip', title: gs.length + ' trips from travel goals' }); toast('Created ' + gs.length + ' trips'); break; }
  case 'trip-plan': { const tr = R.get(id); closeSheet(); sheetEvent(null, { date: tr && tr.start || today(), links: [id] }); break; }
  case 'pack-tick': { const p = R.get(id); if (p) patch(id, { done: !p.done, doneBy: !p.done ? me() : '' }, p.done ? 'reopened' : 'done'); break; }
  case 'pack-del': { const r = del(id); if (r) toast('Removed ' + r.title, () => put(r, 'restored')); break; }
  case 'pack-who': { const p = R.get(id); if (!p) break; const ids = HOME.people.map(x => x.id); const cur = whoList(p.who); const opts = [[], ...ids.map(x => [x])]; const i = opts.findIndex(o => o.length ? cur.length === 1 && cur[0] === o[0] : isEveryone(p.who)); patch(id, { who: opts[(i + 1) % opts.length] }, false); break; }
  case 'pack-basics': { PACK_BASICS.forEach((t, i) => put({ id: uid('pk'), type: 'pack', trip: id, title: t, done: false, who: [], order: Date.now() + i }, false)); logAct('added', R.get(id), 'Packing basics'); break; }
  /* pages */
  case 'new-page': { closeSheet(); const fo = U.pfolder && U.pfolder !== 'all' && U.pfolder !== 'none' && folders().some(f => f.id === U.pfolder) ? U.pfolder : ''; const p = put({ id: uid('pg'), type: 'page', title: '', body: '', icon: 'page', folder: fo, createdAt: Date.now(), links: [] }, 'added'); go('pages', p.id); setTimeout(() => { const t = $('ptitle'); if (t) t.focus(); }, 50); break; }
  case 'pfolder': U.pfolder = id; U.ptag = null; saveUi(); render(); break;
  case 'ptag': U.ptag = U.ptag === id ? null : id; render(); break;
  case 'ptag-open': U.ptag = id; U.pfolder = 'all'; U.pq = ''; go('pages'); break;
  case 'pview': U.pview = id; saveUi(); render(); break;
  case 'psort': U.psort = U.psort === 'title' ? 'edited' : 'title'; render(); break;
  case 'folder-new': case 'folder-edit': sheetFolder(a === 'folder-edit' ? id : null); break;
  case 'folder-del': { const f = (HOME.folders || []).find(x => x.id === id); if (!f) break; const inIt = pages().filter(p => p.folder === id); const h = JSON.parse(JSON.stringify(HOME)); h.folders = h.folders.filter(x => x.id !== id); inIt.forEach(p => patch(p.id, { folder: '' }, false)); saveHome(h, 'edited'); U.pfolder = 'all'; saveUi(); closeSheet(); toast(`Deleted “${f.name}”` + (inIt.length ? `. Its ${inIt.length} ${inIt.length === 1 ? 'note is' : 'notes are'} in Notes now.` : ''), () => { const h2 = JSON.parse(JSON.stringify(HOME)); h2.folders = [...(h2.folders || []), f]; inIt.forEach(p => patch(p.id, { folder: id }, false)); saveHome(h2); }); break; }
  case 'page-icon': patch(id, { icon: el.dataset.q }, false); break;
  case 'page-pin': { const p = R.get(id); if (p) patch(id, { pinned: !p.pinned }, 'edited', p.pinned ? 'Unpinned' : 'Pinned'); break; }
  /* links */
  case 'pick-link': { const owner = id; const ex = owner === '__form' ? [($('flinks-v') || {}).value || '', U.sheet && U.sheet.id].join(',').split(',') : [owner, ...linksOf(R.get(owner) || {})]; openPicker(ex.filter(Boolean), pid => addLinks(owner, [pid])); break; }
  case 'pick-close': closePicker(); break;
  case 'pick-type': U.pickT = id; drawPicker(); break;
  case 'pick-one': { const cb = pickCb; closePicker(); if (cb) cb(id); break; }
  case 'unlink': { const box = el.closest('[data-linkbox]'); const owner = box && box.dataset.linkbox; if (owner === '__form') { const v = $('flinks-v'); const cur = v.value.split(',').filter(x => x && x !== id); v.value = cur.join(','); $('flinks').innerHTML = formChips(cur); } else if (owner) { const r = R.get(owner); if (r) patch(owner, { links: linksOf(r).filter(x => x !== id) }, 'edited', 'Unlinked ' + ((R.get(id) || {}).title || '')); } break; }
  /* sheet common */
  case 'toggle-who': { el.setAttribute('aria-pressed', el.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); const box = el.closest('.field'); box.querySelector('input[type=hidden]').value = [...box.querySelectorAll('[data-act=toggle-who][aria-pressed=true]')].map(b => b.dataset.id).join(','); break; }
  case 'del-rec': { const s = U.sheet; if (!s || !s.id) break; const r = del(s.id); closeSheet(); if (r) toast('Deleted ' + (r.title || 'item'), () => put(r, 'restored')); break; }
  case 'del-list': { const s = U.sheet; const l = R.get(s.id); if (!l) break; const its = itemsOf(l.id); its.forEach(i => del(i.id, true)); del(l.id); closeSheet(); U.listId = null; toast('Deleted ' + l.title, () => { put(l, 'restored'); its.forEach(i => put(i, false)); }); break; }
  /* reset */
  case 'reset-step': U.resetStep = Math.max(0, Math.min(RESET_STEPS.length - 1, (U.resetStep || 0) + +id)); render(true); window.scrollTo(0, 0); break;
  case 'reset-done': { const h = JSON.parse(JSON.stringify(HOME)); h.lastReset = today(); saveHome(h, 'done'); U.resetStep = RESET_STEPS.length - 1; render(true); break; }
  /* activity */
  case 'act-who': U.actWho = id; render(); break;
  case 'theme': setTheme(id); render(); break;
  case 'theme-cycle': { const order = ['auto', 'light', 'dark']; setTheme(order[(order.indexOf(THEME) + 1) % 3]); render(); toast(THEME === 'auto' ? 'Theme matches your device' : THEME_LABEL[THEME] + ' mode'); break; }
  case 'restore': { const e = allLog().find(x => x.id === id && String(x.t) === el.dataset.t && x.snap); if (e) { put({ ...e.snap, id: e.id }, 'restored'); toast('Restored ' + e.title); } break; }
  /* family */
  case 'pcolor': { const h = JSON.parse(JSON.stringify(HOME)); h.people[+el.dataset.i].c = +el.dataset.c; saveHome(h); break; }
  case 'add-person': { const h = JSON.parse(JSON.stringify(HOME)); if (h.people.length >= 6) break; h.people.push({ id: uid('p'), name: 'New person', c: h.people.length % 5 }); saveHome(h, 'edited'); break; }
  case 'backup-json': saveFile('eavesfold-backup-' + today() + '.json', JSON.stringify({ exportedAt: new Date().toISOString(), home: HOME, items: [...R.values()] }, null, 1), 'application/json'); break;
  case 'backup-csv': { const cols = { task: ['title', 'due', 'time', 'who', 'done', 'project', 'notes'], goal: ['title', 'category', 'priority', 'who', 'status', 'start', 'due', 'cadence', 'target', 'progress', 'notes'], bill: ['title', 'amount', 'due', 'repeat', 'autopay', 'who', 'notes'] }[id]; const rows = of(id).map(r => cols.map(c => csvCell(c === 'amount' ? (r.amount || 0) / 100 : c === 'project' ? (R.get(r.project) || {}).title : r[c])).join(',')); saveFile(`eavesfold-${id}s-${today()}.csv`, [cols.join(','), ...rows].join('\r\n'), 'text/csv'); break; }
 }
}
function freeNight() { const base = U.mealWeek || startOfWeek(today()); return Array.from({ length: 7 }, (_, i) => addDays(base, i)).filter(d => d >= today() || base > today()).find(d => !of('meal').some(m => m.date === d)); }

document.addEventListener('click', e => {
 const el = e.target.closest('[data-act]'); if (!el || el.tagName === 'FORM') return;
 e.preventDefault(); act(el.dataset.act, el);
});
$('fab').onclick = sheetQuick;
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('picker').classList.contains('on')) closePicker(); else if ($('sheet').classList.contains('on')) closeSheet(); } });
document.addEventListener('input', e => {
 if (e.target && e.target.dataset && e.target.dataset.input === 'import-file') { const file = e.target.files && e.target.files[0]; e.target.value = ''; if (file) file.text().then(t => sheetImportFile(file.name, t)).catch(() => toast('Couldn’t read that file.')); return; }
 const t = e.target;
 if (t.id && t.id.startsWith('cap-')) { if (!t.value.trim()) U.cap.kind = null; capPreview(t); }
 else if (t.id === 'pickq') drawPicker();
 else if (t.dataset && t.dataset.input === 'pq') { U.pq = t.value; render(); }
 else if (t.dataset && t.dataset.input === 'pfolder-move') { const fo = t.value; const p = R.get(t.dataset.id); if (p && (p.folder || '') !== fo) { patch(p.id, { folder: fo }, false); toast(fo ? 'Moved to ' + ((HOME.folders || []).find(x => x.id === fo) || {}).name : 'Moved to Notes'); } }
 else if (t.name === 'progress' && $('pout')) $('pout').textContent = t.value + '%';
});
document.addEventListener('change', async e => {
 const t = e.target;
 if (t.dataset.change === 'proj-status') { patch(t.dataset.id, { status: t.value }, 'moved', 'to ' + t.value); return; }
 if (t.dataset.change === 'meal-recipe') { const r = R.get(t.value); const f = t.form; if (r) { f.title.value = r.title; f.ingredients.value = r.ingredients || ''; } return; }
 if (t.dataset.ics) {
  const f = t.files[0]; if (!f) return; const text = await f.text(); const cut = addDays(today(), -31);
  const all = parseIcs(text); const events = all.filter(x => (x.repeat ? (x.until || '9999') >= cut : x.date >= cut)).slice(0, 800);
  U.imp = { name: f.name, events, skipped: all.length - events.length }; drawImport(); return;
 }
 if (t.dataset.upload) {
  const pid = t.dataset.upload, files = [...t.files].slice(0, 10); t.value = '';
  if (!ASSETS) { toast('Adding photos needs edit access to this app.'); return; }
  let added = [];
  for (const [i, f] of files.entries()) { toast(`Uploading photo ${i + 1} of ${files.length}…`); try { const b = await shrink(f); const ty = /^image\/(jpeg|png|webp|gif)$/.test(b.type) ? b.type : 'image/jpeg'; const r = await ASSETS.upload(b, { type: ty }); added.push(r.id); } catch (err) { toast('Couldn’t upload: ' + (err && err.message || 'unknown error')); break; } }
  if (added.length) { const p = R.get(pid); if (p) patch(pid, { photos: [...(p.photos || []), ...added] }, 'edited', 'Added ' + added.length + ' photo' + (added.length > 1 ? 's' : '')); toast('Photos added'); }
 }
});
document.addEventListener('submit', e => {
 const f = e.target, kind = f.dataset.form; if (!kind) return; e.preventDefault();
 const v = n => (f[n] && f[n].value != null ? String(f[n].value).trim() : '');
 const s = U.sheet || {};
 const base = (pre, extra) => s.id ? R.get(s.id) : { id: uid(pre), ...extra };
 switch (kind) {
  case 'capture': doCapture(f.querySelector('input')); return;
  case 'add-item': { const t = v('t'); if (!t || !U.listId) return; put({ id: uid('it'), type: 'item', list: U.listId, title: t, done: false, order: Date.now(), qty: '', section: guessSection(t) }, 'added'); const inp = $('newitem'); if (inp) { inp.value = ''; inp.focus(); } return; }
  case 'task-inline': { const p = parseCapture(v('t'), true); if (!p.title) return; put({ id: uid('tk'), type: 'task', title: p.title, due: p.date, time: p.time, who: U.who === 'all' ? [me()] : [U.who], project: U.taskProject || '', done: false, links: [], notes: '' }, 'added'); $('newtask').value = ''; $('newtask').focus(); return; }
  case 'proj-task': { const p = parseCapture(v('t'), true); if (!p.title) return; put({ id: uid('tk'), type: 'task', title: p.title, due: p.date, time: p.time, who: [me()], project: f.dataset.id, done: false, links: [], notes: '' }, 'added'); $('ptask').value = ''; $('ptask').focus(); return; }
  case 'quote': { const p = R.get(f.dataset.id); if (!p || !v('who')) return; patch(p.id, { quotes: [...(p.quotes || []), { id: uid('q'), who: v('who'), amt: parseMoney(v('amt')), note: v('note'), chosen: false }] }, 'edited', 'Quote from ' + v('who') + ' ' + money(parseMoney(v('amt')))); return; }
  case 'expense': { const p = R.get(f.dataset.id); if (!p || !v('label')) return; patch(p.id, { expenses: [...(p.expenses || []), { id: uid('x'), label: v('label'), amt: parseMoney(v('amt')), date: today(), by: me() }] }, 'edited', 'Spent ' + money(parseMoney(v('amt'))) + ' on ' + v('label')); return; }
  case 'pack': { const t = v('t'); if (!t) return; put({ id: uid('pk'), type: 'pack', trip: f.dataset.id, title: t, done: false, who: [], order: Date.now() }, false); $('packin').value = ''; $('packin').focus(); return; }
  case 'folder': { const name = v('name').slice(0, 40); if (!name) return; const h = JSON.parse(JSON.stringify(HOME)); h.folders = h.folders || []; const ex = f.dataset.id && h.folders.find(x => x.id === f.dataset.id); if (ex) ex.name = name; else { const nf = { id: uid('fd'), name }; h.folders.push(nf); U.pfolder = nf.id; U.ptag = null; saveUi(); } saveHome(h, 'edited'); closeSheet(); toast(ex ? 'Renamed' : 'Folder added'); return; }
  case 'page-title': { patch(f.dataset.id, { title: v('title') || 'Untitled' }, 'edited'); f.querySelector('input').blur(); return; }
  case 'event': { if (!v('title') || !v('date')) return; const st = v('start'), en = v('end'); if (st && en && en < st) { const er = $('ferr'); er.hidden = false; er.textContent = 'The end time is before the start time.'; return; } put({ ...base('ev', { type: 'event' }), title: v('title'), date: v('date'), start: st, end: en, who: readWho(f), repeat: v('repeat'), alert: v('alert'), where: v('where'), notes: readNotes(), links: readLinks(f) }); U.calDay = v('date'); closeSheet(); toast(s.id ? 'Saved' : 'Added to ' + dayLabel(v('date'))); return; }
  case 'task': { if (!v('title')) return; put({ done: false, ...base('tk', { type: 'task' }), title: v('title'), due: v('due') || (v('time') ? today() : ''), time: v('time'), who: readWho(f), project: v('project'), notes: readNotes(), links: readLinks(f) }); closeSheet(); toast(s.id ? 'Saved' : 'Task added'); return; }
  case 'goal': { if (!v('title')) return; const b = base('g', { type: 'goal', log: {} }); let st = v('start'), du = v('due'); if (st && du && st > du) [st, du] = [du, st]; const status = v('status'); const prog = f.progress ? +f.progress.value : b.progress || 0; U.lastArea = v('category'); put({ ...b, title: v('title'), category: v('category'), status, who: readWho(f), cadence: v('cadence'), priority: v('priority'), start: st, due: du, target: v('target'), notes: readNotes(), links: readLinks(f), progress: status === 'Done' ? 100 : prog }, s.id && b.status !== status && status === 'Done' ? 'completed' : undefined); closeSheet(); toast(s.id ? 'Saved' : 'Goal added'); return; }
  case 'meal': { if (!v('title')) return; const b = base('meal', { type: 'meal' }); const ing = f.ingredients.value; put({ ...b, title: v('title'), date: v('date'), cook: v('cook'), ingredients: ing, recipe: f.recipe ? f.recipe.value : (b.recipe || ''), shopped: b.ingredients === ing ? !!b.shopped : false }, s.id ? 'edited' : 'planned'); closeSheet(); return; }
  case 'recipe': { if (!v('title')) return; put({ ...base('rc', { type: 'recipe' }), title: v('title'), ingredients: f.ingredients.value, steps: readNotes(), tags: v('tags') }); closeSheet(); return; }
  case 'item': { if (!v('title')) return; put({ ...base('it', { type: 'item', done: false, order: Date.now() }), title: v('title'), qty: v('qty'), list: v('list'), section: v('section') || guessSection(v('title')) }); U.listId = v('list'); closeSheet(); if (!s.id) toast('Added to ' + (R.get(v('list')) || {}).title); return; }
  case 'list': { if (!v('title')) return; const b = base('ls', { type: 'list', order: Date.now() }); put({ ...b, title: v('title'), kind: v('kind') }); U.listId = b.id; closeSheet(); if (U.view !== 'lists') go('lists'); return; }
  case 'routine': { if (!v('title')) return; put({ ...base('rt', { type: 'routine' }), title: v('title'), every: Math.max(1, +v('every') || 1), unit: v('unit'), next: v('next'), area: v('area'), who: readWho(f), notes: readNotes(), links: readLinks(f) }); closeSheet(); toast(s.id ? 'Saved' : 'House job added'); return; }
  case 'bill': { if (!v('title')) return; const b = base('bl', { type: 'bill' }); put({ ...b, title: v('title'), amount: parseMoney(v('amount')), due: v('due'), repeat: v('repeat'), autopay: v('autopay') === '1', paidFor: b.paidFor && b.due === v('due'), who: readWho(f), notes: readNotes(), links: readLinks(f) }); closeSheet(); toast(s.id ? 'Saved' : 'Bill added'); return; }
  case 'project': { if (!v('title')) return; const b = base('pj', { type: 'project', expenses: [], quotes: [], photos: [], notes: '', links: readLinks(f) }); const r = put({ ...b, title: v('title'), status: v('status'), area: v('area'), start: v('start'), due: v('due'), budget: parseMoney(v('budget')), who: readWho(f) }); closeSheet(); if (!s.id) go('projects', r.id); return; }
  case 'trip': { if (!v('title')) return; let st = v('start'), en = v('end'); if (st && en && en < st) [st, en] = [en, st]; const b = base('tr', { type: 'trip', links: [], notes: '' }); const r = put({ ...b, title: v('title'), start: st, end: en || st, where: v('where'), who: readWho(f) }); closeSheet(); if (!s.id) go('trips', r.id); return; }
  case 'import': { const p = U.imp; if (!p) return; const who = readWho(f), src = v('source') || 'Imported'; let n = 0; for (const x of p.events) { const id = 'ics_' + hash((x.uid || x.title + x.date) + '|' + src); const prev = R.get(id); put({ ...(prev || {}), id, type: 'event', title: x.title, date: x.date, start: x.start || '', end: x.end || '', repeat: x.repeat || '', until: x.until || '', where: x.where || '', who: prev ? prev.who : who, notes: prev ? prev.notes : '', links: prev ? prev.links : [], source: src }, false); n++; } logAct('imported', { id: 'cal', type: 'event', title: src }, n + ' events'); closeSheet(); toast('Imported ' + n + ' events from ' + src); return; }
  case 'export': { const o = { tasks: f.tasks.checked, bills: f.bills.checked, routines: f.routines.checked, goals: f.goals.checked, habits: f.habits.checked, daily: f.daily.checked, ev: v('ev') }; const h = JSON.parse(JSON.stringify(HOME)); h.exportOpts = o; if (JSON.stringify(HOME.exportOpts) !== JSON.stringify(o)) saveHome(h); saveFile('eavesfold-home.ics', buildIcs(o), 'text/calendar'); return; }
  case 'family': { const h = JSON.parse(JSON.stringify(HOME)); h.name = v('home') || 'Our home'; h.people.forEach((p, i) => { const n = v('n' + i); if (n) p.name = n; }); saveHome(h, 'edited'); toast('Saved'); return; }
 }
});
/* drag goals between board columns (mouse) */
document.addEventListener('dragstart', e => { const c = e.target.closest && e.target.closest('[data-drag]'); if (c) { e.dataTransfer.setData('text/plain', c.dataset.drag); e.dataTransfer.effectAllowed = 'move'; } });
document.addEventListener('dragover', e => { const col = e.target.closest && e.target.closest('[data-drop]'); if (col) { e.preventDefault(); document.querySelectorAll('.bcol.hot').forEach(x => x !== col && x.classList.remove('hot')); col.classList.add('hot'); } });
document.addEventListener('dragleave', e => { const col = e.target.closest && e.target.closest('[data-drop]'); if (col && !col.contains(e.relatedTarget)) col.classList.remove('hot'); });
document.addEventListener('drop', e => { const col = e.target.closest && e.target.closest('[data-drop]'); if (!col) return; e.preventDefault(); col.classList.remove('hot'); const id = e.dataTransfer.getData('text/plain'); const g = R.get(id); if (g && g.status !== col.dataset.drop) { const was = g.status; patch(id, { status: col.dataset.drop, progress: col.dataset.drop === 'Done' ? 100 : g.progress }, col.dataset.drop === 'Done' ? 'completed' : 'moved', 'to ' + col.dataset.drop); toast(`Moved to ${col.dataset.drop}`, () => patch(id, { status: was }, 'moved')); } });
$('toast-undo').onclick = () => { if (undoFn) undoFn(); undoFn = null; $('toast').classList.remove('show'); };

route();
connect();
