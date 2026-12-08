// Cloudflare Workers용 시작 파일. 로그인 콜백은 접속한 주소의 /callback을 쓴다.
import { DurableObject } from 'cloudflare:workers';
import { handle } from './src/app.js';

// 오늘 쓴 AI 사용량(뉴런)을 모든 접속자에 걸쳐 하나로 센다. Cloudflare 한도처럼 UTC 0시(한국 오전 9시)에 0으로 돌아간다.
export class AiUsage extends DurableObject {
  async used() {
    const saved = await this.ctx.storage.get('usage');
    return saved?.day === today() ? saved.neurons : 0;
  }

  async add(neurons) {
    await this.ctx.storage.put('usage', { day: today(), neurons: (await this.used()) + neurons });
  }
}

const today = () => new Date().toISOString().slice(0, 10);

export default {
  fetch: (request, env) =>
    handle(request, {
      ASSETS: env.ASSETS,
      AI: env.AI,
      AI_USAGE: env.AI_USAGE.getByName('all'),
      CHZZK_CLIENT_ID: env.CHZZK_CLIENT_ID,
      CHZZK_CLIENT_SECRET: env.CHZZK_CLIENT_SECRET,
    }),
};
