import { useState } from "react";
import { api, type Medicine } from "../../api";
import { Kbd } from "../../components/Brand";
import { PanelHead } from "../../components/PanelHead";
import { ConfirmDialog, SidePanel, type ShowToast } from "../../components/Ui";
import { md } from "../../time";
import { saveError, toDraft, toInput, type MedicineDraft } from "./draft";
import { MedicineForm } from "./MedicineForm";

type PanelEvents = { onSaved: (m: Medicine, created: boolean) => void; onDeleted: (m: Medicine) => void };

/** 고치는 중인 값과 저장·지우기. 끝나면 패널이 닫히므로 busy는 실패했을 때만 푼다 */
function useMedicineEdit(med: Medicine | null, { onSaved, onDeleted }: PanelEvents) {
  const [draft, setDraft] = useState(() => toDraft(med));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    if (!draft.name.trim()) {
      setError("약품명을 넣어 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const input = toInput(draft);
      onSaved(med ? await api.medicineUpdate(med.id, input) : await api.medicineCreate(input), !med);
    } catch (e) {
      setBusy(false);
      setError(saveError(e));
    }
  }

  async function remove(target: Medicine) {
    setBusy(true);
    try {
      await api.medicineDelete(target.id);
      onDeleted(target);
    } catch {
      setBusy(false);
      setError("지우지 못했어요. 다시 해 주세요.");
    }
  }

  const change = (p: Partial<MedicineDraft>) => setDraft((d) => ({ ...d, ...p }));
  return { draft, change, error, busy, save, remove };
}

function DeleteConfirm(props: { name: string; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog title={`${props.name}을(를) 지울까요?`} confirm="지우기" danger busy={props.busy} onCancel={props.onCancel} onConfirm={props.onConfirm}>
      <div className="dlg-sub">약품 현황에서 빠져요. 상담 기록은 바뀌지 않아요.</div>
    </ConfirmDialog>
  );
}

/** 약품 고치기·추가 패널 (520 폭). med가 없으면 추가. 아래 약품 지우기·취소·저장 */
export function MedicinePanel(
  props: PanelEvents & { med: Medicine | null; expiryDays: number; siteName: string; toast: ShowToast; onClose: () => void },
) {
  const { med, onClose } = props;
  const edit = useMedicineEdit(med, props);
  const [confirming, setConfirming] = useState(false);
  const title = med ? "약품 고치기" : "약품 추가";
  const save = () => void edit.save();
  return (
    <SidePanel
      label={title}
      onClose={onClose}
      escActive={!confirming}
      foot={
        <>
          {med && (
            <button type="button" className="lnk danger" style={{ marginRight: "auto" }} onClick={() => setConfirming(true)}>
              약품 지우기
            </button>
          )}
          <button type="button" className="b2 sm" onClick={onClose}>
            취소
          </button>
          <button type="button" className="b1 sm" disabled={edit.busy} onClick={save}>
            저장 <Kbd light>Ctrl+Enter</Kbd>
          </button>
        </>
      }
    >
      <PanelHead name={title} meta={med ? `마지막 고침 ${md(med.updated_at)}` : "약품명만 꼭 넣어 주세요"} onClose={onClose} />
      <MedicineForm
        med={med}
        draft={edit.draft}
        onChange={edit.change}
        onSave={save}
        error={edit.error}
        expiryDays={props.expiryDays}
        siteName={props.siteName}
        toast={props.toast}
      />
      {confirming && med && (
        <DeleteConfirm
          name={med.name}
          busy={edit.busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void edit.remove(med).then(() => setConfirming(false))}
        />
      )}
    </SidePanel>
  );
}
