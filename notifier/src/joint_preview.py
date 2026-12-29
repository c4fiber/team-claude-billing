"""Two-service monthly reconciliation input, without Discord or KV writes."""
import json
import os
from datetime import date, datetime
from pathlib import Path
from .config import Config
from .main import KST, preview_calculation


def joint(today: date):
    result = {}
    for service in ("claude", "chatgpt"):
        os.environ["BILLING_SERVICE"] = service
        cfg = Config.from_env()
        due, rate, locked, calc = preview_calculation(cfg,today)
        if result.get("month", due.isoformat()[:7]) != due.isoformat()[:7]:
            raise ValueError("두 서비스의 다음 결제월이 다릅니다. 같은 회차에서 실행하세요.")
        result["month"] = due.isoformat()[:7]
        result[service] = {"due":due.isoformat(), "locked":locked is not None,
                           "rate":locked if locked is not None else rate}
        if service == "claude":
            result.update(standard=calc.standard.per_person_krw,premium=calc.premium.per_person_krw)
        else:
            result["business"] = calc.standard.per_person_krw
    return result


if __name__ == "__main__":
    output = json.dumps(joint(datetime.now(KST).date()),indent=2)
    Path("monthly-fees.json").write_text(output)
    print(output)
