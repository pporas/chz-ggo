"""세 가지 단어 벡터를 섞어 사람이 느끼는 유사도에 가깝게 만든다. embed-words.py 다음에 실행한다.

 - FastText: 같은 글에 함께 나오는 말
 - bge-m3: AI가 파악한 뜻
 - ConceptNet Numberbatch: 사람이 정리한 상식 (사전 단어의 약 35%에만 있어서 나머지는 앞의 둘로 예측한다)

사람이 점수를 매긴 한국어 단어쌍(WS353)과의 순위 상관: FastText만 0.62 → 섞으면 0.79
"""
import gzip
import json
import os
import urllib.request

import numpy as np

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
NUMBERBATCH = 'https://conceptnet.s3.amazonaws.com/downloads/2019/numberbatch/numberbatch-19.08.txt.gz'
DIM = 300


def unit(m):
    return m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)


def ridge(x, y, strength):
    return np.linalg.solve(x.T @ x + strength * np.eye(x.shape[1], dtype=x.dtype), x.T @ y)


# 약 3GB를 흘려 읽으며 한국어만 남긴다
nb_path = f'{DATA}/numberbatch-ko.txt'
if not os.path.exists(nb_path):
    print('Numberbatch 받는 중 (몇 분 걸려요)...')
    with urllib.request.urlopen(NUMBERBATCH) as res, gzip.open(res) as lines, open(nb_path + '.part', 'wb') as out:
        out.writelines(line for line in lines if line.startswith(b'/c/ko/'))
    os.replace(nb_path + '.part', nb_path)

words = json.load(open(f'{DATA}/words.json'))['words']
index = {w: i for i, w in enumerate(words)}
fasttext = np.fromfile(f'{DATA}/vectors.bin', np.float32).reshape(-1, DIM)
bge = np.fromfile(f'{DATA}/bge-words.f16', np.float16).reshape(len(words), -1).astype(np.float32)
fasttext_mean, bge_mean = fasttext.mean(0), bge.mean(0)


def base(f, b):  # 모든 단어에 공통인 성분(평균)을 빼야 무관한 단어가 0점 근처로 온다
    return np.hstack([unit(f - fasttext_mean), unit(b - bge_mean)])


x = base(fasttext, bge)
numberbatch = np.zeros((len(words), DIM), np.float32)
for line in open(nb_path, encoding='utf-8'):
    key, _, values = line.partition(' ')
    if key[6:] in index:
        numberbatch[index[key[6:]]] = np.array(values.split(), np.float32)
has = numberbatch.any(1)
numberbatch = unit(numberbatch)
numberbatch[~has] = unit(x[~has] @ ridge(x[has], numberbatch[has], 10))

# 이어 붙인 뒤 주성분 300개로 줄인다
mixed = unit(np.hstack([x, numberbatch]))
mixed -= mixed.mean(0)
mixed = unit(mixed @ np.linalg.eigh(mixed.T @ mixed)[1][:, ::-1][:, :DIM]).astype(np.float32)
mixed.tofile(f'{DATA}/mixed.bin')

# 사전에 없는 단어는 Numberbatch 없이 같은 공간으로 옮긴다
to_mixed = ridge(x, mixed, 3)
count = len(json.load(open(f'{DATA}/extra.json')))
extra_fasttext = np.memmap(f'{DATA}/extra.bin', np.int8, 'r', shape=(count, DIM))
extra_bge = np.memmap(f'{DATA}/bge-extra.f16', np.float16, 'r', shape=(count, bge.shape[1]))
with open(f'{DATA}/extra-mixed.bin', 'wb') as out:
    for i in range(0, count, 10_000):
        part = base(unit(extra_fasttext[i:i + 10_000].astype(np.float32)), extra_bge[i:i + 10_000].astype(np.float32)) @ to_mixed
        out.write(np.round(part / np.abs(part).max(1, keepdims=True) * 127).astype(np.int8).tobytes())
print(f'완료: 사전 단어 {len(words)}개 (Numberbatch에 있는 것 {has.sum()}개), 그 밖의 단어 {count}개')
