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
  function findQR(image, jsQR) {
    if (!jsQR) return null;
    const {width:w,height:h}=image;
    for (const area of [[0,Math.floor(h*.43),w,Math.floor(h*.83)-Math.floor(h*.43),2000],[0,0,w,h,1900],[0,h*.24,w,h*.76,2200],[0,h*.50,w,h*.33,2000]]) {
      const {canvas,ctx,X,Y,scale}=crop(image,...area);
      const qr=jsQR(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height,{inversionAttempts:'attemptBoth'});
      if (!qr) continue;
      const raw=qr.data.trim();
      // 매장 가격표 QR의 상품 식별자는 0150 뒤에 있는 7자리 코드다.
      const recognized=raw.match(/^0150(\d{7})$/) || raw.match(/^((?:101)\d{7}|\d{7})$/);
      let code=recognized?.[1] || '';
      try {
        const url=new URL(raw);
        const id=url.searchParams.get('prdtNo');
        if (/(^|\.)a-rt\.com$/.test(url.hostname) && /^(\d{7}|\d{10})$/.test(id||'')) code=id;
      } catch {}
      const q=qr.location;
      const dx=(q.topRightCorner.x+q.bottomRightCorner.x-q.topLeftCorner.x-q.bottomLeftCorner.x)/2;
      const dy=(q.bottomLeftCorner.y+q.bottomRightCorner.y-q.topLeftCorner.y-q.topRightCorner.y)/2;
      if (dx>20 && dy>20) return {x:X+q.topLeftCorner.x/scale,y:Y+q.topLeftCorner.y/scale,w:dx/scale,h:dy/scale,code};
    }
    return null;
  }
  const brands=[
    ['NEW BALANCE',/\bNEW\s*BALANCE\b|\bU\d{3}[A-Z\d]{2,5}\b/i],
    ['SKECHERS',/SKECH|UNICORN CHARMER/i], ['ABC SELECT',/W[&8]L\s|ABC SELECT|W\d{4}\b/i],
    ['FILA',/\bFILA\b|DECYPHER|\bFS\d{3}/i], ['PUMA',/\bPUMA\b|SPEEDCAT|\bPKI?398/i],
    ['ASICS',/ASICS|\bJOG\s*100|\b1201A/i], ['NIKE',/\bNIKE\b|\bJORDAN\b|P[ -]?6000/i],
    ['ADIDAS',/ADIDAS/i], ['VANS',/\bVANS\b/i], ['CROCS',/\bCROCS\b/i],
    ['CONVERSE',/CONVERSE/i], ['REEBOK',/REEBOK/i], ['HOKA',/\bHOKA\b/i]
  ];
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
    const brand=brands.find(([,pattern])=>pattern.test(clean+' '+broad))?.[0] || '';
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
    const read=async(canvas, mode, digits=false)=>{
      await worker.setParameters({tessedit_pageseg_mode:String(mode),tessedit_char_whitelist:digits?'0123456789,. ':''});
      const r=await worker.recognize(canvas);
      return {text:r.data.text,confidence:r.data.confidence};
    };
    async function recognize(file) {
      const image=await openPhoto(file);
      const qrHit=findQR(image,qr);
      const W=image.width,H=image.height;
      const reviews=[];
      if(!qrHit){
        const broad=await read(crop(image,0,0,W,H,1750).canvas,11);
        const fields=labelFields(broad.text,broad.text.toUpperCase());
        reviews.push('QR 미인식 · 품번과 가격 확인');
        const values=money(broad.text).sort((a,b)=>b-a);
        if(!fields.size) reviews.push('사이즈 확인');
        return {...fields,reg:String(values[0]||''),sale:String(values[1]||''),qrVerified:false,reviews};
      }
      const {x,y,w,h,code}=qrHit;
      const stacked=x<W*.285;
      const info=crop(image,x+(stacked?-.18:1.42)*w,y-(stacked?1.72:1.60)*h,(stacked?4.25:4.25)*w,(stacked?1.7:1.92)*h);
      const price=crop(image,x+(stacked?2.30:1.72)*w,y-.73*h,5.9*w,2.04*h);
      const fieldText=await read(info.canvas,6);
      let fields=labelFields(fieldText.text,fieldText.text.toUpperCase());
      if(!fields.size || !fields.style || !fields.brand || !fields.color || w<85){
        const contextCanvas=crop(image,x-3.7*w,y-1.65*h,8.2*w,1.87*h).canvas;
        const context=await read(enlarge(contextCanvas,900),11);
        const extra=labelFields(context.text,context.text.toUpperCase());
        fields=Object.fromEntries(Object.keys(fields).map(k=>[k,fields[k]||extra[k]]));
        if(w<85 && fieldText.confidence<85){
          const strong=await read(highContrast(info.canvas),6);
          const alt=labelFields(strong.text,strong.text.toUpperCase());
          if(alt.style && (alt.style===extra.style || strong.confidence>=fieldText.confidence+14)) fields.style=alt.style;
          if(alt.color && alt.color===extra.color) fields.color=alt.color;
        }
      }
      const red=redBand(price,qrHit);
      let reg='',sale='';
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
        if(!sale || !reg) reviews.push('정상가·행사가 확인');
      } else {
        const readings=await read(pad(price.canvas),11);
        let values=money(readings.text);
        if(values.length!==1){
          const focused=crop(image,x+(stacked?2.65:2.35)*w,y-.25*h,5.3*w,1.59*h);
          values=money((await read(pad(focused.canvas),7,true)).text);
          if(values.length!==1) values=money((await read(pad(focused.canvas),11)).text);
        }
        if(values.length===1) reg=String(values[0]);
        if(!reg || readings.confidence<55) reviews.push('가격 확인');
      }
      if(!fields.style || !fields.color || fieldText.confidence<83) reviews.push('품번·컬러 확인');
      if(!fields.size || !/\(/.test(fields.size)) reviews.push('사이즈 범위·단위 확인');
      if(!fields.brand) reviews.push('브랜드 확인');
      return {...fields,code:code||fields.code,reg,sale,qrVerified:Boolean(code),labelSaleExpected:Boolean(red),reviews};
    }
    return {recognize, close:()=>worker.terminate()};
  }
  return {script,openPhoto,crop,findQR,labelFields,money,makeOCR,norm};
})();
