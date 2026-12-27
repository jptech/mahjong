# Nearby multiplayer

**Play nearby** works from the static build on GitHub Pages. A trusted player's browser hosts one room on the same Wi-Fi. Guests connect to that device over reliable, ordered WebRTC data channels. There are three guest connections at a full four-player table and two at a full Sanma table. Spectators can also join.

## Pairing

1. The host creates a nearby table and selects **Invite player**. [Gather ICE candidates](https://developer.mozilla.org/en-US/docs/Web/API/RTCPeerConnection/iceGatheringState) before sharing so a single offer carries the available addresses. Each invitation gets its own connection and random ID.
2. A guest scans the QR in the game, opens the link, or pastes it. The offer travels in the [URL fragment](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment) and the link preserves the Pages subpath. Opening a link prefills the form. Selecting **Create reply** accepts the invite.
3. The host scans or pastes the reply on the original invite screen. A reply must match the table, room code and invitation ID. Pairing expires after three minutes. Use a new invite for the next guest.
4. The data channel carries protocol 3. The guest joins the room automatically, takes a seat and marks themselves ready. Nearby tables start untimed. The host can enable the regular turn timer.

[WebRTC signaling](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Connectivity) is the exchange above. No signaling service, STUN or TURN server is configured. Invite details may include network addresses. Share them privately. A room code alone cannot locate a browser. Some networks isolate devices and some browsers restrict local connections. If the camera is unavailable or a QR is too large, copy the invite and reply instead. Text pairing still needs a direct network path.

## Implementation

- [pairing.ts](../packages/client/src/net/pairing.ts) encodes compressed descriptions, bounds decoded sizes and manages the peer connection. [Pairing.tsx](../packages/client/src/ui/Pairing.tsx) owns the connection until it opens and stops camera tracks when the scanner closes. The `qr` dependency generates and reads codes locally across browsers without relying on [BarcodeDetector](https://developer.mozilla.org/en-US/docs/Web/API/BarcodeDetector).
- [nearby.ts](../packages/client/src/net/nearby.ts) imports the transport-independent [lobby](../packages/server/src/rooms.ts) via `@mahjong/server/lobby`. The browser bundle excludes Bun serving and filesystem persistence. The host player uses an in-memory JSON connection. Each guest gets a separate lobby client. The lobby validates requests and uses the same `MatchHost`, projected views and redacted events as online rooms.
- [OnlineClient](../packages/client/src/net/online.ts) shares room state and the match interface. WebSocket sessions keep their existing tokens. Nearby guests keep a separate table-scoped token in session storage. A dropped guest can pair again in the same tab within the 90-second grace period. During a game the host opens **Menu → Reconnect a player → Reconnect player**. The house plays the disconnected seat meanwhile.
- The hosting device holds the authoritative engine state, including hidden tiles. Its UI gets a seat view, but someone controlling the device could inspect memory. Play with trusted friends. [Background tabs may freeze or be discarded](https://developer.chrome.com/docs/web-platform/page-lifecycle-api). Closing or reloading the host ends the table. There is no host migration or nearby save.
- The static build sets `__STATIC_BUILD__` to disable WebSocket discovery and resume. A separate `bun run start` deployment serves the same app with **Play with friends → Play online with a room code** and same-origin `/ws`. Remote players use that deployment's link. The two deployments share code but have independent rooms.

## Validation

`bun test packages/client/test/nearby.test.ts` covers QR encoding, invalid and mismatched replies, deals, private hands, spectators and seat recovery across every preset. The server's [match tests](../packages/server/test/matches.test.ts) compare all WebSocket projections with local play.

For browser checks, serve the static output under a project subpath and use independent browser sessions. Verify both directions of QR and text pairing, the host's first discard on the guest screen, recovering a guest after reload and ending the host session. Also exercise the WebSocket path under Bun. Check physical devices on the intended Wi-Fi before relying on a particular browser and router combination.
