"""0.5단계: 규칙 해석기를 고치지 않고 연구 논문의 보건실 용어로 재고, 이름 찾기를 명부 대조로 바꿨을 때를 비교한다.
용어: 초·중등 보건실 건강문제와 간호중재 목록 (koreascience JAKO201616853628397). 문장 모양은 여기서 만든 것이다."""
import random, re, run
from cases import CASES
BODY = "감기 상기도감염 천식 소화불량 오심 구토 상복부통증 속쓰림 설사 변비 어지러움 빈혈 흉통 실신 심계항진 안면부종 두통 편두통 발작 두부타박 피로 근육통 염좌 요통 좌상 골절 탈골 찰과상 열상 절상 자상 화상 타박상 아토피 두드러기 생리통 방광염 혈뇨 치통 치아빠짐 입술상처 구강궤양 충치 치아손상 코피 비염 편도선염 코통증 귀통증 목통증 이물감 안충혈 결막염 맥립종 눈피로 안구타박 오한 발열".split()
MIND = "불안 스트레스 심인성문제 자해".split()
DO = {"침상안정": ["보건실 안정"], "담임교사 연계": ["담임 연락"], "학부모 연락": ["보호자 연락"], "전문의료기관 의뢰": ["병원 의뢰"], "투약": [], "드레싱": [], "부목 적용": [], "냉찜질": [], "온찜질": [], "마사지": [], "정서적 지지": []}
named = sorted({w for c in CASES for s in c.get("who", []) for w in s if "-" not in w})
rnd = random.Random(7); fam = "김이박최정강조윤장임한오서신권황안송전홍"; giv = "민서지우하은도윤예준시아유진현수채원건호나연태"
roster = set(named) | {rnd.choice(fam) + rnd.choice(giv) + rnd.choice(giv) for _ in range(700)}
def by_roster(t):
    """앱은 진짜 명부를 안다: 문장에 명부 이름이 그대로 있을 때만 학생으로 본다"""
    ns = sorted((n for n in roster if n in t), key=t.index)
    return ns or re.findall(r"\d-\d+-\d+", t) or [f"{a}-{b}-{c}" for a, b, c in re.findall(r"(\d)학년 (\d+)반 (\d+)번", t)]
def vocab():
    rows = []; dos = list(DO)
    for i, w in enumerate(BODY + MIND):
        n = named[i % len(named)]; d = dos[i % len(dos)]; t = [f"{n} {w} {d}", f"2-{i%9+1}-{i%28+1} {n} {w} 호소 {d}함", f"{n} {w} {d} 후 교실 복귀"][i % 3]
        o = run.rules(t); cat = "신체 증상" if w in BODY else "정신건강·정서"; want = set(DO[d]) | ({"교실 복귀"} if i % 3 == 2 else set())
        rows.append((t, o["act"] == "record", o.get("who") == [n], cat in o.get("cat", []), set(o.get("do", [])) == want, bool(set(o.get("do", [])) - want), w, d))
    return rows
def show(tag):
    v = vocab(); n = len(v); print(tag, f"용어 문장 {n}:", dict(동작=sum(r[1] for r in v), 학생=sum(r[2] for r in v), 분류=sum(r[3] for r in v), 조치=sum(r[4] for r in v), 하지않은조치=sum(r[5] for r in v)))
    s = [(c, (o := run.rules(c["text"])), run.score(c, o)) for c in CASES]
    print(tag, "처음 120문장:", dict(동작=sum(x[2]["act_ok"] for x in s), 모두=sum(x[2]["slot_ok"] for x in s), 다른학생=sum(x[2]["wrong_student"] for x in s), 새기록으로=sum(o["act"] == "record" and "record" not in c["act"] for c, o, _ in s), 기록=sum(x[2]["slot_ok"] for x in s if x[0]["act"] == ["record"])))
    return v
v = show("규칙 그대로"); print("못 알아본 증상:", [r[6] for r in v if not r[3]]); print("틀린 조치:", sorted({r[7] for r in v if not r[4]}))
run.names = by_roster; show("명부 대조")
