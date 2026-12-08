// 사전에 없는 단어(신조어, 고유명사 등) 중 게임에 쓸 것만 고른다.

const hasFinal = (w) => (w.charCodeAt(w.length - 1) - 0xac00) % 28 > 0;

// 떼었을 때 아는 단어가 남으면 조사가 붙은 말로 본다. [조사, 앞말 받침: true 있음 / false 없음 / null 상관없음]
const PARTICLES = [
  ...['은', '을', '과', '으로', '이라', '이나', '이며', '이란', '이랑', '이라고', '이라는', '이었다', '이고', '이야', '으로는', '으로서'].map((p) => [p, true]),
  ...['는', '를', '와', '라고', '라는', '였다', '랑', '란'].map((p) => [p, false]),
  ...['의', '에', '도', '만', '에서', '에게', '에는', '에도', '에서는', '에서도', '까지', '부터', '보다', '처럼', '들', '들이', '들은', '들을', '들의', '들과', '들도', '들에게',
    '이다', '입니다', '인', '하고', '로서', '로써', '로는', '께서', '한테', '마다', '조차', '밖에', '만이', '만의', '만을', '와의', '과의', '에게는', '님', '님이', '님은', '님의'].map((p) => [p, null]),
];
// 이름에도 흔한 끝 글자는 앞말이 사전에 있을 때만 조사로 본다 (댕댕이, 우에노 등을 남기려고)
const WEAK = [['이', true], ['가', false], ['나', false], ['라', false], ['로', null]];
const strong = new Map(PARTICLES);
const weak = new Map(WEAK);

// 동사와 형용사의 활용형
const VERB = /(니다|니까|[하되시]는|[하되]고|[하되]며|하여|되어|[하되]게|[하되]면|[하되]지|[하되]기|[하되]던|[했됐였었았겠]\S{0,3}|한다|된다|하자|해서|해야|해도|[돼해]요|되[어었]\S*|하[였려셨]\S*|[는은던]데|지만|[으하]면서?|[어아]서|[네어아세에죠]요|[어아]야|려고|도록|거나|라도|다고|다는|다면|[은는을]지|[하되]니|스러운|스럽게|로운|롭게|적인|적으로|시킨|시켜|시키는|당한|당하는|[가-힣]{2}[한할될된]|[가-힣]+[었았했]던|는걸|는게|은게|게요|[가-힣]{2}다|를|[^가마노]을)$/;
const SWEAR = /씨발|시발|씨빨|씨팔|시팔|쉬발|ㅆㅂ|병신|븅신|지랄|좆|존나|졸라|개새|새끼|쌔끼|썅|씹|니미|느금|엠창|애미|애비|보지|자지|섹스|쎅스|섹파|야동|야설|포르노|자위|딸딸|성인용품|조건만남|콜걸|출장안마|출장샵|오피걸|떡치|후장|창녀|창년|걸레년|년놈|미친[년놈]|[김된맘]치녀|한남충|한녀|메갈|일베|홍어|틀딱|급식충|[가-힣]충$|노무노무|운지|강간|능욕|몰카|육변기|노예녀|에로|변태|음란|유흥|마사지|카지노|바카라|토토/;

/** 벡터를 int8로 줄인다. 크기는 버리고 방향만 남기므로 쓸 때 다시 정규화한다 (유사도 오차 평균 0.05점). */
export function toInt8(v) {
  const max = v.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1;
  return Int8Array.from(v, (x) => Math.round((x / max) * 127));
}

/** extras: 자주 쓰이는 순서의 단어 목록, known: 사전 단어 Set. 남길 단어의 순번을 돌려준다. */
export function pickExtras(extras, known) {
  const all = new Set([...known, ...extras]);
  const splits = (w, table, stems) => {
    for (let cut = 1; cut <= Math.min(4, w.length - 1); cut++) {
      const final = table.get(w.slice(-cut));
      const stem = w.slice(0, -cut);
      if (final !== undefined && (final === null || final === hasFinal(stem)) && stems.has(stem)) return true;
    }
    return false;
  };
  const keep = [];
  extras.forEach((w, i) => {
    if (w.length > 8 || SWEAR.test(w)) return;
    if (w.length > 2 && (VERB.test(w) || splits(w, strong, all) || splits(w, weak, known))) return;
    if (w.length === 2 && splits(w, strong, known)) return;
    keep.push(i);
  });
  return keep;
}
