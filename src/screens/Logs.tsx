import { useState } from "react";
import { api, type RecordRow } from "../api";
import { ExportDialog } from "../components/ExportDialog";
import { RecordPanel } from "../components/RecordPanel";
import type { ShowToast } from "../components/Ui";
import { useLookups } from "../useLookups";
import { DayCards } from "./logs/DayCards";
import { LogsBar } from "./logs/LogsBar";
import { LogsEmpty } from "./logs/LogsEmpty";
import { LogsSummary } from "./logs/LogsSummary";
import { useKeyword } from "./logs/useKeyword";
import { useLogSearch } from "./logs/useLogSearch";
import { useRowMotion } from "./logs/useRowMotion";
import { NO_PICKS, printJobOf, type LogsView } from "./logs/view";
import type { PrintJob } from "./Print";

type OpenRecord = { id: number; changed?: string[] };

const deletedToast = (r: RecordRow, onUndo: () => void): Parameters<ShowToast>[0] => ({
  title: `${r.student.name} 학생 기록을 휴지통으로 옮겼어요`,
  detail: "30일 동안은 설정 › 휴지통에서 되돌릴 수 있어요",
  ms: 6000,
  action: { label: "되돌리기", keys: "Ctrl+Z", onClick: onUndo },
});

/**
 * UI-05 일지 목록: 기간 탭 + 검색·필터 한 칸, 건수 요약 한 줄, 날짜별 카드.
 * 줄을 누르면 오른쪽에 기록 열기 (수정·삭제·학생 이력).
 */
export function Logs(props: {
  view: LogsView;
  setView: (f: (v: LogsView) => LogsView) => void;
  highlight: number[];
  open: OpenRecord | null;
  setOpen: (o: OpenRecord | null) => void;
  toast: ShowToast;
  onEdit: (id: number) => void;
  onHistory: (studentId: number) => void;
  onPrint: (job: PrintJob) => void;
  noRecords?: boolean;
  onNew?: () => void;
  onImportRecords?: () => void;
}) {
  const { view, setView, open, setOpen } = props;
  const [exporting, setExporting] = useState(false);
  const [keyword, setKeyword] = useKeyword(view.keyword, setView);
  const lookups = useLookups();
  const { filter, found, failed, reload } = useLogSearch(view);
  const motion = useRowMotion(found, open?.id ?? null);
  const result = found?.r;
  const job = printJobOf(view, filter, lookups, result?.total ?? 0);

  const change = (p: Partial<LogsView>) => setView((v) => ({ ...v, ...p }));
  const clear = () => {
    setKeyword("");
    change({ keyword: "", ...NO_PICKS });
  };
  const undoDelete = (id: number) =>
    void api.recordRestore(id).then(() => {
      motion.expectBack(id);
      reload();
    });
  const onDeleted = (r: RecordRow) => {
    setOpen(null);
    // 지운 줄이 제자리에서 접힌 뒤 다시 읽는다
    motion.fold(r.id, reload);
    props.toast(deletedToast(r, () => undoDelete(r.id)));
  };

  return (
    <>
      <h1 className="h1">일지 목록</h1>
      <LogsBar
        view={view}
        onChange={change}
        keyword={keyword}
        onKeyword={setKeyword}
        cats={lookups.cats}
        acts={lookups.acts}
        total={result?.total ?? 0}
      />
      {failed && (
        <p className="alert" role="alert">
          기록을 불러오지 못했어요. 앱을 다시 실행해 주세요.
        </p>
      )}
      {result && <LogsSummary view={view} result={result} drawnBefore={motion.drawnBefore} onExport={() => setExporting(true)} />}
      {exporting && (
        <ExportDialog
          job={job}
          toast={props.toast}
          onClose={() => setExporting(false)}
          onPrint={() => {
            setExporting(false);
            props.onPrint(job);
          }}
        />
      )}
      {found && found.r.items.length > 0 && (
        <DayCards found={found} highlight={props.highlight} openId={open?.id ?? null} onOpen={(id) => setOpen({ id })} days={motion.days} edge={motion.edge} />
      )}
      {result?.items.length === 0 && (
        <LogsEmpty
          view={view}
          cats={lookups.cats}
          acts={lookups.acts}
          noRecords={props.noRecords}
          onNew={props.onNew}
          onImportRecords={props.onImportRecords}
          onClear={clear}
        />
      )}
      {open && (
        <RecordPanel id={open.id} changed={open.changed} onClose={() => setOpen(null)} onEdit={props.onEdit} onDeleted={onDeleted} onHistory={props.onHistory} />
      )}
    </>
  );
}
