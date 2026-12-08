import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const envFile = new URL('./.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const CLIENT_ID = process.env.CHZZK_CLIENT_ID?.trim();
const CLIENT_SECRET = process.env.CHZZK_CLIENT_SECRET?.trim();
const REDIRECT_URI = process.env.CHZZK_REDIRECT_URI?.trim() || `http://localhost:${PORT}/callback`;
const callback = new URL(REDIRECT_URI);
const loginEnabled = !!(CLIENT_ID && CLIENT_SECRET);
const DIM = 300;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const dataFile = (name) => new URL(`./data/${name}`, import.meta.url);
if (!existsSync(dataFile('words.json'))) {
  console.error('단어 데이터가 없어요. 먼저 `npm run data`를 실행해 주세요.');
  process.exit(1);
}
const { words, answers } = JSON.parse(readFileSync(dataFile('words.json'), 'utf8'));
const vectors = new Float32Array(new Uint8Array(readFileSync(dataFile('vectors.bin'))).buffer);
const indexOf = new Map(words.map((w, i) => [w, i]));

class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// ── 게임: 번호만 알면 정답이 정해지므로 서버는 진행 상태를 저장하지 않는다 ──

const rounds = new Map(); // 최근 게임의 계산 결과 캐시
const score = (x) => Math.round(x * 10000) / 100;

function getRound(no) {
  if (!Number.isInteger(no) || no < 1 || no > answers.length) throw new UserError('없는 게임 번호예요.', 404);
  if (rounds.has(no)) return rounds.get(no);

  const answer = answers[no - 1];
  const a = indexOf.get(answer) * DIM;
  const sims = new Float32Array(words.length);
  for (let i = 0; i < words.length; i++) {
    let dot = 0;
    for (let d = 0, v = i * DIM; d < DIM; d++) dot += vectors[a + d] * vectors[v + d];
    sims[i] = dot;
  }
  const top = [...sims.keys()]
    .filter((i) => words[i] !== answer)
    .sort((x, y) => sims[y] - sims[x])
    .slice(0, 1000);
  const round = { answer, sims, top, ranks: new Map(top.map((i, n) => [i, n + 1])) };
  rounds.set(no, round);
  if (rounds.size > 20) rounds.delete(rounds.keys().next().value);
  return round;
}

function gameInfo(no) {
  const { sims, top } = getRound(no);
  return { no, top1: score(sims[top[0]]), top10: score(sims[top[9]]), top1000: score(sims[top[999]]) };
}

function guess(no, word) {
  const { answer, sims, ranks } = getRound(no);
  const i = indexOf.get(word.normalize('NFC'));
  if (i === undefined) return { known: false };
  const correct = words[i] === answer;
  return { known: true, word: words[i], correct, similarity: correct ? 100 : score(sims[i]), rank: ranks.get(i) ?? null };
}

// ── 치지직: 채팅 접속 정보만 대신 조회하고, 채팅은 브라우저가 직접 받는다 ──

async function fetchContent(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).content;
  } catch (e) {
    console.warn('치지직 요청 실패:', e.message);
    throw new UserError('치지직 정보를 불러오지 못했어요.', 502);
  }
}

async function chatInfo(channelId) {
  if (!/^[0-9a-f]{32}$/.test(channelId)) throw new UserError('치지직 채널 주소가 올바르지 않아요.');
  const live = await fetchContent(`https://api.chzzk.naver.com/polling/v2/channels/${channelId}/live-status`);
  if (!live?.chatChannelId) throw new UserError('채팅방을 찾지 못했어요. 방송을 켜 주세요.', 404);
  const token = await fetchContent(
    `https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${live.chatChannelId}&chatType=STREAMING`
  );
  if (!token?.accessToken) throw new UserError('채팅 접속 토큰을 받지 못했어요. (연령 제한 방송은 연결할 수 없어요)', 502);
  return { chatChannelId: live.chatChannelId, accessToken: token.accessToken };
}

// ── 치지직 로그인 (OAuth) ──
// 로그인해야 게임을 할 수 있다. 치지직 토큰은 저장하지 않고, 채널 정보를 서명한 쿠키로 로그인을 유지한다.

// 쿠키는 브라우저를 닫으면 지워지고, 열어 둬도 하루가 지나면 만료된다.
const SESSION_SECONDS = 86400;

// maxAge를 생략하면 브라우저를 닫을 때 지워지는 쿠키가 된다
function cookie(name, value, maxAge) {
  const age = maxAge === undefined ? '' : `; Max-Age=${maxAge}`;
  const secure = callback.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/${age}; HttpOnly; SameSite=Lax${secure}`;
}

function readCookie(req, name) {
  const pair = (req.headers.cookie ?? '').split('; ').find((c) => c.startsWith(`${name}=`));
  try {
    return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null;
  } catch {
    return null;
  }
}

const sign = (payload) => createHmac('sha256', CLIENT_SECRET).update(`chz-ggo session v2:${payload}`).digest();

function createSession(user) {
  const payload = Buffer.from(JSON.stringify({ ...user, expires: Date.now() + SESSION_SECONDS * 1000 })).toString('base64url');
  return `${payload}.${sign(payload).toString('base64url')}`;
}

function currentUser(req) {
  if (!loginEnabled) return null;
  const [payload, signature] = (readCookie(req, 'user') ?? '').split('.');
  if (!payload || !signature) return null;
  const given = Buffer.from(signature, 'base64url');
  const expected = sign(payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { channelId, channelName, expires } = JSON.parse(Buffer.from(payload, 'base64url'));
  return expires > Date.now() ? { channelId, channelName } : null;
}

async function openApi(path, options) {
  const res = await fetch(`https://openapi.chzzk.naver.com${path}`, { ...options, signal: AbortSignal.timeout(10_000) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${path} HTTP ${res.status} ${json?.message ?? ''}`);
  return json?.content ?? json;
}

async function fetchUser(code, state) {
  const token = await openApi('/auth/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grantType: 'authorization_code', clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, code, state }),
  });
  const user = await openApi('/open/v1/users/me', { headers: { Authorization: `Bearer ${token?.accessToken}` } });
  if (!user?.channelId) throw new Error('응답에 채널 ID가 없음');
  return { channelId: user.channelId, channelName: user.channelName || '치지직 유저' };
}

function startLogin(req, url, redirect) {
  if (!loginEnabled) return redirect('/login?error=unconfigured');
  // 127.0.0.1로 열었는데 콜백이 localhost면 쿠키가 이어지지 않으므로, 콜백과 같은 주소로 옮겨서 시작한다
  if (req.headers.host !== callback.host && !url.searchParams.has('moved')) return redirect(`${callback.origin}/login/chzzk?moved=1`);
  const state = randomBytes(16).toString('hex');
  const params = new URLSearchParams({ clientId: CLIENT_ID, redirectUri: REDIRECT_URI, state });
  redirect(`https://chzzk.naver.com/account-interlock?${params}`, [cookie('state', state, 600)]);
}

async function finishLogin(req, url, redirect) {
  const clearState = cookie('state', '', 0);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!loginEnabled || !code || !state || state !== readCookie(req, 'state')) return redirect('/login?error=failed', [clearState]);
  try {
    const user = await fetchUser(code, state);
    redirect('/?login=ok', [clearState, cookie('user', createSession(user))]);
  } catch (e) {
    console.warn('치지직 로그인 실패:', e.message);
    redirect('/login?error=failed', [clearState]);
  }
}

// ── HTTP ──

const pages = { '/': './public/index.html', '/login': './public/login.html' };
const images = ['/background.webp', '/background2.webp'];

const routes = {
  '/api/new': () => gameInfo(1 + Math.floor(Math.random() * answers.length)),
  '/api/game': (q) => gameInfo(Number(q.get('no'))),
  '/api/guess': (q) => guess(Number(q.get('no')), q.get('word') ?? ''),
  '/api/answer': (q) => ({ answer: getRound(Number(q.get('no'))).answer }),
  '/api/chat': (q, user) => chatInfo(user.channelId),
  '/api/me': (q, user) => ({ user }),
};

createServer(async (req, res) => {
  const send = (status, type, body) =>
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store' }).end(body);
  const redirect = (location, cookies = []) =>
    res.writeHead(302, { Location: location, 'Set-Cookie': cookies, 'Cache-Control': 'no-store' }).end();
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/login/chzzk' && !url.searchParams.has('state')) return startLogin(req, url, redirect);
    if (url.pathname === callback.pathname && url.searchParams.has('state')) return await finishLogin(req, url, redirect);
    if (url.pathname === '/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', cookie('user', '', 0));
      return send(200, 'application/json', '{}');
    }
    if (images.includes(url.pathname)) {
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=3600' });
      return res.end(readFileSync(new URL(`./public${url.pathname}`, import.meta.url)));
    }
    const user = currentUser(req);
    if (url.pathname === '/' && !user) return redirect('/login');
    if (Object.hasOwn(pages, url.pathname)) return send(200, 'text/html', readFileSync(new URL(pages[url.pathname], import.meta.url)));
    if (!Object.hasOwn(routes, url.pathname)) throw new UserError('없는 주소예요.', 404);
    if (!user) throw new UserError('로그인이 필요해요.', 401);
    send(200, 'application/json', JSON.stringify(await routes[url.pathname](url.searchParams, user)));
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    send(e.status ?? 500, 'application/json', JSON.stringify({ error: e.status ? e.message : '서버 오류가 났어요.' }));
  }
}).listen(PORT, HOST, () => {
  console.log(`${loginEnabled ? callback.origin : `http://${HOST}:${PORT}`} (단어 ${words.length}개, 정답 후보 ${answers.length}개)`);
  if (!loginEnabled) console.log('로그인해야 게임을 할 수 있어요. .env에 CHZZK_CLIENT_ID와 CHZZK_CLIENT_SECRET을 넣고 다시 실행해 주세요.');
});
