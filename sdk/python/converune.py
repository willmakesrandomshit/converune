"""Converune interactions with a caller-supplied REST transport."""
from urllib.parse import quote
from uuid import uuid4


def part(value):
    return quote(value, safe="")


class ConveruneBot:
    def __init__(self, request):
        self.request = request
        self.handlers = {}

    def on(self, kind, name):
        def register_handler(handler):
            self.handlers[(kind, name)] = handler
            return handler
        return register_handler

    def register(self, bot_id, command):
        return self.request("POST", f"/bots/{part(bot_id)}/commands", command)

    def remove(self, bot_id, name):
        return self.request("DELETE", f"/bots/{part(bot_id)}/commands/{part(name)}", None)

    def send(self, channel_id, content, components=None):
        return self.request("POST", f"/channels/{part(channel_id)}/messages",
                            {"content": content, "components": components or [], "nonce": str(uuid4())})

    def form(self, event, form_id, title, fields):
        """Answer a command or button with a form. Answers arrive as kind "form"."""
        return self.request("POST", f"/interactions/{part(event['id'])}/form",
                            {"id": form_id, "title": title, "fields": fields})

    def suggest(self, event, choices):
        """Answer kind "autocomplete" within 2.5 seconds."""
        return self.request("POST", f"/interactions/{part(event['id'])}/suggest", {"choices": choices})

    def dispatch(self, event):
        if event.get("type") != "interaction":
            return False
        handler = self.handlers.get((event["kind"], event.get("command", event.get("customId"))))
        if not handler:
            return False

        def reply(content):
            return self.request("POST", f"/interactions/{part(event['id'])}/reply", {"content": content})

        def send(text, components=None):
            return self.send(event["channelId"], text, components)

        handler(event, reply, send)
        return True
