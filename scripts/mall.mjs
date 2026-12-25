// 온라인몰(ABC마트·그랜드스테이지)에서 상품 정보를 찾는 공통 함수 (photos.mjs 가 씀)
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
let netErrors = 0; // 쇼핑몰 연결 실패 횟수 (다시 시도 판단용)
async function get(url, headers = {}, ms = 12000) {
  const host = (() => { try { return new URL(url).host; } catch { return '?'; } })();
  let r;
  try { r = await fetch(url, {headers: {'User-Agent': UA, ...headers}, signal: AbortSignal.timeout(ms)}); }
  catch (e) { if (malls.includes(host)) netErrors++; console.log('  연결 실패', host, e.name, e.cause?.code || e.message); throw e; }
  if (!r.ok) { if (malls.includes(host) && r.status !== 404) netErrors++; console.log('  응답 오류', host, r.status); throw new Error('Upstream ' + r.status); }
  return r;
}
const productURL = (host, code) => 'https://' + host + '/product/new?prdtNo=' + code;
const pumaShort = style => /^PKI\d{8}$/i.test(normalize(style)) ? normalize(style).slice(3) : '';
const sameStyleCode = (a, b) => {
  const A = normalize(a), B = normalize(b);
  return Boolean(A && B && (A === B || pumaShort(A) === B || pumaShort(B) === A));
};
function price(x) { const n = Number(x); return Number.isSafeInteger(n) && n >= 1000 && n <= 9_999_999 ? n : null; }
function officialResult(host, code, query, {title, style, color, brand, original, reg, sale, size}) {
  const raw = safeURL(original);
  if (!raw || !['image.a-rt.com', ...malls].includes(raw.hostname)) return null;
  const sameStyle = sameStyleCode(style, query.style);
  const sameColor = normalize(color) && normalize(color) === normalize(query.color);
  const exactID = query.codes.includes(code) && (query.verifiedCode || !query.style && !query.color || sameStyle && (!query.color || sameColor));
  const exact = Boolean(exactID || sameStyle && sameColor);
  return {title: String(title || ''), style: String(style || ''), color: String(color || ''), brand: String(brand || ''), original: raw.href,
    page: productURL(host, code), code, reg: price(reg), sale: price(sale), source: mallName(host),
    score: 100 + (exact ? 15 : sameStyle ? 5 : 0), exact, styleMatch: sameStyle, official: true};
}
const ajaxHeaders = referer => ({'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'Referer': referer});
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
const types = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif'};
export {officialList, pumaShort, officialResult, ajaxHeaders, productURL, safeURL, get, types};
export const mallErrors = () => netErrors;
