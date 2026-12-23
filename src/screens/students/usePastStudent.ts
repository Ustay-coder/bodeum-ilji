import { useCallback, useEffect, useState } from "react";
import { api, type LinkOptions, type Student } from "../../api";

export type PastStudent = ReturnType<typeof usePastStudent>;

/** 이 학생과 이어진 지난 학년도 학생, 그리고 이을 수 있는 학생들. 못 읽으면 그 줄을 보이지 않을 뿐이라 알리지 않는다 */
export function usePastStudent(student: Student) {
  const [past, setPast] = useState<Student | null>(null);
  const [links, setLinks] = useState<LinkOptions | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setPast(null);
    setLinks(null);
    let alive = true;
    api
      .studentHistory(student.id)
      .then((h) => alive && setPast(h.past[0] ?? null))
      .catch(() => undefined);
    api
      .studentLinkOptions(student.id)
      .then((o) => alive && setLinks(o))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [student, reloadKey]);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);
  return { past, links, reload };
}
