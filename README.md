# shyoir

공연 중 관객이 폰으로 함께 부르는 합창 웹앱. 관객은 화면을 누른 채 위아래로 움직여 음을 고르고, 옆으로 밀면 아래 옥타브가 겹쳐져 소리가 풍성해집니다. 소리는 각자의 폰 스피커에서 나고, 미리 넣어둔 루프만 재생되므로 불협이 나지 않습니다.

## 페이지

| 경로 | 누가 | 하는 일 |
|---|---|---|
| `/` | 관객 폰 | QR로 접속 → 그룹 자동 배정 → 무대 화면에서 내 캐릭터를 누른 채 가이드 선을 따라감. 가이드는 도우미 화면(아래 `/follow.html?live`)을 따라 템포가 늘었다 줄었다 함. 목소리(choir/boys)는 폰마다 랜덤. `?g=1~3` 그룹 고정, `?voice=choir\|boys`, `?mute`(소리 없이 테스트) |
| `/stage.html` | 메인 모니터 (맥북) | 캐릭터 4개가 가이드 음을 노래하고, 참여 현황과 QR 표시. `C` 컨트롤, `Q` QR, `P` 도트 모드, `F` 전체화면. `?demo` 가상 관객 |
| `/test.html` | 테스트 (폰) | 세 그룹의 음을 한 폰에서 악보대로 재생. 다음/이전은 무대와 동기화 |
| `/guide.html` | 시안 (폰) | 무대 4캐릭터 중 누른 캐릭터가 바로 노래, 키컬러 메인선을 따라감. 서버 없이 69 BPM 고정, `?pass=3`(3번째 반복부터), `?wet=0~1`(리버브). "처음부터"는 루프 첫 박에 |
| `/follow.html` | 도우미 화면 (iPad·폰 → 모니터 미러링) | 도우미 한 명이 Tori(3음)만 화면 어디든 눌러 부르면, 곡 위치를 알아채서 Bob·KeKe가 자동으로 따라 부름(Bob의 반 마디 C#은 배운 템포로 타이머). 세 그룹 가이드 선이 위쪽 레인에 한 시간축으로. 서버 없이 단독 실행, `?live`면 모든 관객 폰도 따라옴 |
| `/admin.html` | 진행 (iPad·폰·맥) | "다음" 한 번에 모든 캐릭터가 다음 화음으로 이동. 그룹 켜기/끄기(근음 Bob → 5음 KeKe → 3음 Tori 순 실습), 꺼진 그룹 폰은 소리가 안 남 |

키보드나 프레젠테이션 클리커로도 진행할 수 있습니다: `→` `Space` `PageDown` = 다음, `←` `PageUp` = 이전, `1` 근음만 · `2` +5음 · `3` 모두 · `0` 모두 끄기.

## 새 PC에서 시작하기

필요한 것: **Node.js 22 이상**(`.nvmrc`), git. macOS / Windows / Linux 모두 됩니다.

```bash
git clone git@github.com:iamdoned/shyoir.git
cd shyoir
npm run setup      # 패키지 설치(npm ci) + 임시 음원 생성
npm run dev
```

- 브라우저에서 `http://localhost:5173/stage.html` (무대), `/admin.html` (도우미), `/` (폰 화면)
- 같은 Wi-Fi의 폰에서 `http://<PC IP>:5173/` 접속 (무대 화면의 QR이 이 주소를 띄움). Windows는 처음 실행할 때 방화벽 허용 창에서 "허용"
- push하려면 그 PC의 SSH 키를 GitHub에 등록: `ssh-keygen -t ed25519` → `~/.ssh/id_ed25519.pub` 내용을 GitHub → Settings → SSH keys에 추가
- 작업 맥락(결정 사항, 남은 일)은 [CLAUDE.md](CLAUDE.md)에 있습니다
- `ref_image/`(MIDI 캡처)와 `public/characters/`(캐릭터 이미지, 회사 IP)는 git에 없습니다. 직접 복사하세요

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (Vite 5173 + WebSocket 8787) |
| `npm run typecheck` | 타입 검사 |
| `npm run audio` | `voice/`의 녹음을 폰용 루프로 가공 (dev/build가 자동 실행) |
| `npm run build:demo` | 서버 없이 가상 관객으로 도는 무대 시안 (`dist-demo/`, 공유용) |
| `npm run loadtest -- --url <서버> --clients 200 --assets` | 가상 관객 부하 테스트 (서버를 먼저 띄울 것: `npm run build && PORT=8790 npm start`) |
| `npm run build && npm start` | 배포용. 서버 하나가 `dist/`와 `/ws`를 함께 제공 (`PORT` 환경변수, 기본 8787) |

## 곡 / 음원

- 진행과 그룹별 음은 [src/shared/score.ts](src/shared/score.ts)에 있습니다 (MIDI 번호, Logic 표기 C3 = 60).
- 녹음 원본 두 세트
  - choir: `voice/<그룹>_<low|mid>_<음>.wav` (A = Bob, B = Tori, C = KeKe / mid = 그 음, low = 한 옥타브 아래)
  - boys: `voice/boys_<low|high>_<음>.wav` (low = 그 음(C#3~B3), high = 한 옥타브 위)
- `npm run audio`가 끊김 없는 루프(약 9.2초, 24kHz 모노, 같은 음량)로 가공해 `public/audio/voice/<choir|boys>/<MIDI>.wav`에 넣습니다.
- 폰마다 둘 중 하나를 랜덤으로 부르고, 옆으로 밀면 다른 세트(같은 음) + choir 한 옥타브 아래 + boys 한 옥타브 위가 겹쳐집니다(`voicePlan()` in `src/shared/score.ts`). 녹음을 바꾸면 같은 이름으로 덮어쓰고 다시 실행하면 됩니다.

## 구조

```
scripts/               import-voices.ts(녹음 → 루프), gen-voices.ts(빠진 음용 임시 합성음)
server/index.ts        WebSocket 허브: 그룹 배정, 진행 단계 중계, 참여 현황 집계
src/shared/            곡 데이터(score.ts), 메시지 타입(protocol.ts)
src/play/              관객 폰 화면 + 오디오 엔진(동시 재생 루프 + equal-power 크로스페이드)
src/stage/             메인 무대 화면
src/admin/             도우미 컨트롤
src/test/              화성 테스트
src/common/gfx/        WebGL2 2.5D 캐릭터 렌더러(art.ts: 캐릭터 표, stage-gl.ts: 무대)
src/common/            컨트롤 패널, 네트워크, 폰용 임시 캐릭터 그리기
```
