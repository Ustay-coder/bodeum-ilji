import { useCallback, useEffect, useState } from "react";
import { api, type AutoBackupStatus } from "../../api";
import type { ShowToast } from "../../components/Ui";
import { whenText, ymd } from "../../time";
import { PlaceDialog } from "./BackupDialog";
import { DaysChoice } from "./DaysChoice";

/** 자동 백업 (유료화 계획 2단계). 켜고 끄고 주기를 바꾼다. 때맞춰 저장하는 것은 app/useAutoBackup.ts */

const EVERY = [1, 3, 7] as const;
const DEFAULT_DAYS = 1;
const everyText = (days: number) => (days === 1 ? "매일" : `${days}일마다`);

function stateLine(s: AutoBackupStatus) {
  const last = s.last_at === null ? "아직 저장하지 않았어요" : `마지막 저장 ${whenText(s.last_at)}`;
  if (!s.connected) return `${last} · 지금은 저장할 곳이 보이지 않아요. 연결하면 저장해요`;
  if (s.failed) return `${last} · 지난번에 저장하지 못했어요. 남은 공간을 확인해 주세요`;
  return `${last} · 최근 10개만 남겨요`;
}

/** 저장할 곳과 주기를 고르고 켠 뒤 첫 백업까지 한다 */
function TurnOnDialog(props: { days: number; onClose: () => void; onDone: () => void }) {
  const [days, setDays] = useState(props.days);
  return (
    <PlaceDialog
      title="자동 백업 켜기"
      label="켜고 백업하기"
      busyLabel="백업하는 중…"
      run={async (place) => {
        await api.autoBackupOn(place.dir, place.name, days);
        await api.autoBackupRun(ymd(Date.now()));
        props.onDone();
      }}
      onClose={props.onClose}
    >
      <span className="sl">얼마나 자주 저장할까요?</span>
      <DaysChoice label="자동 백업 주기" days={EVERY} value={days} text={everyText} onChange={setDays} />
      <p className="bknote">
        고른 곳에 ‘보듬일지 자동 백업’ 폴더를 만들고, 자동 백업은 최근 10개만 남겨요. 직접 만든 백업은 지우지 않아요.
        <br />
        백업 파일에는 학생 기록이 그대로 들어 있어요. 외장하드나 USB는 잠글 수 있는 곳에 보관해 주세요.
      </p>
    </PlaceDialog>
  );
}

/** `onChanged`는 최근 백업이 바뀌었을 수 있을 때 부른다. `last`가 바뀌면 상태를 다시 읽는다 */
export function AutoBackupSection(props: { last: number | null; onChanged: () => void; toast: ShowToast }) {
  const { onChanged, toast } = props;
  const [status, setStatus] = useState<AutoBackupStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);

  const reload = useCallback(
    () =>
      api
        .autoBackupStatus()
        .then(setStatus)
        .catch(() => setError("자동 백업 상태를 읽지 못했어요.")),
    [],
  );
  useEffect(() => void reload(), [reload, props.last]);

  /** 바꾼 뒤 상태를 다시 읽고 알린다 */
  const change = (saving: Promise<void>, title: string) => {
    setError(null);
    saving
      .then(() => {
        void reload();
        onChanged();
        toast({ title, ms: 2500 });
      })
      .catch(() => setError("바꾸지 못했어요. 다시 해 주세요."));
  };

  return (
    <section className="setgroup">
      <h2 className="sg">자동 백업</h2>
      <div className="day2">
        <div className="setrow static">
          <span className="sm2">
            <span className="t">{status ? `${status.place}에 저장해요` : "꺼져 있어요"}</span>
            <span className="s">{error ?? (status ? stateLine(status) : "한 번 켜 두면 고른 곳에 정한 날마다 저절로 저장해요")}</span>
          </span>
          {status && (
            <button type="button" className="lnk mute" onClick={() => change(api.autoBackupOff(), "자동 백업을 껐어요")}>
              끄기
            </button>
          )}
          <button type="button" className="lnk" onClick={() => setChoosing(true)}>
            {status ? "저장할 곳 바꾸기" : "자동 백업 켜기"}
          </button>
        </div>
        {status && (
          <div className="setrow static">
            <span className="sm2">
              <span className="t">저장 주기</span>
              <span className="s">앱이 켜져 있을 때 저장해요</span>
            </span>
            <DaysChoice
              label="저장 주기"
              days={EVERY}
              value={status.every_days}
              text={everyText}
              onChange={(d) => change(api.autoBackupEverySet(d), `${everyText(d)} 저장할게요`)}
            />
          </div>
        )}
      </div>
      {choosing && (
        <TurnOnDialog
          days={status?.every_days ?? DEFAULT_DAYS}
          onClose={() => {
            // 켜는 데는 성공하고 첫 백업만 실패했을 수 있다
            setChoosing(false);
            void reload();
          }}
          onDone={() => {
            setChoosing(false);
            void reload();
            onChanged();
            toast({ title: "자동 백업을 켰어요", ms: 2500 });
          }}
        />
      )}
    </section>
  );
}
