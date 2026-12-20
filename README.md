# QuantumSafeMessagingApp (SecureChat)

A real-time, end-to-end encrypted web chat application built with **Post-Quantum Cryptography (PQC)** to protect conversations against both classical attacks and future quantum computers ("harvest now, decrypt later").

It combines **ML-KEM-768 (CRYSTALS-Kyber)** for key exchange, **FALCON** for digital signatures, and **AES-GCM (256-bit)** for symmetric message encryption, relayed over **WebSockets** via a lightweight FastAPI backend.

---

## Features

- **Post-Quantum Key Exchange**: Uses **ML-KEM-768 (CRYSTALS-Kyber)** via `crystals-kyber-js` to establish a shared secret over an untrusted network.
- **Post-Quantum Digital Signatures**: Uses **FALCON** (`falcon-crypto`) detached signatures to verify message authenticity and integrity on every incoming message.
- **Authenticated Symmetric Encryption**: Encrypts messages client-side with **AES-GCM (256-bit)** through the browser Web Crypto API, using a fresh random 12-byte IV per message.
- **Real-Time Messaging**: Uses **WebSockets** powered by FastAPI and Uvicorn for instant chat requests, key-exchange handshakes, and encrypted message delivery.
- **Ciphertext Visibility**: Displays received Base64-encoded ciphertext alongside the decrypted plaintext in the chat UI.
- **Built-in Performance Profiling**: Tracks average client-side latencies for all cryptographic operations via `window.reportPerformance()`.
- **Load Testing Suite**: Includes k6 (`test/loadtest.js`) and Artillery (`test/ws-test.yml`) scripts for benchmarking backend HTTP and WebSocket endpoints.

---

## How It Works

All cryptographic operations happen **exclusively in the browser**. The FastAPI backend serves only as an in-memory public-key directory and a WebSocket relay—it never sees private keys, shared secrets, or plaintext messages.

```mermaid
sequenceDiagram
    actor Alice as Alice (Browser)
    participant Server as FastAPI Backend
    actor Bob as Bob (Browser)

    Alice->>Server: Connect WS /ws/alice & POST /api/publish_kem (Kyber PK, Falcon PK)
    Bob->>Server: Connect WS /ws/bob & POST /api/publish_kem (Kyber PK, Falcon PK)

    Alice->>Server: GET /api/get_falcon_pub/bob
    Server-->>Alice: Bob's Falcon PK
    Alice->>Server: WS { type: "chat_request", from: "alice", to: "bob" }
    Server->>Bob: Forward chat_request

    Bob->>Server: GET /api/get_kyber_pub/alice & GET /api/get_falcon_pub/alice
    Server-->>Bob: Alice's Kyber PK & Falcon PK
    Note over Bob: ML-KEM-768 encap(Alice's PK) -> (ct, ss)<br/>Import ss as AES-GCM key
    Bob->>Server: WS { type: "shared_secret", from: "bob", to: "alice", ct }
    Server->>Alice: Forward shared_secret
    Note over Alice: ML-KEM-768 decap(ct, Alice's SK) -> ss<br/>Import ss as AES-GCM key

    Note over Alice: AES-GCM encrypt(msg, random 12-byte IV)<br/>Falcon signDetached(JSON.stringify(payload))
    Alice->>Server: WS { type: "chat", payload, signature }
    Server->>Bob: Forward chat
    Note over Bob: AES-GCM decrypt(payload)<br/>Falcon verifyDetached(signature, payload, Alice's FK)
```

### Step-by-Step Flow

1. **Key Generation & Registration**
   When a user enters a username and joins, the browser opens `ws://localhost:8000/ws/{user_id}`, generates an **ML-KEM-768** key pair and a **FALCON** key pair in memory, and uploads only the public keys to `POST /api/publish_kem`. Private keys never leave the client.
2. **Chat Request**
   The initiator enters a peer's username, fetches that peer's FALCON public key from `GET /api/get_falcon_pub/{peer_id}`, and sends a `{ "type": "chat_request", "from", "to" }` event over the WebSocket.
3. **ML-KEM-768 Handshake**
   When the recipient accepts the request, their client fetches the initiator's ML-KEM-768 and FALCON public keys, encapsulates a shared secret (`MlKem768.encap`), imports it as an AES-GCM key, and sends `{ "type": "shared_secret", "ct" }` back through the WebSocket relay. The initiator decapsulates `ct` (`MlKem768.decap`) with their private key to derive the identical AES-GCM session key.
4. **Encrypted & Signed Messaging**
   For each message, the sender encrypts the plaintext using AES-GCM with a randomly generated 12-byte IV, computes a detached FALCON signature over `JSON.stringify({ ciphertext, iv })`, and sends `{ "type": "chat", "payload", "signature" }` over the WebSocket. The receiver decrypts the ciphertext and verifies the FALCON signature using the sender's stored public key; messages that fail verification are rejected.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, Vite 7, Tailwind CSS 4, `lucide-react`, `react-router-dom` |
| **Cryptography** | `crystals-kyber-js` (`MlKem768`), `falcon-crypto`, Web Crypto API (`AES-GCM`) |
| **Backend** | Python, FastAPI, Uvicorn |
| **Load Testing** | k6 (`test/loadtest.js`), Artillery (`test/ws-test.yml`) |

---

## Project Structure

```text
QuantumSafeMessagingApp/
├── backend/
│   └── app/
│       ├── __init__.py
│       └── main.py              # FastAPI server, public-key store, WebSocket relay
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx              # Username login & WebSocket setup
│       ├── main.jsx
│       ├── pages/
│       │   └── ChatPage.jsx     # Chat UI, handshake orchestration, message handling
│       └── utilities/
│           └── cryptomanager.js # ML-KEM-768, FALCON, AES-GCM & perf profiler hook
├── test/
│   ├── loadtest.js              # k6 HTTP load test
│   └── ws-test.yml              # Artillery WebSocket load test
├── .gitignore
└── README.md
```

---

## API & WebSocket Endpoints

| Protocol / Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/publish_kem` | Registers a user's `kem_pub` (ML-KEM-768) and `falcon_pub` public keys (`{ user, kem_pub, falcon_pub }`). |
| `GET` | `/api/get_kyber_pub/{user_id}` | Returns the stored ML-KEM-768 public key (`{ status, pk }`). |
| `GET` | `/api/get_falcon_pub/{user_id}` | Returns the stored FALCON public key (`{ status, fk }`). |
| `WS` | `/ws/{user_id}` | Relays JSON messages containing `to` and `type` (`chat_request`, `shared_secret`, or `chat`) between connected peers. |

---

## Getting Started

### Prerequisites

- **Python** 3.9+
- **Node.js** 18+ (and npm)

### 1. Start the Backend

```bash
# From the repository root
python -m venv .venv

# Activate the virtual environment
# Windows (PowerShell):
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install fastapi uvicorn
python backend/app/main.py
```

The backend runs on `http://localhost:8000` (WebSocket at `ws://localhost:8000/ws/{user_id}`).

### 2. Start the Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

The frontend runs on `http://localhost:5173`.

### 3. Try It Out

1. Open two browser tabs or windows at `http://localhost:5173`.
2. Join with two different usernames (for example, `alice` and `bob`).
3. In `alice`'s window, enter `bob` under **Start New Chat** and click **Send Request**.
4. In `bob`'s window, accept the incoming request (green check button) to complete the ML-KEM-768 handshake.
5. Exchange encrypted, FALCON-signed messages in real time.

---

## Performance Benchmarking & Load Testing

### Client-Side PQC Metrics

After generating keys and exchanging messages, open the browser DevTools Console and run:

```js
window.reportPerformance();
```

This prints the average execution time (in ms) and run count for:
`kyberKeyGen`, `kyberEncap`, `kyberDecap`, `aesEncrypt`, `aesDecrypt`, `falconSign`, and `falconVerify`.

### HTTP Load Test (k6)

Connect a client with username `alice` first so `/api/get_kyber_pub/alice` exists, then run:

```bash
k6 run test/loadtest.js
```

### WebSocket Load Test (Artillery)

With the backend running:

```bash
artillery run test/ws-test.yml
```

---

## Security & Prototype Notes

This project is an **educational / academic prototype** demonstrating post-quantum messaging concepts and is **not production-hardened**. Key limitations to keep in mind:

- **In-memory state only**: Public keys and active WebSocket connections are stored in Python dictionaries and browser refs; refreshing a tab or restarting the server clears all keys and chat history.
- **No authentication or PKI**: Any username can connect and register keys without password/token verification or out-of-band key fingerprint checks (required in production to defend against server-side MITM attacks).
- **Local development configuration**: Uses unencrypted `http://` / `ws://` URLs targeting `localhost:8000` and wildcard CORS (`allow_origins=["*"]`). Production deployments must enforce HTTPS/WSS and restrict allowed origins.
- **No message persistence or key ratcheting**: Sessions use a single derived AES-GCM key without forward-secrecy ratcheting or encrypted offline message queues.
