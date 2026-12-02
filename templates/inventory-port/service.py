import json
import re
from http.server import BaseHTTPRequestHandler, HTTPServer

from inventory import Inventory


def create_service(initial):
    inventory = Inventory(initial)

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def respond(self, status, value=None):
            body = json.dumps({} if value is None else value).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def dispatch(self):
            if self.path == "/stock" and self.command == "GET":
                return self.respond(200, inventory.snapshot())
            match = re.fullmatch(r"/reservations/([a-zA-Z0-9-]+)", self.path)
            if not match:
                return self.respond(404)
            order_id = match.group(1)
            if self.command == "DELETE":
                return self.respond(inventory.release(order_id))
            if self.command != "POST":
                return self.respond(405)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if size > 10000:
                    return self.respond(413)
                lines = json.loads(self.rfile.read(max(size, 0)))
            except (ValueError, UnicodeError):
                return self.respond(400)
            if not isinstance(lines, list) or not lines:
                return self.respond(400)
            goods = []
            seen = set()
            for line in lines:
                if not isinstance(line, dict):
                    return self.respond(400)
                sku, quantity = line.get("sku"), line.get("quantity")
                if not isinstance(sku, str) or not re.fullmatch(r"[a-z][a-z0-9-]*", sku) or sku in seen:
                    return self.respond(400)
                if type(quantity) not in (int, float) or not 0 < quantity <= 9007199254740991 or int(quantity) != quantity:
                    return self.respond(400)
                seen.add(sku)
                goods.append({"sku": sku, "quantity": int(quantity)})
            return self.respond(inventory.reserve(order_id, goods))

        do_GET = do_POST = do_DELETE = do_PUT = do_PATCH = dispatch

    return HTTPServer(("127.0.0.1", 0), Handler)


if __name__ == "__main__":
    with create_service({"paper": 5, "tape": 3}) as service:
        print(f"http://127.0.0.1:{service.server_port}", flush=True)
        service.serve_forever()
