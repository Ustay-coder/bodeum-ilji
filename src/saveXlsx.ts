import { save } from "@tauri-apps/plugin-dialog";
import type { ShowToast } from "./components/Ui";
import { pickPath } from "./pickPath";

/** 저장할 곳을 묻고 엑셀로 내보낸 뒤 결과를 알린다. 고르지 않고 닫으면 아무 일도 없다 */
export async function saveXlsx<T>(props: {
  fileName: string;
  write: (path: string) => Promise<T>;
  doneTitle: (result: T) => string;
  toast: ShowToast;
}): Promise<void> {
  const path = await pickPath(
    () => save({ defaultPath: props.fileName, filters: [{ name: "엑셀", extensions: ["xlsx"] }] }),
    (title) => props.toast({ title, ms: 4000 }),
  );
  if (!path) return;
  try {
    const result = await props.write(path);
    props.toast({ title: props.doneTitle(result), ms: 3000 });
  } catch {
    props.toast({ title: "저장하지 못했어요", detail: "다른 곳을 골라 다시 저장해 주세요", ms: 4000 });
  }
}
