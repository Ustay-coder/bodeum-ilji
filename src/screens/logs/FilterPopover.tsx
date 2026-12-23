import type { Lookup } from "../../api";
import { useEsc } from "../../components/Ui";
import { Count } from "../listMotion";
import { NO_PICKS, type LogsView } from "./view";

type Option = Pick<Lookup, "id" | "name">;
const numbered = (count: number, unit: string): Option[] => Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `${i + 1}${unit}` }));
const GRADES = numbered(6, "학년");
const CLASSES = numbered(12, "반");

const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

function Chip(props: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" className="fchip" aria-pressed={props.on} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

/** 칩 한 묶음. withAll이면 맨 앞에 "전체" (아무것도 고르지 않은 것과 같다) */
function ChipSection(props: { label: string; options: Option[]; picked: number[]; onPick: (ids: number[]) => void; withAll?: boolean }) {
  const { picked, onPick } = props;
  return (
    <div className="fsec">
      <span className="fl">{props.label}</span>
      <div className="fchips">
        {props.withAll && (
          <Chip on={picked.length === 0} onClick={() => onPick([])}>
            전체
          </Chip>
        )}
        {props.options.map((o) => (
          <Chip key={o.id} on={picked.includes(o.id)} onClick={() => onPick(toggle(picked, o.id))}>
            {o.name}
          </Chip>
        ))}
      </div>
    </div>
  );
}

/** 필터 창: 학년·반·분류·조치 칩. 누르는 즉시 목록에 반영 */
export function FilterPopover(props: {
  view: LogsView;
  cats: Lookup[];
  acts: Lookup[];
  total: number;
  onChange: (p: Partial<LogsView>) => void;
  onClose: () => void;
}) {
  const { view, onChange } = props;
  useEsc(props.onClose);
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className="pop filterpop" role="dialog" aria-label="필터">
        <ChipSection label="학년" options={GRADES} picked={view.grades} onPick={(grades) => onChange({ grades })} withAll />
        <ChipSection label="반" options={CLASSES} picked={view.classes} onPick={(classes) => onChange({ classes })} withAll />
        <ChipSection label="분류" options={props.cats} picked={view.cats} onPick={(cats) => onChange({ cats })} />
        <ChipSection label="조치" options={props.acts} picked={view.acts} onPick={(acts) => onChange({ acts })} />
        <div className="pop-foot">
          <button type="button" className="lnk mute" onClick={() => onChange(NO_PICKS)}>
            초기화
          </button>
          <button type="button" className="b1 sm" onClick={props.onClose}>
            결과 <Count n={props.total} />건 보기
          </button>
        </div>
      </div>
    </>
  );
}
