# 꼬맨틀 - 치지직 채팅 버전

치지직 시청자들이 채팅으로 함께 정답 단어를 맞히는 단어 유사도 게임입니다.

## 실행
Node.js 22 이상이 필요합니다. 설치할 패키지는 없습니다.

```bash
npm start      # http://localhost:3000
```

단어 데이터는 저장소에 들어 있습니다. 새로 만드는 방법은 아래 '유사도 계산'에 있습니다.

다른 기기에서 접속하려면 `HOST=0.0.0.0 npm start`로 실행합니다. 포트는 `PORT`로 바꿉니다. 둘 다 `.env`에 적어도 됩니다.

## 치지직 로그인 설정 (필수)
로그인해야 게임을 할 수 있으므로 먼저 설정해야 합니다.

1. [치지직 개발자 센터](https://developers.chzzk.naver.com)에서 애플리케이션을 등록합니다.
   - 권한: 유저 정보 조회
   - 로그인 리디렉션 URL: `http://localhost:3000/callback`
2. `cp .env.example .env` 후 Client ID와 Client Secret을 채우고 서버를 다시 실행합니다.

`CHZZK_REDIRECT_URI`는 등록한 URL과 똑같아야 합니다. 주소를 새로 열면 항상 로그인 페이지부터 시작하고, 로그인하면 하던 게임을 지우고 일반 모드의 새 게임으로 시작합니다. 로그인한 탭에서는 새로고침해도 로그인과 하던 게임이 유지됩니다(최대 하루). 치지직 토큰은 저장하지 않습니다. Client Secret을 바꾸면 모두 다시 로그인해야 합니다.

## 스트리머 모드
스트리머가 정답을 정하고 시청자가 채팅으로 맞히는 모드입니다. **스트리머 모드** 버튼으로 켜고 끕니다.

1. **주제** 칸에 시청자에게 알려 줄 주제를 적습니다(선택). 이 칸은 방송에 보이고, 문제를 내면 사라집니다.
2. **정답 단어** 칸에 정답을 칩니다. 글자마다 `*`로 가려지고(글자 수는 보입니다), 영어로 치면 아래에 알려 줍니다.
3. **문제 내기**를 누르면 시청자의 `!단어` 채팅을 받습니다.

정답은 서버로 보내지 않습니다. 단어 벡터(약 21MB)를 브라우저가 받아 유사도와 순위를 직접 계산합니다. 사전에 없는 정답은 오타를 막기 위해 두 번 입력받고, 추가 단어 데이터에도 없으면 AI 분석을 위해서만 서버로 보냅니다.

### 처음 보는 단어 (AI 추정)
사전에도 추가 단어 데이터에도 없는 단어(`갓생` 등)는 스트리머 모드에서만 Cloudflare Workers AI가 비슷한 사전 단어 3~8개로 풀이합니다. 그 말들의 평균 벡터로 점수와 순위를 추정하고, 화면에 `AI`라고 표시합니다. 일반 모드는 이런 단어를 무시합니다. 뜻을 알 수 없는 말이나 욕설은 무시하도록 지시합니다.

Cloudflare에 배포했을 때만 동작합니다. 하루 무료 한도를 넘으면 그날은 분석만 멈추고 게임은 계속됩니다. 모델과 지시문은 `src/analyze.js`에 있습니다.

스트리머 모드 화면 위쪽에 오늘 남은 무료 한도가 나옵니다. 이 사이트에서 쓴 양을 Durable Object(`worker.js`의 `AiUsage`)에 더해 계산한 추정치이고, 모든 접속자가 함께 쓰며 매일 오전 9시에 다시 채워집니다.

## 유사도 계산
세 가지 단어 벡터를 섞어 코사인 유사도를 계산합니다. 원조 꼬맨틀은 FastText만 쓰므로 점수와 순위가 다릅니다.

| 벡터 | 잘 잡는 것 | 라이선스 |
|---|---|---|
| [FastText cc.ko.300](https://fasttext.cc/docs/en/crawl-vectors.html) | 같은 글에 함께 나오는 말 | CC BY-SA 3.0 |
| [bge-m3](https://huggingface.co/BAAI/bge-m3) | AI가 파악한 뜻 | MIT |
| [ConceptNet Numberbatch](https://github.com/commonsense/conceptnet-numberbatch) | 사람이 정리한 상식 | CC BY-SA 4.0 |

사람이 점수를 매긴 한국어 단어쌍(WS353)과의 순위 상관이 FastText만 쓸 때 0.62, 섞으면 0.79입니다.

- 점수는 정답에 가장 가까운 사전 단어(1위)를 99점으로 맞춥니다. 무관한 말은 0점 근처, 동떨어진 말은 마이너스이고 100점은 정답뿐입니다.
- 순위는 사전 단어만으로 매깁니다.
- 사전에 없는 단어(`스트리머`, `롤드컵` 등)도 자주 쓰이는 약 17만 개는 벡터가 있어 같은 방식으로 계산하고, 그 점수가 들어갈 순위를 보여 줍니다. 조사나 어미가 붙은 말과 욕설은 규칙(`scripts/extra-words.js`)으로 걸러서 일부는 빠지거나 남을 수 있습니다.

단어 데이터는 다음 순서로 만듭니다. 결과가 저장소에 있으므로 보통은 실행할 필요가 없습니다. 모두 합쳐 약 5GB를 내려받고, 라즈베리파이 5에서 두 시간 넘게 걸립니다. `build-data.js`는 정답 순서를 새로 섞습니다.

```sh
node scripts/build-data.js      # 단어 목록과 FastText
pip install numpy onnxruntime tokenizers
python3 scripts/embed-words.py  # bge-m3 (끊겨도 이어서 계산)
python3 scripts/mix-vectors.py  # Numberbatch를 받아 셋을 섞음
node scripts/pack-data.js       # 순위를 계산해 public/data/에 저장
```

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
- `src/app.js`: 주소별 처리와 로그인, `src/chzzk.js`: 치지직 API, `src/game.js`: 유사도와 순위, `src/analyze.js`: AI 단어 분석
- `public/index.html`, `public/login.html`: 게임 화면(채팅 수신 포함)과 로그인 페이지. 배경 원본은 `자료/`에 있습니다.
- `public/data/`: 단어 목록, 단어 벡터와 미리 계산한 순위
- `scripts/`: 단어 데이터를 만드는 스크립트

게임 번호별 정답은 Client Secret으로 섞어서 정하므로, 키를 바꾸면 정답도 바뀝니다.

치지직 채팅은 비공식 웹 API로 읽으므로 치지직 쪽이 바뀌면 수정이 필요할 수 있습니다.
