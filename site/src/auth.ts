const USER = "admin";

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** 길이와 내용이 걸린 시간으로 새지 않도록, 해시한 뒤 끝까지 비교한다. */
async function isSame(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([digest(a), digest(b)]);
  return left.reduce((diff, byte, i) => diff | (byte ^ (right[i] ?? 0)), 0) === 0;
}

function decodeBasic(header: string | null): string | null {
  if (!header?.startsWith("Basic ")) return null;
  try {
    const bytes = Uint8Array.from(atob(header.slice(6)), (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    // base64가 아닌 값은 로그인하지 않은 것과 같다
    return null;
  }
}

export async function isAdmin(request: Request, password: string): Promise<boolean> {
  const given = decodeBasic(request.headers.get("Authorization"));
  // 비밀번호를 정하지 않고 배포하면 빈 비밀번호로 열리지 않게 막는다
  if (!password || given === null) return false;
  return isSame(given, `${USER}:${password}`);
}
