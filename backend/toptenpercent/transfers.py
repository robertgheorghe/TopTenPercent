"""HTTP boundary for transfer calculations; all amounts use GBP 0.1m units."""

from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from fpl.transfers import MAX_AMOUNT, replacement_budget, selling_price


class StrictAmountField(serializers.IntegerField):
    """Reject JSON types that IntegerField would otherwise coerce to integers."""

    def to_internal_value(self, data):
        if type(data) is not int:
            self.fail("invalid")
        return super().to_internal_value(data)


class TransferBudgetSerializer(serializers.Serializer):
    purchase_price = StrictAmountField(min_value=1, max_value=MAX_AMOUNT)
    current_price = StrictAmountField(min_value=1, max_value=MAX_AMOUNT)
    bank = StrictAmountField(min_value=0, max_value=MAX_AMOUNT)


@api_view(["POST"])
def transfer_budget(request):
    serializer = TransferBudgetSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    amounts = serializer.validated_data
    return Response({
        "selling_price": selling_price(
            amounts["purchase_price"], amounts["current_price"]
        ),
        "replacement_budget": replacement_budget(**amounts),
    })
