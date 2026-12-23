import { useEffect, useState } from "react";
import { api, studentMeta, type Draft, type Lookup, type Student } from "../../api";
import { AskDialog } from "../../components/Ui";
import type { DraftPayload } from "./Record";
import { ago } from "./StudentStep";

/** 쓰던 상담이 있는데 다른 학생을 골랐을 때. 임시 저장은 한 건뿐이라 먼저 묻는다 (v0.1.6) */
export function DraftAsk(props: {
  draft: Draft;
  cats: Lookup[];
  onResume: () => Promise<void>;
  onDrop: () => Promise<void>;
  onDismiss: () => void;
}) {
  const [p] = useState<Partial<DraftPayload>>(() => {
    try {
      return JSON.parse(props.draft.payload) as DraftPayload;
    } catch {
      return {};
    }
  });
  const [students, setStudents] = useState<Student[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.studentsGet(p.studentIds ?? []).then(setStudents).catch(() => undefined);
  }, [p]);

  const run = (f: () => Promise<void>, message: string) => {
    setBusy(true);
    setError(null);
    f().catch(() => {
      setBusy(false);
      setError(message);
    });
  };
  const first = students[0];
  const who = first ? (students.length > 1 ? `${first.name} 외 ${students.length - 1}명` : first.name) : null;
  const meta = [students.length === 1 && studentMeta(first), ago(props.draft.updated_at)].filter(Boolean).join(" · ");
  const what = [props.cats.filter((c) => p.categoryIds?.includes(c.id)).map((c) => c.name).join(", "), p.complaint?.trim()].filter(Boolean).join(" · ");
  return (
    <AskDialog
      title="쓰던 상담이 있어요"
      sub="새 상담을 시작하면 쓰던 내용은 지워져요."
      keep={{ label: "이어 쓰기", onClick: () => run(props.onResume, "쓰던 상담을 불러오지 못했어요.") }}
      drop={{ label: "지우고 새로 시작", onClick: () => run(props.onDrop, "지우지 못했어요. 다시 해 주세요.") }}
      busy={busy}
      error={error}
      onDismiss={props.onDismiss}
    >
      <div className="dlg-what">
        {who && <b>{who}</b>} <span className="muted">{meta}</span>
        {what && <div className="cut">{what}</div>}
      </div>
    </AskDialog>
  );
}
