# 보듬일지 이용권 신청 페이지

신청서를 받고 무통장 입금 계좌를 보여 주는 작은 웹페이지입니다. Cloudflare Workers와 D1에서 돌고, 무료 사용량 안에서는 비용이 들지 않습니다. 앱(설치 프로그램)과는 연결되어 있지 않습니다.

| 주소 | 하는 일 |
| --- | --- |
| `/` | 이용권 안내와 신청서 |
| `/orders/<번호>` | 입금 계좌, 입금 확인 여부. 주소를 아는 사람만 볼 수 있음 |
| `/privacy` | 개인정보 처리방침 |
| `/admin` | 신청 목록, 입금 확인·취소. 아이디 `admin` |

## 가격, 계좌, 사업자 정보

`src/config.ts`에 있습니다. 계좌, 사업자 주소, 전화번호 가운데 하나라도 `null`이면 신청을 받지 않습니다.

## 미리 보기

`npm ci` 뒤 `npm run dev`. 예시 계좌가 나오고, 관리 화면 비밀번호는 `preview`입니다. 테스트는 저장소 맨 위에서 `npx vitest run --project site`.

## 처음 배포

1. `npx wrangler login`
2. `npx wrangler d1 create bodeum-ilji-orders`가 알려 주는 `database_id`를 `wrangler.jsonc`에 넣기
3. `openssl rand -base64 24`로 만든 비밀번호를 `npx wrangler secret put ADMIN_PASSWORD`로 넣기. 로그인 횟수 제한이 없으니 짧은 비밀번호를 쓰지 않기
4. `npm run deploy`

그다음부터는 4번만 하면 됩니다.
