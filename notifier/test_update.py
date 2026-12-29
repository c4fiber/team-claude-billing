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
