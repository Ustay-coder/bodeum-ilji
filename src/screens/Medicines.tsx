import { useEffect, useMemo, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, isAppError, type Medicine, type MedicineInput } from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { ConfirmDialog, EmptyCard, SEARCH, SidePanel, useEsc, type ShowToast } from "../components/Ui";
import { md } from "../time";

const PAGE = 10;

export const PILL_ICON = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#5548A8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="3" width="14" height="5" rx="1.5" />
    <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    <path d="M12 11.5v5M9.5 14h5" />
  </svg>
);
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
}) {
  const [list, setList] = useState<Medicine[] | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Medicine | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    api
      .medicineList()
      .then(setList)
      .catch(() => setError(true));
  }, [props.reload, n]);

  const shown = useMemo(() => {
    const t = q.replace(/\s+/g, "");
    return (list ?? []).filter((m) => !t || `${m.name}${m.memo}`.replace(/\s+/g, "").includes(t));
  }, [list, q]);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const rows = shown.slice(cur * PAGE, cur * PAGE + PAGE);
  const out = (list ?? []).filter((m) => m.on_hand === 0).length;
  const last = (list ?? []).reduce((a, m) => Math.max(a, m.updated_at), 0);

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
      {list && list.length === 0 ? (
        <EmptyCard icon={PILL_ICON} title="아직 약품이 없어요" sub="오른쪽 위 ‘약품 추가’에서 한 가지씩 넣거나, 엑셀 목록을 한꺼번에 가져올 수 있어요" />
      ) : (
        <>
          <div className="msum">
            <span>
              약품 <b>{list?.length ?? 0}</b>가지
            </span>
            {out > 0 && (
              <>
                <span className="dot" aria-hidden="true">
                  ·
                </span>
                <span>
                  다 쓴 약품 <b className="warn">{out}</b>
                </span>
              </>
            )}
            {last > 0 && (
              <>
                <span className="dot" aria-hidden="true">
                  ·
                </span>
                <span>마지막 고침 {md(last)}</span>
              </>
            )}
            <span className="msum-r">
              <label className={`finder solo ${q ? "wide" : ""}`}>
                <span className="fq">
                  {SEARCH}
                  <input
                    aria-label="약품 검색"
                    placeholder="약품 검색"
                    maxLength={30}
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setPage(0);
                    }}
                  />
                  {q && (
                    <button type="button" className="clr" aria-label="검색어 지우기" onClick={() => setQ("")}>
                      ✕
                    </button>
                  )}
                </span>
              </label>
              <button type="button" className="tlink plain" onClick={exportXlsx}>
                {DOWNLOAD}내보내기
              </button>
            </span>
          </div>
          <div className="mtable" role="table" aria-label="약품 현황">
            <div className="mrow mhead" role="row">
              <span role="columnheader" className="c-name">약품명</span>
              <span role="columnheader" className="c-unit">단위</span>
              <span role="columnheader" className="c-num">구입 수량</span>
              <span role="columnheader" className="c-num">보유 수량</span>
              <span role="columnheader" className="c-memo">비고</span>
              <span className="c-tool" />
            </div>
            {rows.map((m) => (
              <button
                key={m.id}
                type="button"
                role="row"
                className={`mrow ${editing?.id === m.id ? "sel" : ""}`}
                onClick={() => setEditing(m)}
                aria-label={`${m.name} 고치기`}
              >
                <span role="cell" className="c-name">{m.name}</span>
                <span role="cell" className="c-unit">{m.unit}</span>
                <span role="cell" className="c-num sub">{m.purchased.toLocaleString()}</span>
                <span role="cell" className={`c-num have ${m.on_hand === 0 ? "warn" : ""}`}>{m.on_hand.toLocaleString()}</span>
                <span role="cell" className="c-memo">{m.memo}</span>
                <span className="c-tool" aria-hidden="true">
                  {PENCIL}
                </span>
              </button>
            ))}
            {list && shown.length === 0 && <div className="mempty">‘{q}’ 약품이 없어요</div>}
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
          onClose={closePanel}
          onSaved={(m, created) => {
            closePanel();
            setN((k) => k + 1);
            props.toast({ title: created ? `${m.name}을(를) 넣었어요` : `${m.name}을(를) 고쳤어요`, ms: 2500 });
          }}
          onDeleted={(m) => {
            closePanel();
            setN((k) => k + 1);
            props.toast({ title: `${m.name}을(를) 지웠어요`, ms: 2500 });
          }}
        />
      )}
    </>
  );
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

type Draft = { name: string; unit: string; purchased: string; on_hand: string; memo: string };
const toDraft = (m: Medicine | null): Draft => ({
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
    const input: MedicineInput = { name: d.name, unit: d.unit, purchased: qty(d.purchased), on_hand: qty(d.on_hand), memo: d.memo };
    setBusy(true);
    setErr(null);
    try {
      const out = m ? await api.medicineUpdate(m.id, input) : await api.medicineCreate(input);
      props.onSaved(out, !m);
    } catch (e) {
      setBusy(false);
      setErr(isAppError(e) && e.code === "DUPLICATE_NAME" ? "이름과 단위가 같은 약품이 이미 있어요." : "저장하지 못했어요. 다시 해 주세요.");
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
  const set = (v: number) => props.onChange(String(Math.max(0, Math.min(999999, v))));
  return (
    <div className="sfield">
      <span className="sl">{props.label}</span>
      <span className="qty">
        <button type="button" aria-label={`${props.label} 하나 빼기`} disabled={n <= 0} onClick={() => set(n - 1)}>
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
        <button type="button" aria-label={`${props.label} 하나 더하기`} onClick={() => set(n + 1)}>
          +
        </button>
        {props.hint && <span className="qhint">{props.hint}</span>}
      </span>
    </div>
  );
}
