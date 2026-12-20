import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, seatLabel, statusLabel, studentMeta, type History as H, type RecordRow } from "../api";
import { RecordPanel } from "../components/RecordPanel";
import { CHEV_R, EmptyCard, ICON_PEN, Tags, type ShowToast } from "../components/Ui";
import { WD, ampm } from "../time";
import { Count, foldAway, foldBack } from "./listMotion";

/**
 * UI-06 학생 상담 이력: 최신순, 달별 카드. 줄은 날짜·시각 | 주호소+분류 꼬리표 / 내용 한 줄 | 조치.
 * 줄을 누르면 기록 열기.
 */
export function History(props: {
  studentId: number;
  open: { id: number; changed?: string[] } | null;
  setOpen: (o: { id: number; changed?: string[] } | null) => void;
  toast: ShowToast;
  onEdit: (id: number) => void;
}) {
  const [h, setH] = useState<H | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  /** 되돌리기로 돌아올 줄 */
  const restored = useRef<number | null>(null);

  useEffect(() => {
    api.studentHistory(props.studentId).then(setH).catch(() => setError(true));
  }, [props.studentId, reload]);

  const months = useMemo(() => {
    // 지난 학년도(새 학년도 명부로 이어진 학생) 기록 앞에는 학년도 구분선을 넣는다 (FR-B07)
    const out: { key: string; label: string; rows: RecordRow[]; year?: { label: string; seat: string } }[] = [];
    const thisYear = new Date().getFullYear();
    const cur = h?.student.school_year;
    let lastYear = cur;
    for (const r of h?.records ?? []) {
      const d = new Date(r.occurred_at);
      const sy = r.student.school_year;
      const key = `${sy}-${d.getFullYear()}-${d.getMonth()}`;
      const label = d.getFullYear() === thisYear ? `${d.getMonth() + 1}월` : `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
      const last = out[out.length - 1];
      if (last && last.key === key) last.rows.push(r);
      else {
        const year = sy !== lastYear && sy !== cur ? { label: `${sy}학년도`, seat: seatLabel(r.student) } : undefined;
        out.push({ key, label, rows: [r], year });
      }
      lastYear = sy;
    }
    return out;
  }, [h]);

  // 되돌린 줄은 제자리에서 펴지며 돌아온다 (일지 목록과 같음)
  useLayoutEffect(() => {
    if (restored.current === null || !listRef.current) return;
    foldBack(listRef.current.querySelector<HTMLElement>(`.hrow[data-id="${restored.current}"]`));
    restored.current = null;
  }, [h]);

  const onDeleted = useCallback(
    (r: RecordRow) => {
      props.setOpen(null);
      // 지운 줄이 제자리에서 접힌 뒤 다시 읽는다
      foldAway(listRef.current?.querySelector<HTMLElement>(`.hrow[data-id="${r.id}"]`), () => setReload((n) => n + 1));
      props.toast({
        title: "기록을 휴지통으로 옮겼어요",
        detail: "30일 동안은 설정 › 휴지통에서 되돌릴 수 있어요",
        ms: 6000,
        action: {
          label: "되돌리기",
          keys: "Ctrl+Z",
          onClick: () =>
            void api.recordRestore(r.id).then(() => {
              restored.current = r.id;
              setReload((n) => n + 1);
            }),
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [props.setOpen, props.toast],
  );

  if (error)
    return (
      <p className="alert" role="alert">
        학생 정보를 불러오지 못했어요.
      </p>
    );
  if (!h) return null;
  const s = h.student;

  return (
    <>
      <div className="hhead">
        <h1 className="h1">{s.name}</h1>
        <span className="hmeta">
          {h.past.length > 0 && <>{s.school_year}학년도 </>}
          {studentMeta(s) && (
            <>
              {studentMeta(s)} <span className="sep">·</span>{" "}
            </>
          )}
          {s.status !== "enrolled" && (
            <>
              <span className="tag">{statusLabel(s.status)}</span>{" "}
              <span className="sep">·</span>{" "}
            </>
          )}
          상담{" "}
          <b>
            <Count n={h.records.length} />건
          </b>
        </span>
      </div>
      {h.records.length === 0 ? (
        <EmptyCard icon={ICON_PEN} title="아직 상담 기록이 없어요" sub="오른쪽 위 버튼으로 이 학생 상담을 바로 기록할 수 있어요" />
      ) : (
        <div className="months" ref={listRef}>
          {months.map((m) => (
            <section key={m.key} aria-label={m.year ? `${m.year.label} ${m.label}` : m.label}>
              {m.year && (
                <div className="ydiv" role="separator">
                  <span className="t">{m.year.label}</span>
                  {m.year.seat && <span className="s">{m.year.seat}</span>}
                  <span className="line" aria-hidden="true" />
                </div>
              )}
              <div className="mhead">
                <span className="t">{m.label}</span>
                <span className="n">{m.rows.length}건</span>
              </div>
              <div className="day2">
                {m.rows.map((r) => {
                  const d = new Date(r.occurred_at);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      data-id={r.id}
                      className={`hrow ${props.open?.id === r.id ? "sel" : ""}`}
                      onClick={() => props.setOpen({ id: r.id })}
                    >
                      <span className="hd">
                        <span className="d">
                          {d.getDate()}일 {WD[d.getDay()]}요일
                        </span>
                        <span className="t">{ampm(r.occurred_at)}</span>
                      </span>
                      <span className="hm">
                        <span className="l1">
                          <span className="cc">{r.chief_complaint || "주호소 없음"}</span>
                          <Tags names={r.categories} />
                        </span>
                        <span className="l2">{r.body.replace(/\s+/g, " ")}</span>
                      </span>
                      <span className="ha">
                        {r.actions.join(", ")}
                        {r.action_memo ? ` (${r.action_memo})` : ""}
                      </span>
                      {CHEV_R}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      {props.open && (
        <RecordPanel id={props.open.id} changed={props.open.changed} onClose={() => props.setOpen(null)} onEdit={props.onEdit} onDeleted={onDeleted} />
      )}
    </>
  );
}
