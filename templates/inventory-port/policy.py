def signature(lines):
    """Return a comparable tuple for the reservation contents."""
    return tuple((line["sku"], line["quantity"]) for line in lines)
