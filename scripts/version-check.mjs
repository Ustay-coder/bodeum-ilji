// 릴리스 전에 다섯 곳의 버전이 같은지, 업데이트 공개 키가 들어 있는지 본다. 같으면 버전을 출력한다.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const read = (p) => readFileSync(join(root, p), "utf8");
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const found = {
  "tauri.conf.json": conf.version,
  "package.json": JSON.parse(read("package.json")).version,
  "package-lock.json": JSON.parse(read("package-lock.json")).version,
  "Cargo.toml": read("src-tauri/Cargo.toml").match(/\[package\][^[]*?\r?\nversion\s*=\s*"([^"]+)"/)?.[1],
  "Cargo.lock": read("src-tauri/Cargo.lock").match(/name = "bodeum-ilji"\r?\nversion = "([^"]+)"/)?.[1],
};
const vs = new Set(Object.values(found));
if (vs.size !== 1) {
  console.error(`버전이 서로 다름: ${JSON.stringify(found)}. node scripts/bump-version.mjs <버전>으로 맞춰 주세요`);
  process.exit(1);
}
if (!conf.plugins?.updater?.pubkey?.trim()) {
  console.error("tauri.conf.json plugins.updater.pubkey가 비어 있음");
  process.exit(1);
}
console.log(conf.version);
