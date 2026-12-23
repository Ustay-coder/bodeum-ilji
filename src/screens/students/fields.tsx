// 학생 고치기 패널과 한 명 추가 창이 함께 쓰는 입력 칸
import type { StudentDraft } from "./draft";

/** 단추를 나란히 둔 고르기 칸. clearable이면 고른 것을 다시 눌러 비운다 */
export function Seg<T extends string>(props: { label: string; value: T | null; options: [T, string][]; onChange: (v: T | null) => void; clearable?: boolean }) {
  return (
    <div className="sfield">
      <span className="sl">{props.label}</span>
      <span className="seg4" role="radiogroup" aria-label={props.label}>
        {props.options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={props.value === v}
            onClick={() => props.onChange(props.clearable && props.value === v ? null : v)}
          >
            {l}
          </button>
        ))}
      </span>
    </div>
  );
}

const NAME_MAX = 30;

function NumberField(props: { label: string; value: string; onChange: (v: string) => void; max: number }) {
  return (
    <label className="sfield">
      <span className="sl">{props.label}</span>
      <input inputMode="numeric" maxLength={props.max} value={props.value} onChange={(e) => props.onChange(e.target.value.replace(/\D/g, ""))} />
    </label>
  );
}

type DraftFields = { draft: StudentDraft; onChange: (p: Partial<StudentDraft>) => void };

/** 이름. 창이 열리면 커서가 여기 있다 */
export function NameField({ draft, onChange }: DraftFields) {
  return (
    <label className="sfield">
      <span className="sl">이름</span>
      <input autoFocus maxLength={NAME_MAX} value={draft.name} onChange={(e) => onChange({ name: e.target.value })} />
    </label>
  );
}

export function SeatFields({ draft, onChange }: DraftFields) {
  return (
    <>
      <NumberField label="학년" value={draft.grade} onChange={(grade) => onChange({ grade })} max={1} />
      <NumberField label="반" value={draft.class_no} onChange={(class_no) => onChange({ class_no })} max={2} />
      <NumberField label="번호" value={draft.number} onChange={(number) => onChange({ number })} max={2} />
    </>
  );
}

export function SexField({ draft, onChange }: DraftFields) {
  return <Seg label="성별" value={draft.sex} options={[["F", "여"], ["M", "남"]]} clearable onChange={(sex) => onChange({ sex })} />;
}
