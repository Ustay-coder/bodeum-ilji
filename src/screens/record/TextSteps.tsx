import { useState, type KeyboardEvent } from "react";
import { Kbd } from "../../components/Brand";
import { StepFrame, type Form } from "./Record";

const len = (s: string) => [...s].length;

/** ③ 주호소: 한 줄, 비워도 된다 (≤100자) */
export function ComplaintStep(props: {
  dir: "fwd" | "bwd";
  form: Form;
  patch: (p: Partial<Form>) => void;
  onBack: () => void;
  onNext: () => void;
  /** 고치기에서는 "적용"·"← 돌아가기" */
  nextLabel?: string;
  backLabel?: string;
}) {
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      props.onNext();
    }
  };
  return (
    <StepFrame
      dir={props.dir}
      students={props.form.students}
      title="주로 무엇을 호소했나요?"
      lead="한 줄로 짧게 적어요. 비워도 돼요"
      onBack={props.onBack}
      next={{ label: props.nextLabel ?? "다음", keys: "Enter", onClick: props.onNext }}
      backLabel={props.backLabel}
    >
      <label className="uline">
        <input
          autoFocus
          aria-label="주호소"
          maxLength={100}
          value={props.form.complaint}
          onChange={(e) => props.patch({ complaint: e.target.value })}
          onKeyDown={onKey}
          placeholder="예: 두통"
        />
        <span className="cnt">{len(props.form.complaint)} / 100</span>
      </label>
    </StepFrame>
  );
}

/** ④ 상담 내용: 필수 (≤4,000자). Enter는 줄바꿈, Ctrl+Enter 다음 */
export function BodyStep(props: {
  dir: "fwd" | "bwd";
  form: Form;
  patch: (p: Partial<Form>) => void;
  onBack: () => void;
  onNext: () => void;
  /** 고치기에서는 "적용"·"← 돌아가기" */
  nextLabel?: string;
  backLabel?: string;
}) {
  const [warn, setWarn] = useState(false);
  const next = () => {
    if (!props.form.body.trim()) {
      setWarn(true);
      return;
    }
    props.onNext();
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && e.ctrlKey) {
      e.preventDefault();
      next();
    }
  };
  return (
    <StepFrame
      dir={props.dir}
      students={props.form.students}
      title="상담 내용을 적어 주세요"
      onBack={props.onBack}
      next={{ label: props.nextLabel ?? "다음", keys: "Ctrl+Enter", onClick: next }}
      backLabel={props.backLabel}
      note={warn ? <span className="err2" role="alert">상담 내용을 적어 주세요</span> : undefined}
    >
      <div className="tbox">
        <textarea
          autoFocus
          aria-label="상담 내용"
          maxLength={4000}
          value={props.form.body}
          onChange={(e) => {
            props.patch({ body: e.target.value });
            setWarn(false);
          }}
          onKeyDown={onKey}
          placeholder="학생이 말한 것, 살펴본 것, 한 일을 적어요"
        />
        <span className="cnt">{len(props.form.body)} / 4,000</span>
      </div>
      <p className="helper">
        <span><Kbd>Enter</Kbd> 줄바꿈</span>
        <span><Kbd>Ctrl+Enter</Kbd> 다음</span>
      </p>
    </StepFrame>
  );
}
