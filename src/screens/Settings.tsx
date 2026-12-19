/** UI-09 설정 (S5 간단판). 학생 명부·분류 관리 등은 S7에서 채운다. */
export function Settings(props: { onImport: () => void }) {
  return (
    <>
      <h1 className="h1">설정</h1>
      <div className="day2" style={{ padding: 24, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <span>
          학생 명부
          <span className="muted" style={{ display: "block", fontSize: 14 }}>
            나이스 명부 엑셀로 학생을 가져오거나 새 학년도 명부로 바꿔요
          </span>
        </span>
        <button type="button" className="b2" onClick={props.onImport}>
          명부 가져오기
        </button>
      </div>
      <p className="muted" style={{ fontSize: 14 }}>
        상담 기록은 이 PC의 이 Windows 계정에서만 열리도록 암호화돼요. 자리를 비울 때는 Win+L로 Windows를 잠가 주세요.
      </p>
    </>
  );
}
