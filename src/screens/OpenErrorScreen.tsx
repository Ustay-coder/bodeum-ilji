import { useState } from "react";
import type { OpenError } from "../api";
import { pickBackupFile } from "./Backup";
import { SupportContacts } from "./Support";

// 오류 코드별 화면 문구 (Tech Spec E). 파일 경로·키는 보여주지 않는다.
const TEXT: Record<OpenError, string> = {
  DB_OTHER_ACCOUNT: "이 Windows 계정에서 만든 기록이 아니에요. 기록을 만든 계정으로 로그인하면 그대로 열려요.",
  KEY_MISSING: "기록을 여는 열쇠 파일이 없어요.",
  DB_MISSING: "기록 파일이 없어요.",
  DB_UNREADABLE: "기록 파일이 손상됐거나 열쇠가 맞지 않아요.",
  DB_NEWER_VERSION: "더 새 버전의 보듬일지로 만든 기록이에요. 최신 버전으로 업데이트하면 열려요. 인터넷에 연결한 뒤 앱을 다시 켜 주세요.",
  STORAGE: "기록을 저장할 폴더에 쓰지 못했어요. 디스크에 남은 공간이 있는지 확인하고 앱을 다시 켜 주세요.",
  UNSUPPORTED: "이 운영체제에서는 기록을 보호할 수 없어요. Windows에서 실행해 주세요.",
};
/** 백업으로 되살릴 수 있는 이유. Rust의 OpenError::restorable과 같게 둔다 */
const RESTORABLE = new Set<OpenError>(["DB_OTHER_ACCOUNT", "KEY_MISSING", "DB_MISSING", "DB_UNREADABLE"]);

export function OpenErrorScreen(props: { error: OpenError; version: string; onRestore: (path: string) => void }) {
  const restorable = RESTORABLE.has(props.error);
  const [pickError, setPickError] = useState<string | null>(null);
  return (
    <main className="openerr">
      <div className="head2">
        <h1 className="h1">기록을 열 수 없어요</h1>
        <p className="lead2">{TEXT[props.error]}</p>
      </div>
      {restorable && (
        <section className="openerr-restore" aria-labelledby="oe-r">
          <h2 id="oe-r">백업 파일이 있으면 되살릴 수 있어요</h2>
          <p>백업한 때의 기록으로 돌아가요. 지금 있는 파일은 지우지 않고 남겨 둬요.</p>
          <button
            type="button"
            className="b1 sm"
            autoFocus
            onClick={async () => {
              const path = await pickBackupFile(setPickError);
              if (path) props.onRestore(path);
            }}
          >
            백업 파일 고르기
          </button>
          {pickError && (
            <p className="err2" role="alert">
              {pickError}
            </p>
          )}
        </section>
      )}
      <section className="setgroup" aria-labelledby="oe-s">
        <h2 id="oe-s" className="sg">
          {restorable ? "백업 파일이 없거나 해결되지 않으면" : "해결되지 않으면"}
        </h2>
        <SupportContacts version={props.version} error={props.error} />
      </section>
    </main>
  );
}
