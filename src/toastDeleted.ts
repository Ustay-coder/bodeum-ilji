import { api } from "./api";
import type { ShowToast } from "./components/Ui";

/** 지운 기록을 휴지통으로 옮겼다고 알리고, 되돌리기를 준다. 되돌리지 못하면 지워진 채로 있다고 알린다 */
export function toastDeleted(props: { title: string; recordId: number; toast: ShowToast; onRestored: () => void }): void {
  const { title, recordId, toast, onRestored } = props;
  const undo = () => {
    void api.recordRestore(recordId).then(onRestored, () =>
      toast({ title: "기록을 되돌리지 못했어요", detail: "기록은 휴지통에 있어요. 설정 › 휴지통에서 다시 되돌려 주세요", ms: 6000 }),
    );
  };
  toast({
    title,
    detail: "30일 동안은 설정 › 휴지통에서 되돌릴 수 있어요",
    ms: 6000,
    action: { label: "되돌리기", keys: "Ctrl+Z", onClick: undo },
  });
}
