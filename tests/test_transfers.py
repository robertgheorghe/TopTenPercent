"""Offline checks of sale proceeds and the single-transfer price ceiling."""

import unittest

from fpl.transfers import available_transfers, replacement_budget, selling_price, transfer_impact


class TransferCalculationTests(unittest.TestCase):
    def test_deadlines_never_infer_a_starting_balance_or_roll_past_season_end(self):
        self.assertIsNone(available_transfers(None, None, 18))
        self.assertIsNone(available_transfers(3, 38, None))
        self.assertEqual(available_transfers(0, 18, 18), 0)
        self.assertEqual(available_transfers(0, 18, 21), 3)
        self.assertEqual(available_transfers(2, 18, 25), 5)

    def test_cost_is_incremental_and_unknown_is_distinct_from_zero(self):
        self.assertEqual(transfer_impact(None, 3, 1), (None, 0))
        self.assertEqual(transfer_impact(None, 3, 2), (None, None))
        self.assertEqual(transfer_impact(2, 1, 18), (1, 0))
        self.assertEqual(transfer_impact(1, 3, 18), (0, 8))
        self.assertEqual(transfer_impact(0, 1, 18), (0, 4))

    def test_unchanged_price(self):
        self.assertEqual(selling_price(50, 50), 50)

    def test_falls_pass_on_the_entire_loss(self):
        for current in (49, 48, 1):
            with self.subTest(current=current):
                self.assertEqual(selling_price(50, current), current)

    def test_rises_retain_half_the_gain_rounded_down(self):
        for current, expected in ((51, 50), (52, 51), (53, 51),
                                  (54, 52), (55, 52), (56, 53)):
            with self.subTest(current=current):
                self.assertEqual(selling_price(50, current), expected)

    def test_invalid_prices_are_rejected_by_both_calculations(self):
        for field in ("purchase_price", "current_price"):
            for invalid in (None, 0, -1, 50.0, 5.4, "50", True, False):
                with self.subTest(field=field, invalid=invalid):
                    prices = {"purchase_price": 50, "current_price": 54}
                    prices[field] = invalid
                    with self.assertRaisesRegex(ValueError, field):
                        selling_price(**prices)
                    with self.assertRaisesRegex(ValueError, field):
                        replacement_budget(**prices, bank=4)

    def test_dashboard_budget_examples_depend_on_purchase_price(self):
        for purchase, sale, budget in ((50, 52, 56), (53, 53, 57)):
            with self.subTest(purchase=purchase):
                self.assertEqual(selling_price(purchase, 54), sale)
                self.assertEqual(replacement_budget(purchase, 54, 4), budget)

    def test_zero_bank_and_falling_price_budget(self):
        self.assertEqual(replacement_budget(50, 54, 0), 52)
        self.assertEqual(replacement_budget(50, 47, 4), 51)

    def test_invalid_bank_is_not_treated_as_zero(self):
        for invalid in (None, -1, 0.0, 0.4, "4", True, False):
            with self.subTest(bank=invalid):
                with self.assertRaisesRegex(ValueError, "bank"):
                    replacement_budget(50, 54, invalid)
