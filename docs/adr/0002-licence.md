# ADR 0002: Licence recommendation (NOT YET FINALISED)
**Recommendation: AGPL-3.0-or-later** for the server; **MIT or Apache-2.0** for SDKs/client libraries so bot developers face no friction.

| Licence | Effect | Fit |
|---|---|---|
| AGPL-3.0 | Anyone running a modified server over a network must publish their changes | Prevents a hosting company closing a fork and out-competing the project; self-hosting unaffected; some companies avoid AGPL |
| GPL-3.0 | Copyleft on distribution only; SaaS loophole | Weaker protection for a hosted product |
| Apache-2.0 | Permissive + patent grant | Maximum adoption, but allows closed hosted forks |
| MIT | Permissive, minimal | Same, no patent grant |

Contributor terms: DCO sign-off rather than a CLA, to avoid relicensing fears. **Needs owner approval before a LICENSE file is added.**
