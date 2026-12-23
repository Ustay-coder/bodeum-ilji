import { useEffect, useState } from "react";
import type { LogsView } from "./view";

/** 검색어는 이만큼 쉬면 반영한다 */
const PAUSE_MS = 250;

/** 검색칸에 입력 중인 글자. 쉬면 목록 조건에 반영한다 */
export function useKeyword(applied: string, setView: (f: (v: LogsView) => LogsView) => void) {
  const [keyword, setKeyword] = useState(applied);
  useEffect(() => {
    const t = window.setTimeout(() => setView((v) => (v.keyword === keyword ? v : { ...v, keyword })), PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [keyword, setView]);
  return [keyword, setKeyword] as const;
}
