from policy import signature


class Inventory:
    def __init__(self, initial):
        self.stock = dict(initial)
        self.reservations = {}

    def reserve(self, order_id, lines):
        # Return the HTTP status code for this reservation.
        return 409

    def release(self, order_id):
        return 404

    def snapshot(self):
        return dict(self.stock)
