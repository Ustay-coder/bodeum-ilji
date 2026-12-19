import { useEffect, useRef, useState } from "react";
import { api, type LookupKind } from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { CHEV_R, type ShowToast } from "../components/Ui";

/**
 * UI-09 설정 (시안 v0.7 Settings). 묶음 둘: 상담 기록(분류·조치·휴지통), 학교(학교 이름).
 * 데이터 보호 안내는 12-19 김지안 요청으로 뺐다. 학생 명부는 사이드바에 있다.
 */
export function Settings(props: {
  version: string;
  schoolName: string | null;
  onSchoolName: (name: string | null) => void;
  onTrash: () => void;
  onLookups: (tab: LookupKind) => void;
  toast: ShowToast;
}) {
  const [trash, setTrash] = useState<number | null>(null);
  const [nCat, setNCat] = useState<number | null>(null);
  const [nAct, setNAct] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    api.trashList().then((r) => setTrash(r.length)).catch(() => undefined);
    api.lookupAll("category").then((r) => setNCat(r.filter((x) => x.active).length)).catch(() => undefined);
    api.lookupAll("action").then((r) => setNAct(r.filter((x) => x.active).length)).catch(() => undefined);
  }, []);

  const row = (title: string, sub: string, value: string, onClick: () => void) => (
    <button type="button" className="setrow" onClick={onClick}>
      <span className="sm2">
        <span className="t">{title}</span>
        <span className="s">{sub}</span>
      </span>
      <span className="v">{value}</span>
      {CHEV_R}
    </button>
  );
  const inUse = (n: number | null) => (n === null ? "" : `${n}개 사용 중`);

  return (
    <>
      <h1 className="h1">설정</h1>
      <section className="setgroup" aria-labelledby="sg1">
        <h2 id="sg1" className="sg">
          상담 기록
        </h2>
        <div className="day2">
          {row("상담 분류", "상담 기록 ② 단계에 나오는 목록", inUse(nCat), () => props.onLookups("category"))}
          {row("조치", "상담 기록 ⑤ 단계에 나오는 목록", inUse(nAct), () => props.onLookups("action"))}
          {row("휴지통", "지운 기록을 30일 동안 보관해요", trash === null ? "" : trash === 0 ? "비어 있음" : `${trash}건`, props.onTrash)}
        </div>
      </section>
      <section className="setgroup" aria-labelledby="sg2">
        <h2 id="sg2" className="sg">
          학교
        </h2>
        <div className="day2">
          {editing ? (
            <SchoolEdit
              value={props.schoolName ?? ""}
              onCancel={() => setEditing(false)}
              onSaved={(name) => {
                setEditing(false);
                props.onSchoolName(name);
                props.toast({ title: name ? "학교 이름을 바꿨어요" : "학교 이름을 지웠어요", ms: 2500 });
              }}
            />
          ) : (
            <div className="setrow static">
              <span className="sm2">
                <span className="t">학교 이름</span>
                <span className="s">인쇄 일지 맨 위에 들어가요</span>
              </span>
              <span className={props.schoolName ? "sv" : "v"}>{props.schoolName ?? "없음"}</span>
              <button type="button" className="pen" aria-label="학교 이름 고치기" onClick={() => setEditing(true)}>
                {PENCIL}
              </button>
            </div>
          )}
        </div>
      </section>
      <p className="muted small ver">보듬일지 {props.version}</p>
    </>
  );
}

function SchoolEdit(props: { value: string; onCancel: () => void; onSaved: (name: string | null) => void }) {
  const [v, setV] = useState(props.value);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const save = () => {
    if (busy) return;
    setBusy(true);
    api
      .schoolNameSet(v)
      .then((name) => props.onSaved(name))
      .catch(() => setErr("50자까지 쓸 수 있어요"))
      .finally(() => setBusy(false));
  };
  return (
    <div className="setrow static editing">
      <span className="sm2">
        <span className="t">학교 이름</span>
        <span className="s">{err ?? "인쇄 일지 맨 위에 들어가요"}</span>
      </span>
      <input
        ref={input}
        className="inl"
        value={v}
        maxLength={50}
        aria-label="학교 이름"
        aria-invalid={err ? true : undefined}
        placeholder="예: 새솔초등학교"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            props.onCancel();
          }
        }}
      />
      <button type="button" className="lnk mute" onClick={props.onCancel}>
        취소
      </button>
      <button type="button" className="b1 sm" disabled={busy} onClick={save}>
        저장 <Kbd light>Enter</Kbd>
      </button>
    </div>
  );
}
