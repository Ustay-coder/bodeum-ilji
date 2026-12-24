import { useEffect, useMemo, useState } from "react";
import { api, seatShort, sexLabel, type Approval, type Filter, type RecordRow } from "../api";
import { Kbd, Wordmark } from "../components/Brand";
import { useEsc } from "../components/Ui";
import { WD, hm, pad, type Range } from "../time";
import { ApprovalBox } from "./Settings";

/** 일지 목록이 넘겨주는 지금 조건 (내보내기·인쇄 공용) */
export type PrintJob = {
  filter: Filter;
  range: Range;
  /** "이번 달 (12월 1일 ~ 18일)" */
  periodText: string;
  /** 짧은 기간 이름 "이번 달" */
  periodShort: string;
  /** "2학년 · 감염병 · ‘두통’" 또는 null */
  conditions: string | null;
  total: number;
};

const dot = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
};
const when = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}. ${d.getDate()}. (${WD[d.getDay()]}) ${hm(ms)}`;
};

const PRINTER = (
  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2" />
    <rect x="7" y="14" width="10" height="6" rx="1" />
  </svg>
);

/**
 * UI-08 인쇄 미리보기 (시안 PrintPreview). 사이드바 없는 화면, 가운데 A4 일지 양식.
 * 인쇄·PDF는 Windows 인쇄 창(WebView2)으로. PDF는 "Microsoft Print to PDF" (AC-19).
 */
export function PrintPreview(props: { job: PrintJob; schoolName: string | null; onClose: () => void }) {
  const { job } = props;
  const [rows, setRows] = useState<RecordRow[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState(false);
  const [land, setLand] = useState(true);
  const [appr, setAppr] = useState<Approval | null>(null);
  useEsc(props.onClose);

  const [apprFailed, setApprFailed] = useState(false);
  // 결재란 (FR-E05): 처음 설치하면 켜져 있음. 못 읽으면 결재란이 빠진다고 알리고, 인쇄는 할 수 있게 둔다
  useEffect(() => {
    api.approvalGet().then(setAppr).catch(() => setApprFailed(true));
  }, []);

  useEffect(() => {
    api
      .printRows(job.filter)
      .then((r) => {
        setRows(r.items);
        setTruncated(r.truncated);
      })
      .catch(() => setError(true));
  }, [job.filter]);

  // Ctrl+P도 같은 인쇄 창
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        window.print();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const byCat = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) for (const c of r.categories) m.set(c, (m.get(c) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const now = Date.now();
  const school = props.schoolName?.trim();
  const n = rows?.length ?? job.total;

  return (
    <div className="pv">
      {/* 용지 방향은 인쇄 창의 기본값으로 넘긴다 */}
      <style>{`@page { size: A4 ${land ? "landscape" : "portrait"}; margin: 12mm 12mm 14mm; }`}</style>
      <header className="pv-top">
        <Wordmark />
        <div className="pv-mid">
          <span className="edit-tag">인쇄 미리보기</span>
          <span>
            {job.periodShort} · {n.toLocaleString()}건
          </span>
        </div>
        <button type="button" className="bback" onClick={props.onClose}>
          닫기 <Kbd>Esc</Kbd>
        </button>
      </header>

      <main className="pv-stage">
        {error && (
          <p className="alert" role="alert">
            기록을 불러오지 못했어요. 닫고 다시 해 주세요.
          </p>
        )}
        {apprFailed && (
          <p className="alert" role="alert">
            결재란 설정을 읽지 못해서 결재란 없이 인쇄돼요. 닫고 다시 열어 주세요.
          </p>
        )}
        {truncated && (
          <p className="alert" role="alert">
            너무 많아서 최근 {n.toLocaleString()}건만 실었어요. 기간을 나눠서 인쇄해 주세요.
          </p>
        )}
        {rows && (
          <article className={`paper ${land ? "land" : "port"}`} aria-label="보건 상담 일지">
            <div className="ph">
              <div>
                <h1 className="pt">보건 상담 일지</h1>
                <div className="ps">
                  {school ? `${school} 보건실 · ` : ""}
                  {dot(job.range.from)} ~ {dot(job.range.to - 1)}
                  {job.conditions ? ` · ${job.conditions}` : ""}
                </div>
              </div>
              <div className="phr">
                {appr?.on && <ApprovalBox labels={appr.labels} />}
                <div className="pr">
                  <div>
                    총 {rows.length.toLocaleString()}건
                    {byCat.map(([c, k]) => ` · ${c} ${k}`).join("")}
                  </div>
                  <div>
                    출력 {dot(now)} {pad(new Date(now).getHours())}:{pad(new Date(now).getMinutes())}
                  </div>
                </div>
              </div>
            </div>
            {rows.length === 0 ? (
              <p className="pempty">이 조건에 맞는 기록이 없어요.</p>
            ) : (
              <table className="ptab">
                <colgroup>
                  <col style={{ width: land ? 104 : 74 }} />
                  <col style={{ width: 72 }} />
                  <col style={{ width: 60 }} />
                  <col style={{ width: 40 }} />
                  <col style={{ width: land ? 104 : 76 }} />
                  <col style={{ width: land ? 104 : 76 }} />
                  <col />
                  <col style={{ width: land ? 132 : 92 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>일시</th>
                    <th>학년반번호</th>
                    <th>이름</th>
                    <th>성별</th>
                    <th>분류</th>
                    <th>주호소</th>
                    <th>상담 내용</th>
                    <th>조치</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{when(r.occurred_at)}</td>
                      <td className="nw">{seatShort(r.student)}</td>
                      <td>{r.student.name}</td>
                      <td>{sexLabel(r.student.sex)}</td>
                      <td>{r.categories.join(", ")}</td>
                      <td>{r.chief_complaint ?? ""}</td>
                      <td className="pre">{r.body}</td>
                      <td>
                        {r.actions.join(", ")}
                        {r.action_memo ? ` (${r.action_memo})` : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="pfoot">이 문서에는 학생 건강 정보가 들어 있어요. 보관에 주의해 주세요.</p>
          </article>
        )}
      </main>

      <footer className="pv-bar">
        <div className="pv-seg" role="radiogroup" aria-label="용지 방향">
          <button type="button" role="radio" aria-checked={land} onClick={() => setLand(true)}>
            A4 가로
          </button>
          <button type="button" role="radio" aria-checked={!land} onClick={() => setLand(false)}>
            A4 세로
          </button>
        </div>
        <span className="muted">PDF는 프린터에서 ‘Microsoft Print to PDF’를 고르면 돼요</span>
        <button type="button" className="b1 pv-go" disabled={!rows || rows.length === 0} onClick={() => window.print()}>
          {PRINTER}
          인쇄 <Kbd light>Ctrl+P</Kbd>
        </button>
      </footer>
    </div>
  );
}
