import { useEffect, useMemo, useState } from "react";
import {
  api,
  currentSchoolYear,
  isAppError,
  seatLabel,
  sexLabel,
  statusLabel,
  type RosterRow,
  type Sex,
  type Status,
  type Student,
  type YearCount,
} from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { CHEV_D, CHEV_R, EmptyCard, ICON_FIND, ICON_PEOPLE, Modal, SEARCH, SidePanel, type ShowToast, useEsc, useProgressive } from "../components/Ui";
import { Mark } from "./Logs";
import { md } from "../time";

const GRADES = ["전체", "1학년", "2학년", "3학년", "4학년", "5학년", "6학년"];
/** 학년이 빈 학생만 보는 탭 (그런 학생이 있을 때만 보임) */
const NO_GRADE = 7;

/** 이름·초성·"2-3-15"·"2315" (상담 기록 ①과 같은 규칙) */
export function matches(r: RosterRow, raw: string): boolean {
  const q = raw.replace(/\s+/g, "");
  if (!q) return true;
  const s = r.student;
  if (/^[ㄱ-ㅎ]+$/.test(q)) return r.chosung.includes(q);
  const parts = raw.trim().split(/[-\s.]+/).filter(Boolean);
  if (parts.every((p) => /^\d+$/.test(p))) {
    let g: number | undefined, c: number | undefined, n: number | undefined;
    if (parts.length >= 2) [g, c, n] = parts.map(Number);
    else {
      const d = parts[0];
      if (d.length === 1) g = +d;
      else if (d.length === 3) [g, c, n] = [+d[0], +d[1], +d[2]];
      else if (d.length === 4) [g, c, n] = [+d[0], +d[1], +d.slice(2)];
      else if (d.length === 5) [g, c, n] = [+d[0], +d.slice(1, 3), +d.slice(3)];
      else if (d.length === 2) [g, c] = [+d[0], +d[1]];
      else return false;
    }
    return (g === undefined || s.grade === g) && (c === undefined || s.class_no === c) && (n === undefined || s.number === n);
  }
  return s.name.replace(/\s+/g, "").includes(q);
}

/**
 * UI-07 학생 명부 (사이드바, 12-19 김지안): 학년 탭 + 검색, 요약 줄(학년도·재학·전출/졸업·학생 추가),
 * 반별 카드. 줄을 누르면 오른쪽 패널(정보·상담 건수·이력). 학생은 지우지 않고 전출·졸업으로만 처리.
 */
export function Students(props: { toast: ShowToast; onImport: () => void; onHistory: (studentId: number) => void }) {
  const [years, setYears] = useState<YearCount[] | null>(null);
  const [year, setYear] = useState(currentSchoolYear());
  const [inactive, setInactive] = useState(false);
  const [grade, setGrade] = useState(0);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<RosterRow[] | null>(null);
  const [error, setError] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [adding, setAdding] = useState(false);
  const [yearMenu, setYearMenu] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api
      .schoolYears()
      .then((ys) => {
        setYears(ys);
        // 이번 학년도 명부가 없으면 가장 최근 학년도
        setYear((y) => (ys.length && !ys.some((x) => x.school_year === y) ? ys[0].school_year : y));
      })
      .catch(() => setError(true));
  }, [reload]);

  useEffect(() => {
    let live = true;
    api
      .studentRoster(year, inactive)
      .then((r) => live && setRows(r))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [year, inactive, reload]);

  const yc = years?.find((y) => y.school_year === year);
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (r) =>
          (q.trim() ? true : grade === 0 || (grade === NO_GRADE ? r.student.grade === null : r.student.grade === grade)) &&
          matches(r, q),
      ),
    [rows, grade, q],
  );
  const hasNoGrade = useMemo(() => (rows ?? []).some((r) => r.student.grade === null), [rows]);
  const more = useProgressive(shown.length, shown);
  // 나눠 그려도 반 인원은 전체 기준
  const perClass = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of shown) {
      const k = `${r.student.grade ?? "x"}-${r.student.class_no ?? "x"}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [shown]);
  const classes = useMemo(() => {
    const out: { key: string; label: string; rows: RosterRow[] }[] = [];
    for (const r of shown.slice(0, more.n)) {
      const key = `${r.student.grade ?? "x"}-${r.student.class_no ?? "x"}`;
      const last = out[out.length - 1];
      if (last && last.key === key) last.rows.push(r);
      else out.push({ key, label: groupLabel(r.student), rows: [r] });
    }
    return out;
  }, [shown, more.n]);

  const open = rows?.find((r) => r.student.id === openId) ?? null;
  const noRoster = years !== null && years.length === 0;

  return (
    <>
      <h1 className="h1">학생 명부</h1>
      {noRoster ? (
        <EmptyCard icon={ICON_PEOPLE} title="아직 명부가 없어요" sub="나이스에서 받은 학생 명부 엑셀을 가져오면 학년·반별로 정리돼요">
          <button type="button" className="b1 sm" onClick={props.onImport}>
            엑셀 명부 가져오기
          </button>
          <button type="button" className="b2 sm" onClick={() => setAdding(true)}>
            한 명 추가
          </button>
        </EmptyCard>
      ) : (
        <>
          <div className="lbar">
            <div className="tabs2" role="tablist" aria-label="학년">
              {(hasNoGrade ? [...GRADES, "학년 없음"] : GRADES).map((g, i) => (
                <button key={g} type="button" role="tab" aria-selected={grade === i && !q.trim()} onClick={() => {
                  setGrade(i);
                  setQ("");
                }}>
                  {g}
                </button>
              ))}
            </div>
            <label className={`finder solo ${q ? "wide" : ""}`}>
              <span className="fq">
                {SEARCH}
                <input
                  aria-label="학생 찾기"
                  placeholder="이름·초성·2-3-15"
                  maxLength={30}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && q) {
                      e.stopPropagation();
                      setQ("");
                    }
                  }}
                />
                {q && (
                  <button type="button" className="clr" aria-label="검색 지우기" onClick={() => setQ("")}>
                    ✕
                  </button>
                )}
              </span>
            </label>
          </div>

          <div className="sumline">
            <span className="ysel">
              <button type="button" aria-haspopup="listbox" aria-expanded={yearMenu} onClick={() => setYearMenu((o) => !o)}>
                <b>{year}학년도</b> {CHEV_D}
              </button>
              {yearMenu && (
                <YearMenu
                  years={years ?? []}
                  value={year}
                  onPick={(y) => {
                    setYear(y);
                    setYearMenu(false);
                    setOpenId(null);
                  }}
                  onClose={() => setYearMenu(false)}
                />
              )}
            </span>
            <span className="bar" aria-hidden="true" />
            <span>
              {q.trim() ? `‘${q.trim()}’ 찾은 학생` : inactive ? "전출·졸업" : "재학"} <b>{shown.length}명</b>
            </span>
            <button type="button" className="lnk mute" onClick={() => {
              setInactive((v) => !v);
              setOpenId(null);
            }}>
              {inactive ? "재학생 보기" : `전출·졸업 ${yc?.inactive ?? 0}명 보기`}
            </button>
            <span className="addw">
              <button type="button" className={`tlink ${menu ? "on" : ""}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((o) => !o)}>
                <span aria-hidden="true">+</span> 학생 추가 {CHEV_D}
              </button>
              {menu && (
                <AddMenu
                  onClose={() => setMenu(false)}
                  onOne={() => {
                    setMenu(false);
                    setAdding(true);
                  }}
                  onImport={() => {
                    setMenu(false);
                    props.onImport();
                  }}
                />
              )}
            </span>
          </div>

          {error && (
            <p className="alert" role="alert">
              명부를 불러오지 못했어요.
            </p>
          )}
          {rows && shown.length === 0 && (
            <EmptyCard
              icon={ICON_FIND}
              title={q.trim() ? "찾는 학생이 없어요" : inactive ? "전출·졸업한 학생이 없어요" : "이 학년에는 학생이 없어요"}
              sub={q.trim() ? "이름, 초성, 2-3-15 처럼 찾아 보세요" : undefined}
            />
          )}
          <div className="days">
            {classes.map((c) => (
              <section key={c.key} aria-label={c.label}>
                <div className="dayh">
                  <span className="t">{c.label}</span>
                  <span className="n">{perClass.get(c.key) ?? c.rows.length}명</span>
                </div>
                <div className="day2">
                  {c.rows.map((r) => (
                    <button
                      key={r.student.id}
                      type="button"
                      className={`srow ${openId === r.student.id ? "sel" : ""} ${inactive ? "out" : ""}`}
                      onClick={() => setOpenId(r.student.id)}
                    >
                      <span className="no">{r.student.number != null ? `${r.student.number}번` : ""}</span>
                      <span className="nm">
                        <span>{/^[ㄱ-ㅎ]+$/.test(q.trim()) ? r.student.name : <Mark text={r.student.name} word={q.trim()} />}</span>
                        {r.student.status !== "enrolled" && <span className="tag">{statusLabel(r.student.status)}</span>}
                      </span>
                      <span className="sx">{sexLabel(r.student.sex)}</span>
                      <span className="cnt">
                        상담 {r.count ? <b>{r.count}건</b> : <span className="none">없음</span>}
                      </span>
                      <span className="last">{r.last_at ? `최근 ${md(r.last_at)}` : ""}</span>
                      {CHEV_R}
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {more.sentinel}
          </div>
        </>
      )}

      {open && (
        <StudentPanel
          row={open}
          onClose={() => setOpenId(null)}
          onHistory={() => props.onHistory(open.student.id)}
          onSaved={(s) => {
            setReload((n) => n + 1);
            if (s.status !== open.student.status) setOpenId(null);
            props.toast({ title: `${s.name} 학생 정보를 고쳤어요`, detail: s.status !== "enrolled" ? `${statusLabel(s.status)}으로 바꿨어요. 상담 기록은 그대로 있어요` : undefined, ms: 3500 });
          }}
        />
      )}
      {adding && (
        <AddOne
          year={year}
          onClose={() => setAdding(false)}
          onAdded={(s) => {
            setAdding(false);
            setInactive(false);
            setGrade(s.grade ?? NO_GRADE);
            setQ("");
            setYear(s.school_year);
            setReload((n) => n + 1);
            props.toast({ title: `${s.name} 학생을 추가했어요`, detail: seatLabel(s) || undefined, ms: 3500 });
          }}
          onOpenExisting={(id) => {
            setAdding(false);
            setInactive(false);
            setOpenId(id);
          }}
        />
      )}
    </>
  );
}

function YearMenu(props: { years: YearCount[]; value: number; onPick: (y: number) => void; onClose: () => void }) {
  useEsc(props.onClose);
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop menu yearmenu" role="listbox" aria-label="학년도">
        {props.years.map((y) => (
          <button key={y.school_year} type="button" role="option" aria-selected={y.school_year === props.value} onClick={() => props.onPick(y.school_year)}>
            <span>{y.school_year}학년도</span>
            <span className="muted small">{y.enrolled + y.inactive}명</span>
          </button>
        ))}
      </div>
    </>
  );
}

function AddMenu(props: { onOne: () => void; onImport: () => void; onClose: () => void }) {
  useEsc(props.onClose);
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop menu addmenu" role="menu">
        <button type="button" role="menuitem" autoFocus onClick={props.onOne}>
          <span>한 명 추가</span>
          <span className="muted small">전입생, 명부에 빠진 학생</span>
        </button>
        <button type="button" role="menuitem" onClick={props.onImport}>
          <span>엑셀 명부 가져오기</span>
          <span className="muted small">새 학년도 명부, 여러 명 한꺼번에</span>
        </button>
      </div>
    </>
  );
}

type Draft = { name: string; grade: string; class_no: string; number: string; sex: Sex | null; status: Status };
const toDraft = (s?: Student): Draft => ({
  name: s?.name ?? "",
  grade: s?.grade != null ? String(s.grade) : "",
  class_no: s?.class_no != null ? String(s.class_no) : "",
  number: s?.number != null ? String(s.number) : "",
  sex: s?.sex ?? null,
  status: s?.status ?? "enrolled",
});
/** 이름만 필수. 학년·반·번호는 비워도 되고, 넣으면 범위를 본다 (12-19 김지안) */
function check(d: Draft): string | null {
  const n = (v: string, lo: number, hi: number) => !v || (/^\d+$/.test(v) && +v >= lo && +v <= hi);
  if (!d.name.trim()) return "이름을 넣어 주세요.";
  if (!n(d.grade, 1, 6)) return "학년은 1~6 사이로 넣어 주세요.";
  if (!n(d.class_no, 1, 30)) return "반은 1~30 사이로 넣어 주세요.";
  if (!n(d.number, 1, 99)) return "번호는 1~99 사이로 넣어 주세요.";
  return null;
}
const numOrNull = (v: string) => (v.trim() ? +v : null);
const toInput = (d: Draft, schoolYear: number) => ({
  school_year: schoolYear,
  grade: numOrNull(d.grade),
  class_no: numOrNull(d.class_no),
  number: numOrNull(d.number),
  name: d.name.trim(),
  sex: d.sex,
});
/** 명부 반 묶음 이름: "2학년 3반", 빈 칸은 빼고, 모두 비면 "학년·반 없음" */
function groupLabel(s: Student): string {
  return [s.grade != null && `${s.grade}학년`, s.class_no != null && `${s.class_no}반`].filter(Boolean).join(" ") || "학년·반 없음";
}

function Seg<T extends string>(props: {
  label: string;
  value: T | null;
  options: [T, string][];
  onChange: (v: T | null) => void;
  /** 고른 것을 다시 누르면 비운다 (선택 항목) */
  clearable?: boolean;
}) {
  return (
    <div className="sfield">
      <span className="sl">
        {props.label}
        {props.clearable && <em className="opt">선택</em>}
      </span>
      <span className="seg4" role="radiogroup" aria-label={props.label}>
        {props.options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={props.value === v}
            onClick={() => props.onChange(props.clearable && props.value === v ? null : v)}
          >
            {l}
          </button>
        ))}
      </span>
    </div>
  );
}
function Field(props: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; num?: boolean; max?: number; opt?: boolean }) {
  return (
    <label className="sfield">
      <span className="sl">
        {props.label}
        {props.opt && <em className="opt">선택</em>}
      </span>
      <input
        autoFocus={props.autoFocus}
        inputMode={props.num ? "numeric" : undefined}
        maxLength={props.max ?? (props.num ? 2 : 30)}
        value={props.value}
        onChange={(e) => props.onChange(props.num ? e.target.value.replace(/\D/g, "") : e.target.value)}
      />
    </label>
  );
}

/** 학생 열기·고치기 패널 */
function StudentPanel(props: { row: RosterRow; onClose: () => void; onHistory: () => void; onSaved: (s: Student) => void }) {
  const s = props.row.student;
  const [edit, setEdit] = useState(false);
  const [d, setD] = useState<Draft>(toDraft(s));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEdit(false);
    setD(toDraft(s));
    setErr(null);
  }, [s]);

  async function save() {
    const bad = check(d);
    if (bad) {
      setErr(bad);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      let out = await api.studentUpdate(s.id, toInput(d, s.school_year));
      if (d.status !== s.status) out = await api.studentSetStatus(s.id, d.status);
      setBusy(false);
      setEdit(false);
      props.onSaved(out);
    } catch (e) {
      setBusy(false);
      setErr(isAppError(e) && e.code === "DUPLICATE_STUDENT" ? "같은 학생이 이미 있어요." : "저장하지 못했어요. 다시 해 주세요.");
    }
  }

  const info = (label: string, v: string) => (
    <div className="drow">
      <span className="dl">{label}</span>
      <span className={`dv ${v ? "" : "none"}`}>{v || "비어 있음"}</span>
    </div>
  );

  return (
    <SidePanel
      label="학생"
      onClose={edit ? () => setEdit(false) : props.onClose}
      foot={
        edit ? (
          <>
            <button type="button" className="lnk mute" onClick={() => setEdit(false)}>
              취소
            </button>
            <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {err && <span className="err2" role="alert">{err}</span>}
              <button type="button" className="b1 sm" disabled={busy} onClick={() => void save()}>
                저장 <Kbd light>Ctrl+Enter</Kbd>
              </button>
            </span>
          </>
        ) : undefined
      }
    >
      <div className="p-student">
        <div>
          <div className="p-name">{s.name}</div>
          <div className="p-meta">
            {[`${s.school_year}학년도 ${seatLabel(s)}`.trim(), sexLabel(s.sex), statusLabel(s.status)].filter(Boolean).join(" · ")}
          </div>
        </div>
        <button type="button" className="xbtn" aria-label="닫기" onClick={props.onClose}>
          ✕
        </button>
      </div>
      {!edit ? (
        <>
          <div className="p-record">
            <div className="p-rhead">
              <span className="p-stamp">학생 정보</span>
              <button type="button" className="tbtn" onClick={() => setEdit(true)}>
                {PENCIL}고치기
              </button>
            </div>
            {info("이름", s.name)}
            {info("학년·반", seatLabel(s))}
            {info("성별", sexLabel(s.sex))}
            {info("상태", statusLabel(s.status))}
          </div>
          <div className="p-hist">
            <span>
              <span className="a">상담 {props.row.count}건</span>
              <span className="b">
                {props.row.last_at ? `최근 ${md(props.row.last_at)}${props.row.last_complaint ? ` · ${props.row.last_complaint}` : ""}` : "아직 상담 기록이 없어요"}
              </span>
            </span>
            <button type="button" className="lnk" onClick={props.onHistory}>
              상담 이력 보기 →
            </button>
          </div>
        </>
      ) : (
        <div
          className="p-form"
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.ctrlKey) {
              e.preventDefault();
              void save();
            }
          }}
        >
          <Field label="이름" value={d.name} autoFocus onChange={(v) => setD({ ...d, name: v })} />
          <div className="row3">
            <Field label="학년" opt num value={d.grade} onChange={(v) => setD({ ...d, grade: v })} max={1} />
            <Field label="반" opt num value={d.class_no} onChange={(v) => setD({ ...d, class_no: v })} />
            <Field label="번호" opt num value={d.number} onChange={(v) => setD({ ...d, number: v })} />
          </div>
          <div className="row2">
            <Seg label="성별" clearable value={d.sex} options={[["F", "여"], ["M", "남"]]} onChange={(v) => setD({ ...d, sex: v })} />
            <Seg
              label="상태"
              value={d.status}
              options={[["enrolled", "재학"], ["transferred", "전출"], ["graduated", "졸업"]]}
              onChange={(v) => v && setD({ ...d, status: v })}
            />
          </div>
          <p className="helper">전출·졸업으로 바꾸면 검색에 나오지 않지만, 상담 기록은 그대로 남아요.</p>
        </div>
      )}
    </SidePanel>
  );
}

/** 한 명 추가 창 (FR-B02) */
function AddOne(props: { year: number; onClose: () => void; onAdded: (s: Student) => void; onOpenExisting: (id: number) => void }) {
  const [d, setD] = useState<Draft>(toDraft());
  const [err, setErr] = useState<string | null>(null);
  const [dup, setDup] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  async function add() {
    const bad = check(d);
    if (bad) {
      setErr(bad);
      return;
    }
    setBusy(true);
    setErr(null);
    setDup(null);
    try {
      const s = await api.studentCreate(toInput(d, props.year));
      props.onAdded(s);
    } catch (e) {
      setBusy(false);
      if (isAppError(e) && e.code === "DUPLICATE_STUDENT") {
        setErr(d.grade && d.class_no && d.number ? `${d.grade}학년 ${d.class_no}반 ${d.number}번 학생이 이미 있어요.` : "같은 학생이 이미 있어요.");
        setDup(e.student_id);
      } else setErr("추가하지 못했어요. 다시 해 주세요.");
    }
  }

  return (
    <Modal
      title={
        <span>
          한 명 추가 <span className="muted small" style={{ marginLeft: 8 }}>{props.year}학년도</span>
        </span>
      }
      onClose={props.onClose}
      foot={
        <>
          <span className="err2" role="alert">
            {err}
            {dup !== null && (
              <button type="button" className="lnk" style={{ marginLeft: 8 }} onClick={() => props.onOpenExisting(dup)}>
                그 학생 보기
              </button>
            )}
          </span>
          <span style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <button type="button" className="lnk mute" onClick={props.onClose}>
              취소
            </button>
            <button type="button" className="b1 sm" disabled={busy} onClick={() => void add()}>
              추가 <Kbd light>Enter</Kbd>
            </button>
          </span>
        </>
      }
    >
      <div
        className="p-form"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && (e.target as HTMLElement).tagName === "INPUT") {
            e.preventDefault();
            void add();
          }
        }}
      >
        <Field label="이름" value={d.name} autoFocus onChange={(v) => setD({ ...d, name: v })} />
        <div className="row4">
          <Field label="학년" opt num value={d.grade} onChange={(v) => setD({ ...d, grade: v })} max={1} />
          <Field label="반" opt num value={d.class_no} onChange={(v) => setD({ ...d, class_no: v })} />
          <Field label="번호" opt num value={d.number} onChange={(v) => setD({ ...d, number: v })} />
          <Seg label="성별" clearable value={d.sex} options={[["F", "여"], ["M", "남"]]} onChange={(v) => setD({ ...d, sex: v })} />
        </div>
        <p className="helper">같은 학년·반·번호 학생이 있으면 알려 드려요.</p>
      </div>
    </Modal>
  );
}
