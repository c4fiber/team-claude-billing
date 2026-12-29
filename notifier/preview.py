"""ntdcoworks 두 구독 월 회비 검산. 네트워크 호출 없음."""
import argparse
import json
import math
from pathlib import Path
from src.calculator import calculate_billing

PLAN = json.loads((Path(__file__).resolve().parents[1] / "data/ntdcoworks-chatgpt.json").read_text())


CLAUDE = json.loads((Path(__file__).resolve().parents[1] / "data/ntdcoworks-claude.json").read_text())


def preview(rate, carryover=0, service="chatgpt"):
    if not math.isfinite(rate) or rate <= 0 or carryover < 0:
        raise ValueError("환율은 양수, 이월액은 0 이상이어야 합니다")
    if service == "claude":
        values = {k: v for k, v in CLAUDE.items() if k != "billing_day"}
        return calculate_billing(rate, carryover_krw=carryover, **values)
    return calculate_billing(rate, PLAN["seats"], 0, PLAN["price_usd"], 0,
                             PLAN["vat_rate"], PLAN["safety_margin"], carryover)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("rate", type=float, help="원/달러 환율")
    parser.add_argument("--carryover", type=int, default=0, help="이월액(원)")
    parser.add_argument("--service", choices=("claude", "chatgpt"), default="chatgpt")
    args = parser.parse_args()
    calc = preview(args.rate, args.carryover, args.service)
    plan, label = (CLAUDE, "Claude Team") if args.service == "claude" else (PLAN, "ChatGPT Business")
    print(f"ntdcoworks · {label} · 매월 {plan['billing_day']}일")
    print(f"VAT 포함 ${calc.total_usd:.2f} · 환율 {args.rate:,}원 · 여유 {calc.safety_margin:.0%} · 이월 {args.carryover:,}원")
    for tier in (calc.standard, calc.premium):
        if tier.seat_count:
            print(f"{tier.tier_name} 1인 {tier.per_person_krw:,}원 × {tier.seat_count}명")
    print(f"총 모금액 {calc.total_collected_krw:,}원")
