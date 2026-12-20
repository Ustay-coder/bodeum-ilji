// 새 버전 올리기: node scripts/bump-version.mjs 0.2.0
// package.json·package-lock.json·Cargo.toml·Cargo.lock·tauri.conf.json의 버전을 한꺼번에 바꾼다.
// main에 올라가면 릴리스 워크플로가 이 버전으로 설치 파일을 만들어 공개 릴리스에 올리고,
// 설치된 앱은 다음에 켤 때 업데이트를 묻는다. 바뀐 점은 release-notes/v<버전>.md에 적어 두면 앱 안내 창에 보인다.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v ?? "")) {
  console.error("사용법: node scripts/bump-version.mjs 0.2.0");
  process.exit(1);
}
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const edit = (p, f) => {
  const file = join(root, p);
  const before = readFileSync(file, "utf8");
  const after = f(before);
  if (after === before) throw new Error(`${p}: 버전을 찾지 못함`);
  writeFileSync(file, after);
  console.log(`바꿈  ${p}`);
};
edit("package.json", (s) => s.replace(/("version":\s*")[^"]+(")/, `$1${v}$2`));
edit("package-lock.json", (s) => s.replace(/^(\{\s*"name":\s*"bodeum-ilji",\s*"version":\s*")[^"]+(")/, `$1${v}$2`).replace(/("packages":\s*\{\s*"":\s*\{\s*"name":\s*"bodeum-ilji",\s*"version":\s*")[^"]+(")/, `$1${v}$2`));
edit("src-tauri/tauri.conf.json", (s) => s.replace(/("version":\s*")[^"]+(")/, `$1${v}$2`));
edit("src-tauri/Cargo.toml", (s) => s.replace(/(\[package\][^[]*?\r?\nversion\s*=\s*")[^"]+(")/, `$1${v}$2`));
edit("src-tauri/Cargo.lock", (s) => s.replace(/(name = "bodeum-ilji"\r?\nversion = ")[^"]+(")/, `$1${v}$2`));
