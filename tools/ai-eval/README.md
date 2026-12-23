# AI 모델 시험 (0단계)

한 문장을 앱 동작 하나로 바꾸는 일을 작은 로컬 모델이 얼마나 맞히는지 잰다. 앱에는 들어가지 않는다. 학생은 모두 가상이다.

```bash
python3 run.py rules                                              # 규칙 해석기 (비교 기준)
python3 run.py model --server <llama-server> --model <gguf> --name <이름>
```

결과는 `results/<이름>.json`에 문장별로 남는다. 문장과 규칙을 같은 사람이 썼으므로 규칙 점수는 실제보다 높게 나온다.

`python3 vocab.py`는 규칙을 고치지 않고 연구 논문의 보건실 용어 62개로 다시 잰다. 이름 찾기를 명부 대조로 바꾼 결과도 함께 나온다.
