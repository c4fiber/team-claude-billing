# 셋업 가이드

신규 환경 구축 참고용이다. 운영 인수자는 [월별 실무](OPERATIONS.md)부터 시작한다.

## 0. 사전 준비물

- GitHub 계정 (이 repo를 fork 또는 본인 계정에 새 repo로 push)
- Discord 계정 + 친구 모임 서버 관리 권한
- Cloudflare 계정 (무료, 신용카드 불필요)
- Node.js 22+ 로컬 설치
- Python 3.11+ 로컬 설치 (테스트용, 선택)

---

## 1. Discord 애플리케이션 생성 (5분)

1. https://discord.com/developers/applications → **New Application**
2. 이름: `team-claude-billing` (자유)
3. **General Information** 탭에서 다음 값들 메모:
   - `Application ID`
   - `Public Key`
4. **Bot** 탭으로 이동
5. **Reset Token** 클릭 → 토큰 복사 (1번만 보임, 안전한 곳에 저장)
6. **Privileged Gateway Intents** 섹션은 모두 OFF (사용 안 함)
7. **OAuth2 → URL Generator** 탭
   - Scopes: `bot`, `applications.commands` 체크
   - Bot Permissions에서 View Channel, Send Messages, Read Message History, Embed Links, Attach Files 확인
   - 생성된 URL을 브라우저에서 열고 친구 모임 서버에 봇 초대

### 1-1. 채널 ID 확인

알림이 발송될 Discord 채널의 ID가 필요합니다.

1. Discord 설정 → 고급 → **개발자 모드** ON
2. 알림 채널을 우클릭 → **ID 복사**

---

## 2. Cloudflare Workers 배포 (15분)

### 2-1. 계정 및 wrangler CLI 준비

```bash
cd workers
npm install
npx wrangler login
```

### 2-2. KV 네임스페이스 생성

```bash
npx wrangler kv namespace create DEPOSITS_KV
```

신규 환경에만 적용한다. 생성된 ID를 workers/wrangler.toml의 DEPOSITS_KV 바인딩과 CF_KV_NAMESPACE_ID에 동일하게 지정한다. 설정 폼을 실행하기 전에 3장의 Secrets를 준비한다.

### 2-3. 서비스별 도메인 설정

[운영 가이드](OPERATIONS.md)의 두 전용 설정 폼을 사용한다. 신규 KV는 각 폼의 모든 필드를 입력해 초기화한다. Claude Premium을 사용하지 않는 경우 수량만 0으로 설정하고 단가는 양의 정수로 등록한다.

### 2-4. 비밀 값 등록

```bash
npx wrangler secret put DISCORD_PUBLIC_KEY
# → 1번에서 메모한 Public Key 붙여넣기

npx wrangler secret put DISCORD_BOT_TOKEN
# → 1번에서 메모한 Bot Token

npx wrangler secret put DISCORD_APP_ID
# → 1번에서 메모한 Application ID
```

### 2-5. 배포

[콘솔 빌드와 배포 절차](INTEGRATED.md)를 따른다. Worker 배포 전에 콘솔 자산을 빌드해야 한다.

### 2-6. Discord에 Interactions Endpoint 등록

1. Developer Portal → 앱 → **General Information**
2. **Interactions Endpoint URL**에 위 Workers URL 붙여넣기
3. **Save Changes** 클릭

> Discord가 즉시 PING 요청을 보내 검증합니다. 검증 실패 시 저장되지 않습니다.
> 실패하면 `npx wrangler tail`로 실시간 로그를 보며 디버깅.

### 2-7. 슬래시 커맨드 등록

```bash
# .env 파일을 workers/에 만들거나 export로 환경변수 설정
export DISCORD_APP_ID=...
export DISCORD_BOT_TOKEN=...
export DISCORD_GUILD_ID=...   # 친구 모임 서버 ID (Discord에서 우클릭 복사)

npm run register-commands
```

> Guild ID를 지정하면 즉시 반영. 비우면 글로벌 등록이지만 최대 1시간 지연.

이제 Discord에서 `/status`, `/rate`, `/help`가 보입니다.

---

## 3. GitHub Actions 셋업 (10분)

### 3-1. Cloudflare API 토큰 발급

매일 cron이 KV의 입금 현황을 읽기 위해 필요.

1. https://dash.cloudflare.com/profile/api-tokens
2. **Create Token** → "Edit Cloudflare Workers" 템플릿
3. 권한 섹션에서 다음만 남김:
   - **Workers KV Storage**: Edit
   - 그 외 권한은 모두 제거 가능
4. Account Resources: 본인 계정만
5. 생성 후 토큰 복사

### 3-2. Cloudflare Account ID 확인

대시보드 우측 사이드바에 있음.

### 3-3. 한국수출입은행 API 키 발급

https://www.koreaexim.go.kr/ir/HPHKIR020M01?apino=2&viewtype=C
이메일 입력 후 즉시 발급 (무료).

### 3-4. GitHub 설정

- Actions Secrets에 CF_ACCOUNT_ID, CF_KV_NAMESPACE_ID, CF_API_TOKEN, CF_DEPLOY_TOKEN, DISCORD_BOT_TOKEN, DISCORD_CHANNEL_ID, KOREAEXIM_API_KEY, CONSOLE_PASSWORD를 등록한다. 공유 채널 ID는 한 개만 사용한다.
- KV 토큰에는 해당 계정의 Workers KV Storage 읽기와 쓰기가 필요하다. 배포용 토큰에는 Workers Scripts 편집 권한이 필요하다. 관리자 비밀번호는 별도로 생성한 무작위 영숫자 24자 이상을 사용한다.
- 두 서비스 설정과 채널을 확인한 뒤 Actions Variables에서 CHATGPT_ENABLED를 true로 지정하고 Schedule (Auto)를 활성화한다.
- [운영 시스템 가이드](INTEGRATED.md)의 배포 검증 후 [인수인계 절차](OPERATIONS.md)를 따른다.

운영 인수만 하는 경우 새 앱이나 KV를 만들 필요가 없다.
