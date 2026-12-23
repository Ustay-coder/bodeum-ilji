import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, daysLeft, expiringSoon, isAppError, ymd, type Medicine, type MedicineInput } from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { ConfirmDialog, EmptyCard, SEARCH, SidePanel, useEsc, type ShowToast } from "../components/Ui";
import { md } from "../time";
import { Mark } from "../components/Mark";
import { Count, enterRows, fillGauges, flashCells, foldAway, landRow, pulseMarks, slideRows } from "./listMotion";
import { reducedMotion } from "./onboarding/motion";

const PAGE = 10;
const ROW = ".mrow[data-id]";
/** 고친 칸을 찾는 자리 */
const CELL: Record<keyof MedicineInput, string> = { name: ".c-name", unit: ".c-unit", purchased: ".c-num.sub", on_hand: ".c-num.have", memo: ".c-memo", expires_on: ".c-exp" };

/** 다시 읽은 목록에서 보여 주고 빛낼 줄: 저장한 약품 하나(changed는 고친 칸, 새로 넣었으면 null) 또는 엑셀로 가져온 약품들 */
type Landing = { ids: number[]; changed: (keyof MedicineInput)[] | null };

export const PILL_ICON = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#5548A8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="3" width="14" height="5" rx="1.5" />
    <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    <path d="M12 11.5v5M9.5 14h5" />
  </svg>
);
/** 약품 정보 찾기 돋보기 (v0.5 FR-J02-1) */
const LOUPE = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5" />
  </svg>
);

/** 유통기한 칸: "2027.03.31" 아래 남은 날. 알림 기간 안이면 주황 "D-12", 지났으면 빨강 "기한 지남" */
function Expiry(props: { value: string | null; days: number }) {
  if (!props.value) return <span className="muted">-</span>;
  const d = daysLeft(props.value) ?? 0;
  const tone = d < 0 ? "over" : d <= Math.max(props.days, 0) ? "soon" : "";
  return (
    <>
      <span className="ed">{props.value.replace(/-/g, ".")}</span>
      {tone && <span className={`dday ${tone}`}>{d < 0 ? "기한 지남" : d === 0 ? "오늘까지" : `D-${d}`}</span>}
    </>
  );
}

/** 약품 정보 사이트에서 찾기. 줄 고치기와 겹치지 않게 누름을 줄로 넘기지 않는다 */
/**
 * 약품 정보 찾기 (FR-J02-1). 12-21 김지안 "돋보기만 있으면 찾기 어렵다": 아이콘 + 글자 "정보 ↗"로 늘 보이게 하고,
 * 고치기 패널에는 "드럭인포에서 약품 정보 보기 ↗" 버튼으로 크게. 누르면 PC 기본 브라우저가 열린다.
 */
export function DrugLookup(props: { name: string; site: string; onFail: () => void; wide?: boolean }) {
  return (
    <button
      type="button"
      className={props.wide ? "loupe wide" : "loupe"}
      title={`${props.site}에서 ${props.name} 찾기 (브라우저가 열려요)`}
      aria-label={`${props.name} 약품 정보 찾기 (${props.site}, 브라우저가 열려요)`}
      onClick={(e) => {
        e.stopPropagation();
        // 눌렀다는 것이 바로 보이게: 돋보기가 한 번 커졌다 돌아오며 보라로 물든다 (브라우저는 따로 뜬다)
        if (!reducedMotion())
          e.currentTarget.animate(
            [{ transform: "none" }, { transform: "scale(1.25) rotate(-8deg)", color: "#5548A8", offset: 0.4 }, { transform: "none" }],
            { duration: 360, easing: "cubic-bezier(.3,.7,.2,1)" },
          );
        api.drugInfoOpen(props.name).catch(props.onFail);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {LOUPE}
      <span>{props.wide ? `${props.site}에서 약품 정보 보기` : "정보"}</span>
      <span className="ext" aria-hidden="true">
        ↗
      </span>
    </button>
  );
}

const DOWNLOAD = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </svg>
);

/**
 * UI-10 약품 현황 (FR-H, 시안 Medicines·MedicineEdit): 약품명·단위·구입 수량·보유 수량·비고.
 * 10가지씩 쪽 넘기기, 검색, 엑셀로 내보내기. 줄을 누르면 오른쪽 패널에서 고친다 (12-19 김지안: 안 A).
 * 약품 추가는 오른쪽 위 "+ 약품 추가 ▾" (한 가지 추가 / 엑셀로 가져오기). 상담 기록의 조치와는 잇지 않는다.
 */
export function Medicines(props: {
  toast: ShowToast;
  reload: number;
  /** 오른쪽 위 메뉴의 "한 가지 추가" */
  adding: boolean;
  onAddingDone: () => void;
  /** 엑셀로 막 가져왔으면 그 결과. 처음 그릴 때 가져온 줄을 빛낸다 */
  imported?: { created: number; updated: number } | null;
  /** 유통기한 알림 기간(30·7·0일)과 약품 정보 사이트 이름 */
  expiryDays: number;
  siteName: string;
  /** 알림 줄에서 들어오면 유통기한이 가까운 약품만 */
  soonOnly?: boolean;
  /** 목록을 다시 읽을 때마다 (사이드바 유통기한 개수) */
  onListed?: (list: Medicine[]) => void;
}) {
  const [list, setList] = useState<Medicine[] | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Medicine | null>(null);
  const [n, setN] = useState(0);
  /** 요약 줄 보기 묶음: 전체 · 다 쓴 약품 · 유통기한 임박 (12-21 김지안 "따로따로 노는 느낌" → 한 묶음 탭) */
  const [view, setView] = useState<"all" | "out" | "soon">(props.soonOnly ? "soon" : "all");
  const soon = view === "soon";
  const [findOpen, setFindOpen] = useState(false);
  const findIn = useRef<HTMLInputElement>(null);
  const today = ymd();

  useEffect(() => {
    api
      .medicineList()
      .then((l) => {
        setList(l);
        props.onListed?.(l);
      })
      .catch(() => setError(true));
  }, [props.reload, n]);

  const shown = useMemo(() => {
    const t = q.replace(/\s+/g, "");
    return (list ?? [])
      .filter((m) => !t || `${m.name}${m.memo}`.replace(/\s+/g, "").includes(t))
      .filter((m) => !soon || expiringSoon(m, props.expiryDays, today))
      .filter((m) => view !== "out" || m.on_hand === 0)
      .sort((a, b) => (soon ? (a.expires_on ?? "").localeCompare(b.expires_on ?? "") : 0));
  }, [list, q, soon, view, props.expiryDays, today]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const rows = shown.slice(cur * PAGE, cur * PAGE + PAGE);
  const out = (list ?? []).filter((m) => m.on_hand === 0).length;
  const near = (list ?? []).filter((m) => expiringSoon(m, props.expiryDays, today)).length;
  const last = (list ?? []).reduce((a, m) => Math.max(a, m.updated_at), 0);
  const word = q.trim();

  const table = useRef<HTMLDivElement>(null);
  const landing = useRef<Landing | null>(null);
  /** 앞에 그린 목록·줄 순서·검색어·쪽 */
  const drawn = useRef<{ list: Medicine[]; ids: number[]; q: string; cur: number } | null>(null);
  const pulse = useRef(0);
  useEffect(() => () => window.clearTimeout(pulse.current), []);

  // 그린 뒤 그리기 전에: 결과는 이미 바뀌었고 움직임만 얹는다. 보이는 10줄만 본다
  useLayoutEffect(() => {
    const root = table.current;
    if (!list || !root) return;
    const before = drawn.current;
    if (!before && props.imported && props.imported.created + props.imported.updated > 0) {
      // 엑셀로 가져온 약품은 한 번에 같은 시각으로 들어간다 (medicines.rs commit)
      landing.current = { ids: list.filter((m) => m.updated_at === last).map((m) => m.id), changed: null };
    }
    const k = before?.list === list ? null : landing.current;
    const ids = new Set(k?.ids);
    if (k) {
      // 그 약품이 다른 쪽에 있으면 그 쪽을 연다 (그리기 전에 다시 그림)
      const i = shown.findIndex((m) => ids.has(m.id));
      if (i >= 0 && Math.floor(i / PAGE) !== cur) return setPage(Math.floor(i / PAGE));
      landing.current = null;
    }
    const qk = `${q}\u0000${view}`;
    drawn.current = { list, ids: rows.map((m) => m.id), q: qk, cur };
    const all = [...root.querySelectorAll<HTMLElement>(ROW)];
    const mine = all.filter((el) => ids.has(Number(el.dataset.id)));
    const paged = !before || (before.q === qk && before.cur !== cur);
    if (before && before.q !== qk) {
      // 검색 결과: 자리가 바뀐 줄이 차례로 떠오르고, 0.25초 쉬면 찾은 말이 한 번 빛난다
      enterRows(root, before.ids, ROW);
      window.clearTimeout(pulse.current);
      if (word) pulse.current = window.setTimeout(() => table.current && pulseMarks(table.current), 250);
    } else if (paged) {
      // 처음 그릴 때·쪽을 넘길 때: 재고 막대가 0에서 차고, 넘긴 쪽이면 줄이 그쪽에서 들어온다
      if (before) slideRows(all.filter((el) => !mine.includes(el)), cur > before.cur ? 24 : -24);
      fillGauges(root.querySelectorAll<HTMLElement>(".gauge i"));
      // 처음 열 때: 유통기한 꼬리표가 막대가 찬 뒤 차례로 톡 나타난다 (알림 줄에서 왔으면 눈이 바로 간다)
      if (!before && !reducedMotion())
        root.querySelectorAll<HTMLElement>(".dday").forEach((el, j) =>
          el.animate([{ transform: "scale(.6)", opacity: 0 }, { transform: "scale(1.08)", opacity: 1, offset: 0.6 }, { transform: "none" }], {
            duration: 300,
            delay: 220 + Math.min(j, 9) * 40,
            easing: "cubic-bezier(.3,.7,.2,1)",
            fill: "backwards",
          }),
        );
    }
    const one = mine.length === 1 ? mine[0] : null;
    if (one) {
      const r = one.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) one.scrollIntoView({ block: "nearest" });
      // 제자리에서 고친 줄: 바뀐 칸만 빛나고 숫자는 옛 값에서 세어 간다(Count). 바뀐 게 없으면 줄이 빛만
      if (k?.changed && before?.cur === cur && before.ids.indexOf(Number(one.dataset.id)) === all.indexOf(one)) {
        if (k.changed.length) flashCells(k.changed.map((f) => one.querySelector<HTMLElement>(CELL[f])).filter((x) => x !== null));
        else landRow(one, 0, false);
        return;
      }
    }
    // 새 줄·자리를 옮긴 줄·가져온 줄: 내려앉으며 빛난다 (여러 줄이면 0.03초 간격, 10번째부터는 함께)
    mine.forEach((el, j) => {
      landRow(el, Math.min(j, 9) * 30);
      if (!paged) fillGauges(el.querySelectorAll<HTMLElement>(".gauge i"));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, q, cur, view]);

  async function exportXlsx() {
    const path = await save({ defaultPath: "약품현황.xlsx", filters: [{ name: "엑셀", extensions: ["xlsx"] }] }).catch(() => null);
    if (!path) return;
    api
      .medicineExport(path)
      .then((k) => props.toast({ title: `약품 ${k}가지를 엑셀로 저장했어요`, ms: 3000 }))
      .catch(() => props.toast({ title: "저장하지 못했어요", detail: "다른 곳을 골라 다시 저장해 주세요", ms: 4000 }));
  }

  const panelOpen = props.adding || editing !== null;
  const closePanel = () => {
    setEditing(null);
    if (props.adding) props.onAddingDone();
  };

  if (error)
    return (
      <p className="alert" role="alert">
        약품 현황을 불러오지 못했어요.
      </p>
    );

  return (
    <>
      <h1 className="h1">약품 현황</h1>
      {list === null ? null : list.length === 0 ? (
        <EmptyCard icon={PILL_ICON} title="아직 약품이 없어요" sub="오른쪽 위 ‘약품 추가’에서 한 가지씩 넣거나, 엑셀 목록을 한꺼번에 가져올 수 있어요" />
      ) : (
        <>
          <div className="msum">
            {/* 보기 묶음 하나: 전체 · 다 쓴 약품 · 유통기한 임박. 누르면 그 약품만 (일지 목록 기간 탭과 같은 모양) */}
            <span className="tabs2 mview" role="tablist" aria-label="약품 보기">
              <button type="button" role="tab" aria-selected={view === "all"} onClick={() => (setView("all"), setPage(0))}>
                전체{" "}
                <b>
                  {/* 가져온 뒤 처음 그릴 때는 가져오기 전 수에서 세어 간다 */}
                  <Count n={list.length} from={!drawn.current && props.imported ? Math.max(0, list.length - props.imported.created) : undefined} />
                </b>
              </button>
              {(out > 0 || view === "out") && (
                <button type="button" role="tab" aria-selected={view === "out"} onClick={() => (setView("out"), setPage(0))}>
                  다 쓴 약품{" "}
                  <b className="warn">
                    <Count n={out} from={drawn.current ? 0 : out} />
                  </b>
                </button>
              )}
              {(near > 0 || soon) && (
                <button type="button" role="tab" aria-selected={soon} onClick={() => (setView("soon"), setPage(0))}>
                  유통기한 임박{" "}
                  <b className="warn">
                    <Count n={near} />
                  </b>
                </button>
              )}
            </span>
            <span className="msum-r">
              {/* 검색: 평소엔 돋보기 단추만, 누르면 칸이 왼쪽으로 늘어난다 (일지 목록 검색칸처럼). 글자가 있으면 펼친 채 */}
              <label className={`finder icon ${findOpen || q ? "wide" : ""}`} title="약품 검색">
                <span className="fq">
                  {SEARCH}
                  <input
                    ref={findIn}
                    aria-label="약품 검색"
                    placeholder="약품 이름·비고"
                    maxLength={30}
                    value={q}
                    onFocus={() => setFindOpen(true)}
                    onBlur={() => setFindOpen(false)}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setPage(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        if (q) setQ("");
                        else e.currentTarget.blur();
                      }
                    }}
                  />
                  {q && (
                    <button type="button" className="clr" aria-label="검색어 지우기" onMouseDown={(e) => e.preventDefault()} onClick={() => setQ("")}>
                      ✕
                    </button>
                  )}
                </span>
              </label>
              <button type="button" className="ibtn" onClick={exportXlsx} aria-label="엑셀로 내보내기" title="엑셀로 내보내기">
                {DOWNLOAD}
              </button>
            </span>
          </div>
          <div className="mtable medt" role="table" aria-label="약품 현황" ref={table}>
            <div className="mrow mhead" role="row">
              <span role="columnheader" className="c-name">약품명</span>
              <span role="columnheader" className="c-unit">단위</span>
              <span role="columnheader" className="c-num">구입 수량</span>
              <span role="columnheader" className="c-num">보유 수량</span>
              <span role="columnheader" className="c-exp">유통기한</span>
              <span role="columnheader" className="c-memo">비고</span>
              <span className="c-tool" />
            </div>
            {rows.map((m) => (
              // 줄 안에 돋보기 단추가 있어 줄은 단추가 아닌 div (Enter·Space로도 고치기)
              <div
                key={m.id}
                role="row"
                tabIndex={0}
                data-id={m.id}
                className={`mrow click ${editing?.id === m.id ? "sel" : ""}`}
                onClick={() => setEditing(m)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setEditing(m);
                  }
                }}
                aria-label={`${m.name} 고치기`}
              >
                <span role="cell" className="c-name">
                  <span className="nm">
                    <Mark text={m.name} word={word} />
                  </span>
                  <DrugLookup
                    name={m.name}
                    site={props.siteName}
                    onFail={() => props.toast({ title: "브라우저를 열지 못했어요", detail: "인터넷 브라우저가 있는지 확인해 주세요", ms: 4000 })}
                  />
                </span>
                <span role="cell" className="c-unit">{m.unit}</span>
                <span role="cell" className="c-num sub">
                  <Count n={m.purchased} comma />
                </span>
                <span role="cell" className={`c-num have ${m.on_hand === 0 ? "warn" : ""}`}>
                  <Count n={m.on_hand} comma />
                  {/* 재고 막대: 보유 ÷ 구입. 구입 수량이 없으면 막대도 없음 */}
                  {m.purchased > 0 && (
                    <span className="gauge" aria-hidden="true">
                      <i style={{ width: `${Math.min(100, (m.on_hand / m.purchased) * 100)}%` }} />
                    </span>
                  )}
                </span>
                <span role="cell" className="c-exp">
                  <Expiry value={m.expires_on} days={props.expiryDays} />
                </span>
                <span role="cell" className="c-memo">{m.memo}</span>
                <span className="c-tool" aria-hidden="true">
                  {PENCIL}
                </span>
              </div>
            ))}
            {list && shown.length === 0 && <div className="mempty">{q ? `‘${q}’ 약품이 없어요` : "유통기한이 가까운 약품이 없어요"}</div>}
            {shown.length > PAGE && (
              <nav className="pager" aria-label="쪽">
                <span className="muted small">
                  {shown.length}가지 중 {cur * PAGE + 1}–{Math.min(shown.length, cur * PAGE + PAGE)}
                </span>
                <span className="pbtns">
                  <button type="button" disabled={cur === 0} onClick={() => setPage(cur - 1)}>
                    ‹ 이전
                  </button>
                  {pageNums(cur, pages).map((p, i) =>
                    p < 0 ? (
                      <span key={`g${i}`} className="gap" aria-hidden="true">
                        …
                      </span>
                    ) : (
                      <button key={p} type="button" aria-current={p === cur ? "page" : undefined} onClick={() => setPage(p)}>
                        {p + 1}
                      </button>
                    ),
                  )}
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
        <MedicinePanel
          key={editing?.id ?? "new"}
          med={editing}
          expiryDays={props.expiryDays}
          siteName={props.siteName}
          onLookupFail={() => props.toast({ title: "브라우저를 열지 못했어요", detail: "인터넷 브라우저가 있는지 확인해 주세요", ms: 4000 })}
          onClose={closePanel}
          onSaved={(m, created) => {
            const old = editing;
            landing.current = { ids: [m.id], changed: created || !old ? null : (Object.keys(CELL) as (keyof MedicineInput)[]).filter((f) => old[f] !== m[f]) };
            closePanel();
            setN((k) => k + 1);
            props.toast({ title: created ? `${m.name}을(를) 넣었어요` : `${m.name}을(를) 고쳤어요`, ms: 2500 });
          }}
          onDeleted={(m) => {
            closePanel();
            // 지운 줄이 제자리에서 접힌 뒤 다시 읽는다 (되돌리기는 없음)
            foldAway(table.current?.querySelector<HTMLElement>(`.mrow[data-id="${m.id}"]`), () => setN((k) => k + 1));
            props.toast({ title: `${m.name}을(를) 지웠어요`, ms: 2500 });
          }}
        />
      )}
    </>
  );
}

/** 일지 목록 위 유통기한 알림 줄 (v0.5 FR-J02). 나중에 = 그날 하루 숨김 */
export function ExpiryBanner(props: { count: number; expired: number; days: number; onOpen: () => void; onLater: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="bkban" role="status">
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#B4541F" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="3" width="14" height="5" rx="1.5" />
        <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
        <path d="M12 11.5v3.5M12 17.5v.01" />
      </svg>
      <span className="t">
        {props.expired > 0 ? (
          <>
            유통기한이 <b>지난 약품 {props.expired}가지</b>
            {props.count > props.expired ? `, ${props.days === 30 ? "한 달" : "일주일"} 안에 끝나는 약품 ${props.count - props.expired}가지` : ""}가 있어요.
          </>
        ) : (
          <>
            유통기한이 {props.days === 30 ? "한 달" : "일주일"} 안에 끝나는 <b>약품 {props.count}가지</b>가 있어요.
          </>
        )}
      </span>
      <span className="a">
        <button type="button" className="lnk mute" onClick={() => foldAway(ref.current, props.onLater)}>
          나중에
        </button>
        <button type="button" className="b1 xs" onClick={props.onOpen}>
          약품 현황 보기
        </button>
      </span>
    </div>
  );
}

/** 패널 유통기한 옆 남은 날: "D-12"·"기한 지남", 알림 기간 밖이면 "312일 남음". 날짜를 바꾸면 톡 나타난다 */
function ExpiryHint(props: { value: string; days: number }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(props.value)) return null;
  const d = daysLeft(props.value);
  if (d === null) return null;
  const tone = d < 0 ? "over" : d <= Math.max(props.days, 0) ? "soon" : "far";
  return <span className={`dday ${tone} ddnew`}>{d < 0 ? "기한 지남" : d === 0 ? "오늘까지" : tone === "far" ? `${d.toLocaleString()}일 남음` : `D-${d}`}</span>;
}

/** 1 2 3 … 9 처럼 쪽 번호 (-1은 줄임표) */
function pageNums(cur: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i);
  const set = new Set([0, pages - 1, cur - 1, cur, cur + 1].filter((p) => p >= 0 && p < pages));
  const s = [...set].sort((a, b) => a - b);
  const out: number[] = [];
  s.forEach((p, i) => {
    if (i > 0 && p - s[i - 1] > 1) out.push(-1);
    out.push(p);
  });
  return out;
}

/** 오른쪽 위 "+ 약품 추가 ▾" 메뉴 */
export function MedAddMenu(props: { onOne: () => void; onImport: () => void; onClose: () => void }) {
  useEsc(props.onClose);
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop menu medmenu" role="menu">
        <button type="button" role="menuitem" autoFocus onClick={props.onOne}>
          <span>한 가지 추가</span>
          <span className="muted small">오른쪽에 입력 창이 열려요</span>
        </button>
        <button type="button" role="menuitem" onClick={props.onImport}>
          <span>엑셀로 가져오기</span>
          <span className="muted small">약품 목록을 한꺼번에</span>
        </button>
      </div>
    </>
  );
}

type Draft = { name: string; unit: string; purchased: string; on_hand: string; memo: string; expires_on: string };
const toDraft = (m: Medicine | null): Draft => ({
  expires_on: m?.expires_on ?? "",
  name: m?.name ?? "",
  unit: m?.unit ?? "",
  purchased: m ? String(m.purchased) : "",
  on_hand: m ? String(m.on_hand) : "",
  memo: m?.memo ?? "",
});
const qty = (v: string) => (v.trim() === "" ? 0 : Number.parseInt(v, 10));

/** 약품 고치기·추가 패널 (520 폭, 칸을 위아래로 쌓고 수량은 −/+). 아래 약품 지우기·취소·저장 */
function MedicinePanel(props: {
  med: Medicine | null;
  expiryDays: number;
  siteName: string;
  onLookupFail: () => void;
  onClose: () => void;
  onSaved: (m: Medicine, created: boolean) => void;
  onDeleted: (m: Medicine) => void;
}) {
  const m = props.med;
  const [d, setD] = useState<Draft>(toDraft(m));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  async function save() {
    if (busy) return;
    if (!d.name.trim()) {
      setErr("약품명을 넣어 주세요.");
      return;
    }
    const input: MedicineInput = {
      name: d.name,
      unit: d.unit,
      purchased: qty(d.purchased),
      on_hand: qty(d.on_hand),
      memo: d.memo,
      expires_on: d.expires_on || null,
    };
    setBusy(true);
    setErr(null);
    try {
      const out = m ? await api.medicineUpdate(m.id, input) : await api.medicineCreate(input);
      props.onSaved(out, !m);
    } catch (e) {
      setBusy(false);
      setErr(
        isAppError(e) && e.code === "DUPLICATE_NAME"
          ? "이름과 단위가 같은 약품이 이미 있어요."
          : isAppError(e) && e.code === "VALIDATION" && e.field === "expires_on"
            ? "유통기한 날짜를 다시 확인해 주세요."
            : "저장하지 못했어요. 다시 해 주세요.",
      );
    }
  }

  const changed = m && String(m.on_hand) !== d.on_hand.trim() && d.on_hand.trim() !== "";
  return (
    <SidePanel
      label={m ? "약품 고치기" : "약품 추가"}
      onClose={props.onClose}
      escActive={!confirm}
      foot={
        <>
          {m && (
            <button type="button" className="lnk danger" style={{ marginRight: "auto" }} onClick={() => setConfirm(true)}>
              약품 지우기
            </button>
          )}
          <button type="button" className="b2 sm" onClick={props.onClose}>
            취소
          </button>
          <button type="button" className="b1 sm" disabled={busy} onClick={() => void save()}>
            저장 <Kbd light>Ctrl+Enter</Kbd>
          </button>
        </>
      }
    >
      <div className="p-student">
        <div>
          <div className="p-name">{m ? "약품 고치기" : "약품 추가"}</div>
          <div className="p-meta">{m ? `마지막 고침 ${md(m.updated_at)}` : "약품명만 꼭 넣어 주세요"}</div>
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
            void save();
          }
        }}
      >
        <label className="sfield">
          <span className="sl">약품명</span>
          <input ref={first} className="in" maxLength={50} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </label>
        {d.name.trim() && (
          <span className="lookrow">
            <DrugLookup name={d.name.trim()} site={props.siteName} onFail={props.onLookupFail} wide />
          </span>
        )}
        <label className="sfield" style={{ width: 160 }}>
          <span className="sl">
            단위<em className="opt">선택</em>
          </span>
          <input className="in" maxLength={10} placeholder="정, 병, 개" value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })} />
        </label>
        <hr className="mdiv" />
        <QtyField label="구입 수량" value={d.purchased} onChange={(v) => setD({ ...d, purchased: v })} />
        <QtyField
          label="보유 수량"
          value={d.on_hand}
          onChange={(v) => setD({ ...d, on_hand: v })}
          hint={changed && m ? `${m.on_hand.toLocaleString()} → ${qty(d.on_hand).toLocaleString()}` : undefined}
        />
        <hr className="mdiv" />
        {/* 유통기한과 비고는 한 묶음. 날짜를 고르면 옆에 남은 날이 바로 보인다 (표와 같은 꼬리표) */}
        <div className="sfield">
          <span className="sl">
            유통기한<em className="opt">선택</em>
          </span>
          <span className="expline">
            <input
              className="in"
              type="date"
              min="2000-01-01"
              max="2100-12-31"
              style={{ width: 220 }}
              value={d.expires_on}
              aria-label="유통기한"
              onChange={(e) => setD({ ...d, expires_on: e.target.value })}
            />
            <ExpiryHint key={d.expires_on} value={d.expires_on} days={props.expiryDays} />
          </span>
        </div>
        <label className="sfield">
          <span className="sl">
            비고<em className="opt">선택</em>
          </span>
          <input className="in" maxLength={200} placeholder="효능, 보관 위치 등" value={d.memo} onChange={(e) => setD({ ...d, memo: e.target.value })} />
        </label>
        {err && (
          <p className="err2" role="alert">
            {err}
          </p>
        )}
      </div>
      {confirm && m && (
        <ConfirmDialog
          title={`${m.name}을(를) 지울까요?`}
          confirm="지우기"
          danger
          busy={busy}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setBusy(true);
            api
              .medicineDelete(m.id)
              .then(() => props.onDeleted(m))
              .catch(() => {
                setBusy(false);
                setConfirm(false);
                setErr("지우지 못했어요. 다시 해 주세요.");
              });
          }}
        >
          <div className="dlg-sub">약품 현황에서 빠져요. 상담 기록은 바뀌지 않아요.</div>
        </ConfirmDialog>
      )}
    </SidePanel>
  );
}

function QtyField(props: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const n = qty(props.value);
  const set = (v: number, el: HTMLElement) => {
    props.onChange(String(Math.max(0, Math.min(999999, v))));
    // 누른 단추가 0.15초 톡 눌렸다 돌아온다 (값은 이미 바뀜)
    if (!reducedMotion()) el.animate([{ transform: "scale(.9)" }, { transform: "none" }], { duration: 150, easing: "ease-out" });
  };
  return (
    <div className="sfield">
      <span className="sl">{props.label}</span>
      <span className="qty">
        <button type="button" aria-label={`${props.label} 하나 빼기`} disabled={n <= 0} onClick={(e) => set(n - 1, e.currentTarget)}>
          −
        </button>
        <input
          className="in"
          inputMode="numeric"
          aria-label={props.label}
          maxLength={6}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value.replace(/\D/g, ""))}
        />
        <button type="button" aria-label={`${props.label} 하나 더하기`} onClick={(e) => set(n + 1, e.currentTarget)}>
          +
        </button>
        {props.hint && <span className="qhint">{props.hint}</span>}
      </span>
    </div>
  );
}
