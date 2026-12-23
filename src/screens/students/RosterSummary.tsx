import { useState } from "react";
import type { YearCount } from "../../api";
import { AddMenu } from "../../components/AddMenu";
import { CHEV_D, useEsc } from "../../components/Ui";

function YearMenu(props: { years: YearCount[]; value: number; onPick: (y: number) => void; onClose: () => void }) {
  useEsc(props.onClose);
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop menu yearmenu" role="listbox" aria-label="학년도">
        {props.years.map((y) => (
          <button key={y.school_year} type="button" role="option" aria-selected={y.school_year === props.value} onClick={() => props.onPick(y.school_year)}>
            <span>{y.school_year}학년도</span>
            <span className="muted small">{y.enrolled + y.inactive}명</span>
          </button>
        ))}
      </div>
    </>
  );
}

function YearSelect(props: { years: YearCount[]; value: number; onPick: (y: number) => void }) {
  const [open, setOpen] = useState(false);
  const pick = (y: number) => {
    setOpen(false);
    props.onPick(y);
  };
  return (
    <span className="ysel">
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <b>{props.value}학년도</b> {CHEV_D}
      </button>
      {open && <YearMenu years={props.years} value={props.value} onPick={pick} onClose={() => setOpen(false)} />}
    </span>
  );
}

function AddStudent(props: { onOne: () => void; onImport: () => void }) {
  const [open, setOpen] = useState(false);
  const choose = (then: () => void) => () => {
    setOpen(false);
    then();
  };
  return (
    <span className="addw">
      <button type="button" className={`tlink ${open ? "on" : ""}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">+</span> 학생 추가 {CHEV_D}
      </button>
      {open && (
        <AddMenu
          className="addmenu"
          onClose={() => setOpen(false)}
          items={[
            { title: "한 명 추가", note: "전입생, 명부에 빠진 학생", onPick: choose(props.onOne) },
            { title: "엑셀 명부 가져오기", note: "새 학년도 명부, 여러 명 한꺼번에", onPick: choose(props.onImport) },
          ]}
        />
      )}
    </span>
  );
}

/** 요약 줄: 학년도 고르기, 지금 보이는 학생 수, 전출·졸업 보기, 학생 추가 */
export function RosterSummary(props: {
  years: YearCount[];
  year: number;
  onYear: (y: number) => void;
  /** 찾는 말 (앞뒤 빈칸을 뺀 것) */
  word: string;
  count: number;
  inactive: boolean;
  onToggleInactive: () => void;
  onAddOne: () => void;
  onImport: () => void;
}) {
  const { word, inactive } = props;
  const what = word ? `‘${word}’ 찾은 학생` : inactive ? "전출·졸업" : "재학";
  const left = props.years.find((y) => y.school_year === props.year)?.inactive ?? 0;
  return (
    <div className="sumline">
      <YearSelect years={props.years} value={props.year} onPick={props.onYear} />
      <span className="bar" aria-hidden="true" />
      <span>
        {what} <b>{props.count}명</b>
      </span>
      <button type="button" className="lnk mute" onClick={props.onToggleInactive}>
        {inactive ? "재학생 보기" : `전출·졸업 ${left}명 보기`}
      </button>
      <AddStudent onOne={props.onAddOne} onImport={props.onImport} />
    </div>
  );
}
