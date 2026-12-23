import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, isAppError, studentMeta, type Lookup, type RecordRow } from "../../api";
import { Kbd, PENCIL } from "../../components/Brand";
import { useLeave } from "../../components/leave";
import { useEsc } from "../../components/Ui";
import { ampm, dayShort, parseYmd, ymd, hm as toTime } from "../../time";
import { StepFrame, type Form } from "./Record";
import { ComplaintStep, BodyStep } from "./TextSteps";
import { TileStep } from "./TileStep";

type Key = "when" | "cat" | "cc" | "body" | "act";

function fromParts(date: string, time: string): number | null {
  const d = parseYmd(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (d === null || !t) return null;
  return d + (+t[1] * 60 + +t[2]) * 60_000;
}
const same = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * 기록 고치기 (FR-C07): 확인 화면 모양. 연필을 누르면 그 단계 화면만 열리고 "적용"하면 돌아온다.
 * 학생은 바꾸지 않는다. 사이드바는 접힘, Esc 닫기.
 */
export function RecordEdit(props: { id: number; onClose: () => void; onSaved: (r: RecordRow, changed: Key[]) => void }) {
  const [orig, setOrig] = useState<RecordRow | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [cats, setCats] = useState<Lookup[]>([]);
  const [acts, setActs] = useState<Lookup[]>([]);
  const [step, setStep] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    Promise.all([api.recordGet(props.id), api.lookupList("category"), api.lookupList("action")])
      .then(([r, c, a]) => {
        setOrig(r);
        // 나중에 꺼진 분류·조치도 이 기록에 붙어 있으면 타일로 보여 준다 (S7 설정)
        const withOff = (list: Lookup[], ids: number[], names: string[]) => [
          ...list,
          ...ids.flatMap((id, i) => (list.some((x) => x.id === id) ? [] : [{ id, name: names[i] }])),
        ];
        setCats(withOff(c, r.category_ids, r.categories));
        setActs(withOff(a, r.action_ids, r.actions));
        setForm({
          students: [r.student],
          categoryIds: r.category_ids,
          complaint: r.chief_complaint ?? "",
          body: r.body,
          actionIds: r.action_ids,
          actionMemo: r.action_memo ?? "",
          occurredAt: r.occurred_at,
        });
        setDate(ymd(r.occurred_at));
        setTime(toTime(r.occurred_at));
      })
      .catch(() => setLoadError(true));
  }, [props.id]);

  const patch = useCallback((p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f)), []);
  const etc = useMemo(() => acts.find((a) => a.name === "기타")?.id ?? null, [acts]);
  const memoOf = (f: Form) => (etc !== null && f.actionIds.includes(etc) ? f.actionMemo.trim() : "");

  const changed: Key[] = useMemo(() => {
    if (!orig || !form) return [];
    const out: Key[] = [];
    if (fromParts(date, time) !== orig.occurred_at) out.push("when");
    if (!same(form.categoryIds, orig.category_ids)) out.push("cat");
    if (form.complaint.trim() !== (orig.chief_complaint ?? "")) out.push("cc");
    if (form.body.trim() !== orig.body) out.push("body");
    if (!same(form.actionIds, orig.action_ids) || memoOf(form) !== (orig.action_memo ?? "")) out.push("act");
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orig, form, date, time, etc]);

  useLeave({
    ask: () => (changed.length > 0 ? { title: "기록 고치기를 그만할까요?", sub: "고친 내용을 저장하지 않아서, 지금 나가면 지워져요." } : null),
  });

  async function save() {
    if (!form || !orig || busy) return;
    if (changed.length === 0) {
      props.onClose();
      return;
    }
    const when = fromParts(date, time);
    if (when === null) {
      setError("날짜와 시각을 확인해 주세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api.recordUpdate(orig.id, {
        occurred_at: when,
        category_ids: form.categoryIds,
        chief_complaint: form.complaint.trim() || null,
        body: form.body,
        action_ids: form.actionIds,
        action_memo: memoOf(form) || null,
      });
      props.onSaved(r, changed);
    } catch (e) {
      setBusy(false);
      if (isAppError(e) && e.code === "VALIDATION") {
        const at: { [k: string]: number } = { categories: 1, chief_complaint: 2, body: 3, actions: 4, action_memo: 4 };
        if (e.field in at) {
          setStep(at[e.field]);
          return;
        }
      }
      setError(isAppError(e) && e.code === "NOT_FOUND" ? "이 기록은 지워졌어요." : "저장하지 못했어요. 다시 저장해 주세요.");
    }
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  // 고치기 목록에서 Esc는 닫기, 단계 화면에서는 돌아가기
  useEsc(() => (step === null ? props.onClose() : setStep(null)));
  useEffect(() => {
    if (step !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const back = () => setStep(null);
  const top = orig && (
    <header className="rec-top">
      <span />
      <div className="edit-mid">
        <span className="edit-tag">기록 고치기</span>
        <span className="muted">
          {dayShort(orig.occurred_at)} {ampm(orig.occurred_at)} 상담
        </span>
      </div>
      <div className="right">
        <button type="button" onClick={props.onClose}>
          닫기 <Kbd>Esc</Kbd>
        </button>
      </div>
    </header>
  );

  if (loadError)
    return (
      <div className="rec">
        <p className="alert" role="alert" style={{ margin: "120px auto", maxWidth: 720 }}>
          기록을 불러오지 못했어요. 지워졌을 수 있어요.{" "}
          <button type="button" className="lnk" onClick={props.onClose}>
            돌아가기
          </button>
        </p>
      </div>
    );
  if (!orig || !form) return null;

  const names = (ids: number[], list: Lookup[]) => list.filter((l) => ids.includes(l.id)).map((l) => l.name).join(", ");
  const actText = names(form.actionIds, acts) + (memoOf(form) ? ` (${memoOf(form)})` : "");
  const row = (k: Key, label: string, value: string, to: number) => (
    <div className={`crow ${changed.includes(k) ? "changed" : ""}`}>
      <span className="cl">{label}</span>
      <span className={`cv ${value ? "" : "none"}`}>
        {value || "없음"}
        {changed.includes(k) && <span className="chg">바뀜</span>}
      </span>
      <button type="button" className="pen" aria-label={`${label} 고치기`} onClick={() => setStep(to)}>
        {PENCIL}
      </button>
    </div>
  );

  return (
    <div className="rec">
      {top}
      {step === null && (
        <StepFrame
          dir="bwd"
          title="고칠 곳을 눌러 주세요"
          onBack={props.onClose}
          backLabel="취소"
          next={{ label: busy ? "저장 중" : "고친 내용 저장", keys: "Ctrl+Enter", disabled: busy, onClick: () => void save() }}
          note={error ? <span className="err2" role="alert">{error}</span> : undefined}
        >
          <div className="ctable">
            <div className={`crow ${changed.includes("when") ? "changed" : ""}`}>
              <span className="cl">일시</span>
              <span className="cv when">
                <input type="date" aria-label="상담 날짜" value={date} onChange={(e) => setDate(e.target.value)} />
                <input type="time" aria-label="상담 시각" value={time} onChange={(e) => setTime(e.target.value)} />
                {changed.includes("when") && <span className="chg">바뀜</span>}
              </span>
            </div>
            <div className="crow">
              <span className="cl">학생</span>
              <span className="cv">
                {orig.student.name}
                {studentMeta(orig.student) && <span className="muted"> · {studentMeta(orig.student)}</span>}
              </span>
            </div>
            {row("cat", "분류", names(form.categoryIds, cats), 1)}
            {row("cc", "주호소", form.complaint.trim(), 2)}
            {row("body", "상담 내용", form.body.trim(), 3)}
            {row("act", "조치", actText, 4)}
          </div>
          <p className="helper">학생은 바꿀 수 없어요. 다른 학생 기록이면 지우고 새로 적어 주세요.</p>
        </StepFrame>
      )}
      {step === 1 && (
        <TileStep
          dir="fwd"
          title="어떤 상담이었나요?"
          lead="여러 개 골라도 돼요"
          students={form.students}
          items={cats}
          selected={form.categoryIds}
          onChange={(ids) => patch({ categoryIds: ids })}
          addKind="category"
          onAdded={(it) => setCats((c) => [...c, it])}
          required="분류를 하나 이상 골라 주세요"
          onBack={back}
          onNext={back}
          nextLabel="적용"
          backLabel="← 돌아가기"
        />
      )}
      {step === 2 && <ComplaintStep dir="fwd" form={form} patch={patch} onBack={back} onNext={back} nextLabel="적용" backLabel="← 돌아가기" />}
      {step === 3 && <BodyStep dir="fwd" form={form} patch={patch} onBack={back} onNext={back} nextLabel="적용" backLabel="← 돌아가기" />}
      {step === 4 && (
        <TileStep
          dir="fwd"
          title="어떻게 조치했나요?"
          lead="여러 개 골라도 돼요"
          students={form.students}
          items={acts}
          selected={form.actionIds}
          onChange={(ids) => patch({ actionIds: ids })}
          addKind="action"
          onAdded={(it) => setActs((c) => [...c, it])}
          memo={etc !== null && form.actionIds.includes(etc) ? { value: form.actionMemo, onChange: (v) => patch({ actionMemo: v }) } : undefined}
          onBack={back}
          onNext={back}
          nextLabel="적용"
          backLabel="← 돌아가기"
        />
      )}
    </div>
  );
}
