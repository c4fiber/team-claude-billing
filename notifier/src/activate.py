"""Check the shared Discord channel. Only update billing notices after Worker verification."""
import os
import calendar
from datetime import date, datetime
from zoneinfo import ZoneInfo

import httpx

from .config import Config
from .discord_client import DISCORD_API
from .link_notice import parse_notice, save_notice


def sync_status(client, app, guild, apply):
    spec = {"name":"status","description":"회차별 입금 확인 현황을 조회합니다.",
            "options":[{"type":3,"name":"cycle","required":True,
                        "description":"공지 하단 회차 예시 chatgpt:2027-01-27"}]}
    base = f"{DISCORD_API}/applications/{app}"
    def verify(path):
        current = client.get(path).raise_for_status().json()
        assert any(c["name"] == "status" and any(
            opt["name"] == "cycle" and opt.get("required") for opt in c.get("options", [])
        ) for c in current), "Missing /status cycle"
        print("Discord /status cycle registration verified")

    for path in (f"{base}/guilds/{guild}/commands",f"{base}/commands"):
        cmds = client.get(path).raise_for_status().json()
        match = next((c for c in cmds if c["name"]=="status" and c["type"]==1), None)
        if match:
            if apply:
                client.patch(path+"/"+match["id"],json=spec).raise_for_status()
                verify(path)
            return
    if apply:
        client.post(f"{base}/guilds/{guild}/commands",json=spec).raise_for_status()
        verify(f"{base}/guilds/{guild}/commands")


def main():
    apply=os.environ.get("APPLY_DISCORD")=="yes"
    cfg=Config.from_env()
    today=datetime.now(ZoneInfo("Asia/Seoul")).date()
    due=date(today.year,today.month,min(cfg.billing_day,calendar.monthrange(today.year,today.month)[1]))
    channel=f"{DISCORD_API}/channels/{cfg.channel_id}"
    with httpx.Client(headers={"Authorization":"Bot "+cfg.bot_token},timeout=15) as client:
        bot=client.get(DISCORD_API+"/users/@me").raise_for_status().json()["id"]
        guild=client.get(channel).raise_for_status().json()["guild_id"]
        app=client.get(DISCORD_API+"/oauth2/applications/@me").raise_for_status().json()
        endpoint=(app.get("interactions_endpoint_url") or "").rstrip("/")
        from urllib.parse import urlparse
        print("Discord interactions endpoint:",urlparse(endpoint).hostname or "unset")
        sync_status(client,bot,guild,apply)
        print("Shared channel and status command checked")
        messages=client.get(channel+"/messages",params={"limit":100}).raise_for_status().json()
        refs=[]
        for msg in messages:
            if msg["author"]["id"]!=bot or not msg.get("embeds"):
                continue
            buttons={b.get("custom_id","").split(":")[0] for row in msg.get("components",[])
                     for b in row.get("components",[])}
            if not buttons.intersection({"mark_paid","unmark_paid"}):
                continue
            try:
                refs.append(parse_notice(msg,bot,cfg.channel_id,cfg.service,due))
            except (KeyError,ValueError):
                continue
        print("Current billing notices with legacy buttons:",len(refs))
        if apply:
            for ref in refs:
                save_notice(client,cfg,due,ref)
            print("Legacy billing notices updated:",len(refs))


if __name__=="__main__":
    main()
