# A keyring's password

While a Linux computer's secret store needs its keyring unlocked or made,
Secrets approvals shows what it needs and takes the keyring's password (`KeyringForm.kt`,
`PhoneKeyring.kt`;
`docs/secrets.md`,
"From a phone").
The screen lock, a fingerprint or a face confirms each send (`askTheOwner`, the question a task's browser asks), and the fields clear once the password goes.
The same form stands in an ask card's foot in place of its fields and its Save, and a notice under the message box opens it while the computer waits locked since its start.
The `cards-keyring` part (`CardsKeyringJourney`) makes a keyring after a mismatch and a cancelled confirmation,
then unlocks it from an ask card after a wrong password,
over the test home's stand-in keyring (`tests/helpers/phoneKeyring.ts`),
and checks that no file or card there holds a password.
