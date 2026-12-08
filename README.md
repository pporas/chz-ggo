# 꼬맨틀 - 치지직 채팅 버전

치지직 시청자들이 채팅으로 함께 정답 단어를 맞히는 단어 유사도 게임입니다.

## 실행
Node.js 22 이상이 필요합니다. 설치할 패키지는 없습니다.

```bash
npm start      # http://localhost:3000
```

단어 데이터는 저장소에 들어 있습니다. 새로 만들 때만 `npm run data`를 실행합니다(약 1.2GB 내려받음).

다른 기기에서 접속하려면 `HOST=0.0.0.0 npm start`로 실행합니다. 포트는 `PORT`로 바꿉니다. 둘 다 `.env`에 적어도 됩니다.

## 치지직 로그인 설정 (필수)
로그인해야 게임을 할 수 있으므로 먼저 설정해야 합니다.

1. [치지직 개발자 센터](https://developers.chzzk.naver.com)에서 애플리케이션을 등록합니다.
   - 권한: 유저 정보 조회
   - 로그인 리디렉션 URL: `http://localhost:3000/callback`
2. `cp .env.example .env` 후 Client ID와 Client Secret을 채우고 서버를 다시 실행합니다.

`CHZZK_REDIRECT_URI`는 등록한 URL과 똑같아야 합니다. 주소를 새로 열면 항상 로그인 페이지부터 시작하고, 로그인한 탭에서는 새로고침해도 유지됩니다(최대 하루). 치지직 토큰은 저장하지 않습니다. Client Secret을 바꾸면 모두 다시 로그인해야 합니다.

## Cloudflare Workers에 배포
1. 치지직 개발자 센터의 로그인 리디렉션 URL을 `https://<워커 주소>/callback`으로 등록합니다.
2. Cloudflare 대시보드에서 워커의 **Settings > Variables and Secrets**에 `CHZZK_CLIENT_ID`와 `CHZZK_CLIENT_SECRET`을 Secret으로 추가합니다. Build 쪽 변수가 아닙니다.
3. GitHub 저장소를 연결했다면 푸시할 때 배포됩니다. 직접 하려면 `npx wrangler deploy`를 실행합니다.

설정은 `wrangler.jsonc`에 있습니다. `CHZZK_REDIRECT_URI`는 로컬에서만 쓰고, 워커는 접속한 주소의 `/callback`을 씁니다.

## 방법
1. 방송을 켜고 로그인 페이지(`/login`)에서 **치지직 로그인**을 누르면 내 채널 채팅에 자동으로 연결됩니다. 닉네임 옆 점이 초록색이면 연결된 것이고, 빨간색이면 자동으로 다시 연결하는 중입니다(방송이 꺼져 있을 때 포함).
2. 시청자가 채팅에 `!단어`(예: `!사랑`)를 치면 추측으로 들어갑니다. `!`가 없는 채팅은 무시합니다.
3. 같은 단어는 처음 말한 사람만 기록됩니다.
4. 추측한 단어는 유사도 순으로 쌓이고, 목록이 길어지면 마우스 휠로 스크롤합니다.

## 구조
- `server.js` / `worker.js`: 로컬(Node.js)용 / Cloudflare Workers용 시작 파일
- `src/app.js`: 주소별 처리와 로그인, `src/chzzk.js`: 치지직 API, `src/game.js`: 유사도와 순위
- `public/index.html`, `public/login.html`: 게임 화면(채팅 수신 포함)과 로그인 페이지. 배경 원본은 `자료/`에 있습니다.
- `public/data/`, `src/words.json`: 단어 벡터와 미리 계산한 순위
- `scripts/`: Wiktionary 단어 목록과 FastText 벡터로 단어 데이터를 만드는 스크립트

게임 번호별 정답은 Client Secret으로 섞어서 정하므로, 키를 바꾸면 정답도 바뀝니다.

치지직 채팅은 비공식 웹 API로 읽으므로 치지직 쪽이 바뀌면 수정이 필요할 수 있습니다.
