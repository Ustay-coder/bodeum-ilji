/** 가격, 계좌, 사업자 정보. 바꿀 때는 이 파일만 고치고 다시 배포한다. */

export interface Plan {
  id: string;
  name: string;
  /** 원. 간이과세자라 부가세를 따로 받지 않는다 */
  amount: number;
  note: string;
}

export interface BankAccount {
  bank: string;
  number: string;
  holder: string;
}

/** 전자상거래법 제10조에 따라 첫 화면에 보여야 하는 정보 */
export interface Business {
  name: string;
  owner: string;
  registrationNumber: string;
  /** 아직 정하지 않았으면 null. 하나라도 비면 신청을 받지 않는다 */
  address: string | null;
  phone: string | null;
  /** 신고 번호, 또는 "신고 면제(간이과세자)"처럼 신고하지 않은 까닭 */
  mailOrder: string;
}

export interface SiteConfig {
  plans: readonly Plan[];
  /** null이면 신청을 받지 않는다 */
  account: BankAccount | null;
  business: Business | null;
  email: string;
  kakaoUrl: string;
  downloadUrl: string;
  isPreview: boolean;
}

export const CONFIG: SiteConfig = {
  // 위노트 1년 가격에 맞춤 (2026-12 확인: 개인 월 12,500원부터, 단체 연 300,000원)
  plans: [
    { id: "personal", name: "개인 구매", amount: 150_000, note: "선생님이 직접 내실 때" },
    { id: "school", name: "학교 구매", amount: 300_000, note: "학교 예산으로 내실 때" },
  ],
  account: { bank: "토스뱅크", number: "1002-8797-3716", holder: "김지안(올림)" },
  business: {
    name: "올림",
    owner: "김지안",
    registrationNumber: "596-59-00737",
    address: "울산광역시 울주군 유니스트길 50, 307동",
    phone: "010-4678-0668",
    mailOrder: "신고 면제(간이과세자)",
  },
  email: "developerolim@gmail.com",
  kakaoUrl: "https://pf.kakao.com/_xlqxkDX",
  downloadUrl: "https://github.com/Ustay-coder/bodeum-ilji-releases/releases/latest",
  isPreview: false,
};

/** 화면을 미리 볼 때만 쓰는 가짜 계좌와 사업자 정보. 모든 화면에 미리보기 띠가 붙는다. */
export const PREVIEW_CONFIG: SiteConfig = {
  ...CONFIG,
  account: { bank: "예시은행", number: "000-0000-0000-00", holder: "예시 예금주" },
  business: {
    name: "예시 상호",
    owner: "예시 대표",
    registrationNumber: "000-00-00000",
    address: "예시 주소",
    phone: "000-0000-0000",
    mailOrder: "예시 신고 번호",
  },
  isPreview: true,
};
