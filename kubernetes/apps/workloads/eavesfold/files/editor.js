'use strict';
/* ================= rich text: stored as simple markdown, edited as formatted text ================= */
function mdInline(s) {
 const links = [];
 let t = String(s).replace(/\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]{1,500})\)/g, (m, txt, url) => { links.push([txt, url]); return '\u0000' + (links.length - 1) + '\u0000'; });
 t = esc(t)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/~~(.+?)~~/g, '<s>$1</s>')
  .replace(/(^|[\s(])_(\S(?:.*?\S)?)_(?=[\s).,!?:;]|$)/g, '$1<i>$2</i>');
 return t.replace(/\u0000(\d+)\u0000/g, (m, i) => { const [txt, url] = links[+i]; return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt)}</a>`; });
}
function mdToHtml(md) {
 const lines = String(md || '').replace(/\r/g, '').split('\n'), out = [];
 let list = null;
 const close = () => { if (list) { out.push(list === 'ol' ? '</ol>' : '</ul>'); list = null; } };
 const open = k => { if (list !== k) { close(); out.push(k === 'cl' ? '<ul class="cl">' : k === 'ol' ? '<ol>' : '<ul>'); list = k; } };
 for (const ln of lines) {
  let m;
  if ((m = /^\s*[-*] \[( |x|X)\] ?(.*)$/.exec(ln))) { open('cl'); out.push(`<li data-c="${m[1] === ' ' ? 0 : 1}">${mdInline(m[2]) || '<br>'}</li>`); continue; }
  if ((m = /^\s*[-*] (.*)$/.exec(ln))) { open('ul'); out.push(`<li>${mdInline(m[1]) || '<br>'}</li>`); continue; }
  if ((m = /^\s*\d+[.)] (.*)$/.exec(ln))) { open('ol'); out.push(`<li>${mdInline(m[1]) || '<br>'}</li>`); continue; }
  close();
  if ((m = /^#{1,6} (.*)$/.exec(ln))) out.push(`<h3>${mdInline(m[1])}</h3>`);
  else if ((m = /^> ?(.*)$/.exec(ln))) out.push(`<blockquote>${mdInline(m[1])}</blockquote>`);
  else if (/^\s*(---|\*\*\*)\s*$/.test(ln)) out.push('<hr>');
  else if (ln.trim()) out.push(`<p>${mdInline(ln)}</p>`);
 }
 close();
 return out.join('').replace(/<\/blockquote><blockquote>/g, '<br>');
}
const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'S', 'STRIKE', 'DEL', 'A', 'SPAN', 'FONT', 'U', 'CODE', 'MARK', 'SMALL', 'SUB', 'SUP']);
function edInline(node) {
 let s = '';
 for (const c of node.childNodes) {
  if (c.nodeType === 3) { s += c.data.replace(/\u00a0/g, ' '); continue; }
  if (c.nodeType !== 1) continue;
  const tg = c.tagName, inner = edInline(c);
  if (tg === 'BR') s += '\n';
  else if (tg === 'UL' || tg === 'OL') continue;
  else if (!inner.trim()) s += inner;
  else if (['B', 'STRONG', 'I', 'EM', 'S', 'STRIKE', 'DEL'].includes(tg)) { const mk = tg === 'B' || tg === 'STRONG' ? '**' : tg === 'I' || tg === 'EM' ? '_' : '~~'; const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner); s += m[1] + mk + m[2] + mk + m[3]; }
  else if (tg === 'A') { const h = c.getAttribute('href') || ''; s += /^https?:\/\//i.test(h) ? `[${inner}](${h})` : inner; }
  else s += inner;
 }
 return s;
}
function edToMd(root) {
 const out = []; let run = '';
 const flush = () => { if (run.trim()) run.split('\n').forEach(l => out.push(l.trim() ? l : '')); run = ''; };
 const listItems = (ul, prefix) => { for (const li of ul.children) { if (li.tagName !== 'LI') continue; out.push(prefix(li) + edInline(li).replace(/\n+/g, ' ').trim()); for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') walkList(sub); } };
 const walkList = ul => { const cl = ul.classList.contains('cl'); listItems(ul, cl ? li => `- [${li.dataset.c === '1' ? 'x' : ' '}] ` : ul.tagName === 'OL' ? () => '1. ' : () => '- '); };
 const walk = node => {
  for (const c of node.childNodes) {
   if (c.nodeType === 3) { run += c.data.replace(/\u00a0/g, ' '); continue; }
   if (c.nodeType !== 1) continue;
   const tg = c.tagName;
   if (INLINE.has(tg)) { run += edInline({ childNodes: [c] }); continue; }
   if (tg === 'BR') { flush(); continue; }
   flush();
   if (/^H[1-6]$/.test(tg)) { const t = edInline(c).replace(/\n+/g, ' ').trim(); if (t) out.push('# ' + t); }
   else if (tg === 'UL' || tg === 'OL') walkList(c);
   else if (tg === 'BLOCKQUOTE' && ![...c.children].some(x => !INLINE.has(x.tagName) && x.tagName !== 'BR')) edInline(c).split('\n').forEach(l => { if (l.trim()) out.push('> ' + l.trim()); });
   else if (tg === 'BLOCKQUOTE') walk(c);
   else if (tg === 'HR') out.push('---');
   else if ([...c.children].some(x => !INLINE.has(x.tagName) && x.tagName !== 'BR')) walk(c);
   else { const t = edInline(c); if (t.trim()) t.split('\n').forEach(l => out.push(l)); else out.push(''); }
  }
  flush();
 };
 walk(root);
 return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
const RTE_SAVE = new Map();
function rte(key, md, opts = {}) {
 const b = (cmd, label, aria) => `<button type="button" data-cmd="${cmd}" aria-label="${aria}" title="${aria}">${label}</button>`;
 return `<div class="rte${opts.big ? ' big' : ''}" data-rte="${esc(key)}">
<div class="tb" role="toolbar" aria-label="Formatting">${b('bold', 'B', 'Bold')}${b('italic', '<i style="font-family:Georgia,serif">I</i>', 'Italic')}${b('strikeThrough', '<s>S</s>', 'Strikethrough')}<span class="sep"></span>${b('h', 'H', 'Heading')}${b('ul', icon('list'), 'Bullet list')}${b('cl', icon('task'), 'Checklist')}${b('ol', '1.', 'Numbered list')}${b('q', '❝', 'Quote')}${b('link', icon('link'), 'Link')}${b('hr', '—', 'Divider')}</div>
<div class="lkbar"><label class="vh" for="lk-${esc(key)}">Link address</label><input type="text" id="lk-${esc(key)}" placeholder="https://…" inputmode="url"><button type="button" class="btn sm primary" data-cmd="addlink">Add</button></div>
<div class="ed" id="ed-${esc(key)}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(opts.label || 'Notes')}" data-ph="${esc(opts.ph || 'Write anything. Type “- ” for a list, “[] ” for a checklist, “# ” for a heading.')}">${mdToHtml(md)}</div></div>`;
}
let rteRange = null;
const edOf = el => el.closest('.rte').querySelector('.ed');
const inEd = (ed, n) => n && (n === ed || ed.contains(n));
function edBlock(ed) { const s = getSelection(); if (!s.rangeCount) return null; let n = s.anchorNode; while (n && n.parentNode !== ed) n = n.parentNode; return n; }
function closestIn(ed, sel) { const s = getSelection(); let n = s.anchorNode; n = n && n.nodeType === 3 ? n.parentNode : n; const el = n && n.closest ? n.closest(sel) : null; return el && ed.contains(el) ? el : null; }
function edCmd(cmd, btn) {
 const ed = edOf(btn); ed.focus();
 const ex = (c, v) => document.execCommand(c, false, v);
 try { ex('defaultParagraphSeparator', 'p'); } catch (e) {}
 if (['bold', 'italic', 'strikeThrough'].includes(cmd)) ex(cmd);
 else if (cmd === 'h') ex('formatBlock', closestIn(ed, 'h3') ? 'p' : 'h3');
 else if (cmd === 'q') ex('formatBlock', closestIn(ed, 'blockquote') ? 'p' : 'blockquote');
 else if (cmd === 'ol') ex('insertOrderedList');
 else if (cmd === 'hr') ex('insertHorizontalRule');
 else if (cmd === 'ul') { const u = closestIn(ed, 'ul'); if (u && u.classList.contains('cl')) { u.classList.remove('cl'); [...u.children].forEach(li => li.removeAttribute('data-c')); } else ex('insertUnorderedList'); }
 else if (cmd === 'cl') { let u = closestIn(ed, 'ul'); if (u && u.classList.contains('cl')) ex('insertUnorderedList'); else { if (!u) { ex('insertUnorderedList'); u = closestIn(ed, 'ul'); } if (u) { u.classList.add('cl'); [...u.children].forEach(li => { if (!li.dataset.c) li.dataset.c = '0'; }); } } }
 else if (cmd === 'link') { const s = getSelection(); rteRange = s.rangeCount && inEd(ed, s.anchorNode) ? s.getRangeAt(0).cloneRange() : null; const bar = btn.closest('.rte').querySelector('.lkbar'); bar.classList.add('on'); const inp = bar.querySelector('input'); inp.value = ''; inp.focus(); return; }
 else if (cmd === 'addlink') {
  const bar = btn.closest('.lkbar'), inp = bar.querySelector('input'); let url = inp.value.trim(); bar.classList.remove('on');
  if (!url) { ed.focus(); return; }
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
  ed.focus(); const s = getSelection(); if (rteRange) { s.removeAllRanges(); s.addRange(rteRange); }
  if (s.isCollapsed) ex('insertHTML', `<a href="${esc(url)}">${esc(url.replace(/^https?:\/\//, ''))}</a>&nbsp;`); else ex('createLink', url);
 }
 edChanged(ed);
}
function edChanged(ed) {
 const fn = RTE_SAVE.get(ed.id); if (!fn) return;
 clearTimeout(ed._t); ed._t = setTimeout(() => fn(edToMd(ed)), 900);
}
function edFlush(ed) { const fn = RTE_SAVE.get(ed.id); if (fn && ed._t) { clearTimeout(ed._t); ed._t = null; fn(edToMd(ed)); } }
document.addEventListener('mousedown', e => { const b = e.target.closest('.rte .tb button'); if (b) e.preventDefault(); });
document.addEventListener('click', e => {
 const b = e.target.closest('.rte [data-cmd]'); if (b) { e.preventDefault(); e.stopPropagation(); edCmd(b.dataset.cmd, b); return; }
 const li = e.target.closest('ul.cl > li');
 if (li && e.target === li) { const r = li.getBoundingClientRect(); if (e.clientX - r.left < 32) { li.dataset.c = li.dataset.c === '1' ? '0' : '1'; const ed = li.closest('.ed'); if (ed) edChanged(ed); else if (li.closest('[data-md-id]')) toggleMdLine(li); } }
}, true);
document.addEventListener('keydown', e => {
 const ed = e.target.closest && e.target.closest('.ed'); 
 if (e.target.closest && e.target.closest('.lkbar') && e.key === 'Enter') { e.preventDefault(); edCmd('addlink', e.target.closest('.lkbar').querySelector('[data-cmd]')); return; }
 if (!ed) return;
 if ((e.metaKey || e.ctrlKey) && /^[bik]$/i.test(e.key)) { e.preventDefault(); const k = e.key.toLowerCase(); edCmd(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'link', ed.closest('.rte').querySelector('.tb button')); return; }
 if (e.key === 'Enter' && !e.shiftKey) setTimeout(() => { const li = closestIn(ed, 'ul.cl > li'); if (li) li.dataset.c = '0'; const h = closestIn(ed, 'h3'); if (h && !h.textContent.trim()) document.execCommand('formatBlock', false, 'p'); }, 0);
});
document.addEventListener('input', e => {
 const ed = e.target.closest && e.target.closest('.ed'); if (!ed) return;
 if (e.inputType === 'insertText' && e.data === ' ') {
  const s = getSelection(); const blk = edBlock(ed);
  if (blk && s.rangeCount) {
   const r = document.createRange(); r.setStart(blk, 0); r.setEnd(s.anchorNode, s.anchorOffset);
   const before = r.toString().replace(/\u00a0/g, ' ');
   const rules = [['- ', 'ul'], ['* ', 'ul'], ['[] ', 'cl'], ['[ ] ', 'cl'], ['# ', 'h'], ['## ', 'h'], ['> ', 'q'], ['1. ', 'ol']];
   const hit = rules.find(([p]) => before === p);
   if (hit && !closestIn(ed, 'li')) { for (let i = 0; i < hit[0].length; i++) document.execCommand('delete'); edCmd(hit[1], ed.closest('.rte').querySelector('.tb button')); return; }
  }
 }
 edChanged(ed);
});
document.addEventListener('paste', e => { const ed = e.target.closest && e.target.closest('.ed'); if (!ed) return; e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
document.addEventListener('focusout', e => { const ed = e.target.closest && e.target.closest('.ed'); if (ed) { edFlush(ed); setTimeout(() => { if (pendingRender && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#app .ed'))) render(); }, 0); } });
function toggleMdLine(li) {
 const host = li.closest('[data-md-id]'); const rec = R.get(host.dataset.mdId); if (!rec) return;
 const f = host.dataset.mdField || 'notes'; const idx = [...host.querySelectorAll('ul.cl > li')].indexOf(li);
 let n = -1; const lines = String(rec[f] || '').split('\n').map(l => /^\s*[-*] \[( |x|X)\]/.test(l) && ++n === idx ? l.replace(/\[( |x|X)\]/, m => m === '[ ]' ? '[x]' : '[ ]') : l);
 patch(rec.id, { [f]: lines.join('\n') }, 'edited');
}
const mdView = (rec, field) => rec[field] ? `<div class="rendered notes-view" data-md-id="${rec.id}" data-md-field="${field}" dir="auto">${mdToHtml(rec[field])}</div>` : '';
