import type { Lookup } from "../../api";
import { Kbd } from "../../components/Brand";
import { EmptyCard, ICON_FIND, ICON_PEN } from "../../components/Ui";
import { ICON_XL } from "../RecImport";
import { countPicks, describeView, periodLabel, type LogsView } from "./view";

/** 결과가 없을 때. 까닭(첫 사용, 조건, 기간)에 맞는 다음 할 일을 권한다 */
export function LogsEmpty(props: {
  view: LogsView;
  cats: Lookup[];
  acts: Lookup[];
  /** 상담 기록이 하나도 없으면 첫 빈 화면 (시안 LogFirstEmpty) */
  noRecords?: boolean;
  onNew?: () => void;
  onImportRecords?: () => void;
  onClear: () => void;
}) {
  const { view } = props;
  const filtered = countPicks(view) > 0;
  if (filtered || view.keyword.trim())
    return (
      <EmptyCard className="rise" icon={ICON_FIND} title="조건에 맞는 기록이 없어요" sub={describeView(view, props.cats, props.acts)}>
        <button type="button" className="b2 sm" onClick={props.onClear}>
          {filtered ? "필터 끄기" : "검색 지우기"}
        </button>
      </EmptyCard>
    );
  if (props.noRecords)
    return (
      <EmptyCard className="rise" icon={ICON_XL} title="아직 상담 기록이 없어요" sub="첫 상담을 기록하거나, 엑셀로 쓰던 기록을 한꺼번에 가져올 수 있어요">
        <button type="button" className="b1 sm" onClick={props.onNew}>
          첫 상담 기록하기
        </button>
        <button type="button" className="b2 sm" onClick={props.onImportRecords}>
          엑셀로 쓰던 기록 가져오기
        </button>
      </EmptyCard>
    );
  if (view.period !== "today") return <EmptyCard className="rise" icon={ICON_PEN} title="이 기간에는 기록이 없어요" sub={periodLabel(view)} />;
  return (
    <EmptyCard
      className="rise"
      icon={ICON_PEN}
      title="오늘은 아직 기록이 없어요"
      sub={
        <>
          오른쪽 위 새 상담이나 <Kbd>Ctrl+N</Kbd> 으로 시작해요
        </>
      }
    />
  );
}
