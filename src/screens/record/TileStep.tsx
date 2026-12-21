import { useEffect, useRef, useState } from "react";
import { api, isAppError, type Lookup, type LookupKind, type Student } from "../../api";
import { CHECK, Kbd } from "../../components/Brand";
import { reducedMotion } from "../onboarding/motion";
import { StepFrame, inField } from "./Record";

/**
 * ② 분류, ⑤ 조치: 2열 타일. 숫자 키로 켜고 끄고 Enter로 다음. 조치 "기타"는 메모 줄을 연다.
 * 맨 끝 빈 타일 "+ 항목 추가"로 필요한 항목을 바로 넣고 고른다 (v0.5 FR-J06, 설정의 목록에도 들어감).
 */
export function TileStep(props: {
  dir: "fwd" | "bwd";
  title: string;
  lead: string;
  students: Student[];
  items: Lookup[];
  selected: number[];
  onChange: (ids: number[]) => void;
  memo?: { value: string; onChange: (v: string) => void };
  required?: string;
  onBack: () => void;
  onNext: () => void;
  /** 고치기에서는 "적용"·"← 돌아가기" */
  nextLabel?: string;
  backLabel?: string;
  /** 빈 타일로 항목을 더할 목록. 더한 항목은 onAdded로 알리고 바로 고른다 */
  addKind?: LookupKind;
  onAdded?: (item: Lookup) => void;
}) {
  const [warn, setWarn] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  const tiles = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  /** 방금 넣은 항목: 그 타일이 빈 타일 자리에서 톡 튀어나오며 연보라로 빛난다 */
  const landed = useRef<number | null>(null);
  useEffect(() => {
    const id = landed.current;
    if (id === null) return;
    const i = props.items.findIndex((x) => x.id === id);
    if (i < 0) return;
    landed.current = null;
    const el = tiles.current?.children[i] as HTMLElement | undefined;
    if (!el) return;
    if (!reducedMotion())
      el.animate([{ transform: "scale(.9)", opacity: 0 }, { transform: "scale(1.03)", opacity: 1, offset: 0.6 }, { transform: "none" }], {
        duration: 320,
        easing: "cubic-bezier(.3,.7,.2,1)",
      });
    el.animate([{ boxShadow: "0 0 0 0 rgba(238,236,248,1)" }, { boxShadow: "0 0 0 6px rgba(238,236,248,1)", offset: 0.3 }, { boxShadow: "0 0 0 6px rgba(238,236,248,0)" }], {
      duration: 900,
      delay: 120,
      easing: "ease-out",
    });
  }, [props.items]);
  const [newName, setNewName] = useState("");
  const [addErr, setAddErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const openAdd = useRef<() => void>(() => undefined);
  openAdd.current = () => {
    setAdding(true);
    setAddErr(null);
  };

  async function add() {
    const name = newName.trim();
    const p = latest.current;
    if (!name || busy || !p.addKind) {
      if (!name) setAdding(false);
      return;
    }
    setBusy(true);
    try {
      const it = await api.lookupAdd(p.addKind, name);
      landed.current = it.id;
      p.onAdded?.({ id: it.id, name: it.name });
      p.onChange([...p.selected, it.id]);
      setNewName("");
      setAdding(false);
      setWarn(false);
    } catch (e) {
      setAddErr(isAppError(e) && e.code === "DUPLICATE_NAME" ? "같은 이름이 이미 있어요 (설정에서 꺼 둔 항목일 수 있어요)" : "20자까지 넣을 수 있어요");
    } finally {
      setBusy(false);
    }
  }

  const toggle = (i: number) => {
    const p = latest.current;
    const id = p.items[i].id;
    p.onChange(p.selected.includes(id) ? p.selected.filter((x) => x !== id) : [...p.selected, id]);
    setWarn(false);
    // 누른 타일이 0.15초 톡 눌렸다 돌아온다 (고름은 이미 반영)
    if (!reducedMotion()) tiles.current?.children[i]?.animate([{ transform: "scale(.96)" }, { transform: "none" }], { duration: 150, easing: "ease-out" });
  };

  const next = () => {
    const p = latest.current;
    if (p.required && p.selected.length === 0) {
      setWarn(true);
      return;
    }
    p.onNext();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Enter" && !e.ctrlKey && (!inField(e) || (e.target as HTMLElement).dataset.memo)) {
        e.preventDefault();
        next();
        return;
      }
      if (inField(e) || e.ctrlKey || e.altKey || e.metaKey) return;
      const n = Number.parseInt(e.key, 10);
      if (n >= 1 && latest.current.items[n - 1]) {
        e.preventDefault();
        toggle(n - 1);
      } else if (n >= 1 && n === latest.current.items.length + 1 && latest.current.addKind) {
        e.preventDefault();
        openAdd.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const count = props.memo ? [...props.memo.value].length : 0;

  return (
    <StepFrame
      dir={props.dir}
      students={props.students}
      title={props.title}
      lead={props.lead}
      onBack={props.onBack}
      next={{ label: props.nextLabel ?? "다음", keys: "Enter", onClick: next }}
      backLabel={props.backLabel}
      note={warn && props.required ? <span className="err2" role="alert">{props.required}</span> : undefined}
    >
      <div className="tiles" role="group" aria-label={props.title} ref={tiles}>
        {props.items.map((it, i) => {
          const on = props.selected.includes(it.id);
          return (
            <button type="button" key={it.id} className="tile" aria-pressed={on} onClick={() => toggle(i)}>
              {i < 9 && <span className="no">{i + 1}</span>}
              <span>{it.name}</span>
              <span className="tick">{CHECK}</span>
            </button>
          );
        })}
        {props.addKind &&
          (adding ? (
            <span className="tile adding">
              <input
                autoFocus
                maxLength={20}
                aria-label="새 항목 이름"
                placeholder="새 항목 이름 쓰고 Enter"
                value={newName}
                disabled={busy}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setAddErr(null);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void add();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setAdding(false);
                    setNewName("");
                  }
                }}
                onBlur={() => !newName.trim() && setAdding(false)}
              />
              <button type="button" className="b1 xs" disabled={busy || !newName.trim()} onMouseDown={(e) => e.preventDefault()} onClick={() => void add()}>
                넣기
              </button>
            </span>
          ) : (
            <button type="button" className="tile addtile" onClick={() => openAdd.current()}>
              {props.items.length < 9 && <span className="no">{props.items.length + 1}</span>}
              <span>+ 항목 추가</span>
              <span className="hint">필요한 항목을 넣을 수 있어요</span>
            </button>
          ))}
      </div>
      {addErr && (
        <p className="err2" role="alert" style={{ marginTop: 8 }}>
          {addErr}
        </p>
      )}
      {props.memo && (
        <div className="memo">
          <label htmlFor="memo-in">기타 조치</label>
          <input
            id="memo-in"
            data-memo="1"
            autoFocus
            maxLength={500}
            value={props.memo.value}
            onChange={(e) => props.memo?.onChange(e.target.value)}
            placeholder="어떤 조치를 했는지 짧게"
          />
          <span className="cnt">{count} / 500</span>
        </div>
      )}
      <p className="helper">
        <span><Kbd>{`1~${Math.min(9, props.items.length)}`}</Kbd> 고르기</span>
        {props.addKind && props.items.length < 9 && (
          <span>
            <Kbd>{String(props.items.length + 1)}</Kbd> 항목 추가
          </span>
        )}
        <span><Kbd>Enter</Kbd> 다음</span>
      </p>
    </StepFrame>
  );
}
