import { useEffect, useState } from "react";
import { api } from "../api";
import { CHEV_R } from "../components/Ui";

/**
 * UI-09 설정 (S6). 휴지통은 사이드바가 아니라 여기 (12-19 김지안).
 * 명부 가져오기는 학생 명부 › 학생 추가로 옮겼다. 학교 이름·분류 관리·내보내기는 S7.
 */
export function Settings(props: { onTrash: () => void }) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    api
      .trashList()
      .then((r) => setN(r.length))
      .catch(() => setN(null));
  }, []);
  return (
    <>
      <h1 className="h1">설정</h1>
      <div className="day2">
        <button type="button" className="setrow" onClick={props.onTrash}>
          <span className="sm2">
            <span className="t">휴지통</span>
            <span className="s">지운 상담 기록을 30일 동안 보관해요. 그 안에는 되돌릴 수 있어요</span>
          </span>
          <span className="v">{n === null ? "" : n === 0 ? "비어 있음" : `${n}건`}</span>
          {CHEV_R}
        </button>
      </div>
      <p className="muted small">
        상담 기록은 이 PC의 이 Windows 계정에서만 열리도록 암호화돼요. 자리를 비울 때는 Win+L로 Windows를 잠가 주세요.
      </p>
    </>
  );
}
