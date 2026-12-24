import { useCallback, useEffect, useState } from "react";
import { api, type LinkOptions, type Student } from "../../api";

export type PastStudent = ReturnType<typeof usePastStudent>;

/** 이 학생과 이어진 지난 학년도 학생, 그리고 이을 수 있는 학생들. 이력을 못 읽은 것(pastFailed)은 이어진 학생이 없는 것과 구분한다 */
export function usePastStudent(student: Student) {
  const [past, setPast] = useState<Student | null>(null);
  const [pastFailed, setPastFailed] = useState(false);
  const [links, setLinks] = useState<LinkOptions | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    setPast(null);
    setPastFailed(false);
    setLinks(null);
    let alive = true;
    api
      .studentHistory(student.id)
      .then((h) => alive && setPast(h.past[0] ?? null))
      .catch(() => alive && setPastFailed(true));
    api
      .studentLinkOptions(student.id)
      .then((o) => alive && setLinks(o))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [student, reloadKey]);

  const reload = useCallback(() => setReloadKey((n) => n + 1), []);
  return { past, pastFailed, links, reload };
}
