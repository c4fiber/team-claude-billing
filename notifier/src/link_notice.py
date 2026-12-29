"""Register a specific existing billing notice. Defaults to a read-only preview."""
import argparse
import json
import re
from datetime import date

import httpx

from .config import Config
from .discord_client import DISCORD_API, _render_deposit_status
from .kv_reader import fetch_current_deposits
from .kv_writer import put_kv_value


def parse_notice(msg, bot_id, channel, service, due):
    if msg["author"]["id"] != bot_id or msg["channel_id"] != channel or len(msg["embeds"]) != 1:
        raise ValueError("지정 채널의 봇 공지만 연결할 수 있습니다.")
    source = msg["embeds"][0]
    label = "Claude Team" if service == "claude" else "ChatGPT Business"
    title = source["title"]
    prefix = f"💰 {label} · "
    if service == "claude" and title.startswith("💰 "+str(due.year)+"년"):
        prefix = "💰 "
    if not re.fullmatch(re.escape(prefix+due.strftime("%Y년 %m월 %d일"))+r" 결제 알림 \(D-[37]\)",title):
        raise ValueError("구독 또는 결제일 불일치")
    if not any(f["name"]=="현재 입금 현황" for f in source["fields"]):
        raise ValueError("입금 필드 누락")
    seats, fees = {}, {}
    tiers = ["Standard","Premium"] if service=="claude" else ["Business"]
    for tier in tiers:
        m = re.search(r"\*\*"+tier+r" \((\d+)명\)\*\*: 인당 `([\d,]+)원`",source["description"])
        seats[tier.lower()] = int(m[1]) if m else 0
        fees[tier.lower()] = int(m[2].replace(",","")) if m else 0
    if not sum(seats.values()):
        raise ValueError("좌석 수 확인 실패")
    cycle = f"{service}:{due.isoformat()}"
    embed = {k: source[k] for k in ("title","description","color","fields")}
    embed["footer"]={"text":cycle+" • 송금 후 별도 신고 없이 대조 결과가 반영됩니다"}
    return dict(cycle=cycle,channel=channel,message=msg["id"],embed=embed,fees=fees,seats=seats)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("date",type=date.fromisoformat)
    parser.add_argument("message")
    parser.add_argument("--apply",action="store_true")
    args=parser.parse_args()
    cfg=Config.from_env()
    if not args.message.isdigit() or not cfg.channel_id.isdigit():
        parser.error("채널과 메시지 ID 확인 필요")
    url=f"{DISCORD_API}/channels/{cfg.channel_id}/messages/{args.message}"
    with httpx.Client(headers={"Authorization":"Bot "+cfg.bot_token},timeout=10) as client:
        bot=client.get(DISCORD_API+"/users/@me").raise_for_status().json()
        msg=client.get(url).raise_for_status().json()
        ref=parse_notice(msg,bot["id"],cfg.channel_id,cfg.service,args.date)
        print(ref["cycle"],ref["message"],ref["seats"],ref["fees"])
        if not args.apply:
            return
        save_notice(client,cfg,args.date,ref)


def save_notice(client,cfg,due,ref):
    url=f"{DISCORD_API}/channels/{cfg.channel_id}/messages/{ref['message']}"
    auth=(cfg.cf_account_id,cfg.cf_kv_namespace_id,cfg.cf_api_token)
    snapshot=fetch_current_deposits(*auth,cycle=ref["cycle"])
    for field in ref["embed"]["fields"]:
        if field["name"]=="현재 입금 현황":
            field["value"]=_render_deposit_status(snapshot,sum(ref["seats"].values()))
    key=f"notice:{due:%Y-%m}:{cfg.service}:{ref['message']}"
    put_kv_value(*auth,key,json.dumps(ref,ensure_ascii=False))
    client.patch(url,json={"embeds":[ref["embed"]],"components":[],
                           "allowed_mentions":{"parse":[]}}).raise_for_status()


if __name__=="__main__":
    main()
