# 보듬일지 로고

심볼 '포대기': 천으로 포근하게 감싼 아이. 여기 있는 SVG가 원본입니다.

| 파일 | 쓰는 곳 |
| --- | --- |
| `symbol*.svg` | 심볼만. 밝은 배경, 어두운 배경(`on-dark`), 단색(`black`, `white`) |
| `symbol-small.svg` | 32px 이하. 천 사이 틈이 더 넓음 |
| `lockup*.svg` | 심볼 + 이름. 글자는 외곽선이라 글꼴이 없어도 됨 |
| `app-icon.svg`, `app-icon-small.svg` | 앱 아이콘. 32px 이하는 `small` |
| `profile.svg` | 둥글게 잘리는 프로필 사진 |

- 색: 보라 `#5548A8`, 산호 `#F0805F`. 어두운 배경에서는 흰색과 `#FF9B7D`
- 여백: 로고 둘레에 머리 원 하나만큼 비움
- 앱 화면의 심볼은 `src/components/Brand.tsx`, 설치 파일의 아이콘은 `src-tauri/icons/`. 모양을 바꾸면 함께 바꿀 것
