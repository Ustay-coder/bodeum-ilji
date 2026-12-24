/** 며칠마다 할지 고르는 묶음 단추 (백업 알림, 자동 백업) */
export function DaysChoice(props: { label: string; days: readonly number[]; value: number; text: (days: number) => string; onChange: (days: number) => void }) {
  return (
    <span className="seg2 bkseg" role="radiogroup" aria-label={props.label}>
      {props.days.map((d) => (
        <button key={d} type="button" role="radio" aria-checked={props.value === d} aria-pressed={props.value === d} onClick={() => props.onChange(d)}>
          {props.text(d)}
        </button>
      ))}
    </span>
  );
}
