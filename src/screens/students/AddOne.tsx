import { useState } from "react";
import { api, isAppError, type Student } from "../../api";
import { Kbd } from "../../components/Brand";
import { Modal } from "../../components/Ui";
import { checkDraft, toDraft, toInput, type StudentDraft } from "./draft";
import { NameField, SeatFields, SexField } from "./fields";

/** 추가하지 못한 까닭. 같은 자리 학생이 있으면 그 학생 id도 */
type AddError = { text: string; existing?: number };

function toAddError(e: unknown, d: StudentDraft): AddError {
  if (isAppError(e) && e.code === "DUPLICATE_STUDENT")
    return { text: `${d.grade}학년 ${d.class_no}반 ${d.number}번 학생이 이미 있어요.`, existing: e.student_id };
  return { text: "추가하지 못했어요. 다시 해 주세요." };
}

function Foot(props: { error: AddError | null; busy: boolean; onOpenExisting: (id: number) => void; onClose: () => void; onAdd: () => void }) {
  const { error } = props;
  const existing = error?.existing;
  return (
    <>
      <span className="err2" role="alert">
        {error?.text}
        {existing !== undefined && (
          <button type="button" className="lnk" style={{ marginLeft: 8 }} onClick={() => props.onOpenExisting(existing)}>
            그 학생 보기
          </button>
        )}
      </span>
      <span style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <button type="button" className="lnk mute" onClick={props.onClose}>
          취소
        </button>
        <button type="button" className="b1 sm" disabled={props.busy} onClick={props.onAdd}>
          추가 <Kbd light>Enter</Kbd>
        </button>
      </span>
    </>
  );
}

/** 한 명 추가 창 (FR-B02) */
export function AddOne(props: { year: number; onClose: () => void; onAdded: (s: Student) => void; onOpenExisting: (id: number) => void }) {
  const [draft, setDraft] = useState(() => toDraft());
  const [error, setError] = useState<AddError | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (p: Partial<StudentDraft>) => setDraft((d) => ({ ...d, ...p }));

  async function add() {
    const bad = checkDraft(draft);
    setError(bad ? { text: bad } : null);
    if (bad) return;
    setBusy(true);
    try {
      props.onAdded(await api.studentCreate(toInput(draft, props.year)));
    } catch (e) {
      setBusy(false);
      setError(toAddError(e, draft));
    }
  }
  const addOnEnter = (e: React.KeyboardEvent) => {
    // 한글 조합을 끝내는 Enter와 단추 위의 Enter는 추가가 아니다
    if (e.key !== "Enter" || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    void add();
  };

  return (
    <Modal
      title={
        <span>
          한 명 추가 <span className="muted small" style={{ marginLeft: 8 }}>{props.year}학년도</span>
        </span>
      }
      onClose={props.onClose}
      foot={<Foot error={error} busy={busy} onOpenExisting={props.onOpenExisting} onClose={props.onClose} onAdd={() => void add()} />}
    >
      <div className="p-form" onKeyDown={addOnEnter}>
        <NameField draft={draft} onChange={change} />
        <div className="row4">
          <SeatFields draft={draft} onChange={change} />
          <SexField draft={draft} onChange={change} />
        </div>
        <p className="helper">학년·반·번호·성별은 모르면 비워 둬도 돼요. 같은 학년·반·번호 학생이 있으면 알려 드려요.</p>
      </div>
    </Modal>
  );
}
