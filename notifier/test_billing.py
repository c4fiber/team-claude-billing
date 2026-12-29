import json
import os
import unittest
from datetime import date
from unittest.mock import patch
from src import main
from src.config import Config

ENV = dict.fromkeys(("CF_ACCOUNT_ID", "CF_API_TOKEN", "CF_KV_NAMESPACE_ID", "DISCORD_BOT_TOKEN",
                     "KOREAEXIM_API_KEY", "DISCORD_CHANNEL_ID"), "test")
PLAN = dict(seats=3, price_usd=20, billing_day=8, vat_rate=0.1, safety_margin=0.05)


@patch.dict(os.environ, dict(ENV, BILLING_SERVICE="chatgpt"), clear=True)
class BillingTests(unittest.TestCase):
    def test_invalid(self):
        for raw in [None, json.dumps(dict(PLAN, seats=0)), json.dumps(dict(PLAN,billing_day=32))]:
            with patch("src.config._fetch_kv_value", return_value=raw), self.assertRaises(ValueError):
                Config.from_env()

    def test_notifications(self):
        for service in ["chatgpt", "claude"]:
            os.environ["BILLING_SERVICE"] = service
            with (patch("src.config._fetch_kv_value", return_value=json.dumps(PLAN)),
                  patch("src.config.fetch_config_int", side_effect=lambda *a, fallback: fallback),
                  patch("src.config.fetch_config_float", return_value=0.1)):
                os.environ["DISCORD_CHANNEL_ID"] = "12345"
                cfg = Config.from_env()
                self.assertEqual(cfg.channel_id, "12345")
            day = date(2027,1,cfg.billing_day-7)
            cycle = f"{service}:2027-01-{cfg.billing_day:02}"
            with (patch("src.main.fetch_usd_krw_rate",return_value=1400),
                  patch("src.kv_reader._fetch_kv_value", return_value=None) as read,
                  patch("src.main.put_kv_value") as write,
                  patch("src.main._send_rate_graphs"),
                  patch("src.discord_client._post_message", return_value={"id":"123"}) as post):
                main.run_auto(cfg,day)
                self.assertEqual(write.call_args_list[0].args[3], "fx:locked_rate:"+service)
                self.assertEqual(read.call_args.args[3], "settlement:2027-01")
                self.assertEqual(post.call_args.args[1], "12345")
                msg = post.call_args.args[2]
                self.assertIn(cfg.label,msg["embeds"][0]["title"])
                self.assertEqual(msg["components"], [])
                self.assertEqual(write.call_args.args[3], f"notice:2027-01:{service}:123")
                self.assertEqual(json.loads(write.call_args.args[4])["cycle"], cycle)
                self.assertNotIn("입금완료", str(msg))
                post.reset_mock()
                main.run_auto(cfg,date(2027,1,cfg.billing_day-3))
                post.assert_called_once()

    def test_cross_month(self):
        self.assertEqual(main.next_billing_date(date(2026,12,29),5), date(2027,1,5))

    def test_ntdcoworks(self):
        from preview import preview, PLAN
        self.assertEqual(PLAN["billing_day"], 27)
        calc = preview(1400)
        self.assertAlmostEqual(calc.total_usd, 82.5)
        self.assertEqual(calc.standard.per_person_krw, 39700)
        self.assertEqual(calc.total_collected_krw, 119100)
        self.assertEqual(preview(1400, 3000).total_collected_krw, 116100)

    def test_no_channel(self):
        del os.environ["DISCORD_CHANNEL_ID"]
        del os.environ["DISCORD_BOT_TOKEN"]
        with (patch("src.config._fetch_kv_value", return_value=json.dumps(PLAN)),
              patch("src.main.run_dry_run",return_value=0) as dry,
              patch("src.main.run_auto") as auto):
            with patch("sys.argv", ["main", "--mode", "dry-run"]):
                self.assertEqual(main.main(),0)
                self.assertEqual(dry.call_args.args[0].channel_id, "")
            with patch("sys.argv", ["main", "--mode", "auto"]):
                self.assertEqual(main.main(),1)
                auto.assert_not_called()

    def test_claude_december(self):
        from preview import preview
        calc = preview(1337.6, service="claude")
        self.assertEqual(calc.standard.per_person_krw, 37600)
        self.assertEqual(calc.premium.per_person_krw, 187600)
        self.assertEqual(calc.total_collected_krw, 262800)
        self.assertEqual(main.next_billing_date(date(2027,2,20),30),date(2027,2,28))


class ReconciliationTests(unittest.TestCase):
    def test_existing_notice(self):
        from src.link_notice import parse_notice
        msg=dict(author={"id":"22"},channel_id="1",id="12",embeds=[dict(
            title="💰 2027년 01월 30일 결제 알림 (D-7)",color=1,
            fields=[dict(name="현재 입금 현황",value="old")],
            description="**Standard (2명)**: 인당 `37,600원`\n**Premium (1명)**: 인당 `187,600원`")])
        args=("1","claude",date(2027,1,30))
        ref=parse_notice(msg,"22",*args)
        self.assertEqual(ref["fees"],{"standard":37600,"premium":187600})
        with self.assertRaises(ValueError):
            parse_notice(msg,"33",*args)
        with self.assertRaises(ValueError):
            parse_notice(msg,"22","1","chatgpt",date(2027,1,30))

    def test_followup_reads_only_own_members(self):
        from src.kv_reader import fetch_current_deposits
        data={"members":{"claude":[{"name":"alpha","paid":True}],
                         "chatgpt":[{"name":"beta","paid":False}]}}
        with patch("src.kv_reader._fetch_kv_value",return_value=json.dumps(data)):
            result=fetch_current_deposits("","","","claude:2027-01-30")
            self.assertEqual(result.paid_users,["alpha"])
            self.assertEqual(result.unpaid_users,[])


class SharedRateGraph(unittest.TestCase):
    @patch.dict(os.environ, ENV, clear=True)
    def test_graph_without_service(self):
        with (patch("sys.argv", ["main","--mode","rate-graph"]),
              patch("src.main.Config.from_env",side_effect=AssertionError("billing settings accessed")),
              patch("src.main.fetch_usd_krw_rate",return_value=1400),
              patch("src.main._send_rate_graphs",return_value=True) as send):
            self.assertEqual(main.main(),0)
            send.assert_called_once()
            self.assertEqual(send.call_args.args[0].channel_id,ENV["DISCORD_CHANNEL_ID"])
            self.assertTrue(send.call_args.kwargs["cache_kv"])
