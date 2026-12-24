"""A small bot for an open rune: it answers "!ping", and shows what being refused looks like. Standard library only.

CONVERUNE_URL=http://localhost:8080 CONVERUNE_TOKEN=<bot token> CONVERUNE_CHANNEL=<channel id> python3 examples/bot.py
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from uuid import uuid4

try:
    BASE, TOKEN, CHANNEL = (os.environ["CONVERUNE_" + name] for name in ("URL", "TOKEN", "CHANNEL"))
except KeyError as missing:
    sys.exit(f"Set {missing.args[0]}.")


class Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def api(method, path, body=None):
    request = urllib.request.Request(
        f"{BASE}/api{path}", method=method, data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
    while True:
        try:
            with urllib.request.urlopen(request, timeout=20) as answer:
                return json.load(answer)
        except urllib.error.HTTPError as error:
            if error.code == 429:  # asked too often: wait, then try again
                time.sleep(int(error.headers.get("Retry-After") or 5))
                continue
            try:
                message = json.load(error).get("error", error.reason)
            except ValueError:
                message = error.reason
            raise Refused(error.code, message) from None


def say(content, nonce=None):
    # The nonce makes a repeated request safe: the server keeps one message for each.
    return api("POST", f"/channels/{CHANNEL}/messages", {"content": content, "nonce": nonce or str(uuid4())})


def newest():
    messages = api("GET", f"/channels/{CHANNEL}/messages")["messages"]
    return max((m["rev"] for m in messages), default=0)


def main():
    me = api("GET", "/me")["user"]
    # A bot has only what its roles allow. 403 means "not allowed": tell somebody, and do not try again.
    try:
        api("PATCH", f"/channels/{CHANNEL}", {"topic": "Say !ping"})
        print("topic set", flush=True)
    except Refused as error:
        if error.status != 403:
            raise
        print(f"not allowed to set the topic: {error}", flush=True)
    seen = newest()
    print(f"listening as {me['username']}", flush=True)
    while True:  # asks for news every two seconds; use the WebSocket when you need answers at once
        time.sleep(2)
        try:
            messages = api("GET", f"/channels/{CHANNEL}/messages?since={seen}")["messages"]
        except (urllib.error.URLError, TimeoutError):
            continue  # no connection: the next round picks up from the same place
        for message in messages:
            seen = max(seen, message["rev"])
            if message["authorId"] != me["id"] and message["content"] == "!ping" and not message.get("editedAt"):
                say("pong", "pong-" + message["id"])


if __name__ == "__main__":
    main()
