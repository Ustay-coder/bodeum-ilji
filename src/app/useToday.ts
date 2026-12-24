import { useEffect, useState } from "react";
import { ymd } from "../time";

/** 켜 둔 채 자정을 넘겨도 이 간격 안에 새 날짜가 된다 */
export const TODAY_CHECK_MS = 30_000;

/** PC의 오늘 날짜 "YYYY-MM-DD". 앱을 하루 넘게 켜 두거나 PC가 잠들었다 깨어나도 따라 바뀐다 */
export function useToday(): string {
  const [today, setToday] = useState(() => ymd(Date.now()));
  useEffect(() => {
    const check = () => setToday(ymd(Date.now()));
    const timer = window.setInterval(check, TODAY_CHECK_MS);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}
