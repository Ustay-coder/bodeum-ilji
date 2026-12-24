import { useEffect, useRef, useState } from "react";
import { api, type ImportBatch, type RecField, type RecPlan, type SheetOpened } from "../api";
import { useLeave } from "../components/leave";
import { Steps } from "../components/Steps";
import { ConfirmDialog, EmptyCard, type ShowToast } from "../components/Ui";
import { md } from "../time";
import { StepFrame } from "./record/Record";
import { FileStep, MapColumns, SumRow } from "./SheetImport";

export const ICON_XL = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
    <path d="M8 12h8M8 16h8M11 12v6" />
  </svg>
);

const FIELDS: { key: RecField; label: string; required?: boolean }[] = [
  { key: "date", label: "날짜", required: true },
  { key: "time", label: "시각" },
  { key: "grade", label: "학년" },
  { key: "class_no", label: "반" },
  { key: "number", label: "번호" },
  { key: "name", label: "이름", required: true },
  { key: "category", label: "분류" },
  { key: "complaint", label: "주호소" },
  { key: "content", label: "상담 내용" },
  { key: "action", label: "조치" },
];

const dot = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
};

/**
 * 기존 상담 기록 가져오기 (FR-I, 시안 ImportRec1~3): ① 파일 ② 열 확인 ③ 확인.
 * 입구: 설정 › 기존 기록 가져오기, 상담 기록 ① (기록 0건일 때), 일지 목록 첫 빈 화면 (12-19 김지안).
 */
export function RecImport(props: { onClose: () => void; onDone: (r: { records: number; students: number; from: number; to: number }) => void }) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"fwd" | "bwd">("fwd");
  const [opened, setOpened] = useState<SheetOpened<RecField> | null>(null);
  const [mapping, setMapping] = useState<Record<RecField, number | null> | null>(null);

  const go = (to: number) => {
    setDir(to >= step ? "fwd" : "bwd");
    setStep(to);
  };
  useLeave({
    ask: () => (step > 0 ? { title: "기록 가져오기를 그만할까요?", sub: "아직 가져오지 않아서, 나가면 파일을 다시 올려야 해요." } : null),
    out: () => api.recImportCancel().catch(() => undefined),
  });
  async function close() {
    await api.recImportCancel().catch(() => undefined);
    props.onClose();
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="rec">
      <header className="rec-top">
        <span />
        <Steps label="기존 기록 가져오기 단계" labels={["파일", "열 확인", "가져오기"]} current={step} width={300} onGo={(i) => go(i)} />
        <div className="right">
          <button type="button" onClick={close}>
            닫기
          </button>
        </div>
      </header>
      {step === 0 && (
        <FileStep
          dir={dir}
          csv
          title="기존 상담 기록을 가져와요"
          lead="한 줄에 상담 한 건이면 돼요. 열 이름이 달라도 다음 단계에서 맞춰요"
          drop="전에 쓰던 상담 기록 엑셀을 끌어다 놓으세요"
          onBack={close}
          onOpen={async (path) => {
            const o = await api.recImportOpen(path);
            setOpened(o);
            setMapping(o.suggested);
            go(1);
          }}
        />
      )}
      {step === 1 && opened && mapping && (
        <MapColumns
          dir={dir}
          title={opened.suggested.date !== null && opened.suggested.name !== null ? "열을 자동으로 찾았어요" : "열을 확인해 주세요"}
          lead="맨 위 이름이 맞는지만 봐 주세요. 날짜와 이름은 꼭 있어야 해요"
          fields={FIELDS}
          fileName={opened.file_name}
          rowCount={opened.row_count}
          columns={opened.columns}
          mapping={mapping}
          onChange={setMapping}
          onBack={() => go(0)}
          onNext={() => go(2)}
        />
      )}
      {step === 2 && mapping && <RecConfirm dir={dir} mapping={mapping} onBack={() => go(1)} onDone={props.onDone} />}
    </div>
  );
}

function RecConfirm(props: {
  dir: "fwd" | "bwd";
  mapping: Record<RecField, number | null>;
  onBack: () => void;
  onDone: (r: { records: number; students: number; from: number; to: number }) => void;
}) {
  const [plan, setPlan] = useState<RecPlan | null>(null);
  const [addCat, setAddCat] = useState(true);
  const [addAct, setAddAct] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSkip, setShowSkip] = useState(false);

  useEffect(() => {
    api
      .recImportPreview(props.mapping)
      .then(setPlan)
      .catch(() => setError("기록을 세지 못했어요. 이전 단계로 돌아가 다시 시도해 주세요."));
  }, [props.mapping]);

  const latest = useRef<() => void>(() => undefined);
  latest.current = () => void commit();
  async function commit() {
    if (!plan || busy || plan.total === 0) return;
    setBusy(true);
    setError(null);
    try {
      props.onDone(await api.recImportCommit(props.mapping, addCat, addAct));
    } catch {
      setBusy(false);
      setError("가져오지 못했어요. 상담 기록은 바뀌지 않았어요. 다시 시도해 주세요.");
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        latest.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const sk = plan?.skipped;
  const skipped = sk ? sk.no_date + sk.no_name + sk.no_content : 0;
  const names = (xs: string[]) => (xs.length > 4 ? `${xs.slice(0, 4).join(" · ")} 외 ${xs.length - 4}개` : xs.join(" · "));
  const seg = (on: boolean, set: (v: boolean) => void, add: string, label: string) => (
    <span className="seg3" role="radiogroup" aria-label={label}>
      <button type="button" role="radio" aria-checked={on} onClick={() => set(true)}>
        {add}
      </button>
      <button type="button" role="radio" aria-checked={!on} onClick={() => set(false)}>
        기타로 넣기
      </button>
    </span>
  );

  return (
    <StepFrame
      dir={props.dir}
      title={
        plan ? (
          <>
            상담 기록 <span className="num">{plan.total.toLocaleString()}</span>건을 가져올게요
          </>
        ) : (
          "기록을 세고 있어요"
        )
      }
      onBack={props.onBack}
      next={{
        label: plan?.total ? `${plan.total.toLocaleString()}건 가져오기` : "가져오기",
        keys: "Ctrl+Enter",
        disabled: !plan || plan.total === 0 || busy,
        onClick: () => void commit(),
      }}
      note={error ? <span className="err2" role="alert">{error}</span> : undefined}
    >
      {plan && (
        <div className="sumcard tight">
          {plan.from !== null && plan.to !== null && <SumRow label="기간" n="" sub={`${dot(plan.from)} ~ ${dot(plan.to)}`} />}
          <SumRow label="명부 학생과 이어요" n={plan.linked} unit="건" sub="그 날짜 학년도 명부에서 학년·반·번호·이름으로 찾아요" />
          <SumRow label="새 학생" n={plan.new_students} unit="명" sub="명부에 없는 이름은 새 학생으로 넣어요" />
          {plan.new_categories.length > 0 && (
            <SumRow label="새 분류" n={plan.new_categories.length} unit="개" sub={names(plan.new_categories)}>
              {seg(addCat, setAddCat, "분류에 추가", "새 분류")}
            </SumRow>
          )}
          {plan.new_actions.length > 0 && (
            <SumRow label="새 조치" n={plan.new_actions.length} unit="개" sub={names(plan.new_actions)}>
              {seg(addAct, setAddAct, "조치에 추가", "새 조치")}
            </SumRow>
          )}
          {skipped > 0 && sk && (
            <SumRow
              label="건너뛰는 줄"
              n={skipped}
              unit="줄"
              tone="muted"
              sub={
                showSkip
                  ? [sk.no_date && `날짜를 못 읽음 ${sk.no_date}`, sk.no_name && `이름 없음 ${sk.no_name}`, sk.no_content && `내용 없음 ${sk.no_content}`]
                      .filter(Boolean)
                      .join(" · ")
                  : "날짜나 이름이 없는 줄"
              }
            >
              {!showSkip && (
                <button type="button" className="lnk mute" onClick={() => setShowSkip(true)}>
                  보기
                </button>
              )}
            </SumRow>
          )}
          <SumRow label="이미 있는 기록" n={plan.duplicates} unit="건" tone="muted" sub="같은 일시·학생·주호소는 한 번만 들어가요" />
        </div>
      )}
      {plan && plan.total === 0 && (
        <p className="alert" role="alert" style={{ marginTop: 12 }}>
          {plan.duplicates > 0 ? "모두 이미 들어와 있는 기록이에요." : "가져올 기록이 없어요. 이전 단계에서 날짜·이름 열이 맞는지 확인해 주세요."}
        </p>
      )}
      <p className="helper">가져온 기록은 설정 › 기존 기록 가져오기에서 한 번에 되돌릴 수 있어요.</p>
    </StepFrame>
  );
}

/** 설정 › 기존 기록 가져오기: 가져온 묶음 목록과 되돌리기, 새 파일 가져오기 */
export function ImportBatches(props: { onImport: () => void; onChanged: () => void; toast: ShowToast }) {
  const [list, setList] = useState<ImportBatch[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [undo, setUndo] = useState<ImportBatch | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    api
      .importBatches()
      .then((batches) => {
        setList(batches);
        setLoadFailed(false);
      })
      .catch(() => setLoadFailed(true));
  useEffect(() => {
    void load();
  }, []);

  return (
    <>
      <div className="settop">
        <div className="head2">
          <h1 className="h1">기존 기록 가져오기</h1>
          <p className="lead2">엑셀로 쓰던 상담 기록을 한꺼번에 옮겨 와요. 가져온 것은 묶음째 되돌릴 수 있어요.</p>
        </div>
        <button type="button" className="b1 sm" onClick={props.onImport}>
          파일 가져오기
        </button>
      </div>
      {loadFailed && (
        <p className="alert" role="alert">
          가져온 기록 목록을 불러오지 못했어요. 다른 화면에 갔다가 다시 열어 주세요.
        </p>
      )}
      {list && list.length === 0 && (
        <EmptyCard icon={ICON_XL} title="아직 가져온 기록이 없어요" sub="한 줄에 상담 한 건인 엑셀·csv 파일이면 돼요">
          <button type="button" className="b1 sm" onClick={props.onImport}>
            파일 가져오기
          </button>
        </EmptyCard>
      )}
      {list && list.length > 0 && (
        <section className="setgroup">
          <h2 className="sg">가져온 묶음</h2>
          <div className="day2">
            {list.map((b) => (
              <div key={b.id} className="setrow static">
                <span className="sm2">
                  <span className="t">{b.file_name}</span>
                  <span className="s">
                    {md(b.created_at)} 가져옴 · 상담 기록 {b.record_count.toLocaleString()}건
                    {b.student_count ? ` · 새 학생 ${b.student_count}명` : ""}
                    {b.remaining !== b.record_count ? ` · 지금 ${b.remaining.toLocaleString()}건 남음` : ""}
                  </span>
                </span>
                <button type="button" className="b2 sm" onClick={() => setUndo(b)}>
                  되돌리기
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {undo && (
        <ConfirmDialog
          title={`가져온 기록 ${undo.remaining.toLocaleString()}건을 지울까요?`}
          confirm="되돌리기"
          danger
          busy={busy}
          onCancel={() => setUndo(null)}
          onConfirm={() => {
            setBusy(true);
            api
              .importUndo(undo.id)
              .then((r) => {
                props.toast({ title: `가져온 기록 ${r.records.toLocaleString()}건을 되돌렸어요`, detail: r.students ? `함께 들어온 학생 ${r.students}명도 뺐어요` : undefined, ms: 4000 });
                setUndo(null);
                props.onChanged();
                void load();
              })
              .catch(() => props.toast({ title: "되돌리지 못했어요. 다시 해 주세요", ms: 3000 }))
              .finally(() => setBusy(false));
          }}
        >
          <div className="dlg-sub">
            {undo.file_name}에서 가져온 기록이 모두 지워져요. 휴지통에도 남지 않아요. 같은 파일을 다시 가져오면 되살릴 수 있어요.
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}
