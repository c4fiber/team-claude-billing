import json
import unittest
from src.update_plan import changes


class PlanTests(unittest.TestCase):
    def test_split(self):
        fields=dict(standard_seats="3",standard_price_usd="25",billing_day="27",vat_rate="0.10",safety_margin="0.03")
        plan=json.loads(changes("chatgpt",fields,{})["config:chatgpt"])
        result=json.loads(changes("chatgpt",{"standard_seats":"4"},plan)["config:chatgpt"])
        self.assertEqual(result,dict(plan,seats=4))
        self.assertEqual(changes("claude",{"billing_day":"30"},{}),{"config:billing_day":"30"})

    def test_reject(self):
        for fields in [{"vat_rate":".1"},{"premium_seats":"1"},{"billing_day":"32"},{"vat_rate":"nan"}]:
            with self.assertRaises(ValueError):
                changes("chatgpt",fields,{})

class JointTests(unittest.TestCase):
    def test_joint(self):
        from datetime import date
        from unittest.mock import patch
        from src.joint_preview import joint
        from src.calculator import calculate_billing
        a=calculate_billing(1400,2,1,25,125,0.1,0.02)
        b=calculate_billing(1400,3,0,25,0,0.1,0.03)
        with patch.dict("os.environ",{}), patch("src.joint_preview.Config.from_env"), patch("src.joint_preview.preview_calculation") as calc:
            calc.side_effect=[(date(2027,1,30),1400,1400,a),(date(2027,1,27),1400,None,b)]
            data=joint(date(2027,1,23))
            self.assertEqual((data["standard"],data["business"],data["premium"]),(39300,39700,196400))
            self.assertFalse(data["chatgpt"]["locked"])
            calc.side_effect=[(date(2027,1,30),1400,1400,a),(date(2027,2,27),1400,None,b)]
            with self.assertRaises(ValueError):
                joint(date(2027,1,28))


class SeparateForms(unittest.TestCase):
    def test_fixed_schema(self):
        from src.update_plan import prepare
        current = dict(seats=3, price_usd=25, billing_day=27, vat_rate=.1, safety_margin=.03)
        _,writes,after = prepare("chatgpt",dict(mode="apply", business_seats="4",business_price_usd="30"),current)
        self.assertEqual(set(writes),{"config:chatgpt"})
        self.assertEqual(after,dict(current,seats=4,price_usd=30))
        _,writes,after = prepare("claude",dict(mode="apply",premium_price_usd="135",standard_seats="4"),{"premium_seats":"1"})
        self.assertEqual(writes,{"config:premium_price_usd":"135","config:standard_seats":"4"})
        self.assertEqual(after["premium_seats"],"1")

    def test_cross_service_or_empty_apply(self):
        from src.update_plan import prepare
        for service, fields in [("chatgpt",{"standard_seats":"3"}),("claude",{"business_seats":"1"}),
                                ("claude",{"standard_seats":"0","premium_seats":"0"}),
                                ("chatgpt",{"mode":"apply"})]:
            with self.assertRaises(ValueError):
                prepare(service,fields,{})

    def test_preview_never_writes(self):
        import os
        from unittest.mock import patch
        from src.update_plan import main
        env=dict(CF_ACCOUNT_ID="a",CF_API_TOKEN="t",CF_KV_NAMESPACE_ID="n")
        for service,values in [("claude",{"standard_seats":"2"}),("chatgpt",{"business_price_usd":"26"})]:
            with patch.dict(os.environ,dict(env,BILLING_SERVICE=service,PLAN_INPUTS=json.dumps(values)),clear=True), \
                 patch("src.update_plan.httpx.Client") as client, patch("src.update_plan.put_kv_value") as put:
                response=client.return_value.__enter__.return_value.get.return_value
                response.text="1"
                response.json.return_value=dict(seats=3,price_usd=25,billing_day=27,vat_rate=.1,safety_margin=.03)
                main()
                put.assert_not_called()
