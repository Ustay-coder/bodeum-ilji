import { useEsc } from "./Ui";

type AddMenuItem = { title: string; note: string; onPick: () => void };

/** "+ 추가 ▾" 단추 아래 메뉴 (한 명·한 가지 추가 / 엑셀로 가져오기). className은 놓일 자리 */
export function AddMenu(props: { className: string; items: AddMenuItem[]; onClose: () => void }) {
  useEsc(props.onClose);
  return (
    <>
      <div className="clickaway" onClick={props.onClose} />
      <div className={`pop menu ${props.className}`} role="menu">
        {props.items.map((item, i) => (
          <button key={item.title} type="button" role="menuitem" autoFocus={i === 0} onClick={item.onPick}>
            <span>{item.title}</span>
            <span className="muted small">{item.note}</span>
          </button>
        ))}
      </div>
    </>
  );
}
