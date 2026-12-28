import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type BackupInfo, type BackupStatus } from "../api";
import { Wordmark } from "../components/Brand";
import { CHEV_R, type ShowToast } from "../components/Ui";
import { pickPath } from "../pickPath";
import { isToday, pad, whenText, ymd } from "../time";
import { AutoBackupSection } from "./backup/AutoBackup";
import { DaysChoice } from "./backup/DaysChoice";
import { MovePc } from "./backup/MovePc";
import { foldAway } from "./listMotion";
import { StepFrame } from "./record/Record";

/**
 * 자료 백업·복원 (PRD v0.4 FR-F, UI-11, 시안 SettingsBackup·BackupFirst·BackupSameDisk·BackupDone·RestoreStart·LogBackupDue).
 * 설정 › 자료 백업에 있고(사이드바 아님), 7일이 지나면 일지 목록 위에 알림. 비밀번호 없음 (12-19, 12-23 김지안).
 * 저장할 곳 고르기와 자동 백업은 backup/ 폴더에 있다.
 */

export const BK_ICON = (color = "#5548A8", size = 22) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3v11M7.5 9.5 12 14l4.5-4.5" />
    <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </svg>
);
const BDM = (
  <svg aria-hidden="true" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#5548A8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" fill="#EEECF8" />
    <path d="M8.5 12h7M8.5 15.5h7M8.5 19h4" />
  </svg>
);

export const infoLine = (b: BackupInfo) =>
  `${b.file_name} · 상담 기록 ${b.records.toLocaleString()}건 · 학생 ${b.students.toLocaleString()}명${b.medicines ? ` · 약품 ${b.medicines}가지` : ""}`;

/** 설정 첫 화면 "자료 백업" 줄의 설명 */
export function backupLine(s: BackupStatus | null) {
  if (!s) return "외장하드나 USB에 저장하고, 백업 파일로 되살려요";
  const alert = s.every_days ? `${s.every_days}일마다 알려 드려요` : "알림 끔";
  if (!s.last) return `아직 백업하지 않았어요 · ${alert}`;
  const d = new Date(s.last.at);
  return `마지막 백업 ${isToday(s.last.at) ? "오늘" : `${d.getMonth() + 1}월 ${d.getDate()}일`} · ${alert}`;
}

/** 일지 목록 위 알림 (마지막 백업 뒤 정한 날이 지나면). 나중에 = 다음 날 다시 */
export function BackupBanner(props: { status: BackupStatus; onBackup: () => void; onLater: () => void }) {
  const s = props.status;
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="bkban" role="status">
      {BK_ICON("#B4541F", 20)}
      <span className="t">
        {s.last ? (
          <>
            마지막 백업이 <b>{s.days_since ?? 0}일 전</b>이에요. {s.auto_on ? "자동 백업을 저장할 외장하드나 USB를 연결해 주세요." : "외장하드나 USB에 백업해 두세요."}
          </>
        ) : (
          <>
            <b>아직 백업하지 않았어요.</b> PC가 고장 나도 기록을 되살릴 수 있게 외장하드나 USB에 백업해 두세요.
          </>
        )}
      </span>
      <span className="a">
        {/* 나중에: 알림이 접히며 빠지고 아래 목록이 따라 올라온다 */}
        <button type="button" className="lnk mute" onClick={() => foldAway(ref.current, props.onLater)}>
          나중에
        </button>
        <button type="button" className="b1 xs" onClick={props.onBackup}>
          지금 백업하기
        </button>
      </span>
    </div>
  );
}

/** 0은 끄기 */
const ALERT_DAYS = [3, 7, 14, 0] as const;
const DEFAULT_ALERT_DAYS = 7;

/** 설정 › 자료 백업 */
export function BackupSettings(props: { status: BackupStatus | null; onBackup: () => void; onRestore: (path: string) => void; onChanged: () => void; toast: ShowToast }) {
  const { status, onChanged, toast } = props;
  const last = status?.last ?? null;
  const changeAlertDays = (days: number) => {
    api
      .backupEverySet(days)
      .then(() => {
        onChanged();
        toast({ title: days ? `${days}일마다 알려 드릴게요` : "백업 알림을 껐어요", ms: 2500 });
      })
      // 저장하지 못하면 status가 그대로라 고르기 전 값이 계속 골라져 보인다
      .catch(() => undefined);
  };
  async function pickAndRestore() {
    const path = await pickBackupFile((title) => toast({ title, ms: 4000 }));
    if (path) props.onRestore(path);
  }
  return (
    <>
      <div className="head2">
        <h1 className="h1">자료 백업</h1>
        <p className="lead2">상담 기록을 외장하드나 USB에 저장해요. PC가 고장 나도 기록을 되살릴 수 있어요.</p>
      </div>
      <section className="setgroup">
        <h2 className="sg">최근 백업</h2>
        <div className="day2">
          <div className="bknow">
            <span className="ic" aria-hidden="true">
              {BK_ICON()}
            </span>
            <span className="sm2">
              {last ? (
                <>
                  <span className="t">
                    {whenText(last.at)}
                    {last.place ? ` · ${last.place}` : ""}
                  </span>
                  <span className="s">{infoLine(last)}</span>
                </>
              ) : (
                <>
                  <span className="t">아직 백업하지 않았어요</span>
                  <span className="s">외장하드나 USB를 꽂고 지금 백업해 두세요</span>
                </>
              )}
            </span>
            <button type="button" className="b1 sm" onClick={props.onBackup}>
              지금 백업하기
            </button>
          </div>
        </div>
      </section>
      <AutoBackupSection last={last?.at ?? null} onChanged={onChanged} toast={toast} />
      <section className="setgroup">
        <h2 className="sg">알림</h2>
        <div className="day2">
          <div className="setrow static">
            <span className="sm2">
              <span className="t">백업 알림</span>
              <span className="s">마지막 백업 뒤 이만큼 지나면 일지 목록 위에 알려 드려요</span>
            </span>
            <DaysChoice label="백업 알림" days={ALERT_DAYS} value={status?.every_days ?? DEFAULT_ALERT_DAYS} text={(days) => (days ? `${days}일` : "끄기")} onChange={changeAlertDays} />
          </div>
        </div>
      </section>
      <section className="setgroup">
        <h2 className="sg">복원</h2>
        <div className="day2">
          <button type="button" className="setrow" onClick={pickAndRestore}>
            <span className="sm2">
              <span className="t">백업 파일로 복원</span>
              <span className="s">지금 기록이 백업할 때 기록으로 바뀌어요. 바꾸기 전에 지금 기록을 한 번 더 백업해 둬요</span>
            </span>
            <span className="v">파일 고르기</span>
            {CHEV_R}
          </button>
        </div>
      </section>
      <MovePc onBackup={props.onBackup} />
    </>
  );
}

export function pickBackupFile(onFailed: (message: string) => void): Promise<string | null> {
  return pickPath(() => open({ multiple: false, directory: false, filters: [{ name: "보듬일지 백업", extensions: ["bdm"] }] }), onFailed);
}

export type RestoreMode = "first" | "replace" | "broken";

/** 백업 파일로 되살리기 (처음 화면 또는 설정 › 자료 백업 › 복원). 사이드바 없는 한 화면 */
export function Restore(props: {
  path: string;
  /** first: 처음 실행이라 지금 기록이 없음. broken: 지금 기록이 열리지 않음 */
  mode: RestoreMode;
  onBack: () => void;
  onRestored: (b: BackupInfo) => void;
}) {
  const [path, setPath] = useState(props.path);
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    setInfo(null);
    setErr(null);
    api
      .restoreInspect(path)
      .then(setInfo)
      .catch(() => setErr("보듬일지 백업 파일이 아니거나 망가진 파일이에요. 다른 파일을 골라 주세요."));
  }, [path]);

  const apply = () => {
    if (!info || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const d = new Date();
    const stamp = `${ymd(d.getTime()).replace(/-/g, "")}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    api
      .restoreApply(path, stamp)
      .then(props.onRestored)
      .catch(() => {
        busyRef.current = false;
        setBusy(false);
        setErr(`복원하지 못했어요. ${props.mode === "broken" ? "원래 있던 파일" : "지금 기록"}은 그대로예요. 다시 해 주세요.`);
      });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        apply();
      } else if (e.key === "Escape" && !busyRef.current) props.onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="rec">
      <header className="rec-top">
        <Wordmark />
        <span />
        <div className="right">
          <button type="button" onClick={props.onBack} disabled={busy}>
            닫기
          </button>
        </div>
      </header>
      <StepFrame
        dir="fwd"
        title="백업 파일로 되살려요"
        lead={
          props.mode === "first"
            ? "전에 쓰던 PC에서 만든 백업 파일만 있으면 돼요."
            : props.mode === "broken"
              ? "백업한 뒤에 쓴 기록은 돌아오지 않아요."
              : "지금 기록이 백업할 때 기록으로 바뀌어요."
        }
        onBack={busy ? undefined : props.onBack}
        next={{ label: busy ? "복원하는 중…" : "복원하기", keys: "Enter", disabled: !info || busy, onClick: apply }}
      >
        <div className="rcard">
          {BDM}
          <span className="sm2">
            <span className="t">{path.split(/[\\/]/).pop()}</span>
            <span className="s">
              {info
                ? `${info.place ? `${info.place} · ` : ""}${whenText(info.at)}에 만든 백업 · 상담 기록 ${info.records.toLocaleString()}건 · 학생 ${info.students.toLocaleString()}명`
                : err
                  ? ""
                  : "파일을 확인하는 중…"}
            </span>
          </span>
          <button
            type="button"
            className="lnk"
            disabled={busy}
            onClick={async () => {
              const p = await pickBackupFile(setErr);
              if (p) setPath(p);
            }}
          >
            다른 파일
          </button>
        </div>
        {err && (
          <p className="alert" role="alert">
            {err}
          </p>
        )}
        <p className="helper">
          {props.mode === "first"
            ? "복원하면 상담 기록·학생 명부·약품 현황·설정이 백업한 때 그대로 돌아와요."
            : props.mode === "broken"
              ? "열리지 않는 원래 파일은 지우지 않고 이 PC 데이터 폴더에 이름만 바꿔 남겨 둬요."
              : "지금 기록은 지우지 않고 이 PC 데이터 폴더에 ‘복원 전’ 백업으로 남겨 둬요."}
        </p>
      </StepFrame>
    </div>
  );
}
