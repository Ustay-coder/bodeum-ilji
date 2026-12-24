import type { Plan } from "./config";

export const DOCUMENTS = {
  none: "필요 없음",
  cash: "현금영수증",
  // 간이과세자는 작년 매출이 4,800만 원 미만이면 세금계산서를 낼 수 없어, 약속하지 않는다
  quote: "견적서와 현금영수증(지출증빙용)",
} as const;

export const STATUSES = {
  waiting: "입금 대기",
  paid: "입금 확인",
  cancelled: "취소",
} as const;

export type DocumentKind = keyof typeof DOCUMENTS;
export type OrderStatus = keyof typeof STATUSES;

export interface OrderRequest {
  plan: string;
  name: string;
  email: string;
  school: string;
  depositor: string;
  document: DocumentKind;
}

export interface Order extends OrderRequest {
  id: string;
  /** 신청할 때의 금액. 나중에 가격을 바꿔도 그대로 둔다 */
  amount: number;
  status: OrderStatus;
  createdAt: number;
  paidAt: number | null;
}

/** 화면에 다시 채워 넣을 수 있게, 신청자가 보낸 그대로의 값 */
export type OrderFields = Record<"plan" | "name" | "email" | "school" | "depositor" | "document" | "agree", string>;
export type OrderErrors = Partial<Record<keyof OrderFields, string>>;

export type ParsedOrder =
  | { ok: true; request: OrderRequest; plan: Plan }
  | { ok: false; fields: OrderFields; errors: OrderErrors };

const DAY = 24 * 60 * 60 * 1000;
export const DEPOSIT_DAYS = 7;
export const UNPAID_KEEP_DAYS = 30;
export const PAID_KEEP_YEARS = 5;

export const EMPTY_FIELDS: OrderFields = {
  plan: "",
  name: "",
  email: "",
  school: "",
  depositor: "",
  document: "none",
  agree: "",
};

export function isDocument(value: string): value is DocumentKind {
  return Object.hasOwn(DOCUMENTS, value);
}

export function isStatus(value: string): value is OrderStatus {
  return Object.hasOwn(STATUSES, value);
}

function readFields(form: FormData): OrderFields {
  const text = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  return {
    plan: text("plan"),
    name: text("name"),
    email: text("email"),
    school: text("school"),
    depositor: text("depositor"),
    document: text("document"),
    agree: text("agree"),
  };
}

function checkFields(fields: OrderFields): OrderErrors {
  const errors: OrderErrors = {};
  if (!fields.name || fields.name.length > 40) errors.name = "이름을 40자 안으로 적어 주세요.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email) || fields.email.length > 120) {
    errors.email = "이메일 주소를 확인해 주세요. 예: teacher@school.kr";
  }
  if (fields.school.length > 60) errors.school = "학교 이름을 60자 안으로 적어 주세요.";
  if (fields.plan === "school" && !fields.school) errors.school = "학교 구매는 학교 이름이 필요해요.";
  if (!fields.depositor || fields.depositor.length > 40) {
    errors.depositor = "통장에 찍힐 입금자 이름을 40자 안으로 적어 주세요.";
  }
  if (!fields.agree) errors.agree = "개인정보 수집에 동의해야 신청할 수 있어요.";
  return errors;
}

export function parseOrder(form: FormData, plans: readonly Plan[]): ParsedOrder {
  const fields = readFields(form);
  const errors = checkFields(fields);
  const plan = plans.find((item) => item.id === fields.plan);
  if (!plan) errors.plan = "이용권을 골라 주세요.";
  if (!isDocument(fields.document)) errors.document = "필요한 서류를 골라 주세요.";
  if (!plan || !isDocument(fields.document) || Object.keys(errors).length > 0) {
    return { ok: false, fields, errors };
  }
  const { name, email, school, depositor, document } = fields;
  return { ok: true, plan, request: { plan: plan.id, name, email, school, depositor, document } };
}

export function depositDeadline(order: Order): number {
  return order.createdAt + DEPOSIT_DAYS * DAY;
}

/** 지울 기준 시각. 입금한 적이 있는 신청은 취소했어도 거래 기록이라 5년 둔다 (전자상거래법 시행령 제6조). */
export function purgeCutoffs(now: number): { unpaidBefore: number; allBefore: number } {
  const allBefore = new Date(now);
  allBefore.setUTCFullYear(allBefore.getUTCFullYear() - PAID_KEEP_YEARS);
  return { unpaidBefore: now - UNPAID_KEEP_DAYS * DAY, allBefore: allBefore.getTime() };
}
