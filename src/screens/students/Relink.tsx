import { useState } from "react";
import { api, seatLabel, type LinkOptions, type Student } from "../../api";

const seatOr = (s: Student) => seatLabel(s) || "번호 없음";

function Choice(props: { checked: boolean; title: string; note: string; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={props.checked} className="loc" onClick={props.onPick}>
      <span className="rd" aria-hidden="true" />
      <span className="lt">
        <span>{props.title}</span>
        <span className="muted small">{props.note}</span>
      </span>
    </button>
  );
}

function linkNote({ student, linked_to }: LinkOptions["options"][number], current: Student | null): string {
  if (student.id === current?.id) return "지금 이 학생과 이어져 있어요";
  return linked_to ? `지금 ${seatOr(linked_to)} ${linked_to.name}과 이어져 있어요` : "이어진 학생 없음";
}

/** 이미 다른 학생과 이어진 학생을 고르면 둘이 맞바뀐다 */
function SwapNote(props: { other: Student; current: Student | null }) {
  const { other, current } = props;
  return (
    <p className="rl-note">
      저장하면 {seatOr(other)} {other.name} 학생은 {current ? `${seatOr(current)} 학생과 이어져요` : "이어진 학생이 없어져요"}. 상담 기록은 옮겨지지 않아요.
    </p>
  );
}

/** 잘못 이은 지난 학년도 학생 바로잡기 (12-20 김지안). 줄 아래로 펼쳐서 작년 같은 이름 학생 중에 고른다 */
export function Relink(props: { student: Student; links: LinkOptions; onCancel: () => void; onDone: () => void }) {
  const { student } = props;
  const { current, options } = props.links;
  const [pick, setPick] = useState<number | null>(current?.id ?? null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const unchanged = pick === (current?.id ?? null);
  const swap = options.find((o) => o.student.id === pick)?.linked_to;

  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      await api.studentRelink(student.id, pick);
      props.onDone();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <div className="relink">
      <p className="rl-q">
        {student.school_year - 1}학년도의 어느 {student.name} 학생과 같은 학생인가요?
      </p>
      <div className="locs" role="radiogroup" aria-label="지난 학년도 학생">
        {options.map((o) => (
          <Choice key={o.student.id} checked={pick === o.student.id} title={seatOr(o.student)} note={linkNote(o, current)} onPick={() => setPick(o.student.id)} />
        ))}
        <Choice checked={pick === null} title="같은 학생이 없어요" note="새로 온 학생으로 둬요" onPick={() => setPick(null)} />
      </div>
      {swap && !unchanged && <SwapNote other={swap} current={current} />}
      <div className="xbtns">
        {failed && <span className="err2" role="alert">바꾸지 못했어요. 다시 해 주세요.</span>}
        <button type="button" className="lnk mute" onClick={props.onCancel}>
          취소
        </button>
        <button type="button" className="b1 sm" disabled={busy || unchanged} onClick={() => void save()}>
          저장
        </button>
      </div>
    </div>
  );
}
