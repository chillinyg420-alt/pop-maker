'use strict';
const PopTools = (() => {
  const scripts = new Map();
  const norm = s => String(s || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9가-힣]/g,'');
  const cdn = 'https://cdn.jsdelivr.net/npm/';
  function script(url, global) {
    if (window[global]) return Promise.resolve(window[global]);
    if (scripts.has(url)) return scripts.get(url);
    const pending = new Promise((resolve,reject) => {
      const el=document.createElement('script');
      el.src=url;
      el.onload=()=>window[global] ? resolve(window[global]) : reject(new Error('인식 도구를 열 수 없습니다.'));
      el.onerror=()=>reject(new Error('인식 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'));
      document.head.append(el);
    }).catch(e=>{ scripts.delete(url); throw e; });
    scripts.set(url,pending);
    return pending;
  }
  async function openPhoto(file) {
    const url=URL.createObjectURL(file);
    const image=new Image();
    image.src=url;
    try { await image.decode(); return image; }
    catch { throw new Error('사진을 열 수 없습니다. JPG, PNG 또는 WebP로 다시 선택해 주세요.'); }
    finally { URL.revokeObjectURL(url); }
  }
  function crop(image, x, y, w, h, max=1800) {
    const X=Math.max(0,Math.floor(x)), Y=Math.max(0,Math.floor(y));
    const W=Math.max(1,Math.min(image.width-X,Math.ceil(w+x-X)));
    const H=Math.max(1,Math.min(image.height-Y,Math.ceil(h+y-Y)));
    const scale=Math.min(1,max/Math.max(W,H));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(W*scale)); canvas.height=Math.max(1,Math.round(H*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,X,Y,W,H,0,0,canvas.width,canvas.height);
    return {canvas,ctx,X,Y,scale};
  }
  function qrCode(raw) {
    raw=String(raw||'').trim();
    // 매장 가격표 QR의 상품 식별자는 0150 뒤에 있는 7자리 코드다.
    let code=(raw.match(/^0150(\d{7})$/) || raw.match(/^((?:101)\d{7}|\d{7})$/))?.[1] || '';
    try {
      const url=new URL(raw);
      const id=url.searchParams.get('prdtNo');
      if (/(^|\.)a-rt\.com$/.test(url.hostname) && /^(\d{7}|\d{10})$/.test(id||'')) code=id;
    } catch {}
    return code.length===10 ? code.slice(3) : code;
  }
  // 휴대폰 사진은 크게 키우면 오히려 QR을 놓친다. 작은 크기부터 넓은 범위를 먼저 본다.
  function findQR(image, jsQR, areas) {
    if (!jsQR) return null;
    const {width:w,height:h}=image;
    const tries=areas || [
      [0,0,w,h,700],[0,h*.3,w,h*.6,700],[w*.1,h*.5,w*.5,h*.4,700],[0,h*.4,w*.6,h*.5,700],
      [0,0,w,h,1000],[0,h*.3,w,h*.6,1000],[0,h*.55,w*.5,h*.3,700],[0,0,w,h,1400],[0,h*.3,w,h*.6,1500]
    ];
    for (const area of tries) {
      const {canvas,ctx,X,Y,scale}=crop(image,...area);
      const qr=jsQR(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,{inversionAttempts:'attemptBoth'});
      if (!qr) continue;
      const q=qr.location;
      const dx=(q.topRightCorner.x+q.bottomRightCorner.x-q.topLeftCorner.x-q.bottomLeftCorner.x)/2;
      const dy=(q.bottomLeftCorner.y+q.bottomRightCorner.y-q.topLeftCorner.y-q.topRightCorner.y)/2;
      if (dx>12 && dy>12) return {x:X+q.topLeftCorner.x/scale,y:Y+q.topLeftCorner.y/scale,w:dx/scale,h:dy/scale,code:qrCode(qr.data)};
    }
    return null;
  }
  // 가격표에 인쇄된 브랜드 글자만 본다. 상품명으로 브랜드를 짐작하지 않는다.
  const brandWords=[
    ['NEW BALANCE',/\bNEW\s*BALANCE\b/], ['ABC SELECT',/\bABC[\s-]*MART\b|\bABC\s*SELECT\b/],
    ['NIKE',/\bNIKE\b|\bJORDAN\b/], ['ADIDAS',/\bADIDAS\b/], ['ASICS',/\bASICS\b/],
    ['DR.MARTENS',/\bDR\.?\s*MARTENS\b/], ['HUSH PUPPIES',/\bHUSH\s*PUPPIES\b/], ['RED WING',/\bRED\s*WING\b/],
    ['HOKA',/\bHOKA\b/], ['ON',/\bON\s+RUNNING\b/]
  ];
  function brandOf(text) {
    const t=String(text||'').normalize('NFKC').toUpperCase();
    const hit=brandWords.find(([,p])=>p.test(t));
    if(hit) return hit[0];
    const names=(window.POP_BRANDS||[]).map(b=>b.name.replace(/\s*\(.*\)$/,'')).filter(n=>/^[A-Z][A-Z .&-]{2,}$/.test(n) && n!=='ABC-MART 공용');
    return names.sort((a,b)=>b.length-a.length).find(n=>new RegExp('(^|[^A-Z])'+n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s*')+'([^A-Z]|$)').test(t)) || '';
  }
  function labelFields(text, broad) {
    const clean=String(text||'').normalize('NFKC').replace(/[‐‑–—−〜～]/g,'~').toUpperCase();
    const lines=clean.split('\n').map(x=>x.trim().replace(/^[^A-Z0-9]+|[^A-Z0-9)]{2,}$/g,'')).filter(Boolean);
    const sizePat=/\b([1-3]\d{2})\s*[~\-]\s*([1-3]\d{2})\s*(?:\(\s*(5|10|15|20)\s*\))?/;
    const idx=lines.findIndex(x=>sizePat.test(x));
    const size=(idx>=0 ? lines[idx] : broad).match(sizePat);
    const before=lines.slice(0,idx>=0?idx:lines.length);
    const stylePat=/^[A-Z\d-]{4,24}$/;
    const styleLine=before.findIndex(x=>stylePat.test(x) && /\d/.test(x) && x.replace(/\D/g,'').length>=3 && !/^0\d{6}$/.test(x));
    const style=styleLine<0?'':before[styleLine];
    const color=styleLine<0?'':(before.slice(styleLine+1).find(x=>x!==style && /^[A-Z0-9][ A-Z0-9/._-]{1,38}$/.test(x) && !/^(MAN|WOMAN|SALE|WALKING|LIFE STYLE|NEW ARRIVAL)$/.test(x)) || '');
    const name=styleLine===0 && before[1]===style ? style : before.slice(0,styleLine<0?undefined:styleLine).filter(x=>/[A-Z]{3}/.test(x) && x.length>=6 && !/^(SKECHERS|ABC.MART|NEW ARRIVAL|SPECIAL PRICE|LIFE STYLE|WALKING)$/.test(x)).at(-1) || (style && before[styleLine+1]===style ? style : '');
    const brand=brandOf(clean+'\n'+broad);
    const sizeText=size && Number(size[1])<=Number(size[2]) ? size[1]+'~'+size[2]+(size[3]?' ('+size[3]+')':'') : '';
    const codes=String(broad).match(/\b0\d{6}\b/g) || [];
    return {style,color,size:sizeText,name,brand,code:codes.at(-1)||''};
  }
  function money(text) {
    const answers=[];
    for (const line of String(text).split('\n')) {
      const t=line.replace(/^[^\d]*?(?:[₩Ww]|\\)\s*/,'').replace(/[oO]/g,'0');
      for (const match of t.matchAll(/(?<!\d)([1-9]\d{0,2})\s*[,\. ]\s*(\d{3})(?!\d)|(?<!\d)([1-9]\d{4,5})(?!\d)/g)) {
        const v=Number(match[3] || match[1]+match[2]);
        if (v>=1000 && v<=999000 && v%100===0) answers.push(v);
      }
    }
    return [...new Set(answers)];
  }
  function redBand(area, qr) {
    const {canvas,ctx}=area;
    const {width:w,height:h}=canvas;
    const rgba=ctx.getImageData(0,0,w,h).data;
    const rows=[];
    for(let y=0;y<h;y++){
      let left=w,right=0,count=0;
      for(let x=0;x<w;x++){
        const i=(y*w+x)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];
        if(r>105 && r>g*1.46+16 && r>b*1.35+12){ left=Math.min(left,x); right=x; count++; }
      }
      if(count>w*.27 && right-left>w*.38) rows.push({y,left,right});
    }
    if(rows.length<h*.09) return null;
    const segments=[];
    for(const row of rows){
      const segment=segments.at(-1);
      if(segment && row.y-segment.at(-1).y<7) segment.push(row); else segments.push([row]);
    }
    const group=segments.sort((a,b)=>b.length-a.length)[0];
    const top=group[0].y,bottom=group.at(-1).y;
    if(bottom-top<Math.max(15,qr.h*area.scale*.18)) return null;
    const left=Math.max(0,Math.min(...group.map(x=>x.left))-5);
    const right=Math.min(w,Math.max(...group.map(x=>x.right))+6);
    const rect={left,right,top,bottom};
    const clipped=crop(canvas,left,top,right-left,bottom-top+1);
    const pixels=clipped.ctx.getImageData(0,0,clipped.canvas.width,clipped.canvas.height);
    for(let i=0;i<pixels.data.length;i+=4){
      const [r,g,b]=[pixels.data[i],pixels.data[i+1],pixels.data[i+2]];
      const white=r>106 && g>98 && b>79 && g>r*.7 && b>r*.53;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=white?0:255;
    }
    clipped.ctx.putImageData(pixels,0,0);
    return {...rect, digits:clipped.canvas};
  }
  function pad(canvas, n=14) {
    const out=document.createElement('canvas');
    out.width=canvas.width+2*n; out.height=canvas.height+2*n;
    const ctx=out.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,out.width,out.height);ctx.drawImage(canvas,n,n);
    return out;
  }
  function enlarge(canvas, target=580){
    if(canvas.width>=target) return canvas;
    const out=document.createElement('canvas');
    const scale=Math.min(3,target/canvas.width);
    out.width=Math.round(canvas.width*scale);out.height=Math.round(canvas.height*scale);
    const ctx=out.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';ctx.drawImage(canvas,0,0,out.width,out.height);
    return out;
  }
  function highContrast(canvas){
    const out=enlarge(canvas,620);
    const ctx=out.getContext('2d',{willReadFrequently:true});
    const image=ctx.getImageData(0,0,out.width,out.height);
    for(let i=0;i<image.data.length;i+=4){
      const light=.25*image.data[i]+.55*image.data[i+1]+.2*image.data[i+2];
      const v=Math.max(0,Math.min(255,(light-82)*2.15));
      image.data[i]=image.data[i+1]=image.data[i+2]=v;
    }
    ctx.putImageData(image,0,0);return out;
  }
  function eraseStrike(canvas){
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const w=canvas.width,h=canvas.height;
    const image=ctx.getImageData(0,0,w,h);
    const original=image.data.slice();
    const dark=(x,y)=>{
      const i=(y*w+x)*4;
      return original[i]+original[i+1]+original[i+2]<360;
    };
    // 지워진 획을 만들지 않도록 취소선 양옆에 세로획이 이어지는 픽셀은 남긴다.
    for(let y=2;y<h-2;y++){
      let x=0;
      while(x<w){
        if(!dark(x,y)){ x++; continue; }
        const start=x;
        while(x<w && dark(x,y)) x++;
        if(x-start<w*.26) continue;
        const dy=Math.max(3,Math.min(8,Math.round(h*.07)));
        if(y<dy || y>=h-dy) continue;
        for(let i=start;i<x;i++){
          if(dark(i,y-dy) || dark(i,y+dy)) continue;
          const j=(y*w+i)*4;
          image.data[j]=image.data[j+1]=image.data[j+2]=255;
        }
      }
    }
    ctx.putImageData(image,0,0);
    return canvas;
  }
  // crop()과 달리 작은 글씨를 키워서 읽을 수 있도록 확대도 허용한다.
  function scaledCanvas(source, x, y, w, h, k) {
    const sw=source.naturalWidth||source.width, sh=source.naturalHeight||source.height;
    const X=Math.max(0,Math.floor(x)), Y=Math.max(0,Math.floor(y));
    const W=Math.max(1,Math.min(sw-X,Math.ceil(w+x-X))), H=Math.max(1,Math.min(sh-Y,Math.ceil(h+y-Y)));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(W*k)); canvas.height=Math.max(1,Math.round(H*k));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='white'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality='high'; ctx.drawImage(source,X,Y,W,H,0,0,canvas.width,canvas.height);
    return canvas;
  }
  function scaled(image, x, y, w, h, k) {
    const canvas=scaledCanvas(image,x,y,w,h,k);
    return {canvas,ctx:canvas.getContext('2d',{willReadFrequently:true}),X:Math.max(0,Math.floor(x)),Y:Math.max(0,Math.floor(y)),scale:k};
  }
  const wordsOf=result=>(result.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>l.words||[]))).filter(w=>w.text.trim());
  // 글자 덩어리를 같은 높이·같은 크기·가까운 간격끼리 묶어 한 줄(구간)로 만든다.
  function lines(words) {
    const list=words.map(w=>({t:w.text.trim(),c:w.confidence,x0:w.bbox.x0,x1:w.bbox.x1,y0:w.bbox.y0,y1:w.bbox.y1})).sort((a,b)=>a.x0-b.x0);
    const segs=[];
    for(const w of list){
      const h=Math.max(4,w.y1-w.y0), cy=(w.y0+w.y1)/2;
      const s=segs.filter(s=>{
        const sh=s.h, gap=w.x0-s.x1;
        const small=Math.min(h,sh), big=Math.max(h,sh);
        const tiny=/^[~\-–—.,]$/.test(w.t);
        return Math.abs(s.cy-cy)<Math.max(5,(tiny?sh:small)*.5) && (tiny || big<small*1.9) && gap<Math.max(sh,8)*1.7 && gap>-sh;
      }).sort((a,b)=>(w.x0-a.x1)-(w.x0-b.x1)).find(s=>w.x0-s.x1>=-s.h) || segs.filter(()=>false)[0];
      if(s){ s.words.push(w); s.x1=Math.max(s.x1,w.x1); if(!/^[~\-–—.,]$/.test(w.t)){ s.y0=Math.min(s.y0,w.y0); s.y1=Math.max(s.y1,w.y1); s.cy=(s.y0+s.y1)/2; s.h=Math.max(s.h,h); } }
      else segs.push({words:[w],x0:w.x0,x1:w.x1,y0:w.y0,y1:w.y1,cy,h});
    }
    for(const s of segs){ s.text=s.words.map(w=>w.t).join(' '); s.conf=Math.min(...s.words.map(w=>w.c)); }
    return segs.sort((a,b)=>a.cy-b.cy);
  }
  const SIZE=/(?<!\d)([1-3]\d{2})\s*([~\-]?)\s*([1-3]\d{2})(?!\d)\s*(?:[(\[{|]\s*(5|10|15|20)\s*[)\]}|]?)?/;
  function normSize(text) {
    const t=String(text||'').normalize('NFKC').replace(/[‐‑–—−〜～]/g,'~').replace(/[oO]/g,'0');
    const m=t.match(SIZE);
    // 물결표(~)를 놓쳐도 뒤에 (5)·(10) 단위가 있으면 사이즈 줄로 본다.
    return m && (m[2] || m[4]) && Number(m[1])<=Number(m[3]) && Number(m[3])-Number(m[1])<=150 ? [m[0],m[1],m[3],m[4]] : null;
  }
  function layout(list) {
    const segs=list;
    const loose=s=>/^\(?[1-3]\d{2}\s*[~\-]/.test(s.text) || /[(\[]\s*(5|10|15|20)\s*[)\]]\s*$/.test(s.text) && /^[1-3]\d{2}/.test(s.text);
    const rank=s=>normSize(s.text) ? (normSize(s.text)[3]?3:2) : loose(s) ? 1 : 0;
    const sizes=segs.filter(s=>rank(s)).sort((a,b)=>rank(b)-rank(a) || b.conf-a.conf);
    for(const size of sizes){
      const lh=Math.max(8,size.h*.85), col=size.x0;
      const above=segs.filter(s=>s!==size && s.y1<=size.y0+lh*.4 && Math.abs(s.x0-col)<lh*1.4 && /[A-Z0-9]/i.test(s.text)).sort((a,b)=>b.y0-a.y0);
      const stack=[]; let ref=size.y0;
      for(const s of above){
        if(ref-s.y1>lh*2.6) break;
        if(stack.length && s.y1>stack.at(-1).y0) continue;
        stack.push(s); ref=s.y0;
        if(stack.length===3) break;
      }
      if(stack.length>=2) return {size,color:stack[0],style:stack[1],name:stack[2]||null,lh,col};
    }
    return null;
  }
  // 글자 줄 찾기: 밝은 가격표 위의 어두운 글자가 있는 가로줄 묶음을 찾는다. 위쪽 진열대처럼 통째로 어두운 줄은 뺀다.
  function textBands(canvas, minH) {
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const {width:w,height:h}=canvas, d=ctx.getImageData(0,0,w,h).data;
    const lum=new Float32Array(w*h);
    for(let i=0;i<w*h;i++) lum[i]=.3*d[i*4]+.59*d[i*4+1]+.11*d[i*4+2];
    const sorted=Array.from(lum).filter((_,i)=>i%7===0).sort((a,b)=>a-b);
    const paper=sorted[Math.floor(sorted.length*.9)], cut=Math.min(paper*.62,paper-45);
    const dark=(x,y)=>lum[y*w+x]<cut;
    // 줄 찾기는 왼쪽 절반만 본다. 오른쪽의 취소선 정가가 사이즈 줄과 붙지 않게 하기 위해서다.
    const half=Math.round(w*.5), fill=[];
    for(let y=0;y<h;y++){ let n=0; for(let x=0;x<half;x++) if(dark(x,y)) n++; fill.push(n/half); }
    let bands=[], cur=null;
    for(let y=0;y<h;y++){
      if(fill[y]>.012 && fill[y]<.82){ if(cur && y-cur.y1<=2) cur.y1=y; else { cur={y0:y,y1:y}; bands.push(cur); } }
      else if(fill[y]>=.82) cur=null;
    }
    bands=bands.filter(b=>b.y1-b.y0>=minH);
    // 줄 간격이 좁아 두 줄이 붙으면 가장 옅은 가로줄에서 나눈다.
    const line=minH/.075*.17, out=[];
    const split=b=>{
      if(b.y1-b.y0<line*1.75){ out.push(b); return; }
      let best=-1,low=1;
      const r=Math.max(1,Math.round(line*.08)), soft=y=>{ let t=0,c=0; for(let i=y-r;i<=y+r;i++) if(i>=b.y0&&i<=b.y1){ t+=fill[i]; c++; } return t/c; };
      for(let y=b.y0+Math.round(line*.6);y<=b.y1-Math.round(line*.6);y++){ const v=soft(y); if(v<low){ low=v; best=y; } }
      let sum=0; for(let y=b.y0;y<=b.y1;y++) sum+=fill[y];
      if(best<0 || low>sum/(b.y1-b.y0+1)*.35){ out.push(b); return; }
      split({y0:b.y0,y1:best}); split({y0:best+1,y1:b.y1});
    };
    bands.forEach(split);
    // 글자 줄의 가로 범위: 왼쪽부터 이어지는 글자만 잡고, 멀리 떨어진 정가·비닐 자국은 뺀다.
    return out.map(b=>{
      const bh=b.y1-b.y0+1, cols=[];
      for(let x=0;x<w;x++){ let n=0; for(let y=b.y0;y<=b.y1;y++) if(dark(x,y)) n++; cols.push(n); }
      const on=x=>cols[x]>=Math.max(2,bh*.06);
      let x0=0; while(x0<w && !on(x0)) x0++;
      let x1=x0, gap=0;
      for(let x=x0;x<w;x++){ if(on(x)){ x1=x; gap=0; } else if(++gap>bh*1.3) break; }
      return {...b,x0,x1};
    }).filter(b=>b.x1-b.x0>=(b.y1-b.y0)*.8 && b.x0<w*.4);
  }
  // 회색 종이·그림자를 흰 바탕으로 펴서 글자만 진하게 남긴다.
  function levels(canvas) {
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const img=ctx.getImageData(0,0,canvas.width,canvas.height), d=img.data, n=d.length/4;
    const lum=new Float32Array(n);
    for(let i=0;i<n;i++) lum[i]=.3*d[i*4]+.59*d[i*4+1]+.11*d[i*4+2];
    const sorted=Array.from(lum).filter((_,i)=>i%3===0).sort((a,b)=>a-b);
    const lo=sorted[Math.floor(sorted.length*.02)], hi=sorted[Math.floor(sorted.length*.7)];
    const span=Math.max(30,hi-lo);
    for(let i=0;i<n;i++){ const v=Math.max(0,Math.min(255,(lum[i]-lo)/span*255)); d[i*4]=d[i*4+1]=d[i*4+2]=v; }
    ctx.putImageData(img,0,0);
    return canvas;
  }
  // 가는 선(비닐 홀더 자국)을 지우고 굵은 글자 획만 남긴다.
  function thinOff(canvas, r) {
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const {width:w,height:h}=canvas, img=ctx.getImageData(0,0,w,h), d=img.data;
    const black=new Uint8Array(w*h);
    for(let i=0;i<w*h;i++) black[i]=d[i*4]<128?1:0;
    const pass=(src,keep)=>{ const out=new Uint8Array(w*h);
      for(let y=0;y<h;y++) for(let x=0;x<w;x++){
        let all=1,any=0;
        for(let dy=-r;dy<=r;dy++) for(let dx=-r;dx<=r;dx++){
          const X=x+dx,Y=y+dy; const v=X<0||Y<0||X>=w||Y>=h?0:src[Y*w+X]; if(v) any=1; else all=0; }
        out[y*w+x]=keep==='erode'?all:any; }
      return out; };
    const opened=pass(pass(black,'erode'),'dilate');
    for(let i=0;i<w*h;i++){ const v=opened[i]?0:255; d[i*4]=d[i*4+1]=d[i*4+2]=v; }
    ctx.putImageData(img,0,0); return canvas;
  }
  async function makeOCR() {
    const [tess,qr]=await Promise.all([
      script(cdn+'tesseract.js@6.0.1/dist/tesseract.min.js','Tesseract'),
      script(cdn+'jsqr@1.4.0/dist/jsQR.js','jsQR').catch(()=>null)
    ]);
    const worker=await tess.createWorker('eng',1,{
      workerPath:cdn+'tesseract.js@6.0.1/dist/worker.min.js',
      corePath:cdn+'tesseract.js-core@6.0.0',
      langPath:cdn+'@tesseract.js-data/eng@1.0.0/4.0.0_best_int'
    });
    const read=async(canvas, mode, digits=false, blocks=false, list='')=>{
      await worker.setParameters({tessedit_pageseg_mode:String(mode),tessedit_char_whitelist:digits?'0123456789,. ':list});
      const r=blocks ? await worker.recognize(canvas,{},{text:true,blocks:true}) : await worker.recognize(canvas);
      return {text:r.data.text,confidence:r.data.confidence,blocks:r.data.blocks};
    };
    // 가격 읽기: QR 위치를 기준으로 빨간 판매가 상자와 그 위의 취소선 정가를 따로 읽는다.
    async function readPrices(image, qrHit, stacked) {
      const {x,y,w,h}=qrHit;
      const price=crop(image,x+(stacked?2.30:1.72)*w,y-.73*h,5.9*w,2.04*h);
      const red=redBand(price,qrHit);
      let reg='',sale='',confidence=100;
      if(red){
        const c=price.canvas;
        const saleImage=pad(red.digits);
        const regularImage=pad(crop(c,Math.max(0,red.left-c.width*.05),0,c.width,Math.max(1,red.top+5)).canvas);
        const s=await read(saleImage,7,true);
        let saleValues=money(s.text);
        if(!saleValues.length){
          const alternative=await read(pad(crop(c,red.left,red.top,red.right-red.left,red.bottom-red.top+1).canvas),7);
          saleValues=money(alternative.text);
        }
        if(!saleValues.length){
          // 비닐 반사로 빨간 상자 아래쪽이 덜 잡히면 상자를 위아래로 넓혀 흑백으로 다시 읽는다.
          const bh=red.bottom-red.top;
          const bw=red.right-red.left, wider=crop(c,red.left+bw*.04,Math.max(0,red.top-bh*.12),bw*.92,bh*1.5);
          const g=wider.ctx.getImageData(0,0,wider.canvas.width,wider.canvas.height);
          for(let i=0;i<g.data.length;i+=4){ const [r,gg,b]=[g.data[i],g.data[i+1],g.data[i+2]]; const white=gg>r*.72 && b>r*.6 && gg>110; g.data[i]=g.data[i+1]=g.data[i+2]=white?0:255; }
          wider.ctx.putImageData(g,0,0);
          saleValues=money((await read(pad(wider.canvas),7,true)).text);
        }
        sale=saleValues.length===1?String(saleValues[0]):'';
        const r=await read(regularImage,11);
        let regularValues=money(r.text);
        if(regularValues.length!==1 || regularValues[0]<=Number(sale)){
          const top=Math.max(0,red.top-Math.round(h*price.scale*.82));
          const left=red.left+Math.round((red.right-red.left)*(stacked?.10:.32));
          const focused=pad(crop(c,left,top,red.right-left,Math.max(1,red.top-top+3)).canvas,18);
          const direct=await read(focused,7,true);
          const cleaned=await read(eraseStrike(focused),7,true);
          const loose=await read(focused,11);
          const recovery=[direct,cleaned,loose];
          if(w<85 || !recovery.some(x=>money(x.text).some(n=>n>Number(sale)))){
            const fullTop=Math.max(0,red.top-Math.round(h*price.scale));
            const rightHalf=crop(c,Math.max(0,left-Math.round(w*price.scale*.38)),fullTop,red.right-left+Math.round(w*price.scale*.38),Math.max(1,red.top-fullTop+4)).canvas;
            const larger=enlarge(pad(rightHalf),620);
            recovery.push(await read(larger,11),await read(eraseStrike(highContrast(larger)),7,true));
            for(const offset of [.36,.55]){
              const anchor=Math.max(0,red.top-Math.round(h*price.scale*offset));
              const start=red.left+Math.round((red.right-red.left)*(stacked?.09:.4));
              const width=Math.min(c.width-start,red.right-start+Math.round(w*price.scale*.10));
              const tight=crop(c,start,anchor,width,Math.max(1,red.top-anchor)).canvas;
              const prepared=eraseStrike(highContrast(pad(tight,5)));
              recovery.push(await read(prepared,7,true));
            }
          }
          const readings=recovery.flatMap(x=>money(x.text)).filter(n=>n>Number(sale));
          const consensus=[...new Set(readings.filter((n,i)=>readings.indexOf(n)!==i))];
          const distinct=[...new Set(readings)];
          if(consensus.length===1) regularValues=consensus;
          else if(distinct.length===1) regularValues=distinct;
        }
        reg=regularValues.length===1 && Number(regularValues[0])>Number(sale)?String(regularValues[0]):'';
      } else {
        const readings=await read(pad(price.canvas),11);
        let values=money(readings.text);
        if(values.length!==1){
          const focused=crop(image,x+(stacked?2.65:2.35)*w,y-.25*h,5.3*w,1.59*h);
          values=money((await read(pad(focused.canvas),7,true)).text);
          if(values.length!==1) values=money((await read(pad(focused.canvas),11)).text);
        }
        if(values.length===1) reg=String(values[0]);
        confidence=readings.confidence;
      }
      return {reg,sale,red:Boolean(red),confidence};
    }
    // 가격표 한 장의 글자를 줄 단위로 읽는다. 사이즈 줄(예: 250 ~ 290 (5))을 기준으로
    // 바로 위 세 줄을 컬러, 품번, 상품명 순서로 본다. 가격표 양식(큰 카드·작은 카드)이 달라도 순서는 같다.
    async function readCard(image, region) {
      const area=scaled(image,...region);
      const r=await read(area.canvas,11,false,true);
      const found=layout(lines(wordsOf(r)));
      if(!found) return {area,text:r.text,found:null};
      const pad=found.lh;
      const again=async(seg,list)=>{
        if(!seg) return null;
        const c=scaledCanvas(area.canvas,seg.x0-pad*.6,seg.y0-pad*.45,(seg.x1-seg.x0)+pad*1.4,(seg.y1-seg.y0)+pad*.9,Math.min(3,Math.max(1,56/Math.max(8,seg.y1-seg.y0))));
        const one=await read(c,7,false,false,list);
        const text=one.text.replace(/\s+/g,' ').trim();
        return one.confidence>=seg.conf-3 && text ? {text,conf:one.confidence} : {text:seg.text,conf:seg.conf};
      };
      const upper='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      const name=await again(found.name,''), style=await again(found.style,upper+'-'), color=await again(found.color,upper+' -/.&');
      if(!normSize(found.size.text)?.[3]){
        const size=await again(found.size,'0123456789~-() ');
        if(normSize(size.text)) found.size={...found.size,text:size.text};
      }
      return {area,text:r.text,found,name,style,color};
    }
    // 가격표 글자 네 줄(상품명·품번·컬러·사이즈)은 QR 윗변 바로 위에 모여 있다.
    // 큰 가격표는 QR 오른쪽, 작은 가격표는 QR 바로 위에서 글자 줄이 시작한다.
    async function readFields(image, q) {
      const {x,y,w,h}=q, k=Math.min(3,Math.max(.5,260/h));
      const upper='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      let fallback=null;
      for(const [left,width] of [[1.3,3.9],[-.18,4.3]]){
        const band=scaledCanvas(image,x+left*w,y-2.2*h,width*w,2.16*h,k);
        const bands=textBands(band,h*k*.075);
        if(!bands.length) continue;
        const line=async(b,list,wide=false)=>{
          if(!b) return {text:'',conf:0};
          const ph=(b.y1-b.y0)*.3;
          const c=scaledCanvas(band,Math.max(0,b.x0-ph*2),b.y0-ph,(wide?band.width:b.x1+ph*3)-Math.max(0,b.x0-ph*2),b.y1-b.y0+ph*2,Math.min(2.5,Math.max(1,46/Math.max(8,b.y1-b.y0))));
          let r=await read(pad(levels(c),24),7,false,false,list);
          if(r.confidence<75){
            const t=await read(pad(thinOff(c,Math.max(1,Math.round(c.height*.035))),24),7,false,false,list);
            if(t.confidence>r.confidence && t.text.trim()) r=t;
          }
          return {text:r.text.replace(/\s+/g,' ').trim(),conf:r.confidence};
        };
        const sizeBand=bands.at(-1);
        const size=await line(sizeBand,'0123456789~-() ',true);
        const m=normSize(size.text);
        const got={kind:left>0?'big':'small',size:m,sizeText:size.text,bands};
        if(!m){ fallback=fallback||got; continue; }
        const [name,style,color]=await Promise.all([]).then(async()=>[
          await line(bands.at(-4),''), await line(bands.at(-3),upper+'-'), await line(bands.at(-2),upper+' -/.&')]);
        return {...got,name,style,color};
      }
      return fallback;
    }
    async function recognize(file) {
      const image=await openPhoto(file);
      const W=image.width,H=image.height;
      const reviews=[];
      let qrHit=findQR(image,qr), wide=null;
      if(!qrHit){
        // QR을 못 찾으면 사진 전체에서 사이즈 줄을 찾아 가격표 위치를 잡고, 그 주변에서 QR을 다시 찾는다.
        wide=await readCard(image,[0,0,W,H,Math.min(1,1700/Math.max(W,H))]);
        const f=wide.found;
        if(f){
          const s=wide.area.scale, lh=f.lh/s, cx=wide.area.X+f.col/s, cy=wide.area.Y+f.size.y0/s;
          qrHit=findQR(image,qr,[[cx-12*lh,cy-4*lh,15*lh,12*lh,500],[cx-12*lh,cy-4*lh,15*lh,12*lh,800],[cx-14*lh,cy-6*lh,40*lh,16*lh,1000]]);
        }
      }
      let fields={name:'',style:'',color:'',size:'',kind:''}, conf={style:0,color:0}, cardText=wide?.text||'';
      if(qrHit){
        const {x,y,w,h}=qrHit;
        const got=await readFields(image,qrHit);
        if(got?.size){
          fields={name:got.name?.text||'',style:got.style?.text||'',color:got.color?.text||'',size:got.size,kind:got.kind};
          conf={style:got.style?.conf||0,color:got.color?.conf||0};
        }
        // 브랜드 글자와 인쇄된 상품코드는 가격표 전체를 한 번 더 읽어 찾는다.
        const k=Math.min(1.6,Math.max(.4,120/h));
        cardText=(await read(scaledCanvas(image,x-3.9*w,y-2.6*h,10.5*w,3.9*h,k),11)).text;
      } else if(wide?.found){
        const c=wide;
        fields={name:c.name?.text||'',style:c.style?.text||'',color:c.color?.text||'',size:normSize(c.found.size.text),kind:''};
        conf={style:c.style?.conf||0,color:c.color?.conf||0};
      }
      const clean=(v,re)=>String(v||'').normalize('NFKC').toUpperCase().replace(re,'').replace(/\s+/g,' ').trim();
      const style=clean(fields.style,/[^A-Z0-9-]/g);
      const color=clean(fields.color,/[^A-Z0-9 /.&-]/g);
      const name=clean(fields.name,/[^A-Z0-9 ()&/.'+-]/g).replace(/^[^A-Z0-9(]+|[^A-Z0-9)]+$/g,'');
      const sm=fields.size;
      const size=sm ? sm[1]+'~'+sm[2]+(sm[3]?' ('+sm[3]+')':'') : '';
      const brand=brandOf([name,cardText].join('\n'));
      const printed=(String(cardText).match(/\b0\d{6}\b/g)||[]).at(-1)||'';
      let reg='',sale='',red=false,priceConfidence=0;
      if(qrHit){
        const stacked=fields.kind ? fields.kind==='small' : qrHit.x<W*.285;
        ({reg,sale,red,confidence:priceConfidence}=await readPrices(image,qrHit,stacked));
      } else {
        const nums=money(cardText).filter(n=>n>=5000).sort((a,b)=>b-a);
        reg=String(nums[0]||''); sale=nums[1]?String(nums[1]):'';
        reviews.push('정상가·행사가 확인');
      }
      const code=qrHit?.code || printed;
      if(!qrHit?.code) reviews.push('QR 미인식 · 상품코드 확인');
      if(!style || !color || Math.min(conf.style,conf.color)<80) reviews.push('품번·컬러 확인');
      if(!size || !/\(/.test(size)) reviews.push('사이즈 범위·단위 확인');
      if(!brand) reviews.push('브랜드 확인');
      if(qrHit){
        if(red && (!sale || !reg)) reviews.push('정상가·행사가 확인');
        if(!red && (!reg || priceConfidence<55)) reviews.push('가격 확인');
      }
      return {style,color,size,name,brand,code,reg,sale,qrVerified:Boolean(qrHit?.code),labelSaleExpected:red,reviews};
    }
    return {recognize, close:()=>worker.terminate()};
  }
  return {script,openPhoto,crop,findQR,labelFields,money,makeOCR,norm,brandOf,_test:{textBands,scaledCanvas,lines,layout,wordsOf,scaled,normSize}};
})();
