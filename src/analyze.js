// 스트리머 모드에서 사전에도 추가 단어 데이터에도 없는 단어를 Cloudflare Workers AI가 단어장에 있는 비슷한 말들로 풀이한다.
import { UserError } from './error.js';
import { hasWord } from './game.js';

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
// 하루 무료 한도와 이 모델의 토큰당 사용량 (https://developers.cloudflare.com/workers-ai/platform/pricing/)
const FREE_NEURONS = 10_000;
const neuronsOf = (usage) => (usage ? (usage.prompt_tokens * 9091 + usage.completion_tokens * 27273) / 1e6 : 5) || 5;
const TIMEOUT = 15_000;
const PAUSE = 60_000; // 실패하면 (하루 무료 한도 초과 등) 잠시 호출을 멈춘다
const MIN_NEAR = 3;
const MAX_NEAR = 8;

const SYSTEM = `너는 한국어 단어 게임의 사전 편집자다. 사용자가 사전에 없는 단어 하나를 준다. 신조어, 줄임말, 고유명사, 외래어, 활용형일 수 있다.
그 단어의 뜻을 파악하고, 뜻이 가깝거나 같은 글에 자주 함께 나오는 흔한 한국어 단어 10개를 가까운 순서로 쉼표로 구분해 한 줄로만 답한다.
- 국어사전에 실린 기본형 단어만 쓴다. 조사를 붙이지 않고 띄어쓰기 없는 한 단어로 쓴다.
- 글자 모양이 아니라 뜻을 기준으로 고른다.
- 뜻을 알 수 없는 말, 아무렇게나 친 글자, 명백한 오타, 욕설, 혐오 표현, 성적인 말이면 "없음"이라고만 답한다.
설명은 쓰지 않는다.`;

const EXAMPLES = [
  ['댕댕이', '강아지, 개, 애완견, 반려동물, 고양이, 귀엽다, 동물, 산책, 사료, 주인'],
  ['뷁쉙', '없음'],
];

const cache = new Map(); // 단어 → 비슷한 말 목록 (없으면 빈 배열)
let pausedUntil = 0;

// 사용량을 세지 못해도 게임은 계속한다
async function addUsage(aiUsage, neurons) {
  try {
    await aiUsage?.add(neurons);
  } catch (e) {
    console.warn('AI 사용량 저장 실패:', e.message);
  }
}

/** 오늘 남은 무료 한도(%). 알 수 없으면 null. */
export async function aiLeft(aiUsage) {
  if (!aiUsage) return null;
  try {
    return Math.max(0, Math.floor((1 - (await aiUsage.used()) / FREE_NEURONS) * 1000) / 10);
  } catch (e) {
    console.warn('AI 사용량 확인 실패:', e.message);
    return null;
  }
}

async function ask(ai, word, aiUsage) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('시간 초과')), TIMEOUT); });
  const run = ai.run(MODEL, {
    messages: [
      { role: 'system', content: SYSTEM },
      ...EXAMPLES.flatMap(([q, a]) => [{ role: 'user', content: q }, { role: 'assistant', content: a }]),
      { role: 'user', content: word },
    ],
    max_completion_tokens: 300,
    temperature: 0,
    chat_template_kwargs: { enable_thinking: false },
  });
  try {
    const result = await Promise.race([run, timeout]);
    await addUsage(aiUsage, neuronsOf(result?.usage));
    const text = result?.choices?.[0]?.message?.content ?? result?.response;
    if (typeof text !== 'string' || !text.trim()) throw new Error('빈 응답');
    return text;
  } finally {
    clearTimeout(timer);
  }
}

/** 단어장에 있는 비슷한 말 목록을 돌려준다. 풀이할 수 없는 단어면 빈 배열. */
export async function analyze(ai, word, aiUsage) {
  if (!/^[가-힣]{2,20}$/.test(word)) return [];
  if (cache.has(word)) return cache.get(word);
  if (!ai || Date.now() < pausedUntil) throw new UserError('처음 보는 단어예요. 지금은 AI 분석을 쓸 수 없어요.', 503);
  let text;
  try {
    text = await ask(ai, word, aiUsage);
  } catch (e) {
    console.warn('AI 분석 실패:', e.message);
    pausedUntil = Date.now() + PAUSE;
    // 같은 계정의 다른 곳에서 쓴 양은 세지 못하므로, 한도 초과 오류가 오면 다 쓴 것으로 맞춘다
    if (/daily free allocation/i.test(e.message)) await addUsage(aiUsage, FREE_NEURONS);
    throw new UserError('AI가 단어를 분석하지 못했어요. 잠시 후 다시 시도해 주세요.', 503);
  }
  const found = [...new Set(text.normalize('NFC').split(/[,\n]/).map((w) => w.trim()))].filter(hasWord);
  const near = found.length >= MIN_NEAR ? found.slice(0, MAX_NEAR) : [];
  if (cache.size >= 5000) cache.delete(cache.keys().next().value);
  cache.set(word, near);
  return near;
}
