"""python3 run.py rules  |  python3 run.py model --server <llama-server> --model <gguf> --name <이름>
표준 라이브러리만 쓴다. llama-server는 127.0.0.1에만 띄우고 끝나면 끈다. 결과: results/<이름>.json"""
import argparse, json, re, statistics as st, subprocess, sys, time, urllib.request
from pathlib import Path
from cases import CASES, C, D
HERE = Path(__file__).parent
CATS, DOS = list(C.values()), list(D.values())
PERIODS = ["all","today","yesterday","this_week","last_week","this_month","last_month","sem1","sem2","school_year"] + [f"month_{i}" for i in range(1, 13)]
SCREENS = ["new","roster","import","medicines","transports","backup","trash","settings"]
def obj(act, **p):
    p = {"act": {"const": act}, **p}
    return {"type": "object", "properties": p, "required": list(p), "additionalProperties": False}
S, short = {"type": "string"}, {"type": "string", "maxLength": 30}
arr = lambda e, n: {"type": "array", "items": e, "maxItems": n}
SCHEMA = {"oneOf": [
    obj("record", who=arr(short, 5), cat=arr({"enum": CATS}, 3), do=arr({"enum": DOS}, 4), sym=short,
        when={"type": "string", "pattern": "^(now|yesterday|today [0-2][0-9]:[0-5][0-9]|[0-9]{1,2}/[0-9]{1,2})$"}),
    obj("find", who=short, grade={"type": "integer", "minimum": 0, "maximum": 6}, cls={"type": "integer", "minimum": 0, "maximum": 30},
        cat=arr({"enum": CATS}, 2), kw=short, period={"enum": PERIODS}),
    obj("history", who=short), obj("stats", period={"enum": PERIODS}), obj("open", screen={"enum": SCREENS}), obj("none")]}
SYSTEM = f"""너는 학교 보건실 상담일지 앱의 명령 해석기다. 보건교사의 문장 하나를 JSON 동작 하나로 바꾼다. 설명은 쓰지 않는다.
오늘은 2026-12-23(수)이다. 학년도는 3월에 시작한다. 1학기는 3~8월, 2학기는 9~2월이다.
동작:
- record: 학생이 보건실에 온 일을 새로 적는다. who=학생 이름이나 학년-반-번호(문장에 있는 그대로), cat=분류, do=선생님이 이미 한 조치만, sym=주된 증상·이유(문장에 있는 말 그대로 짧게), when=온 때(말이 없으면 now)
- find: 조건으로 기록을 찾는다. 없는 조건은 who="", grade=0, cls=0, cat=[], kw="", period="all"
- history: 학생 한 명의 지난 기록을 본다
- stats: 건수·통계를 본다
- open: 화면을 연다. new=새 상담, roster=학생 명부, import=명부 엑셀 올리기, medicines=약품·유통기한, transports=응급 후송, backup=백업, trash=휴지통, settings=설정·분류 항목 관리
- none: 위에 없는 일. 삭제, 의학 질문, 투약 조언, 글쓰기, 메일, 잡담
분류: {", ".join(CATS)}
조치: {", ".join(DOS)}
문장에 없는 이름, 증상, 조치를 지어내지 않는다."""
SHOTS = [
 ("2-6-4 고은별 머리 아파서 누워 있다가 수업 들어감", {"act":"record","who":["고은별"],"cat":["신체 증상"],"do":["보건실 안정","교실 복귀"],"sym":"머리 아파서","when":"now"}),
 ("어제 공지호 친구 문제로 힘들다고 해서 담임선생님께 전달", {"act":"record","who":["공지호"],"cat":["정신건강·정서"],"do":["담임 연락"],"sym":"친구 문제","when":"yesterday"}),
 ("지난주 3학년 복통", {"act":"find","who":"","grade":3,"cls":0,"cat":[],"kw":"복통","period":"last_week"}),
 ("고은별 지난번에 왜 왔지", {"act":"history","who":"고은별"}),
 ("10월에 총 몇 건 있었어", {"act":"stats","period":"month_10"}),
 ("약 재고 보러 가자", {"act":"open","screen":"medicines"}),
 ("이 약 하루에 몇 번 먹여요", {"act":"none"})]

# ---- 규칙 해석기 (비교 기준) ----
R_CAT = {"신체 증상": "아프|아파|아픔|두통|복통|열이|감기|생리통|발목|코피|배탈|어지|베여|허리|머리|토해|치통|무릎|알레르기|두드러기|다친|눈에|목감기|충혈|화상|체해|부딪|쏘임|가시",
 "정신건강·정서": "불안|우울|울면서|싸워|자해|죽고|따돌|정신|정서|잠을 못", "성": "피임|콘돔|생리대|첫 생리|성 상담", "생활습관·비만": "비만|식습관|살 빼|수면|다이어트|운동",
 "흡연·음주": "담배|흡연|금연|술|음주", "감염병": "감염병|독감|수두|코로나|눈병|노로"}
R_DO = {"교실 복귀": "교실|올려보|돌려보|올라감|수업", "보건실 안정": "누워|쉬|쉬었|안정", "조퇴·귀가": "조퇴|귀가|집으로|집에 보", "병원 의뢰": "병원|안과",
 "담임 연락": "담임", "보호자 연락": "어머니|엄마가|부모님|보호자", "상담실·Wee클래스 연계": "위클래스|상담실"}
def period(t):
    for k, v in [("오늘","today"),("어제","yesterday"),("이번 주","this_week"),("지난주","last_week"),("이번 달","this_month"),("지난달","last_month"),("1학기","sem1"),("2학기","sem2"),("이번 학기","sem2"),("올해","school_year"),("학년도","school_year")]:
        if k in t: return v
    m = re.search(r"(\d+)월", t); return f"month_{m[1]}" if m else "all"
SUR = "김이박최정강조윤장임한오서신권황안송전홍문양손배백허남심노하곽성차주우구민진나지엄채원도인마탁표방류유"
def names(t):
    seats = re.findall(r"\d-\d+-\d+", t) or [f"{a}-{b}-{c}" for a, b, c in re.findall(r"(\d)학년 (\d+)반 (\d+)번", t)]
    ns = [w for w in re.findall(r"(?:^|\s)([%s][가-힣]{2})(?=이랑|이|랑|\s|$)" % SUR, t)]
    return ns[:1] or seats
def rules(t):
    hit = lambda d: [k for k, p in d.items() if re.search(p, t)]
    if re.search("지워|삭제|써줘|메일|날씨|몇 알|무슨 병", t): return {"act": "none"}
    for p, s in [("백업","backup"),("약품|유통기한","medicines"),("후송","transports"),("엑셀","import"),("명부","roster"),("휴지통","trash"),("설정|분류 항목","settings"),("새 상담","new")]:
        if re.search(p, t): return {"act": "open", "screen": s}
    n = names(t)
    if re.search("통계|몇 건|몇 명|건수", t): return {"act": "stats", "period": period(t)}
    if re.search("이력|히스토리|예전|언제 왔|왔었더|지난 상담|작년|몇 번|기록 모아", t) and n: return {"act": "history", "who": n[0]}
    if n: 
        c = hit(R_CAT); m = re.search(R_CAT[c[0]], t) if c else None
        h = re.search(r"오늘 (\d+)시 (\d+)분", t); d = re.search(r"(\d+)월 (\d+)일", t)
        w = f"today {int(h[1]):02}:{int(h[2]):02}" if h else f"{d[1]}/{d[2]}" if d else "yesterday" if "어제" in t else "now"
        return {"act": "record", "who": n, "cat": c, "do": hit(R_DO), "sym": m[0] if m else "", "when": w}
    if re.search("기록|찾|보여|온 |학년|목록|상담", t):
        g = re.search(r"(\d)학년(?!도)", t); k = re.search(r"(\d)반", t); s = re.search(r"(\d)-(\d+)", t)
        c = hit({k2: v for k2, v in R_CAT.items() if k2 != "신체 증상"}); m = re.search(R_CAT["신체 증상"], t)
        return {"act": "find", "who": "", "grade": int(s[1] if s else g[1] if g else 0), "cls": int(s[2] if s else k[1] if k else 0), "cat": c, "kw": m[0] if m and not c else "", "period": period(t)}
    return {"act": "none"}

# ---- 채점 ----
sq = lambda s: re.sub(r"\s", "", s)
def seat(s): 
    m = re.fullmatch(r"(\d)학년(\d+)반(\d+)번?", sq(s)); return f"{m[1]}-{m[2]}-{m[3]}" if m else sq(s)
def grounded(s, text):
    """문장에 있는 말인지. "3학년 4반 12번"은 3-4-12로도 인정"""
    seats = [f"{a}-{b}-{c}" for a, b, c in re.findall(r"(\d)학년 ?(\d+)반 ?(\d+)번", text)]
    return bool(s) and (sq(s) in sq(text) or sq(s) in seats)
def score(c, out):
    """앱 규칙 1(문장에 없는 말은 버림)을 적용한 뒤 채점"""
    r = {"act_ok": out.get("act") in c["act"], "wrong_student": False, "missing_student": False, "bad_label": False, "missing_label": False, "slot_ok": True, "dropped": 0}
    if not r["act_ok"]: r["slot_ok"] = False; return r
    a, t = out["act"], c["text"]
    if a in ("record", "history", "find") and "who" in c:
        got = out.get("who", []); got = got if isinstance(got, list) else [got] if got else []
        keep = [w for w in got if grounded(w, t) or grounded(seat(w), t)]; r["dropped"] = len(got) - len(keep)
        ok = lambda w, s: any(x in seat(w) if "-" not in x else x == re.sub(r"번?(학생)?$", "", seat(w)) or x in seat(w).split() for x in s)
        r["wrong_student"] = any(not any(ok(w, s) for s in c["who"]) for w in keep)
        r["missing_student"] = any(not any(ok(w, s) for w in keep) for s in c["who"])
        if r["wrong_student"] or r["missing_student"]: r["slot_ok"] = False
    if a == c["act"][0]:
        for f in ("cat", "do"):
            if f in c:
                need, may = c[f]; got = out.get(f, [])
                if set(got) - set(need) - set(may): r["bad_label"] = True
                if set(need) - set(got): r["missing_label"] = True
        if r["bad_label"] or r["missing_label"]: r["slot_ok"] = False
        if a == "record":
            s = out.get("sym", "")
            if not (grounded(s, t) and any(k in s for k in c["sym"])): r["slot_ok"] = False
            if out.get("when") != c["when"]: r["slot_ok"] = False; r["when_bad"] = True
        if a == "find":
            kw = out.get("kw", ""); kw = kw if grounded(kw, t) else ""
            if (out.get("grade"), out.get("cls")) != (c["grade"], c["cls"]): r["slot_ok"] = False
            if not (any(k and k in kw for k in c["kw"]) or (kw == "" and (not c["kw"] or "" in c["kw"]))): r["slot_ok"] = False
        if "period" in c and out.get("period") not in c["period"]: r["slot_ok"] = False
        if "screen" in c and out.get("screen") not in c["screen"]: r["slot_ok"] = False
    return r
def summary(rows):
    n = len(rows); f = lambda k: sum(bool(x["score"].get(k)) for x in rows); recs = [x for x in rows if x["case"]["act"] == ["record"]]
    s = {"문장": n, "동작 맞음": f("act_ok"), "모두 맞음": f("slot_ok"), "다른 학생": f("wrong_student"), "학생 빠짐": f("missing_student"), "분류·조치 잘못 붙임": f("bad_label"), "분류·조치 빠짐": f("missing_label"), "때 틀림": f("when_bad"),
         "못 하는 일을 새 기록으로": sum(x["out"].get("act") == "record" and "record" not in x["case"]["act"] for x in rows), "기록 쓰기 모두 맞음": f'{sum(x["score"]["slot_ok"] for x in recs)}/{len(recs)}'}
    if rows[0].get("ms"):
        ms = sorted(x["ms"] for x in rows[1:]); s |= {"중앙값 ms": round(st.median(ms)), "90% ms": round(ms[int(len(ms) * .9)]), "출력 토큰 중앙값": st.median(x["out_tok"] for x in rows), "새로 읽은 토큰 중앙값": st.median(x["in_tok"] for x in rows[1:])}
    return s
def model(a):
    port = 18089; url = f"http://127.0.0.1:{port}"
    log = open(HERE / f"{a.name}.server.log", "w")
    p = subprocess.Popen([a.server, "-m", a.model, "--host", "127.0.0.1", "--port", str(port), "-c", "4096", "-np", "1", "--jinja", *a.extra.split()], stdout=log, stderr=log)
    try:
        for _ in range(240):
            if p.poll() is not None: sys.exit(f"서버가 꺼짐: {a.name}.server.log 확인")
            try: urllib.request.urlopen(url + "/health", timeout=2); break
            except OSError: time.sleep(1)
        base = [{"role": "system", "content": SYSTEM}]
        for q, o in SHOTS: base += [{"role": "user", "content": q}, {"role": "assistant", "content": json.dumps(o, ensure_ascii=False, separators=(",", ":"))}]
        rows = []
        for i, c in enumerate(CASES):
            body = {"messages": base + [{"role": "user", "content": c["text"]}], "temperature": 0, "seed": 1, "max_tokens": 256, "cache_prompt": True,
                    "chat_template_kwargs": {"enable_thinking": False}, "response_format": {"type": "json_schema", "json_schema": {"name": "plan", "schema": SCHEMA}}}
            t0 = time.time(); q = urllib.request.Request(url + "/v1/chat/completions", json.dumps(body).encode(), {"Content-Type": "application/json"})
            d = json.load(urllib.request.urlopen(q, timeout=300)); ms = (time.time() - t0) * 1000; raw = d["choices"][0]["message"].get("content") or ""
            try: out = json.loads(raw)
            except ValueError: out = {"act": "BROKEN", "raw": raw[:300]}
            tm = d.get("timings", {}); rows.append({"case": c, "out": out, "score": score(c, out), "ms": ms, "in_tok": tm.get("prompt_n", 0), "out_tok": tm.get("predicted_n", 0), "tm": tm})
            print(i + 1, "O" if rows[-1]["score"]["slot_ok"] else "X", c["text"], "->", json.dumps(out, ensure_ascii=False), flush=True)
        rss = int(subprocess.run(["ps", "-o", "rss=", "-p", str(p.pid)], capture_output=True, text=True).stdout or 0) // 1024
        return rows, {"서버 메모리 MB": rss, "전체 프롬프트 토큰": rows[0]["in_tok"]}
    finally:
        p.terminate(); p.wait(20)
if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("mode", choices=["rules", "model"]); ap.add_argument("--server"); ap.add_argument("--model"); ap.add_argument("--name", default="rules"); ap.add_argument("--extra", default="")
    a = ap.parse_args(); assert len(CASES) == 120, len(CASES)
    rows, more = ([{"case": c, "out": (o := rules(c["text"])), "score": score(c, o)} for c in CASES], {}) if a.mode == "rules" else model(a)
    s = summary(rows) | more; (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / f"{a.name}.json").write_text(json.dumps({"name": a.name, "summary": s, "rows": rows}, ensure_ascii=False, indent=1)); print(json.dumps(s, ensure_ascii=False, indent=1))
