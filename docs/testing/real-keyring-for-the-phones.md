# A real keyring for the phones

The phones' `cards-keyring` part runs over a stand-in keyring.
To run the same journeys over a real GNOME Keyring,
start a disposable Linux container whose user has a session bus and `gnome-keyring`,
copy `koffi` and the bundle `node scripts/linux-secrets/bundle.mjs <folder> scripts/linux-keyring/agent.ts` writes into it,
and set `PHONE_KEYRING_AGENT` to the command that runs `agent.mjs` as that user,
a JSON list such as `["docker","exec","-i",…]`.
The test home then reads, makes, locks and unlocks that keyring through the app's own Linux adapter; its passwords are the part's invented ones.
A keyring once made stays, so each journey starts a fresh container.
