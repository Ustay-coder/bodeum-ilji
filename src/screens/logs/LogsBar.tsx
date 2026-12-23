import { useState } from "react";
import type { Lookup } from "../../api";
import { CHEV_D } from "../../components/Ui";
import { rangeShort } from "../../time";
import { FilterPopover } from "./FilterPopover";
import { Finder } from "./Finder";
import { RangePopover } from "./RangePopover";
import { countPicks, type LogsView, type Period } from "./view";

type OpenPopover = "range" | "filter" | null;

const PERIODS: [Exclude<Period, "range">, string][] = [
  ["today", "오늘"],
  ["week", "이번 주"],
  ["month", "이번 달"],
];

function PeriodTabs(props: { view: LogsView; rangeOpen: boolean; onPick: (p: Exclude<Period, "range">) => void; onRange: () => void }) {
  const { period, custom } = props.view;
  return (
    <div className="tabs2" role="tablist" aria-label="기간">
      {PERIODS.map(([p, name]) => (
        <button key={p} type="button" role="tab" aria-selected={period === p} onClick={() => props.onPick(p)}>
          {name}
        </button>
      ))}
      <button type="button" role="tab" aria-selected={period === "range"} aria-haspopup="dialog" aria-expanded={props.rangeOpen} onClick={props.onRange}>
        {period === "range" ? (
          <>
            {rangeShort(custom)} <span className="chv">{CHEV_D}</span>
          </>
        ) : (
          "기간 선택"
        )}
      </button>
    </div>
  );
}

/** 기간 탭 + 검색·필터 한 칸. keyword는 입력 중인 글자라 view의 검색어보다 조금 앞선다 (useKeyword) */
export function LogsBar(props: {
  view: LogsView;
  onChange: (p: Partial<LogsView>) => void;
  keyword: string;
  onKeyword: (keyword: string) => void;
  cats: Lookup[];
  acts: Lookup[];
  total: number;
}) {
  const { view, onChange: change } = props;
  const [popover, setPopover] = useState<OpenPopover>(null);
  const close = () => setPopover(null);
  const toggle = (which: OpenPopover) => setPopover((open) => (open === which ? null : which));

  return (
    <div className="lbar">
      <PeriodTabs
        view={view}
        rangeOpen={popover === "range"}
        onRange={() => toggle("range")}
        onPick={(period) => {
          close();
          change({ period });
        }}
      />
      <Finder value={props.keyword} onChange={props.onKeyword} picks={countPicks(view)} filterOpen={popover === "filter"} onFilter={() => toggle("filter")} />
      {popover === "range" && (
        <RangePopover
          value={view.custom}
          onClose={close}
          onApply={(custom) => {
            close();
            change({ period: "range", custom });
          }}
        />
      )}
      {popover === "filter" && <FilterPopover view={view} cats={props.cats} acts={props.acts} total={props.total} onChange={change} onClose={close} />}
    </div>
  );
}
