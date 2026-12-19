import { useEffect, useState } from "react";
import { api, studentMeta, type RecordRow } from "../api";
import { ampm, dayShort, hm, isToday, md } from "../time";
import { PENCIL } from "./Brand";
import { ConfirmDialog, SidePanel, TRASH } from "./Ui";

/** 작성·수정 시각 한 줄: "작성 10:24, 수정 12. 19. 10:40" */
function stamps(r: RecordRow) {
  const when = (ms: number) => (isToday(ms) ? hm(ms) : `${md(ms)} ${hm(ms)}`);
  const edited = r.updated_at - r.created_at > 1000;
  return `작성 ${when(r.created_at)}${edited ? `, 수정 ${when(r.updated_at)}` : ", 수정 없음"}`;
}

/**
 * 기록 열기 (UI-05 → 오른쪽 패널). 학생 묶음(이름·학년반·상담 이력 보기) + 기록 묶음(수정·삭제).
 * 삭제는 확인 창을 거쳐 휴지통으로 간다 (12-19 김지안).
 */
export function RecordPanel(props: {
  id: number;
  /** 고친 직후면 바뀐 칸을 잠깐 강조 */
  changed?: string[];
  onClose: () => void;
  onEdit: (id: number) => void;
  onDeleted: (r: RecordRow) => void;
  onHistory?: (studentId: number) => void;
}) {
  const [r, setR] = useState<RecordRow | null>(null);
  const [error, setError] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [delError, setDelError] = useState(false);

  useEffect(() => {
    setR(null);
    api.recordGet(props.id).then(setR).catch(() => setError(true));
  }, [props.id]);

  async function del() {
    if (!r || busy) return;
    setBusy(true);
    try {
      await api.recordDelete(r.id);
      setAsking(false);
      props.onDeleted(r);
    } catch {
      setDelError(true);
      setBusy(false);
    }
  }

  const hl = (k: string) => (props.changed?.includes(k) ? "hl" : undefined);
  const row = (k: string, label: string, value: string | null) => (
    <div className="drow">
      <span className="dl">{label}</span>
      <span className={`dv ${value ? "" : "none"}`}>
        <span className={hl(k)}>{value || "없음"}</span>
      </span>
    </div>
  );

  return (
    <SidePanel label="상담 기록" onClose={props.onClose} escActive={!asking}>
      {error && (
        <p className="alert" role="alert" style={{ margin: 32 }}>
          기록을 불러오지 못했어요. 지워졌을 수 있어요.
        </p>
      )}
      {r && (
        <>
          <div className="p-student">
            <div>
              <div className="p-name">{r.student.name}</div>
              <div className="p-meta">
                {studentMeta(r.student)}
                {props.onHistory && (
                  <>
                    {studentMeta(r.student) && (
                      <span className="sep" aria-hidden="true">
                        {" · "}
                      </span>
                    )}
                    <button type="button" className="lnk" onClick={() => props.onHistory?.(r.student.id)}>
                      상담 이력 보기
                    </button>
                  </>
                )}
              </div>
            </div>
            <button type="button" className="xbtn" aria-label="닫기" onClick={props.onClose}>
              ✕
            </button>
          </div>
          <div className="p-record">
            <div className="p-rhead">
              <span className="p-stamp">이 상담 기록 · {stamps(r)}</span>
              <span className="p-acts">
                <button type="button" className="tbtn" onClick={() => props.onEdit(r.id)}>
                  {PENCIL}수정
                </button>
                <button type="button" className="tbtn" onClick={() => setAsking(true)}>
                  {TRASH}삭제
                </button>
              </span>
            </div>
            <div className="drow first">
              <span className="dl">일시</span>
              <span className="dv">
                <span className={hl("when")}>
                  {dayShort(r.occurred_at)} {ampm(r.occurred_at)}
                </span>
              </span>
            </div>
            {row("cat", "분류", r.categories.join(", "))}
            {row("cc", "주호소", r.chief_complaint)}
            {row("body", "상담 내용", r.body)}
            {row("act", "조치", r.actions.join(", ") + (r.action_memo ? ` (${r.action_memo})` : ""))}
          </div>
        </>
      )}
      {asking && r && (
        <ConfirmDialog
          title="이 상담 기록을 삭제할까요?"
          confirm={busy ? "삭제 중" : "삭제"}
          danger
          busy={busy}
          onConfirm={() => void del()}
          onCancel={() => {
            setAsking(false);
            setDelError(false);
          }}
        >
          <div className="dlg-what">
            {r.student.name} · {dayShort(r.occurred_at).replace(/ \(.\)$/, "")} {ampm(r.occurred_at)}
            {r.chief_complaint ? ` · ${r.chief_complaint}` : ""}
          </div>
          <div className="dlg-sub">휴지통으로 옮겨지고 30일 뒤 완전히 지워져요. 그 전에는 설정 › 휴지통에서 되돌릴 수 있어요.</div>
          {delError && (
            <div className="err2" role="alert" style={{ marginTop: 8 }}>
              삭제하지 못했어요. 다시 해 주세요.
            </div>
          )}
        </ConfirmDialog>
      )}
    </SidePanel>
  );
}
