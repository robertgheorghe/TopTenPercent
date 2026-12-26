"""Classic transfers in integer GBP 0.1m units (50 = GBP 5.0m)."""


MAX_AMOUNT = 2_147_483_647


def available_transfers(balance, anchor, upcoming):
    """Derive from the last manual set or confirmation, never from history."""
    if balance is None or upcoming is None:
        return None
    return min(5, balance + max(0, upcoming - anchor))


def transfer_impact(before, count, gameweek):
    """Return remaining transfers and incremental points cost for one batch."""
    if gameweek == 1:  # unlimited until the first deadline
        return before, 0
    if before is None:
        return None, None
    return max(0, before - count), 4 * max(0, count - before)


def _validate_amount(name, value, minimum):
    if type(value) is not int or value < minimum:
        qualifier = "positive" if minimum == 1 else "non-negative"
        raise ValueError(f"{name} must be a {qualifier} integer in GBP 0.1m units")


def selling_price(purchase_price, current_price):
    """Return sale proceeds, retaining half of any rise rounded down per 0.1m.

    Both prices must be positive integers. Missing values, floats and booleans
    are rejected rather than converted into prices.
    """
    _validate_amount("purchase_price", purchase_price, 1)
    _validate_amount("current_price", current_price, 1)
    if current_price <= purchase_price:
        return current_price
    return purchase_price + (current_price - purchase_price) // 2


def replacement_budget(purchase_price, current_price, bank):
    """Return the maximum buy price: calculated sale proceeds plus current bank.

    Bank must be a non-negative integer in the same units; zero is valid.
    This price ceiling does not check position, ownership or club eligibility.
    """
    _validate_amount("bank", bank, 0)
    return selling_price(purchase_price, current_price) + bank
