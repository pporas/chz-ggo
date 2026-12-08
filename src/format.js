// 단어 데이터 파일의 형식 (scripts/pack-data.js가 쓰고 src/game.js와 public/index.html이 읽는다)
export const DIM = 300;
export const SCALE = 32767; // 벡터 값(-1~1)을 int16으로 저장할 때 곱하는 수
export const TOP = 1000;
export const VECTORS_PER_FILE = 128;
export const TOPS_PER_FILE = 64;

// 화면에 보이는 점수: 정답에 가장 가까운 사전 단어(1위)를 99점으로 맞춘다. 무관한 말은 0점 근처, 동떨어진 말은 마이너스다.
// 100점은 정답뿐이다. (public/index.html에도 같은 계산이 있다)
export const scoreOf = (similarity, best) => Math.round(Math.min(99, (similarity / best) * 99) * 100) / 100;

// 사전에 없는 단어는 이름으로 파일을 정해 나눠 담는다 (public/index.html에도 같은 계산이 있다).
// 파일 구조: 단어 목록 JSON의 바이트 수(uint32) + 단어 목록 JSON + 단어별 벡터(int8)
export const EXTRA_FILES = 1024;
export function extraFile(word) {
  let h = 0;
  for (let i = 0; i < word.length; i++) h = (Math.imul(h, 31) + word.charCodeAt(i)) >>> 0;
  return `x/${h % EXTRA_FILES}.bin`;
}
