"""중앙 설정.

환경변수에서 비밀값과 운영 파라미터를 읽고,
도메인 설정(시트 구성, 시트별 가격)은 KV에서 읽습니다 (Workers와 SSoT 공유).

KV 키 구조:
    config:standard_seats     — Standard 시트 수 (예: "3")
    config:premium_seats      — Premium 시트 수 (예: "2")
    config:standard_price_usd — Standard 시트 월 가격 USD (예: "25")
    config:premium_price_usd  — Premium 시트 월 가격 USD (예: "125")
"""

from __future__ import annotations

import os
import json
import math
from dataclasses import dataclass

from .kv_reader import _fetch_kv_value, fetch_config_int, fetch_config_float


@dataclass(frozen=True)
class RateConfig:
    # Discord
    bot_token: str
    channel_id: str

    # Cloudflare Workers KV (입금 현황 + 도메인 설정)
    cf_account_id: str
    cf_kv_namespace_id: str
    cf_api_token: str

    # 한국수출입은행 환율 API
    koreaexim_api_key: str

    @classmethod
    def from_env(cls) -> RateConfig:
        return cls(
            bot_token=os.environ["DISCORD_BOT_TOKEN"],
            channel_id=os.environ["DISCORD_CHANNEL_ID"],
            cf_account_id=os.environ["CF_ACCOUNT_ID"],
            cf_kv_namespace_id=os.environ["CF_KV_NAMESPACE_ID"],
            cf_api_token=os.environ["CF_API_TOKEN"],
            koreaexim_api_key=os.environ["KOREAEXIM_API_KEY"],
        )


@dataclass(frozen=True)
class Config(RateConfig):
    # 시트 구성 — KV의 config:* 키에서 읽음 (Workers와 SSoT)
    standard_seats: int = 5
    premium_seats: int = 0
    standard_price_usd: int = 25
    premium_price_usd: int = 125

    # 운영 파라미터 — KV의 config:* 키에서 읽음 (서비스별 좌석 및 요금 workflow로 변경)
    vat_rate: float = 0.10       # 한국 부가세 10%
    safety_margin: float = 0.05  # 5% 안전 마진
    billing_day: int = 15        # 매월 결제일

    service: str = "claude"

    @property
    def label(self):
        return "ChatGPT Business" if self.service == "chatgpt" else "Claude Team"

    @property
    def rate_key(self):
        return f"fx:locked_rate:{self.service}"

    @classmethod
    def from_env(cls) -> Config:
        """환경변수와 KV에서 설정을 로드합니다.

        - 비밀값/운영 파라미터: 환경변수
        - 시트 구성/가격: KV의 config:* 키
        """
        def req(name: str) -> str:
            v = os.environ.get(name)
            if not v:
                raise RuntimeError(f"환경변수 {name}이 설정되지 않았습니다.")
            return v

        cf_account_id = req("CF_ACCOUNT_ID")
        cf_kv_namespace_id = req("CF_KV_NAMESPACE_ID")
        cf_api_token = req("CF_API_TOKEN")

        service = os.getenv("BILLING_SERVICE", "claude")
        if service not in ("claude", "chatgpt"):
            raise ValueError("Unknown BILLING_SERVICE")
        if service == "chatgpt":
            raw = _fetch_kv_value(cf_account_id, cf_kv_namespace_id, cf_api_token, "config:chatgpt")
            if not raw:
                raise ValueError("config:chatgpt 설정을 확인하세요")
            values = json.loads(raw)
            for key in ("seats", "billing_day"):
                if type(values[key]) is not int or values[key] <= 0:
                    raise ValueError(key)
            if values["billing_day"] > 31:
                raise ValueError("billing_day")
            for key in ("price_usd", "vat_rate", "safety_margin"):
                value = values[key]
                if type(value) not in (float, int) or not math.isfinite(value) or value < 0:
                    raise ValueError(key)
            if not values["price_usd"] or max(values["vat_rate"], values["safety_margin"]) > 1:
                raise ValueError("단가 또는 비율 오류")
            return cls(
                bot_token=os.getenv("DISCORD_BOT_TOKEN", ""),
                channel_id=os.getenv("DISCORD_CHANNEL_ID", ""),
                cf_account_id=cf_account_id, cf_kv_namespace_id=cf_kv_namespace_id,
                cf_api_token=cf_api_token, koreaexim_api_key=req("KOREAEXIM_API_KEY"),
                service=service, standard_seats=values["seats"], premium_seats=0,
                standard_price_usd=values["price_usd"], premium_price_usd=0,
                vat_rate=values["vat_rate"], safety_margin=values["safety_margin"],
                billing_day=values["billing_day"],
            )

        # KV에서 시트 구성과 가격을 일괄 조회
        # 운영 시 변경: docs/OPERATIONS.md 참고
        standard_seats = fetch_config_int(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "standard_seats", fallback=5,
        )
        premium_seats = fetch_config_int(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "premium_seats", fallback=0,
        )
        standard_price = fetch_config_int(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "standard_price_usd", fallback=25,
        )
        premium_price = fetch_config_int(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "premium_price_usd", fallback=125,
        )

        # 운영 파라미터: KV 우선, 없으면 코드 기본값.
        # GitHub Variables(VAT_RATE 등)는 더 이상 사용하지 않음 — KV와 이중 소스로
        # 값이 어긋나는 것을 방지하기 위해 서비스별 좌석 및 요금 workflow로만 변경합니다.
        # KV 키: config:vat_rate, config:safety_margin, config:billing_day
        vat_rate = fetch_config_float(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "vat_rate", fallback=0.10,
        )
        safety_margin = fetch_config_float(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "safety_margin", fallback=0.05,
        )
        billing_day = fetch_config_int(
            cf_account_id, cf_kv_namespace_id, cf_api_token,
            "billing_day", fallback=15,
        )

        return cls(
            bot_token=req("DISCORD_BOT_TOKEN"),
            channel_id=req("DISCORD_CHANNEL_ID"),
            cf_account_id=cf_account_id,
            cf_kv_namespace_id=cf_kv_namespace_id,
            cf_api_token=cf_api_token,
            koreaexim_api_key=req("KOREAEXIM_API_KEY"),
            standard_seats=standard_seats,
            premium_seats=premium_seats,
            standard_price_usd=standard_price,
            premium_price_usd=premium_price,
            vat_rate=vat_rate,
            safety_margin=safety_margin,
            billing_day=billing_day,
        )

    @property
    def total_seats(self) -> int:
        """전체 시트 수."""
        return self.standard_seats + self.premium_seats

    @property
    def total_usd(self) -> float:
        """부가세 포함 전체 USD 청구액."""
        subtotal = (
            self.standard_seats * self.standard_price_usd
            + self.premium_seats * self.premium_price_usd
        )
        return subtotal * (1 + self.vat_rate)
