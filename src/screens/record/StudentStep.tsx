import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, currentSchoolYear, isAppError, type Draft, type Student } from "../../api";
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

/** 새 학생 이름으로 쓸 수 있는 검색어인지 (초성만·숫자만은 아님) */
function nameLike(q: string): boolean {
  const t = q.trim();
  return t.length > 0 && t.length <= 30 && !/^[ㄱ-ㅎ\s]+$/.test(t) && !/^[\d\s\-./]+$/.test(t);
}

/** ① 누구와 상담했나요? 이름·초성으로 찾는다. 명부에 없으면 그 이름으로 바로 추가 (FR-G02, G04, B06).
 * Enter 고르고 다음, Shift+Enter 여러 명 함께 */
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
  const [addError, setAddError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
    setAddError(null);
    if (advance) props.onNext();
    else input.current?.focus();
  }

  /** 검색어 그대로 새 학생으로 추가하고 고른다 (이름만, 12-19 김지안) */
  async function addNew(advance: boolean) {
    const name = q.trim();
    if (!nameLike(name) || busy) return;
    setBusy(true);
    setAddError(null);
    try {
      const s = await api.studentCreate({ school_year: currentSchoolYear(), grade: null, class_no: null, number: null, name, sex: null });
      pick(s, advance);
    } catch (e) {
      if (isAppError(e) && e.code === "DUPLICATE_STUDENT") {
        // 전출·졸업한 같은 이름 학생 등: 그 학생으로 기록
        const [s] = await api.studentsGet([e.student_id]).catch(() => [] as Student[]);
        if (s) pick(s, advance);
        else setAddError("추가하지 못했어요. 다시 시도해 주세요.");
      } else setAddError("추가하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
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
      else if (q.trim() && canAdd && active === list.length) void addNew(!e.shiftKey);
      else if (!q.trim() && e.shiftKey && list[active]) pick(list[active], false);
      else if (!q.trim() && form.students.length > 0) props.onNext();
      else if (!q.trim() && list[active]) pick(list[active], true);
    } else if (e.key === "Backspace" && !q && form.students.length > 0) {
      patch({ students: form.students.slice(0, -1) });
    }
  }

  const list = hits ?? [];
  // 같은 이름이 결과에 없으면 맨 아래에 "새 학생으로 추가" 줄
  const canAdd = hits !== null && nameLike(q) && !list.some((s) => s.name === q.trim());
  const showEmpty = q.trim() !== "" && hits !== null && list.length === 0 && !canAdd;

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
      <label className="search">
        {SEARCH_ICON}
        <input
          ref={input}
          autoFocus
          value={q}
          maxLength={30}
          onChange={(e) => {
            setQ(e.target.value);
            setAddError(null);
          }}
          onKeyDown={onKey}
          placeholder={form.students.length ? "함께 상담한 학생 더 찾기" : "이름 또는 초성(ㄱㅎㄴ)"}
          aria-label="학생 찾기"
          role="combobox"
          aria-expanded={list.length > 0 || canAdd}
          aria-controls="student-results"
          aria-activedescendant={list[active] ? `sr-${list[active].id}` : canAdd && active === list.length ? "sr-new" : undefined}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      {(list.length > 0 || canAdd) && (
        <div className="results" id="student-results" role="listbox" aria-label="찾은 학생">
          {list.length > 0 && <div className="rh">{q.trim() ? `찾은 학생 ${list.length}명` : "최근 상담한 학생"}</div>}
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
              onClick={(e) => void addNew(!e.shiftKey)}
              disabled={busy}
            >
              <span className="plus" aria-hidden="true">+</span>
              <span className="nm">
                <b>{q.trim()}</b> 새 학생으로 추가
              </span>
              {active === list.length && <Kbd>Enter</Kbd>}
            </button>
          )}
        </div>
      )}
      {showEmpty && (
        <div className="results">
          <div className="empty">
            <span>명부에서 찾지 못했어요. 새 학생은 이름을 그대로 적어 주세요</span>
          </div>
        </div>
      )}
      {addError && (
        <p className="err2" role="alert" style={{ marginTop: 12 }}>
          {addError}
        </p>
      )}
      <p className="helper">
        <span><Kbd>↑↓</Kbd> 고르기</span>
        <span><Kbd>Enter</Kbd> 고르고 다음</span>
        <span><Kbd>Shift+Enter</Kbd> 여러 명 함께</span>
      </p>
    </StepFrame>
  );
}
