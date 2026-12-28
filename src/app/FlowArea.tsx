// 단계 화면과 메뉴 없는 화면. 끝내거나 닫을 때 어디로 가고 무엇을 알릴지를 정한다.
import { api } from "../api";
import { pickBackupFile, Restore } from "../screens/Backup";
import { Import, type Registered } from "../screens/Import";
import { initialLogsView } from "../screens/logs/view";
import { MedImport } from "../screens/MedImport";
import { PrintPreview } from "../screens/Print";
import { RecImport } from "../screens/RecImport";
import { TransportFlow } from "../screens/TransportFlow";
import { Start } from "../screens/onboarding/Start";
import { Eyebrow } from "../screens/record/Eyebrow";
import { RecordFlow } from "../screens/record/Record";
import { RecordEdit } from "../screens/record/RecordEdit";
import { addDays, startOfDay } from "../time";
import {
  firstRosterToast,
  medicinesImportedToast,
  recordEditedToast,
  recordSavedToast,
  recordsImportedToast,
  restoredToast,
  ROSTER_SKIPPED,
  rosterToast,
  transportSavedToast,
} from "./messages";
import type { FlowScreen, ScreenOf } from "./screens";
import type { AppModel, ScreenProps } from "./useApp";

type FlowProps<K extends FlowScreen["kind"]> = { app: AppModel; screen: ScreenOf<K> };

function StartFlow({ app }: { app: AppModel }) {
  const restore = async () => {
    const path = await pickBackupFile((title) => app.showToast({ title, ms: 4000 }));
    if (path) app.go({ kind: "restore", path, mode: "first" });
  };
  return <Start onStart={() => app.go({ kind: "import", first: true })} onRestore={restore} />;
}

function RestoreFlow({ app, screen }: FlowProps<"restore">) {
  return (
    <Restore
      path={screen.path}
      mode={screen.mode}
      onBack={() => app.go(screen.mode === "replace" ? { kind: "backup" } : { kind: "start" })}
      onRestored={(info) => {
        app.markRestored();
        // 되살린 기록에는 없을 수 있는, 보던 조건과 열어 둔 기록을 비운다
        app.logs.setView(initialLogsView);
        app.logs.setOpen(null);
        app.history.setOpen(null);
        app.backup.reload();
        app.showToast(restoredToast(info));
        app.go({ kind: "logs" });
      }}
    />
  );
}

function ImportFlow({ app, screen }: FlowProps<"import">) {
  const registered = (r: Registered) => {
    if (screen.first) return app.finishOnboarding(firstRosterToast(r), { count: r.count, names: r.names });
    app.showToast(rosterToast(r));
    app.go({ kind: "students", year: r.year });
  };
  const skip = () => {
    // 저장이 안 되면 다음에 켤 때 시작 화면이 한 번 더 나올 뿐이다
    void api.onboardingDone().catch(() => undefined);
    app.finishOnboarding(ROSTER_SKIPPED);
  };
  return (
    <Import
      first={screen.first}
      onBack={() => app.go({ kind: "start" })}
      onRegistered={registered}
      onSkip={skip}
      onClose={() => app.go(screen.first ? { kind: "record", n: 0 } : { kind: "students" })}
    />
  );
}

function NewRecordFlow({ app, status, screen }: ScreenProps<ScreenOf<"record">>) {
  return (
    <RecordFlow
      key={screen.n}
      intro={screen.intro}
      initialStudents={screen.students}
      onSaved={(saved) => {
        if (!status.has_records) app.refreshStatus();
        app.logs.setOpen(null);
        // 저장하면 일지 목록 오늘로 (12-19 김지안). 보던 필터는 그대로 두되 기간만 오늘
        app.logs.setView((v) => ({ ...v, period: "today" }));
        app.showToast(recordSavedToast(saved));
        app.openSavedLogs(saved.recordIds);
      }}
      onStep={app.sidebar.onRecordStep}
      eyebrow={
        <Eyebrow
          schoolName={status.school_name}
          todosLeft={app.todos.left}
          onTodos={() => app.leave.navigate("todos")}
        />
      }
      onImportRecords={status.has_records ? undefined : () => app.go({ kind: "recimport", back: "record" })}
    />
  );
}

function RecordImportFlow({ app, screen }: FlowProps<"recimport">) {
  return (
    <RecImport
      onClose={() => app.go(screen.back === "record" ? { kind: "record", n: 0 } : { kind: screen.back })}
      onDone={(r) => {
        app.refreshStatus();
        // 가져온 기간으로 일지 목록을 연다
        app.logs.setView({ ...initialLogsView(), period: "range", custom: { from: startOfDay(r.from), to: addDays(r.to, 1) } });
        app.showToast(recordsImportedToast(r));
        app.go({ kind: "logs" });
      }}
    />
  );
}

function EditFlow({ app, screen }: FlowProps<"edit">) {
  const { back } = screen;
  return (
    <RecordEdit
      id={screen.id}
      onClose={() => app.go(back)}
      onSaved={(record, changed) => {
        const place = back.kind === "logs" ? app.logs : app.history;
        place.setOpen({ id: record.id, changed });
        app.go(back);
        app.showToast(recordEditedToast(changed));
      }}
    />
  );
}

function NewTransportFlow({ app }: { app: AppModel }) {
  return (
    <TransportFlow
      onClose={() => app.go({ kind: "transports" })}
      onSaved={(t) => {
        app.go({ kind: "transports", landed: t.id });
        app.showToast(transportSavedToast(t));
      }}
    />
  );
}

function MedicineImportFlow({ app }: { app: AppModel }) {
  return (
    <MedImport
      onClose={() => app.go({ kind: "medicines" })}
      onDone={(result) => {
        app.medicines.reload();
        app.showToast(medicinesImportedToast(result));
        app.go({ kind: "medicines", imported: result });
      }}
    />
  );
}

export function FlowArea({ app, status, screen }: ScreenProps<FlowScreen>) {
  switch (screen.kind) {
    case "start":
      return <StartFlow app={app} />;
    case "restore":
      return <RestoreFlow app={app} screen={screen} />;
    case "import":
      return <ImportFlow app={app} screen={screen} />;
    case "record":
      return <NewRecordFlow app={app} status={status} screen={screen} />;
    case "recimport":
      return <RecordImportFlow app={app} screen={screen} />;
    case "edit":
      return <EditFlow app={app} screen={screen} />;
    case "transportNew":
      return <NewTransportFlow app={app} />;
    case "medimport":
      return <MedicineImportFlow app={app} />;
    case "print":
      return <PrintPreview job={screen.job} schoolName={status.school_name} onClose={() => app.go({ kind: "logs" })} />;
  }
}
