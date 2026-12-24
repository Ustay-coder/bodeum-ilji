import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, isAppError, studentMeta, type Draft, type Student } from "../../api";
import { Kbd } from "../../components/Brand";
import { useLeave } from "../../components/leave";
import { Steps } from "../../components/Steps";
import { useLookups } from "../../useLookups";
import { DraftAsk } from "./DraftAsk";
import { StepHint, useStepHint } from "./StepHint";
import { StudentStep } from "./StudentStep";
import { TileStep } from "./TileStep";
import { ComplaintStep, BodyStep } from "./TextSteps";
import { ConfirmStep } from "./ConfirmStep";
import { play, snapshot, type Leaving } from "./motion";

export const STEP_LABELS = ["학생", "분류", "주호소", "상담 내용", "조치", "확인"];

export type Form = {
  students: Student[];
  categoryIds: number[];
  complaint: string;
  body: string;
  actionIds: number[];
  actionMemo: string;
  /** 상담 일시 (ms). 비어 있으면 ⑥에 들어갈 때 지금 시각 */
  occurredAt: number | null;
};

export const EMPTY: Form = {
  students: [],
  categoryIds: [],
  complaint: "",
  body: "",
  actionIds: [],
  actionMemo: "",
  occurredAt: null,
};

export type DraftPayload = Omit<Form, "students"> & { v: 1; studentIds: number[] };

export type Saved = { names: string[]; recordIds: number[] };

/**
 * UI-04 상담 기록: ① 학생 → ② 분류 → ③ 주호소 → ④ 상담 내용 → ⑤ 조치 → ⑥ 확인·저장.
 * 한 화면에 한 단계만 보인다. 입력은 1초 쉬면(길어도 5초마다) 암호화 DB에 임시 저장한다 (FR-G08, T7).
 */
export function RecordFlow(props: {
  onSaved: (s: Saved) => void;
  /** 단계가 바뀔 때. ②부터 사이드바가 접힌다 (v0.1.6) */
  onStep: (step: number) => void;
  /** 첫 화면 제목 위 한 줄에 쓴다 */
  schoolName?: string | null;
  /** 기록이 하나도 없을 때만: "전에 쓰던 상담 기록이 있나요? 엑셀에서 가져오기" */
  onImportRecords?: () => void;
  /** 학생 이력에서 "이 학생 새 상담": 학생을 채우고 ② 분류부터 */
  initialStudents?: Student[];
  /** 온보딩을 막 마쳤을 때: 준비 완료 막이 걷히며 윗줄·본문이 차례로 들어온다 (시안 S5Ready) */
  intro?: boolean;
}) {
  const [step, setStep] = useState(props.initialStudents?.length ? 1 : 0);
  const [dir, setDir] = useState<"fwd" | "bwd">("fwd");
  const [form, setForm] = useState<Form>(() => (props.initialStudents?.length ? { ...EMPTY, students: props.initialStudents } : EMPTY));
  const { cats, setCats, acts, setActs, failed: lookupError } = useLookups();
  const [savedOnce, setSavedOnce] = useState(false);

  const root = useRef<HTMLDivElement>(null);
  const leaving = useRef<Leaving | null>(null);

  const { onStep } = props;
  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(5, to));
      // 나가는 단계 모습을 적어 두면 새 단계가 그려진 뒤 복사본이 나간다 (새 단계는 기다리지 않음)
      if (next !== step) leaving.current = snapshot(root.current, step, next);
      setDir(to >= step ? "fwd" : "bwd");
      setStep(next);
      onStep(next);
    },
    [step, onStep],
  );

  useLayoutEffect(() => {
    const l = leaving.current;
    leaving.current = null;
    if (l && root.current) play(root.current, l);
  }, [step]);

  const hint = useStepHint(step > 0);
  const patch = useCallback((p: Partial<Form>) => setForm((f) => ({ ...f, ...p })), []);

  // ---- 임시 저장 ----
  const dirty = useRef(false);
  const firstPending = useRef<number | null>(null);
  const latest = useRef({ form, step });
  latest.current = { form, step };

  // 전에 쓰다 만 상담. 임시 저장은 한 건뿐이라, 이어 쓸지 지울지 정하기 전에는 덮어쓰지 않는다 (v0.1.6)
  const [held, setHeldState] = useState<Draft | null>(null);
  const heldRef = useRef<Draft | null>(null);
  const setHeld = useCallback((d: Draft | null) => {
    heldRef.current = d;
    setHeldState(d);
  }, []);
  // 쓰다 만 상담이 있는지 읽었으면 true. 못 읽으면 다음에 부를 때 다시 읽는다
  const draftRead = useRef<Promise<boolean> | null>(null);
  const readDraft = useCallback((): Promise<boolean> => {
    draftRead.current ??= api
      .draftGet()
      .then((d) => {
        setHeld(d);
        return true;
      })
      .catch(() => {
        draftRead.current = null;
        return false;
      });
    return draftRead.current;
  }, [setHeld]);
  useEffect(() => {
    void readDraft();
  }, [readDraft]);

  const saving = useRef<Promise<void>>(Promise.resolve());
  const flush = useCallback(async () => {
    // 쓰다 만 상담이 있는지 모르면 덮어쓸 수 있어서 저장하지 않는다. dirty가 남아 나갈 때 저장 못 했다고 알린다
    if (!(await readDraft())) return saving.current;
    const { form: f, step: s } = latest.current;
    if (heldRef.current || !dirty.current || f.students.length === 0) return saving.current;
    dirty.current = false;
    firstPending.current = null;
    const payload: DraftPayload = {
      v: 1,
      studentIds: f.students.map((x) => x.id),
      categoryIds: f.categoryIds,
      complaint: f.complaint,
      body: f.body,
      actionIds: f.actionIds,
      actionMemo: f.actionMemo,
      occurredAt: f.occurredAt,
    };
    saving.current = api
      .draftSave(s + 1, JSON.stringify(payload))
      .then(() => setSavedOnce(true))
      .catch(() => {
        dirty.current = true;
      });
    return saving.current;
  }, [readDraft]);

  // 메뉴나 로고로 나가면 쓰던 내용을 임시 저장하고 나간다
  useLeave({
    out: async () => {
      if (latest.current.form.students.length === 0) return "idle";
      await flush();
      return dirty.current ? "failed" : "saved";
    },
  });

  useEffect(() => {
    if (form.students.length === 0) return;
    dirty.current = true;
    const now = Date.now();
    firstPending.current ??= now;
    const wait = Math.max(0, Math.min(1000, firstPending.current + 5000 - now));
    const t = window.setTimeout(() => void flush(), wait);
    return () => window.clearTimeout(t);
  }, [form, step, flush]);

  // 단계를 옮기면 바로 저장
  useEffect(() => {
    void flush();
  }, [step, flush]);

  const restore = useCallback(async (raw: string, savedStep: number) => {
    const p = JSON.parse(raw) as DraftPayload;
    const students = await api.studentsGet(p.studentIds ?? []);
    if (students.length === 0) throw new Error("no students");
    setForm({
      students,
      categoryIds: p.categoryIds ?? [],
      complaint: p.complaint ?? "",
      body: p.body ?? "",
      actionIds: p.actionIds ?? [],
      actionMemo: p.actionMemo ?? "",
      occurredAt: p.occurredAt ?? null,
    });
    setDir("fwd");
    const to = Math.max(1, Math.min(5, savedStep - 1));
    setStep(to);
    onStep(to);
    setHeld(null);
  }, [onStep, setHeld]);
  const dropHeld = useCallback(async () => {
    await api.draftClear();
    setHeld(null);
    await flush();
  }, [flush, setHeld]);

  const etcAction = useMemo(() => acts.find((a) => a.name === "기타")?.id ?? null, [acts]);

  async function save(occurredAt: number): Promise<string | null> {
    const f = form;
    // 상담을 저장하면 임시 저장이 지워진다. 못 읽었던 쓰다 만 상담이 이제 보이면 먼저 정하게 한다
    await readDraft();
    if (heldRef.current) return "쓰던 상담이 있어요. 이어 쓸지 지울지 먼저 골라 주세요.";
    try {
      const out = await api.recordCreate({
        student_ids: f.students.map((s) => s.id),
        occurred_at: occurredAt,
        category_ids: f.categoryIds,
        chief_complaint: f.complaint.trim() || null,
        body: f.body,
        action_ids: f.actionIds,
        action_memo: etcAction !== null && f.actionIds.includes(etcAction) ? f.actionMemo.trim() || null : null,
      });
      dirty.current = false;
      props.onSaved({ names: f.students.map((s) => s.name), recordIds: out.record_ids });
      return null;
    } catch (e) {
      if (isAppError(e) && e.code === "VALIDATION") {
        const at: { [field: string]: number } = { students: 0, categories: 1, chief_complaint: 2, body: 3, actions: 4, action_memo: 4 };
        if (e.field in at) {
          go(at[e.field]);
          return null;
        }
      }
      return "저장하지 못했어요. 입력한 내용은 그대로 있으니 다시 저장해 주세요.";
    }
  }

  // 소개 모션은 처음 한 번만. 다른 단계로 갔다 돌아오면 다시 하지 않는다
  const intro = useRef(!!props.intro);
  if (step !== 0) intro.current = false;

  const right = step > 0 && savedOnce ? <span className="saved-note" role="status">임시 저장됨</span> : null;

  return (
    <div className={`rec ${intro.current ? "intro" : ""}`} ref={root}>
      <header className="rec-top">
        <span />
        <Steps
          label="상담 기록 단계"
          labels={STEP_LABELS}
          current={step}
          onGo={(i) => {
            hint.done();
            go(i);
          }}
        />
        <div className="right">{right}</div>
      </header>
      {lookupError && (
        <p className="alert" role="alert" style={{ margin: "0 auto", maxWidth: 720 }}>
          분류·조치 목록을 불러오지 못했어요. 앱을 다시 실행해 주세요.
        </p>
      )}
      {step === 0 && (
        <StudentStep
          key="s0"
          dir={dir}
          form={form}
          patch={patch}
          onNext={() => go(1)}
          draft={held}
          onRestore={restore}
          onDraftClear={dropHeld}
          onImportRecords={props.onImportRecords}
          eyebrow={<Eyebrow schoolName={props.schoolName} />}
        />
      )}
      {step === 1 && (
        <TileStep
          key="s1"
          dir={dir}
          title="어떤 상담이었나요?"
          lead="여러 개 골라도 돼요"
          students={form.students}
          items={cats}
          selected={form.categoryIds}
          onChange={(ids) => patch({ categoryIds: ids })}
          addKind="category"
          onAdded={(it) => setCats((c) => [...c, it])}
          required="분류를 하나 이상 골라 주세요"
          onBack={() => go(0)}
          onNext={() => go(2)}
        />
      )}
      {step === 2 && (
        <ComplaintStep key="s2" dir={dir} form={form} patch={patch} onBack={() => go(1)} onNext={() => go(3)} />
      )}
      {step === 3 && <BodyStep key="s3" dir={dir} form={form} patch={patch} onBack={() => go(2)} onNext={() => go(4)} />}
      {step === 4 && (
        <TileStep
          key="s4"
          dir={dir}
          title="어떻게 조치했나요?"
          lead="여러 개 골라도 돼요. 없으면 넘어가요"
          students={form.students}
          items={acts}
          selected={form.actionIds}
          onChange={(ids) => patch({ actionIds: ids })}
          addKind="action"
          onAdded={(it) => setActs((c) => [...c, it])}
          memo={
            etcAction !== null && form.actionIds.includes(etcAction)
              ? { value: form.actionMemo, onChange: (v) => patch({ actionMemo: v }) }
              : undefined
          }
          onBack={() => go(3)}
          onNext={() => {
            if (form.occurredAt === null) patch({ occurredAt: Date.now() });
            go(5);
          }}
        />
      )}
      {step === 5 && (
        <ConfirmStep
          key="s5"
          dir={dir}
          form={form}
          cats={cats}
          acts={acts}
          etcAction={etcAction}
          patch={patch}
          onEdit={go}
          onBack={() => go(4)}
          onSave={save}
        />
      )}
      {hint.show && <StepHint onClose={hint.done} />}
      {held && form.students.length > 0 && (
        <DraftAsk
          draft={held}
          cats={cats}
          onResume={() => restore(held.payload, held.step)}
          onDrop={dropHeld}
          onDismiss={() => {
            // 정하지 않고 닫으면 쓰던 상담을 그대로 두고 학생 고르기로
            setForm(EMPTY);
            go(0);
          }}
        />
      )}
    </div>
  );
}

/** 첫 화면 제목 위: 학교 이름(설정에 적었을 때)과 오늘 날짜 */
function Eyebrow(props: { schoolName?: string | null }) {
  const today = new Date().toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" });
  return (
    <p className="eyebrow">
      {props.schoolName && <b>{props.schoolName} 보건실</b>}
      <span>{today}</span>
    </p>
  );
}

/** 단계 공통 틀: 본문(가운데 720) + 맨 아래 버튼 줄 */
export function StepFrame(props: {
  dir: "fwd" | "bwd";
  students?: Student[];
  /** 제목 위 작은 한 줄 */
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  lead?: string;
  children: React.ReactNode;
  onBack?: () => void;
  /** 왼쪽 아래 글자 (기본 "← 이전") */
  backLabel?: React.ReactNode;
  next?: { label: string; keys: string; disabled?: boolean; onClick: () => void };
  /** next 대신 오른쪽에 둘 버튼 */
  action?: React.ReactNode;
  note?: React.ReactNode;
}) {
  return (
    <>
      <main className="rec-main">
        <div className={`rec-col ${props.dir}`}>
          {props.students && props.students.length > 0 && <StudentChips students={props.students} />}
          <div className="head">
            {props.eyebrow}
            <h1 className="h1" tabIndex={-1}>{props.title}</h1>
            {props.lead && <p className="lead">{props.lead}</p>}
          </div>
          <div className="rec-body">{props.children}</div>
        </div>
      </main>
      <footer className="rec-foot">
        <div className="rec-foot-in">
          <button type="button" className="bback" onClick={props.onBack} disabled={!props.onBack}>
            {props.backLabel ?? (
              <>
                <span aria-hidden="true">←</span> 이전
              </>
            )}
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {props.note}
            {props.action}
            {props.next && (
              <button type="button" className="b1" disabled={props.next.disabled} onClick={props.next.onClick}>
                {props.next.label} <Kbd light>{props.next.keys}</Kbd>
              </button>
            )}
          </div>
        </div>
      </footer>
    </>
  );
}

export function StudentChips(props: { students: Student[]; onRemove?: (id: number) => void }) {
  return (
    <div className="chips" aria-label="상담 학생">
      {props.students.map((s) => (
        <span key={s.id} className="chip2" data-sid={s.id}>
          {s.name}
          {studentMeta(s) && <span className="meta">{studentMeta(s)}</span>}
          {props.onRemove && (
            <button type="button" aria-label={`${s.name} 빼기`} onClick={() => props.onRemove?.(s.id)}>
              ✕
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/** 입력칸 안에서 누른 키인지 (숫자 키 단축키를 막을 때) */
export function inField(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}
