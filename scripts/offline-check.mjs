// S8 오프라인 점검 (PRD AC-23 · Tech Spec T4): 앱이 밖으로 나갈 길을 코드·설정에서 막아 두었는지 본다.
// 예외는 자동 업데이트 확인 하나 (12-20): 켤 때 UPDATE_ENDPOINT에서 latest.json을 받는다 (src-tauri/src/update.rs).
// 실제로 연결이 0건인지는 Windows CI에서 앱을 띄워 따로 확인한다 (scripts/windows-smoke.ps1).
// 실행: node scripts/offline-check.mjs  (문제가 있으면 1로 끝난다)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const fails = [];
const ok = [];
const read = (p) => readFileSync(join(root, p), "utf8");
const walk = (dir, exts) =>
  readdirSync(join(root, dir)).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(join(root, p)).isDirectory()) return walk(p, exts);
    return exts.some((e) => n.endsWith(e)) ? [p] : [];
  });
// 자동 업데이트가 확인하는 유일한 바깥 주소. 바꾸려면 여기와 tauri.conf.json을 함께 고친다
const UPDATE_ENDPOINT = "https://github.com/Ustay-coder/bodeum-ilji-releases/releases/latest/download/latest.json";
const check = (name, problems) => (problems.length ? fails.push(`${name}\n  - ${problems.join("\n  - ")}`) : ok.push(name));

// 1. 화면 코드: 네트워크 API·바깥 주소 없음 (SVG 이름공간 주소만 허용)
{
  const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /\bWebSocket\b/, /\bEventSource\b/, /sendBeacon/, /\bimportScripts\b/];
  const urlRe = /\b(?:https?|wss?|ftp):\/\/[^\s"'`)]+/g;
  const allowUrl = (u) => u.startsWith("http://www.w3.org/");
  const problems = [];
  for (const f of [...walk("src", [".ts", ".tsx", ".css"]), "index.html"]) {
    const text = read(f);
    for (const re of banned) if (re.test(text)) problems.push(`${f}: ${re}`);
    for (const u of text.match(urlRe) ?? []) if (!allowUrl(u)) problems.push(`${f}: 바깥 주소 ${u}`);
  }
  check("화면 코드에 네트워크 호출·바깥 주소 없음", problems);
}

// 2. 화면 패키지: 정해 둔 것만
{
  const pkg = JSON.parse(read("package.json"));
  const allow = new Set(["@tauri-apps/api", "@tauri-apps/plugin-dialog", "react", "react-dom"]);
  check(
    "화면 패키지는 Tauri API·대화상자·React만",
    Object.keys(pkg.dependencies ?? {}).filter((d) => !allow.has(d)).map((d) => `허용 안 된 패키지 ${d}`),
  );
}

// 3. Tauri 설정: CSP가 자기 자신과 내부 명령만 허용, 업데이트 등 바깥 주소 없음
{
  const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
  const csp = conf.app?.security?.csp ?? "";
  const problems = [];
  if (!/default-src 'self'/.test(csp)) problems.push("CSP에 default-src 'self'가 없음");
  for (const u of csp.match(/https?:\/\/[^\s;]+/g) ?? []) if (u !== "http://ipc.localhost") problems.push(`CSP 바깥 주소 ${u}`);
  if (/connect-src|script-src[^;]*https?:/.test(csp)) problems.push("CSP에 connect-src·바깥 스크립트 허용이 있음");
  const others = Object.keys(conf.plugins ?? {}).filter((k) => k !== "updater");
  if (others.length) problems.push(`updater 말고 plugins 설정 있음: ${others}`);
  const up = conf.plugins?.updater;
  if (up) {
    const eps = up.endpoints ?? [];
    if (eps.length !== 1 || eps[0] !== UPDATE_ENDPOINT) problems.push(`업데이트 주소가 정해 둔 한 곳이 아님: ${eps.join(", ")}`);
    for (const k of Object.keys(up)) if (/^dangerous/i.test(k)) problems.push(`업데이트 설정에 ${k}`);
  }
  // 서명된 업데이트 파일은 릴리스 워크플로에서만 만든다 (--config로 켬)
  if (conf.bundle?.createUpdaterArtifacts) problems.push("기본 설정에서 업데이트 파일 생성이 켜져 있음");
  // WebView2 자체의 배경 통신(설정 받기·구성요소 업데이트·SmartScreen 등)도 끈다 (12-19 CI에서 1건 잡힘)
  for (const w of conf.app?.windows ?? []) {
    const a = w.additionalBrowserArgs ?? "";
    for (const need of ["--disable-background-networking", "--disable-component-update", "msSmartScreenProtection"])
      if (!a.includes(need)) problems.push(`창 ${w.title}: WebView2 인자에 ${need} 없음`);
  }
  check("Tauri 설정: CSP는 self·ipc만, 업데이트 주소는 한 곳만, WebView2 배경 통신 끔", problems);
}

// 4. 화면 권한(capability): 기본 + 파일 열기·저장 대화상자만
{
  const allow = new Set(["core:default", "dialog:allow-open", "dialog:allow-save"]);
  const problems = [];
  for (const f of walk("src-tauri/capabilities", [".json"])) {
    for (const p of JSON.parse(read(f)).permissions ?? []) {
      const id = typeof p === "string" ? p : p.identifier;
      if (!allow.has(id)) problems.push(`${relative(root, join(root, f))}: ${id}`);
    }
  }
  check("화면 권한은 기본·파일 열기·저장 대화상자만", problems);
}

// 5. Rust: 직접 쓰는 crate에 네트워크·업데이트·셸 플러그인 없음, 코드에 소켓·HTTP 없음
{
  const toml = read("src-tauri/Cargo.toml");
  const bannedCrates = ["reqwest", "ureq", "hyper", "curl", "tauri-plugin-http", "tauri-plugin-shell", "tauri-plugin-opener", "tauri-plugin-websocket", "tauri-plugin-upload"];
  const problems = bannedCrates.filter((c) => new RegExp(`^${c}\\s*=`, "m").test(toml)).map((c) => `Cargo.toml 의존성 ${c}`);
  const bannedCode = [/\breqwest::/, /\bTcpStream\b/, /\bUdpSocket\b/, /\bTcpListener\b/, /std::net::/, /https?:\/\//];
  // 예외 (PRD v0.5 FR-J02-1): 약품 정보 사이트 검색 주소. 앱이 연결하지 않고, 사용자가 돋보기를 누르면 PC의 기본 브라우저가 연다
  const DRUG_SITES = ["https://www.druginfo.co.kr/", "https://www.health.kr/", "https://nedrug.mfds.go.kr/"];
  // 예외 (문의 창구): 카카오톡 채널. 위와 같이 사용자가 누르면 기본 브라우저가 연다
  const KAKAO_CHANNEL = '"https://pf.kakao.com/_xlqxkDX"';
  for (const f of walk("src-tauri/src", [".rs"])) {
    let text = read(f);
    if (/(^|[\\/])settings\.rs$/.test(f)) for (const u of DRUG_SITES) text = text.split(u).join("");
    if (/(^|[\\/])support\.rs$/.test(f)) text = text.split(KAKAO_CHANNEL).join("");
    for (const re of bannedCode) if (re.test(text)) problems.push(`${f}: ${re}`);
    // 업데이트 기능은 update.rs와 플러그인 등록(lib.rs)에서만 쓴다
    if (/tauri_plugin_updater/.test(text) && !/(^|[\\/])(update|lib)\.rs$/.test(f)) problems.push(`${f}: 업데이트 플러그인 사용`);
  }
  check("Rust 코드·의존성에 네트워크 기능 없음 (업데이트 확인은 update.rs만)", problems);
}

for (const o of ok) console.log(`통과  ${o}`);
for (const f of fails) console.log(`실패  ${f}`);
if (fails.length) process.exit(1);
