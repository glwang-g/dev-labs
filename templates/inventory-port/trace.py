import http.client
import json
import sys
import threading

sys.path.insert(0, sys.argv[1])
from service import create_service


def trace(scenario):
    with create_service(scenario["initial"]) as server:
        worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        worker.start()
        try:
            results = []
            for step in scenario["steps"]:
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=1.5)
                try:
                    body = json.dumps(step["body"]) if "body" in step else None
                    connection.request(step["method"], step["path"], body, {"Content-Type": "application/json"})
                    response = connection.getresponse()
                    results.append({"status": response.status, "body": json.loads(response.read(60000))})
                finally:
                    connection.close()
            return results
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    print(json.dumps([trace(scenario) for scenario in json.load(sys.stdin)]))
