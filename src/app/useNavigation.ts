import { useCallback, useRef, useState } from "react";
import { api, type Student } from "../api";
import type { Page } from "../components/Shell";
import type { Screen } from "./screens";

/** 지금 화면과 화면을 옮기는 길. 저장하지 않은 내용을 묻는 일은 useLeaveGuard가 한다 */
export function useNavigation() {
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  /** 일지 목록에서 빛낼, 막 저장한 기록 */
  const [highlight, setHighlight] = useState<number[]>([]);
  const recordNo = useRef(0);

  const go = useCallback((to: Screen) => {
    setHighlight([]);
    setScreen(to);
  }, []);
  /** 메뉴에서 고른 화면. 이미 그 화면이면 들어올 때의 값(학년도, 임박한 약품만 등)을 그대로 둔다 */
  const openPage = useCallback((page: Page) => {
    setHighlight([]);
    setScreen((now) => (now.kind === page ? now : { kind: page }));
  }, []);
  const openSavedLogs = useCallback((recordIds: number[]) => {
    setHighlight(recordIds);
    setScreen({ kind: "logs" });
  }, []);
  const newRecord = useCallback(
    (students?: Student[]) => {
      recordNo.current += 1;
      go({ kind: "record", n: recordNo.current, students });
    },
    [go],
  );
  const newRecordFor = useCallback(
    (studentId: number) => {
      api
        .studentsGet([studentId])
        .then((found) => newRecord(found.length ? found : undefined))
        // 학생을 못 읽어도 상담은 쓸 수 있게 학생 고르기부터 시작한다
        .catch(() => newRecord());
    },
    [newRecord],
  );

  return { screen, highlight, go, openPage, openSavedLogs, newRecord, newRecordFor };
}

export type Navigation = ReturnType<typeof useNavigation>;
