import { useEffect, useMemo, useState } from "react";
import {
  api,
  currentSchoolYear,
  isAppError,
  statusLabel,
  type RosterRow,
  type Status,
  type Student,
  type YearCount,
} from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { CHEV_D, CHEV_R, EmptyCard, ICON_FIND, ICON_PEOPLE, Modal, SEARCH, SidePanel, type ShowToast, useEsc, useProgressive } from "../components/Ui";
import { Mark } from "./Logs";
import { md } from "../time";

/** 이름 첫 글자의 초성으로 묶는다 (가나다 묶음). 쌍자음은 홑자음 묶음에, 한글이 아니면 "기타" */
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const FOLD: Record<string, string> = { ㄲ: "ㄱ", ㄸ: "ㄷ", ㅃ: "ㅂ", ㅆ: "ㅅ", ㅉ: "ㅈ" };
export function initialGroup(name: string): string {
  const c = name.trim().charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) {
    const ch = CHO[Math.floor((c - 0xac00) / 588)];
    return FOLD[ch] ?? ch;
  }
  return "기타";
}

/** 이름·초성 (상담 기록 ①과 같은 규칙) */
export function matches(r: RosterRow, raw: string): boolean {
  const q = raw.replace(/\s+/g, "");
  if (!q) return true;
  if (/^[ㄱ-ㅎ]+$/.test(q)) return r.chosung.includes(q);
  return r.student.name.replace(/\s+/g, "").includes(q);
}

/**
 * UI-07 학생 명부 (사이드바, 12-19 김지안): 검색, 요약 줄(학년도·재학·전출/졸업·학생 추가),
 * 가나다 묶음 카드. 학생은 이름만 (12-19 김지안: 학년·반·번호 개념 없앰). 줄을 누르면 오른쪽 패널(정보·상담 건수·이력). 학생은 지우지 않고 전출·졸업으로만 처리.
 */
export function Students(props: { toast: ShowToast; onImport: () => void; onHistory: (studentId: number) => void }) {
  const [years, setYears] = useState<YearCount[] | null>(null);
  const [year, setYear] = useState(currentSchoolYear());
  const [inactive, setInactive] = useState(false);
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
  // 가나다순 (초성 묶음이 붙어 있도록 화면에서도 한 번 더 정렬)
  const shown = useMemo(
    () => (rows ?? []).filter((r) => matches(r, q)).sort((a, b) => a.student.name.localeCompare(b.student.name, "ko")),
    [rows, q],
  );
  const more = useProgressive(shown.length, shown);
  // 나눠 그려도 묶음 인원은 전체 기준. 명부는 이름순이라 같은 초성이 붙어 있다
  const perGroup = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of shown) {
      const k = initialGroup(r.student.name);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [shown]);
  const groups = useMemo(() => {
    const out: { key: string; rows: RosterRow[] }[] = [];
    for (const r of shown.slice(0, more.n)) {
      const key = initialGroup(r.student.name);
      const last = out[out.length - 1];
      if (last && last.key === key) last.rows.push(r);
      else out.push({ key, rows: [r] });
    }
    return out;
  }, [shown, more.n]);

  const open = rows?.find((r) => r.student.id === openId) ?? null;
  const noRoster = years !== null && years.length === 0;

  return (
    <>
      <h1 className="h1">학생 명부</h1>
      {noRoster ? (
        <EmptyCard icon={ICON_PEOPLE} title="아직 명부가 없어요" sub="나이스에서 받은 명부 엑셀을 가져오면 이름만 골라 등록해요">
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
            <label className={`finder solo ${q ? "wide" : ""}`}>
              <span className="fq">
                {SEARCH}
                <input
                  aria-label="학생 찾기"
                  placeholder="이름·초성"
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
              title={q.trim() ? "찾는 학생이 없어요" : inactive ? "전출·졸업한 학생이 없어요" : "재학 중인 학생이 없어요"}
              sub={q.trim() ? "이름이나 초성(ㄱㅁㅈ)으로 찾아 보세요" : undefined}
            />
          )}
          <div className="days">
            {groups.map((c) => (
              <section key={c.key} aria-label={`${c.key} 묶음`}>
                <div className="dayh">
                  <span className="t">{c.key}</span>
                  <span className="n">{perGroup.get(c.key) ?? c.rows.length}명</span>
                </div>
                <div className="day2">
                  {c.rows.map((r) => (
                    <button
                      key={r.student.id}
                      type="button"
                      className={`srow ${openId === r.student.id ? "sel" : ""} ${inactive ? "out" : ""}`}
                      onClick={() => setOpenId(r.student.id)}
                    >
                      <span className="nm">
                        <span>{/^[ㄱ-ㅎ]+$/.test(q.trim()) ? r.student.name : <Mark text={r.student.name} word={q.trim()} />}</span>
                        {r.student.status !== "enrolled" && <span className="tag">{statusLabel(r.student.status)}</span>}
                      </span>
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
            setQ("");
            setYear(s.school_year);
            setReload((n) => n + 1);
            props.toast({ title: `${s.name} 학생을 추가했어요`, ms: 3500 });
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

type Draft = { name: string; status: Status };
const toDraft = (s?: Student): Draft => ({ name: s?.name ?? "", status: s?.status ?? "enrolled" });
function check(d: Draft): string | null {
  if (!d.name.trim()) return "이름을 넣어 주세요.";
  return null;
}
/** 이름만 바꾼다. 예전 명부에서 들어온 학년·반·번호·성별 값은 보이지 않게 그대로 둔다 */
const toInput = (d: Draft, schoolYear: number, keep?: Student) => ({
  school_year: schoolYear,
  grade: keep?.grade ?? null,
  class_no: keep?.class_no ?? null,
  number: keep?.number ?? null,
  name: d.name.trim(),
  sex: keep?.sex ?? null,
});
const DUP_MSG = "같은 이름의 학생이 이미 있어요. 다른 학생이면 이름 뒤에 구분 글자를 붙여 주세요 (예: 김민준A).";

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
      let out = await api.studentUpdate(s.id, toInput(d, s.school_year, s));
      if (d.status !== s.status) out = await api.studentSetStatus(s.id, d.status);
      setBusy(false);
      setEdit(false);
      props.onSaved(out);
    } catch (e) {
      setBusy(false);
      setErr(isAppError(e) && e.code === "DUPLICATE_STUDENT" ? DUP_MSG : "저장하지 못했어요. 다시 해 주세요.");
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
            {`${s.school_year}학년도 · ${statusLabel(s.status)}`}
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
          <Seg
            label="상태"
            value={d.status}
            options={[["enrolled", "재학"], ["transferred", "전출"], ["graduated", "졸업"]]}
            onChange={(v) => v && setD({ ...d, status: v })}
          />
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
        setErr(DUP_MSG);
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
        <p className="helper">이름이 같은 학생이 있으면 알려 드려요. 동명이인은 김민준A처럼 구분 글자를 붙여 주세요.</p>
      </div>
    </Modal>
  );
}
