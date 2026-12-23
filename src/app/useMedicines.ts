import { useCallback, useEffect, useState } from "react";
import { api, daysLeft, expiringSoon, ymd, type Medicine, type MedSettings } from "../api";
import { isMenuScreen, type Screen } from "./screens";

export type ExpirySummary = {
  /** 알림 기간 안에 들었거나 지난 약품 수 */
  near: number;
  /** 그중 이미 지난 약품 수 */
  expired: number;
  /** 알림 줄을 띄울지. 오늘 "나중에"를 눌렀으면 띄우지 않는다 */
  alert: boolean;
};

/** 유통기한 알림 (v0.5 FR-J02). 알림을 껐거나(0일) 설정을 아직 못 읽었으면 세지 않는다 */
export function summarizeExpiry(meds: Medicine[], settings: MedSettings | null, today: string): ExpirySummary {
  const days = settings?.expiry_days ?? 0;
  const near = days > 0 ? meds.filter((m) => expiringSoon(m, days, today)) : [];
  const expired = near.filter((m) => (daysLeft(m.expires_on, today) ?? 0) < 0);
  return { near: near.length, expired: expired.length, alert: near.length > 0 && settings?.snoozed_on !== today };
}

/** 약품 설정과 유통기한 알림, 약품 추가 창·목록 다시 읽기 신호 */
export function useMedicines(storageReady: boolean, screen: Screen) {
  const [settings, setSettings] = useState<MedSettings | null>(null);
  const [list, setList] = useState<Medicine[]>([]);
  const [adding, setAdding] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const today = ymd();

  const watching = storageReady && (isMenuScreen(screen) || screen.kind === "record");
  useEffect(() => {
    if (!watching) return;
    Promise.all([api.medSettings(), api.medicineList()])
      .then(([s, l]) => {
        setSettings(s);
        setList(l);
      })
      // 읽지 못하면 알림만 안 뜬다. 약품 현황은 스스로 오류를 보여 준다
      .catch(() => undefined);
  }, [watching, screen.kind, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);
  /** 나중에: 그날 하루 숨긴다. 저장이 안 되면 다음에 다시 뜬다 */
  const snooze = useCallback(() => {
    setSettings((s) => s && { ...s, snoozed_on: today });
    void api.medExpirySnooze(today).catch(() => undefined);
  }, [today]);

  return { settings, setSettings, setList, adding, setAdding, reloadKey, reload, snooze, expiry: summarizeExpiry(list, settings, today) };
}
