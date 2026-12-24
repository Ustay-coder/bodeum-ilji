import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Todo, type TodoInput } from "../api";
import { undoAction, type ShowToast } from "../components/Ui";
import { monthStart } from "../screens/logs/calendar";
import { dayMs, leftCount, onDay, todoRange } from "../screens/todos/days";
import { hasSidebar, type Screen } from "./screens";
import { useToday } from "./useToday";

/** 할 일 (v0.1.9 FR-L). 사이드바 숫자와 처음 화면도 쓰므로 앱이 들고 있고, 고칠 때마다 다시 읽는다 */
export function useTodos(storageReady: boolean, screen: Screen, showToast: ShowToast) {
  const today = useToday();
  const [list, setList] = useState<Todo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState(today);
  const [month, setMonth] = useState(() => monthStart(dayMs(today)));
  const [changes, setChanges] = useState(0);

  const openDay = useCallback((to: string) => {
    setDay(to);
    setMonth(monthStart(dayMs(to)));
  }, []);
  // 화면을 새로 열거나 날이 바뀌면 오늘부터 보인다
  useEffect(() => openDay(today), [today, screen.kind, openDay]);

  const watching = storageReady && hasSidebar(screen);
  useEffect(() => {
    if (!watching) return;
    let stale = false;
    api
      .todoList(todoRange(month, today))
      .then((todos) => {
        if (stale) return;
        setList(todos);
        setFailed(false);
      })
      .catch(() => !stale && setFailed(true));
    return () => {
      stale = true;
    };
  }, [watching, screen.kind, month, today, changes]);

  /** 저장하고 다시 읽는다. 됐는지를 돌려준다 */
  const change = useCallback(
    async (work: Promise<unknown>): Promise<boolean> => {
      try {
        await work;
        setChanges((n) => n + 1);
        return true;
      } catch {
        showToast({ title: "저장하지 못했어요", detail: "다시 해 주세요", ms: 4000 });
        return false;
      }
    },
    [showToast],
  );
  const actions = useMemo(
    () => ({
      add: (input: TodoInput) => change(api.todoCreate(input)),
      update: (id: number, input: TodoInput) => change(api.todoUpdate(id, input)),
      setDone: (id: number, done: boolean) => change(api.todoSetDone(id, done)),
      remove: async (todo: Todo) => {
        const removed = await change(api.todoDelete(todo.id));
        if (removed)
          showToast({
            title: "할 일을 지웠어요",
            detail: todo.title,
            ms: 6000,
            action: undoAction(() => void change(api.todoRestore(todo))),
          });
        return removed;
      },
    }),
    [change, showToast],
  );

  return { today, list, failed, day, openDay, month, setMonth, left: leftCount(onDay(list ?? [], today)), ...actions };
}

export type TodosModel = ReturnType<typeof useTodos>;
