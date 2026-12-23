import { useMemo, useState } from "react";
import { seatLabel, statusLabel, type RosterRow, type Student } from "../api";
import { EmptyCard, ICON_FIND, ICON_PEOPLE, type ShowToast } from "../components/Ui";
import { AddOne } from "./students/AddOne";
import { ClassCards } from "./students/ClassCards";
import { RosterBar } from "./students/RosterBar";
import { RosterSummary } from "./students/RosterSummary";
import { matches } from "./students/search";
import { StudentPanel } from "./students/StudentPanel";
import { useRoster } from "./students/useRoster";

/** 명부가 하나도 없을 때 */
function NoRoster(props: { onImport: () => void; onAddOne: () => void }) {
  return (
    <EmptyCard icon={ICON_PEOPLE} title="아직 명부가 없어요" sub="나이스에서 받은 학생 명부 엑셀을 가져오면 학년·반별로 정리돼요">
      <button type="button" className="b1 sm" onClick={props.onImport}>
        엑셀 명부 가져오기
      </button>
      <button type="button" className="b2 sm" onClick={props.onAddOne}>
        한 명 추가
      </button>
    </EmptyCard>
  );
}

/** 명부는 있는데 보여 줄 학생이 없을 때 */
function NobodyShown(props: { searching: boolean; inactive: boolean }) {
  if (props.searching) return <EmptyCard icon={ICON_FIND} title="찾는 학생이 없어요" sub="이름, 초성, 2-3-15 처럼 찾아 보세요" />;
  return <EmptyCard icon={ICON_FIND} title={props.inactive ? "전출·졸업한 학생이 없어요" : "이 학년에는 학생이 없어요"} />;
}

const savedToast = (s: Student): Parameters<ShowToast>[0] => ({
  title: `${s.name} 학생 정보를 고쳤어요`,
  detail: s.status !== "enrolled" ? `${statusLabel(s.status)}으로 바꿨어요. 상담 기록은 그대로 있어요` : undefined,
  ms: 3500,
});

/** 찾는 말이 있으면 모든 학년에서, 없으면 고른 학년(0은 전체)만 */
const pickRows = (rows: RosterRow[], grade: number, word: string) =>
  rows.filter((r) => (word ? matches(r, word) : grade === 0 || r.student.grade === grade));

/**
 * UI-07 학생 명부 (사이드바, 12-19 김지안): 학년 탭 + 검색, 요약 줄(학년도·재학·전출/졸업·학생 추가),
 * 반별 카드. 줄을 누르면 오른쪽 패널(정보·상담 건수·이력). 학생은 지우지 않고 전출·졸업으로만 처리.
 */
export function Students(props: { toast: ShowToast; onImport: () => void; onHistory: (studentId: number) => void; initialYear?: number }) {
  const { years, year, setYear, inactive, setInactive, rows, failed, reload } = useRoster(props.initialYear);
  const [grade, setGrade] = useState(0);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const word = query.trim();
  const shown = useMemo(() => pickRows(rows ?? [], grade, word), [rows, grade, word]);
  const open = rows?.find((r) => r.student.id === openId);

  const pickGrade = (g: number) => {
    setGrade(g);
    setQuery("");
  };
  const onSaved = (before: Student, s: Student) => {
    reload();
    // 재학·전출·졸업이 바뀌면 지금 목록에서 빠지므로 패널도 닫는다
    if (s.status !== before.status) setOpenId(null);
    props.toast(savedToast(s));
  };
  const onAdded = (s: Student) => {
    setAdding(false);
    setInactive(false);
    pickGrade(s.grade ?? 0);
    setYear(s.school_year);
    reload();
    props.toast({ title: `${s.name} 학생을 추가했어요`, detail: seatLabel(s), ms: 3500 });
  };
  const openExisting = (id: number) => {
    setAdding(false);
    setInactive(false);
    setOpenId(id);
  };

  return (
    <>
      <h1 className="h1">학생 명부</h1>
      {years?.length === 0 ? (
        <NoRoster onImport={props.onImport} onAddOne={() => setAdding(true)} />
      ) : (
        <>
          <RosterBar grade={grade} onGrade={pickGrade} query={query} onQuery={setQuery} />
          <RosterSummary
            years={years ?? []}
            year={year}
            onYear={(y) => {
              setYear(y);
              setOpenId(null);
            }}
            word={word}
            count={shown.length}
            inactive={inactive}
            onToggleInactive={() => {
              setInactive((v) => !v);
              setOpenId(null);
            }}
            onAddOne={() => setAdding(true)}
            onImport={props.onImport}
          />
          {failed && (
            <p className="alert" role="alert">
              명부를 불러오지 못했어요.
            </p>
          )}
          {rows && shown.length === 0 && <NobodyShown searching={word !== ""} inactive={inactive} />}
          <ClassCards rows={shown} word={word} inactive={inactive} openId={openId} onOpen={setOpenId} />
        </>
      )}
      {open && (
        <StudentPanel
          row={open}
          onClose={() => setOpenId(null)}
          onHistory={() => props.onHistory(open.student.id)}
          onSaved={(s) => onSaved(open.student, s)}
        />
      )}
      {adding && <AddOne year={year} onClose={() => setAdding(false)} onAdded={onAdded} onOpenExisting={openExisting} />}
    </>
  );
}
