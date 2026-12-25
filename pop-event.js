'use strict';
/* 행사 상품 POP: 대경 공통 행사(data/events.json, 지역장이 반영) + 이 기기에서 올린 행사 PPT.
   공통 행사가 있으면 그것을 먼저 쓰고, 없거나 매장 단독행사면 누구나 PPT를 올려 바로 쓴다.
   이 기기에서 올린 자료는 그 기기에만 보관된다. */
let eventsFailed = false;
const todayKST = () => new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Seoul'});   // 2026-12-25 꼴
const fmtName = {D: '더블A4', L: '가로', P: '세로'};
const localEvents = () => EVENTS.filter(e => !e.shared);
async function loadEvents(){
  const mine = ((await kvGet('bgs', 'events')) || []).map(({shared, ...e}) => e);
  let shared = [];
  try{
    const r = await fetch('data/events.json', {cache: 'no-cache', signal: AbortSignal.timeout(15000)});
    if(r.ok) shared = (await r.json()).events.filter(e => !e.until || e.until >= todayKST()).map(e => ({...e, shared: true, imgs: e.imgs.map(x => ({...x, data: x.src}))}));
    else if(r.status !== 404) eventsFailed = true;
  }catch(e){ eventsFailed = true; }
  EVENTS = [...shared, ...mine];
}
const saveEvents = () => kvPut('bgs', 'events', localEvents());

/* ---------- 행사 PPT 올리기 (이 기기) ---------- */
async function addEventFiles(files){
  if(!files.length) return;
  const ov = overlay('행사 PPT 읽는 중…', '행사 배경을 찾고 있습니다');
  try{
    const imgs = await readEventFiles(files);
    const ev = {id: 'ev' + Date.now().toString(36), name: files[0].name.replace(/\.pptx?$/i, '').replace(/_+/g, ' ').trim().slice(0, 40) || '매장 행사', added: Date.now(), imgs};
    EVENTS.push(ev);
    if(!await saveEvents()) toast('저장 공간이 부족해 창을 닫으면 사라집니다.');
    else toast(evBgs(ev).length ? '행사 양식을 올렸습니다. 이제 추가하는 상품에 적용됩니다.' : '행사 사인을 올렸습니다.');
    DEF.tpl = 'event'; DEF.ev = ev.id; saveDef(); renderSettings();
  }catch(e){ toast(e.message || 'PPT를 읽지 못했습니다.'); }
  finally{ ov.remove(); }
}
async function removeEvent(ev){
  EVENTS = EVENTS.filter(x => x !== ev); await saveEvents();
  const next = defaultEvent();
  items = items.filter(it => !(it.tpl === 'sign' && it.ev === ev.id));
  items.forEach(it => { if(it.ev === ev.id){ it.ev = next; if(!next) it.tpl = 'basic'; if(isDbl(it)) setFmt(it, 'A4L'); } });
  DEF.ev = next; saveDef(); renderSettings(); renderList(); save(); toast('이 기기에서 행사 양식을 지웠습니다.');
}

/* ---------- 설정 칸의 행사 줄 ---------- */
function eventRowHTML(){
  const cur = evById(DEF.ev), usable = EVENTS.filter(e => evBgs(e).length || evSigns(e).length);
  const label = e => e.name + (e.shared ? ' · 대경 공통' : ' · 이 기기') + (e.until ? ` · ${+e.until.slice(5,7)}/${+e.until.slice(8)}까지` : '');
  return `<div class="setrow"><span class="lab">행사</span>
    ${usable.length ? `<select id="defEv" aria-label="행사 선택">${opt(usable.map(e => [e.id, esc(label(e))]), DEF.ev)}</select>` : ''}
    <button class="btn sm" type="button" id="evUp">행사 PPT 올리기</button>
    ${cur && !cur.shared ? '<button class="btn sm" type="button" id="evDel">이 행사 지우기</button>' : ''}
    ${evSigns(cur).map(s => `<button class="btn sm" type="button" data-sign="${esc(s.id)}">사인 추가 · ${fmtName[s.fmt]}</button>`).join('')}</div>
    <p class="hint" style="margin:0">${usable.length ? '매장 단독행사는 PPT를 올려 쓰세요. 올린 양식은 이 기기에만 보관됩니다.'
      : eventsFailed ? '공통 행사 양식을 불러오지 못했습니다. 새로고침하거나 행사 PPT를 올려 주세요.'
      : '등록된 공통 행사가 없습니다. 행사 PPT를 올리면 이 기기에서 바로 쓸 수 있습니다.'}</p>`;
}
function bindEventRow(){
  const on = (id, f) => { const b = document.getElementById(id); if(b) b.onclick = f; };
  const sel = document.getElementById('defEv');
  if(sel) sel.onchange = () => { DEF.ev = sel.value; saveDef(); renderSettings(); };
  on('evUp', () => document.getElementById('evFile').click());
  on('evDel', e => { const b = e.currentTarget; if(b.dataset.confirm){ void removeEvent(evById(DEF.ev)); return; } b.dataset.confirm = 1; b.textContent = '한 번 더 누르면 지웁니다'; });
  document.querySelectorAll('[data-sign]').forEach(b => b.onclick = () => {
    const s = evImg(evById(DEF.ev), b.dataset.sign);
    addItem({tpl: 'sign', ev: DEF.ev, sign: s.id, paper: s.fmt === 'D' ? 'D' : 'A4', orient: s.fmt === 'P' ? 'P' : 'L'});
  });
}
document.getElementById('evFile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; void addEventFiles(f); };

/* ---------- 「어떤 POP를 쓰나요?」 안내: 눌렀을 때만 보인다 ---------- */
(() => {
  const b = document.getElementById('guideBtn'), box = document.getElementById('guideBox');
  const show = v => { box.hidden = !v; b.setAttribute('aria-expanded', v); };
  b.onclick = () => show(box.hidden);
  document.addEventListener('click', e => { if(!box.hidden && !e.target.closest('.guide')) show(false); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape' && !box.hidden){ show(false); b.focus(); } });
})();
