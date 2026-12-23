import { useRef } from "react";
import { foldAway } from "../listMotion";

const WARN_PILL = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#B4541F" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="3" width="14" height="5" rx="1.5" />
    <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    <path d="M12 11.5v3.5M12 17.5v.01" />
  </svg>
);

/** count는 알림 기간(days) 안에 끝나거나 이미 지난 약품, expired는 그중 지난 것 */
function ExpiryText({ count, expired, days }: { count: number; expired: number; days: number }) {
  const within = days === 30 ? "한 달" : "일주일";
  if (expired === 0)
    return (
      <>
        유통기한이 {within} 안에 끝나는 <b>약품 {count}가지</b>가 있어요.
      </>
    );
  return (
    <>
      유통기한이 <b>지난 약품 {expired}가지</b>
      {count > expired ? `, ${within} 안에 끝나는 약품 ${count - expired}가지` : ""}가 있어요.
    </>
  );
}

/** 일지 목록 위 유통기한 알림 줄 (v0.5 FR-J02). 나중에 = 그날 하루 숨김 */
export function ExpiryBanner(props: { count: number; expired: number; days: number; onOpen: () => void; onLater: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="bkban" role="status">
      {WARN_PILL}
      <span className="t">
        <ExpiryText count={props.count} expired={props.expired} days={props.days} />
      </span>
      <span className="a">
        <button type="button" className="lnk mute" onClick={() => foldAway(ref.current, props.onLater)}>
          나중에
        </button>
        <button type="button" className="b1 xs" onClick={props.onOpen}>
          약품 현황 보기
        </button>
      </span>
    </div>
  );
}
