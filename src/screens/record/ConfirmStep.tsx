import { useEffect, useRef, useState } from "react";
import { seatShort, type Lookup } from "../../api";
import { PENCIL } from "../../components/Brand";
import { StepFrame, type Form } from "./Record";

const pad = (n: number) => String(n).padStart(2, "0");
const toDate = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toTime = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
function fromParts(date: string, time: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m || !t) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

/** ⑥ 확인·저장. 일시는 여기서 고치고, 나머지는 연필로 그 단계에 간다. Ctrl+Enter 저장 */
export function ConfirmStep(props: {
  dir: "fwd" | "bwd";
  form: Form;
  cats: Lookup[];
  acts: Lookup[];
  etcAction: number | null;
  patch: (p: Partial<Form>) => void;
  onEdit: (step: number) => void;
  onBack: () => void;
  onSave: (occurredAt: number) => Promise<string | null>;
}) {
  const { form } = props;
  const at = form.occurredAt ?? Date.now();
  const [date, setDate] = useState(toDate(at));
  const [time, setTime] = useState(toTime(at));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (form.occurredAt === null) props.patch({ occurredAt: at });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const names = (ids: number[], list: Lookup[]) =>
    list.filter((l) => ids.includes(l.id)).map((l) => l.name).join(", ");
  const actText = (() => {
    const base = names(form.actionIds, props.acts);
    const memo = props.etcAction !== null && form.actionIds.includes(props.etcAction) ? form.actionMemo.trim() : "";
    return memo ? `${base} (${memo})` : base;
  })();

  async function save() {
    if (busy) return;
    const when = fromParts(date, time);
    if (when === null) {
      setError("날짜와 시각을 확인해 주세요.");
      return;
    }
    props.patch({ occurredAt: when });
    setBusy(true);
    setError(null);
    const err = await props.onSave(when);
    if (err) {
      setError(err);
      setBusy(false);
    }
  }
  saveRef.current = () => void save();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 줄이 차례로 들어오며 기록이 모인다 (--i 순서)
  const row = (i: number, label: string, value: string, step: number) => (
    <div className="crow" style={{ "--i": i } as React.CSSProperties}>
      <span className="cl">{label}</span>
      <span className={`cv ${value ? "" : "none"}`}>{value || "없음"}</span>
      <button type="button" className="pen" aria-label={`${label} 고치기`} onClick={() => props.onEdit(step)}>
        {PENCIL}
      </button>
    </div>
  );

  return (
    <StepFrame
      dir={props.dir}
      title="확인하고 저장할게요"
      onBack={props.onBack}
      next={{ label: busy ? "저장 중" : "저장", keys: "Ctrl+Enter", disabled: busy, onClick: () => void save() }}
      note={error ? <span className="err2" role="alert">{error}</span> : undefined}
    >
      <div className="ctable assemble">
        {row(
          0,
          "학생",
          form.students.map((s) => (seatShort(s) ? `${s.name} (${seatShort(s)})` : s.name)).join(", "),
          0,
        )}
        <div className="crow" style={{ "--i": 1 } as React.CSSProperties}>
          <span className="cl">일시</span>
          <span className="cv when">
            <input type="date" aria-label="상담 날짜" value={date} onChange={(e) => setDate(e.target.value)} />
            <input type="time" aria-label="상담 시각" value={time} onChange={(e) => setTime(e.target.value)} />
          </span>
        </div>
        {row(2, "분류", names(form.categoryIds, props.cats), 1)}
        {row(3, "주호소", form.complaint.trim(), 2)}
        {row(4, "상담 내용", form.body.trim(), 3)}
        {row(5, "조치", actText, 4)}
      </div>
      {form.students.length > 1 && (
        <p className="helper">학생 {form.students.length}명에게 같은 내용으로 한 건씩 저장돼요. 저장한 뒤 학생별로 고칠 수 있어요.</p>
      )}
    </StepFrame>
  );
}
