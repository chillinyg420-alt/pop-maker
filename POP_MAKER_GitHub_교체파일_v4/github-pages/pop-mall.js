'use strict';
// Requests go from the current browser to the two storefronts and their image host.
const MallProducts=(()=>{
const decoder = new TextDecoder();
const malls = ['abcmart.a-rt.com', 'grandstage.a-rt.com'];
const mallName = host => host === malls[0] ? 'ABC마트' : '그랜드스테이지';
const normalize = s => String(s || '').toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');
const unescapeHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&(?:amp|quot|nbsp|apos|#39|lt|gt);/g, v => ({'&amp;':'&','&quot;':'"','&nbsp;':' ','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>'})[v]);
function safeImageURL(value){
  try{
    const u=new URL(value);
    return u.protocol==='https:' && !u.port && !u.username && !u.password && ['image.a-rt.com',...malls].includes(u.hostname)?u:null;
  }catch{ return null; }
}
async function get(url,headers={},ms=6500){
  const r=await fetch(url,{headers,mode:'cors',credentials:'omit',signal:AbortSignal.timeout(ms)});
  if(!r.ok){await r.body?.cancel();throw new Error('자사몰 응답 '+r.status);}
  if(!safeImageURL(r.url||url)){await r.body?.cancel();throw new Error('자사몰 응답 주소를 확인할 수 없습니다.');}
  return r;
}
async function bytesWithin(response, max) {
  if (Number(response.headers.get('Content-Length')) > max) { await response.body?.cancel(); throw new Error('Size limit'); }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); throw new Error('Size limit'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return all;
}
async function htmlAt(url) {
  const response = await get(url, {'Accept':'text/html', 'Accept-Language':'ko-KR,ko;q=0.9'}, 8500);
  return decoder.decode(await bytesWithin(response, 3_500_000));
}
function meta(html, property) {
  for (const tag of html.match(/<meta\s+[^>]*>/gi) || []) {
    const attrs = Object.fromEntries(Array.from(tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gi), x => [x[1].toLowerCase(), x[3]]));
    if ((attrs.property || attrs.name) === property) return unescapeHtml(attrs.content);
  }
  return '';
}
function label(html, name) {
  const m = html.match(new RegExp(name + '\\s*(?:<[^>]+>\\s*)*[:：]?\\s*(?:<[^>]+>\\s*)*([^<\\r\\n]{1,90})', 'i'));
  return m ? unescapeHtml(m[1]).trim() : '';
}
function productURL(host, code) {
  return 'https://' + host + '/product/new?prdtNo=' + code;
}
const pumaShort = style => /^PKI\d{8}$/i.test(normalize(style)) ? normalize(style).slice(3) : '';
const sameStyleCode = (a,b) => {
  const A=normalize(a), B=normalize(b);
  return Boolean(A && B && (A===B || pumaShort(A)===B || pumaShort(B)===A));
};
function onlineOptions(options){
  const sizes=[...new Set((Array.isArray(options)?options:[]).map(x=>String(x.optnName??x.prdtOptnNo??'').trim()).filter(x=>/^\d{3}$/.test(x)&&Number(x)>=100&&Number(x)<=400).map(Number))].sort((a,b)=>a-b);
  if(sizes.length<2) return sizes.join('');
  const step=sizes[1]-sizes[0];
  return sizes.every((n,i)=>i===0||n-sizes[i-1]===step) && [5,10,15,20].includes(step)
    ? sizes[0]+'~'+sizes.at(-1)+' ('+step+')'
    : sizes.join(', ');
}
function price(x){ const n=Number(x); return Number.isSafeInteger(n) && n>=1000 && n<=9_999_999 ? n : null; }
function officialResult(host,code,query,{title,style,color,brand,original,reg,sale,size}){
  const raw=safeImageURL(original);
  if(!raw || !['image.a-rt.com',...malls].includes(raw.hostname)) return null;
  const sameStyle=sameStyleCode(style,query.style);
  const sameColor=normalize(color) && normalize(color)===normalize(query.color);
  const exactID=query.codes.includes(code) && (query.verifiedCode || !query.style && !query.color || sameStyle && (!query.color || sameColor));
  const exact=Boolean(exactID || sameStyle&&sameColor);
  return {title:String(title||''), style:String(style||''), color:String(color||''), brand:String(brand||''), image:raw.href,
    page:productURL(host,code), code, reg:price(reg),sale:price(sale),size:String(size||''), source:mallName(host),
    score:100+(exact?15:sameStyle?5:0), exact, styleMatch:sameStyle, official:true};
}
const ajaxHeaders = {'Accept':'application/json','X-Requested-With':'XMLHttpRequest'};
async function visitProduct(host,code,query){
  const page=productURL(host,code);
  const url='https://'+host+'/product/info?'+new URLSearchParams({prdtNo:code,searchCouponYn:'N'});
  try{
    const r=await get(url,ajaxHeaders,8500);
    const x=JSON.parse(decoder.decode(await bytesWithin(r,2_000_000)));
    if(String(x.prdtNo)===code){
      const result=officialResult(host,code,query,{title:x.engPrdtName||x.prdtName,style:x.styleInfo,color:x.prdtColorInfo,brand:x.brand?.brandEnName,original:x.productImage?.[0]?.imageUrl,reg:x.productPrice?.normalAmt,sale:x.productPrice?.sellAmt,size:onlineOptions(x.productOption)});
      if(result) return result;
    }
  }catch(e){ if(e instanceof TypeError) query.unreadable.add(host); }
  try{
    const html=await htmlAt(page);
    if(meta(html,'product:retailer_item_id')!==code) return null;
    return officialResult(host,code,query,{title:meta(html,'og:title'),style:label(html,'스타일코드'),color:label(html,'색상코드'),original:meta(html,'og:image')});
  }catch(e){ if(e instanceof TypeError) query.unreadable.add(host); return null; }
}
async function officialList(host,query,word=query.style||query.name){
  const params=new URLSearchParams({sort:'point',page:'1',perPage:'20',pageColumn:'3',smartSearchCheck:'true',deviceCode:'10000',searchWord:word,firstSearchWord:word,tabGubun:'total',searchPageGubun:'product',firstSearchYn:'Y',resultChannel:host===malls[0]?'10001':'10002',memberTypeCode:'10002'});
  params.append('channel','10001'); params.append('channel','10002');
  const origin='https://'+host;
  try{
    const r=await get(origin+'/display/search-word/result-total/list?'+params,ajaxHeaders);
    const body=JSON.parse(decoder.decode(await bytesWithin(r,2_500_000)));
    return [...(Array.isArray(body.SEARCH)?body.SEARCH:[]),...(Array.isArray(body.SEARCH_PRODUCT_UPCOMING)?body.SEARCH_PRODUCT_UPCOMING:[])]
      .filter(x=>/^\d{10}$/.test(x.PRDT_NO||'') && (normalize(query.style) ? sameStyleCode(x.STYLE_INFO,query.style) : normalize([x.ENG_PRDT_NAME,x.PRDT_NAME].join(' ')).includes(normalize(word))))
      .slice(0,5).map(x=>({host,code:x.PRDT_NO,row:x}));
  }catch(e){ if(e instanceof TypeError) query.unreadable.add(host); return []; }
}
async function officialSearch(query){
  const direct=(await Promise.all(malls.flatMap(host=>query.codes.map(code=>visitProduct(host,code,query))))).filter(Boolean);
  if(direct.some(x=>x.exact)) return direct.filter(x=>x.exact);
  if(!query.style && !query.name) return direct;
  const alias=pumaShort(query.style);
  const rows=(await Promise.all(malls.map(async host=>{
    const matches=await officialList(host,query);
    return matches.length || !alias ? matches : officialList(host,query,alias.slice(0,6)+'-'+alias.slice(6));
  }))).flat();
  const distinct=new Map();
  for(const x of rows){
    const preferred=x.row.CHNNL_NO==='10002'?malls[1]:malls[0];
    if(!distinct.has(x.code) || x.host===preferred) distinct.set(x.code,x);
  }
  const recovered=await Promise.all([...distinct.values()].slice(0,6).map(async ({host,code,row})=>{
    const detail=await visitProduct(host,code,query);
    return detail || officialResult(host,code,query,{title:row.ENG_PRDT_NAME||row.PRDT_NAME,style:row.STYLE_INFO,brand:row.BRAND_NAME,original:row.PRDT_IMAGE_URL,sale:row.PRDT_DC_PRICE});
  }));
  return [...direct,...recovered.filter(Boolean)];
}

const bundledPhoto = value => /^catalog\/photos\/[A-Z0-9-]+\.(?:jpg|png|webp)$/.test(value || '');
let productsPromise;
async function catalogProducts(){
  if(!productsPromise) productsPromise=(async()=>{
    const r=await fetch('catalog/products.json',{cache:'no-cache',signal:AbortSignal.timeout(4500)});
    if(!r.ok) throw new Error('상품 목록 응답 '+r.status);
    const body=await r.json();
    if(!Array.isArray(body.products)) throw new Error('상품 목록 형식을 확인할 수 없습니다.');
    return body.products.filter(r=>r && r.style && bundledPhoto(r.image)).map(r=>({...r,official:true,asOf:body.asOf}));
  })().catch(()=>{productsPromise=null;return [];});
  return productsPromise;
}
async function searchCatalog(query){
  const products=await catalogProducts();
  const fromCode=products.filter(x=>query.codes.includes(x.code));
  const fromStyle=products.filter(x=>sameStyleCode(x.style,query.style));
  const validCode=fromCode.filter(x=>query.verifiedCode || !query.style || sameStyleCode(x.style,query.style));
  if(validCode.length===1) return validCode.map(x=>({...x,exact:true}));
  if(!fromStyle.length) return [];
  const color=normalize(query.color);
  const byColor=color?fromStyle.filter(x=>normalize(x.color)===color):[];
  if(byColor.length===1) return byColor.map(x=>({...x,exact:true}));
  if(!color && fromStyle.length===1) return fromStyle.map(x=>({...x,exact:true}));
  return [...byColor,...fromStyle.filter(x=>!byColor.includes(x))].map(x=>({...x,exact:false}));
}

async function search(item){
  const code=String(item.code||'').trim();
  const query={style:String(item.style||'').trim(),color:String(item.color||'').trim(),name:String(item.name||'').trim(),
    codes:/^\d{7}$/.test(code)?['101'+code]:/^\d{10}$/.test(code)?[code]:[],
    verifiedCode:Boolean(item.qrVerified),unreadable:new Set()};
  if(!query.style && !query.name && !query.codes.length) return {candidates:[]};
  const catalog=await searchCatalog(query);
  if(catalog.length) return {candidates:catalog};
  const matches=await officialSearch(query);
  const seen=new Map();
  for(const x of matches.sort((a,b)=>b.score-a.score)) if(!seen.has(x.code)) seen.set(x.code,x);
  const candidates=[...seen.values()];
  if(!query.color && candidates.length===1 && candidates[0].styleMatch) candidates[0].exact=true;
  if(!candidates.length && query.unreadable.size) throw new Error('등록된 상품 목록에 없고 자사몰에서 직접 조회할 수 없습니다. 상품과 사진을 직접 추가해 주세요.');
  return {candidates};
}
async function photo(candidate){
  const local=bundledPhoto(candidate.image);
  const url=local?null:safeImageURL(candidate.image);
  if(!local && !url) throw new Error('자사몰 상품 사진 주소를 확인할 수 없습니다.');
  try{
    const r=local?await fetch(candidate.image,{signal:AbortSignal.timeout(8500)}):await get(url.href,{},8500);
    if(!r.ok) throw new Error('사진 파일 응답 '+r.status);
    const mime=(r.headers.get('Content-Type')||'').split(';')[0].trim();
    if(!/^image\/(jpeg|png|webp|gif|avif)$/i.test(mime)) throw new Error('이미지 형식을 확인할 수 없습니다.');
    return new Blob([await bytesWithin(r,7_000_000)],{type:mime});
  }catch{ throw new Error('자사몰 사진을 브라우저에서 가져올 수 없습니다. 사진 파일을 직접 추가해 주세요.'); }
}
return {search,photo};
})();
