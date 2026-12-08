// 치지직 API: 채팅 접속 정보와 로그인한 사용자 조회. 채팅은 브라우저가 직접 받는다.
import { UserError } from './error.js';

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function fetchContent(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()).content;
  } catch (e) {
    console.warn('치지직 요청 실패:', new URL(url).pathname, e.message);
    throw new UserError('치지직 정보를 불러오지 못했어요.', 502);
  }
}

export async function chatInfo(channelId) {
  if (!/^[0-9a-f]{32}$/.test(channelId)) throw new UserError('치지직 채널 정보가 올바르지 않아요.');
  const live = await fetchContent(`https://api.chzzk.naver.com/polling/v2/channels/${channelId}/live-status`);
  if (!live?.chatChannelId) throw new UserError('채팅방을 찾지 못했어요. 방송을 켜 주세요.', 404);
  const token = await fetchContent(
    `https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${live.chatChannelId}&chatType=STREAMING`
  );
  if (!token?.accessToken) throw new UserError('채팅 접속 토큰을 받지 못했어요. (연령 제한 방송은 연결할 수 없어요)', 502);
  return { chatChannelId: live.chatChannelId, accessToken: token.accessToken };
}

async function openApi(path, options) {
  const res = await fetch(`https://openapi.chzzk.naver.com${path}`, { ...options, signal: AbortSignal.timeout(10_000) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${path} HTTP ${res.status} ${json?.message ?? ''}`);
  return json?.content ?? json;
}

export async function fetchUser({ clientId, clientSecret }, code, state) {
  const token = await openApi('/auth/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grantType: 'authorization_code', clientId, clientSecret, code, state }),
  });
  const user = await openApi('/open/v1/users/me', { headers: { Authorization: `Bearer ${token?.accessToken}` } });
  if (!user?.channelId) throw new Error('응답에 채널 ID가 없음');
  return { channelId: user.channelId, channelName: user.channelName || '치지직 유저' };
}
