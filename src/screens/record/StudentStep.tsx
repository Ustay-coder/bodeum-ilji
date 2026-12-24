import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api, currentSchoolYear, isAppError, seatLabel, sexLabel, type ClassCount, type Draft, type Sex, type Student } from "../../api";
import { Kbd } from "../../components/Brand";
import { StepFrame, StudentChips, type Form } from "./Record";

const SEARCH_ICON = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#686D7B" strokeWidth="2.2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);

export function ago(ms: number): string {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.round(h / 24)}일 전`;
}

function seatGuess(q: string): { grade?: string; class_no?: string; number?: string } {
  const parts = q.trim().split(/[-\s./]+/).filter(Boolean);
  if (parts.length >= 2 && parts.every((p) => /^\d+$/.test(p))) {
    return { grade: parts[0], class_no: parts[1], number: parts[2] };
  }
  return {};
}

/** 새 학생 이름으로 쓸 수 있는 검색어인지 (초성만·숫자만은 아님) */
function nameLike(q: string): boolean {
  const t = q.trim();
  return t.length > 0 && t.length <= 30 && !/^[ㄱ-ㅎ\s]+$/.test(t) && !/^[\d\s\-./]+$/.test(t);
}

/** ① 누구와 상담했나요? 이름·초성·2-3-15로 찾거나, 검색칸이 비어 있으면 학년 → 반에서 고른다 (FR-B03, G02, G04).
 * 명부에 없으면 새 학생으로 추가 (학년·반·번호·성별은 비워도 됨, FR-B06).
 * Enter 고르고 다음, Shift+Enter 여러 명 함께 */
export function StudentStep(props: {
  dir: "fwd" | "bwd";
  form: Form;
  patch: (p: Partial<Form>) => void;
  onNext: () => void;
  /** 전에 쓰다 만 상담 (상담 기록에서만) */
  draft?: Draft | null;
  onRestore?: (payload: string, step: number) => Promise<void>;
  onDraftClear?: () => Promise<void>;
  onImportRecords?: () => void;
  eyebrow?: ReactNode;
  /** 응급 후송 기록(v0.5)에서 쓸 때: 제목을 바꾸고, 한 명만 고른다 */
  title?: string;
  single?: boolean;
}) {
  const { form, patch } = props;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Student[] | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const draft = props.draft;
  const [draftError, setDraftError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const [classes, setClasses] = useState<ClassCount[] | null>(null);

  useEffect(() => {
    api.classList(currentSchoolYear()).then(setClasses).catch(() => setClasses([]));
  }, []);

  useEffect(() => {
    const my = ++seq.current;
    const t = window.setTimeout(
      () => {
        api
          .studentSearch(q)
          .then((r) => {
            if (my !== seq.current) return;
            setHits(r);
            setSearchFailed(false);
            setActive(0);
          })
          .catch(() => {
            if (my !== seq.current) return;
            // 빈 목록으로 두면 명부에 없는 학생처럼 보여 같은 학생을 또 추가하게 된다
            setHits(null);
            setSearchFailed(true);
          });
      },
      q ? 60 : 0,
    );
    return () => window.clearTimeout(t);
  }, [q]);

  const chosen = new Set(form.students.map((s) => s.id));

  function pick(s: Student, advance: boolean) {
    const students = props.single ? [s] : chosen.has(s.id) ? form.students : [...form.students, s];
    if (props.single) advance = true;
    patch({ students });
    setQ("");
    setAdding(false);
    if (advance) props.onNext();
    else input.current?.focus();
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    const list = hits ?? [];
    const last = list.length - 1 + (canAdd ? 1 : 0);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(last, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (q.trim() && list[active]) pick(list[active], !e.shiftKey);
      else if (q.trim() && canAdd && active === list.length) setAdding(true);
      else if (!q.trim() && e.shiftKey && list[active]) pick(list[active], false);
      else if (!q.trim() && form.students.length > 0) props.onNext();
      else if (!q.trim() && list[active]) pick(list[active], true);
    } else if (e.key === "Backspace" && !q && form.students.length > 0) {
      patch({ students: form.students.slice(0, -1) });
    }
  }

  const list = hits ?? [];
  // 검색어가 있으면 맨 아래에 "새 학생으로 추가" 줄 (같은 이름이어도 다른 반 학생일 수 있다)
  const canAdd = hits !== null && q.trim() !== "" && (nameLike(q) || Object.keys(seatGuess(q)).length > 0);
  const showEmpty = q.trim() !== "" && hits !== null && list.length === 0 && !canAdd;

  return (
    <StepFrame
      dir={props.dir}
      eyebrow={props.eyebrow}
      title={props.title ?? "누구를 상담하나요?"}
      next={{ label: "다음", keys: "Enter", disabled: form.students.length === 0, onClick: props.onNext }}
      // 기록이 하나도 없을 때만 왼쪽 아래에 기존 기록 가져오기 입구 (12-19 김지안). 반 목록이 길어도 늘 보인다
      onBack={props.onImportRecords}
      backLabel={
        props.onImportRecords ? (
          <span className="implink">
            전에 쓰던 상담 기록이 있나요? <span>엑셀에서 가져오기 →</span>
          </span>
        ) : undefined
      }
    >
      {draft && form.students.length === 0 && (
        <div className="draft-note" role="status">
          <span className="grow">작성 중이던 상담이 있어요 · {ago(draft.updated_at)}</span>
          {draftError && <span className="err2">불러오지 못했어요</span>}
          <button
            type="button"
            className="lnk"
            onClick={() => props.onRestore?.(draft.payload, draft.step).catch(() => setDraftError(true))}
          >
            이어 쓰기
          </button>
          <button
            type="button"
            className="lnk mute"
            onClick={() => void props.onDraftClear?.().catch(() => undefined)}
          >
            지우기
          </button>
        </div>
      )}
      {form.students.length > 0 && (
        <StudentChips students={form.students} onRemove={(id) => patch({ students: form.students.filter((s) => s.id !== id) })} />
      )}
      {!adding && (
        <>
      <label className="search">
        {SEARCH_ICON}
        <input
          ref={input}
          autoFocus
          value={q}
          maxLength={30}
          onChange={(e) => {
            setQ(e.target.value);
          }}
          onKeyDown={onKey}
          placeholder={form.students.length ? "함께 상담한 학생 더 찾기" : "이름, 초성(ㄱㅎㄴ) 또는 2-3-15"}
          aria-label="학생 찾기"
          role="combobox"
          aria-expanded={list.length > 0 || canAdd}
          aria-controls="student-results"
          aria-activedescendant={list[active] ? `sr-${list[active].id}` : canAdd && active === list.length ? "sr-new" : undefined}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {!q.trim() && classes && classes.length > 0 ? (
        <ClassPicker classes={classes} chosen={chosen} onPick={(st, adv) => pick(st, adv)} />
      ) : (list.length > 0 || canAdd) && (
        <div className="results" id="student-results" role="listbox" aria-label="찾은 학생">
          {list.length > 0 && <div className="rh">{q.trim() ? `찾은 학생 ${list.length}명` : "최근 상담한 학생"}</div>}
          {list.map((s, i) => (
            <button
              type="button"
              key={s.id}
              id={`sr-${s.id}`}
              data-sid={s.id}
              role="option"
              aria-selected={i === active}
              className={`sr ${i === active ? "on" : ""}`}
              onMouseEnter={() => setActive(i)}
              onClick={(e) => pick(s, !e.shiftKey)}
            >
              <span className="nm">{s.name}</span>
              <span className="st">{seatLabel(s)}</span>
              <span className="sx">{sexLabel(s.sex)}</span>
              {chosen.has(s.id) && <span className="ck">고름</span>}
            </button>
          ))}
          {canAdd && (
            <button
              type="button"
              id="sr-new"
              role="option"
              aria-selected={active === list.length}
              className={`sr srnew ${active === list.length ? "on" : ""}`}
              onMouseEnter={() => setActive(list.length)}
              onClick={() => setAdding(true)}
            >
              <span className="plus" aria-hidden="true">+</span>
              <span className="nm">
                <b>{nameLike(q) ? q.trim() : "명부에 없는 학생"}</b> 새 학생으로 추가
              </span>
              {active === list.length && <Kbd>Enter</Kbd>}
            </button>
          )}
        </div>
      )}
      {searchFailed && q.trim() !== "" && (
        <p className="alert" role="alert">
          학생을 찾는 중 문제가 생겼어요. 이름을 다시 적어 주세요.
        </p>
      )}
      {showEmpty && (
        <div className="results">
          <div className="empty">
            <span>명부에서 찾지 못했어요. 새 학생은 이름을 그대로 적어 주세요</span>
          </div>
        </div>
      )}
        </>
      )}
      {adding && (
        <AddStudent
          query={q}
          onCancel={() => {
            setAdding(false);
            window.setTimeout(() => input.current?.focus(), 0);
          }}
          onAdded={(st) => pick(st, true)}
        />
      )}
      <p className="helper" hidden={adding}>
        <span><Kbd>↑↓</Kbd> 고르기</span>
        <span><Kbd>Enter</Kbd> 고르고 다음</span>
        {!props.single && <span><Kbd>Shift+Enter</Kbd> 여러 명 함께</span>}
      </p>
    </StepFrame>
  );
}

const LAST_CLASS = "bodeum.lastClass";

/** 반에서 고르기: 학년·반을 내용 폭 알약으로 고르면(고를 것이 하나뿐인 줄은 숨김, 12-20 김지안 "버튼처럼 보이는데 눌러도 아무 일 없음") 그 반 학생이 번호순으로 (FR-B03). 마지막에 고른 반이 먼저 */
function ClassPicker(props: { classes: ClassCount[]; chosen: Set<number>; onPick: (s: Student, advance: boolean) => void }) {
  const grades = [...new Set(props.classes.map((c) => c.grade))];
  const saved = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(LAST_CLASS) ?? "null") as [number, number] | null;
      return v && props.classes.some((c) => c.grade === v[0] && c.class_no === v[1]) ? v : null;
    } catch {
      return null;
    }
  })();
  const [grade, setGrade] = useState<number>(saved?.[0] ?? grades[0]);
  const inGrade = props.classes.filter((c) => c.grade === grade);
  const [classNo, setClassNo] = useState<number>(saved?.[1] ?? inGrade[0]?.class_no ?? 1);
  const [list, setList] = useState<Student[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const cur = inGrade.find((c) => c.class_no === classNo) ?? inGrade[0];

  useEffect(() => {
    if (!cur) return;
    let alive = true;
    setList(null);
    setListFailed(false);
    localStorage.setItem(LAST_CLASS, JSON.stringify([cur.grade, cur.class_no]));
    api
      .classStudents(currentSchoolYear(), cur.grade, cur.class_no)
      .then((r) => alive && setList(r))
      .catch(() => alive && setListFailed(true));
    return () => {
      alive = false;
    };
  }, [cur?.grade, cur?.class_no]);

  const rows = Math.max(7, Math.ceil((list?.length ?? 0) / 4));
  return (
    <div className="classcard">
      <div className="cpick" hidden={grades.length < 2 && inGrade.length < 2}>
        {grades.length > 1 && (
        <div className="segrow">
          <span className="sl" id="cp-g">학년</span>
          <span className="segs" role="radiogroup" aria-labelledby="cp-g">
            {grades.map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={g === grade}
                onClick={() => {
                  setGrade(g);
                  setClassNo(props.classes.find((c) => c.grade === g)?.class_no ?? 1);
                }}
              >
                {g}학년
              </button>
            ))}
          </span>
        </div>
        )}
        {inGrade.length > 1 && (
        <div className="segrow">
          <span className="sl" id="cp-c">반</span>
          <span className="segs" role="radiogroup" aria-labelledby="cp-c">
            {inGrade.map((c) => (
              <button key={c.class_no} type="button" role="radio" aria-checked={c.class_no === cur?.class_no} onClick={() => setClassNo(c.class_no)}>
                {c.class_no}반
              </button>
            ))}
          </span>
        </div>
        )}
      </div>
      {cur && (
        <div className="cmeta">
          {cur.grade}학년 {cur.class_no}반 · {cur.count}명 · 번호순
        </div>
      )}
      {listFailed && (
        <p className="alert" role="alert">
          이 반 학생을 불러오지 못했어요. 위에서 이름으로 찾아 주세요.
        </p>
      )}
      <div className="cgrid" role="listbox" aria-label={cur ? `${cur.grade}학년 ${cur.class_no}반 학생` : "학생"} style={{ gridTemplateRows: `repeat(${rows}, 36px)` }}>
        {(list ?? []).map((st) => (
          <button
            key={st.id}
            type="button"
            role="option"
            data-sid={st.id}
            aria-selected={props.chosen.has(st.id)}
            onClick={(e) => props.onPick(st, !e.shiftKey)}
          >
            <span className="no">{st.number ?? ""}</span>
            <span className="nm">{st.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** ①-1 명부에 없으면 바로 추가한다. 이름만 꼭, 학년·반·번호·성별은 비워도 된다 (FR-B06) */
function AddStudent(props: { query: string; onCancel: () => void; onAdded: (s: Student) => void }) {
  const guess = seatGuess(props.query);
  const [name, setName] = useState(nameLike(props.query) ? props.query.trim() : "");
  const [grade, setGrade] = useState(guess.grade ?? "");
  const [classNo, setClassNo] = useState(guess.class_no ?? "");
  const [number, setNumber] = useState(guess.number ?? "");
  const [sex, setSex] = useState<Sex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dupe, setDupe] = useState<Student | null>(null);
  const [busy, setBusy] = useState(false);

  const n = (v: string) => (v.trim() ? Number.parseInt(v, 10) : null);

  async function submit() {
    if (!name.trim() || busy) {
      setError("이름을 넣어 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    setDupe(null);
    try {
      const s = await api.studentCreate({ school_year: currentSchoolYear(), grade: n(grade), class_no: n(classNo), number: n(number), name, sex });
      props.onAdded(s);
    } catch (e) {
      setBusy(false);
      if (isAppError(e) && e.code === "DUPLICATE_STUDENT") {
        const [s] = await api.studentsGet([e.student_id]).catch(() => [] as Student[]);
        setDupe(s ?? null);
        setError(s && seatLabel(s) ? `${seatLabel(s)} 학생이 이미 명부에 있어요.` : "같은 학생이 이미 명부에 있어요.");
      } else if (isAppError(e) && e.code === "VALIDATION") {
        const label: Record<string, string> = { grade: "학년(1~6)", class_no: "반(1~30)", number: "번호(1~99)", name: "이름" };
        setError(`${label[e.field] ?? "입력값"}을 확인해 주세요.`);
      } else {
        setError("추가하지 못했어요. 다시 시도해 주세요.");
      }
    }
  }

  const onEnter = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape") props.onCancel();
  };
  const digits = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => set(e.target.value.replace(/\D/g, ""));

  return (
    <section className="addcard" aria-label="새 학생 추가" onKeyDown={onEnter}>
      <div className="ah">
        <input
          className="ahname"
          autoFocus={!name}
          value={name}
          maxLength={30}
          placeholder="이름"
          aria-label="이름"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="ag">
        <div className="agrow">
          <div className="f">
            <span id="seat-l">학년 · 반 · 번호</span>
            <div className="seatin" role="group" aria-labelledby="seat-l">
              <label className="unit">
                <input className="in" autoFocus={!!name} inputMode="numeric" value={grade} maxLength={1} aria-label="학년" onChange={digits(setGrade)} />
                <span>학년</span>
              </label>
              <label className="unit">
                <input className="in" inputMode="numeric" value={classNo} maxLength={2} aria-label="반" onChange={digits(setClassNo)} />
                <span>반</span>
              </label>
              <label className="unit">
                <input className="in" inputMode="numeric" value={number} maxLength={2} aria-label="번호" onChange={digits(setNumber)} />
                <span>번</span>
              </label>
            </div>
          </div>
          <div className="f">
            <span id="sex-l">성별</span>
            <div className="seg2 sexseg" role="group" aria-labelledby="sex-l">
              <button type="button" aria-pressed={sex === "F"} onClick={() => setSex(sex === "F" ? null : "F")}>
                여
              </button>
              <button type="button" aria-pressed={sex === "M"} onClick={() => setSex(sex === "M" ? null : "M")}>
                남
              </button>
            </div>
          </div>
        </div>
        <p className="aghelp">학년·반·번호·성별은 모르면 비워 두고 나중에 채워도 돼요.</p>
      </div>
      <div className="ab">
        {error && (
          <span className="err2" role="alert" style={{ marginRight: "auto" }}>
            {error}
          </span>
        )}
        {dupe && (
          <button type="button" className="b2" onClick={() => props.onAdded(dupe)}>
            {dupe.name} 학생으로 기록
          </button>
        )}
        <button type="button" className="bback" onClick={props.onCancel}>
          취소
        </button>
        <button type="button" className="bnew" disabled={busy} onClick={() => void submit()}>
          추가하고 다음 <Kbd>Enter</Kbd>
        </button>
      </div>
    </section>
  );
}
