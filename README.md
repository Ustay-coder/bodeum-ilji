# 보듬일지 (임시 이름)

학교 보건교사가 학생 상담 일지를 쓰는 Windows 데스크톱 앱의 시제품입니다.
모든 기록은 이 PC 안의 암호화된 DB에만 저장하고, 밖으로 보내지 않습니다.

- 기획: PRD v0.2, User Flow·Wireframes v0.2, Tech Spec v0.1 (Notion "보건 상담일지 서비스 개발")
- 스택: Tauri 2 + React/TypeScript, SQLite(SQLCipher) + Windows DPAPI
- 설치: NSIS, 현재 사용자 설치 (관리자 권한 없음), WebView2 embedBootstrapper

## 구현 단계 (Tech Spec K)

| 단계 | 작업 | 상태 |
| --- | --- | --- |
| S1 | Tauri 기본 틀, Windows 빌드 CI, 현재 사용자 설치 | 완료 |
| S2 | SQLCipher + DPAPI 키 보호 | 완료 (다른 계정·PC 확인 대기) |
| S3 | 스키마·마이그레이션·기본 목록 | 완료 |
| S4 | 학생 명부, 엑셀 가져오기, 바로 추가 | 진행 중 (명부 화면은 S7 설정과 함께) |
| S5 | 상담 기록 6단계, 임시 저장, 여러 학생, 이어서 기록 | |
| S6 | 일지 목록, 학생 이력, 수정·휴지통 | |
| S7 | 엑셀·인쇄 내보내기, 설정 | |
| S8 | 성능 측정, 오프라인 점검, UAT | |

## 개발

```bash
npm install
npm run tauri dev      # 개발 실행
npm run typecheck      # 화면 타입 검사
(cd src-tauri && cargo test)
```

Windows 설치 파일은 GitHub Actions의 "Windows 빌드"가 `main`에 올라갈 때마다 만들고,
실행 결과의 Artifacts에서 `bodeum-ilji-windows-setup`으로 내려받습니다.

## 자동 업데이트

설치된 앱은 켤 때 한 번 공개 저장소 `Ustay-coder/bodeum-ilji-releases`의 최신 릴리스(`latest.json`)를 확인하고,
새 버전이 있으면 "새 버전이 있어요"를 띄웁니다. 앱이 밖으로 연결하는 것은 이 확인과 설치 파일 받기뿐이며,
학생·상담 정보는 보내지 않습니다. 설치 파일은 업데이트 서명 키로 서명돼 있어야 설치됩니다.

새 버전 내기:

```bash
node scripts/bump-version.mjs 0.2.0     # 다섯 곳 버전을 한꺼번에 바꿈
# (선택) release-notes/v0.2.0.md 에 바뀐 점을 적으면 앱 안내 창과 릴리스에 보임
```

이것을 `main`에 반영하면 GitHub Actions "업데이트 릴리스"가 서명된 설치 파일, `.sig`, `latest.json`을
공개 저장소 릴리스로 올립니다. 이미 있는 버전이면 건너뜁니다. 필요한 Secrets는 `.github/workflows/release.yml` 맨 위에 적어 두었습니다.
업데이트 서명 비밀 키를 잃으면 이미 설치된 앱에 업데이트를 보낼 수 없으니 따로 안전하게 보관합니다.

## 규칙

- 실제 학생 정보, DB 파일, DB 키, 인증서와 그 비밀번호, 업데이트 서명 비밀 키는 저장소·이슈·로그에 넣지 않습니다.
- 테스트에는 가상 학생·상담 데이터만 씁니다.
- 코드 서명은 인증서를 정한 뒤 CI에 붙입니다. 그전 설치 파일은 Windows SmartScreen 경고가 뜰 수 있습니다.
