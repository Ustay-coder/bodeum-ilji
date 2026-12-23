import { AskDialog } from "../components/Ui";
import { Toast } from "../components/Toast";
import { UpdateDialog } from "../components/UpdateDialog";
import { BackupDialog } from "../screens/backup/BackupDialog";
import { Ready } from "../screens/onboarding/Ready";
import { backupDoneToast } from "./messages";
import type { AppModel } from "./useApp";

/** 어느 화면에서든 위에 뜨는 것: 나가기 물음, 백업 창, 업데이트 창, 준비 완료 막, 알림 */
export function Overlays({ app }: { app: AppModel }) {
  const { leave, backup, update, ready, toast } = app;
  return (
    <>
      {leave.question && (
        <AskDialog
          title={leave.question.title}
          sub={leave.question.sub}
          keep={{ label: "계속 쓰기", onClick: leave.stay }}
          drop={{ label: "나가기", onClick: leave.question.onGo }}
          onDismiss={leave.stay}
        />
      )}
      {backup.dialogOpen && (
        <BackupDialog
          onClose={() => backup.setDialogOpen(false)}
          onDone={(info) => {
            backup.setDialogOpen(false);
            backup.reload();
            app.showToast(backupDoneToast(info));
          }}
        />
      )}
      {update && <UpdateDialog info={update} onClose={app.closeUpdate} />}
      {ready && <Ready count={ready.count} names={ready.names} onDone={app.closeReady} />}
      {toast && <Toast key={toast.seq} toast={toast} onClose={app.closeToast} />}
    </>
  );
}
