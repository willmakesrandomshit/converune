# New Year update

For release on 31 December 2026. Goal: the biggest Converune update so far, visible the moment it is opened.

Pieces, in build order. Each can be left out on its own if it is not solid.

1. Draw and guess (a game inside any text chat or direct message)
2. A new look for the app: same controls in the same places
3. Your 2026: a recap card worked out on the device
4. Profile themes bought with coins
5. New Year party (built)

Not in this release: Windows and Linux desktop apps. A rewrite was considered and rejected: four days is not enough to reach what exists, and it risks people's encrypted history.

## Draw and guess
- `/draw` or the plus menu. The artist picks one of three words and has 90 seconds.
- The round is one ordinary message. Guesses are ordinary messages; the artist's app judges them, so the word never leaves the artist's device until the round ends.
- Live strokes go over the existing socket as `game.live`, encrypted with a key held in the round message, so encrypted chats stay encrypted. The server stores none of them and only relays strokes from the author of the round.
- At the end the message gains the word, the winner, the scores and a small copy of the drawing.
