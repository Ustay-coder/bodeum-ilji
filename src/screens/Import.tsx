import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { api, currentSchoolYear, isAppError, seatLabel, type Field, type ImportPreview, type Mapping, type Opened } from "../api";
import { Wordmark } from "../components/Brand";
import { Steps } from "../components/Steps";
import { StepFrame } from "./record/Record";
import { HOWTO_SCENE } from "./onboarding/howto";
import "./onboarding/howto.css";

const LABELS = ["명부", "열 확인", "등록"];

/** 등록 결과: 등록한 학생 수, 작년 학생과 이은 수, 학년도 */
export type Registered = { count: number; linked: number; year: number };

/**
 * UI-07 학생 명부 가져오기 (UI 시안 01~03): ① 명부 올리기 → ② 이름 열 → ③ 등록 (FR-B03, FR-B06).
 * 학생은 이름만 받는다 (12-19 김지안). 학년·반·번호·성별 열은 읽지 않는다.
 * 사이드바 없는 단계 화면. 학년도는 오늘 날짜로 정하고 12·1·2월에만 새 학년도 명부인지 묻는다.
 */
export function Import(props: {
  first: boolean;
  onBack?: () => void;
  onRegistered: (r: Registered) => void;
  onSkip: () => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"fwd" | "bwd">("fwd");
  const [opened, setOpened] = useState<Opened | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);

  const go = (to: number) => {
    setDir(to >= step ? "fwd" : "bwd");
    setStep(to);
  };

  async function close() {
    await api.importCancel().catch(() => undefined);
    props.onClose();
  }

  return (
    <div className="rec">
      <header className="rec-top">
        <Wordmark />
        <Steps label="명부 가져오기 단계" labels={LABELS} current={step} width={300} onGo={(i) => go(i)} />
        <div className="right">
          {props.first ? <span>{step + 1} / 3</span> : <button type="button" onClick={close}>닫기</button>}
        </div>
      </header>
      {step === 0 && (
        <UploadStep
          dir={dir}
          first={props.first}
          onBack={props.first ? props.onBack : close}
          onOpened={(o) => {
            setOpened(o);
            setMapping(o.suggested);
            go(1);
          }}
          onSkip={props.onSkip}
        />
      )}
      {step === 1 && opened && mapping && (
        <MapStep dir={dir} opened={opened} mapping={mapping} onChange={setMapping} onBack={() => go(0)} onNext={() => go(2)} />
      )}
      {step === 2 && mapping && (
        <ConfirmStep dir={dir} first={props.first} mapping={mapping} onBack={() => go(1)} onDone={props.onRegistered} />
      )}
    </div>
  );
}

// ---------- ① 명부 올리기 ----------

const LOCK = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

function UploadStep(props: {
  dir: "fwd" | "bwd";
  first: boolean;
  onBack?: () => void;
  onOpened: (o: Opened) => void;
  onSkip: () => void;
}) {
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
        isAppError(e) && e.code === "FILE_ENCRYPTED"
          ? "암호가 걸린 파일이에요. 엑셀에서 파일 › 정보 › 통합 문서 보호 › 암호 설정에서 암호를 지우고 저장한 뒤 다시 올려 주세요."
          : isAppError(e) && e.code === "FILE_UNREADABLE"
            ? "이 파일을 읽을 수 없어요. 명부 엑셀(xlsx, xls) 파일인지 확인해 주세요."
            : "파일을 여는 중 문제가 생겼어요. 다시 시도해 주세요.",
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
    <StepFrame
      dir={props.dir}
      title="학생 명부를 올려 주세요"
      onBack={props.first ? props.onBack : undefined}
      action={
        props.first ? (
          <button type="button" className="b2" onClick={props.onSkip}>
            명부 없이 먼저 시작하기 <span aria-hidden="true">→</span>
          </button>
        ) : undefined
      }
    >
      <button type="button" className={`drop ${over ? "over" : ""}`} onClick={pick} disabled={busy} autoFocus>
        <span className="howto" aria-hidden="true" dangerouslySetInnerHTML={{ __html: HOWTO_SCENE }} />
        <b>{busy ? "파일을 읽고 있어요" : "나이스 명부 엑셀을 끌어다 놓으세요"}</b>
        <span className="sub">또는 눌러서 고르기 · .xlsx .xls</span>
      </button>
      {error && (
        <p className="alert" role="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
      )}
      <p className="lockline">{LOCK} 파일은 이 PC 밖으로 나가지 않아요</p>
    </StepFrame>
  );
}

// ---------- ② 이름 열 ----------

// ---------- ② 열 확인 ----------

/** 이름은 꼭, 학년·반·번호·성별은 있으면 (PRD v0.4) */
const FIELDS: { key: Field; label: string }[] = [
  { key: "grade", label: "학년" },
  { key: "class_no", label: "반" },
  { key: "number", label: "번호" },
  { key: "name", label: "이름" },
  { key: "sex", label: "성별" },
];

function MapStep(props: {
  dir: "fwd" | "bwd";
  opened: Opened;
  mapping: Mapping;
  onChange: (m: Mapping) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { opened, mapping } = props;
  const ok = mapping.name !== null;
  const allAuto = ok && FIELDS.every((f) => mapping[f.key] === opened.suggested[f.key]);
  const fieldOf = (col: number) => FIELDS.find((f) => mapping[f.key] === col)?.key ?? "";

  function assign(col: number, field: Field | "") {
    const next: Mapping = { ...mapping };
    for (const f of FIELDS) if (next[f.key] === col) next[f.key] = null;
    if (field) next[field] = col;
    props.onChange(next);
  }

  const latest = useRef({ ok, onNext: props.onNext });
  latest.current = { ok, onNext: props.onNext };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.target as HTMLElement)?.tagName !== "SELECT" && latest.current.ok) {
        e.preventDefault();
        latest.current.onNext();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rows = Math.max(...opened.columns.map((c) => c.samples.length), 0);
  const missing = FIELDS.filter((f) => f.key !== "name" && mapping[f.key] === null).map((f) => f.label);

  return (
    <StepFrame
      dir={props.dir}
      title={allAuto ? "열을 자동으로 찾았어요" : "열을 확인해 주세요"}
      lead="맨 위 이름이 맞는지만 봐 주세요. 누르면 바꿀 수 있어요"
      onBack={props.onBack}
      next={{ label: "맞아요, 다음", keys: "Enter", disabled: !ok, onClick: props.onNext }}
      note={
        !ok ? (
          <span className="err2" role="alert">
            이름 열을 골라 주세요
          </span>
        ) : missing.length > 0 ? (
          <span className="muted small">{missing.join("·")} 열이 없으면 비워 두고 나중에 채워도 돼요</span>
        ) : undefined
      }
    >
      <div className="sheet">
        <div className="fname">
          <svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16" fill="none">
            <path d="M2 1h7l4 4v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1z" stroke="#5548A8" strokeWidth="1.4" />
          </svg>
          {opened.file_name} · {opened.row_count}줄
        </div>
        <div className="cols" style={{ gridTemplateColumns: `repeat(${opened.columns.length}, minmax(108px, 1fr))` }}>
          {opened.columns.map((c) => {
            const f = fieldOf(c.index);
            return (
              <div key={c.index} className={`col ${f ? "" : "unused"}`}>
                <select
                  className={f ? "" : "off"}
                  value={f}
                  aria-label={`${c.letter}열 쓰임`}
                  onChange={(e) => assign(c.index, e.target.value as Field | "")}
                >
                  {FIELDS.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                  <option value="">안 씀</option>
                </select>
                <span className="cell hd">
                  {c.letter}열{c.header ? ` · ${c.header}` : ""}
                </span>
                {Array.from({ length: rows }, (_, i) => (
                  <span key={i} className="cell">
                    {c.samples[i] ?? ""}
                  </span>
                ))}
              </div>
            );
          })}
        </div>
        <div className="fadeout" aria-hidden="true" />
      </div>
    </StepFrame>
  );
}

// ---------- ③ 등록 ----------

/** 0에서 목표까지 세어 올라가는 숫자 (칸마다 delay만큼 늦게) */
function useCountUp(target: number | null, delay = 0, ms = 900): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (target === null) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setV(target);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / ms));
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, delay, ms]);
  return v;
}

function GradeCount(props: { label: string; n: number | null; delay: number }) {
  const v = useCountUp(props.n, props.delay);
  return (
    <div>
      <span className="gl">{props.label}</span>
      <span className="gv">
        {v}
        <small>명</small>
      </span>
    </div>
  );
}

function ConfirmStep(props: {
  dir: "fwd" | "bwd";
  first: boolean;
  mapping: Mapping;
  onBack: () => void;
  onDone: (r: Registered) => void;
}) {
  const base = useMemo(() => currentSchoolYear(), []);
  // 12·1·2월에 가져오면 새 학년도 반 편성 명부일 수 있어서 묻는다 (12-20 12월 추가).
  // 기본: 이번 학년도 명부가 이미 있으면 새 학년도, 없으면(처음 설치) 이번 학년도
  const askYear = useMemo(() => [12, 1, 2].includes(new Date().getMonth() + 1), []);
  const [year, setYear] = useState(base);
  useEffect(() => {
    if (!askYear) return;
    api
      .schoolYears()
      .then((ys) => {
        if (ys.some((y) => y.school_year === base && y.enrolled + y.inactive > 0)) setYear(base + 1);
      })
      .catch(() => undefined);
  }, [askYear, base]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [picks, setPicks] = useState<Record<number, number | null>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = preview ? preview.by_grade.reduce((a, [, n]) => a + n, 0) : 0;
  const total = useCountUp(preview ? count : null);

  useEffect(() => {
    let alive = true;
    setPicks({});
    api
      .importPreview(props.mapping, year)
      .then((p) => alive && setPreview(p))
      .catch(() => alive && setError("등록할 인원을 세지 못했어요. 이전 단계로 돌아가 다시 시도해 주세요."));
    return () => {
      alive = false;
    };
  }, [props.mapping, year]);

  const ask = preview?.ask ?? [];
  const unpicked = ask.filter((a) => !(a.key in picks)).length;
  const ready = count > 0 && unpicked === 0 && !busy;
  const latest = useRef<() => void>(() => undefined);
  latest.current = () => void register();

  async function register() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const choices = ask.map((a) => ({ key: a.key, prev_id: picks[a.key] ?? null }));
      const r = await api.importCommit(props.mapping, year, choices);
      props.onDone({ count: r.created + r.updated, linked: r.linked, year });
    } catch {
      setError("등록하지 못했어요. 아무 학생도 바뀌지 않았어요. 다시 시도해 주세요.");
      setBusy(false);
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

  // 학년 열이 있으면 학년별, 없으면 전체 한 칸
  const grades = preview?.by_grade ?? [];
  const cells: { label: string; n: number }[] = grades.some(([g]) => g > 0)
    ? grades.map(([g, n]) => ({ label: g > 0 ? `${g}학년` : "학년 없음", n }))
    : [{ label: "학생", n: count }];

  return (
    <StepFrame
      dir={props.dir}
      title={
        preview ? (
          <>
            {preview.has_prev_year ? `${year}학년도 ` : ""}학생 <span className="num">{total}</span>명을 등록할게요
          </>
        ) : (
          "인원을 세고 있어요"
        )
      }
      onBack={props.onBack}
      next={{ label: count ? `${count}명 등록` : "등록", keys: "Ctrl+Enter", disabled: !ready, onClick: () => void register() }}
      note={
        error ? (
          <span className="err2" role="alert">
            {error}
          </span>
        ) : unpicked > 0 ? (
          <span className="muted small">같은 학생을 {unpicked}명 더 골라 주세요</span>
        ) : undefined
      }
    >
      <div className="regcard">
        {askYear && (
          <div className="yearq">
            <span>새 학년도 명부인가요?</span>
            <span className="seg3" role="group" aria-label="학년도">
              <button type="button" aria-pressed={year === base + 1} onClick={() => setYear(base + 1)}>
                네, {base + 1}학년도
              </button>
              <button type="button" aria-pressed={year === base} onClick={() => setYear(base)}>
                아니요, {base}학년도
              </button>
            </span>
          </div>
        )}
        {preview && (
          <div className="grades" aria-live="polite" style={{ gridTemplateColumns: `repeat(${Math.max(cells.length, 1)}, 1fr)` }}>
            {cells.map((c, i) => (
              <GradeCount key={c.label} label={c.label} n={c.n} delay={i * 60} />
            ))}
          </div>
        )}
        {preview?.has_prev_year && (
          <div className="linksum">
            <span>
              <span className="muted">작년 기록과 연결된 학생</span> <b>{preview.linked}명</b>
            </span>
            <span className="sep" aria-hidden="true">
              ·
            </span>
            <span>
              <span className="muted">새로 온 학생</span> <b>{preview.fresh}명</b>
            </span>
            {ask.length > 0 && (
              <>
                <span className="sep" aria-hidden="true">
                  ·
                </span>
                <span>
                  <span className="muted">직접 확인할 학생</span> <b className="acc">{ask.length}명</b>
                </span>
              </>
            )}
          </div>
        )}
      </div>
      {ask.length > 0 && (
        <div className="linkask">
          <p>작년에 같은 이름의 학생이 여러 명 있었어요. 같은 학생을 골라 주세요.</p>
          <div className="linklist">
            {ask.map((a) => (
              <div key={a.key} className="linkrow">
                <span className="ln">
                  <span>{a.student.name}</span>
                  <span className="muted small">올해 {seatLabel(a.student) || "번호 없음"}</span>
                </span>
                <span className="lc" role="radiogroup" aria-label={`${a.student.name} 작년 학생`}>
                  {a.candidates.map((c) => {
                    // 동명이인이 여럿이면 한 작년 학생은 한 줄에서만 고른다. 다른 줄에서 고른 학생을 고르면 그 줄은 다시 고르게 한다
                    const takenBy = ask.find((o) => o.key !== a.key && picks[o.key] === c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        className={takenBy ? "taken" : undefined}
                        title={takenBy ? `올해 ${seatLabel(takenBy.student) || "번호 없음"} 학생에게 고른 학생이에요` : undefined}
                        aria-checked={picks[a.key] === c.id}
                        onClick={() =>
                          setPicks((p) => {
                            const n = { ...p };
                            for (const o of ask) if (o.key !== a.key && n[o.key] === c.id) delete n[o.key];
                            n[a.key] = c.id;
                            return n;
                          })
                        }
                      >
                        작년 {seatLabel(c) || "번호 없음"}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={a.key in picks && picks[a.key] === null}
                    onClick={() => setPicks((p) => ({ ...p, [a.key]: null }))}
                  >
                    새 학생
                  </button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {preview && count === 0 && (
        <p className="alert" role="alert" style={{ marginTop: 12 }}>
          등록할 수 있는 학생이 없어요. 이전 단계에서 열이 맞는지 확인해 주세요.
        </p>
      )}
      {!props.first && (
        <p className="helper">같은 학년도·학년·반·번호 학생은 새로 만들지 않고 이름·성별만 바꿔요. 상담 기록은 그대로 남아요.</p>
      )}
    </StepFrame>
  );
}
