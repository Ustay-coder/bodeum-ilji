import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api, currentSchoolYear, isAppError, type Field, type Mapping, type Opened } from "../api";
import { FocusLayout } from "../components/FocusLayout";
import { Stepper } from "../components/Stepper";

/** UI-07 학생 명부 가져오기: ① 파일 올리기 → ② 열 맞추기 → ③ 확인·등록 (FR-B03, FR-B06). */
export function Import(props: { onRegistered: (count: number) => void; onSkip: () => void; onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);

  const steps = [
    { label: "파일 올리기", sub: opened && step > 0 ? opened.file_name : undefined },
    { label: "열 맞추기", sub: step > 1 ? "5개 열" : undefined },
    { label: "확인·등록" },
  ];

  async function close() {
    await api.importCancel().catch(() => undefined);
    props.onClose();
  }

  return (
    <FocusLayout
      name="학생 명부 가져오기"
      code={`UI-07 · ${step + 1}단계`}
      right={<button className="link-btn" onClick={close}>닫기</button>}
    >
      <div className="column">
        <Stepper label="명부 가져오기 단계" steps={steps} current={step} />
        {step === 0 && (
          <UploadStep
            onOpened={(o) => {
              setOpened(o);
              setMapping(o.suggested);
              setStep(1);
            }}
            onSkip={props.onSkip}
          />
        )}
        {step === 1 && opened && mapping && (
          <MapStep
            opened={opened}
            mapping={mapping}
            onChange={setMapping}
            onBack={() => setStep(0)}
            onNext={() => setStep(2)}
          />
        )}
        {step === 2 && mapping && (
          <ConfirmStep mapping={mapping} onBack={() => setStep(1)} onDone={props.onRegistered} />
        )}
      </div>
    </FocusLayout>
  );
}

// ---------- ① 파일 올리기 ----------

function UploadStep(props: { onOpened: (o: Opened) => void; onSkip: () => void }) {
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function load(path: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      props.onOpened(await api.importOpen(path));
    } catch (e) {
      setError(
        isAppError(e) && e.code === "FILE_UNREADABLE"
          ? "이 파일을 읽을 수 없습니다. 명부 엑셀(xlsx) 파일인지 확인해 주세요."
          : "파일을 여는 중 문제가 생겼습니다. 다시 시도해 주세요.",
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // 창에 파일을 끌어 놓으면 Tauri가 경로를 알려준다
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    try {
      getCurrentWebview()
        .onDragDropEvent((event) => {
          const p = event.payload;
          if (p.type === "enter" || p.type === "over") setOver(true);
          else if (p.type === "leave") setOver(false);
          else if (p.type === "drop") {
            setOver(false);
            if (p.paths[0]) void load(p.paths[0]);
          }
        })
        .then((f) => (unlisten = f))
        .catch(() => undefined);
    } catch {
      // 브라우저 미리보기에서는 끌어 놓기 없음
    }
    return () => {
      try {
        unlisten?.();
      } catch {
        // 이미 해제됨
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pick() {
    const path = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "명부 엑셀", extensions: ["xlsx", "xls", "xlsm"] }],
    }).catch(() => null);
    if (typeof path === "string") await load(path);
  }

  return (
    <section className="card" aria-labelledby="up-title">
      <div className="card-head">
        <span className="step-count">1 / 3</span>
        <h1 id="up-title" className="title">학생 명부 엑셀을 올려 주세요</h1>
        <p className="muted">NEIS 등에서 내려받은 명렬표를 그대로 올리면 됩니다. 올리면 바로 다음 단계로 넘어갑니다.</p>
      </div>
      <button type="button" className={`dropzone ${over ? "over" : ""}`} onClick={pick} disabled={busy} autoFocus>
        <svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M12 17v-6M9 14l3-3 3 3" />
        </svg>
        <b>{busy ? "파일을 읽는 중입니다" : "엑셀 파일을 여기에 끌어 놓으세요"}</b>
        <span className="muted">또는 눌러서 파일 고르기 · xlsx</span>
      </button>
      {error && <p className="alert" role="alert">{error}</p>}
      <div style={{ textAlign: "center" }}>
        <p className="muted">
          명부 엑셀이 없나요?{" "}
          <button type="button" className="inline-link" onClick={props.onSkip}>명부 없이 시작</button>
        </p>
        <p className="muted small">상담할 때 학생을 한 명씩 바로 추가합니다. 엑셀은 나중에 설정에서 올려도 됩니다.</p>
      </div>
    </section>
  );
}

// ---------- ② 열 맞추기 ----------

const FIELDS: { key: Field; label: string }[] = [
  { key: "grade", label: "학년" },
  { key: "class_no", label: "반" },
  { key: "number", label: "번호" },
  { key: "name", label: "이름" },
  { key: "sex", label: "성별" },
];

function MapStep(props: {
  opened: Opened;
  mapping: Mapping;
  onChange: (m: Mapping) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { opened, mapping } = props;
  const chosen = FIELDS.map((f) => mapping[f.key]);
  const missing = chosen.some((c) => c === null);
  const duplicate = new Set(chosen.filter((c) => c !== null)).size !== chosen.filter((c) => c !== null).length;
  const ok = !missing && !duplicate;

  const optionLabel = (i: number) => {
    const c = opened.columns[i];
    return `${c.letter}열 · ${c.header || c.samples[0] || "빈 열"}`;
  };

  return (
    <form
      className="card"
      aria-labelledby="map-title"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) props.onNext();
      }}
    >
      <div className="card-head">
        <span className="step-count">2 / 3</span>
        <h1 id="map-title" className="title">열이 맞는지 확인해 주세요</h1>
        <p className="muted">첫 줄 제목을 보고 자동으로 찾았습니다. 다르면 고르세요. 쓰지 않는 열(생년월일 등)은 가져오지 않습니다.</p>
      </div>
      <div className="file-bar">
        <span>
          <b>{opened.file_name}</b>
          <span className="muted"> · 첫 시트 · {opened.row_count}행 · 열 {opened.columns.length}개</span>
        </span>
        <button type="button" className="inline-link plain" onClick={props.onBack}>다른 파일</button>
      </div>
      <div className="map-rows">
        {FIELDS.map((f, idx) => {
          const value = mapping[f.key];
          const auto = value !== null && value === opened.suggested[f.key];
          const col = value === null ? null : opened.columns[value];
          return (
            <div className="map-row" key={f.key}>
              <label htmlFor={`map-${f.key}`}>{f.label}</label>
              <select
                id={`map-${f.key}`}
                className="select"
                value={value ?? ""}
                autoFocus={idx === 0 && missing}
                onChange={(e) =>
                  props.onChange({ ...mapping, [f.key]: e.target.value === "" ? null : Number(e.target.value) })
                }
              >
                <option value="">열을 고르세요</option>
                {opened.columns.map((c) => (
                  <option key={c.index} value={c.index}>{optionLabel(c.index)}</option>
                ))}
              </select>
              <div className="map-sample">
                <span>
                  {auto && <span className="tag">자동 인식</span>} <span className="muted small">예시</span>
                </span>
                <span>{col ? col.samples.join(", ") || "값 없음" : "-"}</span>
              </div>
            </div>
          );
        })}
      </div>
      {duplicate && <p className="alert" role="alert">같은 열을 두 항목에 골랐습니다. 항목마다 다른 열을 골라 주세요.</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={props.onBack}>이전</button>
        <button type="submit" className="btn btn-primary" disabled={!ok} autoFocus={!missing}>
          다음 <span className="kbd">Enter</span>
        </button>
      </div>
    </form>
  );
}

// ---------- ③ 확인·등록 ----------

function ConfirmStep(props: { mapping: Mapping; onBack: () => void; onDone: (count: number) => void }) {
  const base = useMemo(() => currentSchoolYear(), []);
  const [year, setYear] = useState(base);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setCount(null);
    api
      .importPreview(props.mapping, year)
      .then((p) => alive && setCount(p.will_register))
      .catch(() => alive && setError("등록할 인원을 세지 못했습니다. 이전 단계로 돌아가 다시 시도해 주세요."));
    return () => {
      alive = false;
    };
  }, [props.mapping, year]);

  async function register() {
    if (!count || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.importCommit(props.mapping, year);
      props.onDone(r.created + r.updated);
    } catch {
      setError("등록하지 못했습니다. 아무 학생도 바뀌지 않았습니다. 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "Enter") {
        e.preventDefault();
        void register();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <section className="card" aria-labelledby="ck-title">
      <div className="card-head">
        <span className="step-count">3 / 3</span>
        <h1 id="ck-title" className="title">이대로 등록할까요?</h1>
        <p className="muted">등록하면 바로 상담 기록 화면으로 넘어갑니다.</p>
      </div>
      <div className="summary">
        <div className="field">
          <label htmlFor="year">학년도</label>
          <select id="year" className="select" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            <option value={base}>{base}</option>
            <option value={base + 1}>{base + 1}</option>
          </select>
        </div>
        <div className="field">
          <span className="label-like">등록할 학생</span>
          <strong className="big-number" aria-live="polite">{count === null ? "세는 중" : `${count}명`}</strong>
        </div>
      </div>
      {count === 0 && (
        <p className="alert" role="alert">등록할 수 있는 학생이 없습니다. 이전 단계에서 열이 맞는지 확인해 주세요.</p>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="btn" onClick={props.onBack} disabled={busy}>이전</button>
        <button type="button" className="btn btn-primary" onClick={register} disabled={!count || busy} autoFocus>
          {count ? `${count}명 등록` : "등록"} <span className="kbd">Ctrl+Enter</span>
        </button>
      </div>
    </section>
  );
}
