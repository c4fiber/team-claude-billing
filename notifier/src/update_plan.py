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


def prepare(service, fields, current):
    """Map the fixed service form to its existing KV schema."""
    fields = dict(fields)
    mode = fields.pop("mode", "preview")
    if mode not in ("preview", "apply") or service not in ("claude", "chatgpt"):
        raise ValueError("잘못된 서비스 또는 실행 모드")
    allowed = {key:key for key in NAMES} if service == "claude" else {
        "business_seats":"standard_seats", "business_price_usd":"standard_price_usd",
        "billing_day":"billing_day", "vat_rate":"vat_rate", "safety_margin":"safety_margin",
    }
    if fields.keys() - allowed.keys():
        raise ValueError("다른 구독의 설정 항목이 포함되어 있습니다")
    values = {allowed[k]:v for k,v in fields.items() if str(v).strip()}
    if mode == "preview" and not values:
        return mode, {}, current
    writes = changes(service, values, current)
    if service == "chatgpt":
        after = json.loads(writes["config:chatgpt"])
    else:
        after = {**current, **{k.removeprefix("config:"):v for k,v in writes.items()}}
        if int(after.get("standard_seats", 0)) + int(after.get("premium_seats", 0)) < 1:
            raise ValueError("Claude 전체 좌석은 1개 이상이어야 합니다")
    return mode, writes, after


def main():
    env = os.environ
    service = env["BILLING_SERVICE"]
    account, namespace, token = env["CF_ACCOUNT_ID"], env["CF_KV_NAMESPACE_ID"], env["CF_API_TOKEN"]
    base = f"https://api.cloudflare.com/client/v4/accounts/{account}/storage/kv/namespaces/{namespace}/values/"
    current = {}
    keys = ["chatgpt"] if service == "chatgpt" else NAMES
    with httpx.Client(headers={"Authorization":f"Bearer {token}"}, timeout=10) as client:
        for key in keys:
            response = client.get(base+"config:"+key)
            if response.status_code == 404:
                continue
            response.raise_for_status()
            if service == "chatgpt":
                current = response.json()
            else:
                current[key] = response.text.strip()
    mode, writes, after = prepare(service, json.loads(env["PLAN_INPUTS"]), current)
    label = "Claude Team" if service == "claude" else "ChatGPT Business"
    summary = [f"## {label} · {mode}", "", "| 항목 | 현재 | 변경안 |", "|---|---:|---:|"]
    for key in (NAMES if service == "claude" else CHAT.values()):
        name = "business_"+key if key in ("seats","price_usd") else key
        summary.append(f"| {name} | {current.get(key, '미등록')} | {after.get(key, '미등록')} |")
    if mode == "apply":
        for key,value in writes.items():
            put_kv_value(account,namespace,token,key,value)
        summary.append("\n적용 완료 · 다음 실행에서 확인하세요.")
    else:
        summary.append("\n미리보기 · KV 변경 없음")
    report = "\n".join(summary)
    print(report)
    if env.get("GITHUB_STEP_SUMMARY"):
        with open(env["GITHUB_STEP_SUMMARY"], "a", encoding="utf8") as out:
            print(report, file=out)


if __name__ == "__main__":
    main()
