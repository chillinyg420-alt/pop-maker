// 설정
// apiBase: Cloudflare Worker를 쓸 때만 HTTPS 주소를 넣습니다. 비워 두면 즉석 사진 검색은 꺼지고,
// 이번 주 상품·가격·매장 재고·사진은 사이트와 함께 올린 data/ 폴더에서 열쇠 없이 읽습니다.
window.POP_CONFIG = { apiBase: '' };
// 예전 공동 저장소 열쇠가 이 기기에 남아 있으면 지운다 (예전 연결 링크로 열어도 저장하지 않음)
try { localStorage.removeItem('popmaker-gh-token'); } catch {}
if (/(^#|&)gh=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
