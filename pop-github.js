'use strict';
// GitHub 비공개 저장소를 공동 저장소로 쓰는 연결 모듈
// - 공동 행사 이미지: 저장소의 events/ 폴더에 저장
// - 상품 이미지 검색: 저장소의 GitHub Actions(search.yml)가 아트닷컴·그랜드스테이지 > 구글 > 네이버 순으로 찾아 products/ 폴더에 저장
// 열쇠(토큰)는 이 기기 브라우저에만 저장되고, 사이트 코드에는 들어가지 않는다.
(() => {
  const KEY = 'popmaker-gh-token';
  const repo = String(window.POP_CONFIG?.dataRepo || '').trim();
  const validRepo = /^[\w.-]+\/[\w.-]+$/.test(repo);
  const API = 'https://api.github.com/repos/' + repo;
  const tokenOK = t => /^(github_pat_[A-Za-z0-9_]{40,}|gh[pousr]_[A-Za-z0-9]{30,})$/.test(t || '');
  let token = '';
  try { token = localStorage.getItem(KEY) || ''; } catch {}

  // 연결 링크(#gh=열쇠)로 열었으면 열쇠를 저장하고 주소창에서 지운다
  try {
    const m = location.hash.match(/(?:^#|&)gh=([^&]+)/);
    if (m) {
      const t = decodeURIComponent(m[1]).trim();
      if (tokenOK(t)) { token = t; localStorage.setItem(KEY, t); window.__popGhJustConnected = true; }
      history.replaceState(null, '', location.pathname + location.search);
    }
  } catch {}

  const ready = () => validRepo && tokenOK(token);
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  const utf8b64 = s => { const b = new TextEncoder().encode(s); let out = ''; for (let i = 0; i < b.length; i += 0x8000) out += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(out); };
  const b64utf8 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
  const fail = (status, message) => Object.assign(new Error(message), {status});

  async function gh(path, {method = 'GET', body, raw = false, ok404 = false} = {}) {
    if (!ready()) throw fail(401, '공동 저장소가 연결되지 않았습니다.');
    const r = await fetch(API + path, {
      method, cache: 'no-store', signal: AbortSignal.timeout(60_000),
      headers: {'Authorization': 'Bearer ' + token, 'Accept': raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? {'Content-Type': 'application/json'} : {})},
      body: body ? JSON.stringify(body) : undefined
    });
    if (r.status === 404 && ok404) return null;
    if (!r.ok) {
      if (r.status === 401) throw fail(401, '공동 저장소 열쇠가 맞지 않거나 만료되었습니다. 연결을 다시 해 주세요.');
      if (r.status === 403 || r.status === 404) throw fail(r.status, '공동 저장소에 접근할 수 없습니다. 열쇠의 권한(저장소 선택·Contents·Actions)을 확인해 주세요.');
      throw fail(r.status, 'GitHub 연결에 실패했습니다 (' + r.status + '). 잠시 후 다시 시도해 주세요.');
    }
    return r;
  }
  async function readJSON(path) {
    const r = await gh('/contents/' + enc(path), {ok404: true});
    if (!r) return {data: null, sha: ''};
    const x = await r.json();
    return {data: JSON.parse(b64utf8(x.content || '')), sha: x.sha};
  }
  async function writeFile(path, base64, message, sha) {
    return gh('/contents/' + enc(path), {method: 'PUT', body: {message, content: base64, ...(sha ? {sha} : {})}});
  }
  async function fileSha(path) {
    const r = await gh('/contents/' + enc(path), {ok404: true});
    return r ? (await r.json()).sha : '';
  }
  async function deleteFile(path, message) {
    const sha = await fileSha(path);
    if (sha) await gh('/contents/' + enc(path), {method: 'DELETE', body: {message, sha}});
  }
  // 여러 기기가 동시에 목록을 고쳐도 덮어쓰지 않도록, 충돌하면 다시 읽고 다시 고친다
  async function updateIndex(change) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const {data, sha} = await readJSON('events/index.json');
      const list = Array.isArray(data?.events) ? data.events : [];
      const next = await change(list);
      if (!next) return;
      try {
        await writeFile('events/index.json', utf8b64(JSON.stringify({events: next})), '행사 목록 갱신', sha);
        return;
      } catch (e) {
        if (![409, 422].includes(e.status)) throw e;
        await new Promise(r => setTimeout(r, 400 + Math.random() * 900));
      }
    }
    throw fail(409, '다른 기기와 동시에 저장되어 실패했습니다. 다시 시도해 주세요.');
  }
  async function sha256(s) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
    return Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
  }
  const json = (data, status = 200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type': 'application/json'}});
  const idOK = s => /^[a-zA-Z0-9_-]{1,80}$/.test(s || '');

  // ── 공동 행사 ──
  const publicEvent = ({owner, ...e}) => e;
  async function putEvent(id, body, key) {
    if (!/^[a-f\d-]{36}$/.test(key || '')) throw fail(403, '등록 기기의 수정 권한이 필요합니다.');
    if (typeof body?.name !== 'string' || !body.name.trim() || !Array.isArray(body.imgs) || !body.imgs.length || body.imgs.length > 30) throw fail(400, '행사 파일을 확인해 주세요. 행사당 이미지는 최대 30장입니다.');
    const owner = await sha256(key);
    const {data} = await readJSON('events/index.json');
    const before = (data?.events || []).find(x => x.id === id);
    if (before && before.owner !== owner) throw fail(403, '등록 기기의 수정 권한이 필요합니다.');
    const had = new Set((before?.imgs || []).map(x => x.id));
    const imgs = [];
    for (const x of body.imgs) {
      if (!idOK(x?.id) || !['D', 'L', 'P'].includes(x.fmt) || !['bg', 'sign', 'off'].includes(x.kind)) throw fail(400, '행사 이미지 정보를 확인해 주세요.');
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(x.data || '');
      if (!had.has(x.id)) {
        if (!m) throw fail(400, '행사 이미지는 JPG로 저장됩니다. 다시 등록해 주세요.');
        try { await writeFile('events/' + id + '/' + x.id + '.jpg', m[1], '행사 이미지 등록 · ' + body.name.slice(0, 40)); }
        catch (e) { if (e.status !== 422) throw e; } // 이미 올라간 같은 이미지
      }
      imgs.push({id: x.id, fmt: x.fmt, kind: x.kind, fit: x.fit === 'contain' ? 'contain' : '', box: x.kind === 'bg' ? x.box : null, w: Number(x.w) || 0, h: Number(x.h) || 0, hash: /^[01]{144}$/.test(x.hash || '') ? x.hash : ''});
    }
    const now = Date.now();
    await updateIndex(list => {
      const cur = list.find(x => x.id === id);
      if (cur && cur.owner !== owner) throw fail(403, '등록 기기의 수정 권한이 필요합니다.');
      const entry = {id, name: body.name.trim().slice(0, 80), added: cur?.added || now, updated: now, owner, imgs};
      return [entry, ...list.filter(x => x.id !== id)].sort((a, b) => b.added - a.added);
    });
    const keep = new Set(imgs.map(x => x.id));
    for (const old of before?.imgs || []) if (!keep.has(old.id)) await deleteFile('events/' + id + '/' + old.id + '.jpg', '행사 이미지 정리').catch(() => {});
    return json({ok: true, updated: now});
  }
  async function deleteEvent(id, key) {
    const owner = await sha256(key || '');
    let removed = null;
    await updateIndex(list => {
      const cur = list.find(x => x.id === id);
      if (!cur) return null;
      if (cur.owner !== owner) throw fail(403, '등록한 기기에서만 삭제할 수 있습니다.');
      removed = cur;
      return list.filter(x => x.id !== id);
    });
    for (const x of removed?.imgs || []) await deleteFile('events/' + id + '/' + x.id + '.jpg', '행사 삭제').catch(() => {});
    return json({ok: true});
  }

  // ── 상품 이미지 검색 (GitHub Actions) ──
  const blobs = new Map();
  async function blobURL(path) {
    path = path.replace(/^gh:/, '');
    if (!/^(events|products)\/[\w./-]+$/.test(path) || path.includes('..')) throw fail(400, '이미지 주소를 확인해 주세요.');
    if (!blobs.has(path)) {
      const p = gh('/contents/' + enc(path), {raw: true}).then(r => r.blob()).then(b => URL.createObjectURL(b));
      blobs.set(path, p); p.catch(() => blobs.delete(path));
    }
    return blobs.get(path);
  }
  let batch = [], batchTimer = null;
  async function flush() {
    while (batch.length) {
      const jobs = batch.splice(0, 20);
      try {
        await gh('/actions/workflows/search.yml/dispatches', {method: 'POST', body: {ref: 'main', inputs: {queries: JSON.stringify(jobs.map(j => j.query))}}});
        jobs.forEach(j => j.resolve());
      } catch (e) { jobs.forEach(j => j.reject(e)); }
    }
  }
  // 짧은 시간에 여러 상품을 찾으면 한 번의 작업으로 묶어 GitHub 무료 사용량을 아낀다
  function dispatch(query) {
    return new Promise((resolve, reject) => {
      batch.push({query, resolve, reject});
      clearTimeout(batchTimer);
      batchTimer = setTimeout(flush, 600);
    });
  }
  const DAY = 86_400_000;
  async function search(params) {
    const q = {};
    for (const k of ['style', 'color', 'code', 'brand', 'name', 'qr', 'fallback']) q[k] = (params.get(k) || '').trim().slice(0, 90);
    if (!q.style && !q.name && !q.code) throw fail(400, '품번 또는 상품명을 입력해 주세요.');
    const norm = s => s.toUpperCase().replace(/[^A-Z0-9가-힣]/g, '');
    const id = (await sha256(JSON.stringify([norm(q.style), norm(q.color), q.code.replace(/\D/g, ''), q.style || q.code ? '' : norm(q.name), q.fallback]))).slice(0, 32);
    const path = 'products/q/' + id + '.json';
    const fresh = r => r && !r.retry && (r.candidates?.length ? Date.now() - r.at < 60 * DAY : Date.now() - r.at < DAY);
    let {data} = await readJSON(path);
    if (!fresh(data)) {
      const asked = Date.now();
      await dispatch({key: id, ...q});
      window.PopGitHub.onWait?.('처음 찾는 상품은 GitHub 서버에서 30초~1분 정도 걸립니다.');
      for (const wait of [15, 8, 6, 5, 5, 5, 5, 5, 6, 8, 10, 10, 12, 15, 20]) {
        await new Promise(r => setTimeout(r, wait * 1000));
        ({data} = await readJSON(path));
        if (data && data.at >= asked - 5_000) break;
        data = null;
      }
      if (!data) throw fail(504, '상품 검색이 늦어지고 있습니다. 잠시 후 다시 시도해 주세요.');
    }
    if (data.retry && !data.candidates?.length) throw fail(503, '쇼핑몰이 잠시 응답하지 않았습니다. 잠시 후 이미지 검색을 다시 눌러 주세요.');
    const candidates = [];
    for (const c of data.candidates || []) {
      try { candidates.push({...c, image: await blobURL(c.image)}); } catch {}
    }
    return json({candidates, services: data.services || []});
  }

  // pop-ui.js의 api()가 부르는 입구 (Cloudflare 서버와 같은 모양으로 답한다)
  async function request(path, options = {}) {
    const url = new URL(path, 'https://local.invalid');
    const parts = url.pathname.slice(1).split('/').map(decodeURIComponent);
    const method = (options.method || 'GET').toUpperCase();
    const key = new Headers(options.headers || {}).get('X-Event-Key') || '';
    if (parts[0] === 'search' && method === 'GET') return search(url.searchParams);
    if (parts[0] === 'events') {
      if (parts.length === 1 && method === 'GET') {
        const {data} = await readJSON('events/index.json');
        return json({events: (data?.events || []).map(publicEvent), next: ''});
      }
      const id = parts[1];
      if (!idOK(id) || parts.length > 2) throw fail(404, '행사를 찾지 못했습니다.');
      if (method === 'GET') {
        const {data} = await readJSON('events/index.json');
        const ev = (data?.events || []).find(x => x.id === id);
        if (!ev) throw fail(404, '행사를 찾지 못했습니다.');
        return json(publicEvent(ev));
      }
      if (method === 'PUT') return putEvent(id, JSON.parse(options.body || '{}'), key);
      if (method === 'DELETE') return deleteEvent(id, key);
    }
    throw fail(405, '지원하지 않는 요청입니다.');
  }

  async function check(t) {
    const r = await fetch(API, {cache: 'no-store', headers: {'Authorization': 'Bearer ' + t, 'Accept': 'application/vnd.github+json'}});
    if (r.status === 401) throw new Error('열쇠가 맞지 않거나 만료되었습니다.');
    if (!r.ok) throw new Error('이 열쇠로는 공동 저장소(' + repo + ')를 열 수 없습니다. 저장소 선택을 확인해 주세요.');
    const info = await r.json();
    if (!info.permissions?.push) throw new Error('열쇠에 쓰기 권한(Contents: Read and write)이 없습니다.');
    return true;
  }

  window.PopGitHub = {
    repo, ready, request, blobURL,
    get token() { return token; },
    async connect(t) {
      t = String(t || '').trim();
      if (!validRepo) throw new Error('공동 저장소 이름이 설정되지 않았습니다.');
      if (!tokenOK(t)) throw new Error('열쇠 모양이 맞지 않습니다. github_pat_ 으로 시작하는 값을 그대로 붙여 넣어 주세요.');
      await check(t);
      token = t; localStorage.setItem(KEY, t);
    },
    disconnect() { token = ''; try { localStorage.removeItem(KEY); } catch {} },
    link() { return location.origin + location.pathname + '#gh=' + encodeURIComponent(token); },
    onWait: null
  };
})();
