'use strict';
const byId = id => document.getElementById(id);
const pickedItems = new Set();
const apiBase = (() => {
  try {
    const u=new URL(window.POP_CONFIG?.apiBase);
    if(u.protocol==='https:' || u.protocol==='http:' && ['localhost','127.0.0.1'].includes(u.hostname)) return u.href.replace(/\/$/,'');
  } catch {}
  return '';
})();
// Cloudflare 서버 주소가 없으면 GitHub 비공개 저장소 연결(pop-github.js)을 쓴다
const ghStore = !apiBase && window.PopGitHub?.ready() ? window.PopGitHub : null;
const serviceOn = Boolean(apiBase || ghStore);
const asset = p => /^(blob:|data:|https?:)/.test(p||'') ? p : apiBase+p;
const slowNote = () => ghStore ? ' 처음 찾는 상품은 30초~1분 걸립니다.' : '';
async function api(path, options={}) {
  if(ghStore) return ghStore.request(path,options);
  if(!apiBase) throw new Error('공동 서비스 주소가 설정되지 않았습니다.');
  const response=await fetch(apiBase+path,{signal:AbortSignal.timeout(45_000),...options});
  if(!response.ok){
    const info=await response.json().catch(()=>null);
    throw new Error(info?.message || '연결에 실패했습니다. 잠시 후 다시 시도해 주세요.');
  }
  return response;
}
const eventPath = id => '/events/'+encodeURIComponent(id);
function remoteEvent(ev){
  return {...ev,remote:true,imgs:ev.imgs.map(x=>({...x,data:ghStore?'gh:events/'+ev.id+'/'+x.id+'.jpg':apiBase+eventPath(ev.id)+'/'+encodeURIComponent(x.id)+'?v='+ev.updated}))};
}
let eventCursor='', refreshingEvents=false;
function drawShared(){
  const root=byId('sharedEvents');
  root.replaceChildren();
  for(const ev of EVENTS.filter(x=>evBgs(x).length || evSigns(x).length)){
    const row=document.createElement('div');
    row.className='pop-shared-row';
    const name=document.createElement('strong');
    name.textContent=ev.name+(!ev.published && !ev.remote?' (이 기기)':'');
    row.append(name);
    if(evBgs(ev).length){
      const use=document.createElement('button');
      use.type='button'; use.className='btn sm'; use.textContent='행사 양식 선택';
      use.onclick=()=>{
        DEF.tpl='event'; DEF.ev=ev.id; saveDef(); renderSettings();
        byId('h-set').scrollIntoView({behavior:'smooth'});
        toast(ev.name+' 양식을 선택했습니다.');
      };
      row.append(use);
    }
    for(const sign of evSigns(ev)){
      const use=document.createElement('button');
      use.type='button'; use.className='btn sm'; use.textContent='출력 목록에 추가 · '+({D:'더블A4',L:'A4 가로',P:'A4 세로'})[sign.fmt];
      use.onclick=()=>addItem({tpl:'sign',ev:ev.id,sign:sign.id,paper:sign.fmt==='D'?'D':'A4',orient:sign.fmt==='P'?'P':'L'});
      row.append(use);
    }
    root.append(row);
  }
}
async function refreshShared(append=false){
  if(refreshingEvents) return;
  const status=byId('sharedStatus');
  if(!serviceOn){ status.textContent='공동 저장소 연결이 필요합니다. 연결 전 등록한 행사는 이 기기에만 보관됩니다.'; drawShared(); return; }
  refreshingEvents=true;
  status.textContent='공동 행사 목록을 불러오는 중입니다.';
  try{
    const page=await (await api('/events'+(append && eventCursor?'?before='+encodeURIComponent(eventCursor):''))).json();
    const remote=page.events.map(remoteEvent);
    const localIds=new Set(EVENTS.filter(x=>!x.remote).map(x=>x.id));
    const known=new Map(EVENTS.filter(x=>x.remote).map(x=>[x.id,x]));
    for(const ev of remote){ if(!localIds.has(ev.id)) known.set(ev.id,ev); }
    if(!append){
      const ids=new Set(remote.map(x=>x.id));
      // Keep older loaded events available to existing output items. Refresh the latest page.
      const oldest=remote.at(-1)?.added || 0;
      for(const [id,ev] of known) if(!ids.has(id) && (!page.next || ev.added>=oldest)) known.delete(id);
    }
    if(!append){
      const refs=new Set([DEF.ev,...items.filter(x=>x.tpl!=='basic').map(x=>x.ev)]);
      await Promise.all([...refs].filter(id=>id && !known.has(id) && !localIds.has(id)).map(async id=>{
        try{ known.set(id,remoteEvent(await (await api(eventPath(id))).json())); }catch{}
      }));
    }
    EVENTS=[...EVENTS.filter(x=>!x.remote),...known.values()].sort((a,b)=>b.added-a.added);
    eventCursor=page.next;
    byId('sharedMore').hidden=!eventCursor;
    status.textContent=EVENTS.some(ev=>ev.published || ev.remote) ? '누구나 등록하고 출력 목록에 추가할 수 있습니다.' : '등록된 공동 행사가 없습니다.';
    if(DEF.tpl==='event' && !evById(DEF.ev) && EVENTS.length){ DEF.ev=defaultEvent(); saveDef(); }
    renderSettings(); drawShared();
    if(items.some(it=>it.tpl!=='basic')) renderList();
    if(!byId('evPanel').hidden) renderEvPanel();
  }catch(e){ status.textContent=e.message; drawShared(); }
  finally{ refreshingEvents=false; }
}
const eventWrites=new Map();
async function publishEvent(ev){
  if(!serviceOn){ drawShared(); return false; }
  if(!ev.token){ ev.token=crypto.randomUUID(); await saveEvents(); }
  const snapshot={name:ev.name,imgs:ev.imgs.map(x=>({...x}))};
  const task=(eventWrites.get(ev.id)||Promise.resolve()).catch(()=>{}).then(async()=>{
    for(const x of snapshot.imgs){
      if(x.data.length<1_390_000) continue;
      const img=await loadImg(x.data);
      if(!img) throw new Error('행사 이미지를 읽을 수 없습니다.');
      const {width:w,height:h}=img;
      x.data=PopTools.crop(img,0,0,w,h,2800).canvas.toDataURL('image/jpeg',.84);
      if(x.data.length>1_390_000) x.data=PopTools.crop(img,0,0,w,h,2000).canvas.toDataURL('image/jpeg',.8);
    }
    await api(eventPath(ev.id),{method:'PUT',headers:{'Content-Type':'application/json','X-Event-Key':ev.token},body:JSON.stringify(snapshot)});
    ev.published=true; ev.pending=false;
    await saveEvents();
  });
  eventWrites.set(ev.id,task);
  try{
    await task;
    byId('sharedStatus').textContent='공동 행사 POP에 게시했습니다.';
    drawShared();
    return true;
  }catch(e){
    ev.pending=true; await saveEvents();
    byId('sharedStatus').textContent='공동 게시 대기 · '+e.message;
    if(!byId('evPanel').hidden) renderEvPanel();
    return false;
  }finally{ if(eventWrites.get(ev.id)===task) eventWrites.delete(ev.id); }
}
async function removeEvent(ev, button){
  button.disabled=true;
  try{
    await eventWrites.get(ev.id)?.catch(()=>{});
    if(ev.published) await api(eventPath(ev.id),{method:'DELETE',headers:{'X-Event-Key':ev.token}});
    EVENTS=EVENTS.filter(x=>x!==ev); await saveEvents();
    if(!evById(DEF.ev)){ DEF.ev=defaultEvent(); saveDef(); }
    renderEvPanel(); renderSettings(); renderList(); drawShared();
  }catch(e){ toast(e.message); button.disabled=false; }
}
async function addFixedFiles(files){
  if(!files.length) return;
  const ov=overlay('완성 POP 읽는 중…','');
  try{
    const imgs=[], failures=[];
    for(const file of files){
      try{
        const im=await PopTools.openPhoto(file);
        const f=im.width/im.height;
        const fmt=f>2.35?'D':f>=1?'L':'P';
        const data=PopTools.crop(im,0,0,im.width,im.height,fmt==='D'?4400:3508).canvas.toDataURL('image/jpeg',.92);
        imgs.push({id:'i'+crypto.randomUUID(),fmt,kind:'sign',fit:'contain',data,w:im.width,h:im.height});
      }catch{ failures.push(file.name); }
    }
    if(!imgs.length) throw new Error('등록할 이미지를 읽지 못했습니다.');
    const ev={id:'ev'+crypto.randomUUID(),name:files[0].name.replace(/\.[^.]+$/,'').slice(0,60) || '완성 POP',added:Date.now(),imgs};
    EVENTS.unshift(ev); await saveEvents();
    const posted=await publishEvent(ev);
    renderSettings(); drawShared();
    toast((posted?'공동 행사 POP 등록':'이 기기에 보관 · 공동 게시 대기')+' '+imgs.length+'장'+(failures.length?' · 실패 '+failures.length+'장':''));
  }catch(e){ toast(e.message); }
  finally{ ov.remove(); }
}
byId('sharedRegister').onclick=()=>byId('eventFiles').click();
byId('eventFiles').onchange=async e=>{
  const files=[...e.target.files]; e.target.value='';
  const decks=files.filter(f=>/\.pptx?$/i.test(f.name));
  const photos=files.filter(f=>!decks.includes(f));
  if(decks.length) await addPptFiles(decks,null);
  if(photos.length) await addFixedFiles(photos);
};
byId('sharedMore').onclick=()=>refreshShared(true);
byId('sharedManage').onclick=()=>openEvPanel(byId('evPanel').hidden);
let lastSharedFocus=0;
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden && serviceOn && Date.now()-lastSharedFocus>45_000){
    lastSharedFocus=Date.now(); void refreshShared();
  }
});
document.querySelectorAll('.pop-dialog [data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());

function productParams(it, fallback=false){
  const p=new URLSearchParams();
  for(const [k,v] of Object.entries({style:it.style,color:it.color,code:it.code,brand:it.labelBrand||BRANDS[it.brand]?.name,name:it.name,qr:it.qrVerified?'1':'',fallback:fallback?'1':''})){
    if(v) p.set(k,v);
  }
  return p;
}
async function searchProducts(it, fallback=false){
  return (await api('/search?'+productParams(it,fallback))).json();
}
async function readProductImage(candidate){
  const blob=await (await (/^(blob:|data:)/.test(candidate.image)?fetch(candidate.image):api(candidate.image))).blob();
  return fileToDataURL(blob,1500,true);
}
async function putProductImage(it, candidate, searched){
  if(!items.includes(it)) throw new Error('출력 목록에서 빠진 상품입니다.');
  const key=String(productParams(it));
  if(searched!==key) throw new Error('상품 정보가 바뀌었습니다. 다시 검색해 주세요.');
  const photo=await readProductImage(candidate);
  if(!items.includes(it) || key!==String(productParams(it))) throw new Error('상품 정보가 바뀌었습니다. 다시 검색해 주세요.');
  it.photo=photo; it.imageSource=candidate.source; it.imagePage=candidate.page;
  if(candidate.exact){
    if(candidate.brand){ it.labelBrand=candidate.brand; it.brand=matchBrand(candidate.brand); }
    if(candidate.style) it.style=candidate.style;
    if(candidate.color) it.color=candidate.color;
    if(candidate.code) it.code=candidate.code;
    if(candidate.title){
      it.name=candidate.title;
      if(!it.labelBrand){
        const hit=candidate.brand || PopTools.labelFields('',candidate.title.toUpperCase()).brand;
        if(hit){ it.labelBrand=hit; it.brand=matchBrand(hit); }
      }
    }
    if(candidate.style && candidate.color) it.labelReview=it.labelReview?.filter(v=>v!=='품번·컬러 확인') || [];
    if(it.labelBrand) it.labelReview=it.labelReview?.filter(v=>v!=='브랜드 확인') || [];
  }
  // 가격표 사진에서 정상가를 못 읽었으면 같은 상품의 온라인몰 정상가로 채우고 확인 표시를 단다 (0원 출력 방지)
  if(candidate.exact && !toNum(it.reg) && toNum(candidate.reg)){
    it.reg=String(toNum(candidate.reg));
    it.labelReview=[...(it.labelReview||[]).filter(v=>v!=='가격 확인' && v!=='정상가·행사가 확인'),'정상가는 온라인몰 값 · 매장 가격 확인'];
  }
  await kvPut('photos',it.id,photo); save();
}
function lookupLinks(it){
  const visible=[it.style,it.color,it.name].filter(Boolean).join(' ').trim() || it.code || '';
  const q=encodeURIComponent(visible);
  return [
    ['ABC마트',mallURL(it.style||it.code||it.name)],
    ['그랜드스테이지','https://grandstage.a-rt.com/display/search-word/result?searchWord='+encodeURIComponent(it.style||it.code||it.name||'')],
    ['구글 이미지','https://www.google.com/search?tbm=isch&q='+q],
    ['네이버 이미지','https://search.naver.com/search.naver?where=image&query='+q]
  ];
}
function automaticChoices(result){
  const exact=result.candidates.filter(x=>x.exact);
  if(exact.length) return new Set(exact.map(x=>new URL(x.page).searchParams.get('prdtNo'))).size===1 ? exact : [];
  return result.candidates.filter(x=>x.auto).slice(0,2);
}
let productRequest=0;
async function openProductSearch(it, fallback=false){
  const dialog=byId('productDialog'), status=byId('productStatus'), root=byId('productResults'), links=byId('productLinks');
  const request=++productRequest;
  const searched=String(productParams(it));
  root.replaceChildren(); links.replaceChildren();
  for(const [text,href] of lookupLinks(it)){
    const a=document.createElement('a');
    a.className='btn sm'; a.textContent=text; a.href=href; a.target='_blank'; a.rel='noopener';
    links.append(a);
  }
  if(!dialog.open) dialog.showModal();
  status.textContent='ABC마트·그랜드스테이지 상품부터 찾는 중입니다.'+slowNote();
  const still=()=>dialog.open && request===productRequest;
  try{
    const result=await searchProducts(it,fallback);
    if(!still()) return;
    const exact=result.candidates.filter(c=>c.exact);
    if(!fallback){
      for(const candidate of automaticChoices(result)){
        try{
          await putProductImage(it,candidate,searched);
          renderList();
          if(still()) dialog.close();
          toast(candidate.source+' 상품 이미지를 넣었습니다.');
          return;
        }catch{ if(!still()) return; }
      }
    }
    const warnings=result.services.filter(v=>v.state!=='ok').map(v=>v.source+(v.state==='missing'?' 미연결':' 응답 오류'));
    status.textContent=(result.candidates.length?'품번과 컬러를 확인해 사용할 후보를 선택하세요.':'일치하는 상품 이미지를 찾지 못했습니다.')+(warnings.length?' · '+warnings.join(' · '):'');
    for(const c of result.candidates){
      const card=document.createElement('div'); card.className='pop-result';
      const img=document.createElement('img'); img.src=asset(c.image); img.loading='lazy'; img.alt=c.title;
      const title=document.createElement('span'); title.textContent=c.title;
      const info=document.createElement(c.page?'a':'small');
      info.textContent=c.source+(c.exact?' · 일치':'');
      if(c.page){ info.href=c.page; info.target='_blank'; info.rel='noopener'; }
      const apply=document.createElement('button'); apply.className='btn sm'; apply.type='button'; apply.textContent='이 이미지 삽입';
      apply.onclick=async()=>{
        apply.disabled=true;
        try{ await putProductImage(it,c,searched); renderList(); if(still()) dialog.close(); toast(c.source+' 상품 이미지를 넣었습니다.'); }
        catch(e){ if(still()) status.textContent=e.message; apply.disabled=false; }
      };
      card.append(img,title,info,apply); root.append(card);
    }
    if(exact.length && !fallback){
      const more=document.createElement('button'); more.type='button'; more.className='btn sm'; more.textContent='구글·네이버 후보도 보기';
      more.onclick=()=>openProductSearch(it,true); links.prepend(more);
    }
  }catch(e){ if(still()) status.textContent=e.message; }
}
async function autoImage(it){
  if(it.code && await window.PopPrice?.attachPhoto?.(it)) return true;
  if(!serviceOn || !(it.style || it.name || it.code)) return false;
  const searched=String(productParams(it));
  try{
    const result=await searchProducts(it);
    for(const c of automaticChoices(result)){
      try{ await putProductImage(it,c,searched); return true; }
      catch{}
    }
  }catch{}
  return false;
}
let readingLabels=false;
// 이번 주 상품 목록(가격표+매장 재고)에 같은 상품이 있으면 품번·컬러·상품명·브랜드는 목록 값을 쓴다.
// 상품코드를 못 읽었으면 품번+컬러가 하나로 맞을 때 그 상품으로 본다.
// 가격: 사진에서 못 읽었으면 이번 주 가격으로 채우고, 읽은 가격이 다르면 확인 표시를 단다.
function withPriceList(product,reviews,brand){
  const P=window.PopPrice;
  const hit=P && ((product.code && P.byCode(product.code)) || P.byStyleColor?.(product.style,product.color));
  if(!hit) return {product,reviews,brand};
  const L=P.toItem(hit), next={...product};
  let list=reviews.filter(r=>r!=='품번·컬러 확인' && r!=='브랜드 확인');
  next.code=L.code||next.code; next.style=L.style||next.style; next.color=L.color||next.color; next.name=L.name||next.name;
  if(L.labelBrand){ next.brand=L.labelBrand; brand=L.brand; }
  if(!next.size && L.size){ next.size=L.size; list=list.filter(r=>r!=='사이즈 범위·단위 확인'); }
  const priceFlag=r=>r==='가격 확인'||r==='정상가·행사가 확인';
  if(!toNum(next.reg) || list.some(priceFlag)){ next.reg=L.reg; next.sale=L.sale; list=list.filter(r=>!priceFlag(r)); }
  else if(String(toNum(next.reg))!==String(L.reg) || String(toNum(next.sale)||'')!==String(L.sale||'')) list.push('매장 가격표와 이번 주 가격 다름 · 확인');
  return {product:next,reviews:list,brand};
}
async function readLabels(files){
  if(!files.length || readingLabels) return;
  readingLabels=true;
  const progress=byId('labelProgress');
  const pick=byId('labelPick'), take=byId('labelTake');
  pick.disabled=take.disabled=true; progress.hidden=false; progress.textContent='가격표 인식 도구를 준비하는 중입니다.';
  const failures=[], added=[];
  let ocr;
  try{
    ocr=await PopTools.makeOCR();
    const settings={...DEF};
    for(const [index,file] of files.entries()){
      progress.textContent=`${index+1} / ${files.length} · ${file.name} 읽는 중`;
      try{
        const data=await ocr.recognize(file);
        let {reviews,...product}=data;
        if(!product.style && !product.code && !product.reg && !product.size) throw new Error('가격표 정보를 찾지 못했습니다.');
        let brand=matchBrand(product.brand);
        ({product,reviews,brand}=withPriceList(product,reviews,brand));
        added.push(addItem({...settings,...product,brand,labelBrand:product.brand,labelReview:reviews},true));
      }catch(e){ failures.push(file.name+' · '+e.message); }
    }
    for(const it of items.filter(x=>x.example)) if(added.length) pickedItems.delete(it.id);
    if(added.length) items=items.filter(x=>!x.example);
    renderList(); save();
    if(serviceOn){
      let done=0;
      progress.textContent=`0 / ${added.length} · 상품 이미지 검색 중`+slowNote();
      const pending=added.slice();
      const next=async()=>{
        while(pending.length){
          const it=pending.shift();
          await autoImage(it);
          progress.textContent=`${++done} / ${added.length} · 상품 이미지 확인`;
        }
      };
      await Promise.all(Array.from({length:Math.min(ghStore?20:3,pending.length)},next));
    }
    renderList(); save();
    const images=added.filter(it=>it.photo).length, review=added.filter(it=>it.labelReview.length).length;
    progress.textContent=`출력 목록 ${added.length}개 추가 · 이미지 ${images}개 삽입 · 확인 필요 ${review}개`+(!serviceOn?' · 자동 이미지 검색은 공동 저장소 연결 후 사용할 수 있습니다.':'')+(failures.length?' · 읽기 실패 '+failures.join(' / '):'');
  }catch(e){ progress.textContent=e.message; }
  finally { await ocr?.close().catch(()=>{}); pick.disabled=take.disabled=false; readingLabels=false; }
}
byId('labelPick').onclick=()=>byId('labelFiles').click();
byId('labelTake').onclick=()=>byId('labelCamera').click();
for(const id of ['labelFiles','labelCamera']){
  byId(id).onchange=e=>{ const files=[...e.target.files]; e.target.value=''; void readLabels(files); };
}
const manualStyle=byId('m_style'), manualStatus=byId('manualStatus'), manualChoices=byId('manualChoices');
let manualTimer=null, manualVersion=0, manualProduct=null, manualImage='', manualBusy=false;
const manualFields=['m_color','m_size','m_reg','m_sale'];
function clearManualSelection(){
  manualVersion++;
  manualBusy=false;
  byId('manualSearch').disabled=false;
  manualProduct=null; manualImage='';
  byId('manualPhoto').hidden=true; byId('manualPhotoPreview').removeAttribute('src');
  manualChoices.replaceChildren();
}
function manualFilled(candidate){
  manualProduct=candidate;
  if(candidate.official || candidate.externalData){
    if(candidate.brand) byId('m_brand').value=matchBrand(candidate.brand);
    if(candidate.color) byId('m_color').value=candidate.color;
    if(candidate.size) byId('m_size').value=candidate.size;
    if(candidate.reg) byId('m_reg').value=candidate.reg;
    if(candidate.sale && candidate.reg && candidate.sale<candidate.reg) byId('m_sale').value=candidate.sale;
  }else if(candidate.brand) byId('m_brand').value=matchBrand(candidate.brand);
}
async function applyManualResult(candidate,version){
  if(version!==manualVersion) return;
  manualChoices.replaceChildren();
  manualFilled(candidate);
  manualStatus.textContent='상품 정보를 채웠습니다. 사진을 넣는 중입니다.';
  try{
    const photo=await readProductImage(candidate);
    if(version!==manualVersion) return;
    manualImage=photo;
    byId('manualPhotoPreview').src=photo; byId('manualPhoto').hidden=false;
    byId('manualSource').textContent=[candidate.title,candidate.source].filter(Boolean).join(' · ');
    manualStatus.textContent=candidate.reg?'상품 정보와 사진을 채웠습니다. 매장 가격을 확인하세요.':'상품 사진을 넣었습니다. 매장 가격을 직접 확인해 주세요.';
  }catch(e){
    if(version===manualVersion) throw e;
  }
}
function showManualChoices(candidates,version){
  manualChoices.replaceChildren();
  for(const c of candidates.slice(0,8)){
    const button=document.createElement('button'); button.type='button'; button.className='btn pop-result';
    const image=document.createElement('img'); image.alt=''; image.src=asset(c.image); image.loading='lazy';
    const title=document.createElement('span'); title.textContent=[c.title,c.color,c.source].filter(Boolean).join(' · ');
    button.append(image,title);
    button.onclick=async()=>{
      manualBusy=true;
      try{ await applyManualResult(c,version); }
      catch{ if(version===manualVersion) manualStatus.textContent='상품 정보가 채워졌습니다. 사진은 목록에서 다시 찾거나 파일을 넣을 수 있습니다.'; }
      finally{ if(version===manualVersion) manualBusy=false; }
    };
    manualChoices.append(button);
  }
}
// 이번 주 상품 목록(가격표+매장 재고)에서 먼저 찾는다
function fillFromPriceList(input){
  const hits=window.PopPrice?.byStyle(input)||[];
  if(!hits.length) return false;
  const fill=d=>{
    const L=PopPrice.toItem(d);
    manualChoices.replaceChildren();
    manualProduct={style:L.style,code:L.code,title:L.name,brand:L.labelBrand,source:'이번 주 가격표'};
    byId('m_brand').value=L.brand; byId('m_color').value=L.color; byId('m_size').value=L.size;
    byId('m_reg').value=L.reg; byId('m_sale').value=L.sale;
    manualStatus.textContent='이번 주 가격표에서 채웠습니다 · '+[L.labelBrand,L.name].filter(Boolean).join(' ')+(L.size?'':' · 사이즈는 직접 입력');
  };
  if(hits.length===1){ fill(hits[0]); return true; }
  clearManualSelection();
  manualStatus.textContent=`이번 주 가격표에 ${hits.length}개 있습니다. 컬러를 골라 주세요.`;
  for(const d of hits){
    const b=document.createElement('button'); b.type='button'; b.className='btn sm';
    b.textContent=[d.style,d.color,won(d.sale&&d.sale<d.reg?d.sale:d.reg)+'원'].filter(Boolean).join(' · ');
    b.onclick=()=>fill(d);
    manualChoices.append(b);
  }
  return true;
}
async function runManualSearch(){
  clearTimeout(manualTimer);
  const input=manualStyle.value.trim();
  if(PopTools.norm(input).length<4){ manualStatus.textContent='스타일번호 또는 상품코드를 입력하세요.'; return; }
  if(fillFromPriceList(input)) return;
  if(!serviceOn){ manualStatus.textContent='상품 검색은 공동 저장소 연결 후 쓸 수 있습니다. 정보는 직접 입력할 수 있습니다.'; return; }
  clearManualSelection();
  const version=manualVersion;
  byId('manualSearch').disabled=true; manualBusy=true;
  manualStatus.textContent='ABC마트·그랜드스테이지 상품부터 찾는 중입니다.'+slowNote();
  try{
    const isProductCode=/^(?:0\d{6}|101\d{7})$/.test(input);
    const result=await searchProducts({style:isProductCode?'':input,code:isProductCode?input:'',qrVerified:isProductCode});
    if(version!==manualVersion) return;
    const automatic=automaticChoices(result);
    for(const c of automatic){
      try{ await applyManualResult(c,version); return; }
      catch{ if(version!==manualVersion) return; }
    }
    if(result.candidates.length) showManualChoices(result.candidates,version);
    const missing=result.services?.filter(x=>x.state!=='ok').map(x=>x.source).join('·');
    manualStatus.textContent=(result.candidates.length?'상품과 컬러를 확인하고 선택하세요.':'일치 상품을 찾지 못했습니다. 아래 칸을 직접 입력할 수 있습니다.')+(missing?' · '+missing+' 연결 상태 확인':'');
  }catch(e){ if(version===manualVersion) manualStatus.textContent=e.message; }
  finally{ if(version===manualVersion){ manualBusy=false;byId('manualSearch').disabled=false; } }
}
manualStyle.addEventListener('input',()=>{
  clearTimeout(manualTimer); clearManualSelection();
  manualFields.forEach(id=>{byId(id).value='';});
  manualStatus.textContent='품번 입력을 마치면 자동으로 찾습니다.';
  if(PopTools.norm(manualStyle.value).length>=4) manualTimer=setTimeout(runManualSearch,650);
});
manualStyle.addEventListener('keydown',e=>{ if(e.key==='Enter'){e.preventDefault(); void runManualSearch();} });
byId('manualSearch').onclick=()=>void runManualSearch();
byId('manualForm').addEventListener('submit',async e=>{
  e.preventDefault();
  if(manualBusy){ toast('상품 검색이 끝난 뒤 추가해 주세요.'); return; }
  if(!manualStyle.value.trim()){ toast('스타일번호 또는 상품코드를 입력해 주세요.'); return; }
  const data=manualProduct, image=manualImage;
  const g=id=>byId(id).value.trim();
  for(const example of items.filter(x=>x.example)) pickedItems.delete(example.id);
  items=items.filter(x=>!x.example);
  const it=addItem({style:data?.style||g('m_style'),code:data?.code||'',name:data?.title||'',labelBrand:data?.brand||'',brand:Number(g('m_brand')),color:g('m_color'),size:g('m_size'),reg:g('m_reg'),sale:g('m_sale'),photo:image||null,imageSource:image?data?.source||'':'',imagePage:image?data?.page||'':''});
  if(image) await kvPut('photos',it.id,image);
  else if(serviceOn){ void autoImage(it).then(added=>{if(added){ renderList(); toast('상품 이미지를 추가했습니다.'); }}); }
  clearTimeout(manualTimer); clearManualSelection();
  [manualStyle,...manualFields.map(byId)].forEach(el=>{el.value='';});
  manualStatus.textContent='품번을 입력하면 상품 정보와 사진을 찾습니다.';
  manualStyle.focus();
});
function refreshExportSelection(){
  const size=pickedItems.size;
  const all=byId('pickAll'); all.disabled=!items.length;
  all.checked=items.length>0 && size===items.length; all.indeterminate=size>0 && size<items.length;
  byId('pickCount').textContent=size?'선택 '+size+'개':'';
  byId('exportPicked').disabled=!size; byId('exportAll').disabled=!items.length;
}
byId('pickAll').onchange=e=>{
  pickedItems.clear();
  if(e.target.checked) items.forEach(x=>pickedItems.add(x.id));
  listEl.querySelectorAll('[data-picked]').forEach(x=>x.checked=e.target.checked);
  refreshExportSelection();
};
function validateOutput(list){
  const incomplete=list.filter(it=>{
    if(it.tpl==='sign') return false;
    const regular=toNum(it.reg), sale=toNum(it.sale);
    const priceOnly=it.tpl==='event' && isDbl(it) && !it.photo && !String(it.size??'').trim();
    if(!regular && !(priceOnly && sale)) return true;
    return (regular>0 && sale>regular) || (it.labelSaleExpected && it.labelReview?.length && !sale);
  });
  if(incomplete.length) throw new Error('가격을 확인해 주세요 · '+incomplete.map(x=>x.style||x.name||x.code||('목록 '+(items.indexOf(x)+1)+'번')).slice(0,5).join(', '));
}
async function createPDF(list, onProgress){
  validateOutput(list);
  if(!window.jspdf) throw new Error('PDF 도구를 불러오지 못했습니다.');
  const sheets=buildSheets(list);
  const pdf=new window.jspdf.jsPDF({orientation:sheets[0].orient==='P'?'portrait':'landscape',unit:'mm',format:'a4',compress:true});
  const c=document.createElement('canvas');
  for(const [i,sheet] of sheets.entries()){
    onProgress(i+1,sheets.length);
    await renderSheet(sheet,c);
    const pt=sheet.orient==='P';
    if(i) pdf.addPage('a4',pt?'portrait':'landscape');
    pdf.addImage(c.toDataURL('image/jpeg',.93),'JPEG',0,0,pt?210:297,pt?297:210,undefined,'FAST');
    await new Promise(r=>setTimeout(r,0));
  }
  c.width=c.height=1;
  return new File([pdf.output('blob')],`POP_${stamp()}_${sheets.length}장.pdf`,{type:'application/pdf'});
}
let exportList=[], exportFiles=[], exportGeneration=0;
const exportDialog=byId('exportDialog'), exportStatus=byId('exportStatus');
function showExport(list){
  if(!list.length) return;
  exportList=list.slice();
  byId('exportFormat').value='pdf';
  exportDialog.showModal(); void prepareExport();
}
byId('exportPicked').onclick=()=>showExport(items.filter(it=>pickedItems.has(it.id)));
byId('exportAll').onclick=()=>showExport(items);
byId('exportFormat').onchange=()=>prepareExport();
exportDialog.addEventListener('close',()=>{ exportGeneration++; exportFiles=[]; });
async function prepareExport(){
  const version=++exportGeneration;
  const active=()=>exportDialog.open && version===exportGeneration;
  const system=byId('systemShare'), download=byId('exportDownload');
  system.disabled=download.disabled=true; exportFiles=[];
  const png=byId('exportFormat').value==='png';
  const list=exportList.slice();
  try{
    validateOutput(list);
    const files=[];
    if(png){
      const c=document.createElement('canvas');
      for(const [i,it] of list.entries()){
        if(!active()) return;
        exportStatus.textContent=`PNG ${i+1} / ${list.length} 만드는 중`;
        await renderItem(it,c,it.paper==='A5'?PRINT_H:PRINT_W);
        const blob=await new Promise(r=>c.toBlob(r,'image/png'));
        if(!blob) throw new Error('이미지를 만들지 못했습니다.');
        files.push(new File([blob],`POP_${i+1}_${safe(it.style||itemTitle(it))||'상품'}.png`,{type:'image/png'}));
      }
      c.width=c.height=1;
    }else{
      files.push(await createPDF(list,(i,n)=>{ if(active()) exportStatus.textContent=`인쇄용 PDF ${i} / ${n}장 만드는 중`; }));
    }
    if(!active()) return;
    exportFiles=files;
    system.disabled=!navigator.canShare?.({files});
    download.disabled=false;
    exportStatus.textContent=`${list.length}개 POP 준비 완료`+(system.disabled?' · 이 브라우저에서는 파일을 다운로드할 수 있습니다.':' · 공유 메뉴에서 받을 앱을 선택하세요.');
  }catch(e){ if(active()) exportStatus.textContent=e.message; }
}
byId('systemShare').onclick=async()=>{
  try{ await navigator.share({files:exportFiles,title:'ABC마트 POP'}); }
  catch(e){ if(e.name!=='AbortError') exportStatus.textContent='공유 앱에 전달하지 못했습니다. 파일 다운로드를 이용해 주세요.'; }
};
byId('exportDownload').onclick=async()=>{
  if(!exportFiles.length) return;
  if(exportFiles.length===1){ await offerFile(exportFiles[0].name,exportFiles[0]); return; }
  const button=byId('exportDownload'), files=exportFiles.slice();
  button.disabled=true;
  try{
    const Zip=await PopTools.script('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js','JSZip');
    const zip=new Zip();
    for(const f of files) zip.file(f.name,await f.arrayBuffer());
    await offerFile('POP_'+stamp()+'_이미지.zip',await zip.generateAsync({type:'blob'}));
  }catch(e){ exportStatus.textContent=e.message; }
  finally{ if(exportDialog.open && files[0]===exportFiles[0]) button.disabled=false; }
};
// ── 공동 저장소(GitHub 비공개 저장소) 연결 화면 ──
(()=>{
  const gh=window.PopGitHub, dlg=byId('ghDialog');
  if(!gh || !dlg || apiBase){ byId('ghOpen')?.remove(); return; }
  const draw=()=>{
    const on=gh.ready();
    byId('ghOn').hidden=!on; byId('ghOff').hidden=on;
    byId('ghState').textContent=on?'✓ 이 기기는 공동 저장소에 연결되어 있습니다.':'이 기기는 아직 연결되지 않았습니다.';
    byId('ghOpen').textContent=on?'공동 저장소 연결됨 ✓':'공동 저장소 연결';
  };
  byId('ghOpen').onclick=()=>{ draw(); dlg.showModal(); };
  byId('ghConnect').onclick=async()=>{
    const b=byId('ghConnect'); b.disabled=true; byId('ghState').textContent='열쇠를 확인하는 중입니다.';
    try{
      await gh.connect(byId('ghToken').value); byId('ghToken').value='';
      byId('ghState').textContent='✓ 연결했습니다. 화면을 새로 불러옵니다.';
      setTimeout(()=>location.reload(),700);
    }catch(e){ byId('ghState').textContent=e.message; b.disabled=false; }
  };
  byId('ghToken').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); byId('ghConnect').click(); } });
  byId('ghShare').onclick=async()=>{
    const url=gh.link();
    if(navigator.share){
      try{ await navigator.share({title:'POP MAKER 공동 저장소 연결',text:'POP MAKER 공동 저장소 연결 링크 (직원만)',url}); return; }
      catch(e){ if(e.name==='AbortError') return; }
    }
    try{ await navigator.clipboard.writeText(url); toast('연결 링크를 복사했습니다. 매장 단톡방에 붙여 넣어 주세요.'); }
    catch{ window.prompt('아래 링크를 복사해 주세요.',url); }
  };
  byId('ghOffBtn').onclick=()=>{
    if(!confirm('이 기기의 공동 저장소 연결을 해제할까요?')) return;
    gh.disconnect(); location.reload();
  };
  draw();
  if(window.__popGhJustConnected) setTimeout(()=>toast('공동 저장소에 연결했습니다.'),300);
})();
