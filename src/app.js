// 요청 처리. 로컬(server.js)과 Cloudflare Workers(worker.js)가 함께 쓴다.
import { Buffer } from 'node:buffer';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { aiLeft, analyze } from './analyze.js';
import { chatInfo, fetchUser } from './chzzk.js';
import { UserError } from './error.js';
import { answerOf, gameInfo, guess, newGame } from './game.js';

// 로그인해야 게임을 할 수 있다. 치지직 토큰은 저장하지 않고, 채널 정보를 서명한 쿠키로 로그인을 유지한다.
// 쿠키는 브라우저를 닫으면 지워지고, 열어 둬도 하루가 지나면 만료된다.
const SESSION_SECONDS = 86400;

function readConfig(env, url) {
  const clientId = env.CHZZK_CLIENT_ID?.trim();
  const clientSecret = env.CHZZK_CLIENT_SECRET?.trim();
  const callback = new URL(env.CHZZK_REDIRECT_URI?.trim() || `${url.origin}/callback`);
  return { clientId, clientSecret, callback, loginEnabled: !!(clientId && clientSecret) };
}

const json = (status, data) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

function redirect(location, cookies = []) {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  cookies.forEach((c) => headers.append('Set-Cookie', c));
  return new Response(null, { status: 302, headers });
}

// maxAge를 생략하면 브라우저를 닫을 때 지워지는 쿠키가 된다
function cookie(config, name, value, maxAge) {
  const age = maxAge === undefined ? '' : `; Max-Age=${maxAge}`;
  const secure = config.callback.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/${age}; HttpOnly; SameSite=Lax${secure}`;
}

function readCookie(request, name) {
  const pair = (request.headers.get('Cookie') ?? '').split('; ').find((c) => c.startsWith(`${name}=`));
  try {
    return pair ? decodeURIComponent(pair.slice(name.length + 1)) : null;
  } catch {
    return null;
  }
}

const sign = (config, payload) => createHmac('sha256', config.clientSecret).update(`chz-ggo session v2:${payload}`).digest();

function createSession(config, user) {
  const payload = Buffer.from(JSON.stringify({ ...user, expires: Date.now() + SESSION_SECONDS * 1000 })).toString('base64url');
  return `${payload}.${sign(config, payload).toString('base64url')}`;
}

function currentUser(config, request) {
  if (!config.loginEnabled) return null;
  const [payload, signature] = (readCookie(request, 'user') ?? '').split('.');
  if (!payload || !signature) return null;
  const given = Buffer.from(signature, 'base64url');
  const expected = sign(config, payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { channelId, channelName, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return expires > Date.now() ? { channelId, channelName } : null;
}

function startLogin(config, url) {
  if (!config.loginEnabled) return redirect('/login?error=unconfigured');
  // 127.0.0.1로 열었는데 콜백이 localhost면 쿠키가 이어지지 않으므로, 콜백과 같은 주소로 옮겨서 시작한다
  if (url.host !== config.callback.host && !url.searchParams.has('moved')) return redirect(`${config.callback.origin}/login/chzzk?moved=1`);
  const state = randomBytes(16).toString('hex');
  const params = new URLSearchParams({ clientId: config.clientId, redirectUri: config.callback.href, state });
  return redirect(`https://chzzk.naver.com/account-interlock?${params}`, [cookie(config, 'state', state, 600)]);
}

async function finishLogin(config, request, url) {
  const clearState = cookie(config, 'state', '', 0);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!config.loginEnabled || !code || !state || state !== readCookie(request, 'state')) return redirect('/login?error=failed', [clearState]);
  try {
    const user = await fetchUser(config, code, state);
    return redirect('/?login=ok', [clearState, cookie(config, 'user', createSession(config, user))]);
  } catch (e) {
    console.warn('치지직 로그인 실패:', e.message);
    return redirect('/login?error=failed', [clearState]);
  }
}

const routes = {
  '/api/me': ({ user }) => ({ user }),
  '/api/new': ({ secret }) => newGame(secret),
  '/api/game': ({ no, secret }) => gameInfo(no, secret),
  '/api/guess': ({ no, word, secret, assets }) => guess(no, word, secret, assets),
  // 스트리머 모드에서 사전에도 추가 단어 데이터에도 없는 단어를 AI로 풀이한다. 점수는 브라우저가 계산한다.
  '/api/analyze': async ({ word, ai, aiUsage }) => ({ near: await analyze(ai, word, aiUsage) }),
  '/api/ai-left': async ({ aiUsage }) => ({ left: await aiLeft(aiUsage) }),
  '/api/hint': ({ no, secret }) => ({ length: answerOf(no, secret).length }),
  '/api/answer': ({ no, secret }) => ({ answer: answerOf(no, secret) }),
  '/api/chat': ({ user }) => chatInfo(user.channelId),
};

/** env: CHZZK_CLIENT_ID, CHZZK_CLIENT_SECRET, CHZZK_REDIRECT_URI(선택), ASSETS(public 폴더), AI와 AI_USAGE(선택, Workers AI와 사용량 저장소) */
export async function handle(request, env) {
  try {
    const url = new URL(request.url);
    const path = url.pathname;
    const config = readConfig(env, url);
    if (path === config.callback.pathname && url.searchParams.has('state')) return await finishLogin(config, request, url);
    if (path === '/login/chzzk') return startLogin(config, url);
    if (path === '/logout' && request.method === 'POST') {
      const res = json(200, {});
      res.headers.append('Set-Cookie', cookie(config, 'user', '', 0));
      return res;
    }
    if (path === '/' && !currentUser(config, request)) return redirect('/login');
    if (!path.startsWith('/api/')) {
      const res = await env.ASSETS.fetch(request);
      // 배포 직후 잠깐 없는 파일의 404를 브라우저가 public/_headers대로 오래 보관하지 않게 한다
      return res.status < 400 ? res : new Response(res.body, { status: res.status, headers: { 'Cache-Control': 'no-store' } });
    }

    if (!Object.hasOwn(routes, path)) throw new UserError('없는 주소예요.', 404);
    const user = currentUser(config, request);
    if (!user) throw new UserError('로그인이 필요해요.', 401);
    const query = url.searchParams;
    const context = {
      user,
      no: Number(query.get('no')),
      word: (query.get('word') ?? '').trim().normalize('NFC'),
      secret: config.clientSecret,
      assets: env.ASSETS,
      ai: env.AI,
      aiUsage: env.AI_USAGE,
    };
    return json(200, await routes[path](context));
  } catch (e) {
    if (e instanceof UserError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: '서버 오류가 났어요.' });
  }
}
