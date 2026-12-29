"""Validate workflow inputs before applying service-specific KV changes."""
import json
import math
import os
import httpx

from .kv_writer import put_kv_value

NAMES = ("standard_seats", "standard_price_usd", "premium_seats", "premium_price_usd",
         "vat_rate", "safety_margin", "billing_day")
CHAT = {"standard_seats":"seats", "standard_price_usd":"price_usd",
        "vat_rate":"vat_rate", "safety_margin":"safety_margin", "billing_day":"billing_day"}


def number(name, text):
    value = float(text) if name in ("vat_rate", "safety_margin") else int(text)
    if not math.isfinite(value) or value < 0:
        raise ValueError(name)
    if name in ("vat_rate","safety_margin") and value > 1:
        raise ValueError(name)
    if name == "billing_day" and not 1 <= value <= 31:
        raise ValueError(name)
    if name.endswith("price_usd") and not value:
        raise ValueError(name)
    return value


def changes(service, fields, current):
    if service not in ("claude","chatgpt"):
        raise ValueError("unknown service")
    updates = {key:number(key, str(fields[key])) for key in NAMES
               if key in fields and str(fields[key]).strip()}
    if not updates:
        raise ValueError("변경값을 입력하세요")
    if service == "claude":
        return {"config:"+key:str(value) for key,value in updates.items()}
    if updates.keys() - CHAT.keys():
        raise ValueError("ChatGPT에는 Premium을 입력할 수 없습니다")
    plan = dict(current)
    plan.update({CHAT[key]:v for key,v in updates.items()})
    if not set(CHAT.values()).issubset(plan):
        raise ValueError("최초 등록 시 일반 좌석 수, 단가, 결제일, 세율, 여유율을 모두 입력하세요")
    for key,target in CHAT.items():
        plan[target] = number(key, str(plan[target]))
    if not plan["seats"]:
        raise ValueError("ChatGPT 좌석은 1개 이상이어야 합니다")
    return {"config:chatgpt":json.dumps(plan)}


def main():
    env = os.environ
    service = env["BILLING_SERVICE"]
    account, namespace, token = env["CF_ACCOUNT_ID"], env["CF_KV_NAMESPACE_ID"], env["CF_API_TOKEN"]
    current = {}
    if service == "chatgpt":
        url = f"https://api.cloudflare.com/client/v4/accounts/{account}/storage/kv/namespaces/{namespace}/values/config:chatgpt"
        response = httpx.get(url,headers={"Authorization":f"Bearer {token}"},timeout=10)
        if response.status_code != 404:
            response.raise_for_status()
            current = response.json()
    for key,value in changes(service,json.loads(env["PLAN_INPUTS"]),current).items():
        print(service,key,value)
        put_kv_value(account,namespace,token,key,value)


if __name__ == "__main__":
    main()
