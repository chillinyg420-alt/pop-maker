# ABC마트 POP MAKER · GitHub Pages 교체 v2026.12.09-2

기존 주소와 같은 브라우저에서 사용하면 저장해 둔 출력 목록과 행사 자료를 이어서 사용할 수 있습니다. 이번 교체본에는 스타일번호 검색, 가격표 사진 일괄 등록, 행사 자료 등록 메뉴가 들어 있습니다.

**현재 페이지에서 자동 검색이 안 되는 이유**는 `pop-config.js`의 `apiBase`가 비어 있기 때문입니다. 자동 검색과 공동 게시를 쓰려면 아래의 Cloudflare Worker 연결이 필요합니다. 이미 Worker를 만든 경우에는 같은 `database_id`와 Worker 이름을 사용해 백엔드를 재배포하면 행사 목록을 이어서 쓸 수 있습니다.

## 1. 공동 저장과 이미지 검색을 한 번 연결

1. Cloudflare 계정에서 Workers를 사용할 수 있게 한 뒤 PC 터미널에서 이 압축의 `backend` 폴더를 엽니다. Node.js LTS와 npm이 필요합니다.
2. 아래 명령을 실행합니다. 이미 같은 Worker와 D1을 연결해 두었다면 데이터베이스 생성 대신 기존 ID를 사용합니다.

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

   구글·네이버 키는 자사몰에서 일치하는 상품을 찾기 어려울 때 사용합니다. 자사몰 검색과 공동 저장은 앞 단계의 Worker 설정으로 연결합니다. 구글·네이버 연동에는 각 계정의 이용 한도와 요금제가 적용됩니다. SerpApi의 구글 키는 Google Cloud에서 발급한 키와 별개입니다.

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
| 가격표 사진 | **가격표 사진 → 사진 여러 장 선택** 또는 **가격표 촬영**. 사진당 가격표 1개를 읽어 목록에 추가하고 상품 이미지를 자동으로 찾습니다. OCR이 불확실한 가격은 원본 사진과 대조하고 수정합니다. |
| 스타일번호 검색 | **스타일번호 검색**에서 번호를 입력하면 자사 웹사이트 상품을 우선 찾고 이름·컬러·온라인 가격·사이즈·사진을 확인 가능한 범위에서 채웁니다. 컬러 후보가 여러 개면 실제 상품을 고릅니다. 매장 가격과 사이즈를 확인한 뒤 **목록에 추가**를 누릅니다. |
| 사진을 찾지 못했을 때 | 출력 목록에서 **이미지 검색**으로 후보를 다시 보거나 **파일 선택**으로 직접 등록할 수 있습니다. 외부 사이트에서 정상가를 확인할 수 없으면 가격 칸에 매장 가격을 입력합니다. |
| 행사 자료 | **행사 자료 등록**에서 PPT와 완성 POP 이미지(JPG·PNG·WebP 등)를 올립니다. PPT는 행사 양식에 쓰이고, 완성 이미지는 목록에 넣어 그대로 출력합니다. **등록 자료 관리**에서 이 브라우저가 등록한 자료의 이름·용도 등을 바꿉니다. **POP 종류·크기**에서는 기존 행사 양식만 고릅니다. |
| 공유·사이즈 | 선택하거나 전체를 PDF·PNG로 공유합니다. 사이즈를 비우면 출력물에서 해당 줄을 숨깁니다. |

- 가격표 사진은 기기의 브라우저에서 읽습니다. 상품 이미지 조회에는 상품 식별 정보가 쓰입니다. 공동 행사에 직접 올린 파일은 여러 기기에서 사용할 수 있도록 공유 저장소에 보관됩니다.
- OCR과 PDF/PPT 읽기 기능은 필요한 프로그램을 CDN에서 불러오므로 인터넷 연결이 필요합니다. 가격표는 한 장씩 처리하며, 가려지거나 흐린 글자는 재촬영 또는 수정이 필요할 수 있습니다.
- 서비스 연결 전에도 가격표 인식, 수기 상품 입력, POP 편집, 공유·내보내기를 사용할 수 있습니다. 행사 자료는 우선 현재 기기에 보관됩니다. 공유 목록에는 최신 30개 행사가 먼저 표시되고, **지난 행사 더 보기**에서 이어서 확인할 수 있습니다.
