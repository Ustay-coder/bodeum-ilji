// 화면을 옮기며 띄우는 알림 문구. 결과를 받아 알림을 돌려주기만 한다.
import type { BackupInfo, Transport } from "../api";
import { Kbd } from "../components/Brand";
import type { ToastMsg } from "../components/Ui";
import { infoLine } from "../screens/Backup";
import type { Registered } from "../screens/Import";
import { STEP_LABELS, type Saved } from "../screens/record/Record";
import type { ImportedMedicines } from "./screens";

const linkedDetail = (r: Registered) => (r.linked > 0 ? `작년 기록과 이어진 학생 ${r.linked}명` : undefined);

/** 처음 실행에서 명부를 올렸을 때 */
export const firstRosterToast = (r: Registered): ToastMsg => ({
  title: `학생 ${r.count}명을 등록했어요`,
  detail: linkedDetail(r) ?? "이제 첫 상담을 기록해 보세요",
  ms: 4500,
});

/** 학생 명부 화면에서 명부를 가져왔을 때 */
export const rosterToast = (r: Registered): ToastMsg => ({
  title: `${r.year}학년도 학생 ${r.count}명을 등록했어요`,
  detail: linkedDetail(r) ?? "학생 명부에서 확인할 수 있어요",
  ms: 5000,
});

export const ROSTER_SKIPPED: ToastMsg = {
  title: "준비가 끝났어요",
  detail: "학생은 상담할 때 이름을 써서 바로 추가할 수 있어요",
  ms: 4500,
};

export const DRAFT_KEPT: ToastMsg = { title: "쓰던 상담을 임시 저장했어요", detail: "새 상담에서 이어 쓸 수 있어요", ms: 3500 };

export function recordSavedToast({ names }: Saved): ToastMsg {
  const who = names.length > 1 ? `${names[0]} 외 ${names.length - 1}명` : names[0];
  return {
    title: `${who} 학생 상담을 저장했어요`,
    detail: (
      <>
        다음 상담은 <Kbd light>Ctrl+N</Kbd>
      </>
    ),
    ms: 3000,
    steps: STEP_LABELS.length,
  };
}

export const recordEditedToast = (changed: readonly string[]): ToastMsg => ({
  title: changed.length ? "기록을 고쳤어요" : "바뀐 내용이 없어요",
  ms: 2500,
});

export const recordsImportedToast = (r: { records: number; students: number }): ToastMsg => ({
  title: `상담 기록 ${r.records.toLocaleString()}건을 가져왔어요`,
  detail: r.students ? `새 학생 ${r.students}명도 함께 넣었어요` : "설정 › 기존 기록 가져오기에서 되돌릴 수 있어요",
  ms: 5000,
});

export const medicinesImportedToast = (r: ImportedMedicines): ToastMsg => ({
  title: `약품 ${r.created + r.updated}가지를 가져왔어요`,
  detail: r.updated ? `새 약품 ${r.created} · 수량을 바꾼 약품 ${r.updated}` : undefined,
  ms: 4000,
});

export const transportSavedToast = (t: Pick<Transport, "student_name" | "result">): ToastMsg => ({
  title: "후송 기록을 저장했어요",
  detail: t.result.trim() ? t.student_name : `${t.student_name} · 결과는 다녀온 뒤 줄을 눌러 적어요`,
  ms: 4000,
});

export const backupDoneToast = (b: BackupInfo): ToastMsg => ({ title: `${b.place}에 백업했어요`, detail: infoLine(b), ms: 4000 });

export const restoredToast = (b: BackupInfo): ToastMsg => ({ title: "백업 파일로 되살렸어요", detail: infoLine(b), ms: 5000 });
