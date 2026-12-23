import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  api,
  daysLeft,
  DRUG_SITE_LABEL,
  expiringSoon,
  ymd,
  type AppStatus,
  type BackupStatus,
  type LookupKind,
  type Medicine,
  type MedSettings,
  type Student,
  type UpdateInfo,
} from "./api";
import { Kbd } from "./components/Brand";
import { Shell, type Page } from "./components/Shell";
import { Sidebar, type NavPage } from "./components/Sidebar";
import { AskDialog, type ToastMsg } from "./components/Ui";
import { LeaveContext, type Leave, type LeaveAsk } from "./components/leave";
import { UpdateDialog } from "./components/UpdateDialog";
import { BackupBanner, BackupDialog, BackupSettings, Restore, backupLine, infoLine, pickBackupFile, type RestoreMode } from "./screens/Backup";
import { History } from "./screens/History";
import { ImportBatches, RecImport } from "./screens/RecImport";
import { Import } from "./screens/Import";
import { Logs, initialLogsView, type LogsView } from "./screens/Logs";
import { Lookups } from "./screens/Lookups";
import { ExpiryBanner, MedAddMenu, Medicines } from "./screens/Medicines";
import { Stats } from "./screens/Stats";
import { TransportAddButton, Transports } from "./screens/Transports";
import { TransportFlow } from "./screens/TransportFlow";
import { MedImport } from "./screens/MedImport";
import { PrintPreview, type PrintJob } from "./screens/Print";
import { OpenErrorScreen } from "./screens/OpenErrorScreen";
import { RecordFlow, STEP_LABELS } from "./screens/record/Record";
import { RecordEdit } from "./screens/record/RecordEdit";
import { ApprovalSettings, Settings } from "./screens/Settings";
import { Help } from "./screens/Support";
import { Students } from "./screens/Students";
import { Trash } from "./screens/Trash";
import { reducedMotion } from "./screens/onboarding/motion";
import { Start } from "./screens/onboarding/Start";
import { Ready } from "./screens/onboarding/Ready";
import { addDays, startOfDay } from "./time";

/** 기록 열기 패널: 고친 직후면 바뀐 칸을 강조 */
type Open = { id: number; changed?: string[] } | null;
/** 기록 고치기를 닫으면 돌아갈 곳 */
type Back = { kind: "logs" } | { kind: "history"; studentId: number; from: "logs" | "students" };
type Screen =
  | { kind: "loading" }
  | { kind: "start" }
  | { kind: "import"; first: boolean }
  | { kind: "record"; n: number; students?: Student[]; intro?: boolean }
  | { kind: "edit"; id: number; back: Back }
  | { kind: "history"; studentId: number; from: "logs" | "students" }
  | { kind: "trash" }
  | { kind: "lookups"; tab: LookupKind }
  | { kind: "approval" }
  | { kind: "backup" }
  | { kind: "imports" }
  | { kind: "recimport"; back: "settings" | "imports" | "record" | "logs" }
  | { kind: "help" }
  | { kind: "restore"; path: string; mode: RestoreMode }
  | { kind: "print"; job: PrintJob }
  | { kind: "medimport" }
  | { kind: "transportNew" }
  | { kind: Page };

const SHELL = new Set(["logs", "students", "medicines", "transports", "stats", "settings", "trash", "lookups", "approval", "backup", "imports", "help", "history"]);

/** 사이드바가 저절로 접히는 단계 화면 (12-23 김지안). 상담 기록은 학생을 고른 뒤(②)부터 */
const WIZARD = new Set(["import", "edit", "recimport", "medimport", "transportNew"]);
const FOLD = "bodeum.sideFold";

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

function App() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  // 명부를 가져온 뒤 학생 명부를 그 학년도로 연다. 다른 화면으로 가면 잊는다
  const [rosterYear, setRosterYear] = useState<number | null>(null);
  useEffect(() => {
    if (screen.kind !== "students") setRosterYear(null);
  }, [screen.kind]);
  const [failed, setFailed] = useState(false);
  const [toast, setToastState] = useState<(ToastMsg & { seq: number }) | null>(null);
  const [highlight, setHighlight] = useState<number[]>([]);
  const [logsView, setLogsView] = useState<LogsView>(initialLogsView);
  const [logsOpen, setLogsOpen] = useState<Open>(null);
  const [histOpen, setHistOpen] = useState<Open>(null);
  const [medMenu, setMedMenu] = useState(false);
  const [medAdding, setMedAdding] = useState(false);
  const [medReload, setMedReload] = useState(0);
  // 엑셀로 가져온 뒤 약품 현황을 처음 그릴 때 가져온 줄을 빛낸다. 다른 화면으로 가면 잊는다
  const [medImported, setMedImported] = useState<{ created: number; updated: number } | null>(null);
  useEffect(() => {
    if (screen.kind !== "medicines") setMedImported(null);
  }, [screen.kind]);
  // 유통기한 알림 (v0.5 FR-J02): 설정과, 알림 기간 안에 든(지난) 약품 수. 알림 줄에서 들어오면 그 약품만 본다
  const [medSet, setMedSet] = useState<MedSettings | null>(null);
  const [meds, setMeds] = useState<Medicine[]>([]);
  const [medSoon, setMedSoon] = useState(false);
  // 후송 기록 단계 화면에서 막 저장한 기록. 목록을 처음 그릴 때 그 줄을 빛낸다
  const [trLanded, setTrLanded] = useState<number | null>(null);
  useEffect(() => {
    if (screen.kind !== "medicines") setMedSoon(false);
    if (screen.kind !== "transports") setTrLanded(null);
  }, [screen.kind]);
  const [bk, setBk] = useState<BackupStatus | null>(null);
  const [bkDlg, setBkDlg] = useState(false);
  const [upd, setUpd] = useState<UpdateInfo | null>(null);
  // 온보딩 04 준비 완료 막 (색종이). 명부를 올렸으면 등록한 학생 수와 이름 몇 개
  const [ready, setReady] = useState<{ count: number; names: string[] } | null>(null);
  // 상담 기록이 몇 번째 단계인지 (n은 어느 상담인지)
  const [rec, setRec] = useState({ n: 0, step: 0 });
  // 사이드바: 직접 접은 상태는 기억하고, 단계 화면 안에서 펼친 것은 그 화면에서만
  const [fold, setFold] = useState(() => localStorage.getItem(FOLD) === "1");
  const [wizOpen, setWizOpen] = useState(false);
  const leave = useRef<Leave | null>(null);
  const [leaveAsk, setLeaveAsk] = useState<(LeaveAsk & { onGo: () => void }) | null>(null);
  const seq = useRef(0);
  const toastLater = useRef(0);

  const showToast = useCallback((t: ToastMsg) => {
    window.clearTimeout(toastLater.current);
    seq.current += 1;
    setToastState({ ...t, seq: seq.current });
  }, []);
  /** 준비 완료 막이 걷히고 ①이 올라온 뒤 알림 (시안: 2초) */
  const finishOnboarding = useCallback(
    (t: ToastMsg, roster: { count: number; names: string[] } = { count: 0, names: [] }) => {
      setReady(roster);
      setScreen({ kind: "record", n: 0, intro: true });
      window.clearTimeout(toastLater.current);
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      toastLater.current = window.setTimeout(() => showToast(t), reduce ? 1200 : 2000);
    },
    [showToast],
  );
  const setLogsViewFn = useCallback((f: (v: LogsView) => LogsView) => setLogsView(f), []);

  useEffect(() => {
    api
      .appStatus()
      .then((s) => {
        setStatus(s);
        // 첫 실행이면 명부 가져오기부터, 아니면 바로 상담 기록 ① (FR-A03, 시안: 학교 이름 화면 없음)
        setScreen(s.initialized ? { kind: "record", n: 0 } : { kind: "start" });
      })
      .catch(() => setFailed(true));
  }, []);

  // 켤 때 한 번 새 버전을 확인한다 (인터넷이 안 되면 조용히 넘어간다)
  useEffect(() => {
    api
      .updateCheck()
      .then((u) => u && setUpd(u))
      .catch(() => undefined);
  }, []);

  const loadBackup = useCallback(() => {
    api.backupStatus().then(setBk).catch(() => undefined);
  }, []);
  // 백업 알림은 앱을 열 때와 화면을 옮길 때 다시 본다 (하루 넘게 켜 두는 PC도 있다)
  useEffect(() => {
    if (status?.storage_ready && SHELL.has(screen.kind)) loadBackup();
  }, [status?.storage_ready, screen.kind, loadBackup]);

  const loadMeds = useCallback(() => {
    Promise.all([api.medSettings(), api.medicineList()])
      .then(([m, l]) => {
        setMedSet(m);
        setMeds(l);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (status?.storage_ready && (SHELL.has(screen.kind) || screen.kind === "record")) loadMeds();
  }, [status?.storage_ready, screen.kind, loadMeds, medReload]);
  const today = ymd();
  const alertDays = medSet?.expiry_days ?? 0;
  const near = alertDays > 0 ? meds.filter((m) => expiringSoon(m, alertDays, today)) : [];
  const expired = near.filter((m) => (daysLeft(m.expires_on, today) ?? 0) < 0).length;
  const showExpiry = near.length > 0 && medSet?.snoozed_on !== today;

  // 기록 0건 여부 등 (기존 기록 가져오기 입구)
  const refreshStatus = useCallback(() => {
    api
      .appStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  const go = useCallback((s: Screen) => {
    setHighlight([]);
    setScreen(s);
  }, []);

  const newRecord = useCallback((students?: Student[]) => {
    seq.current += 1;
    setScreen({ kind: "record", n: seq.current, students });
  }, []);

  const newForStudent = useCallback(
    (studentId: number) => {
      api
        .studentsGet([studentId])
        .then((ss) => newRecord(ss.length ? ss : undefined))
        .catch(() => newRecord());
    },
    [newRecord],
  );

  // Ctrl+N 새 상담 (FR-G01), 학생 이력에서는 그 학생으로. Ctrl+Z 알림의 되돌리기. 상담 기록·고치기 중에는 무시
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.shiftKey) return;
      const k = e.key.toLowerCase();
      if (k === "n" && SHELL.has(screen.kind)) {
        e.preventDefault();
        if (screen.kind === "history") newForStudent(screen.studentId);
        else newRecord();
      } else if (k === "z" && toast?.action && !typing(e.target)) {
        e.preventDefault();
        toast.action.onClick();
        setToastState(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, toast, newRecord, newForStudent]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToastState(null), toast.ms);
    return () => window.clearTimeout(t);
  }, [toast]);

  const recStep = screen.kind !== "record" ? 0 : rec.n === screen.n ? rec.step : screen.students?.length ? 1 : 0;
  const wizard = WIZARD.has(screen.kind) || recStep > 0;
  const folded = wizard ? !wizOpen : fold;
  useEffect(() => {
    if (!wizard) setWizOpen(false);
  }, [wizard]);
  // 상담 기록 안에서 저절로 접히거나 펼쳐지면 위쪽 단계 표시가 툭 튀지 않고 미끄러져 간다
  const stage = useRef<HTMLDivElement>(null);
  const before = useRef({ folded, wizard, n: -1 });
  const recN = screen.kind === "record" ? screen.n : -1;
  useLayoutEffect(() => {
    const b = before.current;
    before.current = { folded, wizard, n: recN };
    if (recN < 0 || b.n !== recN || b.wizard === wizard || b.folded === folded || reducedMotion()) return;
    stage.current
      ?.querySelector(".rec-top")
      ?.animate([{ transform: `translateX(${folded ? 88 : -88}px)` }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.3,.7,.2,1)" });
  }, [folded, wizard, recN]);
  const onRecStep = useCallback((step: number) => setRec({ n: recN, step }), [recN]);

  if (failed) {
    return (
      <p className="alert" role="alert" style={{ margin: 24 }}>
        앱 내부 명령에 연결하지 못했습니다. 앱을 다시 실행해 주세요.
      </p>
    );
  }
  if (!status || screen.kind === "loading") return null;
  // 기록이 안 열리면 복원 말고는 다른 화면으로 가지 않는다. 새 버전 기록은 업데이트로 풀리므로 업데이트 창은 띄운다
  if (status.open_error && screen.kind !== "restore")
    return (
      <>
        <OpenErrorScreen
          error={status.open_error}
          version={status.version}
          onRestore={(path) => setScreen({ kind: "restore", path, mode: "broken" })}
        />
        {upd && <UpdateDialog info={upd} onClose={() => setUpd(null)} />}
      </>
    );

  const toHistory = (studentId: number, from: "logs" | "students") => {
    setHistOpen(null);
    go({ kind: "history", studentId, from });
  };
  const edit = (id: number, back: Back) => go({ kind: "edit", id, back });
  const current: NavPage = (() => {
    switch (screen.kind) {
      case "record":
        return "new";
      case "import":
        return "students";
      case "medimport":
        return "medicines";
      case "transportNew":
        return "transports";
      case "recimport":
        return screen.back === "record" ? "new" : screen.back === "logs" ? "logs" : "settings";
      case "edit":
        return screen.back.kind === "logs" ? "logs" : screen.back.from;
      case "history":
        return screen.from;
      case "logs":
      case "students":
      case "medicines":
      case "transports":
      case "stats":
        return screen.kind;
      default:
        return "settings";
    }
  })();
  const sidebar = SHELL.has(screen.kind) || screen.kind === "record" || (WIZARD.has(screen.kind) && !(screen.kind === "import" && screen.first));

  /** 메뉴와 로고로 옮겨 가기. 단계 화면이면 쓰던 내용을 저장하거나 물어본 뒤에 */
  const navigate = async (to: NavPage, force = false) => {
    const l = leave.current;
    if (!force) {
      const ask = l?.ask?.();
      if (ask) return setLeaveAsk({ ...ask, onGo: () => void navigate(to, true) });
    }
    setLeaveAsk(null);
    const out = await l?.out?.();
    // 기다리는 동안 이미 다른 화면으로 갔으면 그대로 둔다
    if (l && !leave.current) return;
    const move = () => {
      setLeaveAsk(null);
      setLogsOpen(null);
      if (to === "new") newRecord();
      else go({ kind: to });
    };
    if (out === "failed")
      return setLeaveAsk({ title: "임시 저장하지 못했어요", sub: "지금 나가면 쓴 내용이 지워져요.", onGo: move });
    if (out === "idle" && to === "new") return;
    if (out === "saved" && to !== "new") showToast({ title: "쓰던 상담을 임시 저장했어요", detail: "새 상담에서 이어 쓸 수 있어요", ms: 3500 });
    move();
  };

  const shellBody = () => {
    switch (screen.kind) {
      case "logs":
        return (
          <Logs
            view={logsView}
            setView={setLogsViewFn}
            highlight={highlight}
            open={logsOpen}
            setOpen={setLogsOpen}
            toast={showToast}
            onEdit={(id) => edit(id, { kind: "logs" })}
            onHistory={(sid) => {
              setLogsOpen(null);
              toHistory(sid, "logs");
            }}
            onPrint={(job) => go({ kind: "print", job })}
            noRecords={!status.has_records}
            onNew={() => newRecord()}
            onImportRecords={() => go({ kind: "recimport", back: "logs" })}
          />
        );
      case "students":
        return (
          <Students
            key={rosterYear ?? 0}
            initialYear={rosterYear ?? undefined}
            toast={showToast}
            onImport={() => go({ kind: "import", first: false })}
            onHistory={(sid) => toHistory(sid, "students")}
          />
        );
      case "history":
        return (
          <History
            key={screen.studentId}
            studentId={screen.studentId}
            open={histOpen}
            setOpen={setHistOpen}
            toast={showToast}
            onEdit={(id) => edit(id, { kind: "history", studentId: screen.studentId, from: screen.from })}
          />
        );
      case "medicines":
        return (
          <Medicines
            key={medSoon ? "soon" : "all"}
            toast={showToast}
            reload={medReload}
            adding={medAdding}
            onAddingDone={() => setMedAdding(false)}
            onListed={setMeds}
            imported={medImported}
            expiryDays={medSet?.expiry_days ?? 30}
            siteName={DRUG_SITE_LABEL[medSet?.drug_site ?? "druginfo"]}
            soonOnly={medSoon}
          />
        );
      case "transports":
        return <Transports toast={showToast} landed={trLanded} />;
      case "stats":
        return <Stats toast={showToast} />;
      case "trash":
        return <Trash toast={showToast} />;
      case "lookups":
        return <Lookups tab={screen.tab} onTab={(tab) => setScreen({ kind: "lookups", tab })} toast={showToast} />;
      case "approval":
        return <ApprovalSettings toast={showToast} onDone={() => go({ kind: "settings" })} />;
      case "help":
        return <Help version={status.version} />;
      case "imports":
        return <ImportBatches toast={showToast} onChanged={refreshStatus} onImport={() => go({ kind: "recimport", back: "imports" })} />;
      case "backup":
        return (
          <BackupSettings
            status={bk}
            onBackup={() => setBkDlg(true)}
            onRestore={(path) => go({ kind: "restore", path, mode: "replace" })}
            onChanged={loadBackup}
            toast={showToast}
          />
        );
      default:
        return (
          <Settings
            version={status.version}
            schoolName={status.school_name}
            onSchoolName={(name) => setStatus((s) => (s ? { ...s, school_name: name } : s))}
            onTrash={() => go({ kind: "trash" })}
            onLookups={(tab) => go({ kind: "lookups", tab })}
            onApproval={() => go({ kind: "approval" })}
            onBackup={() => go({ kind: "backup" })}
            onHelp={() => go({ kind: "help" })}
            onImportRecords={(has) => go(has ? { kind: "imports" } : { kind: "recimport", back: "settings" })}
            onMedChanged={setMedSet}
            backupLine={backupLine(bk)}
            toast={showToast}
          />
        );
    }
  };

  return (
    <LeaveContext value={leave}>
      <div className="frame">
        {sidebar && (
          <Sidebar
            current={current}
            folded={folded}
            onToggle={() => {
              if (wizard) return setWizOpen((o) => !o);
              localStorage.setItem(FOLD, fold ? "0" : "1");
              setFold(!fold);
            }}
            onGo={(p) => void navigate(p)}
            medBadge={near.length}
            intro={screen.kind === "record" && !!screen.intro && !!ready}
          />
        )}
        <div className="stage" ref={stage}>
          {screen.kind === "start" && (
            <Start
              onStart={() => setScreen({ kind: "import", first: true })}
              onRestore={async () => {
                const path = await pickBackupFile();
                if (path) setScreen({ kind: "restore", path, mode: "first" });
              }}
            />
          )}
          {screen.kind === "restore" && (
            <Restore
              path={screen.path}
              mode={screen.mode}
              onBack={() => setScreen(screen.mode === "replace" ? { kind: "backup" } : { kind: "start" })}
              onRestored={(b) => {
                // 기록이 안 열려서 온 경우, 상태를 다시 읽기 전에 오류 화면이 비치지 않게 먼저 비운다
                setStatus((s) => (s ? { ...s, open_error: null, storage_ready: true } : s));
                api
                  .appStatus()
                  .then((s) => setStatus(s))
                  .catch(() => undefined);
                setLogsView(initialLogsView);
                setLogsOpen(null);
                setHistOpen(null);
                loadBackup();
                showToast({ title: "백업 파일로 되살렸어요", detail: infoLine(b), ms: 5000 });
                setScreen({ kind: "logs" });
              }}
            />
          )}
          {screen.kind === "import" && (
            <Import
              first={screen.first}
              onBack={() => setScreen({ kind: "start" })}
              onRegistered={(r) => {
                const linked = r.linked > 0 ? `작년 기록과 이어진 학생 ${r.linked}명` : undefined;
                if (screen.first) {
                  finishOnboarding(
                    { title: `학생 ${r.count}명을 등록했어요`, detail: linked ?? "이제 첫 상담을 기록해 보세요", ms: 4500 },
                    { count: r.count, names: r.names },
                  );
                } else {
                  showToast({ title: `${r.year}학년도 학생 ${r.count}명을 등록했어요`, detail: linked ?? "학생 명부에서 확인할 수 있어요", ms: 5000 });
                  setRosterYear(r.year);
                  setScreen({ kind: "students" });
                }
              }}
              onSkip={() => {
                void api.onboardingDone().catch(() => undefined);
                finishOnboarding({ title: "준비가 끝났어요", detail: "학생은 상담할 때 이름을 써서 바로 추가할 수 있어요", ms: 4500 });
              }}
              onClose={() => setScreen(screen.first ? { kind: "record", n: 0 } : { kind: "students" })}
            />
          )}
          {/* 00 시작~03 등록은 한 공간: 뒤 빛이 화면을 넘어 이어지고 단계마다 자리를 옮긴다 (styles.css .aura) */}
          {(screen.kind === "start" || (screen.kind === "import" && screen.first)) && (
            <div className="aura" aria-hidden="true">
              <span />
              <span />
            </div>
          )}
          {screen.kind === "record" && (
            <RecordFlow
              key={screen.n}
              intro={screen.intro}
              initialStudents={screen.students}
              onSaved={(s) => {
                setHighlight(s.recordIds);
                if (!status.has_records) refreshStatus();
                setLogsOpen(null);
                // 저장하면 일지 목록 오늘로 (12-19 김지안). 보던 필터는 그대로 두되 기간만 오늘
                setLogsView((v) => ({ ...v, period: "today" }));
                const who = s.names.length > 1 ? `${s.names[0]} 외 ${s.names.length - 1}명` : s.names[0];
                showToast({
                  title: `${who} 학생 상담을 저장했어요`,
                  detail: (
                    <>
                      다음 상담은 <Kbd light>Ctrl+N</Kbd>
                    </>
                  ),
                  ms: 3000,
                  steps: STEP_LABELS.length,
                });
                setScreen({ kind: "logs" });
              }}
              onStep={onRecStep}
              schoolName={status.school_name}
              onImportRecords={status.has_records ? undefined : () => go({ kind: "recimport", back: "record" })}
            />
          )}
          {screen.kind === "recimport" && (
            <RecImport
              onClose={() => {
                const b = screen.back;
                go(b === "record" ? { kind: "record", n: 0 } : { kind: b });
              }}
              onDone={(r) => {
                refreshStatus();
                // 가져온 기간으로 일지 목록을 연다
                setLogsView(() => ({ ...initialLogsView(), period: "range", custom: { from: startOfDay(r.from), to: addDays(r.to, 1) } }));
                showToast({
                  title: `상담 기록 ${r.records.toLocaleString()}건을 가져왔어요`,
                  detail: r.students ? `새 학생 ${r.students}명도 함께 넣었어요` : "설정 › 기존 기록 가져오기에서 되돌릴 수 있어요",
                  ms: 5000,
                });
                setScreen({ kind: "logs" });
              }}
            />
          )}
          {screen.kind === "edit" && (
            <RecordEdit
              id={screen.id}
              onClose={() => {
                const b = screen.back;
                go(b.kind === "logs" ? { kind: "logs" } : { kind: "history", studentId: b.studentId, from: b.from });
              }}
              onSaved={(r, changed) => {
                const b = screen.back;
                const open = { id: r.id, changed };
                if (b.kind === "logs") {
                  setLogsOpen(open);
                  go({ kind: "logs" });
                } else {
                  setHistOpen(open);
                  go({ kind: "history", studentId: b.studentId, from: b.from });
                }
                showToast({ title: changed.length ? "기록을 고쳤어요" : "바뀐 내용이 없어요", ms: 2500 });
              }}
            />
          )}
          {screen.kind === "transportNew" && (
            <TransportFlow
              onClose={() => go({ kind: "transports" })}
              onSaved={(t) => {
                go({ kind: "transports" });
                setTrLanded(t.id);
                showToast({ title: "후송 기록을 저장했어요", detail: t.result.trim() ? t.student_name : `${t.student_name} · 결과는 다녀온 뒤 줄을 눌러 적어요`, ms: 4000 });
              }}
            />
          )}
          {screen.kind === "medimport" && (
            <MedImport
              onClose={() => setScreen({ kind: "medicines" })}
              onDone={(r) => {
                setMedReload((k) => k + 1);
                setMedImported(r);
                showToast({
                  title: `약품 ${r.created + r.updated}가지를 가져왔어요`,
                  detail: r.updated ? `새 약품 ${r.created} · 수량을 바꾼 약품 ${r.updated}` : undefined,
                  ms: 4000,
                });
                setScreen({ kind: "medicines" });
              }}
            />
          )}
          {screen.kind === "print" && (
            <PrintPreview job={screen.job} schoolName={status.school_name} onClose={() => go({ kind: "logs" })} />
          )}
          {SHELL.has(screen.kind) && (
            <Shell
              // 새 상담 버튼은 일지 목록과 학생 이력에만 (12-19 김지안). Ctrl+N은 어디서나 된다
              onNew={
                screen.kind === "history"
                  ? () => newForStudent(screen.studentId)
                  : screen.kind === "logs"
                    ? () => newRecord()
                    : undefined
              }
              newLabel={screen.kind === "history" ? "이 학생 새 상담" : undefined}
              action={
                screen.kind === "transports" ? (
                  <TransportAddButton onClick={() => go({ kind: "transportNew" })} />
                ) : screen.kind === "medicines" ? (
                  <span className="addw">
                    <button
                      type="button"
                      className="bnew"
                      aria-haspopup="menu"
                      aria-expanded={medMenu}
                      onClick={() => setMedMenu((o) => !o)}
                    >
                      <span className="plus" aria-hidden="true">
                        +
                      </span>
                      약품 추가
                      <span className="chv" aria-hidden="true">
                        ▾
                      </span>
                    </button>
                    {medMenu && (
                      <MedAddMenu
                        onClose={() => setMedMenu(false)}
                        onOne={() => {
                          setMedMenu(false);
                          setMedAdding(true);
                        }}
                        onImport={() => {
                          setMedMenu(false);
                          setScreen({ kind: "medimport" });
                        }}
                      />
                    )}
                  </span>
                ) : undefined
              }
              banner={
                screen.kind === "logs" && (bk?.due || showExpiry) ? (
                  <>
                    {bk?.due && (
                      <BackupBanner
                        status={bk}
                        onBackup={() => setBkDlg(true)}
                        onLater={() => {
                          setBk({ ...bk, due: false });
                          void api.backupSnooze().catch(() => undefined);
                        }}
                      />
                    )}
                    {showExpiry && medSet && (
                      <ExpiryBanner
                        count={near.length}
                        expired={expired}
                        days={medSet.expiry_days}
                        onOpen={() => {
                          setLogsOpen(null);
                          setMedSoon(true);
                          go({ kind: "medicines" });
                        }}
                        onLater={() => {
                          setMedSet({ ...medSet, snoozed_on: today });
                          void api.medExpirySnooze(today).catch(() => undefined);
                        }}
                      />
                    )}
                  </>
                ) : undefined
              }
              back={
                screen.kind === "history"
                  ? { label: screen.from === "students" ? "학생 명부" : "일지 목록", onClick: () => go({ kind: screen.from }) }
                  : screen.kind === "trash" || screen.kind === "lookups" || screen.kind === "approval" || screen.kind === "backup" || screen.kind === "imports" || screen.kind === "help"
                    ? { label: "설정", onClick: () => go({ kind: "settings" }) }
                    : undefined
              }
            >
              {shellBody()}
            </Shell>
          )}
        </div>
      </div>
      {leaveAsk && (
        <AskDialog
          title={leaveAsk.title}
          sub={leaveAsk.sub}
          keep={{ label: "계속 쓰기", onClick: () => setLeaveAsk(null) }}
          drop={{ label: "나가기", onClick: leaveAsk.onGo }}
          onDismiss={() => setLeaveAsk(null)}
        />
      )}
      {bkDlg && (
        <BackupDialog
          onClose={() => setBkDlg(false)}
          onDone={(b) => {
            setBkDlg(false);
            loadBackup();
            showToast({ title: `${b.place}에 백업했어요`, detail: infoLine(b), ms: 4000 });
          }}
        />
      )}
      {upd && <UpdateDialog info={upd} onClose={() => setUpd(null)} />}
      {ready && <Ready count={ready.count} names={ready.names} onDone={() => setReady(null)} />}
      {toast && (
        <div key={toast.seq} className="toast2" role="status">
          <span className="tmark">
            <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28">
              <circle cx="14" cy="14" r="14" fill="#5548A8" />
              <path d="M8 14.5l4 4 8-9" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {!!toast.steps && (
              <span className="tsteps" aria-hidden="true">
                {Array.from({ length: toast.steps }, (_, i) => (
                  <span key={i} style={{ "--i": i } as React.CSSProperties} />
                ))}
              </span>
            )}
          </span>
          <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span className="t1">{toast.title}</span>
            {toast.detail && <span className="t2">{toast.detail}</span>}
          </span>
          {toast.action && (
            <button
              type="button"
              className="tact"
              onClick={() => {
                toast.action?.onClick();
                setToastState(null);
              }}
            >
              {toast.action.label}
              {toast.action.keys && <Kbd light>{toast.action.keys}</Kbd>}
            </button>
          )}
        </div>
      )}
    </LeaveContext>
  );
}

export default App;
