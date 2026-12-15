// POP MAKER 상품 이미지 검색 (GitHub Actions에서 실행)
// 순서: ABC마트·그랜드스테이지(아트닷컴) > 구글(SerpAPI) > 네이버(검색 API)
// 결과는 products/q/<key>.json 과 products/img/<파일> 로 이 저장소에 저장한다.
import {createHash} from 'node:crypto';

const env = process.env;
const REPO = env.REPO;
const malls = ['abcmart.a-rt.com', 'grandstage.a-rt.com'];
const mallName = host => host === malls[0] ? 'ABC마트' : '그랜드스테이지';
const normalize = s => String(s || '').toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');
const unescapeHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&(?:amp|quot|nbsp|apos|#39|lt|gt);/g, v => ({'&amp;':'&','&quot;':'"','&nbsp;':' ','&apos;':"'",'&#39;':"'",'&lt;':'<','&gt;':'>'})[v]).trim();
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function safeURL(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test(u.hostname)) return null;
    if (/\.(?:localhost|local|internal|test|example|invalid|onion|lan)$/i.test(u.hostname)) return null;
    return u;
  } catch { return null; }
}
async function get(url, headers = {}, ms = 9000) {
  const r = await fetch(url, {headers: {'User-Agent': UA, ...headers}, signal: AbortSignal.timeout(ms)});
  if (!r.ok) throw new Error('Upstream ' + r.status);
  return r;
}
async function htmlAt(url) {
  const r = await get(url, {'Accept': 'text/html', 'Accept-Language': 'ko-KR,ko;q=0.9'});
  return (await r.text()).slice(0, 3_500_000);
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
  return m ? unescapeHtml(m[1]) : '';
}
const productURL = (host, code) => 'https://' + host + '/product/new?prdtNo=' + code;
const pumaShort = style => /^PKI\d{8}$/i.test(normalize(style)) ? normalize(style).slice(3) : '';
const sameStyleCode = (a, b) => {
  const A = normalize(a), B = normalize(b);
  return Boolean(A && B && (A === B || pumaShort(A) === B || pumaShort(B) === A));
};
function onlineOptions(options) {
  const sizes = [...new Set((Array.isArray(options) ? options : []).map(x => String(x.optnName ?? x.prdtOptnNo ?? '').trim()).filter(x => /^\d{3}$/.test(x) && Number(x) >= 100 && Number(x) <= 400).map(Number))].sort((a, b) => a - b);
  if (sizes.length < 2) return sizes.join('');
  const step = sizes[1] - sizes[0];
  return sizes.every((n, i) => i === 0 || n - sizes[i - 1] === step) && [5, 10, 15, 20].includes(step) ? sizes[0] + '~' + sizes.at(-1) + ' (' + step + ')' : sizes.join(', ');
}
function price(x) { const n = Number(x); return Number.isSafeInteger(n) && n >= 1000 && n <= 9_999_999 ? n : null; }
function officialResult(host, code, query, {title, style, color, brand, original, reg, sale, size}) {
  const raw = safeURL(original);
  if (!raw || !['image.a-rt.com', ...malls].includes(raw.hostname)) return null;
  const sameStyle = sameStyleCode(style, query.style);
  const sameColor = normalize(color) && normalize(color) === normalize(query.color);
  const exactID = query.codes.includes(code) && (query.verifiedCode || !query.style && !query.color || sameStyle && (!query.color || sameColor));
  const exact = Boolean(exactID || sameStyle && sameColor);
  return {title: String(title || ''), style: String(style || ''), color: String(color || ''), brand: String(brand || ''), original: raw.href,
    page: productURL(host, code), code, reg: price(reg), sale: price(sale), size: String(size || ''), source: mallName(host),
    score: 100 + (exact ? 15 : sameStyle ? 5 : 0), exact, styleMatch: sameStyle, official: true};
}
const ajaxHeaders = referer => ({'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'Referer': referer});
async function visitProduct(host, code, query) {
  const page = productURL(host, code);
  try {
    const r = await get('https://' + host + '/product/info?' + new URLSearchParams({prdtNo: code, searchCouponYn: 'N'}), ajaxHeaders(page));
    const x = await r.json();
    if (String(x.prdtNo) === code) {
      const result = officialResult(host, code, query, {title: x.engPrdtName || x.prdtName, style: x.styleInfo, color: x.prdtColorInfo, brand: x.brand?.brandEnName, original: x.productImage?.[0]?.imageUrl, reg: x.productPrice?.normalAmt, sale: x.productPrice?.sellAmt, size: onlineOptions(x.productOption)});
      if (result) return result;
    }
  } catch {}
  try {
    const html = await htmlAt(page);
    if (meta(html, 'product:retailer_item_id') !== code) return null;
    return officialResult(host, code, query, {title: meta(html, 'og:title'), style: label(html, '스타일코드'), color: label(html, '색상코드'), original: meta(html, 'og:image')});
  } catch { return null; }
}
async function officialList(host, query, word = query.style || query.name) {
  const params = new URLSearchParams({sort: 'point', page: '1', perPage: '20', pageColumn: '3', smartSearchCheck: 'true', deviceCode: '10000', searchWord: word, firstSearchWord: word, tabGubun: 'total', searchPageGubun: 'product', firstSearchYn: 'Y', resultChannel: host === malls[0] ? '10001' : '10002', memberTypeCode: '10002'});
  params.append('channel', '10001'); params.append('channel', '10002');
  const origin = 'https://' + host;
  try {
    const r = await get(origin + '/display/search-word/result-total/list?' + params, ajaxHeaders(origin + '/display/search-word/result?searchWord=' + encodeURIComponent(word)));
    const body = await r.json();
    return [...(Array.isArray(body.SEARCH) ? body.SEARCH : []), ...(Array.isArray(body.SEARCH_PRODUCT_UPCOMING) ? body.SEARCH_PRODUCT_UPCOMING : [])]
      .filter(x => /^\d{10}$/.test(x.PRDT_NO || '') && (normalize(query.style) ? sameStyleCode(x.STYLE_INFO, query.style) : normalize([x.ENG_PRDT_NAME, x.PRDT_NAME].join(' ')).includes(normalize(word))))
      .slice(0, 5).map(x => ({host, code: x.PRDT_NO, row: x}));
  } catch { return []; }
}
async function officialSearch(query) {
  const direct = (await Promise.all(malls.flatMap(host => query.codes.map(code => visitProduct(host, code, query))))).filter(Boolean);
  if (direct.some(x => x.exact)) return direct.filter(x => x.exact);
  if (!query.style && !query.name) return direct;
  const alias = pumaShort(query.style);
  const rows = (await Promise.all(malls.map(async host => {
    const matches = await officialList(host, query);
    return matches.length || !alias ? matches : officialList(host, query, alias.slice(0, 6) + '-' + alias.slice(6));
  }))).flat();
  const distinct = new Map();
  for (const x of rows) {
    const preferred = x.row.CHNNL_NO === '10002' ? malls[1] : malls[0];
    if (!distinct.has(x.code) || x.host === preferred) distinct.set(x.code, x);
  }
  const recovered = await Promise.all([...distinct.values()].slice(0, 6).map(async ({host, code, row}) => {
    const detail = await visitProduct(host, code, query);
    return detail || officialResult(host, code, query, {title: row.ENG_PRDT_NAME || row.PRDT_NAME, style: row.STYLE_INFO, brand: row.BRAND_NAME, original: row.PRDT_IMAGE_URL, sale: row.PRDT_DC_PRICE});
  }));
  return [...direct, ...recovered.filter(Boolean)];
}
function publicProduct(html, query) {
  const values = [];
  for (const match of html.matchAll(/<script\s+[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const data = JSON.parse(match[1]); values.push(...[data].flatMap(x => Array.isArray(x) ? x : Array.isArray(x?.['@graph']) ? x['@graph'] : [x])); } catch {}
  }
  return values.find(x => {
    if (!x || ![x['@type']].flat().includes('Product')) return false;
    const full = normalize(query.style) + normalize(query.color);
    return [x.sku, x.mpn, x.productID].some(id => sameStyleCode(id, query.style) || Boolean(query.color && normalize(id) === full));
  });
}
async function enrichExternal(c, query) {
  const page = safeURL(c.page);
  if (!page || !/(^|\.)(puma\.com|nike\.com|adidas\.co\.kr|newbalance\.co\.kr|asics\.com|goat\.com|stockx\.com|skecherskorea\.co\.kr)$/.test(page.hostname)) return c;
  try {
    const data = publicProduct(await htmlAt(page.href), query);
    if (!data) return c;
    const brand = typeof data.brand === 'string' ? data.brand : data.brand?.name;
    const offer = [data.offers].flat().find(x => x?.priceCurrency === 'KRW' && price(x.price));
    const crossed = [offer?.priceSpecification].flat().find(x => x?.priceCurrency === 'KRW' && /StrikethroughPrice$/.test(x.priceType || '') && price(x.price) > price(offer?.price));
    const value = Array.isArray(data.size) ? data.size : data.size ? [data.size] : [];
    const size = onlineOptions(value.map(x => ({optnName: typeof x === 'string' ? x : x?.name})));
    return {...c, title: String(data.name || c.title), color: String(data.color || c.color || ''), brand: String(brand || c.brand || ''), reg: price(crossed?.price), sale: price(offer?.price), size, externalData: true};
  } catch { return c; }
}
async function fallbackSearch(query) {
  const alias = pumaShort(query.style);
  const searchStyle = alias ? alias.slice(0, 6) + '-' + alias.slice(6) : query.style;
  const q = [searchStyle, alias ? '' : query.color, query.brand || (alias ? 'PUMA' : ''), query.style ? '' : query.name].filter(Boolean).join(' ');
  if (!q) return {found: [], services: []};
  const providers = [];
  if (env.SERPAPI_KEY) providers.push(['구글', async () => {
    const url = new URL('https://serpapi.com/search.json');
    url.search = new URLSearchParams({engine: 'google_images', q, gl: 'kr', hl: 'ko', api_key: env.SERPAPI_KEY});
    const body = await (await get(url)).json();
    return (body.images_results || []).slice(0, 16).map(x => ({title: x.title, original: x.original, thumb: x.thumbnail, page: x.link, source: '구글'}));
  }]);
  if (env.NAVER_CLIENT_ID && env.NAVER_CLIENT_SECRET) providers.push(['네이버', async () => {
    const url = new URL('https://openapi.naver.com/v1/search/image');
    url.search = new URLSearchParams({query: q, display: '16', sort: 'sim'});
    const body = await (await get(url, {'X-Naver-Client-Id': env.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': env.NAVER_CLIENT_SECRET})).json();
    return (body.items || []).map(x => ({title: x.title, original: x.link, thumb: x.thumbnail, source: '네이버'}));
  }]);
  const settled = await Promise.allSettled(providers.map(([, run]) => run()));
  const found = settled.flatMap((r, i) => r.status === 'fulfilled' ? r.value.map((x, j) => {
    const title = unescapeHtml(x.title);
    const norm = normalize(title);
    const style = normalize(query.style), color = normalize(query.color), brand = normalize(query.brand);
    const evidence = (title + ' ' + (safeURL(x.page)?.pathname || '')).toUpperCase();
    const fixed = parts => new RegExp('(?:^|[^A-Z0-9])' + parts.join('[ _./-]*') + '(?:$|[^A-Z0-9])').test(evidence);
    const vendorSKU = Boolean(alias && fixed([alias.slice(0, 6), alias.slice(6)]));
    const sameStyle = style.length >= 4 && (norm.includes(style) || vendorSKU);
    const sameColor = color.length >= 2 && norm.includes(color);
    const sku = vendorSKU || (style.length >= 4 && color.length >= 2 && fixed([style, color])) || (style.length >= 4 && color.length >= 3 && fixed([style]) && sameColor);
    return {...x, title, style: sameStyle ? query.style : '', color: sku ? query.color : '', brand: alias ? 'PUMA' : '', exact: false, auto: sku, score: (sku ? 90 : sameStyle ? 50 : 0) + (sameColor ? 14 : 0) + (brand && norm.includes(brand) ? 5 : 0) + (16 - j) / 20 + i / 100};
  }) : []);
  found.sort((a, b) => b.score - a.score);
  const enriched = await Promise.all(found.slice(0, 5).map(x => x.auto ? enrichExternal(x, query) : x));
  return {found: [...enriched, ...found.slice(5)], services: ['구글', '네이버'].map(source => {
    const index = providers.findIndex(([name]) => name === source);
    return {source, state: index < 0 ? 'missing' : settled[index].status === 'fulfilled' ? 'ok' : 'failed'};
  })};
}

// ── 저장소에 쓰기 ──
const API = 'https://api.github.com/repos/' + REPO + '/contents/';
const ghHeaders = {'Authorization': 'Bearer ' + env.GITHUB_TOKEN, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json'};
async function shaOf(path) {
  const r = await fetch(API + path, {headers: ghHeaders});
  return r.ok ? (await r.json()).sha : '';
}
async function put(path, base64, message, overwrite) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const sha = overwrite ? await shaOf(path) : '';
    const r = await fetch(API + path, {method: 'PUT', headers: ghHeaders, body: JSON.stringify({message, content: base64, ...(sha ? {sha} : {})})});
    if (r.ok) return true;
    if (r.status === 422 && !overwrite) return true; // 같은 사진이 이미 있음
    if (![409, 422].includes(r.status)) throw new Error('저장 실패 ' + r.status + ' ' + (await r.text()).slice(0, 200));
    await new Promise(res => setTimeout(res, 500 + Math.random() * 1000));
  }
  throw new Error('저장 충돌');
}
const types = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif'};
async function saveImage(urls) {
  for (const value of urls) {
    const u = safeURL(value);
    if (!u) continue;
    try {
      const r = await get(u.href, {'Accept': 'image/jpeg,image/png,image/webp,image/avif,image/gif'});
      const type = r.headers.get('Content-Type')?.split(';')[0].toLowerCase();
      if (!types[type]) continue;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length < 500 || bytes.length > 7_000_000) continue;
      const path = 'products/img/' + createHash('sha1').update(bytes).digest('hex') + '.' + types[type];
      await put(path, bytes.toString('base64'), '상품 사진 저장', false);
      return path;
    } catch {}
  }
  return '';
}

async function run(raw) {
  const clip = (k, max) => String(raw[k] || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  const key = clip('key', 64);
  if (!/^[a-f0-9]{24,64}$/.test(key)) return;
  const code = clip('code', 10).replace(/\D/g, '');
  const query = {style: clip('style', 45), color: clip('color', 50), brand: clip('brand', 40), name: clip('name', 85),
    codes: /^\d{7}$/.test(code) ? ['101' + code] : /^\d{10}$/.test(code) ? [code] : [], verifiedCode: clip('qr', 1) === '1'};
  const bypass = clip('fallback', 1) === '1';
  let candidates = [], services = [];
  if (query.style || query.name || query.codes.length) {
    const official = await officialSearch(query);
    const officialStyle = official.filter(x => x.styleMatch);
    if (!query.color && officialStyle.length > 0 && new Set(officialStyle.map(x => x.code)).size === 1) for (const x of officialStyle) x.exact = true;
    const useful = official.some(x => x.exact || x.styleMatch && !query.color);
    const fallback = !useful || bypass ? await fallbackSearch(query) : {found: [], services: []};
    services = fallback.services;
    const pool = [...official, ...fallback.found].sort((a, b) => b.score - a.score);
    const seen = new Set();
    for (const x of pool) {
      const identity = x.code || x.original;
      if (!identity || seen.has(identity)) continue;
      seen.add(identity);
      const image = await saveImage([x.original, x.thumb]);
      if (!image) continue;
      candidates.push({title: String(x.title || '').slice(0, 190), source: x.source, page: safeURL(x.page)?.href || '', style: x.style || '', color: x.color || '', brand: x.brand || '', code: x.code || '', reg: x.reg ?? null, sale: x.sale ?? null, size: x.size || '', official: Boolean(x.official), externalData: Boolean(x.externalData), exact: x.exact, auto: Boolean(x.auto), image});
      if (candidates.length === 8) break;
    }
  }
  const result = {at: Date.now(), candidates, services};
  await put('products/q/' + key + '.json', Buffer.from(JSON.stringify(result)).toString('base64'), '상품 검색 결과 · ' + (query.style || code || query.name), true);
  console.log(key, query.style || code || query.name, '→', candidates.length + '개', candidates.map(c => c.source + (c.exact ? '(일치)' : '')).join(', '));
}

let list = [];
try { list = JSON.parse(env.QUERIES || '[]'); } catch {}
if (!Array.isArray(list)) list = [];
const queue = list.slice(0, 25);
await Promise.all(Array.from({length: Math.min(4, queue.length)}, async () => {
  while (queue.length) {
    const q = queue.shift();
    try { await run(q || {}); } catch (e) { console.error('실패', e.message); }
  }
}));
