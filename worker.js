// Cloudflare Workers용 시작 파일. 로그인 콜백은 접속한 주소의 /callback을 쓴다.
import { handle } from './src/app.js';

export default {
  fetch: (request, env) =>
    handle(request, { ASSETS: env.ASSETS, AI: env.AI, CHZZK_CLIENT_ID: env.CHZZK_CLIENT_ID, CHZZK_CLIENT_SECRET: env.CHZZK_CLIENT_SECRET }),
};
