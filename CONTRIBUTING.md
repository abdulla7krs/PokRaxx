# Helping out

Thank you for wanting to. Arabic and English are both welcome.

**Something does not work?** [Open an issue](https://github.com/abdulla7krs/PokRaxx/issues/new/choose). The model of the phone, its Android version and the step where it stopped help most. Remove addresses, names and passwords from a log before you paste it.

**Very welcome**

- an English dashboard: its words are in `dashboard/src/client/src`
- reports from phones that were not tried yet, whether it worked or not
- the way to USB debugging on other phone makers: `desktop/shared.ts` and `desktop/ui/texts.ts`

**Before a pull request**

- say in an issue what you want to change, if it is more than a small repair
- keep it to one thing, and say how you tried it
- `npx tsc --noEmit -p .` in `desktop`, and `npm run test:server` in `dashboard`, have to pass
- never add keys, tokens, `.env` files or data of a real server

By sending a change you agree that it is published under the AGPL-3.0-or-later, like the rest.
