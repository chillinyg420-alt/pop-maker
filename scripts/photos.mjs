// POP MAKER 주간 상품 사진 미리 저장 (GitHub Actions에서 실행)
// data/current.json(재고 있는 상품 목록)이 바뀌면 사진이 없는 상품만 찾아 data/w/<상품코드>.jpg 로 저장한다.
// 찾는 곳은 아트닷컴 자사몰만: ABC마트 온라인몰 > 그랜드스테이지 (구글·네이버는 쓰지 않음, 2026-12-21 사용자 결정).
// data/photos.json: 찾은 사진 { m: { 상품코드: 출처 } } · scripts/photo-miss.json: 못 찾은 상품 { 상품코드: 시각 }
import {readFileSync, writeFileSync, readdirSync, mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {officialList, pumaShort, officialResult, ajaxHeaders, productURL, safeURL, get, types, mallErrors} from './mall.mjs';

const env = process.env;
const START = Date.now();
const MAX_MS = Number(env.MAX_MINUTES || 150) * 60_000;
const RETRY_MISS_MS = 7 * 86_400_000;           // 못 찾은 상품은 1주 뒤에 다시 찾는다
const data = JSON.parse(readFileSync('data/current.json', 'utf8'));
const FOUND = 'data/photos.json', MISS = 'scripts/photo-miss.json';
const state = {m: {...JSON.parse(readFileSync(MISS, 'utf8')), ...JSON.parse(readFileSync(FOUND, 'utf8')).m}};
mkdirSync('data/w', {recursive: true});

const C = Object.fromEntries(data.cols.map((k, i) => [k, i]));
const force = env.FORCE === '1';
const todo = data.items.filter(it => {
  const v = state.m[it[C.code]];
  if (force || v === undefined) return true;
  return typeof v === 'number' && (v < Number(env.RETRY_BEFORE || 0) || Date.now() - v > RETRY_MISS_MS);
});
console.log('상품', data.items.length, '· 이번에 찾을 상품', todo.length);

function sh(cmd, args, opts = {}) { return execFileSync(cmd, args, {stdio: ['pipe', 'pipe', 'inherit'], ...opts}); }
function saveState(left) {
  const pick = t => Object.fromEntries(Object.entries(state.m).filter(([, v]) => typeof v === t));
  writeFileSync(FOUND, JSON.stringify({date: data.date, made: data.made, m: pick('string')}));
  writeFileSync(MISS, JSON.stringify(pick('number')));
}
function commit(message) {
  sh('git', ['add', '--sparse', FOUND, MISS]);
  if (readdirSync('data/w').length) sh('git', ['add', '--sparse', 'data/w']);   // 이번에 새 사진이 없으면 폴더가 없을 수 있음
  try { sh('git', ['diff', '--cached', '--quiet']); return; } catch {}
  sh('git', ['commit', '-q', '-m', message]);
  for (let i = 0; i < 5; i++) {
    try { sh('git', ['pull', '-q', '--rebase', 'origin', 'main']); sh('git', ['push', '-q', 'origin', 'HEAD:main']); return; }
    catch { sh('sleep', [String(3 + i * 4)]); }
  }
  throw new Error('저장소에 올리지 못했습니다');
}

// 사진을 받아 긴 쪽 800px JPEG로 줄여 저장한다 (저장소 용량 절약)
async function saveImage(code, urls) {
  for (const value of urls) {
    const u = safeURL(value);
    if (!u) continue;
    try {
      const r = await get(u.href, {'Accept': 'image/jpeg,image/png,image/webp,image/avif,image/gif'});
      const type = r.headers.get('Content-Type')?.split(';')[0].toLowerCase();
      if (!types[type]) continue;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length < 500 || bytes.length > 12_000_000) continue;
      const out = sh('convert', [types[type] + ':-', '-auto-orient', '-background', 'white', '-alpha', 'remove', '-resize', '800x800>', '-strip', '-interlace', 'JPEG', '-quality', '75', 'jpg:-'], {input: bytes, maxBuffer: 30_000_000});
      if (out.length < 500) continue;
      writeFileSync('data/w/' + code + '.jpg', out);
      return true;
    } catch {}
  }
  return false;
}

// 쇼핑몰에 부담을 주지 않도록 상품마다 요청을 적게, 천천히 보낸다
const HOST = 'abcmart.a-rt.com';
const HOSTS = [HOST, 'grandstage.a-rt.com'];   // ABC마트 먼저, 없으면 그랜드스테이지
const pause = ms => new Promise(r => setTimeout(r, ms));
async function info(prdtNo, query, host = HOST) {
  await pause(250);
  const r = await get('https://' + host + '/product/info?' + new URLSearchParams({prdtNo, searchCouponYn: 'N'}), ajaxHeaders(productURL(host, prdtNo)));
  const x = await r.json().catch(() => null);
  if (!x || String(x.prdtNo) !== prdtNo) return null;
  return officialResult(host, prdtNo, query, {title: x.engPrdtName || x.prdtName, style: x.styleInfo, color: x.prdtColorInfo, brand: x.brand?.brandEnName, original: x.productImage?.[0]?.imageUrl, reg: x.productPrice?.normalAmt, sale: x.productPrice?.sellAmt});
}
async function lookupAt(host, code, query) {
  const seen = [];
  for (const prefix of ['102', '101']) {           // 온라인몰 상품번호 = 101 또는 102 + 매장 상품코드
    const hit = await info(prefix + code, query, host);
    if (hit?.exact) return {pick: [hit], any: true};
    if (hit) seen.push(hit);
  }
  await pause(250);
  let rows = await officialList(host, query);        // 품번으로 검색해 컬러가 맞는 상품
  const alias = pumaShort(query.style);              // 푸마는 온라인몰 품번 표기가 달라 한 번 더
  if (!rows.length && alias) { await pause(250); rows = await officialList(host, query, alias.slice(0, 6) + '-' + alias.slice(6)); }
  for (const row of rows.slice(0, 3)) {
    const hit = await info(row.code, query, host);
    if (hit?.exact) return {pick: [hit], any: true};
    if (hit) seen.push(hit);
  }
  return {pick: [], any: seen.length > 0 || rows.length > 0};
}
async function lookup(code, query) {
  let any = false;
  for (const host of HOSTS) {
    const r = await lookupAt(host, code, query);
    if (r.pick.length) return r;
    any ||= r.any;
  }
  return {pick: [], any};
}
// 쇼핑몰이 조용히 막고 있는지 알아보는 기준 상품 (항상 있는 상품)
const CANARY = {code: '1020063981', query: {style: 'B75806', color: 'FTWWHT/CBLACK/CGRANI', codes: ['1020063981'], verifiedCode: true}};
async function mallOK() {
  try { return Boolean(await info(CANARY.code, CANARY.query)); } catch { return false; }
}

let netFails = 0;
let recentMiss = [];                              // 마지막 확인 뒤 '없음'으로 적은 상품 (막혀 있었으면 되돌린다)
async function one(it) {
  const code = it[C.code];
  const query = {style: it[C.style], color: it[C.color], brand: it[C.brand], name: it[C.name], codes: ['101' + code, '102' + code], verifiedCode: true};
  const before = mallErrors();
  const found = await lookup(code, query);
  for (const x of found.pick) {                   // 'a' = ABC마트 온라인몰, 's' = 그랜드스테이지
    if (await saveImage(code, [x.original, x.thumb])) {
      state.m[code] = x.source === '그랜드스테이지' ? 's' : 'a';
      return 'found';
    }
  }
  if (mallErrors() > before) return 'unknown';   // 쇼핑몰이 응답하지 않았으면 기록하지 않고 다음에 다시 찾는다
  state.m[code] = Date.now(); recentMiss.push(code);
  return 'missing';
}
let checking = null;
async function checkpoint() {
  if (await mallOK()) { recentMiss = []; return; }
  console.log('쇼핑몰이 응답을 막는 중 · 최근 없음', recentMiss.length, '개 되돌림');
  for (const c of recentMiss) delete state.m[c];
  recentMiss = [];
  for (let i = 0; i < 6; i++) { await pause(180_000); if (await mallOK()) return; }
  throw new Error('쇼핑몰이 계속 막고 있어 멈춤');
}

const N = Number(env.LIMIT);                   // 시험할 때는 여러 브랜드가 섞이도록 고르게 뽑는다
const queue = N > 0 ? Array.from({length: Math.min(N, todo.length)}, (_, i) => todo[Math.floor(i * todo.length / Math.min(N, todo.length))]) : todo.slice();
const LIMITED = queue.length < todo.length;
let done = 0, found = 0, missing = 0, unknown = 0, sinceCommit = 0, stopped = false;
async function worker() {
  while (queue.length) {
    if (Date.now() - START > MAX_MS) { stopped = true; return; }
    if (netFails >= 12) {                   // 연속으로 응답이 없으면 1분 쉰다
      console.log('쇼핑몰 응답 없음 · 1분 쉬기');
      await new Promise(r => setTimeout(r, 60_000)); netFails = 0;
    }
    if (checking) await checking;
    const it = queue.shift();
    if (!it) return;
    let r = 'unknown';
    try { r = await one(it); } catch (e) { console.log('실패', it[C.code], e.message); }
    netFails = r === 'unknown' ? netFails + 1 : 0;
    done++; sinceCommit++;
    if (r === 'found') found++; else if (r === 'missing') missing++; else unknown++;
    if (done % 100 === 0 && !checking) { checking = checkpoint().finally(() => { checking = null; }); await checking; }
    if (done % 100 === 0) console.log(`${done}/${todo.length} · 찾음 ${found} · 없음 ${missing} · 응답없음 ${unknown}`);
    if (sinceCommit >= 400) {
      sinceCommit = 0;
      saveState(queue.length + unknown);
      commit(`주간 상품 사진 ${done}/${todo.length}`);
    }
  }
}
if (!todo.length) { console.log('새로 찾을 상품 없음'); process.exit(0); }
if (!(await mallOK())) { console.log('쇼핑몰 기준 상품을 읽지 못해 시작하지 않음'); process.exit(1); }
let fatal = null;
await Promise.all(Array.from({length: Number(env.WORKERS || 2)}, () => worker().catch(e => { fatal = e; queue.length = 0; })));
if (fatal) { console.log(fatal.message); stopped = true; }
await checkpoint().catch(() => {});
const left = data.items.filter(it => state.m[it[C.code]] === undefined).length;
saveState(left);
commit(`주간 상품 사진 저장 · 찾음 ${found} · 없음 ${missing}`);
console.log(`끝 · ${done}개 확인 · 찾음 ${found} · 없음 ${missing} · 응답없음 ${unknown} · 남음 ${left}`);
writeFileSync(process.env.GITHUB_OUTPUT || '/dev/null', `again=${stopped && !LIMITED && left > 0 ? 'yes' : 'no'}\n`, {flag: 'a'});
