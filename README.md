# 꼬맨틀 - 치지직 채팅 버전

치지직 시청자들이 채팅으로 함께 정답 단어를 맞히는 단어 유사도 게임입니다.

## 실행
Node.js 22 이상이 필요합니다. 설치할 패키지는 없습니다.

```bash
npm run data   # 처음 한 번: 단어 데이터 생성 (약 1.2GB 내려받음, 결과물은 약 41MB)
npm start      # http://127.0.0.1:3000
```

다른 기기에서 접속하려면 `HOST=0.0.0.0 npm start`로 실행합니다. 포트는 `PORT`로 바꿉니다. 둘 다 `.env`에 적어도 됩니다.

## 치지직 로그인 설정 (필수)
로그인해야 게임을 할 수 있으므로 먼저 설정해야 합니다.

1. [치지직 개발자 센터](https://developers.chzzk.naver.com)에서 애플리케이션을 등록합니다.
   - 권한: 유저 정보 조회
   - 로그인 리디렉션 URL: `http://localhost:3000/callback`
2. `cp .env.example .env` 후 Client ID와 Client Secret을 채우고 서버를 다시 실행합니다.

`CHZZK_REDIRECT_URI`는 등록한 URL과 똑같아야 합니다. 로그인은 30일 동안 유지되고 치지직 토큰은 저장하지 않습니다. Client Secret을 바꾸면 모두 다시 로그인해야 합니다.

## 방법
1. 방송을 켜고 로그인 페이지(`/login`)에서 **치지직 로그인**을 누르면 내 채널 채팅에 자동으로 연결됩니다. 닉네임 옆 점이 초록색이면 연결된 것이고, 빨간색이면 자동으로 다시 연결하는 중입니다(방송이 꺼져 있을 때 포함).
2. 시청자가 채팅에 `!단어`(예: `!사랑`)를 치면 추측으로 들어갑니다. `!`가 없는 채팅은 무시합니다.
3. 같은 단어는 처음 말한 사람만 기록됩니다.
4. 추측한 단어는 유사도 순으로 쌓이고, 목록이 길어지면 마우스 휠로 스크롤합니다.

## 구조
- `scripts/build-data.js`: Wiktionary 단어 목록과 FastText 벡터로 `data/` 생성
- `server.js`: 유사도·순위 계산, 치지직 로그인, 채팅 접속 정보 조회
- `public/login.html`, `public/background.webp`: 로그인 페이지와 배경 (원본 `자료/background.png`)
- `public/background2.webp`: 게임 화면 배경 (원본 `자료/background2.png`)
- `public/index.html`: 화면, 채팅 수신, 게임 진행 (진행 상황은 브라우저에 저장)

치지직 채팅은 비공식 웹 API로 읽으므로 치지직 쪽이 바뀌면 수정이 필요할 수 있습니다.
