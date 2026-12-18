# MLS feasibility spike (not used by the app)

`npm i && node spike.mjs` creates a 3-member MLS (RFC 9420) group with `ts-mls`, exchanges a message, removes one member, and checks that the removed member cannot decrypt the next message and that the wire bytes contain no plaintext. Observed output on 2026-12-18:

```
1. bob heard: hello all | carol heard: hello all
carol leaf index: 2
2. after removal bob heard: carol must not read this
2. carol could NOT decrypt post-removal message: CryptoError: AEAD decrypt failed
... | contains plaintext? false
```

It uses `unsafeTestingAuthenticationService` (no identity verification). A real build must replace that. See docs/adr/0003-e2ee.md.
