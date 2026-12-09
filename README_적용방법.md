# ABC마트 POP MAKER · GitHub Pages 교체

기존 POP MAKER의 엑셀·수기 입력, 브랜드 배경, 행사 PPT 등록, A4/A5/더블A4 인쇄 기능을 포함합니다. 기존 주소와 브라우저를 그대로 사용하면 저장해 둔 출력 목록, 사진, 행사 자료를 이어서 사용할 수 있습니다.

## 1. 공동 저장과 이미지 검색을 한 번 연결

1. Cloudflare 계정에서 Workers를 사용할 수 있게 한 뒤 PC 터미널에서 이 압축의 `backend` 폴더를 엽니다. Node.js LTS와 npm이 필요합니다.
2. 아래 두 명령을 실행합니다.

   ```sh
   npx wrangler login
   npx wrangler d1 create pop-maker
   ```

3. `backend/wrangler.jsonc`에서 `database_id`를 생성 결과에 나온 ID로 바꿉니다. `SITE_ORIGIN`에는 GitHub Pages의 **주소 앞부분**을 입력합니다. 예를 들어 페이지가 `https://myname.github.io/pop-maker/`라면 값은 `https://myname.github.io`입니다. 커스텀 도메인을 사용 중이면 해당 도메인의 HTTPS 주소를 입력합니다. 파일에 있는 주석이나 예시 값을 함께 복사할 필요는 없습니다.
4. 아래 명령을 실행합니다. `IMAGE_TOKEN_SECRET`에는 비밀번호 생성기로 만든 32자 이상의 임의 문자열을 입력합니다.

   ```sh
   npx wrangler d1 execute pop-maker --remote --file=schema.sql
   npx wrangler secret put IMAGE_TOKEN_SECRET
   npx wrangler deploy
   ```

5. 구글·네이버 대체 검색을 쓸 경우 아래 비밀값을 Worker에 등록합니다. 구글은 SerpApi의 Google Images 키, 네이버는 NAVER Cloud의 NAVER API HUB에서 이미지 검색을 활성화한 애플리케이션의 Client ID와 Client Secret을 사용합니다. API 키는 GitHub 파일에 넣지 않습니다.

   ```sh
   npx wrangler secret put SERPAPI_KEY
   npx wrangler secret put NAVER_CLIENT_ID
   npx wrangler secret put NAVER_CLIENT_SECRET
   npx wrangler deploy
   ```

   기본 작업에 외부 검색 키가 없어도 공동 저장과 ABC마트·그랜드스테이지 검색은 사용할 수 있습니다. 구글·네이버 연동에는 각 계정의 이용 한도와 요금제가 적용됩니다. SerpApi의 구글 키는 Google Cloud에서 발급한 키와 별개입니다.

   [Cloudflare Workers 설정](https://developers.cloudflare.com/workers/wrangler/configuration/) · [SerpApi Google Images](https://serpapi.com/google-images-api) · [NAVER API HUB 이미지 검색](https://api.ncloud-docs.com/docs/naver-api-hub-search-image)

6. 배포 결과에 표시되는 `https://…workers.dev` 주소 뒤에 `/health`를 붙여 엽니다. `events`와 `imageSearch`가 `true`인지 확인합니다. 두 검색 키까지 연결했으면 `google`과 `naver`도 `true`로 표시됩니다. 이 화면은 설정값 등록 여부를 표시합니다. 실제 키와 검색은 상품 이미지 검색으로 확인합니다.

## 2. GitHub Pages 교체

1. `github-pages/pop-config.js`의 빈 따옴표 안에 Worker의 HTTPS 주소를 입력합니다. 예시는 다음과 같습니다.

   ```js
   window.POP_CONFIG = { apiBase: 'https://pop-maker-api.example.workers.dev' };
   ```

2. GitHub Pages 원본 브랜치에서 기존 `index.html`이 있는 폴더에 **github-pages 폴더 안 파일 6개**를 함께 올립니다. 기본 경로라면 저장소 루트이고, Pages 원본을 `/docs`로 지정했다면 그 폴더입니다. `github-pages` 폴더 자체가 새 하위 경로가 되지 않게 올립니다.
3. Pages 배포 후 원래 페이지 주소로 접속해 확인합니다. 공동 게시를 다른 기기에서도 검증하려면 두 번째 기기에서 같은 페이지를 열고 **새로고침**을 누릅니다.

## 매장에서 사용하는 순서

| 작업 | 조작 |
|---|---|
| 휴대폰으로 가격표 등록 | **가격표 사진 → 사진 여러 장 선택** 또는 **가격표 촬영**. 사진당 가격표 1개를 기준으로 읽습니다. 노란 확인 항목만 사진과 비교해 수정하고 **확인 완료**를 누릅니다. |
| 상품 이미지 찾기 | 일괄 사진 등록 시 확인된 이미지를 자동으로 넣습니다. 수기·엑셀 상품은 각 항목의 **이미지 검색**을 누릅니다. ABC마트·그랜드스테이지를 우선 조회하고, 확인된 상품이 없으면 구글·네이버를 함께 검색합니다. 품번·컬러가 애매한 후보는 눌러서 삽입합니다. |
| 행사 양식 공유 | 상단 **행사 PPT 등록**에서 기존 행사 PPT를 등록합니다. PPT 안의 배경·고정 사인 이미지를 추출합니다. 완성된 POP 이미지(JPG·PNG·WebP)는 **완성 POP 등록**에서 고르면 고정 사인으로 들어갑니다. 누구나 로그인 없이 올리고 사용할 수 있으며 등록한 브라우저에서 이름·용도 변경 및 삭제를 할 수 있습니다. 이전에 이 기기에 등록해 둔 행사는 **행사 관리 → 공동 게시**로 올립니다. |
| 공유 및 내보내기 | 목록에서 체크한 뒤 **선택 공유·내보내기**, 전부 보낼 때 **전체 공유·내보내기**를 누릅니다. PDF는 인쇄용이고 PNG는 POP별 이미지입니다. 공유 메뉴에 카카오톡·네이버밴드·드라이브가 표시되면 해당 앱으로 보낼 수 있습니다. 파일 다운로드도 가능하며, 여러 PNG는 ZIP으로 저장됩니다. |
| 사이즈 | 가격표에 인식된 범위와 단위를 그대로 표시합니다. 사이즈 칸을 비우면 출력물에서도 해당 줄을 숨깁니다. |

- 가격표 사진은 기기의 브라우저에서 읽습니다. 상품 이미지 조회에는 상품 식별 정보가 쓰입니다. 공동 행사에 직접 올린 파일은 여러 기기에서 사용할 수 있도록 공유 저장소에 보관됩니다.
- OCR과 기존 PDF/엑셀 기능은 필요한 프로그램을 CDN에서 불러오므로 인터넷 연결이 필요합니다. 가격표는 한 장씩 처리하며, 가려지거나 흐린 글자는 재촬영 또는 수정이 필요할 수 있습니다.
- 서비스 연결 전에도 가격표 인식, 기존 POP 편집, 공유·내보내기를 사용할 수 있습니다. 행사 자료는 우선 현재 기기에 보관됩니다. 공유 목록에는 최신 30개 행사가 먼저 표시되고, **지난 행사 더 보기**에서 이어서 확인할 수 있습니다.
