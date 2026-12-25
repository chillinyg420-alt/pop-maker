'use strict';
/* 가격표(Shoe Card 출력)와 매장 재고(스타일별 입출고실적조회) 엑셀을 읽어 이번 주 상품 목록을 만든다.
   재고 파일에는 상품코드가 없어 브랜드·상품명·스타일·컬러로 가격표와 맞춘다. */
importScripts('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
const EXCLUDE = new Set(['0539', '0675']);      // ST·KM 성서홈플러스점 (폐점 예정, 2026-12-25)
const T = v => String(v ?? '').replace(/\s+/g, ' ').trim(), K = v => T(v).toUpperCase(), num = v => Math.round(Number(String(v ?? '').replace(/,/g, '')) || 0);
function read(buf){
  const wb = XLSX.read(buf, {type: 'array', dense: true, cellText: false, cellHTML: false, cellFormula: false});
  const ws = wb.Sheets[wb.SheetNames[0]], rows = ws['!data'] || ws;
  let head = null; const info = [], out = [];
  for(let i = 0; i < rows.length; i++){
    const r = rows[i]; if(!r) continue;
    const first = T(r[0]?.v);
    if(!head){ if(first.toUpperCase() === 'NO'){ head = {}; r.forEach((c, k) => { if(c?.v != null) head[T(c.v)] = k; }); } else if(first) info.push(first); }
    else if(/^\d+$/.test(first)) out.push(r);
  }
  const need = k => k.every(x => head && x in head);
  const kind = need(['상품코드', '판매가', '정상가', '스타일', '컬러', '브랜드', '상품']) ? 'price' : need(['점코드', '현재재고', '스타일', '컬러', '브랜드', '상품']) ? 'stock' : '';
  return {kind, head, info, rows: out};
}
const dateOf = info => { const s = info.join('\n'), a = s.match(/기준일자\s*:\s*(\d{4}-\d\d-\d\d)/), b = s.match(/(\d{4})년\s*(\d+)월\s*(\d+)일/); return a ? a[1] : b ? `${b[1]}-${b[2].padStart(2, '0')}-${b[3].padStart(2, '0')}` : ''; };
function build(P, S, names){
  const price = new Map(), full = new Map(), loose = new Map(), push = (m, k, v) => { const a = m.get(k); if(a) a.push(v); else m.set(k, [v]); };
  const p = k => P.head[k];
  for(const r of P.rows){
    const g = k => r[p(k)]?.v, c = T(g('상품코드')).padStart(7, '0');
    price.set(c, [c, T(g('브랜드')), T(g('브랜드라인')), T(g('상품')), T(g('스타일')), T(g('컬러')), num(g('정상가')), num(g('판매가')), T(g('분류')), T(g('이미지'))]);
    const k = [K(g('브랜드')), K(g('스타일')), K(g('컬러'))].join('\t');
    push(full, k + '\t' + K(g('상품')) + '\t' + num(g('정상가')), c); push(loose, k, c);
  }
  const stores = new Map(), stock = new Map(), miss = new Map();
  for(const r of S.rows){
    const g = k => r[S.head[k]]?.v, s = T(g('점코드')).padStart(4, '0'), q = num(g('현재재고'));
    if(EXCLUDE.has(s)) continue;
    stores.set(s, T(g('점'))); if(q <= 0) continue;
    const k = [K(g('브랜드')), K(g('스타일')), K(g('컬러'))].join('\t');
    const hit = full.get(k + '\t' + K(g('상품')) + '\t' + num(g('정상가'))) || loose.get(k);
    if(!hit){ miss.set(k, (miss.get(k) || 0) + q); continue; }
    const c = hit.reduce((a, b) => a > b ? a : b);        // 같은 상품이 여러 코드면 가장 최근 코드
    if(!stock.has(c)) stock.set(c, new Map());
    stock.get(c).set(s, (stock.get(c).get(s) || 0) + q);
  }
  const order = [...stores.keys()].sort(), si = new Map(order.map((s, i) => [s, i])), items = [];
  for(const [c, row] of price) if(stock.has(c)) items.push([...row, [...stock.get(c)].sort((a, b) => a[0] < b[0] ? -1 : 1).flatMap(([s, q]) => [si.get(s), q])]);
  return {list: {v: 1, date: dateOf(P.info), made: Date.now(), source: names, cols: ['code', 'brand', 'line', 'name', 'style', 'color', 'reg', 'sale', 'cls', 'card', 'stock'],
    stores: order.map(s => ({c: s, n: stores.get(s)})), items}, stockDate: dateOf(S.info), miss: [...miss.keys()].slice(0, 5).map(k => k.replace(/\t/g, ' ')), missCount: miss.size,
    bad: items.filter(x => x[6] <= 0 || x[7] <= 0 || x[7] > x[6]).length};
}
let P = null, S = null, names = {};
onmessage = e => {
  try{
    const {name, buf} = e.data, t = read(new Uint8Array(buf));
    if(!t.kind) throw new Error(`「${name}」은 가격표(Shoe Card 출력)나 재고(스타일별 입출고실적조회) 엑셀이 아닙니다.`);
    if(!t.rows.length) throw new Error(`「${name}」에 상품이 없습니다.`);
    if(t.kind === 'price'){ P = t; names.price = name; } else { S = t; names.stock = name; }
    postMessage({kind: t.kind, name, count: t.rows.length, date: dateOf(t.info), result: P && S ? build(P, S, {...names}) : null});
  }catch(err){ postMessage({error: err.message || '엑셀을 읽지 못했습니다.'}); }
};
