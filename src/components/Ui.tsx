// 일지 목록·학생 명부·휴지통이 함께 쓰는 작은 조각들
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { clearPanelGhosts, leavePanel } from "../screens/listMotion";
import { Kbd } from "./Brand";

export type ToastAction = { label: string; keys?: string; onClick: () => void };
/** 지운 뒤 알림에 붙는 되돌리기. Ctrl+Z는 useShortcuts가 듣는다 */
export const undoAction = (onClick: () => void): ToastAction => ({ label: "되돌리기", keys: "Ctrl+Z", onClick });
/** steps: 저장 알림이면 체크 아래 기록 단계 수만큼 점이 차례로 채워진다 */
export type ToastMsg = { title: string; detail?: ReactNode; ms: number; action?: ToastAction; steps?: number };
export type ShowToast = (t: ToastMsg) => void;

export const CHEV_D = (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
    <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const CHEV_R = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className="chev">
    <path d="M5.5 3.5l3.5 3.5-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
export const SEARCH = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);
export const SLIDERS = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
export const DOWNLOAD = (
  <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </svg>
);
export const TRASH = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13" />
  </svg>
);
export const UNDO = (
  <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
  </svg>
);

// Esc는 가장 나중에 열린 창 하나만 닫는다 (기록 열기 위에 삭제 확인 창이 떠 있을 때 등)
const escStack: { current: () => void }[] = [];
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || escStack.length === 0) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    escStack[escStack.length - 1].current();
  });
}
/** 열려 있는 동안 Esc로 닫힌다 */
export function useEsc(onEsc: () => void, active = true) {
  const ref = useRef(onEsc);
  ref.current = onEsc;
  useEffect(() => {
    if (!active) return;
    const entry = ref;
    escStack.push(entry);
    return () => {
      const i = escStack.lastIndexOf(entry);
      if (i >= 0) escStack.splice(i, 1);
    };
  }, [active]);
}

/** 오른쪽 520폭 패널 (기록 열기, 학생 열기) */
export function SidePanel(props: { label: string; onClose: () => void; children: ReactNode; foot?: ReactNode; escActive?: boolean }) {
  useEsc(props.onClose, props.escActive ?? true);
  const shade = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLElement>(null);
  // 닫히면 복사본이 밀려나며 사라진다 (listMotion)
  useLayoutEffect(() => {
    clearPanelGhosts();
    const a = aside.current;
    const s = shade.current;
    return () => leavePanel(a, s);
  }, []);
  return (
    <>
      <div ref={shade} className="shade" aria-hidden="true" onClick={props.onClose} />
      <aside ref={aside} className="panel" role="dialog" aria-modal="true" aria-label={props.label}>
        <div className="panel-in">{props.children}</div>
        {props.foot && <div className="panel-foot">{props.foot}</div>}
      </aside>
    </>
  );
}

/** 가운데 확인 창. 초점은 취소에 둔다 */
export function ConfirmDialog(props: {
  title: string;
  children?: ReactNode;
  confirm: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => cancel.current?.focus(), []);
  useEsc(props.onCancel);
  // 패널 안에서 열려도 화면 가운데에 뜨도록 body로 보낸다
  return createPortal(
    <>
      <div className="shade top" aria-hidden="true" onClick={props.onCancel} />
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t">
        <div id="dlg-t" className="dlg-title">{props.title}</div>
        {props.children}
        <div className="dlg-btns">
          <button ref={cancel} type="button" className="b2 sm" onClick={props.onCancel}>
            취소 <Kbd>Esc</Kbd>
          </button>
          <button type="button" className={`b1 sm ${props.danger ? "danger" : ""}`} disabled={props.busy} onClick={props.onConfirm}>
            {props.confirm}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

/** 둘 중 하나를 고르는 확인 창 (쓰던 상담 이어 쓰기, 단계 화면에서 나가기). 초점은 내용을 지키는 쪽, Esc는 onDismiss */
export function AskDialog(props: {
  title: string;
  sub: ReactNode;
  children?: ReactNode;
  keep: { label: string; onClick: () => void };
  drop: { label: string; onClick: () => void };
  busy?: boolean;
  error?: string | null;
  onDismiss: () => void;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => keep.current?.focus(), []);
  useEsc(props.onDismiss);
  return createPortal(
    <>
      <div className="shade top" aria-hidden="true" onClick={props.onDismiss} />
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ask-t"
        aria-describedby="ask-s"
        // 뒤에 있는 단계 화면이 Enter·숫자 키를 듣지 않게
        onKeyDown={(e) => {
          if (e.key !== "Escape") e.stopPropagation();
        }}
      >
        <div id="ask-t" className="dlg-title">{props.title}</div>
        <div id="ask-s" className="dlg-sub">{props.sub}</div>
        {props.children}
        {props.error && <p className="err2" role="alert">{props.error}</p>}
        <div className="dlg-btns">
          <button type="button" className="b2 sm dangertext" disabled={props.busy} onClick={props.drop.onClick}>
            {props.drop.label}
          </button>
          <button ref={keep} type="button" className="b1 sm" disabled={props.busy} onClick={props.keep.onClick}>
            {props.keep.label}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

/** 가운데 입력 창 (한 명 추가) */
export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; foot: ReactNode }) {
  useEsc(props.onClose);
  return createPortal(
    <>
      <div className="shade top" aria-hidden="true" onClick={props.onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={typeof props.title === "string" ? props.title : undefined}>
        <div className="modal-head">
          {props.title}
          <button type="button" className="xbtn" aria-label="닫기" onClick={props.onClose}>
            ✕
          </button>
        </div>
        <div className="modal-body">{props.children}</div>
        <div className="modal-foot">{props.foot}</div>
      </div>
    </>,
    document.body,
  );
}

export function EmptyCard(props: { icon: ReactNode; title: string; sub?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={props.className ? `emptycard ${props.className}` : "emptycard"}>
      <span className="ei" aria-hidden="true">{props.icon}</span>
      <span className="et">{props.title}</span>
      {props.sub && <span className="es">{props.sub}</span>}
      {props.children && <span className="ea">{props.children}</span>}
    </div>
  );
}

export const ICON_PEN = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20h4L19 9l-4-4L4 16z" />
    <path d="M13.5 6.5l4 4" />
  </svg>
);
export const ICON_FIND = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </svg>
);
export const ICON_PEOPLE = (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.6 2.7 2.2 3 4.7" />
  </svg>
);

/** 분류 꼬리표 */
export function Tags(props: { names: string[] }) {
  return (
    <>
      {props.names.map((n) => (
        <span key={n} className="tag">
          {n}
        </span>
      ))}
    </>
  );
}

/**
 * 긴 목록을 나눠 그린다 (S8 성능: 학년도 전체 2,000줄도 첫 화면은 바로).
 * 처음 step줄만 그리고, 끝에 닿기 전에(800px 앞) step줄씩 더 그린다. resetKey가 바뀌면 처음부터.
 */
export function useProgressive(total: number, resetKey: unknown, step = 150) {
  const [st, setSt] = useState({ key: resetKey, n: step });
  if (st.key !== resetKey) setSt({ key: resetKey, n: step });
  const n = st.key === resetKey ? st.n : step;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || n >= total) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setSt((x) => ({ ...x, n: x.n + step }));
      },
      { rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [n, total, step]);
  return { n, sentinel: n < total ? <div ref={ref} className="more" aria-hidden="true" /> : null };
}
