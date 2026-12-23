import { daysLeft } from "../../api";

type Tone = "over" | "soon" | "far";

/** 남은 날의 급한 정도. days는 알림 기간(30·7·0일) */
const toneOf = (left: number, days: number): Tone => (left < 0 ? "over" : left <= Math.max(days, 0) ? "soon" : "far");

function leftText(left: number, tone: Tone): string {
  if (tone === "over") return "기한 지남";
  if (left === 0) return "오늘까지";
  return tone === "far" ? `${left.toLocaleString()}일 남음` : `D-${left}`;
}

/** 유통기한 칸: "2027.03.31" 아래 남은 날. 알림 기간 안이면 주황 "D-12", 지났으면 빨강 "기한 지남" */
export function Expiry(props: { value: string | null; days: number }) {
  if (!props.value) return <span className="muted">-</span>;
  const left = daysLeft(props.value) ?? 0;
  const tone = toneOf(left, props.days);
  return (
    <>
      <span className="ed">{props.value.replace(/-/g, ".")}</span>
      {tone !== "far" && <span className={`dday ${tone}`}>{leftText(left, tone)}</span>}
    </>
  );
}

/** 패널 유통기한 옆 남은 날: "D-12"·"기한 지남", 알림 기간 밖이면 "312일 남음". 날짜를 바꾸면 톡 나타난다 */
export function ExpiryHint(props: { value: string; days: number }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(props.value)) return null;
  const left = daysLeft(props.value);
  if (left === null) return null;
  const tone = toneOf(left, props.days);
  return <span className={`dday ${tone} ddnew`}>{leftText(left, tone)}</span>;
}
