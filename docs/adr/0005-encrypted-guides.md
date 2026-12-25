# ADR 0005: guides and projects in encrypted runes

Status: built, 25 December 2026. Not reviewed by anybody outside the project.

## The problem
A guide is mostly for people who arrive later. MLS gives a new member the keys from the moment they join, and nothing before it. A guide sent as an ordinary encrypted message would be unreadable to exactly the people it was written for.

## Options
1. **Store guides readable by the server.** Refused: a rune that says "encrypted" would quietly hold readable pages, often with quotes from its messages.
2. **One guide key for each rune.** The key outlives removals unless every guide is sealed again each time somebody leaves.
3. **Seal the whole guide again for the current group** whenever somebody joined. No long-lived key, but the helper's device handles the text, and every newcomer means sending every guide again.
4. **A key for each paper, passed on as a message.** Chosen. Guides and projects are the same thing to the server: a "paper".

## How it works
- **The box.** A paper is sealed with AES-256-GCM under a random key of its own. The server stores the box, its version, who changed it and when, the channel, the kind, and which messages it quotes. It never sees a title. It refuses readable text in an encrypted rune, and the app refuses readable text from the server in a rune it has keys for.
- **The key** travels as an ordinary MLS message in the paper's channel, so exactly the people who can read that channel now get it, also in hidden channels.
- **Newcomers** ask the server for a paper; open apps of people who may write in the channel hear about it, the server picks one, and that app sends the key again as a new message. If nobody is online the newcomer waits, and the page says so.
- **Leaving.** The server remembers who may have a key. When one of them can no longer open the channel, it refuses the next change unless it comes with a new key.
- **Who wrote it.** Inside the box is the text with paper, channel, version and author, signed with an Ed25519 key of the author's device. Whoever passes the key on cannot change a word. A signing key that came in an MLS message is remembered as its sender's. For authors who never wrote to this device the server vouches for the key, and the page says that.
- **Quotes** are copied into the guide, only from the same channel, so they show nobody anything new. The server says when a quoted message was deleted, and apps then hide the copy and leave it out of the next version.
- **Old versions.** A device that has seen a newer version says so when the server sends an older one.

## What it does not do
- Somebody who had a key can still read the versions sealed with it, if they get the box some other way. A new key protects what is written after they left.
- The server could claim a wrong author for somebody this device never heard from: it would have to list a signing key of its own for them. The page says when the name rests on the server's word.
- The server could keep an old version from a device that never saw the newer one, or never say that a quote is gone. Old versions hold the quotes they had.
- Anybody who may write in the channel can send wrong keys. They do not replace the right one, but can fill the list of candidates (20) before it arrives.
- `ts-mls` and this design have not been audited.
