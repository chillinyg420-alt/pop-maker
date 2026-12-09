const malls = ['abcmart.a-rt.com', 'grandstage.a-rt.com'];
const mallName = host => host === malls[0] ? 'ABC마트' : '그랜드스테이지';
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const imageTypes = /^image\/(jpeg|png|webp|gif|avif)$/i;
const normalize = s => String(s || '').toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');
const unescapeHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&(?:amp|quot|nbsp|apos|#39|lt|gt);/g, v => ({'&amp;':'&','&quot;':'"','&nbsp;':' ','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>'})[v]);
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const b64 = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const from64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const error = (message, status = 400) => json({message}, status);
function json(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control':'no-store'}});
}
function safeImageURL(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hostname.length > 240) return null;
    if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test(u.hostname)) return null;
    if (/\.(?:localhost|local|internal|test|example|invalid|onion|lan)$/i.test(u.hostname)) return null;
    return u;
  } catch { return null; }
}
async function get(url, headers = {}, ms = 6500) {
  const r = await fetch(url, {headers, redirect:'manual', signal:AbortSignal.timeout(ms)});
  if (!r.ok) { await r.body?.cancel(); throw new Error('Upstream ' + r.status); }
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
  return {title:String(title||''), style:String(style||''), color:String(color||''), brand:String(brand||''), original:raw.href,
    page:productURL(host,code), code, reg:price(reg),sale:price(sale),size:String(size||''), source:mallName(host),
    score:100+(exact?15:sameStyle?5:0), exact, styleMatch:sameStyle, official:true};
}
const ajaxHeaders = referer => ({'Accept':'application/json','X-Requested-With':'XMLHttpRequest','Referer':referer});
async function visitProduct(host,code,query){
  const page=productURL(host,code);
  const url='https://'+host+'/product/info?'+new URLSearchParams({prdtNo:code,searchCouponYn:'N'});
  try{
    const r=await get(url,ajaxHeaders(page),8500);
    const x=JSON.parse(decoder.decode(await bytesWithin(r,2_000_000)));
    if(String(x.prdtNo)===code){
      const result=officialResult(host,code,query,{title:x.engPrdtName||x.prdtName,style:x.styleInfo,color:x.prdtColorInfo,brand:x.brand?.brandEnName,original:x.productImage?.[0]?.imageUrl,reg:x.productPrice?.normalAmt,sale:x.productPrice?.sellAmt,size:onlineOptions(x.productOption)});
      if(result) return result;
    }
  }catch{}
  try{
    const html=await htmlAt(page);
    if(meta(html,'product:retailer_item_id')!==code) return null;
    return officialResult(host,code,query,{title:meta(html,'og:title'),style:label(html,'스타일코드'),color:label(html,'색상코드'),original:meta(html,'og:image')});
  }catch{ return null; }
}
async function officialList(host,query,word=query.style||query.name){
  const params=new URLSearchParams({sort:'point',page:'1',perPage:'20',pageColumn:'3',smartSearchCheck:'true',deviceCode:'10000',searchWord:word,firstSearchWord:word,tabGubun:'total',searchPageGubun:'product',firstSearchYn:'Y',resultChannel:host===malls[0]?'10001':'10002',memberTypeCode:'10002'});
  params.append('channel','10001'); params.append('channel','10002');
  const origin='https://'+host;
  try{
    const r=await get(origin+'/display/search-word/result-total/list?'+params,ajaxHeaders(origin+'/display/search-word/result?searchWord='+encodeURIComponent(word)));
    const body=JSON.parse(decoder.decode(await bytesWithin(r,2_500_000)));
    return [...(Array.isArray(body.SEARCH)?body.SEARCH:[]),...(Array.isArray(body.SEARCH_PRODUCT_UPCOMING)?body.SEARCH_PRODUCT_UPCOMING:[])]
      .filter(x=>/^\d{10}$/.test(x.PRDT_NO||'') && (normalize(query.style) ? sameStyleCode(x.STYLE_INFO,query.style) : normalize([x.ENG_PRDT_NAME,x.PRDT_NAME].join(' ')).includes(normalize(word))))
      .slice(0,5).map(x=>({host,code:x.PRDT_NO,row:x}));
  }catch{ return []; }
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
async function google(env, engine, q) {
  const url = new URL('https://serpapi.com/search.json');
  url.search = new URLSearchParams({engine, q, gl:'kr', hl:'ko', api_key:env.SERPAPI_KEY});
  return (await get(url)).json();
}
function publicProduct(html,query){
  const values=[];
  for(const match of html.matchAll(/<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    try{
      const data=JSON.parse(match[1]);
      values.push(...[data].flatMap(x=>Array.isArray(x)?x:Array.isArray(x?.['@graph'])?x['@graph']:[x]));
    }catch{}
  }
  return values.find(x=>{
    if(!x || ![x['@type']].flat().includes('Product')) return false;
    const full=normalize(query.style)+normalize(query.color);
    return [x.sku,x.mpn,x.productID].some(id=>sameStyleCode(id,query.style) || Boolean(query.color && normalize(id)===full));
  });
}
async function enrichExternal(c,query){
  const page=safeImageURL(c.page);
  if(!page || !/(^|\.)(puma\.com|nike\.com|adidas\.co\.kr|newbalance\.co\.kr|asics\.com|goat\.com|stockx\.com|skecherskorea\.co\.kr)$/.test(page.hostname)) return c;
  try{
    const data=publicProduct(await htmlAt(page.href),query);
    if(!data) return c;
    const brand=typeof data.brand==='string'?data.brand:data.brand?.name;
    const offer=[data.offers].flat().find(x=>x?.priceCurrency==='KRW' && price(x.price));
    const crossed=[offer?.priceSpecification].flat().find(x=>x?.priceCurrency==='KRW' && /StrikethroughPrice$/.test(x.priceType||'') && price(x.price)>price(offer?.price));
    const value=Array.isArray(data.size)?data.size:data.size?[data.size]:[];
    const size=onlineOptions(value.map(x=>({optnName:typeof x==='string'?x:x?.name})));
    return {...c,title:String(data.name||c.title),color:String(data.color||c.color||''),brand:String(brand||c.brand||''),reg:price(crossed?.price),sale:price(offer?.price),size,externalData:true};
  }catch{ return c; }
}
async function fallbackSearch(query, env) {
  const alias=pumaShort(query.style);
  const searchStyle=alias?alias.slice(0,6)+'-'+alias.slice(6):query.style;
  const q = [searchStyle,alias?'':query.color,query.brand||(alias?'PUMA':''),query.style ? '' : query.name].filter(Boolean).join(' ');
  if (!q) return {found:[], services:[]};
  const providers = [];
  if (env.SERPAPI_KEY) providers.push(['구글', async () => ((await google(env, 'google_images', q)).images_results || []).slice(0, 16).map(x => ({title:x.title, original:x.original, thumb:x.thumbnail, page:x.link, source:'구글'}))]);
  if (env.NAVER_CLIENT_ID && env.NAVER_CLIENT_SECRET) providers.push(['네이버', async () => {
    const url = new URL('https://naverapihub.apigw.ntruss.com/search/v1/image');
    url.search = new URLSearchParams({query:q,display:'16',sort:'sim',format:'json'});
    const body = await (await get(url, {'X-NCP-APIGW-API-KEY-ID':env.NAVER_CLIENT_ID,'X-NCP-APIGW-API-KEY':env.NAVER_CLIENT_SECRET})).json();
    return (body.items || []).map(x => ({title:x.title, original:x.link, thumb:x.thumbnail, source:'네이버'}));
  }]);
  const settled = await Promise.allSettled(providers.map(([,run]) => run()));
  const found = settled.flatMap((r,i) => r.status === 'fulfilled' ? r.value.map((x,j) => {
    const title = unescapeHtml(x.title);
    const norm = normalize(title);
    const style = normalize(query.style), color = normalize(query.color), brand = normalize(query.brand);
    const evidence=(title+' '+(safeImageURL(x.page)?.pathname || '')).toUpperCase();
    const fixed=(parts)=>new RegExp('(?:^|[^A-Z0-9])'+parts.join('[ _./-]*')+'(?:$|[^A-Z0-9])').test(evidence);
    const vendorSKU=Boolean(alias && fixed([alias.slice(0,6),alias.slice(6)]));
    const sameStyle = style.length >= 4 && (norm.includes(style) || vendorSKU);
    const sameColor = color.length >= 2 && norm.includes(color);
    const sku = vendorSKU || (style.length>=4 && color.length>=2 && fixed([style,color])) || (style.length>=4 && color.length>=3 && fixed([style]) && sameColor);
    return {...x, title, style:sameStyle?query.style:'',color:sku?query.color:'',brand:alias?'PUMA':'',exact:false, auto:sku, score:(sku ? 90 : sameStyle ? 50 : 0) + (sameColor ? 14 : 0) + (brand && norm.includes(brand) ? 5 : 0) + (16 - j) / 20 + i / 100};
  }) : []);
  found.sort((a,b)=>b.score-a.score);
  const enriched=await Promise.all(found.slice(0,5).map(x=>x.auto?enrichExternal(x,query):x));
  return {found:[...enriched,...found.slice(5)], services:['구글','네이버'].map(source => {
    const index = providers.findIndex(([name]) => name === source);
    return {source, state:index < 0 ? 'missing' : settled[index].status === 'fulfilled' ? 'ok' : 'failed'};
  })};
}
async function signingKey(env) {
  if (!env.IMAGE_TOKEN_SECRET || env.IMAGE_TOKEN_SECRET.length < 24) throw new Error('Image token configuration');
  return crypto.subtle.importKey('raw', encoder.encode(env.IMAGE_TOKEN_SECRET), {name:'HMAC',hash:'SHA-256'}, false, ['sign','verify']);
}
async function makeToken(key, original, thumb) {
  const data = b64(encoder.encode(JSON.stringify([original, thumb || '', Date.now() + 86_400_000])));
  const signature = b64(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data))));
  return data + '.' + signature;
}
async function imageResponse(token, env) {
  const [data,sig,...rest] = token.split('.');
  if (!data || !sig || rest.length || token.length > 7000 || !/^[\w.-]+$/.test(token)) return error('이미지 주소를 확인해 주세요.', 404);
  const key = await signingKey(env);
  let decoded;
  try {
    if (!await crypto.subtle.verify('HMAC', key, from64(sig), encoder.encode(data))) return error('이미지 주소를 확인해 주세요.', 404);
    decoded = JSON.parse(decoder.decode(from64(data)));
  } catch { return error('이미지 주소를 확인해 주세요.',404); }
  const [original, thumb, expires] = decoded;
  if (expires < Date.now()) return error('다시 검색해 주세요.', 410);
  for (const url of [original,thumb]) {
    const u = safeImageURL(url);
    if (!u) continue;
    try {
      const r = await get(u.href, {'Accept':'image/jpeg,image/png,image/webp,image/avif,image/gif'});
      const type = r.headers.get('Content-Type')?.split(';')[0];
      if (!imageTypes.test(type || '')) { await r.body?.cancel(); continue; }
      const bytes = await bytesWithin(r, 7_000_000);
      return new Response(bytes, {headers:{'Content-Type':type,'Cache-Control':'public, max-age=1800'}});
    } catch {}
  }
  return error('원본 이미지를 가져올 수 없습니다.', 404);
}
async function search(url, env, request, ctx) {
  const getParam = (key, max) => (url.searchParams.get(key) || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const code = getParam('code', 10);
  const query = {style:getParam('style',45),color:getParam('color',50),brand:getParam('brand',40),name:getParam('name',85),codes:/^\d{7}$/.test(code)?['101'+code]:/^\d{10}$/.test(code)?[code]:[], verifiedCode:getParam('qr',1)==='1'};
  if (!query.style && !query.name && !query.codes.length) return error('품번 또는 상품명을 입력해 주세요.');
  const bypass = getParam('fallback',1) === '1';
  const cached = new Request(url.origin + '/internal/search-v2?' + new URLSearchParams({q:JSON.stringify(query),b:String(bypass)}));
  const hit = await caches.default.match(cached);
  if (hit) return hit;
  if (!await allowed(env.SEARCH_LIMIT,request)) return error('잠시 후 다시 검색해 주세요.',429);
  const official = await officialSearch(query);
  const officialStyle=official.filter(x=>x.styleMatch);
  const selectOne= !query.color && officialStyle.length>0 && new Set(officialStyle.map(x=>x.code)).size===1;
  if(selectOne) for(const x of officialStyle) x.exact=true;
  const hasUsefulOfficial=official.some(x=>x.exact || x.styleMatch && !query.color);
  const fallback = !hasUsefulOfficial || bypass ? await fallbackSearch(query,env) : {found:[],services:[]};
  const pool = [...official, ...fallback.found].sort((a,b)=>b.score-a.score);
  const key = await signingKey(env);
  const seen = new Set();
  const candidates = [];
  for (const x of pool) {
    const original = safeImageURL(x.original) || safeImageURL(x.thumb);
    const identity=x.code||original?.href;
    if (!original || original.href.length > 2000 || seen.has(identity)) continue;
    seen.add(identity);
    const thumb = safeImageURL(x.thumb);
    candidates.push({title:x.title.slice(0,190), source:x.source, page:safeImageURL(x.page)?.href || '', style:x.style || '', color:x.color || '', brand:x.brand || '', code:x.code||'', reg:x.reg??null, sale:x.sale??null, size:x.size||'', official:Boolean(x.official), externalData:Boolean(x.externalData), exact:x.exact, auto:Boolean(x.auto), image:'/images/' + await makeToken(key,original.href,thumb?.href.length <= 2000 ? thumb.href : '')});
    if (candidates.length === 10) break;
  }
  const result = json({candidates,services:fallback.services});
  if (candidates.length && !fallback.services.some(x=>x.state==='failed')) {
    const cacheResult = new Response(result.clone().body, {headers:{'Content-Type':'application/json','Cache-Control':'public, max-age=900'}});
    ctx.waitUntil(caches.default.put(cached, cacheResult));
  }
  return result;
}
async function allowed(binding, request) {
  return !binding || (await binding.limit({key:request.headers.get('CF-Connecting-IP') || 'local'})).success;
}
async function hash(s) { return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(s)))); }
function parseEvent(body) {
  if (typeof body?.name !== 'string' || !body.name.trim() || !Array.isArray(body.imgs) || !body.imgs.length || body.imgs.length > 30) return null;
  const imgs = [];
  const seen = new Set();
  for (const x of body.imgs) {
    if (!x || !idPattern.test(x.id || '') || seen.has(x.id) || !['D','L','P'].includes(x.fmt) || !['bg','sign','off'].includes(x.kind)) return null;
    if (x.kind==='bg' && (!Array.isArray(x.box) || x.box.length!==4 || x.box.some(n=>!Number.isFinite(n) || n<0 || n>1) || x.box[0]>=x.box[2] || x.box[1]>=x.box[3])) return null;
    if (typeof x.data!=='string' || x.data.length > 1_400_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(x.data)) return null;
    let bytes;
    try { bytes = from64(x.data.slice(23)); } catch { return null; }
    if (bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255 || bytes.at(-2)!==255 || bytes.at(-1)!==217) return null;
    seen.add(x.id);
    imgs.push({id:x.id,fmt:x.fmt,kind:x.kind,fit:x.fit==='contain'?'contain':'',box:x.kind==='bg'?x.box:null,w:Number(x.w)||0,h:Number(x.h)||0, hash:/^[01]{144}$/.test(x.hash||'')?x.hash:'', bytes});
  }
  return {name:body.name.trim().slice(0,80), imgs};
}
async function events(request,url,env) {
  const db = env.DB;
  if (!db) return error('행사 저장소 연결을 확인해 주세요.',503);
  const parts = url.pathname.slice(1).split('/');
  const [,id,photo] = parts;
  if (parts.length === 1 && request.method==='GET') {
    const cursor = url.searchParams.get('before')?.split(':');
    const limit = 30;
    const columns = 'SELECT id,name,added,updated,images FROM events';
    const stmt = cursor?.length===2 && /^\d+$/.test(cursor[0]) && idPattern.test(cursor[1])
      ? db.prepare(columns+' WHERE (added,id) < (?,?) ORDER BY added DESC,id DESC LIMIT ?').bind(Number(cursor[0]),cursor[1],limit)
      : db.prepare(columns+' ORDER BY added DESC,id DESC LIMIT ?').bind(limit);
    const {results} = await stmt.all();
    const last = results.at(-1);
    return json({events:results.map(({images,...e})=>({...e,imgs:JSON.parse(images)})), next:results.length===limit ? last.added+':'+last.id : ''});
  }
  if (!idPattern.test(id || '') || parts.length>3) return error('행사를 찾지 못했습니다.',404);
  if(request.method==='GET' && !photo){
    const row=await db.prepare('SELECT id,name,added,updated,images FROM events WHERE id=?').bind(id).first();
    if(!row) return error('행사를 찾지 못했습니다.',404);
    const {images,...ev}=row;
    return json({...ev,imgs:JSON.parse(images)});
  }
  if (request.method==='GET' && idPattern.test(photo || '')) {
    const row = await db.prepare('SELECT data FROM event_images WHERE event_id=? AND id=?').bind(id,photo).first();
    return row ? new Response(new Uint8Array(row.data), {headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=300'}}) : error('행사 이미지를 찾지 못했습니다.',404);
  }
  if (photo || !['PUT','DELETE'].includes(request.method)) return error('지원하지 않는 요청입니다.',405);
  if (!await allowed(env.UPLOAD_LIMIT,request)) return error('잠시 후 다시 등록해 주세요.',429);
  const token = request.headers.get('X-Event-Key') || '';
  if (!/^[a-f\d-]{36}$/.test(token)) return error('등록 기기의 수정 권한이 필요합니다.',403);
  const owner = await hash(token);
  if (request.method==='DELETE') {
    const result = await db.prepare('DELETE FROM events WHERE id=? AND owner=?').bind(id,owner).run();
    return result.meta.changes ? json({ok:true}) : error('등록 기기의 수정 권한이 필요합니다.',403);
  }
  let event;
  try { event=parseEvent(JSON.parse(decoder.decode(await bytesWithin(request, 16_000_000)))); } catch {}
  if (!event) return error('행사 파일을 확인해 주세요. 이미지는 행사당 최대 30장, 전체 약 12MB까지 등록할 수 있습니다.');
  const now = Date.now();
  const metadata = JSON.stringify(event.imgs.map(({bytes,...x})=>x));
  const guard = 'EXISTS (SELECT 1 FROM events WHERE id=? AND owner=?)';
  const statements = [
    db.prepare('INSERT INTO events VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,updated=excluded.updated,images=excluded.images WHERE events.owner=excluded.owner').bind(id,owner,event.name,now,now,metadata),
    db.prepare('DELETE FROM event_images WHERE event_id=? AND '+guard).bind(id,id,owner),
    ...event.imgs.map(x=>db.prepare('INSERT INTO event_images SELECT ?,?,? WHERE '+guard).bind(id,x.id,x.bytes,id,owner))
  ];
  const [result] = await db.batch(statements);
  return result.meta.changes ? json({ok:true,updated:now}) : error('등록 기기의 수정 권한이 필요합니다.',403);
}
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowedOrigin = env.SITE_ORIGIN;
    const cors = {'Vary':'Origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"};
    if (origin && origin === allowedOrigin) cors['Access-Control-Allow-Origin'] = origin;
    let response;
    try {
      if (origin && origin !== allowedOrigin) response = error('사이트 주소 설정을 확인해 주세요.',403);
      else if (request.method==='OPTIONS') response = new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, PUT, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Event-Key','Access-Control-Max-Age':'600'}});
      else if (request.method==='GET' && url.pathname==='/health') response = json({ok:true,events:Boolean(env.DB),imageSearch:Boolean(env.IMAGE_TOKEN_SECRET?.length>=24),google:Boolean(env.SERPAPI_KEY),naver:Boolean(env.NAVER_CLIENT_ID && env.NAVER_CLIENT_SECRET)});
      else if (url.pathname==='/search' && request.method==='GET') response = await search(url,env,request,ctx);
      else if (url.pathname.startsWith('/images/') && request.method==='GET') response = await imageResponse(url.pathname.slice(8),env);
      else if (/^\/events(?:\/|$)/.test(url.pathname)) response = await events(request,url,env);
      else response = error('요청 주소를 찾지 못했습니다.',404);
    } catch (e) {
      console.error(e.message);
      response = error('연결 설정 또는 서비스 상태를 확인하고 다시 시도해 주세요.',503);
    }
    const headers = new Headers(response.headers);
    for (const [key,val] of Object.entries(cors)) headers.set(key,val);
    return new Response(response.body,{status:response.status,headers});
  }
};
