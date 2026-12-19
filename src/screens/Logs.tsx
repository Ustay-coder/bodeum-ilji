import { useEffect, useState } from "react";
import { api, dayRange, type RecordRow } from "../api";

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const pad = (n: number) => String(n).padStart(2, "0");
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * UI-05 일지 목록 (S5 간단판: 기간 오늘). 상담을 저장하면 여기로 와서 방금 저장한 줄을 잠깐 강조한다 (FR-G03, G09).
 * 기간 탭·검색·필터·기록 열기는 S6에서 붙인다.
 */
export function Logs(props: { highlight: number[] }) {
  const [rows, setRows] = useState<RecordRow[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const [from, to] = dayRange();
    api.recordListRange(from, to).then(setRows).catch(() => setError(true));
  }, []);

  const now = new Date();
  const byCat = new Map<string, number>();
  for (const r of rows ?? []) for (const c of r.categories) byCat.set(c, (byCat.get(c) ?? 0) + 1);

  return (
    <>
      <h1 className="h1">일지 목록</h1>
      <div>
        <div className="tabs2" role="tablist" aria-label="기간">
          <button type="button" role="tab" aria-selected="true">오늘</button>
          <button type="button" role="tab" aria-selected="false" disabled title="다음 단계에서 열려요">이번 주</button>
          <button type="button" role="tab" aria-selected="false" disabled title="다음 단계에서 열려요">이번 달</button>
          <button type="button" role="tab" aria-selected="false" disabled title="다음 단계에서 열려요">기간 선택</button>
        </div>
      </div>
      {error && <p className="alert" role="alert">기록을 불러오지 못했어요. 앱을 다시 실행해 주세요.</p>}
      {rows && (
        <div className="sumline">
          <span>
            오늘 <b>{rows.length}건</b>
          </span>
          {byCat.size > 0 && <span className="bar" aria-hidden="true" />}
          <span>
            {[...byCat.entries()].map(([k, v], i) => (
              <span key={k}>
                {i > 0 && " · "}
                {k} <b style={{ fontSize: 14 }}>{v}</b>
              </span>
            ))}
          </span>
        </div>
      )}
      {rows && rows.length > 0 && (
        <section aria-label="오늘">
          <div className="dayh">
            <span className="t">
              {now.getMonth() + 1}월 {now.getDate()}일 {WD[now.getDay()]}요일
            </span>
            <span className="today">오늘</span>
            <span className="n">{rows.length}건</span>
          </div>
          <div className="day2">
            {rows.map((r) => (
              <div key={r.id} className={`lr ${props.highlight.includes(r.id) ? "new" : ""}`}>
                <span className="tm">{hm(r.occurred_at)}</span>
                <span className="who">
                  <span className="st">
                    {r.student.grade}-{r.student.class_no}-{r.student.number}
                  </span>
                  <span>{r.student.name}</span>
                </span>
                <span className="cat">{r.categories.join(", ")}</span>
                <span className="cc">{r.chief_complaint ?? ""}</span>
                <span className="act">
                  {r.actions.join(", ")}
                  {r.action_memo ? ` (${r.action_memo})` : ""}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {rows && rows.length === 0 && <p className="nodata">오늘 기록한 상담이 아직 없어요. 오른쪽 위 새 상담(Ctrl+N)으로 시작해요.</p>}
    </>
  );
}
