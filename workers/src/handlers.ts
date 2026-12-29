import {
  DiscordInteraction,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
} from './types';
import { confirmedStatus } from './settlement';
import { ConfigStore, FxRateSnapshot } from './config_store';
import { addDestinationAddress, createRoutingRule } from './email_routing';

export interface Env {
  DISCORD_PUBLIC_KEY: string;
  DISCORD_BOT_TOKEN: string;
  DISCORD_APP_ID: string;
  DEPOSITS_KV: KVNamespace;
  ASSETS: Fetcher;
  CONSOLE_PASSWORD?: string;
  TIMEZONE?: string;
  // 이메일 라우팅 자동화 (선택 — 미설정 시 /add-member 비활성)
  CF_ZONE_ID?: string;
  CF_EMAIL_API_TOKEN?: string;
  // 시트 구성/가격은 KV의 config:* 키에서 읽음 (Workers와 Notifier 간 SSoT)
}

export async function handleInteraction(
  interaction: DiscordInteraction,
  env: Env,
): Promise<Response> {

  const configStore = new ConfigStore(env.DEPOSITS_KV);
  const user = interaction.member?.user ?? interaction.user;

  if (!user) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: '사용자 정보를 찾을 수 없습니다.', flags: MessageFlags.EPHEMERAL },
    });
  }

  if (interaction.type === InteractionType.MESSAGE_COMPONENT) return notice('입금 버튼은 종료되었습니다. 송금 후 별도 신고가 필요 없습니다.');
  // 슬래시 커맨드
  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    const cmdName = interaction.data?.name;

    if (cmdName === 'status') {
      const cycle = interaction.data?.options?.find(o => o.name === 'cycle')?.value;
      if (typeof cycle !== 'string' || !validCycle(cycle)) {
        return notice('공지 하단의 회차를 입력하세요. 예시 /status cycle:chatgpt:2027-01-15');
      }
      return notice(await confirmedStatus(env.DEPOSITS_KV, cycle));
    }
    if (cmdName === 'rate') {
      return await handleRate(configStore);
    }
    if (cmdName === 'help') {
      return await handleHelp();
    }
    if (cmdName === 'add-member') {
      return await handleAddMember(interaction, env, configStore);
    }
  }

  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content: '알 수 없는 명령입니다.', flags: MessageFlags.EPHEMERAL },
  });
}

function validCycle(cycle: string): boolean {
  if (!/^(claude|chatgpt):\d{4}-\d{2}-\d{2}$/.test(cycle)) return false;
  const date = cycle.split(':')[1];
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(date);
}

function notice(content: string): Response {
  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content, flags: MessageFlags.EPHEMERAL, allowed_mentions: { parse: [] } },
  });
}

async function handleRate(configStore: ConfigStore): Promise<Response> {
  const [snapshot, pngBytes] = await Promise.all([
    configStore.getFxLatestRate(),
    configStore.getRateGraph(),
  ]);

  // 데이터 없음
  if (!pngBytes && !snapshot) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: [
          '💹 **USD/KRW 환율 정보**',
          '',
          '아직 환율 데이터가 없습니다.',
          'GitHub Actions에서 **rate-graph** 워크플로우를 실행하면 갱신됩니다.',
        ].join('\n'),
        flags: MessageFlags.EPHEMERAL,
      },
    });
  }

  // PNG 그래프 + 통계 embed 응답
  if (pngBytes) {
    const volatility = snapshot
      ? (((snapshot.high_30d - snapshot.low_30d) / snapshot.avg_30d) * 100).toFixed(2)
      : null;

    const fields = snapshot
      ? [
          { name: '현재', value: `\`${snapshot.rate.toFixed(2)}\``, inline: true },
          { name: '30일 평균', value: `\`${snapshot.avg_30d.toFixed(2)}\``, inline: true },
          { name: '변동폭', value: `\`${volatility}%\``, inline: true },
          { name: '최고', value: `\`${snapshot.high_30d.toFixed(2)}\``, inline: true },
          { name: '최저', value: `\`${snapshot.low_30d.toFixed(2)}\``, inline: true },
          { name: '갱신일', value: snapshot.updated_at, inline: true },
        ]
      : [];

    const payload = {
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        flags: MessageFlags.EPHEMERAL,
        embeds: [
          {
            title: '📊 USD/KRW 환율 추이 (최근 30 영업일)',
            color: 0x378add,
            image: { url: 'attachment://fx_rate_graph.png' },
            fields,
            footer: { text: '한국수출입은행 매매기준율 기준' },
          },
        ],
        attachments: [{ id: 0, filename: 'fx_rate_graph.png' }],
      },
    };

    const form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    form.append('files[0]', new Blob([pngBytes], { type: 'image/png' }), 'fx_rate_graph.png');
    return new Response(form);
  }

  // fallback: PNG 없고 텍스트 스냅샷만 있을 때
  const volatility = (((snapshot!.high_30d - snapshot!.low_30d) / snapshot!.avg_30d) * 100).toFixed(2);
  const content = [
    '💹 **USD/KRW 환율 정보**',
    '',
    `현재: \`${snapshot!.rate.toFixed(2)}\``,
    `30일 평균: \`${snapshot!.avg_30d.toFixed(2)}\``,
    `최고: \`${snapshot!.high_30d.toFixed(2)}\`  최저: \`${snapshot!.low_30d.toFixed(2)}\``,
    `변동폭: \`${volatility}%\`  (${snapshot!.data_points}영업일 기준)`,
    `갱신일: ${snapshot!.updated_at}`,
  ].join('\n');

  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content, flags: MessageFlags.EPHEMERAL },
  });
}

async function handleHelp(): Promise<Response> {
  const content = [
    '📖 **사용 가능한 명령어**',
    '',
    '`/status` — 공지 하단 회차별 입금 확인 현황 조회',
    '`/rate` — 환율 안내',
    '`/add-member` — 이메일 라우팅 등록 (관리자 전용)',
    '`/help` — 이 도움말',
    '',
    '모임통장에 송금하면 관리자의 대조 후 공지에 반영됩니다.',
  ].join('\n');

  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content, flags: MessageFlags.EPHEMERAL },
  });
}

async function handleAddMember(
  interaction: DiscordInteraction,
  env: Env,
  configStore: ConfigStore,
): Promise<Response> {
  // 관리자 권한 확인 (Administrator 비트: 0x8)
  const perms = BigInt(interaction.member?.permissions ?? '0');
  if ((perms & BigInt(0x8)) === BigInt(0)) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: '⛔ 관리자만 사용할 수 있는 커맨드입니다.', flags: MessageFlags.EPHEMERAL },
    });
  }

  if (!env.CF_ZONE_ID || !env.CF_EMAIL_API_TOKEN) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: '⚠️ `CF_ZONE_ID` 또는 `CF_EMAIL_API_TOKEN` Workers 시크릿이 설정되지 않았습니다.',
        flags: MessageFlags.EPHEMERAL,
      },
    });
  }

  const options = interaction.data?.options ?? [];
  const prefix = options.find((o) => o.name === 'prefix')?.value as string | undefined;
  const destEmail = options.find((o) => o.name === 'email')?.value as string | undefined;

  if (!prefix || !destEmail) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: { content: '⚠️ `prefix`와 `email` 옵션이 모두 필요합니다.', flags: MessageFlags.EPHEMERAL },
    });
  }

  const domain = await configStore.get('email_domain');
  if (!domain) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: '⚠️ KV에 `config:email_domain`이 설정되지 않았습니다.\n`wrangler kv key put "config:email_domain" "yourdomain.com" --remote` 로 등록하세요.',
        flags: MessageFlags.EPHEMERAL,
      },
    });
  }

  const fromAddress = `${prefix}@${domain}`;

  // 1. 목적지 이메일 등록
  const destResult = await addDestinationAddress(env.CF_ZONE_ID, env.CF_EMAIL_API_TOKEN, destEmail);
  if (!destResult.success) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: `❌ 목적지 이메일 등록 실패: ${destResult.message}`,
        flags: MessageFlags.EPHEMERAL,
      },
    });
  }

  // 2. 라우팅 규칙 생성
  const ruleResult = await createRoutingRule(env.CF_ZONE_ID, env.CF_EMAIL_API_TOKEN, fromAddress, destEmail);
  if (!ruleResult.success) {
    return jsonResponse({
      type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
      data: {
        content: `❌ 라우팅 규칙 생성 실패: ${ruleResult.message}`,
        flags: MessageFlags.EPHEMERAL,
      },
    });
  }

  const lines = [
    `✅ 이메일 라우팅 등록 완료`,
    `\`${fromAddress}\` → \`${destEmail}\``,
  ];

  if (ruleResult.alreadyExists) {
    lines.push('ℹ️ 라우팅 규칙이 이미 존재합니다.');
  }
  if (!destResult.alreadyExists) {
    lines.push(`\n📧 **${destEmail}** 으로 Cloudflare 인증 이메일이 발송되었습니다.`);
    lines.push('인증 완료 후 라우팅이 활성화됩니다.');
  }

  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content: lines.join('\n'), flags: MessageFlags.EPHEMERAL },
  });
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  });
}
