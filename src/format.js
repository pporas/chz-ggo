// 단어 데이터 파일의 형식 (scripts/pack-data.js가 쓰고 src/game.js와 public/index.html이 읽는다)
export const DIM = 300;
export const SCALE = 32767; // 벡터 값(-1~1)을 int16으로 저장할 때 곱하는 수
export const TOP = 1000;
export const VECTORS_PER_FILE = 128;
export const TOPS_PER_FILE = 64;
