import type { BankAccount, SiteConfig } from "./config";
import { html, type Html } from "./html";
import { contactLinks, formatDay, formatMinute, formatWon, layout } from "./layout";
import {
  depositDeadline,
  DOCUMENTS,
  PAID_KEEP_YEARS,
  STATUSES,
  UNPAID_KEEP_DAYS,
  type Order,
  type OrderStatus,
} from "./order";

const planName = (config: SiteConfig, order: Order) =>
  config.plans.find((plan) => plan.id === order.plan)?.name ?? order.plan;

function depositCard(order: Order, account: BankAccount): Html {
  return html`<h1>아래 계좌로 입금해 주세요</h1>
    <p class="lead">${formatDay(depositDeadline(order))}까지 보내 주세요. 확인하면 ${order.email}로 알려 드려요.</p>
    <dl class="card deposit">
      <div><dt>보낼 금액</dt><dd><strong>${formatWon(order.amount)}</strong></dd></div>
      <div>
        <dt>계좌</dt>
        <dd>${account.bank} <span id="account" class="number">${account.number}</span>
          <button type="button" class="copy" data-copy="account" hidden>계좌번호 복사</button></dd>
      </div>
      <div><dt>예금주</dt><dd>${account.holder}</dd></div>
      <div><dt>입금자 이름</dt><dd>${order.depositor}</dd></div>
    </dl>
    <p role="status" id="copied"></p>
    <p>입금자 이름이 다르면 확인이 늦어질 수 있어요. 다른 이름으로 보내셨다면 알려 주세요.</p>
    <p>이 화면의 주소를 저장해 두면 입금이 확인됐는지 다시 볼 수 있어요.</p>`;
}

function orderBody(config: SiteConfig, order: Order): Html {
  if (order.status === "paid") {
    return html`<h1>입금을 확인했어요</h1>
      <p class="lead">고맙습니다. 라이선스 키가 나오면 ${order.email}로 보내 드려요. 그때까지는 지금처럼 쓰시면 돼요.</p>`;
  }
  if (order.status === "cancelled" || !config.account) {
    return html`<h1>취소된 신청이에요</h1>
      <p class="lead">입금하지 말아 주세요. 다시 신청하시려면 <a href="/">신청 화면</a>으로 가 주세요.</p>`;
  }
  return depositCard(order, config.account);
}

export function orderPage(config: SiteConfig, order: Order): string {
  const body = html`${orderBody(config, order)}
    <dl class="summary">
      <div><dt>신청 내용</dt><dd>${planName(config, order)} 1년 · ${formatWon(order.amount)}</dd></div>
      <div><dt>신청한 때</dt><dd>${formatMinute(order.createdAt)}</dd></div>
      <div><dt>필요한 서류</dt><dd>${DOCUMENTS[order.document]}</dd></div>
    </dl>
    <p>고치거나 취소하시려면 ${contactLinks(config)}로 알려 주세요.</p>`;
  return layout(config, { title: "보듬일지 입금 안내", body, isPrivate: true });
}

export function messagePage(config: SiteConfig, title: string, text: string): string {
  const body = html`<h1>${title}</h1><p class="lead">${text}</p><p><a href="/">신청 화면으로</a></p>`;
  return layout(config, { title: `보듬일지 · ${title}`, body, isPrivate: true });
}

export function privacyPage(config: SiteConfig): string {
  const body = html`<h1>개인정보 처리방침</h1>
    <p class="lead">이용권 신청에 필요한 정보만 받아요. 보듬일지에 적은 학생 정보와 상담 기록은 선생님 PC에만 있고, 저희는 받지 않아요.</p>
    <h2>받는 정보와 쓰는 곳</h2>
    <p>이름, 이메일, 학교 이름(선택), 입금자 이름, 필요한 서류를 받아 신청 접수, 입금 확인, 서류 발급, 라이선스 키 안내, 환불에 써요. 현금영수증이나 세금계산서를 고르시면 발급에 필요한 정보를 이메일로 따로 여쭤봐요.</p>
    <h2>보관 기간</h2>
    <p>입금하지 않은 신청은 ${UNPAID_KEEP_DAYS}일 뒤에 지워요. 입금한 신청은 전자상거래법에 따라 ${PAID_KEEP_YEARS}년 동안 보관한 뒤 지워요.</p>
    <h2>저장하는 곳</h2>
    <p>신청 정보는 미국 회사 Cloudflare, Inc.의 서버에 암호화된 연결로 보내 저장해요. 다른 곳에 제공하지 않아요.</p>
    <h2>동의하지 않을 권리</h2>
    <p>동의하지 않으셔도 되지만, 그러면 이 페이지로는 신청할 수 없어요.</p>
    <h2>보기, 고치기, 지우기</h2>
    <p>내 정보를 보거나 고치거나 지우고 싶으면 개인정보 보호책임자 ${config.business?.owner ?? "운영자"}(<a href="mailto:${config.email}">${config.email}</a>)에게 알려 주세요. 10일 안에 답해 드려요.</p>`;
  return layout(config, { title: "보듬일지 개인정보 처리방침", body });
}

/** 관리자가 자기 메일 앱에서 보낼 입금 확인 메일. 저절로 나가지 않는다. */
export function paidMailLink(order: Order, orderUrl: string): string {
  const subject = "[보듬일지] 입금을 확인했습니다";
  const text = [
    `${order.name} 선생님, 안녕하세요.`,
    "",
    `보듬일지 이용권 ${formatWon(order.amount)} 입금을 확인했습니다. 고맙습니다.`,
    "라이선스 키는 정식판이 나오면 이 주소로 보내 드리겠습니다. 그때까지는 지금처럼 쓰시면 됩니다.",
    "",
    `신청 내용: ${orderUrl}`,
  ].join("\r\n");
  return `mailto:${encodeURIComponent(order.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}

const ACTIONS: Record<OrderStatus, readonly { to: OrderStatus; label: string }[]> = {
  waiting: [{ to: "paid", label: "입금 확인" }, { to: "cancelled", label: "취소" }],
  paid: [{ to: "waiting", label: "입금 대기로 되돌리기" }, { to: "cancelled", label: "환불·취소" }],
  cancelled: [{ to: "waiting", label: "입금 대기로 되돌리기" }],
};

function adminRow(config: SiteConfig, order: Order, origin: string): Html {
  const orderUrl = `${origin}/orders/${order.id}`;
  return html`<li class="card order ${order.status}">
    <div class="order-head">
      <b>${order.depositor}</b><strong>${formatWon(order.amount)}</strong>
      <span class="badge">${STATUSES[order.status]}</span>
    </div>
    <p>${order.name} · <a href="mailto:${order.email}">${order.email}</a>${order.school ? ` · ${order.school}` : ""}</p>
    <p class="hint">${planName(config, order)} · 서류: ${DOCUMENTS[order.document]} · 신청 ${formatMinute(order.createdAt)}${
      order.paidAt === null ? "" : ` · 입금 확인 ${formatMinute(order.paidAt)}`
    }</p>
    <div class="actions">
      ${ACTIONS[order.status].map(
        ({ to, label }) => html`<form method="post" action="/admin/orders/${order.id}">
          <button name="status" value="${to}" class="${to === "paid" ? "" : "quiet"}">${label}</button>
        </form>`,
      )}
      ${order.status === "paid" ? html`<a href="${paidMailLink(order, orderUrl)}">확인 메일 쓰기</a>` : null}
      <a href="${orderUrl}">신청 화면 보기</a>
    </div>
  </li>`;
}

export function adminPage(config: SiteConfig, orders: readonly Order[], origin: string): string {
  const waiting = orders.filter((order) => order.status === "waiting").length;
  const body = html`<h1>이용권 신청</h1>
    <p class="lead">입금을 기다리는 신청이 ${waiting}건 있어요. 통장의 입금자 이름, 금액과 맞춰 본 뒤 입금 확인을 눌러 주세요.</p>
    ${orders.length === 0 ? html`<p class="card">아직 신청이 없어요.</p>` : null}
    <ul class="orders">${orders.map((order) => adminRow(config, order, origin))}</ul>`;
  return layout(config, { title: "보듬일지 신청 관리", body, isPrivate: true });
}
