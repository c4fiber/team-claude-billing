# ntdcoworks 두 구독 운영 전환

기준 커밋 213d9d1. 원격 Actions 목록 확인 시 Schedule (Auto)는 disabled_inactivity였고 확인된 마지막 예약 실행은 2026-12-24 UTC다. 실행 성공이 공지 발송을 보장하지 않는다. 12월 27일 Claude 재공지는 Discord에서 따로 확인한다.

|Actions|기존 역할|변경 후|
|---|---|---|
|Schedule (Auto)|매일 UTC 00시 예약, 한국 09시 기준, 1일 환율 보고 및 결제 7일·3일 전 알림|기본 Claude. CHATGPT_ENABLED 변수가 true면 ChatGPT도 독립 실행. 결제 공지와 1일이 겹치면 공지 우선|
|Manual Override|강제 결제 공지, 월간 보고, 발송 없는 계산|claude 또는 chatgpt 선택. both와 dry-run 조합은 두 구독의 회비 파일 생성|
|Rate Graph|한 달·세 달 환율 그래프를 발송하고 공용 환율 캐시 갱신|발송 서비스 선택. USD/KRW 그래프는 공유|
|Update Config|Claude의 7가지 KV 설정 부분 수정|서비스 선택. ChatGPT는 config:chatgpt 한 키에 저장하고 Premium 입력 거부|
|_Temp Domain Check|기존 사용자 도메인의 수동 상태 점검|변경 없음. 회비 업무에 필요 없음|

## 전환 순서

1. 기존 Claude 회차를 마감하고 config:*, deposits:YYYY-MM, fx:locked_rate 및 Worker 버전을 백업한다. 구형 버튼은 새 Worker에서 쓰기를 거부한다. 새 키는 settlement:YYYY-MM, notice:YYYY-MM:{service}:{messageId}, fx:locked_rate:{service}다. 이월 파일은 data/surplus.json과 data/surplus-chatgpt.json으로 분리한다.
2. 별도 테스트 환경에서 Update Config의 chatgpt를 선택한다. 처음에는 일반 3석, 단가 25, 결제일 27, VAT 0.10, 여유 0.03을 모두 넣고 Premium은 비운다. Claude는 일반 2석 × 25, Premium 1석 × 125, 30일, VAT 0.10, 여유 0.02다. 변경 전 실제 청구서와 비교한다.
3. Manual Override에서 both와 dry-run을 선택한다. 같은 결제월 기준 23~27일이 두 요금 비교에 적합하다. 월이 다르면 생성하지 않는다. monthly-fees 아티팩트를 풀어 monthly-fees.json을 사용한다. 계산 시점의 설정과 이월액을 다시 읽으므로 공지와 비교한다. 고정 전 환율은 잠정치다. KV 조회 실패 시 Claude 기본값이 사용될 수 있으므로 경고 로그가 있으면 사용을 보류한다.
4. 테스트 채널에서 Worker, 명령어 재등록, 두 서비스 공지와 자동 갱신, /status cycle:claude:2027-01-30을 확인한다. 두 서비스 모두 기존 Claude 채널의 DISCORD_CHANNEL_ID를 사용한다. 공지 제목과 회차 키, 메시지 ID로 구독을 구별한다.
5. 실제 전환 시 새 Worker·명령·워크플로 버전을 맞추고 Schedule (Auto)를 다시 활성화한다. ChatGPT 설정과 공용 채널 봇 권한 확인 후에만 CHATGPT_ENABLED=true로 변경한다. 예약을 켜도 누락된 과거 공지가 자동으로 복구되지는 않는다. 장애 시 예약부터 중지하고 세 구성요소의 이전 버전과 백업을 확인한다.

## 오프라인 사본으로 검산

- tools/ocr에서 npm ci --ignore-scripts 후 python3 build.py node_modules scan.html 로 단일 브라우저 파일을 생성한다. Tesseract.js와 코어 및 한국어·영어 모델을 포함한다. 실명, 계좌 내역, 캡처, 명부는 저장소에 넣지 않는다.
- 최초 한 번 카카오뱅크 이름에 Claude 좌석과 이름, ChatGPT 이름을 연결해 명부 JSON을 개인 기기에 보관한다. 그 다음 달에는 명부를 먼저 불러온다. 동명이인은 자동으로 구분할 수 없어 앱에서 확인한다.
- 카카오뱅크 회비 입금현황의 기간별 탭에서 한 달을 선택한다. 상단 총액이 있는 화면부터 마지막 행까지 같은 시점의 밝은 화면 원본을 캡처한다. 이웃 화면끼리 한두 행을 완전히 겹친다. 화면마다 이름과 금액이 보여야 한다. 잘린 행만 남기지 않는다.
- scan.html에서 캡처 묶음을 한 번에 선택하고 읽는다. 재실행하면 이전 금액 묶음을 대체한다. 이름과 누적액이 같은 행은 한 번만 반영한다. 금액 충돌·미인식·명부 누락·합계 차이가 있으면 원본을 확인하고 수정한다. 수정 검증 시 빈칸은 0원도 입력해야 한다. 합계가 일치하면 입금액은 잠긴다.
- 조회 월과 회비를 입력하거나 monthly-fees.json을 연다. 앱의 월과 전체 명단을 확인한 후 체크한다. 같은 달에 여러 번 이체했어도 한 사람의 누적액과 두 구독 청구 합계를 비교한다. 공용 통장에 다른 목적의 회비가 섞였거나 이름이 잘못 분류되면 앱에서 먼저 확인한다. 전체 금액 일치는 이름 인식 정확성을 보장하지 않는다.
- 결과는 화면에만 표시된다. 오프라인 파일은 KV나 Discord와 연동되지 않는다. 운영에는 아래 온라인 콘솔을 사용한다. 실제 구독 결제는 영수증과 출금 확인 후 마감한다.

테스트는 node --test tools/ocr/test.cjs 로 실행한다. browser-test.cjs는 Chrome에서 1848×2448 가상 이미지와 70,000원 합계를 가정하는 검증용이며 캡처는 포함하지 않는다.

## 온라인 콘솔 운영

기존 Worker의 같은 도메인에서 /admin을 사용한다. Discord의 공개 인터랙션 경로는 그대로 둔다. 기본 인증의 사용자 이름은 admin이다. CONSOLE_PASSWORD가 없거나 24자보다 짧으면 콘솔이 열리지 않는다. HTTPS에서만 운영하고 전용 관리자 기기를 사용한다. 공유 기기에서는 인증이 남을 수 있으므로 사용 후 비공개 브라우저 창을 모두 닫는다.

1. 먼저 명부 JSON을 불러오고 월을 고른다. 등록된 공지에서 회비를 가져온다. 자동 공지가 없는 서비스는 공지에 사용한 금액을 직접 입력하거나 monthly-fees.json을 연다.
2. 같은 달 전체 화면을 선택하고 **캡처 인식 및 자동 반영**을 누른다. 중복 제거 후 합계와 명부가 일치하면 바로 저장한다. 첫 연결이나 인식 불일치가 있으면 명부 또는 금액을 보완하고 수정 검증 후 전체 명단 확인을 체크한다. 선택한 월의 이전 결과를 덮어쓰므로 다른 달 화면을 섞지 않는다.
3. 참여자는 송금만 한다. 한 사람이 두 구독 합계를 냈으면 양쪽에 반영한다. 한쪽 금액만 정확히 맞고 두 회비가 다르면 그쪽만 확인한다. 동액으로 구분되지 않거나 금액이 안 맞으면 관리자에게 차액을 표시한다. 멤버별 이름은 승인된 워크스페이스 표시명을 사용한다.
4. **KV 저장됨**과 구독별 Discord 반영 건수를 확인한다. 공지가 없으면 KV만 갱신한다. D−7, D−3 공지를 각각 수정하며 실패가 있으면 KV 반영을 기다린 뒤 **저장본으로 공지 재동기화**를 누른다. 같은 메시지를 수정하므로 재시도 시 공지가 추가로 생성되지 않는다. KV가 실패하면 Discord를 수정하지 않는다. 관리자 여러 명이 같은 달을 동시에 편집하지 않는다.
5. 실제 입금 내역이 달라지면 전체 캡처를 다시 대조한다. 명부·좌석·회비가 공지와 다르면 자동 반영이 중단된다. 서비스별 공지에는 확인된 별칭과 인원만 표시한다. 실제 구독료 출금은 별도 확인한다.

캡처와 은행 이름은 브라우저에 남는다. 서버는 월·총액·워크스페이스 이름·좌석·회비·개인별 누적액을 받아 다시 계산한다. settlement:YYYY-MM에는 서버가 계산한 서비스별 표시명·좌석·확인 여부와 단가, 확인 필요 건수, 갱신 시각을 보관한다. 원본 이미지와 개인별 실입금액은 KV에 쓰지 않는다. 기존 deposits:* 신고는 재사용하지 않는다. Discord 봇 토큰은 Worker와 Actions에 별도로 등록한다.

## 빌드와 배포

저장소 루트에서 다음 명령으로 빌드와 배포 전 검증을 수행한다.

```sh
(cd tools/ocr && npm ci --ignore-scripts)
cd workers
npm ci
npm run build:console
npx tsc --noEmit
node --import tsx --test billing.test.ts
npx wrangler deploy --dry-run
```

운영 전환 시에만 workers 폴더에서 아래 명령을 사용한다. 첫 명령의 프롬프트에는 임의로 생성한 긴 영숫자 비밀번호를 직접 입력한다. 코드나 채팅에 기록하지 않는다. npm run deploy가 콘솔을 빌드한다. Actions는 별도로 기본 브랜치에 반영해야 한다.

```sh
npx wrangler secret put CONSOLE_PASSWORD
npm run deploy
npm run register-commands
```

### 기존 공지 전환

notifier 폴더에서 기존 Actions와 동일한 환경변수를 준비한다. Discord 공지 링크의 마지막 숫자가 메시지 ID다. 아래는 예시이며 실제 결제일과 메시지 ID를 사용한다. 첫 명령은 검증만 한다. 두 번째는 같은 봇·채널·결제일·기존 형식이 일치하는 공지 한 건을 등록하고 버튼을 지운다. D−7과 D−3 각각 실행한다. 공지 등록이 실패한 경우에도 이미 생성된 메시지 ID로 복구한다.

```sh
BILLING_SERVICE=claude uv run python -m src.link_notice 2027-01-30 MESSAGE_ID
BILLING_SERVICE=claude uv run python -m src.link_notice 2027-01-30 MESSAGE_ID --apply
```

기존 메시지에 있던 자가 신고는 확인된 입금으로 승격하지 않는다. 이전 공지의 버튼이 남아 있어도 새 Worker는 입력을 거절한다.

## GitHub Actions 운영 배포

main의 Deploy billing console 수동 실행을 우선 사용한다. CF_DEPLOY_TOKEN이 있으면 Worker 배포에 사용하며 미등록 시 CF_API_TOKEN을 사용한다. KV 읽기·쓰기는 기존 CF_API_TOKEN을 사용한다. CONSOLE_PASSWORD는 별도 GitHub Actions Secret이다. 인증된 콘솔 응답 확인 후 공유 채널의 /status와 최근 100개 메시지 중 현재 결제월 Claude 봇 공지만 전환한다. 다른 명령은 일괄 교체하지 않는다. 과거 회차는 자동으로 변경하지 않는다.
