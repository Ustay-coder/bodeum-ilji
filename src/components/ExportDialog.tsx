import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, isAppError } from "../api";
import type { PrintJob } from "../screens/Print";
import { ymd } from "../time";
import { Kbd } from "./Brand";
import { Modal, type ShowToast } from "./Ui";

const SHEET = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d="M4 10h16M4 15h16M10 4v16" />
  </svg>
);
const PRINTER = (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2" />
    <rect x="7" y="14" width="10" height="6" rx="1" />
  </svg>
);
const UNLOCK = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 7.5-2" />
  </svg>
);
const TICK = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

type Fmt = "xlsx" | "print";

/** 상담일지_2026-12-01_2026-12-18.xlsx */
export const fileName = (job: PrintJob) => `상담일지_${ymd(job.range.from)}_${ymd(job.range.to - 1)}.xlsx`;

/**
 * UI-08 내보내기 창 (시안 LogExport). 일지 목록의 지금 기간·필터·건수 그대로.
 * 엑셀은 저장 대화상자 → 저장, 인쇄·PDF는 미리보기 화면으로.
 */
export function ExportDialog(props: { job: PrintJob; onClose: () => void; onPrint: () => void; toast: ShowToast }) {
  const [fmt, setFmt] = useState<Fmt>("xlsx");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const tiles = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tiles.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, []);

  const go = async () => {
    if (busy) return;
    if (fmt === "print") {
      props.onPrint();
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const picked = await save({
        defaultPath: fileName(props.job),
        filters: [{ name: "엑셀 파일", extensions: ["xlsx"] }],
      });
      if (!picked) return;
      const path = /\.xlsx$/i.test(picked) ? picked : `${picked}.xlsx`;
      const n = await api.exportXlsx(props.job.filter, path);
      const base = path.split(/[\\/]/).pop() ?? "";
      props.onClose();
      props.toast({ title: `${n.toLocaleString()}건을 엑셀로 저장했어요`, detail: base, ms: 4000 });
    } catch (e) {
      setErr(
        isAppError(e) && e.code === "FILE_UNWRITABLE"
          ? "저장하지 못했어요. 같은 이름의 파일이 엑셀에서 열려 있으면 닫고 다시 해 주세요."
          : "저장하지 못했어요. 다른 폴더를 골라 다시 해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  };

  // Enter로 저장 (버튼에 초점이 있으면 그 버튼이 눌린다)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t && t.tagName === "BUTTON" && !t.classList.contains("xtile")) return;
      e.preventDefault();
      void go();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const tile = (f: Fmt, icon: ReactNode, title: string, a: string, b: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={fmt === f}
      tabIndex={fmt === f ? 0 : -1}
      className="xtile"
      onClick={() => setFmt(f)}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
          e.preventDefault();
          const next: Fmt = f === "xlsx" ? "print" : "xlsx";
          setFmt(next);
          (e.currentTarget.parentElement?.querySelector(`[data-f="${next}"]`) as HTMLElement | null)?.focus();
        }
      }}
      data-f={f}
    >
      <span className="xi">{icon}</span>
      {fmt === f && <span className="xtick">{TICK}</span>}
      <span className="xt">{title}</span>
      <span className="xs">
        {a}
        <br />
        {b}
      </span>
    </button>
  );

  const { job } = props;
  return (
    <Modal
      title="내보내기"
      onClose={props.onClose}
      foot={
        <>
          {err && (
            <span className="err2" role="alert">
              {err}
            </span>
          )}
          <button type="button" className="lnk mute" onClick={props.onClose}>
            취소
          </button>
          <button type="button" className="b1 sm" disabled={busy} onClick={() => void go()}>
            {fmt === "xlsx" ? "엑셀로 저장" : "미리보기"} <Kbd light>Enter</Kbd>
          </button>
        </>
      }
    >
      <div className="xwhat">
        <span className="muted">내보낼 기록</span>
        <span>{job.periodText}</span>
        <span className="sep" aria-hidden="true">
          ·
        </span>
        <span className={job.conditions ? "" : "muted"}>{job.conditions ?? "필터 없음"}</span>
        <b>{job.total.toLocaleString()}건</b>
      </div>
      <div className="xtiles" role="radiogroup" aria-label="형식" ref={tiles}>
        {tile("xlsx", SHEET, "엑셀 파일", "표로 저장해 다시 정리할 때.", "일시·학생·분류·주호소·내용·조치")}
        {tile("print", PRINTER, "인쇄 · PDF", "일지 양식으로 미리 보고", "종이나 PDF로 출력할 때")}
      </div>
      <p className="xnote">
        {UNLOCK}
        내보낸 파일은 암호화되지 않아요. 다 쓰면 지우거나 안전한 곳에 두세요.
      </p>
    </Modal>
  );
}
