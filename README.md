# POP MAKER

매장 POP·가격표를 만드는 웹 화면입니다. 주소: https://chillinyg420-alt.github.io/pop-maker/

- `index.html`, `pop-ui.js`, `pop-weekly.js`, `pop-tools.js`, `brands.js`: 화면과 POP 그리기
- `data/current.json`: 이번 주 가격표 + 매장 재고(재고 있는 상품)
- `data/photos.json`, `data/w/<상품코드>.jpg`: 미리 찾아 둔 상품 사진
- `pop-event.js`, `pop-ppt.js`, `data/events.json`, `data/ev/`: 행사 상품 POP. `until`(종료일) 다음 날부터 매장 화면에서 숨깁니다. 매장에서 도구로 올린 PPT는 그 기기에만 보관됩니다.
- `admin.html`, `pop-admin.js`, `pop-admin-worker.js`: 지역장 전용 올리기. 가격표·재고 엑셀과 행사 PPT를 `data/`에 바로 저장합니다. GitHub 열쇠는 비밀번호로 잠가 지역장 기기에만 둡니다. 목록에서 뺄 매장은 `pop-admin-worker.js`의 `EXCLUDE`에 적습니다.
- `.github/workflows/photos.yml`, `scripts/`: `data/current.json`이 바뀌면 사진 없는 상품만 온라인몰에서 찾아 `data/w/`에 넣습니다.

사이트는 따로 연결하거나 열쇠를 넣을 필요 없이 링크만으로 열립니다.
