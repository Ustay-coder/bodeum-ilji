import type { SiteConfig } from "./config";
import { html, type Html } from "./html";

const won = new Intl.NumberFormat("ko-KR");
const day = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "long" });
const minute = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" });

export const formatWon = (amount: number) => `${won.format(amount)}원`;
export const formatDay = (time: number) => day.format(time);
export const formatMinute = (time: number) => minute.format(time);

function businessInfo({ business }: SiteConfig): Html | null {
  if (!business) return null;
  return html`<p>
    ${business.name} · 대표 ${business.owner} · <span class="number">사업자등록번호 ${business.registrationNumber}</span><br />
    ${[business.address, business.phone].filter(Boolean).join(" · ")}<br />
    통신판매업 ${business.mailOrder}
  </p>`;
}

export function contactLinks(config: SiteConfig): Html {
  return html`<a href="mailto:${config.email}">이메일</a>이나 <a href="${config.kakaoUrl}">카카오톡 채널</a>`;
}

interface Page {
  title: string;
  body: Html;
  /** 신청 정보가 담긴 화면은 검색에 나오지 않게 한다 */
  isPrivate?: boolean;
}

export function layout(config: SiteConfig, page: Page): string {
  return html`<!doctype html>
<html lang="ko">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    ${page.isPrivate ? html`<meta name="robots" content="noindex" />` : null}
    <title>${page.title}</title>
    <link rel="icon" href="/icon.svg" type="image/svg+xml" />
    <link rel="stylesheet" href="/style.css" />
    <script src="/page.js" defer></script>
  </head>
  <body>
    ${config.isPreview ? html`<p class="preview">미리보기예요. 계좌와 사업자 정보는 예시이니 입금하지 마세요.</p>` : null}
    <header><a href="/"><img src="/logo.svg" alt="보듬일지" width="134" height="42" /></a></header>
    <main>${page.body}</main>
    <footer>
      ${businessInfo(config)}
      <p>문의: ${contactLinks(config)} · <a href="/privacy">개인정보 처리방침</a></p>
    </footer>
  </body>
</html>`.value;
}
