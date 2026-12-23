import { isAppError, type Medicine, type MedicineInput } from "../../api";

/** 입력 칸의 값. 수량과 유통기한은 비워 둘 수 있어 글자로 들고 있다 */
export type MedicineDraft = Record<keyof MedicineInput, string>;

export const toDraft = (m: Medicine | null): MedicineDraft => ({
  expires_on: m?.expires_on ?? "",
  name: m?.name ?? "",
  unit: m?.unit ?? "",
  purchased: m ? String(m.purchased) : "",
  on_hand: m ? String(m.on_hand) : "",
  memo: m?.memo ?? "",
});

/** 빈 수량 칸은 0 */
export const qty = (v: string) => (v.trim() === "" ? 0 : Number.parseInt(v, 10));

export const toInput = (d: MedicineDraft): MedicineInput => ({
  name: d.name,
  unit: d.unit,
  purchased: qty(d.purchased),
  on_hand: qty(d.on_hand),
  memo: d.memo,
  expires_on: d.expires_on || null,
});

export function saveError(e: unknown): string {
  if (isAppError(e) && e.code === "DUPLICATE_NAME") return "이름과 단위가 같은 약품이 이미 있어요.";
  if (isAppError(e) && e.code === "VALIDATION" && e.field === "expires_on") return "유통기한 날짜를 다시 확인해 주세요.";
  return "저장하지 못했어요. 다시 해 주세요.";
}
