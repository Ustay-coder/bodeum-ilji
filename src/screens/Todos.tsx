import { useEffect, useRef, useState } from "react";
import type { Todo } from "../api";
import type { TodosModel } from "../app/useTodos";
import { MonthCalendar } from "../components/MonthCalendar";
import { countBy } from "../grouping";
import { monthDay, ymd } from "../time";
import { dayLine, dayMs, leftCount, onDay, SOON_DAYS, splitTodos } from "./todos/days";
import { TodoPanel } from "./todos/TodoPanel";
import { TodoGroup, TodoRows } from "./todos/TodoRows";

/** 맨 위 입력 줄. Enter로 넣고 바로 이어서 쓴다 */
function AddRow({ day, onAdd }: { day: string; onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), [day]);
  const add = () => {
    const text = title.trim();
    if (!text) return;
    setTitle("");
    // 저장이 안 되면 쓴 말을 돌려놓는다. 그사이 새로 쓴 말이 있으면 덮지 않는다
    void onAdd(text).then((ok) => !ok && setTitle((now) => now || text));
  };
  return (
    <label className="todo-add">
      <span aria-hidden="true">+</span>
      <input
        ref={input}
        aria-label="할 일 쓰기"
        placeholder="할 일을 쓰고 Enter"
        maxLength={100}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) add();
        }}
      />
    </label>
  );
}

function TodoCalendar({ todos, list }: { todos: TodosModel; list: Todo[] }) {
  const counts = countBy(list, (t) => t.due_on);
  const look = (ms: number) => {
    const day = ymd(ms);
    const count = counts.get(day) ?? 0;
    const weekend = [0, 6].includes(new Date(ms).getDay());
    const picked = day === todos.day;
    return {
      className: ["cd", weekend && "we", day === todos.today && "now", picked && "pick"].filter(Boolean).join(" "),
      pressed: picked,
      label: `${monthDay(ms)}${day === todos.today ? ", 오늘" : ""}${count ? `, 할 일 ${count}개` : ""}`,
      dot: count > 0,
    };
  };
  return (
    <aside className="todo-card todo-cal" aria-label="달력">
      <MonthCalendar month={todos.month} onMonth={todos.setMonth} onPick={(ms) => todos.openDay(ymd(ms))} look={look} />
    </aside>
  );
}

/**
 * UI-15 할 일 (PRD v0.1.9 FR-L). 왼쪽은 고른 날의 할 일, 오른쪽은 달력.
 * 오늘을 볼 때만 그 아래에 지난 할 일과 다가오는 할 일이 붙는다.
 */
export function Todos({ todos }: { todos: TodosModel }) {
  const { today, day, list } = todos;
  const [editing, setEditing] = useState<Todo | null>(null);
  if (todos.failed)
    return (
      <p className="alert" role="alert">
        할 일을 불러오지 못했어요.
      </p>
    );
  if (!list) return null;

  const isToday = day === today;
  const shown = onDay(list, day);
  const { past, soon } = splitTodos(list, today);
  const row = { onCheck: (t: Todo) => void todos.setDone(t.id, t.done_at === null), onOpen: setEditing };
  return (
    <>
      <div>
        <h1 className="h1">{isToday ? "오늘 할 일" : `${monthDay(dayMs(day))} 할 일`}</h1>
        <p className="todo-sub">
          {dayLine(day, shown)}
          {!isToday && (
            <button type="button" className="lnk" onClick={() => todos.openDay(today)}>
              오늘 보기
            </button>
          )}
        </p>
      </div>
      <div className="todo-grid">
        <div>
          <div className="todo-card">
            <AddRow day={day} onAdd={(title) => todos.add({ due_on: day, title, memo: "" })} />
            <TodoRows todos={shown} {...row} />
          </div>
          {isToday && (
            <>
              <TodoGroup title="지난 할 일" count={`아직 안 한 일 ${leftCount(past)}개`} todos={past} late {...row} />
              <TodoGroup title="다가오는 할 일" count={`${SOON_DAYS}일 안 ${soon.length}개`} todos={soon} {...row} />
            </>
          )}
        </div>
        <TodoCalendar todos={todos} list={list} />
      </div>
      {editing && (
        <TodoPanel
          key={editing.id}
          todo={editing}
          onClose={() => setEditing(null)}
          onSave={(input) => todos.update(editing.id, input)}
          onRemove={() => todos.remove(editing)}
        />
      )}
    </>
  );
}
