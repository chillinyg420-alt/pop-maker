# pop-maker-data (비공개)

POP MAKER의 공동 저장소입니다. 직접 고칠 필요는 없습니다.

- `events/` : 매장에서 올린 공동 행사 이미지와 목록(index.json)
- `products/` : 상품 이미지 검색 결과와 사진
- `.github/workflows/search.yml`, `scripts/search.mjs` : 상품 사진을 찾는 작업

구글·네이버 검색을 쓰려면 Settings → Secrets and variables → Actions 에
`SERPAPI_KEY`, `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` 를 넣습니다. 없으면 아트닷컴·그랜드스테이지만 찾습니다.
