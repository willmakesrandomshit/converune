# ADR 0002: Licence (AGPL-3.0-or-later, provisional)
**Recommendation: AGPL-3.0-or-later** for the server; **MIT or Apache-2.0** for SDKs/client libraries so bot developers face no friction.

| Licence | Effect | Fit |
|---|---|---|
| AGPL-3.0 | Anyone running a modified server over a network must publish their changes | Prevents a hosting company closing a fork and out-competing the project; self-hosting unaffected; some companies avoid AGPL |
| GPL-3.0 | Copyleft on distribution only; SaaS loophole | Weaker protection for a hosted product |
| Apache-2.0 | Permissive + patent grant | Maximum adoption, but allows closed hosted forks |
| MIT | Permissive, minimal | Same, no patent grant |

Contributor terms: DCO sign-off rather than a CLA, to avoid relicensing fears. **Status:** a `LICENSE` (AGPL-3.0 text) was added when the repository was made public, on the owner's instruction to ship a public alpha. It is provisional until the owner confirms: as sole copyright holder they can still relicense before outside contributions arrive. Once contributions are accepted under the DCO, relicensing needs every contributor's consent. SDK/client-library licensing (MIT or Apache-2.0) is not yet needed because no SDK exists.
