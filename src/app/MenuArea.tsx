import { useLayoutEffect, type ReactNode } from "react";
import { Shell } from "../components/Shell";
import { BackupBanner } from "../screens/Backup";
import { ExpiryBanner } from "../screens/medicines/ExpiryBanner";
import { TransportAddButton } from "../screens/Transports";
import { MedAddButton } from "./MedAddButton";
import { MenuPage } from "./MenuPages";
import { backTarget, type MenuScreen } from "./screens";
import type { AppModel, ScreenProps } from "./useApp";

/** 일지 목록 위 알림 줄: 백업, 유통기한 */
function AlertBanners({ app }: { app: AppModel }) {
  const { backup, medicines } = app;
  const { settings, expiry } = medicines;
  return (
    <>
      {backup.status?.due && <BackupBanner status={backup.status} onBackup={() => backup.setDialogOpen(true)} onLater={backup.snooze} />}
      {expiry.alert && settings && (
        <ExpiryBanner
          count={expiry.near}
          expired={expiry.expired}
          days={settings.expiry_days}
          onOpen={() => {
            app.logs.setOpen(null);
            app.go({ kind: "medicines", soonOnly: true });
          }}
          onLater={medicines.snooze}
        />
      )}
    </>
  );
}

/** 새 상담 버튼은 일지 목록과 학생 이력에만 (12-19 김지안). Ctrl+N은 어디서나 된다 */
function newButton(app: AppModel, screen: MenuScreen): { onNew?: () => void; newLabel?: string } {
  if (screen.kind === "history") return { onNew: () => app.newRecordFor(screen.studentId), newLabel: "이 학생 새 상담" };
  return screen.kind === "logs" ? { onNew: () => app.newRecord() } : {};
}

/** 새 상담 버튼 자리에 두는, 그 화면의 추가 버튼 */
function addButton(app: AppModel, screen: MenuScreen): ReactNode {
  if (screen.kind === "transports") return <TransportAddButton onClick={() => app.go({ kind: "transportNew" })} />;
  if (screen.kind === "medicines")
    return <MedAddButton onOne={() => app.medicines.setAdding(true)} onImport={() => app.go({ kind: "medimport" })} />;
  return undefined;
}

/** 메뉴로 가는 화면: 윗줄(돌아가기, 추가 버튼)과 알림 줄, 본문 */
export function MenuArea({ app, status, screen }: ScreenProps<MenuScreen>) {
  const back = backTarget(screen);
  // 창 전체가 스크롤되므로, 앞 화면에서 내려간 만큼 새 화면이 가운데부터 보이지 않게 맨 위로 올린다
  useLayoutEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [screen.kind]);
  return (
    <Shell
      {...newButton(app, screen)}
      action={addButton(app, screen)}
      banner={screen.kind === "logs" ? <AlertBanners app={app} /> : undefined}
      back={back ? { label: back.label, onClick: () => app.go({ kind: back.to }) } : undefined}
    >
      <MenuPage app={app} status={status} screen={screen} />
    </Shell>
  );
}
