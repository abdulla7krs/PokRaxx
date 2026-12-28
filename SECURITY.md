# Security

Please do not write about a security problem in a public issue. Report it here instead, only the maintainer sees it:

**[Report a problem privately](https://github.com/abdulla7krs/PokRaxx/security/advisories/new)**

Say which version it is, what somebody could do with it, and how to see it happen. Never send passwords, tokens, or the contents of a `.env` file. You can write in Arabic or English.

Only the newest version gets fixes.

## What PokRaxx protects, and what it does not

- The dashboard answers on the phone itself only. From outside there is one way in: the encrypted tunnel, with a registered fingerprint first and the password after it.
- No port is opened on the router, and the phone answers nobody on the home network.
- The projects you upload run on the phone with access to what is on the server. Upload only code that you trust.
- Whoever holds the unlocked phone, or the computer it trusts for USB debugging, can reach what is on it.
