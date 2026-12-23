import { useEffect, useState } from "react";
import { api, isAppError, seatLabel, sexLabel, statusLabel, type RosterRow, type Student } from "../../api";
import { Kbd } from "../../components/Brand";
import { PanelHead } from "../../components/PanelHead";
import { SidePanel } from "../../components/Ui";
import { checkDraft, toDraft, toInput, type StudentDraft } from "./draft";
import { NameField, SeatFields, Seg, SexField } from "./fields";
import { StudentInfo } from "./StudentInfo";
import { usePastStudent } from "./usePastStudent";

const saveError = (e: unknown) =>
  isAppError(e) && e.code === "DUPLICATE_STUDENT" ? "같은 학년·반·번호 학생이 이미 있어요." : "저장하지 못했어요. 다시 해 주세요.";

/** 고치는 중인 값과 저장. 다른 학생을 열거나 명부를 다시 읽으면 보기로 돌아간다 */
function useStudentEdit(student: Student, onSaved: (s: Student) => void) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => toDraft(student));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEditing(false);
    setDraft(toDraft(student));
    setError(null);
  }, [student]);

  async function save() {
    const bad = checkDraft(draft);
    setError(bad);
    if (bad) return;
    setBusy(true);
    try {
      let saved = await api.studentUpdate(student.id, toInput(draft, student.school_year));
      if (draft.status !== student.status) saved = await api.studentSetStatus(student.id, draft.status);
      setEditing(false);
      onSaved(saved);
    } catch (e) {
      setError(saveError(e));
    } finally {
      setBusy(false);
    }
  }

  const change = (p: Partial<StudentDraft>) => setDraft((d) => ({ ...d, ...p }));
  return { editing, setEditing, draft, change, error, busy, save };
}

function EditForm(props: { draft: StudentDraft; onChange: (p: Partial<StudentDraft>) => void; onSave: () => void }) {
  const { draft, onChange } = props;
  return (
    <div
      className="p-form"
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.ctrlKey) {
          e.preventDefault();
          props.onSave();
        }
      }}
    >
      <NameField draft={draft} onChange={onChange} />
      <div className="row3">
        <SeatFields draft={draft} onChange={onChange} />
      </div>
      <div className="row2">
        <SexField draft={draft} onChange={onChange} />
        <Seg
          label="상태"
          value={draft.status}
          options={[["enrolled", "재학"], ["transferred", "전출"], ["graduated", "졸업"]]}
          onChange={(status) => status && onChange({ status })}
        />
      </div>
      <p className="helper">전출·졸업으로 바꾸면 검색에 나오지 않지만, 상담 기록은 그대로 남아요.</p>
    </div>
  );
}

/** 학생 열기·고치기 패널 */
export function StudentPanel(props: { row: RosterRow; onClose: () => void; onHistory: () => void; onSaved: (s: Student) => void }) {
  const s = props.row.student;
  const edit = useStudentEdit(s, props.onSaved);
  // 고치기를 오가도 다시 읽지 않게 패널이 들고 있다
  const pastStudent = usePastStudent(s);
  const stopEditing = () => edit.setEditing(false);
  const save = () => void edit.save();
  return (
    <SidePanel
      label="학생"
      onClose={edit.editing ? stopEditing : props.onClose}
      foot={
        edit.editing && (
          <>
            <button type="button" className="lnk mute" onClick={stopEditing}>
              취소
            </button>
            <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
              {edit.error && <span className="err2" role="alert">{edit.error}</span>}
              <button type="button" className="b1 sm" disabled={edit.busy} onClick={save}>
                저장 <Kbd light>Ctrl+Enter</Kbd>
              </button>
            </span>
          </>
        )
      }
    >
      <PanelHead
        name={s.name}
        meta={
          <>
            {s.school_year}학년도 {seatLabel(s)} · {sexLabel(s.sex)} · {statusLabel(s.status)}
          </>
        }
        onClose={props.onClose}
      />
      {edit.editing ? (
        <EditForm draft={edit.draft} onChange={edit.change} onSave={save} />
      ) : (
        <StudentInfo row={props.row} pastStudent={pastStudent} onEdit={() => edit.setEditing(true)} onHistory={props.onHistory} />
      )}
    </SidePanel>
  );
}
