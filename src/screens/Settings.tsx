import { useEffect, useRef, useState } from "react";
import { api, DRUG_SITE_LABEL, type Approval, type DrugSite, type LookupKind, type MedSettings } from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import { CHEV_R, type ShowToast } from "../components/Ui";

/**
 * UI-09 설정 (시안 v0.8 Settings). 묶음 셋: 상담 기록(분류·조치), 인쇄(학교 이름·결재란),
 * 자료(자료 백업·기존 기록 가져오기·휴지통). 자료 백업은 사이드바가 아니라 여기 (12-19 김지안).
 */
export function Settings(props: {
  version: string;
  schoolName: string | null;
  onSchoolName: (name: string | null) => void;
  onTrash: () => void;
  onLookups: (tab: LookupKind) => void;
  onApproval: () => void;
  onBackup: () => void;
  onHelp: () => void;
  onImportRecords: (mayHaveBatches: boolean) => void;
  backupLine: string;
  toast: ShowToast;
  onMedChanged: (m: MedSettings) => void;
}) {
  const [trash, setTrash] = useState<number | null>(null);
  const [nCat, setNCat] = useState<number | null>(null);
  const [nAct, setNAct] = useState<number | null>(null);
  const [appr, setAppr] = useState<Approval | null>(null);
  const [editing, setEditing] = useState(false);
  const [batches, setBatches] = useState<number | null>(null);
  const [med, setMed] = useState<MedSettings | null>(null);

  useEffect(() => {
    api.trashList().then((r) => setTrash(r.length)).catch(() => undefined);
    api.lookupAll("category").then((r) => setNCat(r.filter((x) => x.active).length)).catch(() => undefined);
    api.lookupAll("action").then((r) => setNAct(r.filter((x) => x.active).length)).catch(() => undefined);
    api.approvalGet().then(setAppr).catch(() => undefined);
    api.importBatches().then((b) => setBatches(b.length)).catch(() => undefined);
    api.medSettings().then(setMed).catch(() => undefined);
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
  // 가져온 적이 없다고 확인됐을 때만 바로 가져오기로 간다. 모르면 이력 화면이 다시 읽고, 못 읽으면 알린다
  const mayHaveBatches = batches !== 0;
  const inUse = (n: number | null) => (n === null ? "" : `${n}개 사용 중`);

  return (
    <>
      <div className="settop">
        <h1 className="h1">설정</h1>
        <span className="muted small">보듬일지 {props.version}</span>
      </div>
      <section className="setgroup" aria-labelledby="sg1">
        <h2 id="sg1" className="sg">
          상담 기록
        </h2>
        <div className="day2">
          {row("상담 분류", "상담 기록 ② 단계에 나오는 목록", inUse(nCat), () => props.onLookups("category"))}
          {row("조치", "상담 기록 ⑤ 단계에 나오는 목록", inUse(nAct), () => props.onLookups("action"))}
        </div>
      </section>
      <section className="setgroup" aria-labelledby="sg2">
        <h2 id="sg2" className="sg">
          인쇄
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
          {row(
            "결재란",
            "인쇄 첫 쪽 오른쪽 위",
            appr ? (appr.on ? appr.labels.join(" · ") : "끔") : "",
            props.onApproval,
          )}
        </div>
      </section>
      {med && (
        <section className="setgroup" aria-labelledby="sg4">
          <h2 id="sg4" className="sg">
            약품
          </h2>
          <div className="day2">
            <div className="setrow static">
              <span className="sm2">
                <span className="t">유통기한 알림</span>
                <span className="s">기한이 가까운 약품을 일지 목록 위와 사이드바에 알려요</span>
              </span>
              <span className="seg3 setseg" role="radiogroup" aria-label="유통기한 알림">
                {([30, 7, 0] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={med.expiry_days === d}
                    onClick={() =>
                      api
                        .medExpiryDaysSet(d)
                        .then((m) => {
                          setMed(m);
                          props.onMedChanged(m);
                        })
                        .catch(() => props.toast({ title: "바꾸지 못했어요", ms: 3000 }))
                    }
                  >
                    {d === 30 ? "한 달 전" : d === 7 ? "일주일 전" : "끄기"}
                  </button>
                ))}
              </span>
            </div>
            <div className="setrow static">
              <span className="sm2">
                <span className="t">약품 정보 사이트</span>
                <span className="s">약품명 옆 돋보기를 누르면 이 사이트에서 찾아요</span>
              </span>
              <span className="seg3 setseg" role="radiogroup" aria-label="약품 정보 사이트">
                {(Object.keys(DRUG_SITE_LABEL) as DrugSite[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={med.drug_site === k}
                    onClick={() =>
                      api
                        .drugSiteSet(k)
                        .then((m) => {
                          setMed(m);
                          props.onMedChanged(m);
                        })
                        .catch(() => props.toast({ title: "바꾸지 못했어요", ms: 3000 }))
                    }
                  >
                    {DRUG_SITE_LABEL[k]}
                  </button>
                ))}
              </span>
            </div>
          </div>
        </section>
      )}
      <section className="setgroup" aria-labelledby="sg3">
        <h2 id="sg3" className="sg">
          자료
        </h2>
        <div className="day2">
          {row("자료 백업", "외장하드나 USB에 저장하고, 백업 파일로 되살려요", props.backupLine, props.onBackup)}
          {row("기존 기록 가져오기", "전에 쓰던 엑셀 상담 기록을 옮겨 와요", batches ? `${batches}번 가져옴` : "", () => props.onImportRecords(mayHaveBatches))}
          {row("휴지통", "지운 기록을 30일 동안 보관해요", trash === null ? "" : trash === 0 ? "비어 있음" : `${trash}건`, props.onTrash)}
        </div>
      </section>
      <section className="setgroup" aria-labelledby="sg5">
        <h2 id="sg5" className="sg">
          도움
        </h2>
        <div className="day2">{row("도움말과 문의", "자주 묻는 질문과 연락처", "", props.onHelp)}</div>
      </section>
    </>
  );
}

/** 학교 이름 고치기: 줄이 아래로 펼쳐진다 (12-19 김지안 결정: 안 A). 이름표 위, 넓은 입력칸, 아래 오른쪽 취소·저장 */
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
    <div className="setrow static expand">
      <span className="sm2">
        <span className="t">학교 이름</span>
        <span className="s">{err ?? "인쇄 일지 맨 위에 들어가요. 비우면 빠져요"}</span>
      </span>
      <input
        ref={input}
        className="in"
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
      <span className="xbtns">
        <button type="button" className="lnk mute" onClick={props.onCancel}>
          취소
        </button>
        <button type="button" className="b1 sm" disabled={busy} onClick={save}>
          저장 <Kbd light>Enter</Kbd>
        </button>
      </span>
    </div>
  );
}

/** 결재란 미리 보기·인쇄에 같이 쓰는 칸 */
export function ApprovalBox(props: { labels: string[] }) {
  return (
    <table className="apprbox" aria-label="결재란">
      <tbody>
        <tr>
          <th rowSpan={2} className="ah">
            결<br />재
          </th>
          {props.labels.map((l, i) => (
            <th key={i}>{l}</th>
          ))}
        </tr>
        <tr>
          {props.labels.map((_, i) => (
            <td key={i} />
          ))}
        </tr>
      </tbody>
    </table>
  );
}

/** 설정 › 결재란 (FR-E05): 켜기/끄기와 두 칸 이름. 처음 설치하면 켜져 있음(담당·부장) */
export function ApprovalSettings(props: { onDone: () => void; toast: ShowToast }) {
  const [a, setA] = useState<Approval | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.approvalGet().then(setA).catch(() => setErr("결재란 설정을 불러오지 못했어요."));
  }, []);
  if (!a) return err ? <p className="alert">{err}</p> : null;

  const save = (next: Approval, done: boolean) => {
    setBusy(true);
    setErr(null);
    api
      .approvalSet(next)
      .then((r) => {
        setA(r);
        setBusy(false);
        if (done) {
          props.toast({ title: "결재란을 저장했어요", ms: 2500 });
          props.onDone();
        }
      })
      .catch(() => {
        setBusy(false);
        setErr("칸 이름은 1~6자로 써 주세요.");
      });
  };
  const label = (i: number, v: string) => setA({ ...a, labels: a.labels.map((x, j) => (j === i ? v : x)) });

  return (
    <>
      <h1 className="h1">결재란</h1>
      <p className="lead2">인쇄한 상담 일지 첫 쪽 오른쪽 위에 들어가요. 엑셀로 내보낼 때는 들어가지 않아요.</p>
      <div className="apprset">
        <div className="day2">
          <div className="setrow static">
            <span className="sm2">
              <span className="t">결재란 넣기</span>
              <span className="s">처음부터 켜져 있어요. 끄면 인쇄한 일지에서 결재란이 빠져요.</span>
            </span>
            <button
              type="button"
              className="sw"
              role="switch"
              aria-checked={a.on}
              aria-label="결재란 넣기"
              disabled={busy}
              onClick={() => save({ ...a, on: !a.on }, false)}
            >
              <span className="knob" />
            </button>
          </div>
          <div
            className={`apprfields ${a.on ? "" : "off"}`}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                save(a, true);
              }
            }}
          >
            <div className="row2">
              {["첫째 칸", "둘째 칸"].map((t, i) => (
                <label key={t} className="sfield">
                  <span className="sl">{t}</span>
                  <input className="in" maxLength={6} value={a.labels[i] ?? ""} disabled={!a.on} onChange={(e) => label(i, e.target.value)} />
                </label>
              ))}
            </div>
            <div className="apprfoot">
              <span className={err ? "err2" : "muted small"}>{err ?? "칸 이름은 6자까지 써요"}</span>
              <button type="button" className="lnk mute" onClick={props.onDone}>
                취소
              </button>
              <button type="button" className="b1 sm" disabled={busy || !a.on} onClick={() => save(a, true)}>
                저장 <Kbd light>Enter</Kbd>
              </button>
            </div>
          </div>
        </div>
        <div className="apprprev">
          <span className="sg">미리 보기</span>
          <div className="mini" aria-hidden="true">
            <div className="mpaper">
              <div className="ptitle">보건 상담 일지</div>
              {a.on && <ApprovalBox labels={a.labels.map((l) => l.trim() || " ")} />}
              <div className="plines" />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
