import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, isAppError, type BackupInfo, type BackupPlace } from "../../api";
import { Kbd } from "../../components/Brand";
import { Modal } from "../../components/Ui";
import { ymd } from "../../time";
import { PlacePicker, usePlaces } from "./PlacePicker";

const errorText = (e: unknown) =>
  isAppError(e) && e.code === "FILE_UNWRITABLE"
    ? "여기에 저장하지 못했어요. USB가 꽂혀 있는지, 남은 공간이 있는지 확인해 주세요."
    : "백업하는 중 문제가 생겼어요. 다시 해 주세요.";

/** 저장할 곳을 고르고 한 번에 실행하는 창. 같은 디스크면 경고하지만 막지는 않는다 */
export function PlaceDialog(props: {
  title: string;
  /** 실행 단추 글자 */
  label: string;
  busyLabel: string;
  /** 끝나면 창을 닫는 것은 부른 쪽이 한다. 실패하면 이 창에 이유를 보인다 */
  run: (place: BackupPlace) => Promise<void>;
  onClose: () => void;
  children: ReactNode;
}) {
  const picker = usePlaces();
  const { place, places } = picker;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const runButton = useRef<HTMLButtonElement>(null);
  useEffect(() => runButton.current?.focus(), [places]);

  function start() {
    if (!place || busy) return;
    setBusy(true);
    setError(null);
    props.run(place).catch((e: unknown) => {
      setBusy(false);
      setError(errorText(e));
    });
  }

  const label = place?.same_disk ? `그래도 ${props.label}` : props.label;
  return (
    <Modal
      title={props.title}
      onClose={props.onClose}
      foot={
        <>
          <button type="button" className="lnk mute" onClick={props.onClose}>
            취소
          </button>
          <button ref={runButton} type="button" className="b1 sm" disabled={!place || busy} onClick={start}>
            {busy ? props.busyLabel : label} <Kbd light>Enter</Kbd>
          </button>
        </>
      }
    >
      <div
        className="bkdlg"
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.target instanceof HTMLButtonElement) return;
          e.preventDefault();
          start();
        }}
      >
        <PlacePicker picker={picker} />
        {error && (
          <p className="err2" role="alert">
            {error}
          </p>
        )}
        {props.children}
      </div>
    </Modal>
  );
}

/** 자료 백업하기 창: 저장할 곳만 고르면 바로 백업 */
export function BackupDialog(props: { onClose: () => void; onDone: (b: BackupInfo) => void }) {
  const today = ymd(Date.now());
  return (
    <PlaceDialog
      title="자료 백업하기"
      label="백업하기"
      busyLabel="백업하는 중…"
      run={(place) => api.backupRun(place.dir, place.name, today).then(props.onDone)}
      onClose={props.onClose}
    >
      <p className="bknote">
        파일 이름: 보듬일지_백업_{today}.bdm
        <br />
        백업 파일에는 학생 기록이 그대로 들어 있어요. USB는 잠글 수 있는 곳에 보관해 주세요.
      </p>
    </PlaceDialog>
  );
}
