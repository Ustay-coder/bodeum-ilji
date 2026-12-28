/** 창이 안 열린 것은 사용자가 창을 닫은 것과 다르다. 닫으면 조용히 넘어가고, 안 열리면 알린다 */
export const DIALOG_FAILED = "창을 열지 못했어요. 다시 눌러 주세요.";

/** 파일·폴더 고르기 창을 띄우고 고른 경로를 준다. 고르지 않고 닫거나 창이 안 열리면 null */
export async function pickPath(openDialog: () => Promise<unknown>, onFailed: (message: string) => void): Promise<string | null> {
  try {
    const picked = await openDialog();
    return typeof picked === "string" ? picked : null;
  } catch {
    onFailed(DIALOG_FAILED);
    return null;
  }
}
