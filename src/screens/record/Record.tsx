import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, isAppError, studentMeta, type Lookup, type Student } from "../../api";
import { Kbd, Wordmark } from "../../components/Brand";
import { Steps } from "../../components/Steps";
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

type DraftPayload = Omit<Form, "students"> & { v: 1; studentIds: number[] };

export type Saved = { names: string[]; recordIds: number[] };

/**
 * UI-04 상담 기록: ① 학생 → ② 분류 → ③ 주호소 → ④ 상담 내용 → ⑤ 조치 → ⑥ 확인·저장.
 * 한 화면에 한 단계만 보인다. 입력은 1초 쉬면(길어도 5초마다) 암호화 DB에 임시 저장한다 (FR-G08, T7).
 */
export function RecordFlow(props: {
  onSaved: (s: Saved) => void;
  onLogs: () => void;
  onSettings: () => void;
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
  const [cats, setCats] = useState<Lookup[]>([]);
  const [acts, setActs] = useState<Lookup[]>([]);
  const [savedOnce, setSavedOnce] = useState(false);
  const [lookupError, setLookupError] = useState(false);

  useEffect(() => {
    Promise.all([api.lookupList("category"), api.lookupList("action")])
      .then(([c, a]) => {
        setCats(c);
        setActs(a);
      })
      .catch(() => setLookupError(true));
  }, []);

  const root = useRef<HTMLDivElement>(null);
  const leaving = useRef<Leaving | null>(null);

  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(5, to));
      // 나가는 단계 모습을 적어 두면 새 단계가 그려진 뒤 복사본이 나간다 (새 단계는 기다리지 않음)
      if (next !== step) leaving.current = snapshot(root.current, step, next);
      setDir(to >= step ? "fwd" : "bwd");
      setStep(next);
    },
    [step],
  );

  useLayoutEffect(() => {
    const l = leaving.current;
    leaving.current = null;
    if (l && root.current) play(root.current, l);
  }, [step]);

  const patch = useCallback((p: Partial<Form>) => setForm((f) => ({ ...f, ...p })), []);

  // ---- 임시 저장 ----
  const dirty = useRef(false);
  const firstPending = useRef<number | null>(null);
  const latest = useRef({ form, step });
  latest.current = { form, step };

  const flush = useCallback(async () => {
    const { form: f, step: s } = latest.current;
    if (!dirty.current || f.students.length === 0) return;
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
    try {
      await api.draftSave(s + 1, JSON.stringify(payload));
      setSavedOnce(true);
    } catch {
      dirty.current = true;
    }
  }, []);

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
    setStep(Math.max(1, Math.min(5, savedStep - 1)));
  }, []);

  const etcAction = useMemo(() => acts.find((a) => a.name === "기타")?.id ?? null, [acts]);

  async function save(occurredAt: number): Promise<string | null> {
    const f = form;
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

  const right =
    step === 0 ? (
      <>
        <button type="button" onClick={props.onLogs}>일지 목록</button>
        <button type="button" onClick={props.onSettings}>설정</button>
      </>
    ) : savedOnce ? (
      <span className="saved-note" role="status">임시 저장됨</span>
    ) : null;

  return (
    <div className={`rec ${intro.current ? "intro" : ""}`} ref={root}>
      <header className="rec-top">
        <Wordmark />
        <Steps label="상담 기록 단계" labels={STEP_LABELS} current={step} onGo={go} />
        <div className="right">{right}</div>
      </header>
      {lookupError && (
        <p className="alert" role="alert" style={{ margin: "0 auto", maxWidth: 720 }}>
          분류·조치 목록을 불러오지 못했어요. 앱을 다시 실행해 주세요.
        </p>
      )}
      {step === 0 && (
        <StudentStep key="s0" dir={dir} form={form} patch={patch} onNext={() => go(1)} onRestore={restore} onImportRecords={props.onImportRecords} />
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
    </div>
  );
}

/** 단계 공통 틀: 본문(가운데 720) + 맨 아래 버튼 줄 */
export function StepFrame(props: {
  dir: "fwd" | "bwd";
  students?: Student[];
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
