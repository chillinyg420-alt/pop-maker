'use strict';
/* 행사 PPT에서 POP 배경·사인 꺼내기 — 매장 화면(index.html)과 지역장 전용 올리기(admin.html)가 함께 쓴다 */
/* ---------- 행사 PPT(.ppt·.pptx)에서 배경·사인 이미지 꺼내기 ---------- */
// .pptx: 압축 안의 ppt/media 이미지 / .ppt(구형): 「Pictures」 저장 공간 안의 JPEG·PNG 덩어리
async function extractPptImages(buf){
  const u8=new Uint8Array(buf), out=[];
  const isZip=u8[0]===0x50&&u8[1]===0x4b, isOle=u8[0]===0xd0&&u8[1]===0xcf&&u8[2]===0x11&&u8[3]===0xe0;
  if(!isZip && !isOle) throw new Error('PPT 파일(.ppt 또는 .pptx)만 올릴 수 있습니다.');
  const C=(typeof XLSX!=='undefined'&&XLSX.CFB)||(typeof CFB!=='undefined'&&CFB);
  if(!C) throw new Error('PPT 읽기 도구를 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.');
  const cf=C.read(u8,{type:'array'});
  const asU8=c=>c instanceof Uint8Array?c:new Uint8Array(c);
  if(isZip){                                  // .pptx: 압축 안의 ppt/media 이미지
    cf.FullPaths.forEach((p,i)=>{ const f=cf.FileIndex[i];
      if(/ppt\/media\/[^/]+\.(png|jpe?g)$/i.test(p) && f.content) out.push({bytes:asU8(f.content),type:/png$/i.test(p)?'image/png':'image/jpeg'}); });
    return out;
  }
  const ent=C.find(cf,'Pictures'); if(!ent||!ent.content) return out;   // .ppt(구형): Pictures 안의 JPEG·PNG
  const p=asU8(ent.content); let i=0;
  while(i+8<=p.length){
    const type=p[i+2]|(p[i+3]<<8), len=(p[i+4]|(p[i+5]<<8)|(p[i+6]<<16)|(p[i+7]<<24))>>>0, s=i+8, e=Math.min(p.length,s+len);
    if(len>16){
      for(let k=s;k<Math.min(e,s+80);k++){
        if(p[k]===0xFF&&p[k+1]===0xD8&&p[k+2]===0xFF){ out.push({bytes:p.slice(k,e),type:'image/jpeg'}); break; }
        if(p[k]===0x89&&p[k+1]===0x50&&p[k+2]===0x4E&&p[k+3]===0x47){ out.push({bytes:p.slice(k,e),type:'image/png'}); break; }
      }
    }
    i = len>0 ? e : i+8;
  }
  return out;
}
// 이미지 1장을 분석: 크기 비율로 세로/가로/더블 구분, 큰 흰 박스가 있으면 POP 배경, 없으면 고정 사인
function classifyImage(im,relaxed){
  const w=im.width, h=im.height, r=w/h, long=Math.max(w,h);
  if(long<700) return null;                                   // 로고·작은 이미지는 제외
  let fmt=null;
  if(Math.abs(r-1/Math.SQRT2)<0.07) fmt='P';
  else if(Math.abs(r-Math.SQRT2)<0.12) fmt='L';
  else if(Math.abs(r-2*Math.SQRT2)<0.25) fmt='D';
  if(!fmt && relaxed) fmt='L';
  if(!fmt) return null;                                       // A4 비율이 아니면 상품 사진 등으로 보고 제외
  const sw=200, sh=Math.round(sw*h/w), c=document.createElement('canvas'); c.width=sw; c.height=sh;
  const x=c.getContext('2d'); x.drawImage(im,0,0,sw,sh);
  let d; try{ d=x.getImageData(0,0,sw,sh).data; }catch(e){ return {fmt,kind:'sign',box:null}; }
  // 밝은 무채색(흰색~연회색) 칸 중 가장 큰 덩어리를 가격 박스로 본다
  const N=sw*sh, light=new Uint8Array(N);
  for(let i=0;i<N;i++){ const r_=d[i*4],g=d[i*4+1],b=d[i*4+2], mx=Math.max(r_,g,b), mn=Math.min(r_,g,b); light[i]=(mn>195 && mx-mn<18)?1:0; }
  // 먼저 안쪽이 전부 흰색인 가장 큰 네모를 찾는다 (줄무늬 테두리·기울어진 제목 띠·로고와 겹치지 않는 자리)
  let R={a:0}; const up=new Int32Array(sw+1);
  for(let yy=0;yy<sh;yy++){
    const st=[];
    for(let xx=0;xx<=sw;xx++){
      up[xx] = xx<sw && light[yy*sw+xx] ? up[xx]+1 : 0;
      let left=xx;
      while(st.length && st[st.length-1][1]>=up[xx]){ const [l,hh]=st.pop(); left=l; if(hh*(xx-l)>R.a) R={a:hh*(xx-l),x0:l,x1:xx,y0:yy+1-hh,y1:yy+1}; }
      st.push([left,up[xx]]);
    }
  }
  if(R.a/N>=0.35 && R.a/N<=0.95) return {fmt,kind:'bg',box:[R.x0/sw,R.y0/sh,R.x1/sw,R.y1/sh].map(v=>Math.round(v*1000)/1000)};
  const lab=new Int32Array(N).fill(-1); let best=null;
  for(let i=0;i<N;i++){ if(!light[i]||lab[i]>=0) continue;
    const st=[i]; lab[i]=i; let n=0,x0=sw,x1=0,y0=sh,y1=0;
    while(st.length){ const q=st.pop(), qx=q%sw, qy=(q/sw)|0; n++; if(qx<x0)x0=qx; if(qx>x1)x1=qx; if(qy<y0)y0=qy; if(qy>y1)y1=qy;
      for(const nb of [q-1,q+1,q-sw,q+sw]){ if(nb<0||nb>=N||lab[nb]>=0||!light[nb]) continue; if((nb===q-1&&qx===0)||(nb===q+1&&qx===sw-1)) continue; lab[nb]=i; st.push(nb); } }
    if(!best||n>best.n) best={n,x0,x1:x1+1,y0,y1:y1+1};
  }
  if(!best) return {fmt,kind:'sign',box:null};
  // 박스 위로 붙은 흰 테두리(예: 「추천상품」 스티커 외곽선)는 잘라내고 판단
  const x0=best.x0, x1=best.x1, y1=best.y1; let y0=best.y0;
  const rowClear=yy=>{ let n=0; for(let xx=x0;xx<x1;xx++) if(light[yy*sw+xx]) n++; return n/(x1-x0); };
  while(y0<y1-5 && rowClear(y0)<0.93) y0++;
  let cnt=0; for(let yy=y0;yy<y1;yy++) for(let xx=x0;xx<x1;xx++) if(light[yy*sw+xx]) cnt++;
  const bw=x1-x0, bh=y1-y0, area=bw*bh/N, fill=cnt/(bw*bh);
  const touches=(x0<=1&&x1>=sw-1&&y0<=1&&y1>=sh-1);
  if(area<0.12 || area>0.95 || (!relaxed && (fill<0.8 || touches))) return {fmt,kind:'sign',box:null};
  return {fmt,kind:'bg',box:[x0/sw,y0/sh,x1/sw,y1/sh].map(v=>Math.round(v*1000)/1000),gray:(()=>{const o=(((y0+y1)>>1)*sw+((x0+x1)>>1))*4; return d[o]<235;})()};
}
// 같은 배경이 크기만 달리 여러 장 들어 있으면 가장 큰 것 하나만 남긴다
function aHash(im){
  const c = document.createElement('canvas'); c.width = c.height = 12;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0, 12, 12);
  const d = x.getImageData(0, 0, 12, 12).data, g = [];
  for(let i = 0; i < 144; i++) g.push(d[i*4]*.3 + d[i*4+1]*.59 + d[i*4+2]*.11);
  const m = g.reduce((a, b) => a + b, 0) / 144;
  return g.map(v => v > m ? 1 : 0).join('');
}
const hamming = (a, b) => { let n = 0; for(let i = 0; i < a.length; i++) if(a[i] !== b[i]) n++; return n; };
async function readEventFiles(files){
  if(files.some(f => !/\.pptx?$/i.test(f.name))) throw new Error('행사 PPT 파일(.ppt, .pptx)만 올릴 수 있습니다.');
  await PopTools.script('https://cdn.jsdelivr.net/npm/cfb@1.2.2/dist/cfb.min.js', 'CFB').catch(() => { throw new Error('PPT 읽기 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'); });
  const found = [];
  for(const file of files){
    for(const r of await extractPptImages(await file.arrayBuffer())){
      const url = URL.createObjectURL(new Blob([r.bytes], {type: r.type})), im = new Image();
      try{
        im.src = url; await im.decode();
        const c = classifyImage(im); if(!c) continue;
        const h = aHash(im), dup = found.find(f => f.fmt === c.fmt && hamming(f.h, h) <= 6);
        if(dup && dup.w >= im.width) continue;
        const max = c.fmt === 'D' ? 7016 : 3508, k = Math.min(1, max / Math.max(im.width, im.height)), cv = document.createElement('canvas');
        cv.width = Math.round(im.width*k); cv.height = Math.round(im.height*k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
        const one = {fmt: c.fmt, kind: c.kind, box: c.box, h, w: im.width, data: cv.toDataURL('image/jpeg', .92)};
        if(dup) Object.assign(dup, one); else found.push(one);
      }catch(e){ /* 읽을 수 없는 그림은 건너뜀 */ }
      finally{ URL.revokeObjectURL(url); }
    }
  }
  if(!found.length) throw new Error('PPT에서 A4 크기의 행사 배경을 찾지 못했습니다.');
  return found.map((f, i) => ({id: 'i' + Date.now().toString(36) + i, fmt: f.fmt, kind: f.kind, box: f.box, data: f.data}));
}
