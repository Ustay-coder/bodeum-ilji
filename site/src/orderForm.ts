import type { SiteConfig } from "./config";
import { html, type Html } from "./html";
import { contactLinks, formatWon, layout } from "./layout";
import { DEPOSIT_DAYS, DOCUMENTS, EMPTY_FIELDS, type OrderErrors, type OrderFields } from "./order";

interface TextField {
  key: "name" | "email" | "school" | "depositor";
  label: string;
  hint?: string;
  type?: "email";
  autocomplete: string;
  maxLength: number;
  isOptional?: boolean;
  /** 비워 두거나 잘못 적었을 때 바로 보여 줄 말 */
  message: string;
}

const TEXT_FIELDS: readonly TextField[] = [
  { key: "name", label: "이름", autocomplete: "name", maxLength: 40, message: "이름을 적어 주세요." },
  {
    key: "email",
    label: "이메일",
    hint: "입금 확인과 라이선스 키를 이 주소로 보내 드려요.",
    type: "email",
    autocomplete: "email",
    maxLength: 120,
    message: "이메일 주소를 확인해 주세요. 예: teacher@school.kr",
  },
  {
    key: "school",
    label: "학교 이름",
    hint: "학교 구매일 때만 꼭 적어 주세요.",
    autocomplete: "organization",
    maxLength: 60,
    isOptional: true,
    message: "학교 구매는 학교 이름이 필요해요.",
  },
  {
    key: "depositor",
    label: "입금자 이름",
    hint: "통장에 찍힐 이름이에요. 학교에서 보내면 학교 이름을 적어 주세요.",
    autocomplete: "off",
    maxLength: 40,
    message: "통장에 찍힐 입금자 이름을 적어 주세요.",
  },
];

function errorText(key: string, serverError: string | undefined, message: string): Html {
  return html`<p class="error${serverError ? " shown" : ""}" id="${key}-error">${serverError ?? message}</p>`;
}

/** 서버가 찾은 잘못은 처음부터 이어 두고, 브라우저가 찾는 잘못은 page.js가 보일 때만 잇는다. */
function describedBy(key: string, hasHint: boolean, hasError: boolean): Html | null {
  const ids = [hasHint ? `${key}-hint` : "", hasError ? `${key}-error` : ""].filter(Boolean).join(" ");
  return ids ? html` aria-describedby="${ids}"` : null;
}

function textField(field: TextField, value: string, error: string | undefined): Html {
  const { key } = field;
  return html`<div class="field">
    <label for="${key}">${field.label}${field.isOptional ? html` <span class="optional">선택</span>` : null}</label>
    ${field.hint ? html`<p class="hint" id="${key}-hint">${field.hint}</p>` : null}
    <input id="${key}" name="${key}" type="${field.type ?? "text"}" value="${value}" maxlength="${field.maxLength}"
      autocomplete="${field.autocomplete}" data-error="${key}-error" aria-invalid="${error ? "true" : "false"}"${describedBy(key, Boolean(field.hint), Boolean(error))}
      ${field.isOptional ? null : html`required`} />
    ${errorText(key, error, field.message)}
  </div>`;
}

function planField(config: SiteConfig, selected: string, error: string | undefined): Html {
  const current = selected || config.plans[0]?.id;
  return html`<fieldset>
    <legend>이용권</legend>
    ${config.plans.map(
      (plan) => html`<label class="choice plan">
        <input type="radio" name="plan" value="${plan.id}" required ${plan.id === current ? html`checked` : null} />
        <span><b>${plan.name} · 1년</b><small>${plan.note}</small></span>
        <strong>${formatWon(plan.amount)}</strong>
      </label>`,
    )}
    <p class="hint">표시된 금액만 내시면 돼요. 한 번만 내고, 자동으로 다시 결제되지 않아요.</p>
    ${error ? errorText("plan", error, error) : null}
  </fieldset>`;
}

function documentField(selected: string, error: string | undefined): Html {
  return html`<fieldset>
    <legend>필요한 서류</legend>
    ${Object.entries(DOCUMENTS).map(
      ([kind, label]) => html`<label class="choice">
        <input type="radio" name="document" value="${kind}" ${kind === selected ? html`checked` : null} />
        <span>${label}</span>
      </label>`,
    )}
    <p class="hint">고르시면 발급에 필요한 내용을 이메일로 여쭤볼게요.</p>
    ${error ? errorText("document", error, error) : null}
  </fieldset>`;
}

function agreeField(isChecked: boolean, error: string | undefined): Html {
  const message = "개인정보 수집에 동의해야 신청할 수 있어요.";
  return html`<div class="field">
    <label class="agree">
      <input type="checkbox" name="agree" value="yes" required data-error="agree-error" aria-invalid="${error ? "true" : "false"}"${describedBy("agree", false, Boolean(error))}
        ${isChecked ? html`checked` : null} />
      <span>신청과 입금 확인에 필요한 개인정보 수집에 동의해요. <a href="/privacy" target="_blank">자세히 보기</a></span>
    </label>
    ${errorText("agree", error, message)}
  </div>`;
}

function orderForm(config: SiteConfig, fields: OrderFields, errors: OrderErrors): Html {
  return html`<form method="post" action="/orders" class="card" aria-labelledby="form-title">
    <h2 id="form-title">신청하기</h2>
    ${Object.keys(errors).length > 0 ? html`<p class="error shown" role="alert">빠졌거나 잘못 적은 칸이 있어요.</p>` : null}
    ${planField(config, fields.plan, errors.plan)}
    ${TEXT_FIELDS.map((field) => textField(field, fields[field.key], errors[field.key]))}
    ${documentField(fields.document, errors.document)}
    ${agreeField(Boolean(fields.agree), errors.agree)}
    <button type="submit">신청하고 계좌 보기</button>
  </form>`;
}

function guide(config: SiteConfig): Html {
  return html`<section class="guide" aria-labelledby="guide-title">
    <h2 id="guide-title">신청하기 전에</h2>
    <dl>
      <div><dt>입금</dt><dd>신청한 날부터 ${DEPOSIT_DAYS}일 안에 보내 주세요. 확인하면 이메일로 알려 드려요.</dd></div>
      <div><dt>라이선스 키</dt><dd>지금은 키 없이 모든 기능을 쓸 수 있어요. 정식판이 나오면 키를 이메일로 보내 드리고, 1년은 키를 처음 등록한 날부터 세요.</dd></div>
      <div><dt>쓸 수 있는 PC</dt><dd>선생님 한 분이 PC 2대까지 쓸 수 있어요.</dd></div>
      <div><dt>1년이 지나면</dt><dd>새 기록은 쓸 수 없지만, 적어 둔 기록은 계속 보고 인쇄하고 백업할 수 있어요.</dd></div>
      <div><dt>환불</dt><dd>입금한 날부터 7일 안에는 이유를 묻지 않고 전액 돌려 드려요. 그 뒤에는 ${contactLinks(config)}로 문의해 주세요.</dd></div>
    </dl>
  </section>`;
}

export function isOpen(config: SiteConfig): boolean {
  return Boolean(config.account && config.business?.address && config.business.phone);
}

export function homePage(config: SiteConfig, fields: OrderFields = EMPTY_FIELDS, errors: OrderErrors = {}): string {
  const body = html`<h1>보듬일지 이용권</h1>
    <p class="lead">보건실 상담 기록을 선생님 PC에만 저장하는 프로그램이에요. 신청서를 보내면 입금하실 계좌가 바로 나와요.</p>
    <p><a class="download" href="${config.downloadUrl}">먼저 무료로 써 보기</a></p>
    ${guide(config)}
    ${
      isOpen(config)
        ? orderForm(config, fields, errors)
        : html`<p class="card">아직 신청을 받지 않아요. ${contactLinks(config)}로 문의해 주세요.</p>`
    }`;
  return layout(config, { title: "보듬일지 이용권 신청", body });
}
