// 게임: 번호만 알면 정답이 정해지므로 서버는 진행 상태를 저장하지 않는다.
import { createHmac } from 'node:crypto';
import { UserError } from './error.js';
import { DIM, SCALE, TOP, TOPS_PER_FILE, VECTORS_PER_FILE } from './format.js';
import data from '../public/data/words.json' with { type: 'json' };

const { words, answers } = data;
const indexOf = new Map(words.map((w, i) => [w, i]));
export const wordCount = words.length;

const files = new Map(); // 한 번 읽은 데이터 파일은 메모리에 둔다 (다 읽어도 약 31MB)

async function load(assets, path, Type) {
  if (!files.has(path)) {
    const res = await assets.fetch(new Request(`https://assets.local/data/${path}`));
    if (!res.ok) throw new Error(`단어 데이터를 읽지 못함: ${path} ${res.status}`);
    files.set(path, new Type(await res.arrayBuffer()));
  }
  return files.get(path);
}

async function vectorOf(assets, id) {
  const file = await load(assets, `v/${Math.floor(id / VECTORS_PER_FILE)}.bin`, Int16Array);
  const start = (id % VECTORS_PER_FILE) * DIM;
  return file.subarray(start, start + DIM);
}

// 게임 번호 → 정답 후보의 순번. 저장소를 본 사람도 번호로 정답을 알 수 없게 비밀 키로 섞는다.
let order = null;
let orderKey = null;
function answerSlot(no, secret) {
  if (!Number.isInteger(no) || no < 1 || no > answers.length) throw new UserError('없는 게임 번호예요.', 404);
  if (orderKey !== secret) {
    const seed = createHmac('sha256', secret).update('chz-ggo answer order').digest();
    let [a, b, c, d] = [0, 4, 8, 12].map((i) => seed.readUInt32LE(i));
    const random = () => { // sfc32
      const t = (a + b + d) | 0;
      d = (d + 1) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = ((c << 21) | (c >>> 11)) + t | 0;
      return (t >>> 0) / 2 ** 32;
    };
    order = answers.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    orderKey = secret;
  }
  return order[no - 1];
}

export const answerOf = (no, secret) => words[answers[answerSlot(no, secret)]];

// id는 같은 번호의 정답이 그대로인지 확인하는 값이다 (키가 바뀌면 달라진다)
export function gameInfo(no, secret) {
  const id = createHmac('sha256', secret).update(`chz-ggo game:${no}:${answerOf(no, secret)}`).digest('hex').slice(0, 16);
  return { no, id };
}

export const newGame = (secret) => gameInfo(1 + Math.floor(Math.random() * answers.length), secret);

export const hasWord = (word) => indexOf.has(word);

const score = (x) => Math.round(x * 10000) / 100;

function similarity(a, b) {
  let dot = 0;
  for (let d = 0; d < DIM; d++) dot += a[d] * b[d];
  return dot / SCALE ** 2;
}

async function topOf(assets, slot) {
  const file = await load(assets, `t/${Math.floor(slot / TOPS_PER_FILE)}.bin`, Uint16Array);
  const start = (slot % TOPS_PER_FILE) * TOP;
  return file.subarray(start, start + TOP);
}

export async function guess(no, word, secret, assets) {
  const slot = answerSlot(no, secret);
  const answer = answers[slot];
  const id = indexOf.get(word);
  if (id === undefined) return { known: false };
  if (id === answer) return { known: true, word, correct: true, similarity: 100, rank: null };
  const sim = similarity(await vectorOf(assets, answer), await vectorOf(assets, id));
  const rank = (await topOf(assets, slot)).indexOf(id) + 1;
  return { known: true, word, correct: false, similarity: score(sim), rank: rank || null };
}
