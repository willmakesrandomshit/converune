# ADR 0005: guides in encrypted runes

Status: proposed, not built. 25 December 2026.

## The problem
A guide is mostly for people who arrive later. MLS gives a new member the keys from the moment they join, and nothing before it. A guide sent as an ordinary encrypted message would be unreadable to exactly the people it was written for.

## Options
1. **Store guides readable by the server.** Refused: a rune that says "encrypted" would quietly hold readable pages, often with quotes from its messages.
2. **One guide key for each rune, handed to newcomers by any member's device.** Simple, but the key outlives removals unless it changes and every guide is sealed again each time somebody leaves.
3. **Seal a guide again for the current group.** A member's device that can read a guide sends it again, encrypted for today's members, when people joined since. No new long-lived key, and removal works as it does for messages.

## Direction
Option 3. What it needs before it may be built:
- **Who wrote it must survive being sent again.** Each version is signed by its editor's device key over rune, channel, guide id, version and text. The device that seals it again cannot change a word, and readers see the editor, not the helper. Old device keys must stay verifiable after that device is gone.
- **Quotes.** In open runes a quote is looked up for each reader and disappears with the message. Here a newcomer cannot read the quoted message, so a quote has to be copied into the guide. That needs the consent rule for showing a closed channel's words, and deletion must remove copies: the server can tell devices that a quoted message is gone, but cannot check that they obeyed.
- **An offline rune.** If nobody who can read a guide is online, a newcomer waits. The page has to say so.
- **Rollback.** A server could show an old version. Version numbers inside the signature make that visible only to devices that saw a newer one.

Until then the app says that encrypted runes have no guides, and offers pinned messages and the library instead.
