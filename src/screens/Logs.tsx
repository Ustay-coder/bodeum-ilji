import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, seatShort, type Filter, type Lookup, type RecordRow, type SearchResult } from "../api";
import { Kbd } from "../components/Brand";
import { ExportDialog } from "../components/ExportDialog";
import { RecordPanel } from "../components/RecordPanel";
import type { PrintJob } from "./Print";
import { ICON_XL } from "./RecImport";
import { Count, enterRows, foldAway, foldBack, placeEdge, pulseMarks } from "./listMotion";
import { CHEV_D, CHEV_R, EmptyCard, ICON_FIND, ICON_PEN, SEARCH, SLIDERS, type ShowToast, useEsc, useProgressive } from "../components/Ui";
import {
  WD,
  addDays,
  dayTitle,
  daysBetween,
  hm,
  isToday,
  monthRange,
  parseYmd,
  rangeLabel,
  rangeShort,
  schoolYearRange,
  startOfDay,
  termRange,
  todayRange,
  weekRange,
  ymd,
  type Range,
} from "../time";

export type Period = "today" | "week" | "month" | "range";
const PERIODS: [Period, string][] = [
  ["today", "오늘"],
  ["week", "이번 주"],
  ["month", "이번 달"],
  ["range", "기간 선택"],
];

/** 일지 목록 상태. 기록을 고치고 돌아와도 보던 조건이 그대로 있게 App이 들고 있다 */
export type LogsView = {
  period: Period;
  custom: Range;
  keyword: string;
  grades: number[];
  classes: number[];
  cats: number[];
  acts: number[];
};
export const initialLogsView = (): LogsView => ({
  period: "today",
  custom: { from: monthRange().from, to: addDays(Date.now(), 1) },
  keyword: "",
  grades: [],
  classes: [],
  cats: [],
  acts: [],
});

const rangeOf = (v: LogsView): Range =>
  v.period === "today" ? todayRange() : v.period === "week" ? weekRange() : v.period === "month" ? monthRange() : v.custom;
const periodLabel = (v: LogsView) =>
  v.period === "today" ? "오늘" : v.period === "week" ? "이번 주" : v.period === "month" ? "이번 달" : rangeLabel(v.custom);

/**
 * UI-05 일지 목록: 기간 탭 + 검색·필터 한 칸, 건수 요약 한 줄, 날짜별 카드.
 * 줄을 누르면 오른쪽에 기록 열기 (수정·삭제·학생 이력).
 */
export function Logs(props: {
  view: LogsView;
  setView: (f: (v: LogsView) => LogsView) => void;
  highlight: number[];
  open: { id: number; changed?: string[] } | null;
  setOpen: (o: { id: number; changed?: string[] } | null) => void;
  toast: ShowToast;
  onEdit: (id: number) => void;
  onHistory: (studentId: number) => void;
  onPrint: (job: PrintJob) => void;
  /** 상담 기록이 하나도 없으면 첫 빈 화면 (시안 LogFirstEmpty) */
  noRecords?: boolean;
  onNew?: () => void;
  onImportRecords?: () => void;
}) {
  const { view, setView } = props;
  const [exportOpen, setExportOpen] = useState(false);
  // 결과와 그 결과를 부른 조건. 조건이 그대로인데 결과가 바뀌면 지움·되돌림이다
  const [got, setGot] = useState<{ r: SearchResult; filter: Filter } | null>(null);
  const res = got?.r ?? null;
  const [error, setError] = useState(false);
  const [cats, setCats] = useState<Lookup[]>([]);
  const [acts, setActs] = useState<Lookup[]>([]);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [kw, setKw] = useState(view.keyword);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    Promise.all([api.lookupList("category"), api.lookupList("action")])
      .then(([c, a]) => {
        setCats(c);
        setActs(a);
      })
      .catch(() => undefined);
  }, []);

  // 검색어는 0.25초 쉬면 반영
  useEffect(() => {
    const t = window.setTimeout(() => setView((v) => (v.keyword === kw ? v : { ...v, keyword: kw })), 250);
    return () => window.clearTimeout(t);
  }, [kw, setView]);

  const range = rangeOf(view);
  const filter: Filter = useMemo(
    () => ({
      from: range.from,
      to: range.to,
      grades: view.grades,
      classes: view.classes,
      category_ids: view.cats,
      action_ids: view.acts,
      keyword: view.keyword.trim() || null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range.from, range.to, view.grades, view.classes, view.cats, view.acts, view.keyword],
  );

  useEffect(() => {
    let live = true;
    api
      .recordSearch(filter)
      .then((r) => {
        if (!live) return;
        setGot({ r, filter });
        setError(false);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [filter, reload]);

  const nFilters = view.grades.length + view.classes.length + view.cats.length + view.acts.length;
  const narrowed = nFilters > 0 || view.keyword.trim() !== "";
  const clearNarrow = () => {
    setKw("");
    setView((v) => ({ ...v, keyword: "", grades: [], classes: [], cats: [], acts: [] }));
  };

  const more = useProgressive(res?.items.length ?? 0, res);
  // 나눠 그려도 날짜별 건수는 전체 기준
  const perDay = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of res?.items ?? []) {
      const d = startOfDay(r.occurred_at);
      m.set(d, (m.get(d) ?? 0) + 1);
    }
    return m;
  }, [res]);
  const days = useMemo(() => {
    const out: { day: number; rows: RecordRow[] }[] = [];
    for (const r of (res?.items ?? []).slice(0, more.n)) {
      const d = startOfDay(r.occurred_at);
      const last = out[out.length - 1];
      if (last && last.day === d) last.rows.push(r);
      else out.push({ day: d, rows: [r] });
    }
    return out;
  }, [res, more.n]);

  const daysRef = useRef<HTMLDivElement>(null);
  const edgeRef = useRef<HTMLSpanElement>(null);
  /** 마지막에 연 줄. 패널을 닫아도 선이 흐리게 남는다 */
  const lastOpen = useRef<number | null>(null);
  /** 되돌리기로 돌아올 줄 */
  const restored = useRef<number | null>(null);
  /** 앞 결과의 기록 순서와 조건 */
  const shown = useRef<{ ids: number[]; filter: Filter } | null>(null);

  // 결과가 바뀌면: 조건이 바뀌었으면 자리가 바뀐 줄이 차례로 떠오르고 찾은 말이 한 번 빛난다. 지움·되돌림이면 그 줄만 (접힘은 지울 때)
  useLayoutEffect(() => {
    if (!got) return;
    const before = shown.current;
    shown.current = { ids: got.r.items.slice(0, 200).map((r) => r.id), filter: got.filter };
    const root = daysRef.current;
    if (!before || !root) return; // 처음 그릴 때는 그대로
    if (before.filter !== got.filter) {
      enterRows(root, before.ids);
      if (got.filter.keyword && got.filter.keyword !== before.filter.keyword) pulseMarks(root);
    } else if (restored.current !== null) {
      foldBack(root.querySelector<HTMLElement>(`.lr[data-id="${restored.current}"]`));
      restored.current = null;
    }
  }, [got]);

  useLayoutEffect(() => {
    if (props.open) lastOpen.current = props.open.id;
    const edge = edgeRef.current;
    if (!edge) return;
    const id = lastOpen.current;
    placeEdge(edge, id === null ? null : daysRef.current?.querySelector<HTMLElement>(`.lr[data-id="${id}"]`) ?? null, !!props.open);
  }, [props.open, got]);

  const onDeleted = useCallback(
    (r: RecordRow) => {
      lastOpen.current = null;
      props.setOpen(null);
      // 지운 줄이 제자리에서 접힌 뒤 다시 읽는다
      foldAway(daysRef.current?.querySelector<HTMLElement>(`.lr[data-id="${r.id}"]`), () => setReload((n) => n + 1));
      props.toast({
        title: `${r.student.name} 학생 기록을 휴지통으로 옮겼어요`,
        detail: "30일 동안은 설정 › 휴지통에서 되돌릴 수 있어요",
        ms: 6000,
        action: {
          label: "되돌리기",
          keys: "Ctrl+Z",
          onClick: () => {
            void api.recordRestore(r.id).then(() => {
              restored.current = r.id;
              setReload((n) => n + 1);
            });
          },
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.setOpen, props.toast],
  );

  /** 내보내기·인쇄에 넘길 지금 조건 */
  const job = (total: number): PrintJob => {
    const conds = condParts(view, cats, acts);
    const short = periodLabel(view);
    return {
      filter,
      range,
      periodShort: short,
      periodText: view.period === "range" ? short : `${short} (${rangeLabel(range)})`,
      conditions: conds.length ? conds.join(" · ") : null,
      total,
    };
  };

  const label = view.keyword.trim() ? `${periodLabel(view)} · ‘${view.keyword.trim()}’ 검색` : periodLabel(view);

  return (
    <>
      <h1 className="h1">일지 목록</h1>
      <div className="lbar">
        <div className="tabs2" role="tablist" aria-label="기간">
          {PERIODS.map(([p, name]) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={view.period === p}
              aria-haspopup={p === "range" ? "dialog" : undefined}
              aria-expanded={p === "range" ? rangeOpen : undefined}
              onClick={() => {
                if (p === "range") setRangeOpen((o) => !o);
                else {
                  setRangeOpen(false);
                  setView((v) => ({ ...v, period: p }));
                }
              }}
            >
              {p === "range" && view.period === "range" ? (
                <>
                  {rangeShort(view.custom)} <span className="chv">{CHEV_D}</span>
                </>
              ) : (
                name
              )}
            </button>
          ))}
        </div>
        <Finder
          value={kw}
          onChange={setKw}
          n={nFilters}
          filterOpen={filterOpen}
          onFilter={() => {
            setRangeOpen(false);
            setFilterOpen((o) => !o);
          }}
        />
        {rangeOpen && (
          <RangePopover
            value={view.custom}
            onClose={() => setRangeOpen(false)}
            onApply={(r) => {
              setRangeOpen(false);
              setView((v) => ({ ...v, period: "range", custom: r }));
            }}
          />
        )}
        {filterOpen && (
          <FilterPopover
            view={view}
            cats={cats}
            acts={acts}
            total={res?.total ?? 0}
            onChange={(p) => setView((v) => ({ ...v, ...p }))}
            onClose={() => setFilterOpen(false)}
          />
        )}
      </div>

      {error && (
        <p className="alert" role="alert">
          기록을 불러오지 못했어요. 앱을 다시 실행해 주세요.
        </p>
      )}

      {res && (
        <div className="sumline">
          <span>
            {label}
            {nFilters > 0 && ` · 필터 ${nFilters}개`}{" "}
            <b>
              <Count n={res.total} />건
            </b>
          </span>
          {res.by_category.length > 0 && <span className="bar" aria-hidden="true" />}
          <span className="cats">
            {res.by_category.map((c, i) => (
              <span key={c.id}>
                {i > 0 && <span className="sep"> · </span>}
                {c.name}{" "}
                <b className="n">
                  {/* 새로 생긴 분류는 0에서 (처음 그릴 때는 바로) */}
                  <Count n={c.count} from={shown.current ? 0 : c.count} />
                </b>
              </span>
            ))}
          </span>
          {res.total > 0 && (
            <button type="button" className="tbtn xbtn2" onClick={() => setExportOpen(true)}>
              {DOWNLOAD}
              내보내기
            </button>
          )}
        </div>
      )}

      {exportOpen && res && (
        <ExportDialog
          job={job(res.total)}
          toast={props.toast}
          onClose={() => setExportOpen(false)}
          onPrint={() => {
            setExportOpen(false);
            props.onPrint(job(res.total));
          }}
        />
      )}

      {res && res.items.length > 0 && (
        <div className="days" ref={daysRef}>
          <span className="seledge" ref={edgeRef} aria-hidden="true" />
          {days.map(({ day, rows }) => (
            <section key={day} aria-label={dayTitle(day)}>
              <div className="dayh">
                <span className="t">{dayTitle(day)}</span>
                {isToday(day) && <span className="today">오늘</span>}
                <span className="n">{perDay.get(day) ?? rows.length}건</span>
              </div>
              <div className="day2">
                {rows.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    data-id={r.id}
                    className={`lr ${props.highlight.includes(r.id) ? "new" : ""} ${props.open?.id === r.id ? "sel" : ""}`}
                    style={props.highlight.includes(r.id) ? ({ "--i": props.highlight.indexOf(r.id) } as React.CSSProperties) : undefined}
                    onClick={() => props.setOpen({ id: r.id })}
                  >
                    <span className="tm">{hm(r.occurred_at)}</span>
                    <span className="who">
                      <span className="st">{seatShort(r.student)}</span>
                      <span className="nm">{r.student.name}</span>
                    </span>
                    <span className="cat" title={r.categories.join(", ")}>
                      {r.categories[0] ?? ""}
                      {r.categories.length > 1 && <span className="more2"> 외 {r.categories.length - 1}</span>}
                    </span>
                    <span className="cc">
                      <Mark text={r.chief_complaint ?? ""} word={got?.filter.keyword ?? ""} />
                    </span>
                    <span className="act">
                      {r.actions.join(", ")}
                      {r.action_memo ? ` (${r.action_memo})` : ""}
                    </span>
                    {CHEV_R}
                  </button>
                ))}
              </div>
            </section>
          ))}
          {more.sentinel}
          {res.truncated && !more.sentinel && (
            <p className="muted small" style={{ textAlign: "center" }}>
              최근 {res.items.length.toLocaleString()}건까지만 보여요. 기간을 줄이거나 필터를 써 주세요.
            </p>
          )}
        </div>
      )}

      {res && res.items.length === 0 &&
        (props.noRecords && !narrowed ? (
          <EmptyCard className="rise" icon={ICON_XL} title="아직 상담 기록이 없어요" sub="첫 상담을 기록하거나, 엑셀로 쓰던 기록을 한꺼번에 가져올 수 있어요">
            <button type="button" className="b1 sm" onClick={props.onNew}>
              첫 상담 기록하기
            </button>
            <button type="button" className="b2 sm" onClick={props.onImportRecords}>
              엑셀로 쓰던 기록 가져오기
            </button>
          </EmptyCard>
        ) : narrowed ? (
          <EmptyCard className="rise" icon={ICON_FIND} title="조건에 맞는 기록이 없어요" sub={describe(view, cats, acts)}>
            <button type="button" className="b2 sm" onClick={clearNarrow}>
              {view.keyword.trim() && nFilters === 0 ? "검색 지우기" : "필터 끄기"}
            </button>
          </EmptyCard>
        ) : view.period === "today" ? (
          <EmptyCard
            className="rise"
            icon={ICON_PEN}
            title="오늘은 아직 기록이 없어요"
            sub={
              <>
                오른쪽 위 새 상담이나 <Kbd>Ctrl+N</Kbd> 으로 시작해요
              </>
            }
          />
        ) : (
          <EmptyCard className="rise" icon={ICON_PEN} title="이 기간에는 기록이 없어요" sub={periodLabel(view)} />
        ))}

      {props.open && (
        <RecordPanel
          id={props.open.id}
          changed={props.open.changed}
          onClose={() => props.setOpen(null)}
          onEdit={props.onEdit}
          onDeleted={onDeleted}
          onHistory={props.onHistory}
        />
      )}
    </>
  );
}

/** 켠 조건 설명: "2학년 · 감염병 · ‘두통’" */
function describe(v: LogsView, cats: Lookup[], acts: Lookup[]) {
  return `${[periodLabel(v), ...condParts(v, cats, acts)].join(" · ")} 조건으로 찾았어요`;
}

/** 기간 말고 켠 조건: 2학년 · 3반 · 감염병 · ‘두통’ */
function condParts(v: LogsView, cats: Lookup[], acts: Lookup[]) {
  const parts = [
    ...v.grades.map((g) => `${g}학년`),
    ...v.classes.map((c) => `${c}반`),
    ...cats.filter((c) => v.cats.includes(c.id)).map((c) => c.name),
    ...acts.filter((a) => v.acts.includes(a.id)).map((a) => a.name),
  ];
  if (v.keyword.trim()) parts.push(`‘${v.keyword.trim()}’`);
  return parts;
}

const DOWNLOAD = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4v11M7 10.5l5 5 5-5M5 20h14" />
  </svg>
);

/** 찾은 말 연보라 표시 */
export function Mark(props: { text: string; word: string }) {
  const { text, word } = props;
  const i = word ? text.indexOf(word) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{word}</mark>
      {text.slice(i + word.length)}
    </>
  );
}

/** 검색칸 + 필터 버튼 한 칸. 평소 200폭, 누르거나 글자가 있으면 400폭 */
function Finder(props: { value: string; onChange: (v: string) => void; n: number; filterOpen: boolean; onFilter: () => void }) {
  const [focus, setFocus] = useState(false);
  const wide = focus || props.value !== "";
  return (
    <div role="search" className={`finder ${wide ? "wide" : ""}`}>
      <label className="fq">
        {SEARCH}
        <input
          aria-label="학생 이름·주호소·상담 내용 검색"
          placeholder={wide ? "학생 이름·주호소·상담 내용" : "검색"}
          maxLength={50}
          value={props.value}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && props.value) {
              e.stopPropagation();
              props.onChange("");
            }
          }}
        />
        {props.value && (
          <button type="button" className="clr" aria-label="검색 지우기" onClick={() => props.onChange("")}>
            ✕
          </button>
        )}
      </label>
      <button
        type="button"
        className={`fbtn ${props.n || props.filterOpen ? "on" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={props.filterOpen}
        onClick={props.onFilter}
      >
        {SLIDERS}필터{props.n > 0 && <span className="badge">{props.n}</span>}
      </button>
    </div>
  );
}

function Chip(props: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" className="fchip" aria-pressed={props.on} onClick={props.onClick}>
      {props.children}
    </button>
  );
}
const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** 필터 창: 학년·반·분류·조치 칩. 누르는 즉시 목록에 반영 */
function FilterPopover(props: {
  view: LogsView;
  cats: Lookup[];
  acts: Lookup[];
  total: number;
  onChange: (p: Partial<LogsView>) => void;
  onClose: () => void;
}) {
  const { view } = props;
  useEsc(props.onClose);
  const sec = (label: string, chips: React.ReactNode, all?: () => void, allOn?: boolean) => (
    <div className="fsec">
      <span className="fl">{label}</span>
      <div className="fchips">
        {all && (
          <Chip on={!!allOn} onClick={all}>
            전체
          </Chip>
        )}
        {chips}
      </div>
    </div>
  );
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop filterpop" role="dialog" aria-label="필터">
        {sec(
          "학년",
          [1, 2, 3, 4, 5, 6].map((g) => (
            <Chip key={g} on={view.grades.includes(g)} onClick={() => props.onChange({ grades: toggle(view.grades, g) })}>
              {`${g}학년`}
            </Chip>
          )),
          () => props.onChange({ grades: [] }),
          view.grades.length === 0,
        )}
        {sec(
          "반",
          Array.from({ length: 12 }, (_, i) => i + 1).map((c) => (
            <Chip key={c} on={view.classes.includes(c)} onClick={() => props.onChange({ classes: toggle(view.classes, c) })}>
              {`${c}반`}
            </Chip>
          )),
          () => props.onChange({ classes: [] }),
          view.classes.length === 0,
        )}
        {sec(
          "분류",
          props.cats.map((c) => (
            <Chip key={c.id} on={view.cats.includes(c.id)} onClick={() => props.onChange({ cats: toggle(view.cats, c.id) })}>
              {c.name}
            </Chip>
          )),
        )}
        {sec(
          "조치",
          props.acts.map((a) => (
            <Chip key={a.id} on={view.acts.includes(a.id)} onClick={() => props.onChange({ acts: toggle(view.acts, a.id) })}>
              {a.name}
            </Chip>
          )),
        )}
        <div className="pop-foot">
          <button type="button" className="lnk mute" onClick={() => props.onChange({ grades: [], classes: [], cats: [], acts: [] })}>
            초기화
          </button>
          <button type="button" className="b1 sm" onClick={props.onClose}>
            결과 <Count n={props.total} />건 보기
          </button>
        </div>
      </div>
    </>
  );
}

/** 기간 선택: 자주 쓰는 기간 칩 + 시작·끝 칸 + 달력. 달력은 처음 누르면 시작, 다음에 누르면 끝 */
function RangePopover(props: { value: Range; onApply: (r: Range) => void; onClose: () => void }) {
  const [from, setFrom] = useState(props.value.from);
  const [to, setTo] = useState(addDays(props.value.to, -1)); // 끝 날짜(포함)
  const [picking, setPicking] = useState<"from" | "to">("from");
  const [month, setMonth] = useState(() => {
    const d = new Date(to);
    return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  });
  useEsc(props.onClose);
  const applyRef = useRef<() => void>(() => undefined);
  const valid = to >= from;
  applyRef.current = () => valid && props.onApply({ from, to: addDays(to, 1) });

  const quick = (r: Range) => {
    setFrom(r.from);
    setTo(addDays(r.to, -1));
    const d = new Date(r.from);
    setMonth(new Date(d.getFullYear(), d.getMonth(), 1).getTime());
  };
  const pick = (d: number) => {
    if (picking === "from" || d < from) {
      setFrom(d);
      if (to < d) setTo(d);
      setPicking("to");
    } else {
      setTo(d);
      setPicking("from");
    }
  };

  const m = new Date(month);
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const nDays = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first.getDay()).fill(null)];
  for (let i = 1; i <= nDays; i++) cells.push(new Date(m.getFullYear(), m.getMonth(), i).getTime());

  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div
        className="pop rangepop"
        role="dialog"
        aria-label="기간 선택"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "BUTTON") {
            e.preventDefault();
            applyRef.current();
          }
        }}
      >
        <div className="qchips">
          <button type="button" className="fchip" onClick={() => quick(monthRange(Date.now(), -1))}>지난 달</button>
          <button type="button" className="fchip" onClick={() => quick(termRange(1))}>1학기</button>
          <button type="button" className="fchip" onClick={() => quick(termRange(2))}>2학기</button>
          <button type="button" className="fchip" onClick={() => quick(schoolYearRange())}>올해 학년도</button>
        </div>
        <div className="rfields">
          <label className={picking === "from" ? "on" : ""}>
            <span>시작</span>
            <input
              type="date"
              value={ymd(from)}
              onFocus={() => setPicking("from")}
              onChange={(e) => {
                const v = parseYmd(e.target.value);
                if (v !== null) setFrom(v);
              }}
            />
          </label>
          <span className="tilde">~</span>
          <label className={picking === "to" ? "on" : ""}>
            <span>끝</span>
            <input
              type="date"
              value={ymd(to)}
              onFocus={() => setPicking("to")}
              onChange={(e) => {
                const v = parseYmd(e.target.value);
                if (v !== null) setTo(v);
              }}
            />
          </label>
        </div>
        <div className="cal">
          <div className="cal-head">
            <button type="button" aria-label="이전 달" onClick={() => setMonth(new Date(m.getFullYear(), m.getMonth() - 1, 1).getTime())}>
              ‹
            </button>
            <span>
              {m.getFullYear()}년 {m.getMonth() + 1}월
            </span>
            <button type="button" aria-label="다음 달" onClick={() => setMonth(new Date(m.getFullYear(), m.getMonth() + 1, 1).getTime())}>
              ›
            </button>
          </div>
          <div className="cal-grid">
            {WD.map((w, i) => (
              <span key={w} className={`wd ${i === 0 || i === 6 ? "we" : ""}`}>
                {w}
              </span>
            ))}
            {cells.map((d, i) => {
              if (d === null) return <span key={`e${i}`} />;
              const inr = d >= from && d <= to;
              const end = d === from || d === to;
              const wd = new Date(d).getDay();
              const cls = [
                "cd",
                inr ? "in" : "",
                end ? "end" : "",
                d === from ? "s" : "",
                d === to ? "e" : "",
                wd === 0 ? "w0" : "",
                wd === 6 ? "w6" : "",
              ].join(" ");
              return (
                <button key={d} type="button" className={cls} aria-pressed={end} onClick={() => pick(d)}>
                  <span>{new Date(d).getDate()}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="pop-foot">
          <span className="muted small">{valid ? `${daysBetween({ from, to: addDays(to, 1) })}일 동안` : "끝 날짜가 시작보다 빨라요"}</span>
          <button type="button" className="b1 sm" disabled={!valid} onClick={() => applyRef.current()}>
            적용 <Kbd light>Enter</Kbd>
          </button>
        </div>
      </div>
    </>
  );
}
