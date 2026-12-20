import { useRef } from "react";
import { MlKem768 } from "crystals-kyber-js";
import { falcon } from "falcon-crypto";

export function useCrypto() {
  const stateRef = useRef({
    kyberKeys: null,
    falconKeys: {},
    sharedSecrets: {},
    aesKeys: {},
  });

  const state = stateRef.current;

  // ================= PERFORMANCE TRACKER =================
  const perfStats = {
    kyberKeyGen: [],
    kyberEncap: [],
    kyberDecap: [],
    aesEncrypt: [],
    aesDecrypt: [],
    falconSign: [],
    falconVerify: []
  };

  const measure = async (label, fn) => {
    const start = performance.now();
    const result = await fn();
    const end = performance.now();
    perfStats[label].push(end - start);
    return result;
  };

  const reportPerformance = () => {
    console.log("===== PQC PERFORMANCE REPORT =====");
    for (let key in perfStats) {
      if (perfStats[key].length > 0) {
        const avg =
          perfStats[key].reduce((a, b) => a + b, 0) /
          perfStats[key].length;

        console.log(
          `${key} avg: ${avg.toFixed(3)} ms over ${perfStats[key].length} runs`
        );
      }
    }
    console.log("==================================");
  };
  // =======================================================

  // Generate Kyber + Falcon key pairs
  const generateKeys = async () => {
    console.log("Generating Kyber and Falcon key pairs...");

    const kem = new MlKem768();
    const [kyberPk, kyberSk] = await measure("kyberKeyGen", () =>
      kem.generateKeyPair()
    );
    state.kyberKeys = { kem, pk: kyberPk, sk: kyberSk };

    const keyPair = await falcon.keyPair();
    state.falconKeys = { pk: keyPair.publicKey, sk: keyPair.privateKey };

    return { kyberPk, falconPk: keyPair.publicKey };
  };

  const getMyPublicKey = () => {
    if (!state.kyberKeys) throw new Error("Kyber keys not generated yet");
    if (!state.falconKeys) throw new Error("Falcon keys not generated yet");
    return { kyberPk: state.kyberKeys.pk, falconPk: state.falconKeys.pk };
  };

  const establishSharedSecret = async (peerId, peerKyberPkArray) => {
    const peerPk = new Uint8Array(peerKyberPkArray);
    const kem = state.kyberKeys.kem;

    const [ct, ss] = await measure("kyberEncap", () =>
      kem.encap(peerPk)
    );

    state.sharedSecrets[peerId] = ss;

    const aesKey = await crypto.subtle.importKey(
      "raw",
      ss,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );
    state.aesKeys[peerId] = aesKey;

    return { ct, aesKey };
  };

  const decapsulate = async (peerId, ctArray) => {
    const ct = new Uint8Array(ctArray);

    const ss = await measure("kyberDecap", () =>
      state.kyberKeys.kem.decap(ct, state.kyberKeys.sk)
    );

    state.sharedSecrets[peerId] = ss;

    const aesKey = await crypto.subtle.importKey(
      "raw",
      ss,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );
    state.aesKeys[peerId] = aesKey;

    return aesKey;
  };

  const encryptAES = async (text, peerId) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();

    const ciphertext = await measure("aesEncrypt", () =>
      crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        state.aesKeys[peerId],
        enc.encode(text)
      )
    );

    return {
      ciphertext: Array.from(new Uint8Array(ciphertext)),
      iv: Array.from(iv),
    };
  };

  const decryptAES = async (ciphertextArray, ivArray, peerId) => {
    const dec = new TextDecoder();
    const ciphertext = new Uint8Array(ciphertextArray);
    const iv = new Uint8Array(ivArray);

    const decrypted = await measure("aesDecrypt", () =>
      crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        state.aesKeys[peerId],
        ciphertext
      )
    );

    return dec.decode(decrypted);
  };

  const signMessage = async (msg) => {
    const encoded = new TextEncoder().encode(msg);

    const signature = await measure("falconSign", () =>
      falcon.signDetached(encoded, state.falconKeys.sk)
    );

    return signature;
  };

  const verifyMessage = async (msg, sig, pk) => {
    const encoded = new TextEncoder().encode(msg);

    const isValid = await measure("falconVerify", () =>
      falcon.verifyDetached(sig, encoded, pk)
    );

    return isValid;
  };

  const addFalconKey = (peerId, key) => {
    state.falconKeys[peerId] = key;
  };

  const sendMessage = async (socket, peerId, text, fromUserId) => {
    const payload = await encryptAES(text, peerId);
    const signature = await signMessage(JSON.stringify(payload));

    socket.send(
      JSON.stringify({
        type: "chat",
        to: peerId,
        payload,
        signature: Array.from(signature),
        from: fromUserId,
      })
    );
  };
  window.reportPerformance = reportPerformance;

  return {
    generateKeys,
    getMyPublicKey,
    establishSharedSecret,
    decapsulate,
    encryptAES,
    decryptAES,
    signMessage,
    verifyMessage,
    sendMessage,
    aesKeys: state.aesKeys,
    addFalconKey,
    falconKeys: state.falconKeys,
    reportPerformance, // <-- call this manually after testing
  };
}
