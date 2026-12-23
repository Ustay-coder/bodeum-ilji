import { SEARCH } from "./Ui";

/** 목록 위 검색칸의 속: 돋보기, 입력 칸, 지우기 단추. 폭이 늘어나는 겉모양은 화면마다 달라 바깥에서 감싼다 */
export function SearchInput(props: {
  label: string;
  placeholder: string;
  maxLength: number;
  value: string;
  onChange: (v: string) => void;
  /** Esc나 ✕로 지울 때 */
  onClear: () => void;
  clearLabel?: string;
  /** ✕를 눌러도 커서를 칸에 둔다. 칸을 벗어나면 접히는 검색칸에 쓴다 */
  keepFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  /** 빈 칸에서 Esc. 없으면 Esc를 뒤의 창에 넘긴다 */
  onEmptyEsc?: (input: HTMLInputElement) => void;
}) {
  const { value, onClear, onEmptyEsc } = props;
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape" || (!value && !onEmptyEsc)) return;
    e.stopPropagation();
    if (value) onClear();
    else onEmptyEsc?.(e.currentTarget);
  };
  return (
    <>
      {SEARCH}
      <input
        aria-label={props.label}
        placeholder={props.placeholder}
        maxLength={props.maxLength}
        value={value}
        onFocus={props.onFocus}
        onBlur={props.onBlur}
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {value && (
        <button
          type="button"
          className="clr"
          aria-label={props.clearLabel ?? "검색 지우기"}
          onMouseDown={props.keepFocus ? (e) => e.preventDefault() : undefined}
          onClick={onClear}
        >
          ✕
        </button>
      )}
    </>
  );
}
