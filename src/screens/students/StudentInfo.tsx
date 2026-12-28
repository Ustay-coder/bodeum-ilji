import { useEffect, useState } from "react";
import { seatLabel, sexLabel, statusLabel, type RosterRow, type Student } from "../../api";
import { PENCIL } from "../../components/Brand";
import { md } from "../../time";
import { Relink } from "./Relink";
import type { PastStudent } from "./usePastStudent";

function InfoRow(props: { label: string; value: string }) {
  return (
    <div className="drow">
      <span className="dl">{props.label}</span>
      <span className={`dv ${props.value ? "" : "none"}`}>{props.value || "비어 있음"}</span>
    </div>
  );
}

function pastYearText({ past, pastFailed }: PastStudent): string {
  if (past) return `${past.school_year}학년도 ${seatLabel(past)}`.trim();
  return pastFailed ? "불러오지 못했어요" : "이어진 학생 없음";
}

/** 지난 학년도 줄. 이어진 학생도, 이을 만한 학생도 없으면 보이지 않는다 */
function PastYearRow({ student, pastStudent }: { student: Student; pastStudent: PastStudent }) {
  const { past, pastFailed, links, reload } = pastStudent;
  const [relinking, setRelinking] = useState(false);
  useEffect(() => setRelinking(false), [student]);
  const canRelink = links !== null && links.options.length > 0;
  if (!past && !pastFailed && !canRelink) return null;
  return (
    <>
      <div className={`drow ${relinking ? "open" : ""}`}>
        <span className="dl">지난 학년도</span>
        <span className="dv lrow">
          <span className={past ? "" : "none"}>{pastYearText(pastStudent)}</span>
          {!relinking && canRelink && (
            <button type="button" className="tbtn" onClick={() => setRelinking(true)}>
              바꾸기
            </button>
          )}
        </span>
      </div>
      {relinking && links && (
        <Relink
          student={student}
          links={links}
          onCancel={() => setRelinking(false)}
          onDone={() => {
            setRelinking(false);
            reload();
          }}
        />
      )}
    </>
  );
}

function lastVisit({ last_at, last_complaint }: RosterRow): string {
  if (!last_at) return "아직 상담 기록이 없어요";
  return `최근 ${md(last_at)}${last_complaint ? ` · ${last_complaint}` : ""}`;
}

/** 패널의 보기 상태: 학생 정보, 지난 학년도, 상담 건수와 이력 */
export function StudentInfo(props: { row: RosterRow; pastStudent: PastStudent; onEdit: () => void; onHistory: () => void }) {
  const { row } = props;
  const s = row.student;
  return (
    <>
      <div className="p-record">
        <div className="p-rhead">
          <span className="p-stamp">학생 정보</span>
          <button type="button" className="tbtn" onClick={props.onEdit}>
            {PENCIL}고치기
          </button>
        </div>
        <InfoRow label="이름" value={s.name} />
        <InfoRow label="학년·반·번호" value={seatLabel(s)} />
        <InfoRow label="성별" value={sexLabel(s.sex)} />
        <InfoRow label="상태" value={statusLabel(s.status)} />
        <PastYearRow student={s} pastStudent={props.pastStudent} />
      </div>
      <div className="p-hist">
        <span>
          <span className="a">상담 {row.count}건</span>
          <span className="b">{lastVisit(row)}</span>
        </span>
        <button type="button" className="lnk" onClick={props.onHistory}>
          상담 이력 보기 →
        </button>
      </div>
    </>
  );
}
