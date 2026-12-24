import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Wordmark } from "./Brand";
import type { Page } from "./Shell";

const PEN_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);
const TODO_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="5" width="16" height="15" rx="3" />
    <path d="M8 3v4M16 3v4M8.5 13.5l2.5 2.5 4.5-5" />
  </svg>
);
const LIST_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="3" />
    <path d="M8 9h8M8 13h8M8 17h5" />
  </svg>
);
const PEOPLE_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.6 2.7 2.2 3 4.7" />
  </svg>
);
const MED_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="3" width="14" height="5" rx="1.5" />
    <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    <path d="M12 11.5v5M9.5 14h5" />
  </svg>
);
const AMBULANCE_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 16V8a1 1 0 0 1 1-1h10v9M14 10h4l3 3.5V16h-7" />
    <circle cx="7" cy="17.5" r="1.8" />
    <circle cx="17" cy="17.5" r="1.8" />
    <path d="M8.5 9.5v4M6.5 11.5h4" />
  </svg>
);
const CHART_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h16" />
    <rect x="6" y="11" width="3" height="6" rx="1" />
    <rect x="11" y="6" width="3" height="11" rx="1" />
    <rect x="16" y="13" width="3" height="4" rx="1" />
  </svg>
);
const GEAR_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  </svg>
);

/** 접기·펼치기 (땅콩이지 사이드바와 같은 모양) */
const TOGGLE_ICON = (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M9 4v16" />
  </svg>
);

export type NavPage = "new" | Page;
/** 메뉴 오른쪽에 붙는 숫자. label은 무엇의 수인지 ("오늘 할 일 2개") */
export type NavBadge = { count: number; label: string };

function Badge({ count, label }: NavBadge) {
  return (
    <span className="badge" title={label} aria-label={label}>
      {count}
    </span>
  );
}

const ITEMS: { page: NavPage; label: string; icon: ReactNode; color: string }[] = [
  { page: "new", label: "새 상담", icon: PEN_ICON, color: "#5548a8" },
  { page: "todos", label: "할 일", icon: TODO_ICON, color: "#0f7c86" },
  { page: "logs", label: "일지 목록", icon: LIST_ICON, color: "#2b6cb0" },
  { page: "students", label: "학생 명부", icon: PEOPLE_ICON, color: "#b03a78" },
  { page: "medicines", label: "약품 현황", icon: MED_ICON, color: "#23774a" },
  { page: "transports", label: "응급 후송", icon: AMBULANCE_ICON, color: "#c2470f" },
  { page: "stats", label: "통계", icon: CHART_ICON, color: "#8a6100" },
  { page: "settings", label: "설정", icon: GEAR_ICON, color: "#5b606e" },
];

/**
 * 왼쪽 메뉴 (v0.1.6): 첫 화면부터 늘 보인다. 아이콘마다 색이 다르고 뒤에 배경은 두지 않는다.
 * 접으면 아이콘만 남고(240 → 64) 마우스를 올리면 이름이 뜬다. 단계 화면에서는 App이 접어서 건넨다 (12-23 김지안).
 */
export function Sidebar(props: {
  current: NavPage;
  folded: boolean;
  onToggle: () => void;
  onGo: (p: NavPage) => void;
  /** 메뉴별 숫자. 0이면 보이지 않는다 */
  badges?: Partial<Record<NavPage, NavBadge>>;
  /** 온보딩을 막 마쳤을 때: 준비 완료 막이 걷힌 뒤 들어온다 */
  intro?: boolean;
}) {
  // 직접 접을 때만 본문이 함께 밀린다. 단계 화면으로 넘어갈 때는 본문 자리가 바로 정해져야 이름이 날아갈 곳이 맞는다
  const [anim, setAnim] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const toggle = () => {
    setAnim(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnim(false), 300);
    props.onToggle();
  };
  const toggleLabel = props.folded ? "사이드바 펼치기" : "사이드바 접기";
  return (
    <div className={`side-slot ${props.folded ? "folded" : ""} ${anim ? "anim" : ""}`}>
      <nav
        className={`side ${props.folded ? "folded" : ""} ${props.intro ? "intro" : ""}`}
        aria-label="메뉴"
        // 단계 화면은 창 전체에서 Enter를 듣는다. 메뉴에 초점이 있을 때 누른 Enter는 메뉴만 쓴다
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") e.stopPropagation();
        }}
      >
        <div className="side-head">
          <button type="button" className="side-home" aria-label="보듬일지, 처음 화면으로" onClick={() => props.onGo("new")}>
            <Wordmark />
          </button>
          <button
            type="button"
            className="side-tg"
            aria-label={toggleLabel}
            aria-expanded={!props.folded}
            // 쓰던 칸의 커서를 빼앗지 않는다
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggle}
          >
            {TOGGLE_ICON}
            <span className="tip" aria-hidden="true">
              {toggleLabel}
            </span>
          </button>
        </div>
        {ITEMS.map((it) => {
          const badge = props.badges?.[it.page];
          return (
            <button
              key={it.page}
              type="button"
              className={`nav ${it.page === "settings" ? "bottom" : ""}`}
              style={{ "--ic": it.color } as CSSProperties}
              aria-current={props.current === it.page ? "page" : undefined}
              onClick={() => props.onGo(it.page)}
            >
              {it.icon}
              <span className="lbl">{it.label}</span>
              {!!badge?.count && <Badge key={badge.count} {...badge} />}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
