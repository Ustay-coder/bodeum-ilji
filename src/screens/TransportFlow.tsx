import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, seatShort, TRANSPORT_METHODS, type Student, type Transport } from "../api";
import { CHECK, Kbd, PENCIL } from "../components/Brand";
import { useLeave } from "../components/leave";
import { Steps } from "../components/Steps";
import { EMPTY, StepFrame, inField, type Form } from "./record/Record";
import { StudentStep } from "./record/StudentStep";
import { play, snapshot, type Leaving } from "./record/motion";
import { reducedMotion } from "./onboarding/motion";

export const TRANSPORT_STEPS = ["학생", "증상", "응급 처치", "이송", "결과", "확인"];

type TForm = {
  student: Student | null;
  symptom: string;
  firstAid: string;
  hospital: string;
  method: string;
  result: string;
  occurredAt: number | null;
};

const len = (s: string) => [...s].length;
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

/**
 * 응급 후송 기록 추가 (PRD v0.5 FR-J03, 12-21 김지안 "상담 기록 추가하는 것처럼"):
 * ① 학생 → ② 증상 → ③ 응급 처치 → ④ 이송(병원·방법) → ⑤ 결과 → ⑥ 확인·저장.
 * 상담 기록과 같은 단계 화면(사이드바는 접힘, 한 화면에 한 가지). 학생 고르기는 상담 기록 ①을 그대로 쓰되 한 명만.
 * 결과는 다녀온 뒤 적어도 된다(목록에서 줄을 눌러 오른쪽 패널에서 채움). 일시는 ⑥에서 고친다.
 */
export function TransportFlow(props: { onClose: () => void; onSaved: (t: Transport) => void }) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"fwd" | "bwd">("fwd");
  const [f, setF] = useState<TForm>({ student: null, symptom: "", firstAid: "", hospital: "", method: "", result: "", occurredAt: null });
  const patch = useCallback((p: Partial<TForm>) => setF((x) => ({ ...x, ...p })), []);

  const root = useRef<HTMLDivElement>(null);
  const leaving = useRef<Leaving | null>(null);
  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(5, to));
      if (next !== step) leaving.current = snapshot(root.current, step, next, [3]);
      setDir(to >= step ? "fwd" : "bwd");
      setStep(next);
    },
    [step],
  );
  useLayoutEffect(() => {
    const l = leaving.current;
    leaving.current = null;
    if (l && root.current) play(root.current, l);
  }, [step]);

  useLeave({
    ask: () =>
      f.student || f.symptom || f.firstAid || f.hospital || f.method || f.result
        ? { title: "응급 후송 기록을 그만 쓸까요?", sub: "이 기록은 임시 저장되지 않아서, 지금 나가면 쓴 내용이 지워져요." }
        : null,
  });

  const students = f.student ? [f.student] : [];
  // 상담 기록 ①을 그대로 쓰려고 학생만 담은 Form으로 건넨다
  const studentForm: Form = { ...EMPTY, students };

  async function save(at: number): Promise<string | null> {
    if (!f.student) {
      go(0);
      return null;
    }
    try {
      const t = await api.transportCreate({
        occurred_at: at,
        student_id: f.student.id,
        student_name: f.student.name,
        grade: null,
        class_no: null,
        symptom: f.symptom,
        first_aid: f.firstAid,
        hospital: f.hospital,
        method: f.method,
        result: f.result,
      });
      props.onSaved(t);
      return null;
    } catch {
      return "저장하지 못했어요. 입력한 내용은 그대로 있으니 다시 저장해 주세요.";
    }
  }

  return (
    <div className="rec" ref={root}>
      <header className="rec-top">
        <span />
        <Steps label="응급 후송 기록 단계" labels={TRANSPORT_STEPS} current={step} onGo={(i) => (i === 0 || f.student ? go(i) : undefined)} />
        <div className="right">
          <button type="button" onClick={props.onClose}>
            닫기
          </button>
        </div>
      </header>
      {step === 0 && (
        <StudentStep
          key="t0"
          dir={dir}
          form={studentForm}
          patch={(p) => p.students && patch({ student: p.students[0] ?? null })}
          onNext={() => go(1)}
          title="누구를 병원으로 보내나요?"
          single
        />
      )}
      {step === 1 && (
        <AreaStep
          key="t1"
          dir={dir}
          students={students}
          title="어떤 증상이었나요?"
          lead="어디가 어떻게 아팠는지 짧게 적어요"
          label="증상"
          max={500}
          value={f.symptom}
          onChange={(v) => patch({ symptom: v })}
          placeholder="예: 체육 시간에 넘어져 오른 손목이 부어오름"
          onBack={() => go(0)}
          onNext={() => go(2)}
        />
      )}
      {step === 2 && (
        <AreaStep
          key="t2"
          dir={dir}
          students={students}
          title="어떤 응급 처치를 했나요?"
          lead="보건실에서 한 조치를 적어요"
          label="응급 처치"
          max={500}
          value={f.firstAid}
          onChange={(v) => patch({ firstAid: v })}
          placeholder="예: 냉찜질, 부목 고정, 보호자 연락"
          onBack={() => go(1)}
          onNext={() => go(3)}
        />
      )}
      {step === 3 && <MoveStep key="t3" dir={dir} students={students} f={f} patch={patch} onBack={() => go(2)} onNext={() => go(4)} />}
      {step === 4 && (
        <AreaStep
          key="t4"
          dir={dir}
          students={students}
          title="결과를 적어 주세요"
          lead="다녀온 뒤 적어도 돼요. 비우고 넘어가면 목록에 ‘결과 적기’로 남아요"
          label="결과"
          max={1000}
          value={f.result}
          onChange={(v) => patch({ result: v })}
          placeholder="예: 골절 진단, 깁스 후 귀가, 다음 날 등교"
          onBack={() => go(3)}
          onNext={() => {
            if (f.occurredAt === null) patch({ occurredAt: Date.now() });
            go(5);
          }}
        />
      )}
      {step === 5 && <ConfirmT key="t5" dir={dir} f={f} patch={patch} onEdit={go} onBack={() => go(4)} onSave={save} />}
    </div>
  );
}

/** ②③⑤ 여러 줄 글. Enter는 줄바꿈, Ctrl+Enter 다음. 비워도 된다 */
function AreaStep(props: {
  dir: "fwd" | "bwd";
  students: Student[];
  title: string;
  lead: string;
  label: string;
  max: number;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  onBack: () => void;
  onNext: () => void;
}) {
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      props.onNext();
    }
  };
  return (
    <StepFrame
      dir={props.dir}
      students={props.students}
      title={props.title}
      lead={props.lead}
      onBack={props.onBack}
      next={{ label: "다음", keys: "Ctrl+Enter", onClick: props.onNext }}
    >
      <div className="tbox short">
        <textarea
          autoFocus
          aria-label={props.label}
          maxLength={props.max}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          onKeyDown={onKey}
          placeholder={props.placeholder}
        />
        <span className="cnt">
          {len(props.value)} / {props.max.toLocaleString()}
        </span>
      </div>
      <p className="helper">
        <span><Kbd>Enter</Kbd> 줄바꿈</span>
        <span><Kbd>Ctrl+Enter</Kbd> 다음</span>
      </p>
    </StepFrame>
  );
}

/** ④ 이송: 병원 이름(한 줄) + 이송 방법 타일 하나 (숫자 키 1~4). Enter 다음 */
function MoveStep(props: {
  dir: "fwd" | "bwd";
  students: Student[];
  f: TForm;
  patch: (p: Partial<TForm>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const tiles = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const choose = (i: number) => {
    const m = TRANSPORT_METHODS[i];
    const p = latest.current;
    p.patch({ method: p.f.method === m ? "" : m });
    if (!reducedMotion()) tiles.current?.children[i]?.animate([{ transform: "scale(.96)" }, { transform: "none" }], { duration: 150, easing: "ease-out" });
  };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.ctrlKey) {
        e.preventDefault();
        latest.current.onNext();
        return;
      }
      if (inField(e) || e.ctrlKey || e.altKey || e.metaKey) return;
      const n = Number.parseInt(e.key, 10);
      if (n >= 1 && n <= TRANSPORT_METHODS.length) {
        e.preventDefault();
        choose(n - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <StepFrame
      dir={props.dir}
      students={props.students}
      title="어디로, 어떻게 보냈나요?"
      lead="모르면 비워도 돼요"
      onBack={props.onBack}
      next={{ label: "다음", keys: "Enter", onClick: props.onNext }}
    >
      <label className="uline">
        <input
          autoFocus
          aria-label="이송 병원"
          maxLength={50}
          value={props.f.hospital}
          onChange={(e) => props.patch({ hospital: e.target.value })}
          placeholder="병원 이름"
        />
      </label>
      <div className="tiles" role="radiogroup" aria-label="이송 방법" ref={tiles} style={{ marginTop: 20 }}>
        {TRANSPORT_METHODS.map((m, i) => (
          <button type="button" key={m} role="radio" className="tile" aria-checked={props.f.method === m} aria-pressed={props.f.method === m} onClick={() => choose(i)}>
            <span className="no">{i + 1}</span>
            <span>{m}</span>
            <span className="tick">{CHECK}</span>
          </button>
        ))}
      </div>
      <p className="helper">
        <span><Kbd>1~4</Kbd> 이송 방법</span>
        <span><Kbd>Enter</Kbd> 다음</span>
      </p>
    </StepFrame>
  );
}

/** ⑥ 확인·저장. 일시는 여기서 고치고, 나머지는 연필로 그 단계에 간다. Ctrl+Enter 저장 */
function ConfirmT(props: {
  dir: "fwd" | "bwd";
  f: TForm;
  patch: (p: Partial<TForm>) => void;
  onEdit: (step: number) => void;
  onBack: () => void;
  onSave: (at: number) => Promise<string | null>;
}) {
  const { f } = props;
  const at = f.occurredAt ?? Date.now();
  const [date, setDate] = useState(toDate(at));
  const [time, setTime] = useState(toTime(at));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveRef = useRef<() => void>(() => undefined);

  async function save() {
    if (busy) return;
    const when = fromParts(date, time);
    if (when === null) return setError("날짜와 시각을 확인해 주세요.");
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
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const row = (i: number, label: string, value: string, step: number) => (
    <div className="crow" style={{ "--i": i } as React.CSSProperties}>
      <span className="cl">{label}</span>
      <span className={`cv ${value ? "" : "none"}`}>{value || (step === 4 ? "다녀온 뒤 적기" : "없음")}</span>
      <button type="button" className="pen" aria-label={`${label} 고치기`} onClick={() => props.onEdit(step)}>
        {PENCIL}
      </button>
    </div>
  );
  const s = f.student;
  return (
    <StepFrame
      dir={props.dir}
      title="확인하고 저장할게요"
      onBack={props.onBack}
      next={{ label: busy ? "저장 중" : "저장", keys: "Ctrl+Enter", disabled: busy, onClick: () => void save() }}
      note={error ? <span className="err2" role="alert">{error}</span> : undefined}
    >
      <div className="ctable assemble">
        {row(0, "학생", s ? (seatShort(s) ? `${s.name} (${seatShort(s)})` : s.name) : "", 0)}
        <div className="crow" style={{ "--i": 1 } as React.CSSProperties}>
          <span className="cl">일시</span>
          <span className="cv when">
            <input type="date" aria-label="후송 날짜" value={date} onChange={(e) => setDate(e.target.value)} />
            <input type="time" aria-label="후송 시각" value={time} onChange={(e) => setTime(e.target.value)} />
          </span>
        </div>
        {row(2, "증상", f.symptom.trim(), 1)}
        {row(3, "응급 처치", f.firstAid.trim(), 2)}
        {row(4, "이송", [f.hospital.trim(), f.method].filter(Boolean).join(" · "), 3)}
        {row(5, "결과", f.result.trim(), 4)}
      </div>
    </StepFrame>
  );
}
