<img src="assets/icon.png" width="96" alt="">

# Agent Hub (프로토타입)

[English](README.md) · **[튜토리얼](docs/TUTORIAL.ko.md)**

![Agent Hub](docs/screenshot.png)

> 상태: **beta**, 개발자용. 요구 사항: Node 20+, macOS(테스트됨)/Linux, 원격 서버의 tmux, 사용하는 에이전트 CLI.

Claude Code · Codex · agy · SSH 원격 세션 · claude.ai 같은 웹 세션을 한 화면에서.

## 설치

**다운로드 (macOS).** [최신 릴리스](https://github.com/blueblud7/agent-hub/releases/latest)에서 `Agent-Hub-<버전>-mac-arm64.zip`(Apple Silicon) 또는 `-mac-x64.zip`(Intel)을 받아 압축을 풀고 **Agent Hub**를 응용 프로그램 폴더로 옮기세요.

아직 Apple 공증을 받지 않아서 처음 열 때 macOS가 막습니다. 한 번 열어 본 뒤 **시스템 설정 → 개인정보 보호 및 보안**에서 **그래도 열기**를 누르세요. 또는 터미널에서:

```bash
xattr -dr com.apple.quarantine "/Applications/Agent Hub.app"
```

같은 네트워크의 서버에 처음 접속할 때 macOS가 **로컬 네트워크** 접근을 묻습니다. 허용하지 않으면 "No route to host"가 나요. 새 릴리스가 나오면 앱이 알려 줍니다.

**소스에서 실행.** git으로 스스로 업데이트합니다.

```bash
git clone https://github.com/blueblud7/agent-hub && cd agent-hub
npm install
npm start
```

**필요한 것:** 쓰려는 에이전트 CLI(`claude`, `codex`, `agy`, `cursor-agent`, `ollama` 등), 그리고 앱을 꺼도 세션을 유지하려면 `tmux`(이 Mac과 서버). 소스에서 실행하려면 Node 20 이상. 바뀐 내용은 [CHANGELOG](CHANGELOG.md)에 있어요.

## 테스트 완료 항목 (실제 환경)
- 로컬 Claude Code: 폴더 신뢰 프롬프트 감지 → 카드 버튼으로 선택 → 브로드캐스트 프롬프트 → 권한 요청 카드(`Write · notes.txt — 권한 요청`, 옵션 3개) → 카드에서 승인 → 파일 생성 → 완료 카드
- 로컬 Codex: 업데이트/한도 메뉴 감지 + 카드에서 Skip/No 선택 (워크스페이스 크레딧 소진으로 작업 자체는 불가)
- SSH (tmux 있는 서버): tmux로 Claude 실행, 역방향 터널로 훅 수신, 원격 파일 생성, 앱 재시작 후 tmux 재접속, 기존 tmux 세션 붙기
- SSH (tmux 없는 계정):  자동 폴백, 터널 훅 수신
- 로그인 만료/크레딧 소진도 ⚠️ 카드로 표시

## 쓰는 법
- **＋ 새 세션** (⌘N): 로컬 / SSH 원격 / 웹 중 선택
- **인박스(오른쪽)**: 입력 대기·작업 끝난 세션이 카드로 뜸 → 화면의 실제 선택지(예: `1. Yes / 2. … / 3. No`)가 버튼으로 나옴 → 클릭하면 화살표로 이동 후 Enter. Esc·텍스트 답장도 가능
- **⚡ 자동 전환**: 입력 대기가 생기면 그 세션으로 화면 전환 (타이핑 중 4초는 안 뺏음)
- ⌘1–9 세션 이동, ⌘] 첫 카드 답장칸으로, 타일 헤더 더블클릭 = 크게/작게
- 하단 **브로드캐스트**: 체크한 세션 모두에 같은 프롬프트 전송
- **🔭 서버 탐색**: 같은 서버(HostName)의 모든 계정을 한 번에 훑어서 tmux 세션은 '붙기', tmux 밖 에이전트는 '이 폴더에서 새 세션'
- **🎨 테마**: Claude/Codex/Antigravity/Ocean/Dracula/Solarized/Forest/Rose/Paper(라이트)/Mono — 에이전트별 기본값, 타일마다 변경

## 협업 룸 (🤝 New room)
여러 에이전트가 하나의 대화를 공유하며 같이 일합니다. 모두 헤드리스로 구동돼요.
| 에이전트 | 방식 |
|---|---|
| Claude Code | `claude -p --output-format stream-json` (도구 사용·비용 실시간 표시) |
| Codex | `codex exec` |
| agy | `agy -p --output-format json` |
| Ollama | HTTP API (원격은 앱이 SSH 터널을 자동으로 염, 로컬은 꺼져 있으면 자동 시작) |

모드
- **🗣 Roundtable**: 각자 답 → 서로의 답을 읽고 비판·수정 (N라운드) → ★ 참가자가 최종 정리
- **🛠 Build loop**: Planner 계획 → Builder가 작업 폴더 수정 → Reviewer가 `APPROVED`/`CHANGES REQUESTED` (최대 N회). 바뀐 파일 내용을 리뷰어에게 자동 첨부하므로 Ollama도 리뷰 가능
- **💬 Group chat**: 차례로 답하고 `@이름`으로 다른 에이전트에게 넘김 (최대 8번 연쇄)

안전장치: 파일 수정은 Builder만, 그것도 "Allow edits"를 켰을 때만. 나머지는 읽기 전용. Stop 버튼, 메시지별 비용 표시, 끝나면 인박스 카드.

## 남은 한도 (사이드바 USAGE LEFT)
- Claude Code `/usage`, Codex `/status`를 숨은 터미널에서 실행해 화면을 읽음 (모델 호출·토큰 사용 없음)
- agy는 `agy usage` 출력을 그대로 읽음
- 15분마다 자동 갱신, ⟳ 로 즉시 갱신. 원격 세션/룸 참가자가 있으면 그 계정 한도도 표시

## Ollama
- 새 세션 → 에이전트 Ollama → 모델 선택 (로컬·원격). 꺼져 있으면 "Start Ollama" 버튼
- 서버 탐색에서 원격 서버의 모델 목록이 버튼으로 나옴

## 한계
- tmux 밖에서 다른 터미널이 띄운 에이전트(`claude --resume` on pts/N)는 화면을 가져올 수 없음 → 다음부터는 허브에서 tmux로 띄우면 어디서든 다시 붙을 수 있음
- Codex/agy/Ollama 터미널 세션은 훅 없이 화면 휴리스틱으로만 상태 판단
- 원격 Claude의 한도(/usage)는 그 계정이 신뢰한 폴더에서만 읽을 수 있음 → 그 서버에 세션을 한 번 열어 두면 그 폴더를 사용
- Build loop의 Builder는 이 Mac의 Claude/Codex/agy만 가능 (작업 폴더를 직접 수정하므로)
- GPU 없는 서버의 Ollama는 느리고 서버에 부하를 줌

## 상태 감지
1. **Claude Code 훅** (정확): Claude 세션은 `claude --settings <훅 JSON>`으로 실행되어
   `Notification/Stop/UserPromptSubmit/PreToolUse` 이벤트를 `127.0.0.1:47777/hook`으로 POST. 타일에 `hook` 표시.
   기존 `~/.claude/settings.json`은 건드리지 않음.
2. **출력 휴리스틱** (Codex, agy 등): 출력이 흐르면 작업 중, 멈췄을 때 `Do you want to… / (y/n) / Approve` 같은 패턴이면 입력 대기.

## SSH 원격
`ssh -t -R 47777:127.0.0.1:47777 host '…'` 로 접속 → 원격의 훅이 역방향 터널로 로컬 허브에 도착.
"tmux로 유지"를 켜면 원격에 `hub-<이름>` tmux 세션으로 돌아서 연결이 끊겨도 에이전트가 계속 돌고, 다시 시작하면 이어붙음.
(원격에 `curl`이 있어야 훅이 동작)

## 파일
- `main.js` — pty/SSH 실행, 훅 서버, 상태 추적, 알림·Dock 배지
- `renderer.js` — 타일, 인박스 카드, 브로드캐스트, 단축키
- 스모크 테스트: `AGENT_HUB_SMOKE=/tmp/shot.png npx electron .`

## 서버 탐색 (Discover servers)

**목록은 어디서 오나.** `~/.ssh/config`의 `Host`·`HostName`·`User`·`Port`를 읽고, 같은 HostName끼리 묶어서 버튼 하나로 그 서버의 모든 계정을 훑습니다. **＋ 서버 추가**를 쓰면 Host 블록을 미리보기로 보여 준 뒤 추가하고(원본은 `config.agenthub-bak`로 백업), 키 로그인을 확인합니다. 키가 아직 없으면 `ssh-copy-id`를 실행하는 터미널을 열어 줘서 비밀번호를 한 번만 입력하면 됩니다.

**탐색이 하는 일.** 계정마다 읽기 전용으로 `ssh -o BatchMode=yes <alias> sh -s` 한 번에 작은 스크립트를 보내서 확인합니다: 설치된 도구, 내 tmux 세션, 실행 중인 에이전트(폴더, tmux 안인지), Ollama 모델, 그 폴더들의 최근 Claude 대화 제목(Resume here용). 아무것도 설치하거나 바꾸지 않아요.

**누가 무엇을 볼 수 있나.** 내가 직접 `ssh` 해서 볼 수 있는 것과 똑같습니다.
- **키로 로그인되는** 서버·계정만. 비밀번호만 되는 계정은 건너뜀
- 같은 서버라도 **내 계정의** 프로세스·tmux·대화만. 다른 사용자 것은 안 보임
- 다른 사람이 이 앱을 쓰면 그 사람의 `~/.ssh/config`와 키 기준. 앱 자체에는 서버 목록이나 계정이 없음

서버에 남기는 건 세션을 열 때 쓰는 훅 토큰 파일(`~/.agent-hub/hook-<포트>`, 권한 600) 하나뿐입니다.

**tmux 한 장 요약.** 에이전트는 *서버의* tmux 안에서 돌고, Agent Hub는 ssh로 화면만 붙입니다. 앱을 끄거나 와이파이가 끊겨도 에이전트는 계속 돌고, ▶ Start로 다시 붙어요.

```
[서버]   tmux ── claude (계속 실행)
           ▲ attach / detach
[내 Mac] Agent Hub ──ssh──┘
```

## Windows 서버
SSH 배너로 Windows용 OpenSSH를 알아보고(로그인 없이) PowerShell 방식으로 바꿔 실행합니다. 세션·서버 탐색·훅 설정·원격 프로세스 종료가 되지만, Windows에는 tmux가 없어서 **앱을 닫으면 세션도 끝나요.** **키 로그인 설정**은 관리자 계정이면 `C:\ProgramData\ssh\administrators_authorized_keys`, 아니면 `~\.ssh\authorized_keys`에 키를 넣습니다. 서버 쪽 한도 표시와 룸 참가(Ollama 제외)는 아직 Unix 전용이에요. *명령 생성과 실제 Windows 배너로 검증했고, Windows 서버에서 끝까지 돌려 보지는 못했어요.*

비밀번호만 되는 계정: **비밀번호로 로그인**을 누르면 터미널에서 한 번 로그인하고, 그 연결을 4시간 유지해서 탐색·한도 확인이 같이 씁니다. 비밀번호는 Agent Hub가 보거나 저장하지 않아요.

## 보안
- 훅 서버는 `127.0.0.1`에서만 받고, 프로필마다 만든 토큰이 없으면 403으로 거부합니다.
- 토큰은 이 Mac용 하나, SSH 서버마다 하나씩 따로 만들어집니다. 각 토큰은 그 장소의 세션만 인증하므로 한 서버의 계정이 다른 곳의 세션 상태를 위조할 수 없어요.
- 토큰은 `~/.agent-hub/hook-<포트>`(권한 600)에만 있고, 훅은 `curl -H @파일`로 읽어서 공유 서버의 다른 사용자가 `ps`로 볼 수 없습니다.
- SSH/tmux 명령에 들어가는 폴더·세션·호스트 이름은 거치는 셸마다 따옴표 처리됩니다 (`test/ssh-quoting.test.js`에서 악의적인 이름으로 테스트).
- 협업 룸에서 파일 수정은 Builder만, "Allow edits"를 켰을 때만. 테스트 러너 외 셸 명령은 막혀 있습니다.

## 업데이트
앱을 켤 때와 6시간마다 GitHub를 확인합니다. 새 커밋이 있으면 사이드바 위에 변경 목록과 함께 배너가 뜹니다. **업데이트 설치**를 누르면 앱을 끄지 않고 `git pull --ff-only` → (의존성이 바뀐 경우만) `npm install` 을 하고, 새 버전은 **다음에 앱을 열 때** 적용돼요. 바로 적용하려면 **지금 재시작**. 서버 세션은 재시작해도 tmux에서 계속 돌아요. 설치 폴더에서 직접 고친 파일이 있으면 커밋하거나 stash 할 때까지 기다립니다. 사이드바 맨 아래 ⟳ 버튼으로 바로 확인할 수 있어요.

직접 업데이트: `git pull && npm install`

## 개발
```bash
npm test        # 화면 인식 테스트 (Electron 없이 실행)
npm run dev     # 훅 페이로드를 콘솔에 출력
```
CLI 업데이트로 감지가 깨지면 새 화면을 `test/fixtures/`에 저장하고 `test/screen.test.js`에 케이스를 추가한 뒤 `lib/screen.js`를 고치면 됩니다.

## 라이선스
MIT
