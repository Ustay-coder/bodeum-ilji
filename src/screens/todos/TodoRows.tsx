import type { Todo } from "../../api";
import { dayShort } from "../../time";
import { dayMs } from "./days";

const CHECK = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

export type RowEvents = { onCheck: (todo: Todo) => void; onOpen: (todo: Todo) => void };

/** 할 일 줄. 안 한 일은 흐리게, 하면 진하게. 취소선은 긋지 않고 자리도 그대로 둔다 (12-23 보건교사 의견) */
export function TodoRows({ todos, showDate, onCheck, onOpen }: RowEvents & { todos: Todo[]; showDate?: boolean }) {
  return (
    <>
      {todos.map((t) => (
        <div key={t.id} className={`todo ${t.done_at === null ? "" : "done"}`}>
          <button type="button" role="checkbox" className="todo-ck" aria-checked={t.done_at !== null} aria-label={t.title} onClick={() => onCheck(t)}>
            <span>{CHECK}</span>
          </button>
          <button type="button" className="todo-open" aria-label={`${t.title} 고치기`} onClick={() => onOpen(t)}>
            <span className="tt">
              <span className="t">{t.title}</span>
              {t.memo && <span className="m">{t.memo}</span>}
            </span>
            {showDate && <span className="d">{dayShort(dayMs(t.due_on))}</span>}
          </button>
        </div>
      ))}
    </>
  );
}

/** 오늘 목록 아래 묶음: 지난 할 일, 다가오는 할 일 */
export function TodoGroup(props: RowEvents & { title: string; count: string; todos: Todo[]; late?: boolean }) {
  if (props.todos.length === 0) return null;
  return (
    <section aria-label={props.title}>
      <div className="todo-gh">
        <h2>{props.title}</h2>
        <span>{props.count}</span>
      </div>
      <div className={`todo-card ${props.late ? "late" : ""}`}>
        <TodoRows todos={props.todos} showDate onCheck={props.onCheck} onOpen={props.onOpen} />
      </div>
    </section>
  );
}
