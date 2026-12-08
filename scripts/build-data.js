// 단어 데이터를 만든다 (처음 한 번만 실행).
//  - 정답 후보: Wiktionary 자주 쓰이는 한국어 낱말 5800 중 두 글자 이상
//  - 사전 단어: 한국어 위키낱말사전 표제어 중 FastText에 벡터가 있는 것
//  - 그 밖의 단어: FastText에서 자주 쓰이는 한글 단어 (신조어, 고유명사 등)
// FastText 파일(약 1.2GB)은 디스크에 저장하지 않고 흘려 읽으면서 필요한 단어만 남긴다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip, gunzipSync } from 'node:zlib';
import { pickExtras, toInt8 } from './extra-words.js';

const FREQUENT = 'https://en.wiktionary.org/w/index.php?title=Wiktionary:Frequency_lists/Korean_5800&action=raw';
const TITLES = 'https://dumps.wikimedia.org/kowiktionary/latest/kowiktionary-latest-all-titles-in-ns0.gz';
const FASTTEXT = 'https://dl.fbaipublicfiles.com/fasttext/vectors-crawl/cc.ko.300.vec.gz';
const DIM = 300;
const MAX_EXTRAS = 400_000;
const HANGUL = /^[가-힣]+$/;
const OUT = new URL('../data/', import.meta.url);

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

console.log('단어 목록 받는 중...');
const frequent = [...(await (await get(FREQUENT)).text()).matchAll(/^: *\[\[([가-힣]+)\]\]/gm)].map((m) => m[1]);
const titles = gunzipSync(Buffer.from(await (await get(TITLES)).arrayBuffer())).toString().split('\n');
const wanted = new Set([...frequent, ...titles.filter((w) => HANGUL.test(w))]);
console.log(`사전 단어 ${wanted.size}개. FastText 읽는 중 (몇 분 걸려요)...`);

const words = [];
const vectors = [];
const extras = new Map(); // 사전에 없는 단어 → int8 벡터
let lineCount = 0;
const source = Readable.fromWeb((await get(FASTTEXT)).body);
const gunzip = createGunzip();
source.on('error', (e) => gunzip.destroy(e));
for await (const line of createInterface({ input: source.pipe(gunzip), crlfDelay: Infinity })) {
  if (++lineCount % 200_000 === 0) console.log(`  ${lineCount / 10_000}만 / 200만 줄, ${words.length}개 찾음`);
  const word = line.slice(0, line.indexOf(' '));
  const inDictionary = wanted.delete(word);
  if (!inDictionary && (extras.size >= MAX_EXTRAS || word.length > 20 || !HANGUL.test(word))) continue;
  const v = Float32Array.from(line.trimEnd().split(' ').slice(1), Number);
  const norm = Math.hypot(...v);
  if (v.length !== DIM || !norm) continue;
  if (!inDictionary) {
    extras.set(word, toInt8(v));
    continue;
  }
  words.push(word);
  vectors.push(v.map((x) => x / norm)); // 정규화해 두면 내적이 곧 코사인 유사도
}
if (lineCount < 2_000_000) throw new Error(`FastText를 끝까지 받지 못했어요 (${lineCount}줄). 다시 실행해 주세요.`);

// 정답 순서는 여기서 한 번 섞어 고정한다. 게임 번호 = 이 배열의 순번.
const known = new Set(words);
const answers = [...new Set(frequent)].filter((w) => w.length >= 2 && known.has(w));
for (let i = answers.length - 1; i > 0; i--) {
  const j = Math.floor(Math.random() * (i + 1));
  [answers[i], answers[j]] = [answers[j], answers[i]];
}

mkdirSync(OUT, { recursive: true });
writeFileSync(new URL('vectors.bin', OUT), Buffer.concat(vectors.map((v) => Buffer.from(v.buffer))));
writeFileSync(new URL('words.json', OUT), JSON.stringify({ words, answers }));
const names = [...extras.keys()];
const picked = pickExtras(names, known).map((i) => names[i]);
writeFileSync(new URL('extra.bin', OUT), Buffer.concat(picked.map((w) => Buffer.from(extras.get(w).buffer))));
writeFileSync(new URL('extra.json', OUT), JSON.stringify(picked));
console.log(`완료: 단어 ${words.length}개, 정답 후보 ${answers.length}개`);
