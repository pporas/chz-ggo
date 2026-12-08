// 로컬(Node.js)용 시작 파일
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { handle } from './src/app.js';
import { wordCount } from './src/game.js';

const envFile = new URL('./.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const TYPES = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.bin': 'application/octet-stream', '.json': 'application/json' };
const PAGES = { '/': '/index.html', '/login': '/login.html' };

// Cloudflare의 정적 파일 기능처럼 public 폴더를 내준다
const ASSETS = {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const path = PAGES[pathname] ?? pathname;
    const type = TYPES[extname(path)];
    const file = new URL(`./public${path}`, import.meta.url);
    if (!type || (path.endsWith('.html') && !PAGES[pathname]) || !/^[\w./-]+$/.test(path) || !existsSync(file)) {
      return new Response('없는 주소예요.', { status: 404 });
    }
    return new Response(readFileSync(file), { headers: { 'Content-Type': type, 'Cache-Control': 'no-cache' } });
  },
};

createServer(async (req, res) => {
  try {
    const request = new Request(new URL(req.url, `http://${req.headers.host ?? 'localhost'}`), {
      method: req.method,
      headers: { cookie: req.headers.cookie ?? '' },
    });
    const response = await handle(request, { ...process.env, ASSETS, AI: undefined, AI_USAGE: undefined });
    res.writeHead(response.status, [...response.headers].flat());
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(400).end();
  }
}).listen(PORT, HOST, () => {
  console.log(`http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${PORT} (단어 ${wordCount}개)`);
  if (!process.env.CHZZK_CLIENT_ID || !process.env.CHZZK_CLIENT_SECRET) {
    console.log('로그인해야 게임을 할 수 있어요. .env에 CHZZK_CLIENT_ID와 CHZZK_CLIENT_SECRET을 넣고 다시 실행해 주세요.');
  }
});
