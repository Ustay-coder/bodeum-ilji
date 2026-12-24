// 메뉴로 가는 화면의 본문. 화면마다 필요한 앱 상태와 옮겨 갈 곳을 이어 준다.
import { DRUG_SITE_LABEL } from "../api";
import { BackupSettings, backupLine } from "../screens/Backup";
import { History } from "../screens/History";
import { Logs } from "../screens/Logs";
import { Lookups } from "../screens/Lookups";
import { Medicines } from "../screens/Medicines";
import { ImportBatches } from "../screens/RecImport";
import { ApprovalSettings, Settings } from "../screens/Settings";
import { Stats } from "../screens/Stats";
import { Students } from "../screens/Students";
import { Help } from "../screens/Support";
import { Todos } from "../screens/Todos";
import { Transports } from "../screens/Transports";
import { Trash } from "../screens/Trash";
import type { HistoryScreen, MenuScreen, ScreenOf } from "./screens";
import type { AppModel, ScreenProps } from "./useApp";

/** 설정을 읽기 전에 약품 현황을 그릴 때 쓰는 값 (앱의 처음 설정과 같다) */
const DEFAULT_EXPIRY_DAYS = 30;
const DEFAULT_DRUG_SITE = "druginfo";

function openHistory(app: AppModel, studentId: number, from: HistoryScreen["from"]) {
  app.history.setOpen(null);
  app.go({ kind: "history", studentId, from });
}

function LogsPage({ app, status }: Omit<ScreenProps<MenuScreen>, "screen">) {
  const { go, logs } = app;
  return (
    <Logs
      view={logs.view}
      setView={logs.setView}
      highlight={app.highlight}
      open={logs.open}
      setOpen={logs.setOpen}
      toast={app.showToast}
      onEdit={(id) => go({ kind: "edit", id, back: { kind: "logs" } })}
      onHistory={(studentId) => {
        logs.setOpen(null);
        openHistory(app, studentId, "logs");
      }}
      onPrint={(job) => go({ kind: "print", job })}
      noRecords={!status.has_records}
      onNew={() => app.newRecord()}
      onImportRecords={() => go({ kind: "recimport", back: "logs" })}
    />
  );
}

function StudentsPage({ app, screen }: { app: AppModel; screen: ScreenOf<"students"> }) {
  return (
    <Students
      key={screen.year ?? 0}
      initialYear={screen.year}
      toast={app.showToast}
      onImport={() => app.go({ kind: "import", first: false })}
      onHistory={(studentId) => openHistory(app, studentId, "students")}
    />
  );
}

function HistoryPage({ app, screen }: { app: AppModel; screen: HistoryScreen }) {
  return (
    <History
      key={screen.studentId}
      studentId={screen.studentId}
      open={app.history.open}
      setOpen={app.history.setOpen}
      toast={app.showToast}
      onEdit={(id) => app.go({ kind: "edit", id, back: screen })}
    />
  );
}

function MedicinesPage({ app, screen }: { app: AppModel; screen: ScreenOf<"medicines"> }) {
  const { settings, setList, adding, setAdding, reloadKey } = app.medicines;
  return (
    <Medicines
      key={screen.soonOnly ? "soon" : "all"}
      toast={app.showToast}
      reload={reloadKey}
      adding={adding}
      onAddingDone={() => setAdding(false)}
      onListed={setList}
      imported={screen.imported}
      expiryDays={settings?.expiry_days ?? DEFAULT_EXPIRY_DAYS}
      siteName={DRUG_SITE_LABEL[settings?.drug_site ?? DEFAULT_DRUG_SITE]}
      soonOnly={screen.soonOnly}
    />
  );
}

function BackupPage({ app }: { app: AppModel }) {
  const { status, reload, setDialogOpen } = app.backup;
  return (
    <BackupSettings
      status={status}
      onBackup={() => setDialogOpen(true)}
      onRestore={(path) => app.go({ kind: "restore", path, mode: "replace" })}
      onChanged={reload}
      toast={app.showToast}
    />
  );
}

function SettingsPage({ app, status }: Omit<ScreenProps<MenuScreen>, "screen">) {
  const { go } = app;
  return (
    <Settings
      version={status.version}
      schoolName={status.school_name}
      onSchoolName={app.setSchoolName}
      onTrash={() => go({ kind: "trash" })}
      onLookups={(tab) => go({ kind: "lookups", tab })}
      onApproval={() => go({ kind: "approval" })}
      onBackup={() => go({ kind: "backup" })}
      onHelp={() => go({ kind: "help" })}
      onImportRecords={(mayHaveBatches) => go(mayHaveBatches ? { kind: "imports" } : { kind: "recimport", back: "settings" })}
      onMedChanged={app.medicines.setSettings}
      backupLine={backupLine(app.backup.status)}
      toast={app.showToast}
    />
  );
}

export function MenuPage({ app, status, screen }: ScreenProps<MenuScreen>) {
  const { go, showToast } = app;
  switch (screen.kind) {
    case "todos":
      return <Todos todos={app.todos} />;
    case "logs":
      return <LogsPage app={app} status={status} />;
    case "students":
      return <StudentsPage app={app} screen={screen} />;
    case "history":
      return <HistoryPage app={app} screen={screen} />;
    case "medicines":
      return <MedicinesPage app={app} screen={screen} />;
    case "transports":
      return <Transports toast={showToast} landed={screen.landed} />;
    case "stats":
      return <Stats toast={showToast} />;
    case "trash":
      return <Trash toast={showToast} />;
    case "lookups":
      return <Lookups tab={screen.tab} onTab={(tab) => go({ kind: "lookups", tab })} toast={showToast} />;
    case "approval":
      return <ApprovalSettings toast={showToast} onDone={() => go({ kind: "settings" })} />;
    case "help":
      return <Help version={status.version} />;
    case "imports":
      return <ImportBatches toast={showToast} onChanged={app.refreshStatus} onImport={() => go({ kind: "recimport", back: "imports" })} />;
    case "backup":
      return <BackupPage app={app} />;
    case "settings":
      return <SettingsPage app={app} status={status} />;
  }
}
