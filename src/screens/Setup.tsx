import { useState, type FormEvent } from "react";
import { api } from "../api";
import { Stepper } from "../components/Stepper";

/** UI-01 최초 설정: 학교명만 받는다 (FR-A01, FR-A06). */
export function Setup(props: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("학교명을 입력해 주세요.");
      return;
    }
    setBusy(true);
    try {
      await api.setupInit(name);
      props.onDone();
    } catch {
      setError("저장하지 못했습니다. 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  return (
    <div className="focus">
      <main className="focus-body" style={{ justifyContent: "center" }}>
        <Stepper label="처음 설정 단계" current={0} steps={[{ label: "학교 정보" }, { label: "학생 명부" }]} />
        <form className="card" style={{ maxWidth: 520, width: "100%" }} onSubmit={submit} aria-labelledby="setup-title">
          <div className="card-head">
            <span className="step-count">UI-01</span>
            <h1 id="setup-title" className="title">처음 오셨네요</h1>
            <p className="muted">학교명만 입력하면 바로 시작할 수 있습니다. 비밀번호는 없습니다.</p>
          </div>
          <div className="field">
            <label htmlFor="school">학교명</label>
            <input
              id="school"
              className="input"
              placeholder="예: 한빛중학교"
              autoFocus
              maxLength={50}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "school-error" : undefined}
            />
            {error && <span id="school-error" className="field-error">{error}</span>}
          </div>
          <p className="info">
            상담 기록은 이 PC의 이 Windows 계정에서만 열리도록 암호화됩니다. 다른 PC나 다른 계정으로 옮기는 기능은
            아직 없습니다. 자리를 비울 때는 Win+L로 Windows를 잠가 주세요.
          </p>
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            다음: 학생 명부 가져오기
          </button>
        </form>
      </main>
    </div>
  );
}
