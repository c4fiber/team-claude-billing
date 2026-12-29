# ntdcoworks · AI 구독 운영

[관리자 콘솔](https://team-claude-billing.ntdcoworks.com/admin) · [월별 인수인계](docs/OPERATIONS.md) · [업무 흐름도](docs/FLOW.md) · [배포와 복구](docs/INTEGRATED.md)

## 어떤 GitHub Action을 써야 하나?

**Schedule (Auto)**는 결제 일정에 맞춰 회비를 계산하고 공지한다. **Rate Graph**는 관리자가 지금 공용 USD/KRW 그래프를 보내고 싶을 때 한 번 실행한다. 두 작업은 같은 Python 그래프 생성 코드를 사용하며 서로를 호출하지 않는다.

| 작업 | 실행 시점과 대상 | Discord와 데이터에 미치는 영향 |
|---|---|---|
| [Schedule (Auto)](https://github.com/c4fiber/team-claude-billing/actions/workflows/schedule.yml) | 매일 한국 09시 예약. Claude와 ChatGPT 각각 날짜 판정 | 1일 월간 보고, 결제 7일 전 그래프와 회비 공지, 3일 전 회비 재공지. 다른 날 발송 없음. 회차 환율과 공지 ID 저장 |
| [Rate Graph](https://github.com/c4fiber/team-claude-billing/actions/workflows/rate-graph.yml) | 수동 · 구독 선택 없음 | 공용 채널에 1개월·3개월 그래프를 한 번 발송하고 공통 환율 캐시를 갱신. 회비·고정 환율·입금 기록은 그대로 유지 |
| [Manual Override](https://github.com/c4fiber/team-claude-billing/actions/workflows/manual.yml) | 수동 · 검산 또는 누락 공지 복구 | dry-run은 발송 없음. both는 검산 전용. billing-alert와 monthly-report는 실제 공지 발송 |
| [Claude Team · 좌석 및 요금](https://github.com/c4fiber/team-claude-billing/actions/workflows/update-config.yml) | 수동 · Standard와 Premium | preview는 조회, apply는 Claude 설정만 변경. 채널 발송 없음 |
| [ChatGPT Business · 좌석 및 요금](https://github.com/c4fiber/team-claude-billing/actions/workflows/update-chatgpt.yml) | 수동 · Business | preview는 조회, apply는 ChatGPT 설정만 변경. 채널 발송 없음 |
| [Deploy billing console](https://github.com/c4fiber/team-claude-billing/actions/workflows/deploy.yml) | 담당 개발자 · Worker나 콘솔 변경 시 | 빌드·배포·인증 검사 후 Discord 명령과 해당 월 기존 공지를 전환. verify_only도 Discord 설정을 변경할 수 있음 |
| [_Temp Domain Check](https://github.com/c4fiber/team-claude-billing/actions/workflows/_tmp-domain-check.yml) | 수동 · 도메인 장애 진단 | 도메인 GET과 서명 없는 POST의 응답 확인. 콘솔 로그인·발송 검증은 별도 |

**그래프가 이미 올라왔다면** D−7 공지의 정상 동작일 수 있다. 그래프를 다시 보려면 Discord에서 `/rate`를 먼저 사용한다. Rate Graph를 실행할 때마다 새 그래프 메시지가 올라간다. 회비 공지가 누락됐을 때는 Manual Override를 쓴다.

## 오늘 처음 맡았다면

1. [멤버 등록과 시트 확인](docs/OPERATIONS.md#members)부터 시작한다. 실명 명부는 공개 저장소에 올리지 않는다.
2. [일정표와 대조 순서](docs/OPERATIONS.md#month)를 따라 공용 통장 한 달치를 두 서비스에 배정한다. 참여자는 송금만 한다.
3. [예외 처리](docs/OPERATIONS.md#exceptions) 후 [서비스별 마감](docs/OPERATIONS.md#close)을 진행한다. 공지의 입금 확인과 실제 구독 결제 성공은 별개다.

[신규 환경 구축](docs/SETUP.md) · [비공개 마감표용 빈 양식](docs/closing-template.csv) · [가상 멤버 예시](docs/members-example.json)
