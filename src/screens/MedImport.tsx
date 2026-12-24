import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api, type MedField, type MedPlan, type SheetOpened } from "../api";
import { pickPath } from "../pickPath";
import { useLeave } from "../components/leave";
import { Steps } from "../components/Steps";
import { useCountUp } from "./onboarding/motion";
import { play, snapshot, type Leaving } from "./record/motion";
import { StepFrame } from "./record/Record";
import { FileStep, MapColumns, SumRow } from "./SheetImport";

const FIELDS: { key: MedField; label: string; required?: boolean }[] = [
  { key: "name", label: "약품명", required: true },
  { key: "unit", label: "단위" },
  { key: "purchased", label: "구입 수량" },
  { key: "on_hand", label: "보유 수량" },
  { key: "expires", label: "유통기한" },
  { key: "memo", label: "비고" },
];

/**
 * 약품 엑셀로 가져오기 (FR-H, 시안 MedImport1~3): ① 파일(+ 서식 파일 받기) ② 열 확인 ③ 확인.
 * 이름·단위가 같은 약품은 "파일 수량으로 바꾸기"가 기본, "지금 수량 그대로"를 고를 수 있다 (12-19 김지안).
 */
export function MedImport(props: { onClose: () => void; onDone: (r: { created: number; updated: number }) => void }) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"fwd" | "bwd">("fwd");
  const [opened, setOpened] = useState<SheetOpened<MedField> | null>(null);
  const [mapping, setMapping] = useState<Record<MedField, number | null> | null>(null);
  const [tplMsg, setTplMsg] = useState<string | null>(null);

  const root = useRef<HTMLDivElement>(null);
  const leaving = useRef<Leaving | null>(null);
  const go = (to: number) => {
    // 나가는 단계는 복사본이 0.2초 동안 밀려나며 사라진다 (새 단계는 기다리지 않음, 상담 기록과 같음)
    if (to !== step) leaving.current = snapshot(root.current, step, to);
    setDir(to >= step ? "fwd" : "bwd");
    setStep(to);
  };
  useLayoutEffect(() => {
    const l = leaving.current;
    leaving.current = null;
    if (l && root.current) play(root.current, l);
  }, [step]);
  useLeave({
    ask: () => (step > 0 ? { title: "약품 가져오기를 그만할까요?", sub: "아직 가져오지 않아서, 나가면 파일을 다시 올려야 해요." } : null),
    out: () => api.medImportCancel().catch(() => undefined),
  });
  async function close() {
    await api.medImportCancel().catch(() => undefined);
    props.onClose();
  }
  async function template() {
    const path = await pickPath(() => save({ defaultPath: "약품_서식.xlsx", filters: [{ name: "엑셀", extensions: ["xlsx"] }] }), setTplMsg);
    if (!path) return;
    api
      .medicineTemplate(path)
      .then(() => setTplMsg("서식 파일을 저장했어요. 채운 뒤 여기에 올려 주세요."))
      .catch(() => setTplMsg("저장하지 못했어요. 다른 곳을 골라 주세요."));
  }

  return (
    <div className="rec" ref={root}>
      <header className="rec-top">
        <span />
        <Steps label="약품 가져오기 단계" labels={["파일", "열 확인", "가져오기"]} current={step} width={300} onGo={(i) => go(i)} />
        <div className="right">
          <button type="button" onClick={close}>
            닫기
          </button>
        </div>
      </header>
      {step === 0 && (
        <FileStep
          dir={dir}
          title="약품 목록 엑셀을 올려 주세요"
          lead="약품명만 있으면 돼요. 단위·수량·유통기한·비고는 있으면 함께 가져와요"
          drop="약품 목록 엑셀을 끌어다 놓으세요"
          onBack={close}
          onOpen={async (path) => {
            const o = await api.medImportOpen(path);
            setOpened(o);
            setMapping(o.suggested);
            go(1);
          }}
          below={
            <p className="tplline">
              <button type="button" className="lnk" onClick={template}>
                서식 파일 받기
              </button>
              <span className="muted">{tplMsg ?? "약품명 · 단위 · 구입 수량 · 보유 수량 · 유통기한 · 비고 칸이 있는 빈 엑셀"}</span>
            </p>
          }
        />
      )}
      {step === 1 && opened && mapping && (
        <MapColumns
          dir={dir}
          title={opened.suggested.name !== null && mapping.name === opened.suggested.name ? "열을 자동으로 찾았어요" : "열을 확인해 주세요"}
          lead="맨 위 이름이 맞는지만 봐 주세요. 누르면 바꿀 수 있어요"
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
      {step === 2 && mapping && <MedConfirm dir={dir} mapping={mapping} onBack={() => go(1)} onDone={props.onDone} />}
    </div>
  );
}

function MedConfirm(props: {
  dir: "fwd" | "bwd";
  mapping: Record<MedField, number | null>;
  onBack: () => void;
  onDone: (r: { created: number; updated: number }) => void;
}) {
  const [plan, setPlan] = useState<MedPlan | null>(null);
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .medImportPreview(props.mapping)
      .then(setPlan)
      .catch(() => setError("약품을 세지 못했어요. 이전 단계로 돌아가 다시 시도해 주세요."));
  }, [props.mapping]);

  const total = plan ? plan.fresh + (replace ? plan.existing : 0) : 0;
  const latest = useRef<() => void>(() => undefined);
  latest.current = () => void commit();
  async function commit() {
    if (!plan || busy || plan.fresh + plan.existing === 0) return;
    setBusy(true);
    setError(null);
    try {
      props.onDone(await api.medImportCommit(props.mapping, replace));
    } catch {
      setBusy(false);
      setError("가져오지 못했어요. 약품 현황은 바뀌지 않았어요. 다시 시도해 주세요.");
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

  const n = plan ? plan.fresh + plan.existing : 0;
  const shownN = useCountUp(plan ? n : null, 0, 600);
  return (
    <StepFrame
      dir={props.dir}
      title={
        plan ? (
          <>
            약품 <span className="num">{shownN}</span>가지를 가져올게요
          </>
        ) : (
          "약품을 세고 있어요"
        )
      }
      onBack={props.onBack}
      next={{ label: total ? `${n}가지 가져오기` : "가져오기", keys: "Ctrl+Enter", disabled: !plan || n === 0 || busy, onClick: () => void commit() }}
      note={error ? <span className="err2" role="alert">{error}</span> : undefined}
    >
      {plan && (
        <div className="sumcard">
          <SumRow label="새 약품" n={plan.fresh} unit="가지" sub="약품 현황에 새로 넣어요" />
          <SumRow label="이미 있는 약품" n={plan.existing} unit="가지" sub="약품명과 단위가 같아요">
            {plan.existing > 0 && (
              <span className="seg3" role="radiogroup" aria-label="이미 있는 약품">
                <button type="button" role="radio" aria-checked={replace} onClick={() => setReplace(true)}>
                  파일 수량으로 바꾸기
                </button>
                <button type="button" role="radio" aria-checked={!replace} onClick={() => setReplace(false)}>
                  지금 수량 그대로
                </button>
              </span>
            )}
          </SumRow>
          {plan.bad_expiry > 0 && (
            <SumRow label="유통기한을 못 읽은 약품" n={plan.bad_expiry} unit="가지" sub="약품은 가져오고 유통기한만 비워 둬요. 2027-03-31처럼 적어 주세요" tone="muted" />
          )}
          {plan.skipped > 0 && <SumRow label="건너뛰는 줄" n={plan.skipped} unit="줄" sub="약품명이 없거나 수량이 숫자가 아니에요" tone="muted" />}
        </div>
      )}
      {plan && n === 0 && (
        <p className="alert" role="alert" style={{ marginTop: 12 }}>
          가져올 약품이 없어요. 이전 단계에서 약품명 열이 맞는지 확인해 주세요.
        </p>
      )}
    </StepFrame>
  );
}
