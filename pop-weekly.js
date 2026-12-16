'use strict';
/* 이번 주 상품: 공동 저장소(GitHub 비공개)의 weekly/current.json 을 읽는다.
   이 목록은 구글드라이브의 주간 가격표와 매장 재고를 맞춰 만든 "재고 있는 상품"이고,
   사진은 미리 찾아 products/w/<상품코드>.jpg 로 저장되어 있어 바로 넣을 수 있다.
   연결된 모든 매장이 같은 목록을 보고, 매장을 고르면 그 매장 재고만 볼 수 있다. */
(() => {
const $ = id => document.getElementById(id);
const gh = window.PopGitHub;
let DATA = [], HAY = [], STYLE_IX = new Map(), CODE_IX = new Map(), STORES = [], PHOTOS = {}, META = null;

// 매장 상품코드는 7자리, 온라인몰 상품번호는 앞에 101·102가 붙은 10자리다
const codeKey = v => { let d = String(v ?? '').replace(/\D/g, ''); if (/^10[12]\d{7}$/.test(d)) d = d.slice(3); return d.replace(/^0+/, ''); };
const styleKey = v => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const SOURCE = {a: '아트닷컴', g: '구글', n: '네이버'};
const STORE_KEY = 'popmaker-store';

/* ---------- 이 기기에 보관 (다음에 열 때 바로 보이게) ---------- */
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('popmaker-weekly', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function kv(mode, key, value) {
  try {
    const d = await db();
    const out = await new Promise((res, rej) => {
      const tx = d.transaction('kv', mode === 'get' ? 'readonly' : 'readwrite'), os = tx.objectStore('kv');
      const q = mode === 'get' ? os.get(key) : os.put(value, key);
      q.onsuccess = () => res(mode === 'get' ? q.result : true); q.onerror = () => rej(q.error);
    });
    d.close(); return out;
  } catch { return mode === 'get' ? null : false; }
}

/* ---------- 공동 저장소에서 읽기 ---------- */
async function ghRaw(path) {
  const r = await fetch('https://api.github.com/repos/' + gh.repo + '/contents/' + path, {
    cache: 'no-store', signal: AbortSignal.timeout(60_000),
    headers: {'Authorization': 'Bearer ' + gh.token, 'Accept': 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28'}
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(r.status === 401 ? '공동 저장소 열쇠가 맞지 않거나 만료되었습니다.' : 'GitHub 연결 실패 (' + r.status + ')');
  return r.json();
}
async function shas() {
  const r = await fetch('https://api.github.com/repos/' + gh.repo + '/contents/weekly', {
    cache: 'no-store', signal: AbortSignal.timeout(30_000),
    headers: {'Authorization': 'Bearer ' + gh.token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}
  });
  if (r.status === 404) return {};
  if (!r.ok) throw new Error(r.status === 401 ? '공동 저장소 열쇠가 맞지 않거나 만료되었습니다.' : 'GitHub 연결 실패 (' + r.status + ')');
  return Object.fromEntries((await r.json()).map(f => [f.name, f.sha]));
}
async function load() {
  const cached = await kv('get', 'current');
  if (cached?.list) { apply(cached.list, cached.photos || {}); status(); }
  if (!gh?.ready()) { if (!cached) status('off'); return; }
  try {
    const s = await shas();
    if (!s['current.json']) { if (!cached) status('none'); return; }
    let list = cached?.list, photos = cached?.photos || {};
    if (!cached || cached.sha !== s['current.json']) list = await ghRaw('weekly/current.json');
    if (!cached || cached.photoSha !== s['images.json']) photos = s['images.json'] ? (await ghRaw('weekly/images.json'))?.m || {} : {};
    if (!list) return;
    await kv('put', 'current', {sha: s['current.json'], photoSha: s['images.json'] || '', list, photos});
    apply(list, photos); status();
  } catch (e) {
    if (!DATA.length) status('error', e.message || String(e));
  }
}

/* ---------- 목록 적용 ---------- */
function apply(list, photos) {
  META = list; PHOTOS = photos || {};
  const C = Object.fromEntries(list.cols.map((k, i) => [k, i]));
  STORES = list.stores || [];
  DATA = list.items.map(x => {
    const stock = new Map(); const s = x[C.stock] || [];
    for (let i = 0; i < s.length; i += 2) stock.set(s[i], s[i + 1]);
    return {code: x[C.code], brand: x[C.brand], line: x[C.line], name: x[C.name], style: x[C.style], color: x[C.color], reg: x[C.reg], sale: x[C.sale] || x[C.reg], stock, size: ''};
  });
  HAY = DATA.map(d => `${d.code} ${d.style} ${styleKey(d.style)} ${d.name} ${d.color} ${d.brand}`.toLowerCase());
  STYLE_IX = new Map(); CODE_IX = new Map();
  const brands = new Map();
  DATA.forEach((d, i) => {
    const s = styleKey(d.style); if (s) (STYLE_IX.get(s) || STYLE_IX.set(s, []).get(s)).push(i);
    const c = codeKey(d.code); if (c) CODE_IX.set(c, i);
    brands.set(d.brand, (brands.get(d.brand) || 0) + 1);
  });
  const bsel = $('wkBrand'), bv = bsel.value;
  bsel.innerHTML = '<option value="">전체 브랜드</option>' + [...brands.entries()].filter(([b]) => b).sort((a, b) => b[1] - a[1]).map(([b]) => `<option>${esc(b)}</option>`).join('');
  bsel.value = bv;
  const ssel = $('wkStore'), saved = localStorage.getItem(STORE_KEY) || '';
  ssel.innerHTML = '<option value="">대경 전체 재고</option>' + STORES.map((s, i) => `<option value="${esc(s.c)}">${esc(s.n)}</option>`).join('');
  ssel.value = STORES.some(s => s.c === saved) ? saved : '';
  $('wkSearch').hidden = false;
  search();
}
function niceDate(t) { const m = String(t || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/); return m ? `${+m[2]}월 ${+m[3]}일` : String(t || ''); }
function status(kind, msg) {
  const el = $('wkStatus');
  if (kind === 'off') { el.innerHTML = '공동 저장소를 연결하면 이번 주 가격표와 매장 재고로 만든 상품 목록이 보입니다. <button class="btn sm" type="button" id="wkConnect">연결하기</button>'; $('wkConnect').onclick = () => $('ghOpen')?.click(); return; }
  if (kind === 'none') { el.textContent = '아직 이번 주 상품 목록이 없습니다. 지역 담당자가 가격표와 재고를 올리면 여기에 보입니다.'; return; }
  if (kind === 'error') { el.innerHTML = `<span style="color:var(--accent);font-weight:700">목록을 불러오지 못했습니다</span> ${esc(msg)}`; return; }
  const ready = DATA.filter(d => PHOTOS[d.code] && typeof PHOTOS[d.code] === 'string').length;
  el.innerHTML = `<span class="ok">✓ ${esc(niceDate(META.date))} 가격표 · 재고 있는 상품 ${DATA.length.toLocaleString()}개</span><span>사진 준비 ${ready.toLocaleString()}개${ready < DATA.length ? ' · 사진이 없는 상품은 추가할 때 찾습니다' : ''}</span>`;
}

/* ---------- 검색·선택 ---------- */
const picked = new Set();
function storeIndex() { const c = $('wkStore').value; return c ? STORES.findIndex(s => s.c === c) : -1; }
function toItem(d) {
  const reg = d.reg || d.sale, sale = d.sale && d.sale < reg ? d.sale : 0;
  return {brand: matchBrand(d.brand, d.line), labelBrand: d.brand, code: d.code, name: d.name, style: d.style, color: d.color, size: d.size || '', reg: String(reg), sale: sale ? String(sale) : ''};
}
async function add(list) {
  if (!list.length) return;
  for (const x of items.filter(x => x.example)) pickedItems.delete(x.id);
  items = items.filter(x => !x.example);
  const settings = {...DEF};
  const added = list.map(i => addItem({...settings, ...toItem(DATA[i])}, true));
  renderList(); save();
  toast(`목록에 ${list.length}개 추가했습니다 · 전체 ${items.length}개`);
  // 미리 저장한 사진을 바로 넣고, 없는 상품만 검색한다
  let n = 0;
  for (const it of added) {
    if (await attachPhoto(it)) { n++; if (n % 4 === 0) renderList(); continue; }
    if (serviceOn) void autoImage(it).then(ok => { if (ok) renderList(); });
  }
  renderList();
}
function search() {
  const terms = $('wkQ').value.toLowerCase().split(/\s+/).filter(Boolean), bf = $('wkBrand').value, si = storeIndex();
  const out = []; let total = 0;
  for (let i = 0; i < DATA.length; i++) {
    if (bf && DATA[i].brand !== bf) continue;
    if (si >= 0 && !DATA[i].stock.has(si)) continue;
    if (terms.length && !terms.every(t => HAY[i].includes(t))) continue;
    total++; if (out.length < 60) out.push(i);
  }
  const box = $('wkResults');
  picked.clear();
  if (!terms.length && !bf) { box.innerHTML = '<div class="empty">상품코드·스타일·상품명·컬러를 입력하거나 브랜드를 고르세요.</div>'; $('wkHint').textContent = total ? `${total.toLocaleString()}개 상품` : ''; pickUI(); return; }
  box.innerHTML = out.length ? out.map(i => {
    const d = DATA[i], pc = d.reg > 0 && d.sale < d.reg ? Math.floor((1 - d.sale / d.reg) * 100) : 0;
    const qty = si >= 0 ? d.stock.get(si) : [...d.stock.values()].reduce((a, b) => a + b, 0);
    const pic = typeof PHOTOS[d.code] === 'string' ? '사진 있음' : '사진 없음';
    return `<label class="xls-row"><input type="checkbox" data-i="${i}">
      <span class="xls-main"><b>${esc(d.style || d.code)}</b> ${esc(d.color)}<small>${esc(d.brand)} · ${esc(d.name)} · 재고 ${qty}${si >= 0 ? '' : ` (${d.stock.size}개 매장)`} · <span class="pic">${pic}</span></small></span>
      <span class="xls-price">${pc ? `<s>${won(d.reg)}</s><b>${won(d.sale)}</b><span class="badge sale">${pc}%</span>` : `<b>${won(d.reg)}</b>`}</span></label>`;
  }).join('') : '<div class="empty">검색 결과가 없습니다.</div>';
  $('wkHint').textContent = total > 60 ? `${total.toLocaleString()}건 중 60건 표시 · 검색어를 더 넣으면 좁혀집니다` : total ? `${total}건` : '';
  box.querySelectorAll('input[data-i]').forEach(c => c.onchange = () => { c.checked ? picked.add(+c.dataset.i) : picked.delete(+c.dataset.i); pickUI(); });
  pickUI();
}
function pickUI() {
  const shown = [...$('wkResults').querySelectorAll('input[data-i]')];
  $('wkAdd').disabled = !picked.size;
  $('wkAdd').textContent = picked.size ? `선택한 ${picked.size}개 목록에 추가` : '선택한 상품 목록에 추가';
  $('wkAll').disabled = !shown.length;
}

/* ---------- 미리 저장한 사진 넣기 ---------- */
async function attachPhoto(it) {
  const d = byCode(it.code);
  if (!d || typeof PHOTOS[d.code] !== 'string' || !gh?.ready()) return false;
  try {
    const url = await gh.blobURL('products/w/' + d.code + '.jpg');
    const blob = await (await fetch(url)).blob();
    const photo = await fileToDataURL(blob, 1500, true);
    if (!items.includes(it) || codeKey(it.code) !== codeKey(d.code)) return false;
    it.photo = photo; it.imageSource = SOURCE[PHOTOS[d.code]] || '아트닷컴'; it.imagePage = '';
    await kvPut('photos', it.id, photo); save();
    return true;
  } catch { return false; }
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
// 사진 인식에서 상품코드를 못 읽었을 때: 품번과 컬러가 모두 맞는 상품이 하나면 그 상품
function byStyleColor(style, color) {
  const k = styleKey(style), c = styleKey(color);
  if (!k || !c) return null;
  const hit = (STYLE_IX.get(k) || []).map(i => DATA[i]).filter(d => styleKey(d.color) === c);
  return hit.length === 1 ? hit[0] : null;
}
window.PopPrice = {byCode, byStyle, byStyleColor, toItem, attachPhoto, hasPhoto: code => { const d = byCode(code); return Boolean(d && typeof PHOTOS[d.code] === 'string'); }, get count() { return DATA.length; }};

/* ---------- 화면 연결 ---------- */
let t; $('wkQ').oninput = () => { clearTimeout(t); t = setTimeout(search, 150); };
$('wkBrand').onchange = search;
$('wkStore').onchange = () => { try { localStorage.setItem(STORE_KEY, $('wkStore').value); } catch {} search(); };
$('wkAdd').onclick = () => { const list = [...picked]; void add(list); search(); };
$('wkAll').onclick = () => { const shown = [...$('wkResults').querySelectorAll('input[data-i]')]; const all = shown.every(c => c.checked); shown.forEach(c => { c.checked = !all; all ? picked.delete(+c.dataset.i) : picked.add(+c.dataset.i); }); pickUI(); };
void load();
})();
