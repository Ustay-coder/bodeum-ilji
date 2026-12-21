import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, isAppError, seatShort, TRANSPORT_METHODS, type Student, type Transport, type TransportInput } from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { ConfirmDialog, EmptyCard, SidePanel, useEsc, type ShowToast } from "../components/Ui";
import { hm, md, pad } from "../time";
import { Count, enterRows, flashCells, foldAway, landRow, slideRows } from "./listMotion";

const PAGE = 10;

export const AMBULANCE = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#5548A8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 16V8a1 1 0 0 1 1-1h10v9M14 10h4l3 3.5V16h-7" />
    <circle cx="7" cy="17.5" r="1.8" />
    <circle cx="17" cy="17.5" r="1.8" />
    <path d="M8.5 9.5v4M6.5 11.5h4" />
  </svg>
);

/** "2-3", 다 없으면 "" */
const seatOf = (t: Pick<Transport, "grade" | "class_no">) => seatShort({ grade: t.grade, class_no: t.class_no, number: null });

/** input type=datetime-local 값 ↔ ms (PC 시간대) */
const toLocal = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : NaN;
};

/**
 * UI-13 응급환자 후송 기록 (PRD v0.5 FR-J03, 사이드바 약품 현황 아래).
 * 학생·증상·응급 처치·이송(병원·방법)·결과를 간단히 적는다. 목록은 최근 순, 결과가 비면 "결과 적기".
 * 추가는 상담 기록처럼 단계 화면(TransportFlow, 12-21 김지안). 고치기·결과 적기·지우기는 오른쪽 패널. 엑셀로 저장한다.
 */
export function Transports(props: { toast: ShowToast; /** 단계 화면에서 막 저장한 기록 (그 줄이 빛난다) */ landed?: number | null }) {
  const [list, setList] = useState<Transport[] | null>(null);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Transport | null>(null);
  const [n, setN] = useState(0);
  /** "결과 안 적음"만 보기 */
  const [todo, setTodo] = useState(false);
  const landing = useRef<number | null>(props.landed ?? null);
  /** 패널에서 고친 기록: 바뀐 칸만 빛난다 */
  const changed = useRef<{ id: number; cols: string[] } | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const drawn = useRef(false);
  const shownIds = useRef<number[]>([]);
  const lastPage = useRef(0);

  useEffect(() => {
    api
      .transportList()
      .then(setList)
      .catch(() => setError(true));
  }, [n]);

  const noResult = (list ?? []).filter((t) => !t.result.trim()).length;
  const shown = useMemo(() => (todo ? (list ?? []).filter((t) => !t.result.trim()) : (list ?? [])), [list, todo]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const rows = useMemo(() => shown.slice(cur * PAGE, cur * PAGE + PAGE), [shown, cur]);
  // 결과를 다 적으면 거르기를 푼다
  useEffect(() => {
    if (todo && list && noResult === 0) setTodo(false);
  }, [todo, list, noResult]);

  // 처음 그릴 때와 거르기를 바꿀 때는 새 줄이 위에서부터 차례로 떠오르고, 쪽을 넘기면 넘긴 쪽에서 미끄러져 들어온다
  useLayoutEffect(() => {
    const el = table.current;
    if (!el || !list) return;
    const ids = rows.map((t) => t.id);
    if (lastPage.current !== cur && drawn.current) slideRows(el.querySelectorAll<HTMLElement>(".mrow[data-id]"), cur > lastPage.current ? 24 : -24);
    else enterRows(el, drawn.current ? shownIds.current : [], ".mrow[data-id]");
    drawn.current = true;
    shownIds.current = ids;
    lastPage.current = cur;
  }, [rows, cur, list]);

  // 저장한 기록이 있는 쪽을 열고 그 줄이 내려앉으며 빛난다
  useEffect(() => {
    const id = landing.current;
    if (id === null || !list) return;
    const i = list.findIndex((t) => t.id === id);
    if (i >= 0 && Math.floor(i / PAGE) !== cur) return setPage(Math.floor(i / PAGE));
    landing.current = null;
    const el = table.current?.querySelector<HTMLElement>(`.mrow[data-id="${id}"]`);
    if (!el) return;
    const c = changed.current;
    changed.current = null;
    if (c && c.id === id) flashCells(c.cols.map((k) => el.querySelector<HTMLElement>(`.${k}`)).filter((x): x is HTMLElement => !!x));
    else landRow(el);
  }, [list, cur]);

  async function exportXlsx() {
    const path = await save({ defaultPath: "응급후송기록.xlsx", filters: [{ name: "엑셀", extensions: ["xlsx"] }] }).catch(() => null);
    if (!path) return;
    api
      .transportExport(path)
      .then((k) => props.toast({ title: `후송 기록 ${k}건을 엑셀로 저장했어요`, ms: 3000 }))
      .catch(() => props.toast({ title: "저장하지 못했어요", detail: "다른 곳을 골라 다시 저장해 주세요", ms: 4000 }));
  }

  const panelOpen = editing !== null;
  const closePanel = () => setEditing(null);

  if (error)
    return (
      <p className="alert" role="alert">
        후송 기록을 불러오지 못했어요.
      </p>
    );

  return (
    <>
      <h1 className="h1">응급 후송 기록</h1>
      {list === null ? null : list.length === 0 ? (
        <EmptyCard icon={AMBULANCE} title="아직 후송 기록이 없어요" sub="오른쪽 위 ‘새 후송 기록’에서 학생·증상·처치·이송 병원을 적고, 다녀온 뒤 결과를 더해 주세요" />
      ) : (
        <>
          <div className="msum">
            <span>
              후송{" "}
              <b>
                <Count n={list.length} />
              </b>
              건
            </span>
            {(noResult > 0 || todo) && (
              <>
                <span className="sep" aria-hidden="true">
                  ·
                </span>
                {/* 누르면 결과를 아직 안 적은 기록만. 다시 누르면 전체 (약품 현황 "유통기한 임박"과 같은 모양) */}
                <button
                  type="button"
                  className={`nearchip ${todo ? "on" : ""}`}
                  aria-pressed={todo}
                  onClick={() => {
                    setTodo((v) => !v);
                    setPage(0);
                  }}
                >
                  결과 안 적음{" "}
                  <b className="warn">
                    <Count n={noResult} />
                  </b>
                  {todo && <span aria-hidden="true"> ✕</span>}
                </button>
              </>
            )}
            <span className="msum-r">
              <button type="button" className="tlink plain" onClick={exportXlsx}>
                <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
                </svg>
                내보내기
              </button>
            </span>
          </div>
          <div className="mtable ttable" role="table" aria-label="응급 후송 기록" ref={table}>
            <div className="mrow mhead" role="row">
              <span role="columnheader" className="c-when">일시</span>
              <span role="columnheader" className="c-who">학생</span>
              <span role="columnheader" className="c-sym">증상</span>
              <span role="columnheader" className="c-go">이송</span>
              <span role="columnheader" className="c-res">결과</span>
              <span className="c-tool" />
            </div>
            {rows.map((t) => (
              <button
                key={t.id}
                type="button"
                role="row"
                data-id={t.id}
                className={`mrow ${editing?.id === t.id ? "sel" : ""}`}
                onClick={() => setEditing(t)}
                aria-label={`${t.student_name} 후송 기록 고치기`}
              >
                <span role="cell" className="c-when">
                  {md(t.occurred_at)} <span className="muted">{hm(t.occurred_at)}</span>
                </span>
                <span role="cell" className="c-who">
                  {t.student_name}
                  {seatOf(t) && <span className="muted"> {seatOf(t)}</span>}
                </span>
                <span role="cell" className="c-sym">{t.symptom}</span>
                <span role="cell" className="c-go">{[t.hospital, t.method].filter(Boolean).join(" · ")}</span>
                <span role="cell" className={`c-res ${t.result.trim() ? "" : "todo"}`}>{t.result.trim() || "결과 적기"}</span>
                <span className="c-tool" aria-hidden="true">
                  {PENCIL}
                </span>
              </button>
            ))}
            {shown.length > PAGE && (
              <nav className="pager" aria-label="쪽">
                <span className="muted small">
                  {shown.length}건 중 {cur * PAGE + 1}–{Math.min(shown.length, cur * PAGE + PAGE)}
                </span>
                <span className="pbtns">
                  <button type="button" disabled={cur === 0} onClick={() => setPage(cur - 1)}>
                    ‹ 이전
                  </button>
                  {Array.from({ length: pages }, (_, p) => (
                    <button key={p} type="button" aria-current={p === cur ? "page" : undefined} onClick={() => setPage(p)}>
                      {p + 1}
                    </button>
                  ))}
                  <button type="button" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>
                    다음 ›
                  </button>
                </span>
              </nav>
            )}
          </div>
        </>
      )}
      {panelOpen && (
        <TransportPanel
          key={editing?.id ?? "new"}
          item={editing}
          onClose={closePanel}
          onSaved={(t, created) => {
            landing.current = t.id;
            const old = editing;
            if (old && !created) {
              const cols: string[] = [];
              if (old.occurred_at !== t.occurred_at) cols.push("c-when");
              if (old.student_name !== t.student_name || old.grade !== t.grade || old.class_no !== t.class_no) cols.push("c-who");
              if (old.symptom !== t.symptom) cols.push("c-sym");
              if (old.hospital !== t.hospital || old.method !== t.method) cols.push("c-go");
              if (old.result !== t.result) cols.push("c-res");
              changed.current = { id: t.id, cols };
            }
            closePanel();
            setN((k) => k + 1);
            props.toast({
              title: created ? "후송 기록을 넣었어요" : editing && !editing.result.trim() && t.result.trim() ? "결과를 적었어요" : "후송 기록을 고쳤어요",
              detail: t.student_name,
              ms: 2500,
            });
          }}
          onDeleted={(t) => {
            closePanel();
            foldAway(table.current?.querySelector<HTMLElement>(`.mrow[data-id="${t.id}"]`), () => setN((k) => k + 1));
            props.toast({ title: "후송 기록을 지웠어요", ms: 2500 });
          }}
        />
      )}
    </>
  );
}

/** 오른쪽 위 "+ 새 후송 기록" (일지 목록 "+ 새 상담"과 같은 이름 틀) */
export function TransportAddButton(props: { onClick: () => void }) {
  return (
    <button type="button" className="bnew" onClick={props.onClick}>
      <span className="plus" aria-hidden="true">
        +
      </span>
      새 후송 기록
    </button>
  );
}

type Draft = Omit<TransportInput, "occurred_at"> & { when: string; picked: Student | null };
const toDraft = (t: Transport | null): Draft => ({
  when: toLocal(t?.occurred_at ?? Date.now()),
  picked: null,
  student_id: t?.student_id ?? null,
  student_name: t?.student_name ?? "",
  grade: t?.grade ?? null,
  class_no: t?.class_no ?? null,
  symptom: t?.symptom ?? "",
  first_aid: t?.first_aid ?? "",
  hospital: t?.hospital ?? "",
  method: t?.method ?? "",
  result: t?.result ?? "",
});

/** 후송 기록 고치기·결과 적기 패널 (520 폭, 칸을 위아래로). 묶음: 결과 → 후송(일시·학생·병원·방법) → 증상과 응급 처치. 아래 기록 지우기·취소·저장 */
function TransportPanel(props: {
  item: Transport | null;
  onClose: () => void;
  onSaved: (t: Transport, created: boolean) => void;
  onDeleted: (t: Transport) => void;
}) {
  const t = props.item;
  const [d, setD] = useState<Draft>(() => toDraft(t));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  async function saveIt() {
    if (busy) return;
    const at = fromLocal(d.when);
    if (!d.student_name.trim()) return setErr("학생을 고르거나 이름을 적어 주세요.");
    if (Number.isNaN(at)) return setErr("일시를 다시 확인해 주세요.");
    const input: TransportInput = {
      occurred_at: at,
      student_id: d.student_id,
      student_name: d.student_name,
      grade: d.student_id ? null : d.grade,
      class_no: d.student_id ? null : d.class_no,
      symptom: d.symptom,
      first_aid: d.first_aid,
      hospital: d.hospital,
      method: d.method,
      result: d.result,
    };
    setBusy(true);
    setErr(null);
    try {
      const out = t ? await api.transportUpdate(t.id, input) : await api.transportCreate(input);
      props.onSaved(out, !t);
    } catch (e) {
      setBusy(false);
      setErr(isAppError(e) && e.code === "VALIDATION" ? "적은 내용이 너무 길거나 맞지 않아요." : "저장하지 못했어요. 다시 해 주세요.");
    }
  }

  return (
    <SidePanel
      label={t ? "후송 기록 고치기" : "후송 기록 추가"}
      onClose={props.onClose}
      escActive={!confirm}
      foot={
        <>
          {t && (
            <button type="button" className="lnk danger" style={{ marginRight: "auto" }} onClick={() => setConfirm(true)}>
              기록 지우기
            </button>
          )}
          <button type="button" className="b2 sm" onClick={props.onClose}>
            취소
          </button>
          <button type="button" className="b1 sm" disabled={busy} onClick={() => void saveIt()}>
            저장 <Kbd light>Ctrl+Enter</Kbd>
          </button>
        </>
      }
    >
      {/* 머리: 누구의 어떤 후송인지. 패널 이름("후송 기록 고치기")은 되풀이하지 않는다 */}
      <div className="p-student">
        <div>
          <div className="p-name">
            {t ? t.student_name : "응급 후송 기록"}
            {t && seatOf(t) && <span className="p-seat">{seatOf(t)}</span>}
          </div>
          <div className="p-meta">
            {t ? `${md(t.occurred_at)} ${hm(t.occurred_at)} 후송 · 마지막 고침 ${md(t.updated_at)}` : "학생만 꼭 넣어 주세요. 결과는 다녀온 뒤 적어도 돼요"}
          </div>
        </div>
        <button type="button" className="xbtn" aria-label="닫기" onClick={props.onClose}>
          ✕
        </button>
      </div>
      <div
        className="p-form medform"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.ctrlKey) {
            e.preventDefault();
            void saveIt();
          }
        }}
      >
        {/* 이 패널을 여는 가장 큰 이유가 다녀온 뒤 결과 적기라 맨 위. 비어 있으면 바로 적을 수 있게 커서를 둔다 */}
        <label className={`sfield pres ${t && !t.result.trim() ? "todo" : ""}`}>
          <span className="sl">
            결과<em className="opt">다녀온 뒤</em>
          </span>
          <textarea
            className="in tarea"
            rows={3}
            maxLength={1000}
            autoFocus={!!t && !t.result.trim()}
            placeholder="진단, 귀가·복귀 여부, 보호자 연락 등"
            value={d.result}
            onChange={(e) => setD({ ...d, result: e.target.value })}
          />
        </label>
        <hr className="mdiv" />
        <h3 className="pgrp">후송</h3>
        <label className="sfield" style={{ width: 260 }}>
          <span className="sl">일시</span>
          <input className="in" type="datetime-local" value={d.when} onChange={(e) => setD({ ...d, when: e.target.value })} />
        </label>
        <StudentPick draft={d} onChange={(p) => setD({ ...d, ...p })} />
        <label className="sfield">
          <span className="sl">
            이송 병원<em className="opt">선택</em>
          </span>
          <input className="in" maxLength={50} placeholder="병원 이름" value={d.hospital} onChange={(e) => setD({ ...d, hospital: e.target.value })} />
        </label>
        <div className="sfield">
          <span className="sl">
            이송 방법<em className="opt">선택</em>
          </span>
          <span className="pillrow" role="radiogroup" aria-label="이송 방법">
            {TRANSPORT_METHODS.map((m) => (
              <button key={m} type="button" role="radio" className="pill2" aria-checked={d.method === m} onClick={() => setD({ ...d, method: d.method === m ? "" : m })}>
                {m}
              </button>
            ))}
          </span>
        </div>
        <hr className="mdiv" />
        <h3 className="pgrp">증상과 응급 처치</h3>
        <label className="sfield">
          <span className="sl">증상</span>
          <textarea className="in tarea" rows={2} maxLength={500} placeholder="어디가 어떻게 아팠는지" value={d.symptom} onChange={(e) => setD({ ...d, symptom: e.target.value })} />
        </label>
        <label className="sfield">
          <span className="sl">응급 처치</span>
          <textarea className="in tarea" rows={2} maxLength={500} placeholder="보건실에서 한 조치" value={d.first_aid} onChange={(e) => setD({ ...d, first_aid: e.target.value })} />
        </label>
        {err && (
          <p className="err2" role="alert">
            {err}
          </p>
        )}
      </div>
      {confirm && t && (
        <ConfirmDialog
          title="이 후송 기록을 지울까요?"
          confirm="지우기"
          danger
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setBusy(true);
            api
              .transportDelete(t.id)
              .then(() => props.onDeleted(t))
              .catch(() => {
                setBusy(false);
                setConfirm(false);
                setErr("지우지 못했어요. 다시 해 주세요.");
              });
          }}
        >
          <div className="dlg-sub">지우면 되돌릴 수 없어요. 상담 기록은 바뀌지 않아요.</div>
        </ConfirmDialog>
      )}
    </SidePanel>
  );
}

/** 학생 칸: 이름·초성·2-3-15로 명부에서 찾아 고르거나, 명부에 없으면 적은 이름을 그대로 쓴다 */
function StudentPick(props: { draft: Draft; onChange: (p: Partial<Draft>) => void }) {
  const d = props.draft;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Student[]>([]);
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEsc(() => setOpen(false), open);
  useEffect(() => {
    const t = q.trim();
    if (!t) return setHits([]);
    let live = true;
    const h = window.setTimeout(() => {
      api
        .studentSearch(t)
        .then((r) => live && setHits(r))
        .catch(() => undefined);
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(h);
    };
  }, [q]);
  useEffect(() => {
    if (!d.student_name) input.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (d.student_name && (d.student_id || !open))
    return (
      <div className="sfield">
        <span className="sl">학생</span>
        <span className="whochip">
          <b>{d.student_name}</b>
          <span className="muted">{seatOf(d) || (d.student_id ? "" : "명부에 없는 학생")}</span>
          <button
            type="button"
            className="lnk"
            onClick={() => {
              setQ(d.student_id ? "" : d.student_name);
              props.onChange({ student_id: null, student_name: "", grade: null, class_no: null });
              setOpen(true);
              window.setTimeout(() => input.current?.focus(), 0);
            }}
          >
            바꾸기
          </button>
        </span>
      </div>
    );

  const pick = (s: Student) => {
    props.onChange({ student_id: s.id, student_name: s.name, grade: s.grade, class_no: s.class_no });
    setOpen(false);
  };
  const typed = q.trim();
  return (
    <div className="sfield spick">
      <span className="sl">학생</span>
      <input
        ref={input}
        className="in"
        maxLength={30}
        placeholder="이름, 초성 또는 2-3-15"
        aria-label="학생 찾기"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.ctrlKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (hits[0]) pick(hits[0]);
            else if (typed) {
              props.onChange({ student_id: null, student_name: typed, grade: null, class_no: null });
              setOpen(false);
            }
          }
        }}
      />
      {open && typed && (
        <div className="pop menu spop" role="listbox" aria-label="찾은 학생">
          {hits.map((s) => (
            <button key={s.id} type="button" role="option" aria-selected={false} onClick={() => pick(s)}>
              <span>{s.name}</span>
              <span className="muted small">{seatShort(s)}</span>
            </button>
          ))}
          {!/^[\d\s\-./]+$/.test(typed) && (
            <button
              type="button"
              role="option"
              aria-selected={false}
              onClick={() => {
                props.onChange({ student_id: null, student_name: typed, grade: null, class_no: null });
                setOpen(false);
              }}
            >
              <span>‘{typed}’ 이름만 적기</span>
              <span className="muted small">명부에 없는 학생</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
