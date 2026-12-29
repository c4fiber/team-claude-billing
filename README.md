# ntdcoworks 구독 관리

[운영과 배포, 기존 공지 전환](docs/INTEGRATED.md)

GitHub Actions가 Claude Team과 ChatGPT Business 회비 공지를 보내고 채널·메시지 ID와 좌석별 회비를 KV에 기록한다. 관리자는 Worker의 /admin에서 월별 캡처를 대조한다. Worker가 확인 내역을 KV에 저장한 뒤 같은 달 각 서비스의 공지를 수정한다. 참여자에게는 입금 신고 버튼이 없다.

- notifier/ — 계산, 공지 발송, 이전 공지 연결
- workers/ — 관리자 인증, 저장, Discord 공지 갱신과 슬래시 명령
- tools/ocr/ — 캡처 판독과 콘솔 빌드
- .github/workflows/ — 예약 및 수동 작업

기존 SETUP.md와 OPERATIONS.md의 버튼과 월별 신고 절차는 이전 버전용이다. 새 배포에는 통합 운영 지침을 사용한다.
