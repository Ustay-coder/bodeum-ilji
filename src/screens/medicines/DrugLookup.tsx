import { api } from "../../api";
import type { ShowToast } from "../../components/Ui";
import { reducedMotion } from "../onboarding/motion";

/** 약품 정보 찾기 돋보기 (v0.5 FR-J02-1) */
const LOUPE = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5" />
  </svg>
);

const NO_BROWSER: Parameters<ShowToast>[0] = { title: "브라우저를 열지 못했어요", detail: "인터넷 브라우저가 있는지 확인해 주세요", ms: 4000 };

/**
 * 약품 정보 찾기 (FR-J02-1). 12-21 김지안 "돋보기만 있으면 찾기 어렵다": 아이콘 + 글자 "정보 ↗"로 늘 보이게 하고,
 * 고치기 패널에는 "드럭인포에서 약품 정보 보기 ↗" 버튼으로 크게(wide). 누르면 PC 기본 브라우저가 열린다.
 * 줄 고치기와 겹치지 않게 누름을 줄로 넘기지 않는다.
 */
export function DrugLookup(props: { name: string; site: string; toast: ShowToast; wide?: boolean }) {
  const open = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    // 눌렀다는 것이 바로 보이게: 돋보기가 한 번 커졌다 돌아오며 보라로 물든다 (브라우저는 따로 뜬다)
    if (!reducedMotion())
      e.currentTarget.animate(
        [{ transform: "none" }, { transform: "scale(1.25) rotate(-8deg)", color: "#5548A8", offset: 0.4 }, { transform: "none" }],
        { duration: 360, easing: "cubic-bezier(.3,.7,.2,1)" },
      );
    api.drugInfoOpen(props.name).catch(() => props.toast(NO_BROWSER));
  };
  return (
    <button
      type="button"
      className={props.wide ? "loupe wide" : "loupe"}
      title={`${props.site}에서 ${props.name} 찾기 (브라우저가 열려요)`}
      aria-label={`${props.name} 약품 정보 찾기 (${props.site}, 브라우저가 열려요)`}
      onClick={open}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {LOUPE}
      <span>{props.wide ? `${props.site}에서 약품 정보 보기` : "정보"}</span>
      <span className="ext" aria-hidden="true">
        ↗
      </span>
    </button>
  );
}
