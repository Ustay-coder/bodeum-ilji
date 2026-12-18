import { FocusLayout } from "../components/FocusLayout";
import { Stepper } from "../components/Stepper";

const STEPS = ["학생", "분류", "주호소", "상담 내용", "조치", "확인·저장"].map((label) => ({ label }));

/** UI-04 상담 기록 ① 자리. 실제 입력 화면은 S5에서 들어온다. */
export function RecordPlaceholder(props: { schoolName: string | null; onImport: () => void }) {
  return (
    <FocusLayout name="상담 기록" code="UI-04 · 1단계">
      <div className="column" style={{ maxWidth: 880 }}>
        <Stepper label="상담 기록 단계" steps={STEPS} current={0} />
        <section className="card" aria-labelledby="rec-title">
          <div className="card-head">
            <span className="step-count">1 / 6</span>
            <h1 id="rec-title" className="title">누구와 상담했나요?</h1>
            <p className="muted">
              상담 기록 입력은 다음 단계(S5)에서 들어옵니다. 지금은 명부 가져오기를 확인할 수 있습니다.
              {props.schoolName ? ` · ${props.schoolName}` : ""}
            </p>
          </div>
          <div className="actions">
            <span className="spacer" />
            <button className="btn" onClick={props.onImport}>학생 명부 가져오기</button>
          </div>
        </section>
      </div>
    </FocusLayout>
  );
}
