/** 이미 안전하게 만든 HTML. `html` 태그로만 만든다. */
export class Html {
  constructor(readonly value: string) {}
}

type Part = Html | string | number | null | readonly Html[];

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function render(part: Part): string {
  if (part === null) return "";
  if (part instanceof Html) return part.value;
  if (typeof part === "object") return part.map((item) => item.value).join("");
  return String(part).replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char);
}

/** 끼워 넣은 글자를 모두 이스케이프한다. 신청자가 적은 값이 관리 화면에서 실행되지 않게 한다. */
export function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.reduce((out, text, i) => out + render(parts[i - 1] ?? null) + text));
}
