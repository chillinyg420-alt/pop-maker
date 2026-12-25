'use strict';
const byId = id => document.getElementById(id);
const pickedItems = new Set();
// 예전 공동 저장소 연결용 열쇠가 이 기기에 남아 있으면 지운다 (예전 연결 링크로 열어도 저장하지 않음)
try { localStorage.removeItem('popmaker-gh-token'); } catch {}
if (/(^#|&)gh=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
document.querySelectorAll('.pop-dialog [data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());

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
// 사진 찾기: 미리 저장한 사진이 있으면 바로 넣고, 없으면 사진을 찾을 수 있는 사이트를 연다
let productRequest=0;
async function openProductSearch(it){
  const dialog=byId('productDialog'), status=byId('productStatus'), root=byId('productResults'), links=byId('productLinks');
  const request=++productRequest;
  root.replaceChildren(); links.replaceChildren();
  for(const [text,href] of lookupLinks(it)){
    const a=document.createElement('a');
    a.className='btn sm'; a.textContent=text; a.href=href; a.target='_blank'; a.rel='noopener';
    links.append(a);
  }
  if(!dialog.open) dialog.showModal();
  status.textContent='미리 저장된 사진을 찾는 중입니다.';
  if(it.code && await window.PopPrice?.attachPhoto?.(it)){ if(request===productRequest) dialog.close(); renderList(); toast('미리 저장된 상품 사진을 넣었습니다.'); return; }
  if(request!==productRequest) return;
  status.textContent='미리 저장된 사진이 없는 상품입니다. 아래 사이트에서 사진을 저장한 뒤 "파일 선택"으로 넣어 주세요.';
}
async function autoImage(it){
  return Boolean(it.code && await window.PopPrice?.attachPhoto?.(it));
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
    renderList(); save();
    {
      let done=0;
      progress.textContent=`0 / ${added.length} · 상품 사진 불러오는 중`;
      const pending=added.slice();
      const next=async()=>{
        while(pending.length){
          const it=pending.shift();
          await autoImage(it);
          progress.textContent=`${++done} / ${added.length} · 상품 이미지 확인`;
        }
      };
      await Promise.all(Array.from({length:Math.min(8,pending.length)},next));
    }
    renderList(); save();
    const images=added.filter(it=>it.photo).length, review=added.filter(it=>it.labelReview.length).length;
    progress.textContent=`출력 목록 ${added.length}개 추가 · 이미지 ${images}개 삽입 · 확인 필요 ${review}개`+(images<added.length?' · 사진이 없는 상품은 "고치기 → 사진 찾기"로 넣어 주세요.':'')+(failures.length?' · 읽기 실패 '+failures.join(' / '):'');
  }catch(e){ progress.textContent=e.message; }
  finally { await ocr?.close().catch(()=>{}); pick.disabled=take.disabled=false; readingLabels=false; }
}
byId('labelPick').onclick=()=>byId('labelFiles').click();
byId('labelTake').onclick=()=>byId('labelCamera').click();
for(const id of ['labelFiles','labelCamera']){
  byId(id).onchange=e=>{ const files=[...e.target.files]; e.target.value=''; void readLabels(files); };
}
// 찾는 상품이 목록에 없을 때: 직접 입력
const manualBox=byId('manualBox');
function openManual(style){
  manualBox.open=true;
  if(style!=null && !byId('m_style').value) byId('m_style').value=style.toUpperCase();
  manualBox.scrollIntoView({block:'nearest',behavior:'smooth'});
  byId(byId('m_style').value?'m_color':'m_style').focus({preventScroll:true});
}
window.openManual=openManual;
byId('manualForm').addEventListener('submit',e=>{
  e.preventDefault();
  const g=id=>byId(id).value.trim();
  if(!g('m_style')){ toast('스타일번호를 입력해 주세요.'); byId('m_style').focus(); return; }
  if(!toNum(g('m_reg'))){ toast('정상가를 입력해 주세요.'); byId('m_reg').focus(); return; }
  addItem({...DEF,style:g('m_style').toUpperCase(),brand:Number(g('m_brand')),color:g('m_color'),size:g('m_size'),reg:g('m_reg'),sale:g('m_sale')});
  ['m_style','m_color','m_size','m_reg','m_sale'].forEach(id=>{byId(id).value='';});
  byId('m_style').focus();
});
function refreshExportSelection(){
  const size=pickedItems.size;
  const all=byId('pickAll'); all.disabled=!items.length;
  all.checked=items.length>0 && size===items.length; all.indeterminate=size>0 && size<items.length;
  const ep=byId('exportPicked'); ep.hidden=!size; ep.textContent=`선택한 ${size}개만 내보내기`;
}
byId('pickAll').onchange=e=>{
  pickedItems.clear();
  if(e.target.checked) items.forEach(x=>pickedItems.add(x.id));
  listEl.querySelectorAll('[data-picked]').forEach(x=>x.checked=e.target.checked);
  refreshExportSelection();
};
function validateOutput(list){
  if(list.some(it=>(it.tpl==='event' && !evBgs(evById(it.ev)).length) || (it.tpl==='sign' && !evImg(evById(it.ev),it.sign)))) throw new Error('행사 양식을 불러오지 못했습니다. 새로고침하거나 POP 종류를 기본으로 바꿔 주세요.');
  const incomplete=list.filter(it=>{
    if(it.tpl==='sign') return false;
    const regular=toNum(it.reg), sale=toNum(it.sale);
    const priceOnly=it.tpl==='event' && isDbl(it) && !it.photo && !String(it.size??'').trim();
    if(!regular && !(priceOnly && sale)) return true;
    return (regular>0 && sale>regular) || (it.labelSaleExpected && it.labelReview?.length && !sale);
  });
  const old=list.filter(it=>stalePrice(it)).length;
  if(old) throw new Error(`가격이 바뀐 POP ${old}개가 있습니다. 출력 목록에서 새 가격으로 바꾸거나 「그대로 쓰기」를 눌러 주세요.`);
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
