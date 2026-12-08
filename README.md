# 쓰임새별 웹하드 추천 순위

휴대폰 앱 · 정액제 · 고객센터 · 간편 가입, 네 가지 쓰임새별로 웹하드 순위를 매기는 정적 사이트입니다.
콘텐츠 양은 반영하지 않고, 업체 홈페이지 첫 화면과 앱스토어의 공개 정보만 씁니다.

## 이름·문구 바꾸기
`data/site.json` 한 곳만 고치면 됩니다.
- `name`: 로고 옆 사이트 이름
- `tagline`: 이름 옆에 붙는 작은 문구(비워 두면 안 나옴)
- `pages.*.title / h1 / desc / nav`: 페이지별 제목·설명·메뉴 이름

## 명령
- `npm run collect`: 스토어 정보 수집 + 업체 홈페이지 확인
- `npm run build`: `_site/`에 사이트 생성
- `npm test`: 검사

## 배포
`main`에 올리면 GitHub Actions가 GitHub Pages로 배포하고, 매주 화요일 자동으로 정보를 갱신합니다.
도메인은 저장소 Settings → Pages → Custom domain에 넣으면 사이트 안 주소가 모두 그 도메인으로 바뀝니다.
