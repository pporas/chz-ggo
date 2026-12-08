"""단어마다 bge-m3 임베딩을 계산해 data/에 저장한다. 중간에 끊겨도 다시 실행하면 이어서 한다.

준비: pip install numpy onnxruntime tokenizers
"""
import json
import os
import time
import urllib.request

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
MODEL = 'https://huggingface.co/Xenova/bge-m3/resolve/main/'
DIM = 1024


def download(url, path):
    if not os.path.exists(path):
        print('받는 중:', url, flush=True)
        urllib.request.urlretrieve(url, path + '.part')
        os.replace(path + '.part', path)


def embed(name, words, tokenizer, session):
    path, done_path = f'{DATA}/bge-{name}.f16', f'{DATA}/bge-{name}.done'
    ids = [e.ids for e in tokenizer.encode_batch(words)]
    order = sorted(range(len(words)), key=lambda i: len(ids[i]))  # 길이가 같은 것끼리 묶으면 빠르다
    resume = os.path.exists(path) and os.path.exists(done_path)
    k = int(open(done_path).read()) if resume else 0
    out = np.memmap(path, np.float16, 'r+' if resume else 'w+', shape=(len(words), DIM))
    start, first, saved = time.time(), k, k
    while k < len(order):
        size = len(ids[order[k]])
        batch = [i for i in order[k:k + 32] if len(ids[i]) == size]
        x = np.array([ids[i] for i in batch], np.int64)
        h = session.run(None, {'input_ids': x, 'attention_mask': np.ones_like(x)})[0]
        h = h[:, 0] if h.ndim == 3 else h
        out[batch] = h / np.linalg.norm(h, axis=1, keepdims=True)
        k += len(batch)
        if k - saved >= 5000 or k == len(order):
            out.flush()
            with open(done_path, 'w') as f:
                f.write(str(k))
            saved = k
            print(f'{name} {k}/{len(order)} (초당 {(k - first) / (time.time() - start):.0f}개)', flush=True)


os.makedirs(f'{DATA}/bge-m3', exist_ok=True)
download(MODEL + 'tokenizer.json', f'{DATA}/bge-m3/tokenizer.json')
download(MODEL + 'onnx/model_quantized.onnx', f'{DATA}/bge-m3/model.onnx')
tokenizer = Tokenizer.from_file(f'{DATA}/bge-m3/tokenizer.json')
tokenizer.no_padding()
options = ort.SessionOptions()
options.intra_op_num_threads = os.cpu_count()
session = ort.InferenceSession(f'{DATA}/bge-m3/model.onnx', options, providers=['CPUExecutionProvider'])
embed('words', json.load(open(f'{DATA}/words.json'))['words'], tokenizer, session)
embed('extra', json.load(open(f'{DATA}/extra.json')), tokenizer, session)
