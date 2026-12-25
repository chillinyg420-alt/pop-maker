'use strict';
/* 지역장 전용 올리기: 가격표·재고·행사 PPT를 저장소(pop-maker)의 data/ 에 바로 저장한다.
   GitHub 열쇠는 비밀번호로 암호화해 이 기기에만 두고, 열었을 때만 메모리에서 쓴다. */
const REPO = 'https://api.github.com/repos/chillinyg420-alt/pop-maker', BRANCH = 'main', STORE = 'popmaker-admin';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const today = () => new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Seoul'});
const md = d => d ? `${+d.slice(5, 7)}월 ${+d.slice(8)}일` : '';
const n = x => Number(x).toLocaleString('ko-KR');
function say(id, text, cls){ const e = $(id); e.hidden = !text; e.textContent = text || ''; e.className = 'msg' + (cls ? ' ' + cls : ''); }
const b64 = u8 => { let s = ''; for(let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
let KEY = '', LIST = null, EVS = {events: []}, busy = false;

/* ---------- 비밀번호로 잠그기 ---------- */
async function lockKey(pw, salt){
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000}, base, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
async function keep(key, pw){
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await lockKey(pw, salt), new TextEncoder().encode(key)));
  localStorage.setItem(STORE, JSON.stringify({salt: b64(salt), iv: b64(iv), data: b64(data)}));
}
async function unlock(pw){
  const s = JSON.parse(localStorage.getItem(STORE));
  return new TextDecoder().decode(await crypto.subtle.decrypt({name: 'AES-GCM', iv: un64(s.iv)}, await lockKey(pw, un64(s.salt)), un64(s.data)));
}

/* ---------- 저장소 ---------- */
async function gh(path, opt = {}){
  let r;
  try{ r = await fetch(REPO + path, {method: opt.method || 'GET', cache: 'no-store', headers: {Authorization: 'Bearer ' + KEY, Accept: opt.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(opt.body ? {'Content-Type': 'application/json'} : {})}, body: opt.body && JSON.stringify(opt.body)}); }
  catch{ throw new Error('인터넷 연결을 확인해 주세요.'); }
  if(!r.ok){
    const e = new Error(r.status === 401 ? '열쇠 기간이 끝났거나 지워졌습니다. 연결을 끊고 새 열쇠로 다시 연결해 주세요.' : r.status === 403 || r.status === 404 ? '열쇠에 pop-maker 저장 권한이 없습니다. 열쇠를 만들 때 저장소와 Contents 권한을 확인해 주세요.' : `저장하지 못했습니다 (${r.status}). 잠시 뒤 다시 해 주세요.`);
    e.status = r.status; throw e;
  }
  return opt.raw ? r.text() : r.json();
}
const testKey = () => gh('/git/blobs', {method: 'POST', body: {content: 'ok', encoding: 'utf-8'}});
const blob = async v => (await gh('/git/blobs', {method: 'POST', body: v instanceof Uint8Array ? {content: b64(v), encoding: 'base64'} : {content: v, encoding: 'utf-8'}})).sha;
// 여러 파일을 한 번에 저장한다. make(최신 저장 번호) → {경로: 내용 | null(지움)}
async function commit(message, make){
  for(let i = 0; ; i++){
    const head = (await gh('/git/ref/heads/' + BRANCH)).object.sha, base = (await gh('/git/commits/' + head)).tree.sha, files = await make(head), tree = [];
    for(const [path, v] of Object.entries(files)) tree.push({path, mode: '100644', type: 'blob', sha: v === null ? null : await blob(v)});
    const t = await gh('/git/trees', {method: 'POST', body: {base_tree: base, tree}});
    const c = await gh('/git/commits', {method: 'POST', body: {message, tree: t.sha, parents: [head]}});
    try{ await gh('/git/refs/heads/' + BRANCH, {method: 'PATCH', body: {sha: c.sha}}); return; }
    catch(e){ if(![409, 422].includes(e.status) || i >= 3) throw e; }        // 그 사이 다른 저장이 있었으면 최신 것 위에서 다시
  }
}
// 사이트에 실제로 보일 때까지 확인한다
async function waitLive(path, made, id){
  for(let i = 0; i < 40; i++){
    await new Promise(r => setTimeout(r, 15000));
    try{ const r = await fetch(path, {cache: 'no-cache'}); if(r.ok && (await r.json()).made === made){ say(id, '모든 매장에 반영됐습니다. 이미 열어 둔 화면은 새로고침하면 보입니다.', 'ok'); return; } }catch{}
  }
  say(id, '저장은 됐지만 10분 동안 사이트에서 확인되지 않았습니다. 잠시 뒤 POP MAKER를 새로고침해 주세요.', 'bad');
}
async function work(id, text, f){
  if(busy) return; busy = true; document.querySelectorAll('#main button').forEach(b => b.disabled = true); say(id, text);
  try{ await f(); }catch(e){ say(id, e.message, 'bad'); }
  finally{ busy = false; document.querySelectorAll('#main button').forEach(b => b.disabled = false); }
}

/* ---------- 가격표·재고 ---------- */
let worker = null, NEXT = null;
const got = {};
function startWorker(){
  worker = new Worker('pop-admin-worker.js?v=20261225-1');
  worker.onerror = () => { say('xlsMsg', '엑셀 읽기 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.', 'bad'); worker = null; };
  worker.onmessage = ({data: d}) => {
    if(d.error){ say('xlsMsg', d.error, 'bad'); return; }
    got[d.kind] = `${d.kind === 'price' ? '가격표' : '재고'} ${md(d.date)} 자료 ${n(d.count)}줄`;
    if(d.result){ say('xlsMsg', [got.price, got.stock].join(' · ')); showList(d.result); }
    else say('xlsMsg', `${got[d.kind]}을 읽었습니다. ${d.kind === 'price' ? '재고' : '가격표'} 엑셀도 올려 주세요.`);
  };
}
async function addXls(files){
  if(!files.length) return;
  if(!worker) startWorker();
  $('xlsOut').hidden = true; NEXT = null; say('xlsMsg', '엑셀을 읽는 중입니다. 1분쯤 걸릴 수 있습니다.');
  for(const f of files){ const buf = await f.arrayBuffer(); worker?.postMessage({name: f.name, buf}, [buf]); }
}
function showList(res){
  const L = res.list, old = LIST, before = new Map((old?.items || []).map(x => [x[0], x])), now = new Set(L.items.map(x => x[0]));
  const added = L.items.filter(x => !before.has(x[0])).length, changed = L.items.filter(x => before.has(x[0]) && (before.get(x[0])[6] !== x[6] || before.get(x[0])[7] !== x[7])).length;
  const gone = (old?.stores || []).filter(s => !L.stores.some(x => x.c === s.c)), W = [];
  $('sum').innerHTML = [['가격표 기준일', md(L.date)], ['매장', L.stores.length + '개'], ['재고 있는 상품', n(L.items.length) + '개'], ['가격이 바뀐 상품', n(changed) + '개'], ['새로 들어온 상품', n(added) + '개'], ['빠지는 상품', n([...before.keys()].filter(c => !now.has(c)).length) + '개']].map(([a, b]) => `<tr><th scope="row">${a}</th><td>${b}</td></tr>`).join('');
  if(old && L.date < old.date) W.push(`지금 올라가 있는 가격표(${md(old.date)})보다 예전 자료입니다.`);
  if(res.stockDate && res.stockDate !== L.date) W.push(`가격표(${md(L.date)})와 재고(${md(res.stockDate)})의 날짜가 다릅니다.`);
  if(gone.length) W.push('재고 파일에 없는 매장: ' + gone.map(s => s.n).join(', '));
  if(res.missCount) W.push(`가격표에서 찾지 못해 빠지는 상품 ${res.missCount}개: ${res.miss.join(' / ')}`);
  if(res.bad) W.push(`판매가가 정상가보다 높거나 0원인 상품 ${res.bad}개가 있습니다.`);
  $('warns').innerHTML = W.map(w => `<p class="warn">확인 필요 · ${esc(w)}</p>`).join('');
  NEXT = L; $('xlsOut').hidden = false; $('xlsGo').hidden = !L.items.length || !L.date;
  if(!L.items.length || !L.date) say('xlsMsg', '가격표 기준일이나 재고 있는 상품을 찾지 못해 올릴 수 없습니다.', 'bad');
}
function nowList(){ $('nowList').textContent = LIST ? `지금 매장 화면: ${md(LIST.date)} 가격표 · 매장 ${LIST.stores.length}개 · 상품 ${n(LIST.items.length)}개` : ''; }
$('xlsPick').onclick = () => $('xls').click();
$('xls').onchange = e => { const f = [...e.target.files]; e.target.value = ''; void addXls(f); };
$('drop').ondragover = e => { e.preventDefault(); $('drop').classList.add('on'); };
$('drop').ondragleave = () => $('drop').classList.remove('on');
$('drop').ondrop = e => { e.preventDefault(); $('drop').classList.remove('on'); void addXls([...e.dataTransfer.files]); };
$('xlsGo').onclick = () => work('xlsMsg', '올리는 중입니다.', async () => {
  const L = {...NEXT, made: Date.now()};
  await commit(`이번 주 목록 갱신: ${L.date} 가격표 (신발 ${n(L.items.length)}개, 지역장 올리기)`, async () => ({'data/current.json': JSON.stringify(L)}));
  LIST = L; nowList(); $('xlsOut').hidden = true;
  say('xlsMsg', '저장했습니다. 매장 화면에 보이는지 확인하고 있습니다. 보통 몇 분 걸리며, 이 창을 닫아도 반영됩니다.');
  void waitLive('data/current.json', L.made, 'xlsMsg');
});

/* ---------- 행사 ---------- */
let DRAFT = null;
const saveEvs = (message, change) => commit(message, async head => {
  const cur = JSON.parse(await gh('/contents/data/events.json?ref=' + head, {raw: true})), files = await change(cur) || {};
  cur.made = Date.now(); EVS = cur; return {...files, 'data/events.json': JSON.stringify(cur)};
});
function done(text){ drawEvs(); say('evMsg', text + ' 매장 화면에 보이는지 확인하고 있습니다. 이 창을 닫아도 반영됩니다.'); void waitLive('data/events.json', EVS.made, 'evMsg'); }
function drawEvs(){
  $('evs').innerHTML = EVS.events.map(e => `<div class="ev"><div><b>${esc(e.name)}</b> <span class="hint">${e.until && e.until < today() ? '종료됨 · 매장 화면에 안 보임' : '매장에서 쓰는 중'}</span></div>
    <div class="row"><label style="flex:1">종료일<input type="date" value="${esc(e.until || '')}" data-until="${esc(e.id)}"></label></div>
    <div class="row"><button class="btn sm" type="button" data-date="${esc(e.id)}">종료일 저장</button><button class="btn sm" type="button" data-del="${esc(e.id)}">행사 지우기</button></div></div>`).join('') || '<p class="hint">올라가 있는 행사가 없습니다.</p>';
  $('evs').querySelectorAll('[data-date]').forEach(b => b.onclick = () => {
    const until = $('evs').querySelector(`[data-until="${b.dataset.date}"]`).value; if(!until){ say('evMsg', '종료일을 넣어 주세요.', 'bad'); return; }
    void work('evMsg', '저장하는 중입니다.', async () => { await saveEvs('행사 종료일 변경', cur => { cur.events.find(e => e.id === b.dataset.date).until = until; }); done(`종료일을 ${md(until)}로 바꿨습니다.`); });
  });
  $('evs').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if(!b.dataset.sure){ b.dataset.sure = 1; b.textContent = '한 번 더 누르면 모든 매장에서 지웁니다'; return; }
    void work('evMsg', '지우는 중입니다.', async () => {
      await saveEvs('행사 지우기', cur => { const e = cur.events.find(x => x.id === b.dataset.del); cur.events = cur.events.filter(x => x !== e); return Object.fromEntries((e?.imgs || []).map(x => [x.src, null])); });
      done('행사를 지웠습니다.');
    });
  });
}
$('pptPick').onclick = () => $('ppt').click();
$('ppt').onchange = async e => {
  const f = [...e.target.files]; e.target.value = ''; if(!f.length) return;
  await work('evMsg', 'PPT에서 행사 배경을 찾는 중입니다.', async () => {
    DRAFT = await readEventFiles(f);
    $('evImgs').innerHTML = DRAFT.map(x => `<figure><div class="pic"><img src="${x.data}" alt="">${x.kind === 'bg' ? `<i style="left:${x.box[0]*100}%;top:${x.box[1]*100}%;width:${(x.box[2]-x.box[0])*100}%;height:${(x.box[3]-x.box[1])*100}%"></i>` : ''}</div>${{P: '세로', L: '가로', D: '더블A4'}[x.fmt]} ${x.kind === 'bg' ? 'POP 배경' : '사인 (가격 칸 없음)'}</figure>`).join('');
    $('evName').value = f[0].name.replace(/\.pptx?$/i, '').replace(/_+/g, ' ').trim().slice(0, 30); $('evUntil').value = ''; $('evUntil').min = today();
    $('evNew').hidden = false; say('evMsg', '');
  });
};
$('evCancel').onclick = () => { DRAFT = null; $('evNew').hidden = true; };
$('evNew').onsubmit = e => { e.preventDefault(); void work('evMsg', '올리는 중입니다.', async () => {
  const id = today().slice(2).replace(/-/g, '') + '-' + Date.now().toString(36), files = {}, name = $('evName').value.trim(), until = $('evUntil').value;
  const imgs = DRAFT.map((x, i) => { const src = `data/ev/${id}-${i}.jpg`; files[src] = un64(x.data.split(',')[1]); return {id: 'i' + i, fmt: x.fmt, kind: x.kind, box: x.box, src}; });
  await saveEvs('행사 추가: ' + name, cur => { cur.events.unshift({id, name, added: today(), until, imgs}); return files; });
  DRAFT = null; $('evNew').hidden = true; done(`「${name}」 행사를 올렸습니다.`);
}); };

/* ---------- 시작 ---------- */
$('keyLink').href = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({name: 'POP MAKER 올리기', description: '지역장 전용 올리기', target_name: 'chillinyg420-alt', expires_in: '365', contents: 'write'});
function view(v){ for(const x of ['setup', 'login', 'main']) $(x).hidden = x !== v; }
async function enter(){
  const [a, b] = await Promise.all([gh('/contents/data/current.json', {raw: true}), gh('/contents/data/events.json', {raw: true})]);
  LIST = JSON.parse(a); EVS = JSON.parse(b); nowList(); drawEvs(); view('main');
}
$('setupForm').onsubmit = async e => {
  e.preventDefault(); const key = $('key').value.trim(), pw = $('pw1').value;
  if(pw !== $('pw2').value){ say('setupMsg', '비밀번호 두 개가 다릅니다.', 'bad'); return; }
  say('setupMsg', '열쇠를 확인하는 중입니다.');
  try{ KEY = key; await testKey(); await keep(key, pw); $('setupForm').reset(); await enter(); say('setupMsg', ''); }catch(err){ KEY = ''; say('setupMsg', err.message, 'bad'); }
};
$('loginForm').onsubmit = async e => {
  e.preventDefault(); say('loginMsg', '여는 중입니다.');
  try{ KEY = await unlock($('pw').value); }catch{ say('loginMsg', '비밀번호가 맞지 않습니다.', 'bad'); return; }
  $('pw').value = '';
  try{ await enter(); say('loginMsg', ''); }catch(err){ KEY = ''; say('loginMsg', err.message, 'bad'); }
};
$('reset').onclick = () => view('setup');
$('forget').onclick = e => { const b = e.currentTarget; if(!b.dataset.sure){ b.dataset.sure = 1; b.textContent = '한 번 더 누르면 끊습니다'; return; } localStorage.removeItem(STORE); location.reload(); };
view(localStorage.getItem(STORE) ? 'login' : 'setup');
