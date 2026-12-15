'use strict';
/* 매장 엑셀 가격표: 각 매장이 올린 목록을 그 기기 브라우저(IndexedDB)에만 보관하고
   검색·선택해 출력 목록에 넣는다. 사진 인식과 품번 입력에서도 이 목록으로 빈칸을 채운다. */
(() => {
const $ = id => document.getElementById(id);
let DATA = [], HAY = [], STYLE_IX = new Map(), CODE_IX = new Map();

const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return isFinite(n) ? Math.round(n) : 0; };
const codeKey = v => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');
const styleKey = v => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/* ---------- 엑셀 읽기 ---------- */
// 머리글 이름이 조금 달라도 찾을 수 있게 열 이름 후보를 둔다 (띄어쓰기·대소문자 무시)
const HEAD = {
  code: ['상품코드', '코드', '제품코드'],
  style: ['스타일', '스타일번호', '스타일코드', '품번', 'STYLE', 'STYLENO', '모델번호'],
  name: ['상품', '상품명', '제품명', '모델명'],
  brand: ['브랜드', 'BRAND'],
  line: ['브랜드라인', '라인'],
  color: ['컬러', '색상', 'COLOR', '컬러명'],
  size: ['사이즈', 'SIZE', '사이즈범위'],
  reg: ['정상가', '소비자가', '최초판매가', '정가', 'TAG가'],
  sale: ['판매가', '행사가', '할인가', '세일가', '현판매가'],
};
const clean = s => String(s ?? '').replace(/\s/g, '').toUpperCase();
function headerRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = (rows[i] || []).map(clean);
    const has = k => HEAD[k].some(n => r.includes(n.toUpperCase()));
    if ((has('code') || has('style')) && (has('sale') || has('reg'))) return i;
  }
  return -1;
}
async function parse(file) {
  if (typeof XLSX === 'undefined') throw new Error('엑셀 읽기 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', dense: true, cellStyles: false, cellHTML: false, cellFormula: false, cellText: false, cellDates: false });
  let rows = null, hi = -1;
  for (const nm of wb.SheetNames) {
    const ws = wb.Sheets[nm];
    // 사내 시스템 엑셀은 시트 범위가 실제보다 작게 적혀 있어 다시 계산한다
    let maxR = 0, maxC = 25;
    if (Array.isArray(ws)) { maxR = ws.length - 1; ws.forEach(r => { if (r && r.length - 1 > maxC) maxC = r.length - 1; }); }
    else Object.keys(ws).forEach(k => { if (k[0] === '!') return; const a = XLSX.utils.decode_cell(k); if (a.r > maxR) maxR = a.r; if (a.c > maxC) maxC = a.c; });
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: maxR, c: maxC } });
    const r = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false });
    const h = headerRow(r);
    if (h >= 0) { rows = r; hi = h; break; }
  }
  if (!rows) throw new Error('「상품코드」 또는 「스타일」 열과 「판매가」 또는 「정상가」 열이 있는 머리글 줄을 찾지 못했습니다.');
  const H = rows[hi].map(clean);
  const col = k => H.findIndex(h => HEAD[k].some(n => h === n.toUpperCase()));
  const C = Object.fromEntries(Object.keys(HEAD).map(k => [k, col(k)]));
  const cell = (r, k) => C[k] >= 0 ? String(r[C[k]] ?? '').trim() : '';
  let date = '', store = '';
  rows.slice(0, hi).forEach(r => {
    const s = (r || []).join(' ');
    const d = s.match(/기준일자?\s*:\s*([\d-]+)/); if (d) date = d[1];
    const m = s.match(/점구분\/점\s*:\s*(.+)$/); if (m) store = m[1].replace(/==전체==\s*\/\s*/, '').trim();
  });
  const packed = [];
  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i]; if (!r) continue;
    const code = cell(r, 'code'), style = cell(r, 'style');
    if (!code && !style) continue;
    const reg = num(cell(r, 'reg')), sale = num(cell(r, 'sale'));
    if (!reg && !sale) continue;
    packed.push([cell(r, 'brand'), code, cell(r, 'name'), style, cell(r, 'color'), cell(r, 'line'), reg || sale, sale || reg, cell(r, 'size')]);
  }
  if (!packed.length) throw new Error('상품 줄이 하나도 없습니다.');
  if (!date) { const d = new Date(file.lastModified || Date.now()); date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  return { meta: { file: file.name, date, store, savedAt: Date.now(), count: packed.length }, packed };
}

/* ---------- 이 기기에 보관 ---------- */
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('popmaker-pricelist', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('list');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function store(mode, value) {
  try {
    const d = await db();
    const out = await new Promise((res, rej) => {
      const tx = d.transaction('list', mode === 'get' ? 'readonly' : 'readwrite'), os = tx.objectStore('list');
      const q = mode === 'get' ? os.get('current') : mode === 'put' ? os.put(value, 'current') : os.delete('current');
      q.onsuccess = () => res(mode === 'get' ? q.result : true); q.onerror = () => rej(q.error);
    });
    d.close(); return out;
  } catch (e) { return mode === 'get' ? null : false; }
}

/* ---------- 목록 적용 ---------- */
function apply(meta, packed) {
  DATA = packed.map(p => ({ brand: p[0], code: p[1], name: p[2], style: p[3], color: p[4], line: p[5], reg: p[6], sale: p[7], size: p[8] || '' }));
  HAY = DATA.map(d => `${d.code} ${d.style} ${styleKey(d.style)} ${d.name} ${d.color} ${d.brand}`.toLowerCase());
  STYLE_IX = new Map(); CODE_IX = new Map();
  const brands = new Map();
  DATA.forEach((d, i) => {
    const s = styleKey(d.style); if (s) (STYLE_IX.get(s) || STYLE_IX.set(s, []).get(s)).push(i);
    const c = codeKey(d.code); if (c) CODE_IX.set(c, i);
    brands.set(d.brand, (brands.get(d.brand) || 0) + 1);
  });
  $('xlsBrand').innerHTML = '<option value="">전체 브랜드</option>' + [...brands.entries()].filter(([b]) => b).sort((a, b) => b[1] - a[1]).map(([b]) => `<option>${esc(b)}</option>`).join('');
  $('xlsSearch').hidden = false; $('xlsDrop').hidden = true;
  search();
}
function daysOld(t) {
  const m = String(t || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/); if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]), now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((now - d) / 86400000);
}
function status(meta, how) {
  const age = daysOld(meta.date);
  const fresh = age === null ? '' : age <= 0 ? '<span class="badge reg">오늘 가격표</span>'
    : age < 7 ? `<span class="badge sale">${age}일 전 가격표</span>`
    : `<span class="badge" style="background:var(--accent);color:var(--accent-ink)">${age}일 지남 · 새 가격표를 올려 주세요</span>`;
  const head = how === 'restored' ? '✓ 저장된 가격표 사용 중' : how === 'saved' ? '✓ 불러옴 · 다음에도 이 기기에서 자동 적용' : '✓ 불러옴 (이 브라우저는 저장이 막혀 다음에 다시 올려야 합니다)';
  $('xlsStatus').innerHTML = `<span class="ok">${head}</span>${fresh}<span>기준일 ${esc(meta.date)} · ${Number(meta.count || DATA.length).toLocaleString()}개 상품${meta.store ? ' · ' + esc(meta.store) : ''}</span>
    <button class="btn sm" type="button" id="xlsReplace">새 가격표로 교체</button><button class="btn sm" type="button" id="xlsForget">저장 삭제</button>`;
  $('xlsReplace').onclick = () => $('xlsFile').click();
  const fb = $('xlsForget');
  fb.onclick = async () => {
    if (!fb.dataset.confirm) { fb.dataset.confirm = 1; fb.textContent = '한 번 더 누르면 삭제'; setTimeout(() => { if (fb.isConnected) { fb.textContent = '저장 삭제'; delete fb.dataset.confirm; } }, 3000); return; }
    await store('del'); DATA = []; HAY = []; STYLE_IX = new Map(); CODE_IX = new Map();
    $('xlsSearch').hidden = true; $('xlsDrop').hidden = false;
    $('xlsStatus').textContent = '저장된 가격표를 삭제했습니다.';
  };
}
async function read(file) {
  const ov = overlay('가격표 읽는 중…', `${file.name} · ${(file.size / 1048576).toFixed(1)}MB · 큰 파일은 10~20초 걸립니다`);
  await new Promise(r => setTimeout(r, 60));
  try {
    const { meta, packed } = await parse(file);
    apply(meta, packed);
    status(meta, (await store('put', { meta, packed })) ? 'saved' : 'nosave');
    $('xlsQ').focus();
  } catch (e) {
    $('xlsStatus').innerHTML = `<span style="color:var(--accent);font-weight:700">읽기 실패</span> ${esc(e.message || e)}`;
  } finally { ov.remove(); }
}

/* ---------- 검색·선택 ---------- */
const picked = new Set();
function toItem(d) {
  const reg = d.reg || d.sale, sale = d.sale && d.sale < reg ? d.sale : 0;
  return { brand: matchBrand(d.brand, d.line), labelBrand: d.brand, code: d.code, name: d.name, style: d.style, color: d.color, size: d.size || '', reg: String(reg), sale: sale ? String(sale) : '' };
}
function add(list) {
  if (!list.length) return;
  for (const x of items.filter(x => x.example)) pickedItems.delete(x.id);
  items = items.filter(x => !x.example);
  const settings = { ...DEF };
  list.forEach(i => addItem({ ...settings, ...toItem(DATA[i]) }, true));
  renderList(); save();
  toast(`목록에 ${list.length}개 추가했습니다 · 전체 ${items.length}개`);
}
function search() {
  const terms = $('xlsQ').value.toLowerCase().split(/\s+/).filter(Boolean), bf = $('xlsBrand').value;
  const out = []; let total = 0;
  for (let i = 0; i < DATA.length; i++) {
    if (bf && DATA[i].brand !== bf) continue;
    if (terms.length && !terms.every(t => HAY[i].includes(t))) continue;
    total++; if (out.length < 60) out.push(i);
  }
  const box = $('xlsResults');
  picked.clear(); pickUI();
  if (!terms.length && !bf) { box.innerHTML = '<div class="empty">상품코드·스타일·상품명·컬러를 입력하거나 브랜드를 고르세요.</div>'; $('xlsHint').textContent = ''; return; }
  box.innerHTML = out.length ? out.map(i => {
    const d = DATA[i], pc = d.reg > 0 && d.sale < d.reg ? Math.floor((1 - d.sale / d.reg) * 100) : 0;
    return `<label class="xls-row"><input type="checkbox" data-i="${i}">
      <span class="xls-main"><b>${esc(d.style || d.code)}</b> ${esc(d.color)}<small>${esc(d.brand)} · ${esc(d.name)}${d.size ? ' · ' + esc(d.size) : ''}</small></span>
      <span class="xls-price">${pc ? `<s>${won(d.reg)}</s><b>${won(d.sale)}</b><span class="badge sale">${pc}%</span>` : `<b>${won(d.reg)}</b>`}</span></label>`;
  }).join('') : '<div class="empty">검색 결과가 없습니다.</div>';
  $('xlsHint').textContent = total > 60 ? `${total.toLocaleString()}건 중 60건 표시 · 검색어를 더 넣으면 좁혀집니다` : total ? `${total}건` : '';
  box.querySelectorAll('input[data-i]').forEach(c => c.onchange = () => { c.checked ? picked.add(+c.dataset.i) : picked.delete(+c.dataset.i); pickUI(); });
  pickUI();
}
function pickUI() {
  const shown = [...$('xlsResults').querySelectorAll('input[data-i]')];
  $('xlsAdd').disabled = !picked.size;
  $('xlsAdd').textContent = picked.size ? `선택한 ${picked.size}개 목록에 추가` : '선택한 상품 목록에 추가';
  $('xlsAll').disabled = !shown.length;
}

/* ---------- 다른 기능에서 쓰는 찾기 ---------- */
function byCode(code) { const i = CODE_IX.get(codeKey(code)); return i == null ? null : DATA[i]; }
function byStyle(raw) {
  const k = styleKey(raw); if (!k || !DATA.length) return [];
  let hit = STYLE_IX.get(k) || [];
  if (!hit.length && /^\d+$/.test(k) && CODE_IX.has(codeKey(k))) hit = [CODE_IX.get(codeKey(k))];
  if (!hit.length && k.length >= 4) { for (const [s, arr] of STYLE_IX) if (s.startsWith(k)) { hit = hit.concat(arr); if (hit.length >= 12) break; } }
  return hit.slice(0, 20).map(i => DATA[i]);
}
window.PopPrice = { byCode, byStyle, toItem, get count() { return DATA.length; } };

/* ---------- 화면 연결 ---------- */
const drop = $('xlsDrop'), file = $('xlsFile');
drop.onclick = () => file.click();
drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
drop.ondragover = e => { e.preventDefault(); drop.classList.add('drag'); };
drop.ondragleave = () => drop.classList.remove('drag');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('drag'); if (e.dataTransfer.files[0]) read(e.dataTransfer.files[0]); };
file.onchange = () => { if (file.files[0]) read(file.files[0]); file.value = ''; };
let t; $('xlsQ').oninput = () => { clearTimeout(t); t = setTimeout(search, 150); };
$('xlsBrand').onchange = search;
$('xlsAdd').onclick = () => { add([...picked]); search(); };
$('xlsAll').onclick = () => { const shown = [...$('xlsResults').querySelectorAll('input[data-i]')]; const all = shown.every(c => c.checked); shown.forEach(c => { c.checked = !all; all ? picked.delete(+c.dataset.i) : picked.add(+c.dataset.i); }); pickUI(); };
(async () => {
  const v = await store('get');
  if (v && v.packed && v.packed.length) { apply(v.meta, v.packed); status(v.meta, 'restored'); }
})();
window.PopPrice._parse = parse;
})();
