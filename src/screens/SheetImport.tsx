import { useEffect, useRef, useState, type ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { isAppError, type Column } from "../api";
import { pickPath } from "../pickPath";
import { useCountUp } from "./onboarding/motion";
import { StepFrame } from "./record/Record";

/**
 * 엑셀 가져오기 공통 (약품 현황 FR-H, 기존 상담 기록 FR-I): ① 파일 ② 열 확인 ③ 확인.
 * 학생 명부 가져오기(Import.tsx)와 같은 모양이다. 파일은 Rust에서만 열고 화면에는 열 이름·예시 값만 온다.
 * 움직임도 명부와 같다: 여는 동안 파일 카드와 읽는 줄, ② 꼬리표가 차례로 붙고 꼭 필요한 열을 빛이 한 번 훑음, ③ 숫자가 세어 올라감.
 * 다만 일터 화면이라 기다리게 하지 않는다: 다 읽으면 바로 ②로 간다.
 */

export const FILE_ICON = (
  <svg aria-hidden="true" width="14" height="16" viewBox="0 0 14 16" fill="none">
    <path d="M2 1h7l4 4v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1z" stroke="#5548A8" strokeWidth="1.4" />
  </svg>
);
const XL_ICON = (
  <svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#5548A8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" fill="#EEECF8" />
    <path d="M8 12h8M8 16h8M11 12v6" />
  </svg>
);
const LOCK = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

export function fileError(e: unknown): string {
  if (isAppError(e) && e.code === "FILE_ENCRYPTED")
    return "암호가 걸린 파일이에요. 엑셀에서 파일 › 정보 › 통합 문서 보호 › 암호 설정에서 암호를 지우고 저장한 뒤 다시 올려 주세요.";
  if (isAppError(e) && e.code === "FILE_UNREADABLE") return "이 파일을 읽을 수 없어요. 엑셀(xlsx, xls)이나 csv 파일인지 확인해 주세요.";
  return "파일을 여는 중 문제가 생겼어요. 다시 시도해 주세요.";
}

/** ① 파일 올리기: 끌어 놓기 또는 눌러서 고르기 */
export function FileStep(props: {
  dir: "fwd" | "bwd";
  title: string;
  lead?: string;
  drop: string;
  onBack?: () => void;
  onOpen: (path: string) => Promise<void>;
  /** 끌어 놓는 칸 아래 (서식 파일 받기 등) */
  below?: ReactNode;
  /** 받는 파일 (기본 xlsx·xls) */
  csv?: boolean;
}) {
  const [over, setOver] = useState(false);
  /** 읽고 있는 파일 이름 */
  const [reading, setReading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const latest = useRef(props.onOpen);
  latest.current = props.onOpen;

  async function load(path: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setReading(path.split(/[\\/]/).pop() || path);
    setError(null);
    try {
      await latest.current(path);
    } catch (e) {
      setError(fileError(e));
    } finally {
      busyRef.current = false;
      setReading(null);
    }
  }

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
    const extensions = props.csv ? ["xlsx", "xls", "xlsm", "csv"] : ["xlsx", "xls", "xlsm"];
    const path = await pickPath(() => open({ multiple: false, directory: false, filters: [{ name: "엑셀", extensions }] }), setError);
    if (path) await load(path);
  }

  return (
    <StepFrame dir={props.dir} title={props.title} lead={props.lead} onBack={props.onBack} backLabel={props.onBack ? undefined : ""}>
      <button type="button" className={`drop small ${over ? "over" : ""} ${reading ? "reading" : ""}`} onClick={pick} disabled={!!reading} autoFocus>
        {reading ? (
          <span className="rd" role="status" aria-live="polite">
            <span className="rd-file">
              <svg aria-hidden="true" width="20" height="24" viewBox="0 0 14 16" fill="none">
                <path d="M2 1h7l4 4v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1z" fill="#FFFFFF" stroke="#5548A8" strokeWidth="1.3" />
                <path d="M4 8h6M4 11h6" stroke="#5548A8" strokeWidth="1.1" />
              </svg>
              <span className="rd-name">{reading}</span>
              <span className="rd-scan" aria-hidden="true" />
            </span>
            <b>파일을 읽고 있어요</b>
          </span>
        ) : (
          <>
            {XL_ICON}
            <b>{over ? "놓으면 바로 읽을게요" : props.drop}</b>
            <span className="sub">또는 눌러서 고르기 · .xlsx .xls{props.csv ? " .csv" : ""}</span>
          </>
        )}
      </button>
      {error && (
        <p className="alert" role="alert" style={{ marginTop: 12 }}>
          {error}
        </p>
      )}
      {props.below}
      <p className="lockline">{LOCK} 파일은 이 PC 밖으로 나가지 않아요</p>
    </StepFrame>
  );
}

/** ② 열 확인: 열마다 맨 위에서 쓰임을 고른다. required가 모두 있어야 다음 */
export function MapColumns<K extends string>(props: {
  dir: "fwd" | "bwd";
  title: string;
  lead: string;
  fields: { key: K; label: string; required?: boolean }[];
  fileName: string;
  rowCount: number;
  columns: Column[];
  mapping: Record<K, number | null>;
  onChange: (m: Record<K, number | null>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { mapping, fields } = props;
  const missing = fields.filter((f) => f.required && mapping[f.key] === null);
  const ok = missing.length === 0;
  const fieldOf = (col: number) => fields.find((f) => mapping[f.key] === col)?.key ?? "";
  // 처음 꼭 필요한 열(약품명, 날짜·이름)을 연보라 빛이 한 번 훑는다. 열을 바꿔도 다시 훑지 않는다
  const [spot] = useState(() => fields.filter((f) => f.required).map((f) => mapping[f.key]));

  function assign(col: number, field: K | "") {
    const next = { ...mapping };
    for (const f of fields) if (next[f.key] === col) next[f.key] = null;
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

  const rows = Math.max(...props.columns.map((c) => c.samples.length), 0);
  return (
    <StepFrame
      dir={props.dir}
      title={props.title}
      lead={props.lead}
      onBack={props.onBack}
      next={{ label: "맞아요, 다음", keys: "Enter", disabled: !ok, onClick: props.onNext }}
      note={
        !ok ? (
          <span className="err2" role="alert">
            {missing.map((f) => f.label).join("·")} 열을 골라 주세요
          </span>
        ) : undefined
      }
    >
      <div className="sheet found">
        <div className="fname">
          {FILE_ICON}
          {props.fileName} · {props.rowCount}줄
        </div>
        <div className="cols" style={{ gridTemplateColumns: `repeat(${props.columns.length}, minmax(96px, 1fr))` }}>
          {props.columns.map((c, ci) => {
            const f = fieldOf(c.index);
            return (
              <div key={c.index} className={`col ${f ? "" : "unused"} ${spot.includes(c.index) ? "spot" : ""}`} style={{ "--i": ci } as React.CSSProperties}>
                <select className={f ? "" : "off"} value={f} aria-label={`${c.letter}열 쓰임`} onChange={(e) => assign(c.index, e.target.value as K | "")}>
                  {fields.map((x) => (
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
                  <span key={i} className="cell" style={{ "--r": i } as React.CSSProperties}>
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

/** ③ 확인 카드의 한 줄 (제목 · 숫자 · 설명). 숫자는 0에서 세어 올라간다 (0.6초) */
export function SumRow(props: { label: string; n: number | string; unit?: string; sub?: ReactNode; tone?: "warn" | "muted"; children?: ReactNode }) {
  const v = useCountUp(typeof props.n === "number" ? props.n : null, 0, 600);
  return (
    <div className={`sumrow ${props.tone ?? ""}`}>
      <span className="sl2">
        <span className="t">{props.label}</span>
        {props.sub && <span className="s">{props.sub}</span>}
      </span>
      {props.children}
      <span className="sn">
        {typeof props.n === "number" ? v.toLocaleString() : props.n}
        {props.unit && <small>{props.unit}</small>}
      </span>
    </div>
  );
}
