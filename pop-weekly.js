'use strict';
/* 이번 주 상품: 사이트와 함께 올린 data/current.json 을 읽는다 (열쇠 없이 누구나).
   이 목록은 구글드라이브의 주간 가격표와 매장 재고를 맞춰 만든 "재고 있는 상품"이고,
   사진은 미리 찾아 data/w/<상품코드>.jpg 로 저장되어 있어 바로 넣을 수 있다.
   연결된 모든 매장이 같은 목록을 보고, 매장을 고르면 그 매장 재고만 볼 수 있다. */
(() => {
const $ = id => document.getElementById(id);
let DATA = [], HAY = [], STYLE_IX = new Map(), CODE_IX = new Map(), STORES = [], PHOTOS = {}, META = null;

// 매장 상품코드는 7자리, 온라인몰 상품번호는 앞에 101·102가 붙은 10자리다
const codeKey = v => { let d = String(v ?? '').replace(/\D/g, ''); if (/^10[12]\d{7}$/.test(d)) d = d.slice(3); return d.replace(/^0+/, ''); };
const styleKey = v => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const SOURCE = {a: '아트닷컴', g: '구글', n: '네이버'};
// 데이터의 브랜드는 영문(NEW BALANCE)으로만 들어 있어서, 한글로 쳐도 찾히게 한글 이름을 검색어 대상에 붙인다.
// 여러 표기는 띄어 쓴다. 긴 표기 안에 짧은 표기가 들어 있으면 긴 것 하나로 둘 다 찾힌다 (닥터마틴스 → 닥터마틴).
const BRAND_KO = {
  'NIKE': '나이키', 'NEW BALANCE': '뉴발란스', 'ADIDAS': '아디다스', 'FILA': '휠라 필라', 'SKECHERS': '스케쳐스 스케처스',
  'PUMA': '푸마 퓨마', 'VANS': '반스', 'NUOVO': '누오보', 'ABC SELECT': '에이비씨셀렉트 abc셀렉트', 'CROCS': '크록스',
  'HAWKINS': '호킨스', 'CONVERSE': '컨버스', 'ASICS': '아식스', 'LACOSTE': '라코스테', 'BEARPAW': '베어파우',
  'SAUCONY': '써코니 서코니', 'STEFANOROSSI': '스테파노로시', 'DR.MARTENS': '닥터마틴스', 'HOKA ONE ONE': '호카오네오네',
  'DINOSOLES': '디노솔즈', 'UGG': '어그', 'BIRKENSTOCK': '버켄스탁', 'DANNER': '대너', 'MIZUNO': '미즈노', 'OTZ': '오츠',
  'TIMBERLAND': '팀버랜드', 'MERRELL': '머렐', 'TOTETOTE': '토트토트', 'AKIII CLASSIC': '아키클래식',
  'ROCKFISH WEATHERWEAR': '락피쉬웨더웨어', 'ROCKFISH': '락피쉬', 'DISCOVERY': '디스커버리', 'FRED PERRY': '프레드페리',
  'KEEN': '킨', 'REEBOK': '리복', 'TAW&TOE': '토앤토', 'OAKLEY': '오클리', 'IPANEMA': '이파네마', 'SHEARERS': '쉬어러스',
  'OOFOS': '우포스', 'CALVIN KLEIN': '캘빈클라인', 'CLARKS': '클락스 클라크스', 'KEDS': '케즈', 'BENSIMON': '벤시몽',
  'HUNTER': '헌터', 'POLO': '폴로', 'RED WING': '레드윙', 'SPERRY': '스페리', 'VERBENAS': '베르베나스', 'TEVA': '테바',
  'BOOGIE BEAR': '부기베어', 'MELISSA': '멜리사', 'FORMEL CAMELE': '포멜카멜', 'MACMOC': '맥모크', 'MARIELLA': '마리엘라',
  'VEJA': '베자', 'ZAXY': '잭시', 'BLUNDSTONE': '블런드스톤'
};
const brandKo = b => BRAND_KO[String(b ?? '').trim().toUpperCase()] || '';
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

/* ---------- 사이트에 함께 올린 데이터 읽기 (열쇠 없음) ---------- */
async function getJSON(path) {
  const r = await fetch(path, {cache: 'no-cache', signal: AbortSignal.timeout(60_000)});
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('목록 불러오기 실패 (' + r.status + ')');
  return r.json();
}
async function load() {
  const cached = await kv('get', 'current');
  if (cached?.list) { apply(cached.list, cached.photos || {}); status(); }
  try {
    const [list, ph] = await Promise.all([getJSON('data/current.json'), getJSON('data/photos.json')]);
    if (!list) { if (!cached) status('none'); return; }
    const photos = ph?.m || {};
    const sig = (list.made || list.date || '') + '|' + Object.keys(photos).length;
    if (cached?.sig === sig && DATA.length) return;
    await kv('put', 'current', {sig, list, photos});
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
  HAY = DATA.map(d => `${d.code} ${d.style} ${styleKey(d.style)} ${d.name} ${d.color} ${d.brand} ${brandKo(d.brand)}`.toLowerCase());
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
  search();
  if (typeof items !== 'undefined' && items.length) renderList();      // 새 가격표가 들어오면 목록의 「가격 바뀜」을 다시 본다
}
function niceDate(t) { const m = String(t || '').match(/(\d{4})-(\d{1,2})-(\d{1,2})/); return m ? `${+m[2]}월 ${+m[3]}일` : String(t || ''); }
function status(kind, msg) {
  const el = $('wkStatus');
  if (kind === 'none') { el.textContent = '아직 이번 주 상품 목록이 없습니다. 아래 "직접 입력"으로 넣을 수 있습니다.'; return; }
  if (kind === 'error') { el.innerHTML = `<span style="color:var(--accent);font-weight:700">목록을 불러오지 못했습니다</span> ${esc(msg)} · 아래 "직접 입력"으로 넣을 수 있습니다.`; return; }
  const ready = DATA.filter(d => PHOTOS[d.code] && typeof PHOTOS[d.code] === 'string').length;
  el.innerHTML = `<span class="ok">✓ ${esc(niceDate(META.date))} 가격표</span><span>재고 있는 상품 ${DATA.length.toLocaleString()}개 · 사진 ${ready.toLocaleString()}개</span>`;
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
  const settings = {...DEF};
  const added = list.map(i => addItem({...settings, ...toItem(DATA[i])}, true));
  renderList(); save();
  toast(`목록에 ${list.length}개 추가했습니다 · 전체 ${items.length}개`);
  // 미리 저장한 사진을 바로 넣고, 없는 상품만 검색한다
  let n = 0;
  for (const it of added) {
    if (await attachPhoto(it)) { n++; if (n % 4 === 0) renderList(); }
  }
  renderList();
}
// 매장 상품코드 7자리, 온라인몰 10자리(101·102+7자리) 어느 쪽으로 쳐도 찾게
const termKey = t => /^10[12]\d{7}$/.test(t) ? t.slice(3) : t;
function search() {
  const raw = $('wkQ').value.trim(), terms = raw.toLowerCase().split(/\s+/).filter(Boolean).map(termKey), bf = $('wkBrand').value, si = storeIndex();
  const out = []; let total = 0;
  for (let i = 0; i < DATA.length; i++) {
    if (bf && DATA[i].brand !== bf) continue;
    if (si >= 0 && !DATA[i].stock.has(si)) continue;
    if (terms.length && !terms.every(t => HAY[i].includes(t))) continue;
    total++; if (out.length < 60) out.push(i);
  }
  const box = $('wkResults');
  picked.clear();
  $('wkPickbar').hidden = !out.length || (!terms.length && !bf);
  if (!terms.length && !bf) { box.innerHTML = ''; $('wkHint').textContent = ''; pickUI(); return; }
  if (!out.length) {
    box.innerHTML = `<div class="empty">이번 주 목록에 없는 상품입니다.${si >= 0 ? ' 매장을 "대경 전체 재고"로 바꿔 보세요.' : ''}<br><button class="btn sm" type="button" id="wkManual" style="margin-top:8px">직접 입력하기</button></div>`;
    $('wkManual').onclick = () => window.openManual?.(terms.length === 1 ? raw : '');
    $('wkHint').textContent = ''; pickUI(); return;
  }
  box.innerHTML = out.map(i => {
    const d = DATA[i], pc = d.reg > 0 && d.sale < d.reg ? Math.floor((1 - d.sale / d.reg) * 100) : 0;
    const qty = si >= 0 ? d.stock.get(si) : [...d.stock.values()].reduce((a, b) => a + b, 0);
    const pic = typeof PHOTOS[d.code] === 'string' ? `<img class="th" loading="lazy" alt="" src="data/w/${encodeURIComponent(d.code)}.jpg">` : '<span class="th none">사진<br>없음</span>';
    return `<label class="xls-row"><input type="checkbox" data-i="${i}">${pic}
      <span class="xls-main"><b>${esc(d.style || d.code)}</b> ${esc(d.color)}<small>${esc(d.brand)} · ${esc(d.name)}</small><small>재고 ${qty}${si >= 0 ? '' : ` · ${d.stock.size}개 매장`} · 코드 ${esc(d.code)}</small></span>
      <span class="xls-price">${pc ? `<s>${won(d.reg)}</s><b>${won(d.sale)}</b><span class="badge sale">${pc}%</span>` : `<b>${won(d.reg)}</b>`}</span></label>`;
  }).join('');
  $('wkHint').textContent = total > 60 ? `${total.toLocaleString()}건 중 60건 표시 · 검색어를 더 넣으면 좁혀집니다` : `${total}건`;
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
  if (!d || typeof PHOTOS[d.code] !== 'string') return false;
  try {
    const r = await fetch('data/w/' + d.code + '.jpg', {signal: AbortSignal.timeout(30_000)});
    if (!r.ok) return false;
    const blob = await r.blob();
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
$('wkAdd').onclick = () => { const list = [...picked]; void add(list); $('wkQ').value = ''; search(); if (!matchMedia('(pointer:coarse)').matches) $('wkQ').focus({preventScroll: true}); };
$('wkQ').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); search(); e.target.blur(); } };
$('wkAll').onclick = () => { const shown = [...$('wkResults').querySelectorAll('input[data-i]')]; const all = shown.every(c => c.checked); shown.forEach(c => { c.checked = !all; all ? picked.delete(+c.dataset.i) : picked.add(+c.dataset.i); }); pickUI(); };
void load();
})();
