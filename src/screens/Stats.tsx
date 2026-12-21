import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, currentSchoolYear, type StatClass, type StatCount, type Stats as S } from "../api";
import { type ShowToast } from "../components/Ui";
import { Count } from "./listMotion";

/** 학년도 달 순서 3월 ~ 다음 해 2월 */
const MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2];

function rangeOf(year: number, month: number | null): { from: number; to: number } {
  if (month === null) return { from: new Date(year, 2, 1).getTime(), to: new Date(year + 1, 2, 1).getTime() };
  const y = month >= 3 ? year : year + 1;
  return { from: new Date(y, month - 1, 1).getTime(), to: new Date(y, month, 1).getTime() };
}

/**
 * UI-14 통계 (PRD v0.5 FR-J05). 학년도와 달을 고르면 상담 분류별·조치별·반별 건수와 학생 수, 응급 후송 건수를 표로 본다.
 * 한 기록에 분류가 여럿이면 분류마다 하나씩 센다. 휴지통 기록은 빼고 센다. 그래프 대신 표 안 가는 막대만 (12-21 정리:
 * 기간 한 줄 → 요약 한 장 → 분류·조치 → 학년별 카드. 숫자는 세어 바뀌고 막대는 미끄러진다, 움직임 줄이기면 바로)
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
      {/* 기간 한 줄: 큰 범위(학년도) → 작은 범위(달). 일지 목록 기간 탭과 같은 모양 */}
      <div className="lbar stbar">
        <span className="stperiod">
          <label className="stsel">
            <select className="in" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="학년도">
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}학년도
                </option>
              ))}
            </select>
          </label>
          <span className="tabs2 sttabs" role="tablist" aria-label="달">
            <button type="button" role="tab" aria-selected={month === null} onClick={() => setMonth(null)}>
              1년 전체
            </button>
            {MONTHS.map((m) => (
              <button key={m} type="button" role="tab" aria-selected={month === m} onClick={() => setMonth(m)}>
                {m}월
              </button>
            ))}
          </span>
        </span>
      </div>
      <div className="msum stsum">
        <span>{month === null ? `${year}학년도 1년 (3월~다음 해 2월)` : `${year}학년도 ${month}월`}</span>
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
          {/* 한 장에 큰 숫자 셋. 기간을 바꾸면 옛 값에서 새 값으로 세어 간다 (처음은 0부터) */}
          <div className="sthero" role="group" aria-label="요약">
            <div className="sth">
              <span className="stk">상담</span>
              <span className="stv">
                <Count n={st.records} from={0} comma />
                <small>건</small>
              </span>
            </div>
            <div className="sth">
              <span className="stk">상담한 학생</span>
              <span className="stv">
                <Count n={st.students} from={0} comma />
                <small>명</small>
              </span>
            </div>
            <div className="sth">
              <span className="stk">응급 후송</span>
              <span className="stv">
                <Count n={st.transports} from={0} comma />
                <small>건</small>
              </span>
            </div>
          </div>
          <div className="stgrid">
            <CountTable title="상담 분류별" rows={st.by_category} note="한 기록에 분류가 여럿이면 각각 셉니다" />
            <CountTable title="조치별" rows={st.by_action} />
          </div>
          <ClassCards rows={st.by_class} />
        </>
      )}
    </>
  );
}

/** 막대 한 줄의 폭. 기간을 바꾸면 옛 길이에서 새 길이로 미끄러지고, 처음 그릴 때는 0에서 찬다 */
const barStyle = (n: number, max: number, i: number) => ({ "--w": `${max ? Math.max(n ? 2 : 0, (n / max) * 100) : 0}%`, "--i": i }) as CSSProperties;

function CountTable(props: { title: string; rows: StatCount[]; note?: string }) {
  const max = Math.max(0, ...props.rows.map((r) => r.records));
  return (
    <section className="stbox" aria-label={props.title}>
      <h2 className="sg">{props.title}</h2>
      <div className="stcard2" role="table">
        <div className="srow2 shead" role="row">
          <span role="columnheader" className="c-k">항목</span>
          <span role="columnheader" className="c-n">건수</span>
          <span role="columnheader" className="c-n">학생</span>
        </div>
        {props.rows.map((r, i) => (
          <div key={r.name} className={`srow2 ${r.records === 0 ? "zero" : ""}`} role="row" style={{ "--i": i } as CSSProperties}>
            <span role="cell" className="c-k">
              <span className="nm">{r.name}</span>
              <span className="sbar" aria-hidden="true">
                <i className={max > 0 && r.records === max ? "top" : undefined} style={barStyle(r.records, max, i)} />
              </span>
            </span>
            <span role="cell" className="c-n">
              <Count n={r.records} from={0} comma />
            </span>
            <span role="cell" className="c-n sub">
              <Count n={r.students} from={0} comma />
            </span>
          </div>
        ))}
      </div>
      {props.note && <p className="muted small stnote">{props.note}</p>}
    </section>
  );
}

type Grade = { grade: number; records: number; students: number; classes: StatClass[] };

/** 반별 방문: 학년마다 카드 하나(머리에 학년 합계), 그 안에 반별 줄. 학년·반을 모르는 기록은 아래 한 줄 */
function ClassCards(props: { rows: StatClass[] }) {
  const { grades, loose } = useMemo(() => {
    const map = new Map<number, Grade>();
    const loose = { records: 0, students: 0 };
    for (const r of props.rows) {
      if (r.grade == null) {
        loose.records += r.records;
        loose.students += r.students;
        continue;
      }
      const g = map.get(r.grade) ?? { grade: r.grade, records: 0, students: 0, classes: [] };
      g.records += r.records;
      g.students += r.students;
      g.classes.push(r);
      map.set(r.grade, g);
    }
    return { grades: [...map.values()].sort((a, b) => a.grade - b.grade), loose };
  }, [props.rows]);
  const max = Math.max(0, ...props.rows.filter((r) => r.grade != null).map((r) => r.records));
  return (
    <section className="stbox" aria-label="반별 방문">
      <h2 className="sg">반별 방문</h2>
      {grades.length === 0 && loose.records === 0 ? (
        <p className="muted stnote">이 기간에 상담 기록이 없어요.</p>
      ) : (
        <>
          <div className="stgrades">
            {grades.map((g, gi) => (
              <div key={g.grade} className="stcard2 stgrade" role="table" aria-label={`${g.grade}학년`} style={{ "--i": gi } as CSSProperties}>
                <div className="sghead" role="row">
                  <span role="rowheader" className="gname">
                    {g.grade}학년
                  </span>
                  <span role="cell" className="gsum">
                    <b>
                      <Count n={g.records} from={0} comma />
                    </b>
                    건 · 학생 <Count n={g.students} from={0} comma />명
                  </span>
                </div>
                {g.classes.map((c, i) => (
                  <div key={`${c.class_no}`} className="srow2" role="row" style={{ "--i": gi * 4 + i } as CSSProperties}>
                    <span role="cell" className="c-k">
                      <span className="nm">{c.class_no == null ? "반 없음" : `${c.class_no}반`}</span>
                      <span className="sbar" aria-hidden="true">
                        <i className={max > 0 && c.records === max ? "top" : undefined} style={barStyle(c.records, max, gi * 4 + i)} />
                      </span>
                    </span>
                    <span role="cell" className="c-n">
                      <Count n={c.records} from={0} comma />
                    </span>
                    <span role="cell" className="c-n sub">
                      <Count n={c.students} from={0} comma />명
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          {loose.records > 0 && (
            <p className="muted small stnote">
              학년·반을 모르는 기록 {loose.records.toLocaleString()}건 (학생 {loose.students.toLocaleString()}명)은 위 학년에 넣지 않았어요
            </p>
          )}
        </>
      )}
    </section>
  );
}
