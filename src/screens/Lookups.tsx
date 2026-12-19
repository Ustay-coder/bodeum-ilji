import { useCallback, useEffect, useRef, useState } from "react";
import { api, isAppError, type LookupItem, type LookupKind } from "../api";
import { Kbd, PENCIL } from "../components/Brand";
import type { ShowToast } from "../components/Ui";

const NAME_MAX = 20;
const KIND_NAME: Record<LookupKind, string> = { category: "분류", action: "조치" };

const GRIP = (
  <svg aria-hidden="true" width="12" height="16" viewBox="0 0 12 16" fill="currentColor">
    <circle cx="3" cy="3" r="1.4" />
    <circle cx="9" cy="3" r="1.4" />
    <circle cx="3" cy="8" r="1.4" />
    <circle cx="9" cy="8" r="1.4" />
    <circle cx="3" cy="13" r="1.4" />
    <circle cx="9" cy="13" r="1.4" />
  </svg>
);

type Drag = { id: number; from: number; to: number; dy: number; startY: number; h: number; mids: number[] };

const move = <T,>(list: T[], from: number, to: number) => {
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
};

/**
 * UI-09 설정 › 상담 분류 · 조치 (시안 v0.7 Categories, 12-19 김지안).
 * 순서는 끌어서만 (손잡이, 키보드는 손잡이에서 ↑↓). 사용 안 함은 줄마다 토글, 끈 줄은 제자리에 회색으로.
 * 삭제는 없다. 이름을 바꾸면 지난 기록에도 새 이름으로 보인다.
 */
export function Lookups(props: { tab: LookupKind; onTab: (t: LookupKind) => void; toast: ShowToast }) {
  const kind = props.tab;
  const [items, setItems] = useState<LookupItem[] | null>(null);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [live, setLive] = useState("");
  const rowRefs = useRef(new Map<number, HTMLDivElement>());

  const load = useCallback(() => {
    api
      .lookupAll(kind)
      .then((r) => {
        setItems(r);
        setError(false);
      })
      .catch(() => setError(true));
  }, [kind]);
  useEffect(() => {
    setItems(null);
    setEditing(null);
    load();
  }, [load]);

  const saveOrder = (next: LookupItem[], prev: LookupItem[]) => {
    setItems(next);
    api
      .lookupReorder(
        kind,
        next.map((x) => x.id),
      )
      .then(setItems)
      .catch(() => {
        setItems(prev);
        props.toast({ title: "순서를 바꾸지 못했어요", ms: 3000 });
      });
  };

  // ---- 끌어서 순서 바꾸기 (포인터. Windows WebView에서 HTML 끌어놓기는 파일 놓기와 겹쳐 쓰지 않는다) ----
  const onGripDown = (e: React.PointerEvent, id: number, index: number) => {
    if (e.button !== 0 || !items || editing !== null) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const rects = items.map((x) => rowRefs.current.get(x.id)?.getBoundingClientRect());
    if (rects.some((r) => !r)) return;
    const rs = rects as DOMRect[];
    setDrag({
      id,
      from: index,
      to: index,
      dy: 0,
      startY: e.clientY,
      h: rs[index].height,
      mids: rs.map((r) => r.top + r.height / 2),
    });
  };
  const onGripMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dy = e.clientY - drag.startY;
    const center = drag.mids[drag.from] + dy;
    let to = 0;
    drag.mids.forEach((m, i) => {
      if (i !== drag.from && center > m) to += 1;
    });
    setDrag({ ...drag, dy, to });
  };
  const onGripUp = () => {
    if (!drag || !items) return;
    const { from, to } = drag;
    setDrag(null);
    if (from !== to) {
      saveOrder(move(items, from, to), items);
      setLive(`${items[from].name}을(를) ${to + 1}번째로 옮겼어요`);
    }
  };
  const shiftOf = (i: number) => {
    if (!drag || i === drag.from) return 0;
    if (drag.from < drag.to && i > drag.from && i <= drag.to) return -drag.h;
    if (drag.from > drag.to && i < drag.from && i >= drag.to) return drag.h;
    return 0;
  };

  const onGripKey = (e: React.KeyboardEvent, index: number) => {
    if (!items) return;
    const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    const to = index + d;
    if (to < 0 || to >= items.length) return;
    const id = items[index].id;
    saveOrder(move(items, index, to), items);
    setLive(`${items[index].name}, ${to + 1}번째`);
    requestAnimationFrame(() => rowRefs.current.get(id)?.querySelector<HTMLElement>(".grip")?.focus());
  };

  const toggle = (x: LookupItem) => {
    if (!items) return;
    const prev = items;
    setItems(items.map((y) => (y.id === x.id ? { ...y, active: !x.active } : y)));
    api
      .lookupSetActive(kind, x.id, !x.active)
      .then((r) => setItems((list) => list?.map((y) => (y.id === r.id ? r : y)) ?? list))
      .catch((e) => {
        setItems(prev);
        props.toast({
          title:
            isAppError(e) && e.code === "VALIDATION" && e.field === "last_active"
              ? "상담 분류는 하나 이상 켜 두어야 해요"
              : "바꾸지 못했어요",
          ms: 3000,
        });
      });
  };

  let rank = 0;
  const what = KIND_NAME[kind];

  return (
    <>
      <div className="hhead">
        <h1 className="h1">상담 분류 · 조치</h1>
        <p className="lead2">상담 기록에 이 순서로 나와요. 앞의 9개는 숫자 키로 고를 수 있어요.</p>
      </div>
      <div className="tabs2 self-start" role="tablist" aria-label="목록">
        {(["category", "action"] as LookupKind[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => props.onTab(k)}>
            {k === "category" ? "상담 분류" : "조치"}
          </button>
        ))}
      </div>

      {error && (
        <p className="alert" role="alert">
          목록을 불러오지 못했어요. 앱을 다시 실행해 주세요.
        </p>
      )}

      {items && (
        <div>
          <div className={`day2 lkcard ${drag ? "dragging" : ""}`} role="list" aria-label={`${what} 목록`}>
            {items.map((x, i) => {
              const n = x.active ? ++rank : null;
              const isDrag = drag?.id === x.id;
              const style = isDrag
                ? { transform: `translateY(${drag.dy}px)`, transition: "none" }
                : drag
                  ? { transform: `translateY(${shiftOf(i)}px)` }
                  : undefined;
              return (
                <div
                  key={x.id}
                  ref={(el) => {
                    if (el) rowRefs.current.set(x.id, el);
                    else rowRefs.current.delete(x.id);
                  }}
                  role="listitem"
                  className={`lkrow ${x.active ? "" : "off"} ${isDrag ? "lifted" : ""} ${editing === x.id ? "editing" : ""}`}
                  style={style}
                >
                  <button
                    type="button"
                    className="grip"
                    aria-label={`${x.name} 순서 옮기기. 위아래 화살표 키`}
                    disabled={editing !== null}
                    onPointerDown={(e) => onGripDown(e, x.id, i)}
                    onPointerMove={onGripMove}
                    onPointerUp={onGripUp}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(e) => onGripKey(e, i)}
                  >
                    {GRIP}
                  </button>
                  <span className="lkno">{n ?? ""}</span>
                  {editing === x.id ? (
                    <NameEdit
                      kind={kind}
                      initial={x.name}
                      onCancel={() => setEditing(null)}
                      onSave={(name) =>
                        api.lookupRename(kind, x.id, name).then((r) => {
                          setItems((list) => list?.map((y) => (y.id === r.id ? r : y)) ?? list);
                          setEditing(null);
                          props.toast({
                            title: `‘${r.name}’(으)로 바꿨어요`,
                            detail: x.used > 0 ? `지난 기록 ${x.used}건에도 새 이름으로 보여요` : undefined,
                            ms: 3000,
                          });
                        })
                      }
                    />
                  ) : (
                    <>
                      <span className="lkname">
                        {x.name}
                        {!x.active && <span className="lkoff">사용 안 함</span>}
                      </span>
                      <button type="button" className="pen lkpen" aria-label={`${x.name} 이름 고치기`} onClick={() => setEditing(x.id)}>
                        {PENCIL}
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={x.active}
                        aria-label={`${x.name} 사용`}
                        className="sw"
                        onClick={() => toggle(x)}
                      >
                        <span className="knob" />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            {editing === "new" ? (
              <div className="lkrow editing" role="listitem">
                <span className="grip ghost" aria-hidden="true" />
                <span className="lkno" />
                <NameEdit
                  kind={kind}
                  initial=""
                  placeholder={`새 ${what} 이름`}
                  onCancel={() => setEditing(null)}
                  onSave={(name) =>
                    api.lookupAdd(kind, name).then((r) => {
                      setItems((list) => (list ? [...list, r] : list));
                      setEditing(null);
                      props.toast({ title: `‘${r.name}’ ${what}를 더했어요`, ms: 2500 });
                    })
                  }
                />
              </div>
            ) : (
              <button type="button" className="lkadd" disabled={editing !== null} onClick={() => setEditing("new")}>
                <span aria-hidden="true">+</span> {what} 추가
              </button>
            )}
          </div>
          <p className="helper">
            {editing !== null && editing !== "new"
              ? "이름을 바꾸면 지난 기록에도 새 이름으로 보여요."
              : "끌어서 순서를 바꿔요. 끄면 상담 기록에 안 나오고, 지난 기록에는 그대로 남아요."}
          </p>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {live}
      </span>
    </>
  );
}

function NameEdit(props: {
  kind: LookupKind;
  initial: string;
  placeholder?: string;
  onCancel: () => void;
  onSave: (name: string) => Promise<void>;
}) {
  const [v, setV] = useState(props.initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const n = [...v.trim()].length;
  const save = () => {
    if (busy) return;
    if (n === 0) {
      setErr("이름을 적어 주세요");
      return;
    }
    setBusy(true);
    setErr(null);
    props
      .onSave(v)
      .catch((e) =>
        setErr(isAppError(e) && e.code === "DUPLICATE_NAME" ? "같은 이름이 이미 있어요" : "저장하지 못했어요"),
      )
      .finally(() => setBusy(false));
  };
  return (
    <>
      <span className="lkin">
        <input
          ref={ref}
          className="inl"
          value={v}
          maxLength={NAME_MAX}
          placeholder={props.placeholder}
          aria-label={`${KIND_NAME[props.kind]} 이름`}
          aria-invalid={err ? true : undefined}
          onChange={(e) => {
            setV(e.target.value);
            setErr(null);
          }}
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
        {err && (
          <span className="err2" role="alert">
            {err}
          </span>
        )}
      </span>
      <span className="cnt2">
        {n}/{NAME_MAX}
      </span>
      <button type="button" className="lnk mute" onClick={props.onCancel}>
        취소
      </button>
      <button type="button" className="b1 sm" disabled={busy} onClick={save}>
        저장 <Kbd light>Enter</Kbd>
      </button>
    </>
  );
}
