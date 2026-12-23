import { useState } from "react";
import { api, type Medicine } from "../api";
import { EmptyCard, type ShowToast } from "../components/Ui";
import { saveXlsx } from "../saveXlsx";
import { countViews } from "./medicines/list";
import { MedicinePanel } from "./medicines/MedicinePanel";
import { MedicineTable } from "./medicines/MedicineTable";
import { MedicineToolbar } from "./medicines/MedicineToolbar";
import { MEDICINE_FIELDS } from "./medicines/tableMotion";
import { useMedicineList } from "./medicines/useMedicineList";
import { useMedicineView } from "./medicines/useMedicineView";
import { useTableMotion, type Imported } from "./medicines/useTableMotion";

const PILL_ICON = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#5548A8" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="3" width="14" height="5" rx="1.5" />
    <path d="M6.5 8h11v11a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" />
    <path d="M12 11.5v5M9.5 14h5" />
  </svg>
);

const changedFields = (before: Medicine, after: Medicine) => MEDICINE_FIELDS.filter((f) => before[f] !== after[f]);

/** 숫자를 세어 갈 출발 값: 가져온 뒤 처음 그릴 때는 가져오기 전 수에서, 새로 생긴 "다 쓴 약품"은 0에서 */
const countFrom = (total: number, drawnBefore: boolean, imported?: Imported | null) =>
  drawnBefore ? { out: 0 } : { all: imported ? Math.max(0, total - imported.created) : undefined };

/**
 * UI-10 약품 현황 (FR-H, 시안 Medicines·MedicineEdit): 약품명·단위·구입 수량·보유 수량·비고.
 * 10가지씩 쪽 넘기기, 검색, 엑셀로 내보내기. 줄을 누르면 오른쪽 패널에서 고친다 (12-19 김지안: 안 A).
 * 약품 추가는 오른쪽 위 "+ 약품 추가 ▾" (한 가지 추가 / 엑셀로 가져오기). 상담 기록의 조치와는 잇지 않는다.
 */
export function Medicines(props: {
  toast: ShowToast;
  reload: number;
  /** 오른쪽 위 메뉴의 "한 가지 추가" */
  adding: boolean;
  onAddingDone: () => void;
  /** 엑셀로 막 가져왔으면 그 결과. 처음 그릴 때 가져온 줄을 빛낸다 */
  imported?: Imported | null;
  /** 유통기한 알림 기간(30·7·0일)과 약품 정보 사이트 이름 */
  expiryDays: number;
  siteName: string;
  /** 알림 줄에서 들어오면 유통기한이 가까운 약품만 */
  soonOnly?: boolean;
  /** 목록을 다시 읽을 때마다 (사이드바 유통기한 개수) */
  onListed?: (list: Medicine[]) => void;
}) {
  const { toast, expiryDays, siteName } = props;
  const { list, failed, reload } = useMedicineList(props.reload, props.onListed);
  const medicineView = useMedicineView(list, expiryDays, props.soonOnly ? "soon" : "all");
  const motion = useTableMotion(list, medicineView, props.imported);
  const [editing, setEditing] = useState<Medicine | null>(null);
  const settings = { expiryDays, siteName, toast };

  const exportAll = () =>
    void saveXlsx({ fileName: "약품현황.xlsx", write: api.medicineExport, doneTitle: (n) => `약품 ${n}가지를 엑셀로 저장했어요`, toast });
  const closePanel = () => {
    setEditing(null);
    if (props.adding) props.onAddingDone();
  };
  const onSaved = (m: Medicine, created: boolean) => {
    motion.land({ ids: [m.id], changed: editing && changedFields(editing, m) });
    closePanel();
    reload();
    toast({ title: created ? `${m.name}을(를) 넣었어요` : `${m.name}을(를) 고쳤어요`, ms: 2500 });
  };
  const onDeleted = (m: Medicine) => {
    closePanel();
    // 지운 줄이 제자리에서 접힌 뒤 다시 읽는다 (되돌리기는 없음)
    motion.fold(m.id, reload);
    toast({ title: `${m.name}을(를) 지웠어요`, ms: 2500 });
  };

  if (failed)
    return (
      <p className="alert" role="alert">
        약품 현황을 불러오지 못했어요.
      </p>
    );
  return (
    <>
      <h1 className="h1">약품 현황</h1>
      {list?.length === 0 && (
        <EmptyCard icon={PILL_ICON} title="아직 약품이 없어요" sub="오른쪽 위 ‘약품 추가’에서 한 가지씩 넣거나, 엑셀 목록을 한꺼번에 가져올 수 있어요" />
      )}
      {list && list.length > 0 && (
        <>
          <MedicineToolbar
            view={medicineView.view}
            counts={countViews(list, expiryDays)}
            countFrom={countFrom(list.length, motion.drawnBefore, props.imported)}
            onView={medicineView.pickView}
            query={medicineView.query}
            onSearch={medicineView.search}
            onClearSearch={medicineView.clearSearch}
            onExport={exportAll}
          />
          <MedicineTable medicineView={medicineView} settings={settings} editingId={editing?.id ?? null} onEdit={setEditing} table={motion.table} />
        </>
      )}
      {(props.adding || editing) && (
        <MedicinePanel key={editing?.id ?? "new"} med={editing} {...settings} onClose={closePanel} onSaved={onSaved} onDeleted={onDeleted} />
      )}
    </>
  );
}
