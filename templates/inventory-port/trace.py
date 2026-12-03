import http.client
import json
import os
import sys
import threading

sys.path.insert(0, sys.argv[1])
from service import create_service


def trace(scenario, index, report):
    with create_service(scenario["initial"]) as server:
        worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True)
        worker.start()
        try:
            for step_index, step in enumerate(scenario["steps"]):
                connection = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=1.5)
                try:
                    body = json.dumps(step["body"]) if "body" in step else None
                    connection.request(step["method"], step["path"], body, {"Content-Type": "application/json"})
                    response = connection.getresponse()
                    result = {"index": index, "stepIndex": step_index, "status": response.status,
                              "body": json.loads(response.read(60000))}
                    print(json.dumps(result), file=report, flush=True)
                finally:
                    connection.close()
        finally:
            server.shutdown()
            worker.join()


if __name__ == "__main__":
    with os.fdopen(3, "w", encoding="utf-8") as report:
        for index, scenario in enumerate(json.load(sys.stdin)):
            trace(scenario, index, report)
