import { dayTitle } from "../../time";

/** 첫 화면 제목 위: 학교 이름(설정에 적었을 때), 오늘 날짜, 오늘 할 일 수. 학생이 볼 수 있는 화면이라 할 일의 내용은 보이지 않는다 */
export function Eyebrow(props: { schoolName: string | null; todosLeft: number; onTodos: () => void }) {
  return (
    <p className="eyebrow">
      {props.schoolName && <b>{props.schoolName} 보건실</b>}
      <span>{dayTitle(Date.now())}</span>
      {props.todosLeft > 0 && (
        <button type="button" onClick={props.onTodos}>
          오늘 할 일 {props.todosLeft}개
        </button>
      )}
    </p>
  );
}
