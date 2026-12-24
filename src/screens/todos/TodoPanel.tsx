import { useState } from "react";
import type { Todo, TodoInput } from "../../api";
import { PanelFoot, PanelHead } from "../../components/PanelHead";
import { SidePanel } from "../../components/Ui";
import { parseYmd, whenText } from "../../time";

/** 할 일 고치기 패널: 내용, 날짜, 메모. 지우면 되돌리기 알림이 뜨므로 묻지 않는다 */
export function TodoPanel(props: {
  todo: Todo;
  onClose: () => void;
  /** 됐으면 true. 안 됐으면 알림이 뜨고 패널은 그대로 남는다 */
  onSave: (input: TodoInput) => Promise<boolean>;
  onRemove: () => Promise<boolean>;
}) {
  const { todo, onClose } = props;
  const [draft, setDraft] = useState<TodoInput>({ due_on: todo.due_on, title: todo.title, memo: todo.memo });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const edit = (part: Partial<TodoInput>) => setDraft((d) => ({ ...d, ...part }));

  const closeAfter = async (work: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    if (await work()) onClose();
    else setBusy(false);
  };
  const save = () => {
    if (!draft.title.trim()) return setError("할 일을 적어 주세요.");
    if (parseYmd(draft.due_on) === null) return setError("날짜를 골라 주세요.");
    setError(null);
    void closeAfter(() => props.onSave(draft));
  };

  return (
    <SidePanel
      label="할 일 고치기"
      onClose={onClose}
      foot={<PanelFoot remove={{ label: "할 일 지우기", onClick: () => void closeAfter(props.onRemove) }} busy={busy} onClose={onClose} onSave={save} />}
    >
      <PanelHead name="할 일 고치기" meta={todo.done_at === null ? "아직 안 했어요" : `${whenText(todo.done_at)}에 했어요`} onClose={onClose} />
      <div
        className="p-form medform"
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !e.ctrlKey) return;
          e.preventDefault();
          save();
        }}
      >
        <label className="sfield">
          <span className="sl">할 일</span>
          <input className="in" maxLength={100} value={draft.title} onChange={(e) => edit({ title: e.target.value })} />
        </label>
        <label className="sfield" style={{ width: 220 }}>
          <span className="sl">날짜</span>
          <input className="in" type="date" min="2000-01-01" max="2100-12-31" value={draft.due_on} onChange={(e) => edit({ due_on: e.target.value })} />
        </label>
        <label className="sfield">
          <span className="sl">
            메모<em className="opt">선택</em>
          </span>
          <textarea className="in tarea" rows={4} maxLength={500} placeholder="시간, 장소, 챙길 것 등" value={draft.memo} onChange={(e) => edit({ memo: e.target.value })} />
        </label>
        {error && (
          <p className="err2" role="alert">
            {error}
          </p>
        )}
      </div>
    </SidePanel>
  );
}
