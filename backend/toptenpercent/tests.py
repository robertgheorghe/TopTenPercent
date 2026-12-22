"""Database-free HTTP contract checks, run with manage.py test."""

from rest_framework.test import APISimpleTestCase


class TransferBudgetAPITests(APISimpleTestCase):
    url = "/api/transfer-budget/"
    valid = {"purchase_price": 50, "current_price": 54, "bank": 4}

    def test_prices_and_budget_are_returned_in_integer_tenths(self):
        for purchase, current, bank, sale, budget in (
            (50, 54, 4, 52, 56),
            (53, 54, 4, 53, 57),
            (50, 55, 0, 52, 52),
            (50, 47, 4, 47, 51),
            (1, 1, 0, 1, 1),
        ):
            with self.subTest(purchase=purchase, current=current, bank=bank):
                response = self.client.post(self.url, {
                    "purchase_price": purchase, "current_price": current, "bank": bank,
                }, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {
                    "selling_price": sale, "replacement_budget": budget,
                })
                self.assertTrue(all(type(value) is int for value in response.json().values()))

    def test_local_browser_boundary(self):
        self.assertEqual(self.client.get(self.url, HTTP_HOST="untrusted.invalid").status_code, 400)
        for origin in ("https://untrusted.invalid", "http://localhost:9999", "null"):
            response = self.client.post(self.url, self.valid, format="json",
                                        HTTP_HOST="localhost:4000", HTTP_ORIGIN=origin)
            self.assertEqual(response.status_code, 403)
        local = self.client.post(self.url, self.valid, format="json",
                                 HTTP_HOST="localhost:4000", HTTP_ORIGIN="http://localhost:4000")
        self.assertEqual(local.status_code, 200)
        self.assertEqual(local["Cache-Control"], "no-store")
        self.assertEqual(local["X-Frame-Options"], "DENY")

    def test_each_field_is_required(self):
        for field in self.valid:
            with self.subTest(field=field):
                payload = self.valid.copy()
                del payload[field]
                response = self.client.post(self.url, payload, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json(), {field: ["This field is required."]})

    def test_invalid_amounts_return_field_errors_without_coercion(self):
        for field in self.valid:
            invalid_values = [None, -1, True, False, 50.0, 5.4, "50", "", [], {}, 2**31]
            if field != "bank":
                invalid_values.append(0)
            for value in invalid_values:
                with self.subTest(field=field, value=value):
                    response = self.client.post(
                        self.url, {**self.valid, field: value}, format="json"
                    )
                    self.assertEqual(response.status_code, 400)
                    self.assertEqual(set(response.json()), {field})
                    self.assertTrue(response.json()[field])

    def test_empty_object_reports_all_missing_fields(self):
        response = self.client.post(self.url, {}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(set(response.json()), set(self.valid))

    def test_non_object_json_is_rejected(self):
        for body in ('[]', '[50,54,4]', '"amounts"', '50', 'true', 'null'):
            with self.subTest(body=body):
                response = self.client.post(self.url, body, content_type="application/json")
                self.assertEqual(response.status_code, 400)
                self.assertTrue(response.json())

    def test_malformed_json_is_rejected(self):
        response = self.client.post(
            self.url, '{"purchase_price":', content_type="application/json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("detail", response.json())

    def test_get_does_not_perform_a_calculation(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 405)
        self.assertIn("POST", response.headers["Allow"])
