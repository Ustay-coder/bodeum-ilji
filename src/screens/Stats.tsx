import { useEffect, useMemo, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, currentSchoolYear, type StatClass, type StatCount, type Stats as S } from "../api";
import { type ShowToast } from "../components/Ui";

/** 학년도 달 순서 3월 ~ 다음 해 2월 */
const MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];

function rangeOf(year: number, month: number | null): { from: number; to: number } {
  if (month === null) return { from: new Date(year, 2, 1).getTime(), to: new Date(year + 1, 2, 1).getTime() };
  const y = month >= 3 ? year : year + 1;
  return { from: new Date(y, month - 1, 1).getTime(), to: new Date(y, month, 1).getTime() };
}

/**
 * UI-14 통계 (PRD v0.5 FR-J05). 학년도와 달을 고르면 상담 분류별·조치별·반별 건수와 학생 수, 응급 후송 건수를 표로 본다.
 * 한 기록에 분류가 여럿이면 분류마다 하나씩 센다. 휴지통 기록은 빼고 센다. 그래프는 없다.
 */
export function Stats(props: { toast: ShowToast }) {
  const cur = currentSchoolYear();
  const [years, setYears] = useState<number[]>([cur]);
  const [year, setYear] = useState(cur);
  const [month, setMonth] = useState<number | null>(null);
  const [st, setSt] = useState<S | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .schoolYears()
      .then((ys) => setYears([...new Set([cur, ...ys.map((y) => y.school_year)])].sort((a, b) => b - a)))
      .catch(() => undefined);
  }, [cur]);
  useEffect(() => {
    const r = rangeOf(year, month);
    let live = true;
    api
      .stats(r.from, r.to)
      .then((s) => live && setSt(s))
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [year, month]);

  const period = `${year}학년도${month === null ? "" : ` ${month}월`}`;
  async function exportXlsx() {
    const path = await save({ defaultPath: `보건실통계_${period.replace(/\s/g, "_")}.xlsx`, filters: [{ name: "엑셀", extensions: ["xlsx"] }] }).catch(() => null);
    if (!path) return;
    const r = rangeOf(year, month);
    api
      .statsExport(r.from, r.to, period, path)
      .then(() => props.toast({ title: `${period} 통계를 엑셀로 저장했어요`, ms: 3000 }))
      .catch(() => props.toast({ title: "저장하지 못했어요", detail: "다른 곳을 골라 다시 저장해 주세요", ms: 4000 }));
  }

  if (error)
    return (
      <p className="alert" role="alert">
        통계를 불러오지 못했어요.
      </p>
    );

  return (
    <>
      <h1 className="h1">통계</h1>
      <div className="msum stbar">
        <label className="stsel">
          <select className="in" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="학년도">
            {years.map((y) => (
              <option key={y} value={y}>
                {y}학년도
              </option>
            ))}
          </select>
        </label>
        <span className="pillrow" role="radiogroup" aria-label="달">
          <button type="button" role="radio" className="pill2" aria-checked={month === null} onClick={() => setMonth(null)}>
            1년 전체
          </button>
          {MONTHS.map((m) => (
            <button key={m} type="button" role="radio" className="pill2 sm" aria-checked={month === m} onClick={() => setMonth(m)}>
              {m}월
            </button>
          ))}
        </span>
        <span className="msum-r">
          <button type="button" className="tlink plain" onClick={exportXlsx}>
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
            </svg>
            엑셀로 저장
          </button>
        </span>
      </div>
      {st && (
        <>
          <div className="stcards">
            <div className="stcard">
              <span className="stk">상담</span>
              <span className="stv">
                {st.records.toLocaleString()}
                <small>건</small>
              </span>
              <span className="sts">학생 {st.students.toLocaleString()}명</span>
            </div>
            <div className="stcard">
              <span className="stk">응급 후송</span>
              <span className="stv">
                {st.transports.toLocaleString()}
                <small>건</small>
              </span>
              <span className="sts">응급 후송 기록 기준</span>
            </div>
          </div>
          <div className="stgrid">
            <CountTable title="상담 분류별" rows={st.by_category} note="한 기록에 분류가 여럿이면 각각 셉니다" />
            <CountTable title="조치별" rows={st.by_action} />
          </div>
          <ClassTable rows={st.by_class} />
        </>
      )}
    </>
  );
}

function CountTable(props: { title: string; rows: StatCount[]; note?: string }) {
  return (
    <section className="stbox" aria-label={props.title}>
      <h2 className="sg">{props.title}</h2>
      <div className="mtable sttable" role="table">
        <div className="mrow mhead" role="row">
          <span role="columnheader" className="c-k">항목</span>
          <span role="columnheader" className="c-n">건수</span>
          <span role="columnheader" className="c-n">학생 수</span>
        </div>
        {props.rows.map((r) => (
          <div key={r.name} className={`mrow ${r.records === 0 ? "zero" : ""}`} role="row">
            <span role="cell" className="c-k">{r.name}</span>
            <span role="cell" className="c-n">{r.records.toLocaleString()}</span>
            <span role="cell" className="c-n sub">{r.students.toLocaleString()}</span>
          </div>
        ))}
      </div>
      {props.note && <p className="muted small stnote">{props.note}</p>}
    </section>
  );
}

const classLabel = (c: StatClass) =>
  c.grade == null ? "학년·반 없음" : c.class_no == null ? `${c.grade}학년 (반 없음)` : `${c.grade}학년 ${c.class_no}반`;

/** 반별 방문 수. 학년마다 끝에 학년 합계 줄 */
function ClassTable(props: { rows: StatClass[] }) {
  const lines = useMemo(() => {
    const out: { key: string; label: string; records: number; students: number; total?: boolean }[] = [];
    let g: number | null | undefined;
    let sum = { records: 0, students: 0, n: 0 };
    const flush = () => {
      if (g != null && sum.n > 1) out.push({ key: `t${g}`, label: `${g}학년 합계`, records: sum.records, students: sum.students, total: true });
    };
    for (const r of props.rows) {
      if (r.grade !== g) {
        flush();
        g = r.grade;
        sum = { records: 0, students: 0, n: 0 };
      }
      sum = { records: sum.records + r.records, students: sum.students + r.students, n: sum.n + 1 };
      out.push({ key: `${r.grade}-${r.class_no}`, label: classLabel(r), records: r.records, students: r.students });
    }
    flush();
    return out;
  }, [props.rows]);
  return (
    <section className="stbox" aria-label="반별 방문">
      <h2 className="sg">반별 방문</h2>
      {lines.length === 0 ? (
        <p className="muted stnote">이 기간에 상담 기록이 없어요.</p>
      ) : (
        <div className="mtable sttable" role="table">
          <div className="mrow mhead" role="row">
            <span role="columnheader" className="c-k">학년·반</span>
            <span role="columnheader" className="c-n">방문 건수</span>
            <span role="columnheader" className="c-n">학생 수</span>
          </div>
          {lines.map((l) => (
            <div key={l.key} className={`mrow ${l.total ? "total" : ""}`} role="row">
              <span role="cell" className="c-k">{l.label}</span>
              <span role="cell" className="c-n">{l.records.toLocaleString()}</span>
              <span role="cell" className="c-n sub">{l.students.toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
