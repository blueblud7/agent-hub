# Agent Hub 튜토리얼

처음 쓰는 사람이 순서대로 따라 하면서 익히도록 만든 문서입니다. 30분이면 전부 해 볼 수 있어요.

- [0. 이 앱이 하는 일](#0-이-앱이-하는-일)
- [1. 설치와 실행](#1-설치와-실행)
- [2. 꼭 알아야 할 개념 4가지](#2-꼭-알아야-할-개념-4가지)
- [실습 1. 로컬 Claude를 열고 카드로 승인하기](#실습-1-로컬-claude를-열고-카드로-승인하기)
- [실습 2. 서버 추가하고 둘러보기](#실습-2-서버-추가하고-둘러보기)
- [실습 3. 서버에서 Claude 띄우기 (New / Attach / Resume)](#실습-3-서버에서-claude-띄우기-new--attach--resume)
- [실습 4. 여러 세션을 한 번에 다루기](#실습-4-여러-세션을-한-번에-다루기)
- [실습 5. 에이전트끼리 협업시키기 (협업 룸)](#실습-5-에이전트끼리-협업시키기-협업-룸)
- [실습 6. 남은 한도 보기](#실습-6-남은-한도-보기)
- [실습 7. 에이전트 로그인 (Agents & accounts)](#실습-7-에이전트-로그인-agents--accounts)
- [실습 8. 작업을 브랜치로 나누고 변경 내용 확인하기 (Git)](#실습-8-작업을-브랜치로-나누고-변경-내용-확인하기-git)
- [실습 9. 휴대폰에서 카드에 답하기](#실습-9-휴대폰에서-카드에-답하기)
- [실습 10. 파일·이미지·Markdown·PDF 보기 (Files)](#실습-10-파일이미지markdownpdf-보기-files)
- [실습 11. 설정과 화면 모드](#실습-11-설정과-화면-모드)
- [하루 사용 루틴 예시](#하루-사용-루틴-예시)
- [자주 막히는 곳](#자주-막히는-곳)
- [단축키](#단축키)

---

## 0. 이 앱이 하는 일

Claude Code, Codex, agy, Ollama를 **한 창에서** 돌리고, 그중 **나를 기다리는 것만 골라서** 알려 주는 앱입니다.

<p align="center"><img src="img/overview.png" alt="전체 화면: 왼쪽 사이드바 · 가운데 타일 · 오른쪽 인박스"><br><sub>전체 화면: 왼쪽 사이드바 · 가운데 타일 · 오른쪽 인박스</sub></p>

화면은 세 부분으로 나뉩니다.

- **왼쪽 사이드바**: 세션 목록과 추가 버튼, 남은 한도
- **가운데 타일**: 각 에이전트의 실제 화면 (터미널 / 웹 / 협업 룸)
- **오른쪽 인박스**: "입력 필요" 또는 "작업 끝" 상태인 세션이 **카드**로 쌓이는 곳. 평소엔 여기만 보면 됩니다.

---

## 1. 설치와 실행

**방법 A. 앱 내려받기 (가장 쉬움)**

1. [최신 릴리스](https://github.com/blueblud7/agent-hub/releases/latest)에서 내 Mac에 맞는 zip을 받아요. Apple Silicon은 `mac-arm64`, Intel은 `mac-x64`.
2. 압축을 풀고 **Agent Hub**를 응용 프로그램 폴더로 옮겨요.
3. 처음 열면 macOS가 막습니다(아직 Apple 공증 전이라서). **시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기**를 누르면 그다음부터는 그냥 열려요.

새 버전이 나오면 사이드바에 배너가 뜨고, **Download**를 누르면 릴리스 페이지가 열려요.

**방법 B. 소스에서 실행 (자동 업데이트)**

```bash
git clone https://github.com/blueblud7/agent-hub ~/projects/agent-hub
cd ~/projects/agent-hub && npm install
npm start
```

다음부터는 `cd ~/projects/agent-hub && npm start`만 하면 됩니다.

**더블클릭으로 여는 앱으로 만들기** (선택):

```bash
cd ~/projects/agent-hub && npm run build
```

`dist/` 폴더에 생긴 **Agent Hub.app**을 응용 프로그램 폴더로 옮기면 Launchpad나 Spotlight에서 열 수 있어요. 빌드한 앱과 `npm start`는 같은 세션·설정을 씁니다. 빌드한 앱은 스스로 업데이트하지 않으니, 새 버전을 받으려면 `git pull && npm install && npm run build` 후 다시 옮기세요.

필요한 것: Node 20 이상, 쓰려는 에이전트 CLI(`claude`, `codex`, `agy`, `ollama`). 서버를 쓸 거면 서버에 `tmux`가 있으면 좋아요(없어도 동작은 함).

---

## 2. 꼭 알아야 할 개념 4가지

### ① 세션 = 타일 하나
에이전트 하나가 돌아가는 화면입니다. 종류는 세 가지예요.

| 종류 | 어디서 도나 | 예 |
|---|---|---|
| Local | 이 Mac | 내 프로젝트 폴더에서 Claude Code |
| SSH | 서버 | devbox 서버에서 Claude Code |
| Web | 웹사이트 | claude.ai, Codex 클라우드 |

### ② 카드 = "나 좀 봐 줘"
에이전트가 **권한을 묻거나**(파일 만들어도 돼?), **질문하거나**, **일을 끝내면** 오른쪽 인박스에 카드가 뜹니다.
카드에는 그 화면의 **실제 선택지가 버튼으로** 나와요. 누르면 그 세션 화면으로 가지 않아도 답이 들어갑니다.

| 카드 색 | 뜻 |
|---|---|
| 노란 테두리 | 입력 필요 (승인, 선택, 질문, 로그인 만료 등) |
| 테두리 없음 | 작업 끝 (결과 확인) |

세션마다 붙는 **두 글자 표식**(CC = Claude Code, CX = Codex, AG = agy, OL = Ollama …)이 어떤 에이전트인지 알려 주고, 표식의 **테두리가 상태**예요: 초록으로 깜빡이면 작업 중, 노랑이면 나를 기다리는 중.

### ③ tmux = 서버에서 계속 돌게 하는 장치
서버 세션은 **서버의 tmux 안에서** 돌고, 이 앱은 화면만 붙입니다.

```
[서버]   tmux ── claude (계속 실행)
           ▲ 붙였다 / 뗐다
[내 Mac] Agent Hub ──ssh──┘
```

- 앱을 끄거나 와이파이가 끊겨도 **서버의 작업은 계속**돼요.
- 다시 켜서 **▶ Start**를 누르면 **하던 화면 그대로** 이어집니다.
- tmux 없이 연 세션(또는 다른 터미널에서 그냥 띄운 claude)은 접속이 끊기면 같이 꺼지고, 다른 곳에서 붙을 수 없어요.
- **이 Mac의 세션도 똑같이** tmux로 유지할 수 있어요. 새 세션 창의 **Keep alive in tmux**가 Local에도 있고, 켜 두면 앱을 닫아도 에이전트가 계속 돕니다(Mac에 tmux가 설치돼 있어야 해요).

### ④ 협업 룸 = 에이전트끼리 회의실
Claude, Codex, agy, Ollama를 한 방에 넣고 **같이 답하게/서로 검토하게/코드를 만들고 리뷰하게** 하는 곳입니다. 실습 5에서 다뤄요.

---

## 실습 1. 로컬 Claude를 열고 카드로 승인하기

**목표**: 카드로 답하는 감을 잡기

1. 왼쪽 **New session** (⌘N)
2. **Local** → 에이전트 **Claude Code** → 작업 폴더에 연습용 폴더 입력 (예: `~/tmp/practice`, 미리 만들어 두기)
3. **Add**

<p align="center"><img src="img/new-session.png" width="520" alt="새 세션 창 (Local)"><br><sub>새 세션 창 (Local)</sub></p>
4. 처음 보는 폴더면 Claude가 "이 폴더를 신뢰하냐"고 물어요 → 오른쪽에 **카드**가 뜹니다
    - 카드 버튼: `No, exit` / `Yes, I trust this folder`
    - ⚠️ 기본 선택이 **No, exit**이라서 Enter만 누르면 종료돼요. 카드에서 **Yes** 버튼을 누르세요.

<p align="center"><img src="img/card-trust.png" width="300" alt="폴더 신뢰 카드: 화면의 선택지가 그대로 버튼이 됨"><br><sub>폴더 신뢰 카드: 화면의 선택지가 그대로 버튼이 됨</sub></p>
5. 아래 **Broadcast 칸**에 `hello.py 만들어서 hello 출력하게 해줘` 입력 → ⌘↵
6. Claude가 파일을 만들려고 하면 **카드**가 뜹니다: `Write · hello.py — permission request`
    - 버튼: `1. Yes` / `2. Yes, and don't ask again…` / `3. No`

<p align="center"><img src="img/card-permission.png" width="300" alt="권한 요청 카드: 무엇을 하려는지(Write · hello.py)와 선택지"><br><sub>권한 요청 카드: 무엇을 하려는지(Write · hello.py)와 선택지</sub></p>
7. **1. Yes** 클릭 → 파일이 만들어지고 → **"Response finished" 카드**가 뜸
8. 카드의 **Got it**으로 치우거나, 아래 칸에 다음 지시를 바로 써도 됩니다.

> 💡 타일 제목 옆 초록색 **hook** 표시는 "이 세션은 Claude 공식 훅으로 상태를 정확히 받고 있다"는 뜻이에요.

---

## 실습 2. 서버 추가하고 둘러보기

**목표**: 내 서버를 등록하고, 거기서 뭐가 돌고 있는지 한눈에 보기

### 서버가 이미 `~/.ssh/config`에 있다면
1. 왼쪽 **Discover servers**
2. 위쪽 서버 버튼(예: **.5**) 클릭 → 그 서버의 **모든 계정**을 동시에 확인합니다.

<p align="center"><img src="img/discover.png" width="640" alt="서버 탐색: 서버 버튼 → 계정별 도구 · tmux 세션 · 실행 중인 에이전트 · Ollama 모델"><br><sub>서버 탐색: 서버 버튼 → 계정별 도구 · tmux 세션 · 실행 중인 에이전트 · Ollama 모델</sub></p>

### 새 서버를 추가하려면
1. **Discover servers** → 오른쪽 위 **Add server**
2. 입력:
    - **Name**: `gpu-box` — 앞으로 부를 이름 (터미널에서 `ssh gpu-box`로도 됨)
    - **Host / IP**: `192.168.1.50` — 서버 주소
    - **User**: `dev` — 로그인 계정
    - **Port**: 비우면 22
    - **Key file**: 비우면 기본 키 (특정 키를 쓸 때만)
3. 아래 **미리보기**에 `~/.ssh/config`에 들어갈 내용이 보입니다 → **Add to ~/.ssh/config**
    - 원본은 `~/.ssh/config.agenthub-bak`으로 백업돼요.

<p align="center"><img src="img/add-server.png" width="640" alt="Add server: 입력하면 아래에 추가될 내용이 미리 보임"><br><sub>Add server: 입력하면 아래에 추가될 내용이 미리 보임</sub></p>
4. 자동으로 **키 로그인 확인**을 합니다.
    - ✅ 되면 → 바로 그 서버를 둘러봐요.
    - 🔑 "Key login is not set up" → **Set up key login** 클릭 → 앱 안에 터미널이 열리고 `ssh-copy-id`가 실행돼요. **서버 비밀번호를 거기서 한 번만** 입력하면 끝. (키가 아예 없으면 먼저 키를 만들자고 물어봐요 — Enter로 기본값 진행)
    - 끝나면 다시 Discover → 서버 클릭.

<p align="center"><img src="img/add-server-key.png" width="640" alt="키 로그인이 아직 없는 서버: Set up key login 으로 한 번만 설정"><br><sub>키 로그인이 아직 없는 서버: Set up key login 으로 한 번만 설정</sub></p>

### 서버 목록에서 할 수 있는 것

<p align="center"><img src="img/discover-servers.png" width="620" alt="서버 목록: 이 Mac과 서버들, 계정마다 수정(✎)·삭제(🗑)"><br><sub>서버 목록: 이 Mac과 서버들, 계정마다 수정(✎)·삭제(🗑)</sub></p>

- **This Mac**: 이 Mac에서 돌고 있는 tmux 세션과 에이전트를 보여 줘요. 로컬 tmux 세션은 **Open**으로 바로 붙습니다.
- **✎ / 🗑**: 계정 이름 옆 버튼으로 `~/.ssh/config`의 그 항목을 고치거나 지워요. 바꾸기 전에 `config.agenthub-bak`으로 백업합니다.
- **Use Tailscale address**: 서버가 Tailscale에 올라와 있으면 스캔 결과 맨 위에 이 버튼이 떠요. 누르면 주소를 Tailscale 주소로 바꿔서, 집이나 회사 네트워크를 벗어나도 접속돼요(Mac에서 Tailscale이 켜져 있어야 함).

### 둘러보기 화면 읽는 법

위 화면의 각 표시는 이런 뜻이에요.

| 표시 | 뜻 | 할 수 있는 것 |
|---|---|---|
| 초록 태그 | 그 계정에 설치된 도구 (취소선 = 없음) | — |
| **New:** 버튼 | 그 계정에서 새 세션 열기 | 클릭 |
| `tmux 이름` + **Attach** | 서버에 살아 있는 tmux 세션 | 바로 붙기 |
| `… Open` | 이미 이 앱에서 열려 있음 | — |
| `pts/N` + **Can't attach** | 다른 터미널에서 띄운 claude (그 터미널이 화면을 쥐고 있음) | **Resume here** 또는 New |
| `4-00:29:08 running` | 4일 0시간 29분째 실행 중 | — |
| `ollama Models:` | 그 서버의 Ollama 모델들 | 클릭하면 그 모델로 대화 세션 |

> 🔒 **볼 수 있는 범위**: 내 키로 로그인되는 계정만, 그 계정의 것만 보여요. 같은 서버의 다른 사람 세션은 안 보이고, 비밀번호만 되는 계정은 건너뜁니다. 둘러보기는 읽기만 하고 서버에 아무것도 설치하지 않아요.

---

## 실습 3. 서버에서 Claude 띄우기 (New / Attach / Resume)

세 가지 방법이 있고, 상황에 따라 고르면 됩니다.

| 상황 | 버튼 | 결과 |
|---|---|---|
| 새 작업을 시작 | **New: Claude Code** 또는 **New Claude Code here** | 그 폴더에서 **새 대화**, tmux 안에서 |
| tmux에 살아 있는 세션에 들어가기 | **Attach** | 그 화면 그대로 |
| 다른 터미널에서 하던 **대화를 이어서** 여기서 하고 싶음 | **Resume here ▾** | 같은 대화를 tmux에서 이어서 |

서버에 새 세션을 직접 열 때는 **New session → SSH**에서 서버를 고르고, **Keep alive in tmux**를 켜 두세요.

<p align="center"><img src="img/new-session-ssh.png" width="520" alt="새 세션 창 (SSH): 서버 · tmux 유지 · 작업 폴더"><br><sub>새 세션 창 (SSH): 서버 · tmux 유지 · 작업 폴더</sub></p>

### Resume here 따라 하기
1. `pts/N … Can't attach` 줄에서 **Resume here ▾**
2. 그 폴더의 **최근 대화 목록이 제목으로** 나와요 (예: `↻ 결제 리팩터링 · 2h ago · most recent`)
3. **"Stop the original process first"** 체크(기본 켜짐) 확인
    - 원래 claude를 끄고 여는 옵션입니다. 두 곳에서 같은 대화에 동시에 쓰면 꼬일 수 있어서 켜 두는 게 안전해요.
    - 원래 터미널을 누가 보고 있었다면 그 터미널은 닫힙니다.
4. 이어 열 대화 클릭 → 새 타일이 열리고 **이전 대화가 그대로** 이어집니다 (제목 옆에 ↻ 표시)

<p align="center"><img src="img/discover-resume.png" width="640" alt="Resume here: 그 폴더의 최근 대화를 제목으로 보여 줌"><br><sub>Resume here: 그 폴더의 최근 대화를 제목으로 보여 줌</sub></p>

> 💡 한 폴더에서 claude를 여러 개 돌렸다면(예: `analysis` 5개) 어느 프로세스가 어느 대화인지 앱이 정확히 구분하지 못해요. **제목을 보고** 고르세요.

### 앱을 껐다 켰을 때
앱을 열면 세션들이 **자동으로 다시 시작**돼요. 서버 세션은 서버의 tmux에 다시 붙어서 **하던 화면 그대로** 나옵니다. 그동안 서버에서는 계속 일하고 있었어요.

- 이 Mac의 Claude Code 세션은 그 폴더의 **마지막 대화를 이어서** 열어요(tmux로 유지한 세션은 화면까지 그대로).
- 자동 시작을 원하지 않으면 **Settings → When the app opens**에서 끄세요. 그러면 타일에 **▶ Start**가 보이고, 눌러야 붙습니다.

---

## 실습 4. 여러 세션을 한 번에 다루기

### Broadcast (같은 지시를 여러 곳에)
1. 아래 **Send to**에서 보낼 세션들을 체크
2. 지시 입력 → **⌘↵** 또는 **Broadcast**
    - 예: 서버 3대에서 돌고 있는 Claude에게 동시에 `git pull 하고 테스트 돌려줘`

<p align="center"><img src="img/broadcast.png" width="640" alt="Broadcast: 체크한 세션 모두에 같은 지시"><br><sub>Broadcast: 체크한 세션 모두에 같은 지시</sub></p>

### Auto-follow (알아서 화면 전환)
왼쪽 **Auto-follow**를 켜면, 어떤 세션이 입력을 기다릴 때 **그 세션으로 화면이 자동으로** 넘어갑니다. 내가 타이핑하는 중(4초 이내)에는 넘어가지 않아요.

### 레이아웃
- **▦ Grid**: 전부 바둑판으로 / **▣ Focus**: 하나만 크게
- 타일 제목 **더블클릭**: 그 타일만 크게 ↔ 원래대로
- 🎨 버튼: 타일마다 테마(색) 바꾸기 — 서버별로 색을 다르게 하면 헷갈리지 않아요.

---

## 실습 5. 에이전트끼리 협업시키기 (협업 룸)

왼쪽 **New room**. 공통 입력:

- **Participants**: 참가자마다 [종류(Claude/Codex/agy/Ollama)] [어디서(이 Mac / 서버 계정)] [모델] [이름]
- 메시지마다 비용이 표시되고, **■ Stop**으로 언제든 멈출 수 있어요. 끝나면 인박스에 카드가 뜹니다.

### 5-A. Roundtable — "의견을 모아서 결론 내기"
코드 리뷰, 설계 결정, 기술 선택에 좋아요.

1. 모드 **Roundtable**
2. Task: `이 폴더 코드를 리뷰해 줘. 버그와 보안 문제만, 심각한 순서로 8개 이내, 파일:줄과 해결책 포함.`
3. Workspace folder: 리뷰할 프로젝트 폴더
4. 참가자: **Codex**, **agy** (+ 원하면 Claude). 최종 정리할 사람에 **★**
5. Rounds: **2** → **Create & start**

<p align="center"><img src="img/room-dialog-roundtable.png" width="560" alt="Roundtable 만들기: 참가자와 ★(최종 정리)"><br><sub>Roundtable 만들기: 참가자와 ★(최종 정리)</sub></p>

흐름: ① 각자 답 → ② 서로의 답을 읽고 "이건 맞고 이건 틀렸다"며 고침 → ③ ★가 최종 정리

<p align="center"><img src="img/room-roundtable.png" width="520" alt="Roundtable 결과: 참가자별 답과 비용, 최종 정리"><br><sub>Roundtable 결과: 참가자별 답과 비용, 최종 정리</sub></p>

> 이 앱 자체도 이렇게 Codex+agy에게 리뷰받아서 보안 버그 9개를 찾고 고쳤어요.

### 5-B. Build loop — "만들고, 검증하고, 리뷰까지"
기능 구현을 통째로 맡길 때.

1. 모드 **Build loop**
2. Task: `fizzbuzz.py를 만들고 test_fizzbuzz.py에 pytest 테스트도 작성해 줘`
3. Workspace folder: 작업 폴더
4. **Verify command**: `python3 -m pytest -q` ← 앱이 직접 실행해서 **테스트가 통과해야만 승인**
5. **Allow the builder to edit files** 체크 ← 이걸 켜야 실제로 파일을 고쳐요
6. 참가자 역할: **planner**(계획, 선택) / **builder**(구현, 이 Mac의 Claude·Codex·agy만) / **reviewer**(검토, 아무나)
7. Rounds: 반복 최대 횟수 (예: 3)

<p align="center"><img src="img/room-dialog-build.png" width="560" alt="Build loop 만들기: Verify command 와 Allow edits, 역할(builder/reviewer)"><br><sub>Build loop 만들기: Verify command 와 Allow edits, 역할(builder/reviewer)</sub></p>

흐름: 계획 → 빌더가 코드 작성 → **앱이 테스트 실행 (✅/❌ 표시)** → 리뷰어가 `APPROVED` 또는 `CHANGES REQUESTED` → 고칠 게 있으면 반복

<p align="center"><img src="img/room-build.png" width="560" alt="Build loop 결과: 바뀐 파일 → 앱이 돌린 테스트 ✅ → 리뷰어 APPROVED"><br><sub>Build loop 결과: 바뀐 파일 → 앱이 돌린 테스트 ✅ → 리뷰어 APPROVED</sub></p>

> 🔒 파일을 고칠 수 있는 건 빌더뿐이고, 빌더도 테스트 명령(pytest, npm test 등) 외의 셸 명령은 못 써요. 리뷰어가 한 명이라도 실패하면 승인되지 않습니다.

### 5-C. Group chat — "필요한 에이전트를 불러서 대화"
1. 모드 **Group chat**, 참가자 몇 명 추가
2. 룸 아래 입력칸: `@agy 이 에러 원인 뭐 같아?` → agy만 답함
3. 에이전트가 답에 `@Codex`라고 쓰면 Codex에게 차례가 넘어가요 (최대 8번 연쇄)
4. `@` 없이 쓰면 전원이 차례로 답합니다.

### 5-D. Free talk — "알아서 이어 가는 대화"

에이전트들이 **스스로 차례를 넘기며** 대화해요. 함께 이야기를 쓰거나, 아이디어를 주고받게 할 때 씁니다.

1. **New room** → **Free talk** 선택
2. **Task**에 주제나 설정을 적어요. 예: `등대지기가 병 속 편지를 발견하는 짧은 이야기를 같이 써 줘`
3. 참가자마다 **캐릭터나 입장**을 한 줄씩 줄 수 있어요(선택). 예: `담백한 해설자`, `반전을 좋아함`, `짧게 다듬는 편집자`
4. **Max turns**(최대 발언 수, 기본 12)를 정하고 시작

- 각 발언 옆의 `→ 이름`은 그 에이전트가 고른 다음 차례예요.
- **끼어들기**(기본 켜짐): 누가 말할 때마다 나머지가 듣고 있다가, 틀린 점이나 고칠 점이 있으면 **바로 끼어들어 수정을 요청**해요(`끼어듦` 표시). 지목받은 에이전트가 먼저 답하고 고친 뒤 대화가 이어집니다. 할 말이 없으면 조용히 넘어가요. 발언마다 참가자 수만큼 호출하니 한도를 더 써요. 룸 창의 체크박스로 끌 수 있습니다.
- 두 명이 연달아 "마무리"를 제안하면 끝나요. 그 전에 최대 발언 수에 닿아도 멈춥니다.
- 도는 중에 메시지를 쓰면 그 지시를 반영해서 이어 가요.
- 작업 폴더를 지정했으면 대화가 그 폴더에 Markdown 파일로 저장돼요. 🗂 Files에서 바로 볼 수 있습니다.
- 끝난 뒤 **▶ Run**을 다시 누르면 이어서 계속해요.

### 어떤 모드를 언제?
| 하고 싶은 것 | 모드 |
|---|---|
| 여러 의견 비교, 결론 | Roundtable |
| 코드 리뷰 | Roundtable (Codex + agy) |
| 기능 구현 + 테스트 + 리뷰 | Build loop + Verify command |
| 그때그때 물어보기 | Group chat |

---

## 실습 6. 남은 한도 보기

왼쪽 아래 **USAGE LEFT**.

<p align="center"><img src="img/usage.png" width="300" alt="남은 한도: 계정마다 링 하나, 마우스를 올리면 상세"><br><sub>남은 한도: 계정마다 링 하나, 마우스를 올리면 상세</sub></p>


- **계정마다 링 하나**예요. 가운데 숫자는 그 계정에서 **가장 빠듯한 한도의 남은 비율**입니다. 🔴 빨강(10% 이하) / 🟡 노랑 / 🟢 초록
- 링에 마우스를 올리면 그 계정의 **모든 한도와 초기화 시각**이 나와요.
- 같은 계정을 여러 곳(이 Mac, 서버)에서 쓰면 **링 하나로 묶고** `×2`처럼 표시해요. 어디서 쓰는지는 상세에 나옵니다.
- 15분마다 자동 갱신, **⟳**로 즉시 갱신
- 서버 계정의 한도도, 그 서버에 세션이나 룸 참가자가 있으면 같이 표시돼요.

> 💡 Claude 한도가 빨갛게 되면 협업 룸에서 Codex·agy·Ollama 위주로 돌리세요.

---

## 실습 7. 에이전트 로그인 (Agents & accounts)

왼쪽 **Agents & accounts**를 열면 에이전트마다 설치 여부와 로그인 상태가 보여요.

<p align="center"><img src="img/accounts.png" width="560" alt="Agents & accounts"><br><sub>Agents & accounts: 에이전트별 설치 위치 · 로그인 상태 · Log in 버튼</sub></p>

- **Log in**을 누르면 그 에이전트의 로그인 명령(`claude auth login`, `codex login`, `agy login` 등)을 실행하는 터미널이 열려요. 브라우저 로그인이나 코드 입력은 거기서 직접 합니다. 앱은 비밀번호나 토큰을 다루지 않아요.
- 위쪽 **Where**에서 서버 계정을 고르면 그 서버에서 로그인할 수 있어요.
- "Signed in (not verified)"는 로그인 파일은 있지만 실제로 유효한지 확인하지 못했다는 뜻이에요.
- 로그아웃된 에이전트가 있으면 사이드바의 Agents & accounts 옆에 노란 점이 떠요.

**내 에이전트 추가하기**: 목록에 없는 CLI도 붙일 수 있어요. 창 맨 아래 **Open agents folder**를 누르면 폴더가 열리고, 예시 파일 `example.json.sample`이 있어요. 복사해서 `이름.json`으로 저장하고 앱을 다시 열면 됩니다. `id`, `label`, `run`만 필수예요.

```json
{ "id": "my-agent", "label": "My Agent", "run": "my-agent",
  "login": "my-agent login", "mark": "MA", "color": "#8b5cf6" }
```

추가한 에이전트는 New session 목록과 이 창에 나타나요(위 화면의 Grok Build가 그렇게 추가한 예시). 협업 룸과 남은 한도는 내장 에이전트만 됩니다. MCP 서버나 플러그인은 여기서 따로 연결하지 않아요. 세션이 각 CLI를 그대로 실행하므로, 각 CLI에 설정해 둔 것이 그대로 동작합니다.

세션이나 룸을 만든 뒤 고치고 싶으면 타일 위쪽의 **✎**를 누르세요. 이름·폴더·서버·참가자를 바꿀 수 있어요.

## 실습 8. 작업을 브랜치로 나누고 변경 내용 확인하기 (Git)

**목표**: 에이전트가 고친 내용을 보고, 커밋·푸시·PR까지 앱에서 끝내기

1. **New session → Local**에서 저장소 폴더를 넣고 **Work in a new git worktree**를 체크하세요.
    - `저장소.worktrees/이름` 폴더에 `hub/이름` 브랜치가 새로 만들어지고, 세션은 그 안에서 돌아요.
    - 같은 저장소에서 에이전트 여러 개를 돌려도 서로 파일이 안 겹칩니다.
2. 에이전트가 작업을 마치면 타일 위쪽 **⎇** 버튼, 또는 완료 카드의 **Review changes**를 누르세요.

<p align="center"><img src="img/changes.png" width="640" alt="Changes"><br><sub>Changes: 바뀐 파일과 +/− 줄 수, 색으로 구분한 diff, 커밋·푸시·PR 버튼</sub></p>

3. 커밋 메시지를 쓰고 **Commit** → **Push** → **Create pull request** 순서로 누르면 돼요.
    - PR은 GitHub CLI(`gh`)로 만들어요. `gh auth login`이 돼 있어야 합니다.
- Build loop 룸에서도 **Build in a new git worktree**를 체크하면 같은 방식으로 됩니다.
- 지금은 이 Mac의 폴더에서만 돼요(서버 세션은 아직).

## 실습 9. 휴대폰에서 카드에 답하기

**목표**: 자리를 비워도 휴대폰으로 승인·답장하기

1. 왼쪽 **Phone inbox** → **Allow phones with the pairing link…**를 켜세요.
2. 화면에 뜨는 **QR 코드를 휴대폰 카메라로** 찍으면 브라우저에서 인박스가 열려요.
    - **Wi-Fi / LAN** 링크: 휴대폰이 같은 Wi-Fi에 있을 때
    - **Tailscale** 링크: 같은 Tailscale 네트워크면 밖에서도 (Tailscale을 쓰는 경우에만 나와요)
3. 카드의 선택지를 누르거나, Enter / Esc, 또는 답장을 써서 **Send**.

<p align="center"><img src="img/phone.png" width="250" alt="Phone inbox"><br><sub>휴대폰 화면: 데스크톱과 같은 카드, 같은 선택지</sub></p>

> 🔒 링크를 아는 사람은 누구나 답할 수 있고, Wi-Fi에서는 암호화되지 않아요. 믿을 수 있는 네트워크나 Tailscale 링크를 쓰고, 링크가 샜다 싶으면 **Make a new link**로 바꾸세요. 기본은 꺼져 있어요.

## 실습 10. 파일·이미지·Markdown·PDF 보기 (Files)

**목표**: 에이전트가 만든 파일을 앱을 떠나지 않고 확인하기

1. 세션 타일 위쪽의 **🗂** 버튼을 누르면 그 세션의 작업 폴더가 열려요.
2. 왼쪽에서 폴더를 탐색하고, 파일을 누르면 오른쪽에 미리보기가 나옵니다.

<p align="center"><img src="img/files.png" width="640" alt="Files: 왼쪽은 폴더, 오른쪽은 미리보기 (Markdown은 꾸며서 표시)"><br><sub>Files: 왼쪽은 폴더, 오른쪽은 미리보기 (Markdown은 꾸며서 표시)</sub></p>

| 파일 | 어떻게 보이나 |
|---|---|
| 텍스트·코드 | 원문 그대로 (400KB까지) |
| 이미지 (PNG, JPEG, GIF, WebP, SVG) | 그림과 크기 (6MB까지) |
| Markdown | 제목·표·코드·체크리스트를 꾸며서 표시. **Source**로 원문 전환. 문서 안의 상대 경로 이미지와 링크도 동작 |
| HTML | 실제 페이지로 표시 (아티팩트처럼). **Source**로 코드 전환. 앱과 분리된 화면이라 페이지의 스크립트가 세션이나 파일에 접근하지 못해요 |
| PDF | 페이지 썸네일과 확대·축소가 되는 뷰어 (25MB까지) |

- **이 Mac의 세션과 리눅스 서버 세션 모두** 돼요. 서버 파일은 SSH로 읽어 옵니다.
- **Send path to session**: 그 파일 경로를 세션 입력창에 넣어 줘요. 이어서 "이 파일 설명해 줘"처럼 물으면 됩니다.
- 읽기 전용이에요. 파일을 고치거나 지우지 않습니다.
- **터미널의 링크를 누르면 작은 메뉴가 떠요.** 브라우저로 열기(이미 로그인된 곳), 여기에 타일로 열기, 링크 복사 중에서 고릅니다. 링크 복사는 터미널에서 여러 줄로 꺾인 긴 주소도 온전히 복사해요. ⌘을 누른 채 클릭하면 바로 브라우저로 엽니다.

> 🔒 Markdown 파일 안에 스크립트가 있어도 실행되지 않고, 외부 서버의 이미지는 불러오지 않아요. 웹 링크는 기본 브라우저로 열립니다.

## 실습 11. 설정과 화면 모드

왼쪽 아래 **⚙ Settings** (단축키 ⌘,).

<p align="center"><img src="img/settings.png" width="420" alt="Settings: 언어, 화면 모드, 알림, 세션 기본값, 연결, 업데이트"><br><sub>Settings: 언어, 화면 모드, 알림, 세션 기본값, 연결, 업데이트</sub></p>

- **Appearance**: System(맥 설정을 따라감) / Light / Dark. 라이트 모드에서는 테마를 따로 고르지 않은 터미널도 밝게 바뀌고, 직접 고른 테마는 그대로예요.
- **Attention**: 자동 전환(Auto-follow), 데스크톱 알림
- **Sessions**: 새 세션을 기본으로 tmux에 유지할지, 새 로컬 세션을 git worktree에서 시작할지
- **When the app opens**: 세션 자동 시작, 로컬 대화 이어서 열기
- **Connections**: 에이전트·계정, 휴대폰 인박스, 훅 포트

<p align="center"><img src="img/light.png" width="640" alt="라이트 모드: 테마를 고르지 않은 터미널은 밝게, 직접 고른 테마(오른쪽)는 그대로"><br><sub>라이트 모드: 테마를 고르지 않은 터미널은 밝게, 직접 고른 테마(오른쪽)는 그대로</sub></p>

## 하루 사용 루틴 예시

1. **아침**: `npm start` → 어제 서버 세션들 **▶ Start**로 다시 붙기 (서버에서는 밤새 계속 일했음)
2. 새 작업: **New session** → 서버 / 폴더 / Claude → 지시
3. **Auto-follow** 켜고 다른 일 하기 → 맥 알림이나 카드가 뜨면 **카드에서 답**
4. 설계가 애매하면: **🤝 Roundtable**에 Codex·agy 넣고 물어보기
5. 반복 구현은: **Build loop** + Verify command로 맡기기
6. 퇴근: 앱 그냥 종료 (서버 tmux 세션은 계속 돌아감)

---

## 자주 막히는 곳

| 증상 | 원인 / 해결 |
|---|---|
| 카드가 안 떠요 | Codex·agy·Ollama는 화면을 읽어서 판단해요. CLI가 업데이트되면 가끔 놓칠 수 있어요 → 타일을 직접 보세요. Claude(**hook** 표시)는 정확합니다. |
| **Can't attach** | 다른 터미널이 화면을 쥔 프로세스예요 → **Resume here**로 대화를 이어 열기 |
| ⚠️ Login expired 카드 | 그 계정의 Claude 로그인이 만료됨 → 그 타일에서 `/login` |
| "trust this folder?" 카드 | 처음 쓰는 폴더 → 카드에서 **Yes, I trust this folder** (Enter만 누르면 종료돼요) |
| Ollama "not running" | **Start Ollama** 버튼, 또는 터미널에서 `ollama serve` |
| 서버가 Connection failed | 키 로그인 안 됨 → 스캔 결과의 **Set up key login**(비밀번호를 한 번 입력) 또는 **Log in with password** |
| No route to host (터미널에서는 접속됨) | macOS가 앱의 로컬 네트워크 접근을 막은 경우예요 → 에러 밑의 **Open Local Network settings**에서 Agent Hub를 허용. 서버를 Tailscale 주소로 바꾸면 이 권한이 필요 없어요. |
| 서버 Ollama가 느림 | GPU 없는 서버는 CPU로 돌아 느리고 서버에 부하를 줘요 |
| 룸을 멈췄는데 서버에서 계속 돎 | 원격 에이전트는 현재 응답을 끝내고 멈춰요 (알려진 제한) |
| 앱 업데이트 | 새 버전이 나오면 사이드바 위에 **⬆ Update available** 배너가 떠요 → **Install update** (앱은 계속 켜져 있고, 다음에 열 때 적용. 바로 적용하려면 **Restart now**). 바로 확인하려면 사이드바 맨 아래 ⟳. (직접 하려면 `git pull && npm install`) |

---

## 단축키

| 키 | 동작 |
|---|---|
| ⌘N | 새 세션 |
| ⌘1 – ⌘9 | 세션 이동 |
| ⌘] | 첫 카드의 답장 칸으로 |
| ⌘↵ | Broadcast 전송 |
| ↵ / ⇧↵ | 카드·룸 입력칸에서 전송 / 줄바꿈 |
| 타일 제목 더블클릭 | 크게 보기 ↔ 원래대로 |

언어: 왼쪽 맨 아래 **EN / 한국어**.
