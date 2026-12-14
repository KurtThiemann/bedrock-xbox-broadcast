# xbox-broadcast

A behavior pack for Bedrock Dedicated Server that lets your friends join the server from the **Friends** tab, the
way [MCXboxBroadcast](https://github.com/MCXboxBroadcast/Broadcaster) does, but from inside the Bedrock Dedicated Server.

This is more of a POC and probably not good for use in production.

An Xbox account you sign in (use an alt account) keeps an online session that points at your server. Everyone who
sends that account a friend request is accepted, sees the server in their Friends tab, and can join. The join is
relayed to the server's own NetherNet signaling, and the game then talks to the server directly.

## Requirements

- Bedrock Dedicated Server 1.26.70 or newer.
- The scripting modules `@minecraft/server`, `@minecraft/server-net` and `@minecraft/server-admin` allowed in the
  server's `permissions.json` (below). Stock BDS doesn't allow `@minecraft/server-net`.
- An Xbox account for the server. **Use an alt account, not your main one:** it becomes friends with everyone who
  wants to join, and its sign-in is stored in the world.
- Players must be able to reach the server, the same as for joining it by address.

## Setup

1. **Install the pack.** Place `xbox-broadcast-bp.mcpack` into the server's `behavior_packs/` folder and add it to
   the world's `world_behavior_packs.json`:

   ```json
   [{ "pack_id": "6a0c557b-ee44-4ac4-a441-8bfad1bce9fe", "version": [1, 0, 0] }]
   ```

2. **Create the pack's config folder** `config/acae1133-7d7a-4f6d-8e66-2e6da5cd376a/` (the pack's script module ID)
   with two files. Once this folder exists, BDS reads this pack's settings *only* from here, not from
   `config/default/`, so both files are needed.

   `permissions.json`:

   ```json
   {
     "allowed_modules": ["@minecraft/server", "@minecraft/server-net", "@minecraft/server-admin"]
   }
   ```

   `variables.json`, with a secret you generate with `openssl rand -base64 32`:

   ```json
   {
     "broadcast-secret": "paste the generated secret here"
   }
   ```

   You can put both files in `config/default/` instead, but then every pack on the server can read the secret.

3. **Start the server and sign in.** The console shows a code:

   ```
   [xbox-broadcast] Sign in the account to broadcast with (use an alt account): open https://www.microsoft.com/link and enter the code ABCD1234 (valid for 15 minutes).
   ```

   Open the link, enter the code and sign in with the alt account. A new code appears when one expires. After
   `Signed in as …` and `Broadcasting "…" to the friends of …`, the server is online.

4. **Check the account's privacy settings** at <https://www.xbox.com/settings/privacy-and-safety>: "Others can see
   if you're online" must not be "Only me", or friends don't see the server. The console warns about this.

5. **Players add the account as a friend** (search its gamertag in the game or the Xbox app). Requests are
   accepted within a minute, and the server shows up in their Friends tab.

## Settings

All in `variables.json`. Only `broadcast-secret` is required.

| Variable             | Default     | Meaning                                                                                                                      |
|----------------------|-------------|------------------------------------------------------------------------------------------------------------------------------|
| `broadcast-secret`   | (required)  | At least 32 characters. Derives the device identity and the key the sign-in is stored with.                                  |
| `remote-address`     | `127.0.0.1` | The server to ping and relay joins to. `auto` means the default. HTTPS is tried first, plain HTTP when HTTPS gets no answer. |
| `remote-port`        | `19132`     | Its port. `auto` means the default.                                                                                          |
| `update-interval`    | `30`        | Seconds between updates of the session (players, name). At least 20.                                                         |
| `auto-friend`        | `true`      | Accept friend requests.                                                                                                      |
| `friend-expiry-days` | off         | Remove friends who haven't joined for this many days, to keep room under Xbox's limit of 1000. `0` or unset turns it off.    |

The session shows the server name as its title and the level name below it, and the player count and game mode
from the server. Settings are checked at startup; a mistake stops the pack with a message in the console.

## The secret and what's stored

The sign-in (Microsoft and Xbox tokens) and the list of when players last joined are stored in the world's
dynamic properties, encrypted (AES-256-GCM-SIV) with a key derived from `broadcast-secret`. This isn't great
but the best a BDS addon can do. Don't send your world to anyone unless you ended the active sessions of
your Microsoft account first.

## Development

Built with [bah](https://www.npmjs.com/package/@kurtthiemann/bah); tests are GameTests that run in a BDS Docker
container.

```bash
npm install
```

```bash
npm test
```

```bash
npx bah build
```

The build writes `build/artifacts/xbox-broadcast-bp.mcpack` and `xbox-broadcast.mcaddon`.

## License

Much of this code is a modified port of [MCXboxBroadcast/Broadcaster](https://github.com/MCXboxBroadcast/Broadcaster),
Copyright (C) rtm516 and MCXboxBroadcast contributors, translated from Java to TypeScript and adapted for BDS in
December 2026. Like Broadcaster, it is licensed under the GPL-3.0. See [NOTICE](NOTICE) and [LICENSE](LICENSE).
