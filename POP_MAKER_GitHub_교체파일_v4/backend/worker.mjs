const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const b64 = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const from64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const error = (message, status = 400) => json({message}, status);
function json(data, status = 200) {
  return Response.json(data, {status, headers: {'Cache-Control':'no-store'}});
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
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowedOrigin = env.SITE_ORIGIN;
    const cors = {'Vary':'Origin','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'"};
    if (origin && origin === allowedOrigin) cors['Access-Control-Allow-Origin'] = origin;
    let response;
    try {
      if (origin && origin !== allowedOrigin) response = error('사이트 주소 설정을 확인해 주세요.',403);
      else if (request.method==='OPTIONS') response = new Response(null,{status:204,headers:{'Access-Control-Allow-Methods':'GET, PUT, DELETE, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-Event-Key','Access-Control-Max-Age':'600'}});
      else if (request.method==='GET' && url.pathname==='/health') response = json({ok:true,events:Boolean(env.DB)});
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
