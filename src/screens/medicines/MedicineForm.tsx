import { useEffect, useRef, type ReactNode } from "react";
import type { Medicine } from "../../api";
import type { ShowToast } from "../../components/Ui";
import { reducedMotion } from "../onboarding/motion";
import { qty, type MedicineDraft } from "./draft";
import { DrugLookup } from "./DrugLookup";
import { ExpiryHint } from "./Expiry";

const MAX_QTY = 999_999;

function QtyField(props: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const n = qty(props.value);
  const set = (v: number, el: HTMLElement) => {
    props.onChange(String(Math.max(0, Math.min(MAX_QTY, v))));
    // 누른 단추가 0.15초 톡 눌렸다 돌아온다 (값은 이미 바뀜)
    if (!reducedMotion()) el.animate([{ transform: "scale(.9)" }, { transform: "none" }], { duration: 150, easing: "ease-out" });
  };
  return (
    <div className="sfield">
      <span className="sl">{props.label}</span>
      <span className="qty">
        <button type="button" aria-label={`${props.label} 하나 빼기`} disabled={n <= 0} onClick={(e) => set(n - 1, e.currentTarget)}>
          −
        </button>
        <input
          className="in"
          inputMode="numeric"
          aria-label={props.label}
          maxLength={6}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value.replace(/\D/g, ""))}
        />
        <button type="button" aria-label={`${props.label} 하나 더하기`} onClick={(e) => set(n + 1, e.currentTarget)}>
          +
        </button>
        {props.hint && <span className="qhint">{props.hint}</span>}
      </span>
    </div>
  );
}

function OptionalLabel({ children }: { children: ReactNode }) {
  return (
    <span className="sl">
      {children}
      <em className="opt">선택</em>
    </span>
  );
}

/** 날짜를 고르면 옆에 남은 날이 바로 보인다 (표와 같은 꼬리표) */
function ExpiryField(props: { value: string; days: number; onChange: (v: string) => void }) {
  return (
    <div className="sfield">
      <OptionalLabel>유통기한</OptionalLabel>
      <span className="expline">
        <input
          className="in"
          type="date"
          min="2000-01-01"
          max="2100-12-31"
          style={{ width: 220 }}
          value={props.value}
          aria-label="유통기한"
          onChange={(e) => props.onChange(e.target.value)}
        />
        <ExpiryHint key={props.value} value={props.value} days={props.days} />
      </span>
    </div>
  );
}

/** 고치는 중이고 보유 수량이 달라졌으면 "120 → 118" */
function onHandHint(med: Medicine | null, onHand: string): string | undefined {
  if (!med || onHand.trim() === "" || onHand.trim() === String(med.on_hand)) return undefined;
  return `${med.on_hand.toLocaleString()} → ${qty(onHand).toLocaleString()}`;
}

/** 약품 고치기·추가 패널의 칸들. 위아래로 쌓고 수량은 −/+. 유통기한과 비고는 한 묶음 */
export function MedicineForm(props: {
  med: Medicine | null;
  draft: MedicineDraft;
  onChange: (p: Partial<MedicineDraft>) => void;
  onSave: () => void;
  error: string | null;
  expiryDays: number;
  siteName: string;
  toast: ShowToast;
}) {
  const { draft: d, onChange } = props;
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const saveOnCtrlEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || !e.ctrlKey) return;
    e.preventDefault();
    props.onSave();
  };
  return (
    <div className="p-form medform" onKeyDown={saveOnCtrlEnter}>
      <label className="sfield">
        <span className="sl">약품명</span>
        <input ref={first} className="in" maxLength={50} value={d.name} onChange={(e) => onChange({ name: e.target.value })} />
      </label>
      {d.name.trim() && (
        <span className="lookrow">
          <DrugLookup name={d.name.trim()} site={props.siteName} toast={props.toast} wide />
        </span>
      )}
      <label className="sfield" style={{ width: 160 }}>
        <OptionalLabel>단위</OptionalLabel>
        <input className="in" maxLength={10} placeholder="정, 병, 개" value={d.unit} onChange={(e) => onChange({ unit: e.target.value })} />
      </label>
      <hr className="mdiv" />
      <QtyField label="구입 수량" value={d.purchased} onChange={(purchased) => onChange({ purchased })} />
      <QtyField label="보유 수량" value={d.on_hand} onChange={(on_hand) => onChange({ on_hand })} hint={onHandHint(props.med, d.on_hand)} />
      <hr className="mdiv" />
      <ExpiryField value={d.expires_on} days={props.expiryDays} onChange={(expires_on) => onChange({ expires_on })} />
      <label className="sfield">
        <OptionalLabel>비고</OptionalLabel>
        <input className="in" maxLength={200} placeholder="효능, 보관 위치 등" value={d.memo} onChange={(e) => onChange({ memo: e.target.value })} />
      </label>
      {props.error && (
        <p className="err2" role="alert">
          {props.error}
        </p>
      )}
    </div>
  );
}
