import { GAP, PAGE_SIZE, pageNums } from "./list";

/** 쪽 넘기기. cur은 0부터 */
export function Pager(props: { total: number; cur: number; pages: number; onPage: (page: number) => void }) {
  const { total, cur, pages, onPage } = props;
  return (
    <nav className="pager" aria-label="쪽">
      <span className="muted small">
        {total}가지 중 {cur * PAGE_SIZE + 1}–{Math.min(total, (cur + 1) * PAGE_SIZE)}
      </span>
      <span className="pbtns">
        <button type="button" disabled={cur === 0} onClick={() => onPage(cur - 1)}>
          ‹ 이전
        </button>
        {pageNums(cur, pages).map((p, i) =>
          p === GAP ? (
            <span key={`g${i}`} className="gap" aria-hidden="true">
              …
            </span>
          ) : (
            <button key={p} type="button" aria-current={p === cur ? "page" : undefined} onClick={() => onPage(p)}>
              {p + 1}
            </button>
          ),
        )}
        <button type="button" disabled={cur >= pages - 1} onClick={() => onPage(cur + 1)}>
          다음 ›
        </button>
      </span>
    </nav>
  );
}
