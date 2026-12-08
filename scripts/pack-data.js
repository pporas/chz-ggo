// data/의 원본을 서버가 바로 쓸 수 있는 작은 파일로 나눈다.
//  - src/words.json: 단어 목록과 정답 후보(단어 번호)
//  - public/data/v/N.bin: 단어 벡터 (int16, 파일당 VECTORS_PER_FILE개)
//  - public/data/t/N.bin: 정답별로 가장 가까운 단어 1,000개의 번호 (uint16, 파일당 TOPS_PER_FILE개)
// Cloudflare Workers는 요청당 CPU 시간이 짧아서 순위를 여기서 미리 계산해 둔다.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DIM, SCALE, TOP, TOPS_PER_FILE, VECTORS_PER_FILE } from '../src/format.js';

const root = new URL('../', import.meta.url);
const { words, answers } = JSON.parse(readFileSync(new URL('data/words.json', root), 'utf8'));
const vectors = new Float32Array(new Uint8Array(readFileSync(new URL('data/vectors.bin', root))).buffer);
if (words.length > 65535) throw new Error('단어가 너무 많아 uint16 번호로 저장할 수 없어요.');

const out = new URL('public/data/', root);
rmSync(out, { recursive: true, force: true });
for (const dir of ['v/', 't/']) mkdirSync(new URL(dir, out), { recursive: true });

function writeChunks(dir, array, chunk) {
  for (let i = 0; i * chunk < array.length; i++) {
    const part = array.slice(i * chunk, (i + 1) * chunk);
    writeFileSync(new URL(`${dir}/${i}.bin`, out), new Uint8Array(part.buffer));
  }
}

writeChunks('v', Int16Array.from(vectors, (x) => Math.round(x * SCALE)), VECTORS_PER_FILE * DIM);

const indexOf = new Map(words.map((w, i) => [w, i]));
const answerIds = answers.map((w) => indexOf.get(w));
const tops = new Uint16Array(answers.length * TOP);
const sims = new Float32Array(words.length);
answerIds.forEach((answer, n) => {
  const a = vectors.subarray(answer * DIM, (answer + 1) * DIM);
  for (let i = 0, v = 0; i < words.length; i++) {
    let dot = 0;
    for (let d = 0; d < DIM; d++) dot += a[d] * vectors[v++];
    sims[i] = dot;
  }
  sims[answer] = -2; // 정답 자신은 순위에서 뺀다
  const cut = sims.slice().sort()[words.length - TOP];
  const near = [];
  for (let i = 0; i < words.length; i++) if (sims[i] >= cut) near.push(i);
  tops.set(near.sort((x, y) => sims[y] - sims[x]).slice(0, TOP), n * TOP);
  if ((n + 1) % 500 === 0) console.log(`  순위 계산 ${n + 1} / ${answers.length}`);
});
writeChunks('t', tops, TOPS_PER_FILE * TOP);
writeFileSync(new URL('src/words.json', root), JSON.stringify({ words, answers: answerIds }));
console.log('완료: src/words.json, public/data/');
