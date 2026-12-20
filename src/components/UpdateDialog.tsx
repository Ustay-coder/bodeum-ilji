// 자동 업데이트 안내 (12-20). 켤 때 새 버전이 있으면 한 번 묻는다.
// 받는 동안은 진행 막대만 보여 주고, Windows에서는 설치 프로그램이 뜨며 앱이 닫혔다가 다시 켜진다.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type UpdateInfo, type UpdateProgress } from "../api";
import { Kbd } from "./Brand";
import { useEsc } from "./Ui";

type Phase = { kind: "ask" } | { kind: "busy"; p: UpdateProgress | null } | { kind: "failed" };

export function UpdateDialog(props: { info: UpdateInfo; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: "ask" });
  const go = useRef<HTMLButtonElement>(null);
  useEffect(() => go.current?.focus(), []);
  useEsc(props.onClose, phase.kind !== "busy");

  async function install() {
    setPhase({ kind: "busy", p: null });
    try {
      await api.updateInstall((p) => setPhase({ kind: "busy", p }));
    } catch {
      setPhase({ kind: "failed" });
    }
  }

  const p = phase.kind === "busy" ? phase.p : null;
  const pct = p?.kind === "downloading" && p.total ? Math.min(100, Math.round((p.done / p.total) * 100)) : p?.kind === "installing" ? 100 : null;

  return createPortal(
    <>
      <div className="shade top" aria-hidden="true" onClick={phase.kind === "busy" ? undefined : props.onClose} />
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="upd-t" aria-describedby="upd-d">
        {phase.kind === "ask" && (
          <>
            <div id="upd-t" className="dlg-title">
              새 버전이 있어요
            </div>
            <div id="upd-d" className="dlg-sub">
              보듬일지 {props.info.version}으로 업데이트할 수 있어요. 지금 쓰는 버전은 {props.info.current_version}이에요.
              기록은 그대로 남고, 업데이트가 끝나면 앱이 다시 켜져요.
            </div>
            {props.info.notes && <div className="dlg-what upd-notes">{props.info.notes}</div>}
            <div className="dlg-btns">
              <button type="button" className="b2 sm" onClick={props.onClose}>
                다음에 <Kbd>Esc</Kbd>
              </button>
              <button ref={go} type="button" className="b1 sm" onClick={() => void install()}>
                지금 업데이트
              </button>
            </div>
          </>
        )}
        {phase.kind === "busy" && (
          <>
            <div id="upd-t" className="dlg-title">
              {p?.kind === "installing" ? "설치하는 중이에요" : "새 버전을 받는 중이에요"}
            </div>
            <div id="upd-d" className="dlg-sub">
              {p?.kind === "installing" ? "잠시 뒤 앱이 닫혔다가 다시 켜져요." : "끝날 때까지 앱을 닫지 말아 주세요."}
            </div>
            <div
              className="upd-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct ?? undefined}
              aria-label="업데이트 진행"
            >
              <span className={pct == null ? "upd-fill wait" : "upd-fill"} style={pct == null ? undefined : { width: `${pct}%` }} />
            </div>
          </>
        )}
        {phase.kind === "failed" && (
          <>
            <div id="upd-t" className="dlg-title">
              업데이트하지 못했어요
            </div>
            <div id="upd-d" className="dlg-sub">
              인터넷 연결을 확인해 주세요. 지금 버전은 그대로 쓸 수 있고, 다음에 앱을 켤 때 다시 물어볼게요.
            </div>
            <div className="dlg-btns">
              <button ref={go} type="button" className="b1 sm" onClick={props.onClose}>
                확인
              </button>
            </div>
          </>
        )}
      </div>
    </>,
    document.body,
  );
}
