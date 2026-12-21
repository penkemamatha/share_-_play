# SHARE & PLAY — Smart File Sharing with Multiplayer Gaming

**Tagline:** *Share Files. Play Games. Stay Connected.*

SHARE & PLAY enables two connected users to transfer large files directly between their devices over WebRTC DataChannels (with resumable IndexedDB chunk checkpoints and automatic Socket.IO relay fallback) while simultaneously playing real-time multiplayer games without interrupting ongoing transfers.

---

## System Architecture

```
+-----------------------------+        HTTPS / WSS         +----------------------------------+
|   React + Vite SPA Client   | <------------------------> |   Express + Socket.IO Server     |
|                             |                            |                                  |
|  - AuthContext (JWT/OAuth)  |                            |  - REST API (/api/*)             |
|  - TransferManagerProvider  |                            |  - Socket.IO Signaling & Games   |
|    - IndexedDB Chunk Store  |                            |  - Drizzle ORM -> PostgreSQL     |
|    - WebRTC PeerConnection  |                            |                                  |
|    - Socket.IO Relay Client |                            +----------------------------------+
+--------------+--------------+                                             ^
               |                                                            |
               | Direct WebRTC RTCDataChannel (STUN/TURN ICE)               |
               v                                                            |
+-----------------------------+                                             |
|     Peer Device Browser     | <-------------------------------------------+
+-----------------------------+
```

- **Global Persistent TransferManager (`src/context/TransferManagerContext.tsx`)**: Mounted above React Router (`BrowserRouter`), keeping WebRTC `RTCPeerConnection`, `RTCDataChannel`, and `Socket.IO` channels alive while users navigate freely between Home, Send File, Receive File, Active Transfers, Games, and Settings.
- **Chunking & Resumability (`src/services/chunking.ts`, `src/services/indexedDbStore.ts`)**: Files are sliced into 64 KB indexed binary frames (`8-byte header + payload`), verified via SHA-256, persisted in IndexedDB on the receiver side, and checkpointed in PostgreSQL (`transfer_chunks`) so interrupted transfers resume strictly from missing chunks.
- **Simultaneous Gaming (`src/server/gameEngine.ts`, `src/server/socket.ts`)**: Separate Socket.IO game rooms (`game:<roomCode>`) handle server-authoritative moves for **Tic-Tac-Toe**, **Rock Paper Scissors**, **Connect Four**, and **Multiplayer Quiz** with configurable bandwidth pacing (`transfer_first`, `balanced`, `gaming_first`).

---

## Browser Limitations vs. Native Mobile Background Transfers

A browser-based web application **cannot** guarantee uninterrupted WebRTC transfers if the user completely closes the browser tab, kills the browser app, or the mobile OS suspends background tab execution.

- **Supported reliably in-browser**: Navigating across pages within SHARE & PLAY, minimizing/switching windows on desktop, and recovering from network drops or page reloads via IndexedDB chunk checkpoints.
- **Native Android & iOS Implementation Plan** (for guaranteed OS-level background transfer when the app is closed or screen-locked):
  1. **Android**: Wrap the transfer engine in a Kotlin `ForegroundService` (`dataSync` type) with a persistent progress notification and `WorkManager` retry constraints, using native `libwebrtc` + Room SQLite chunk bitmaps.
  2. **iOS**: Use `BGProcessingTask` / `URLSession` background transfer delegates combined with Silent Push (`APNs`) wakeups for relay fallback when WebRTC sockets are suspended by iOS.

---

## Commands & Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` based on `.env.example` (`SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, and optional `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`).
3. Run development server (Express + Vite + Socket.IO on port `3000`):
   ```bash
   npm run dev
   ```
4. Run unit & integration tests:
   ```bash
   npm test
   ```
5. Build for production:
   ```bash
   npm run build
   npm start
   ```
