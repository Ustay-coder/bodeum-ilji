import { useEffect, useState } from "react";
import { api, seatLabel, type RecordRow } from "../api";
import { EmptyCard, Tags, TRASH, UNDO, type ShowToast } from "../components/Ui";
import { md } from "../time";

const KEEP_DAYS = 30;
const DAY = 86_400_000;

/** 남은 날: 지운 때부터 30일. 하루가 안 남았어도 "1일 남음"으로 보인다 */
export function daysLeft(deletedAt: number, now = Date.now()): number {
  return Math.max(1, Math.ceil((deletedAt + KEEP_DAYS * DAY - now) / DAY));
}

/**
 * 설정 › 휴지통 (12-19 김지안: 사이드바 말고 설정 안). 지운 날·남은 날·되돌리기.
 * 30일이 지나면 앱을 켤 때 완전히 지운다 (Rust purge_trash).
 */
export function Trash(props: { toast: ShowToast }) {
  const [rows, setRows] = useState<RecordRow[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    api
      .trashList()
      .then(setRows)
      .catch(() => setError(true));
  }, [reload]);

  async function restore(r: RecordRow) {
    if (busy !== null) return;
    setBusy(r.id);
    try {
      await api.recordRestore(r.id);
      props.toast({ title: `${r.student.name} 학생 기록을 되돌렸어요`, detail: "일지 목록에 다시 보여요", ms: 3500 });
      setReload((n) => n + 1);
    } catch {
      setError(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="head">
        <h1 className="h1">휴지통</h1>
        <p className="lead">지운 기록은 30일 동안 여기 있다가 저절로 지워져요.</p>
      </div>
      {error && (
        <p className="alert" role="alert">
          휴지통을 불러오지 못했어요.
        </p>
      )}
      {rows && rows.length === 0 && <EmptyCard icon={TRASH} title="휴지통이 비어 있어요" sub="일지 목록에서 지운 기록이 여기 모여요" />}
      {rows && rows.length > 0 && (
        <div className="day2">
          {rows.map((r) => {
            const left = daysLeft(r.deleted_at ?? Date.now());
            return (
              <div key={r.id} className="trow">
                <span className="td">
                  <span className="d">{md(r.deleted_at ?? Date.now())} 지움</span>
                  <span className={`left ${left <= 3 ? "soon" : ""}`}>{left}일 남음</span>
                </span>
                <span className="tm2">
                  <span className="l1">
                    <span className="nm">{r.student.name}</span>
                    <span className="muted">{seatLabel(r.student)}</span>
                  </span>
                  <span className="l2">
                    {md(r.occurred_at)} 상담
                    {r.chief_complaint ? ` · ${r.chief_complaint}` : ""} <Tags names={r.categories} />
                  </span>
                </span>
                <button type="button" className="b2 sm" disabled={busy !== null} onClick={() => void restore(r)}>
                  {UNDO}되돌리기
                </button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
