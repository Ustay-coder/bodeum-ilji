import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, currentSchoolYear, isAppError, seatLabel, sexLabel, type Draft, type Sex, type Student } from "../../api";
import { Kbd } from "../../components/Brand";
import { StepFrame, StudentChips, type Form } from "./Record";

const SEARCH_ICON = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#686D7B" strokeWidth="2.2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);

function ago(ms: number): string {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.round(h / 24)}일 전`;
}

/** "2-3-15", "2315" 같은 검색어에서 새 학생 칸을 미리 채운다 */
function seatGuess(q: string): { grade?: string; class_no?: string; number?: string } {
  const parts = q.trim().split(/[-\s./]+/).filter(Boolean);
  if (parts.length >= 2 && parts.every((p) => /^\d+$/.test(p))) {
    return { grade: parts[0], class_no: parts[1], number: parts[2] };
  }
  return {};
}

/** ① 누구와 상담했나요? 이름·초성·번호로 찾는다. Enter 고르고 다음, Shift+Enter 여러 명 함께 (FR-G02, G04) */
export function StudentStep(props: {
  dir: "fwd" | "bwd";
  form: Form;
  patch: (p: Partial<Form>) => void;
  onNext: () => void;
  onRestore: (payload: string, step: number) => Promise<void>;
}) {
  const { form, patch } = props;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Student[] | null>(null);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftError, setDraftError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    api.draftGet().then(setDraft).catch(() => undefined);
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
            setActive(0);
          })
          .catch(() => my === seq.current && setHits([]));
      },
      q ? 60 : 0,
    );
    return () => window.clearTimeout(t);
  }, [q]);

  const chosen = new Set(form.students.map((s) => s.id));

  function pick(s: Student, advance: boolean) {
    const students = chosen.has(s.id) ? form.students : [...form.students, s];
    patch({ students });
    setQ("");
    setAdding(false);
    if (advance) props.onNext();
    else input.current?.focus();
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    const list = hits ?? [];
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(list.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (q.trim() && list[active]) pick(list[active], !e.shiftKey);
      else if (!q.trim() && e.shiftKey && list[active]) pick(list[active], false);
      else if (!q.trim() && form.students.length > 0) props.onNext();
      else if (!q.trim() && list[active]) pick(list[active], true);
      else if (q.trim() && list.length === 0) setAdding(true);
    } else if (e.key === "Backspace" && !q && form.students.length > 0) {
      patch({ students: form.students.slice(0, -1) });
    }
  }

  const list = hits ?? [];
  const showEmpty = q.trim() !== "" && hits !== null && list.length === 0;

  return (
    <StepFrame
      dir={props.dir}
      title="누구를 상담하나요?"
      next={{ label: "다음", keys: "Enter", disabled: form.students.length === 0, onClick: props.onNext }}
    >
      {draft && form.students.length === 0 && (
        <div className="draft-note" role="status">
          <span className="grow">작성 중이던 상담이 있어요 · {ago(draft.updated_at)}</span>
          {draftError && <span className="err2">불러오지 못했어요</span>}
          <button
            type="button"
            className="lnk"
            onClick={() => props.onRestore(draft.payload, draft.step).catch(() => setDraftError(true))}
          >
            이어 쓰기
          </button>
          <button
            type="button"
            className="lnk mute"
            onClick={() => api.draftClear().then(() => setDraft(null)).catch(() => undefined)}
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
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder={form.students.length ? "함께 상담한 학생 더 찾기" : "이름, 초성(ㄱㅎㄴ) 또는 2-3-15"}
              aria-label="학생 찾기"
              role="combobox"
              aria-expanded={list.length > 0}
              aria-controls="student-results"
              aria-activedescendant={list[active] ? `sr-${list[active].id}` : undefined}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {list.length > 0 && (
            <div className="results" id="student-results" role="listbox" aria-label="찾은 학생">
              <div className="rh">{q.trim() ? `찾은 학생 ${list.length}명` : "최근 상담한 학생"}</div>
              {list.map((s, i) => (
                <button
                  type="button"
                  key={s.id}
                  id={`sr-${s.id}`}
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
            </div>
          )}
          {showEmpty && (
            <div className="results">
              <div className="empty">
                <span>명부에서 찾지 못했어요</span>
                <button type="button" className="b2" onClick={() => setAdding(true)}>
                  새 학생으로 추가
                </button>
              </div>
            </div>
          )}
          <p className="helper">
            <span><Kbd>↑↓</Kbd> 고르기</span>
            <span><Kbd>Enter</Kbd> 고르고 다음</span>
            <span><Kbd>Shift+Enter</Kbd> 여러 명 함께</span>
          </p>
        </>
      )}
      {adding && (
        <AddStudent
          query={q}
          onCancel={() => {
            setAdding(false);
            window.setTimeout(() => input.current?.focus(), 0);
          }}
          onAdded={(s) => pick(s, true)}
        />
      )}
    </StepFrame>
  );
}

/** ①-1 명부에 없으면 바로 추가한다 (FR-B06). 이름만 필수, 학년·반·번호·성별은 넣고 싶을 때만 (12-19 김지안) */
function AddStudent(props: { query: string; onCancel: () => void; onAdded: (s: Student) => void }) {
  const guess = seatGuess(props.query);
  const isName = !/\d/.test(props.query) && !/^[ㄱ-ㅎ]+$/.test(props.query.trim());
  const [name, setName] = useState(isName ? props.query.trim() : "");
  const [grade, setGrade] = useState(guess.grade ?? "");
  const [classNo, setClassNo] = useState(guess.class_no ?? "");
  const [number, setNumber] = useState(guess.number ?? "");
  const [sex, setSex] = useState<Sex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dupe, setDupe] = useState<Student | null>(null);
  const [busy, setBusy] = useState(false);

  const n = (v: string) => (v.trim() ? Number.parseInt(v, 10) : null);

  async function submit() {
    if (!name.trim()) {
      setError("이름을 넣어 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const s = await api.studentCreate({
        school_year: currentSchoolYear(),
        grade: n(grade),
        class_no: n(classNo),
        number: n(number),
        name,
        sex,
      });
      props.onAdded(s);
    } catch (e) {
      setBusy(false);
      if (isAppError(e) && e.code === "DUPLICATE_STUDENT") {
        const [s] = await api.studentsGet([e.student_id]).catch(() => [] as Student[]);
        setDupe(s ?? null);
        setError(
          grade && classNo && number
            ? `${grade}학년 ${classNo}반 ${number}번 학생이 이미 명부에 있어요.`
            : "같은 학생이 이미 명부에 있어요.",
        );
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

  return (
    <section className="addcard" aria-label="새 학생 추가" onKeyDown={onEnter}>
      <div className="ah">
        명부에 없는 학생 <span className="tagnew">새 학생</span>
      </div>
      <div className="ag">
        <label className="f" style={{ gridColumn: "span 2" }}>
          <span>이름</span>
          <input autoFocus value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="f" style={{ gridColumn: "span 2" }}>
          <span id="sex-l">성별 <em className="opt">선택</em></span>
          <div className="seg2" role="group" aria-labelledby="sex-l">
            <button type="button" aria-pressed={sex === "F"} onClick={() => setSex(sex === "F" ? null : "F")}>여</button>
            <button type="button" aria-pressed={sex === "M"} onClick={() => setSex(sex === "M" ? null : "M")}>남</button>
          </div>
        </div>
        <label className="f">
          <span>학년 <em className="opt">선택</em></span>
          <input inputMode="numeric" value={grade} maxLength={1} onChange={(e) => setGrade(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="f">
          <span>반 <em className="opt">선택</em></span>
          <input inputMode="numeric" value={classNo} maxLength={2} onChange={(e) => setClassNo(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="f">
          <span>번호 <em className="opt">선택</em></span>
          <input inputMode="numeric" value={number} maxLength={2} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ""))} />
        </label>
        <div className="f">
          <span>학년도</span>
          <input value={`${currentSchoolYear()}학년도`} readOnly tabIndex={-1} aria-readonly="true" />
        </div>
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
        <button type="button" className="b2" disabled={busy} onClick={() => void submit()} style={{ borderColor: "#5548A8", color: "#5548A8" }}>
          추가하고 다음 <Kbd>Enter</Kbd>
        </button>
      </div>
    </section>
  );
}
