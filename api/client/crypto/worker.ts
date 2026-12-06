import type {
  ClientMessage,
  RPCMessage,
  ServerMessage,
} from "@biko-jobs/api-client/crypto/rpc-types.ts";
import { scrypt } from "@noble/hashes/scrypt";
import { ml_kem1024_p384 } from "@noble/post-quantum/hybrid.js";

self.onmessage = (evt: MessageEvent<RPCMessage<ServerMessage>>) => {
  const { message, requestId } = evt.data;
  const response = request(message);
  self.postMessage({ requestId, message: response });
};

function request(msg: ServerMessage): ClientMessage {
  switch (msg.type) {
    case "ping":
      return { type: "pong" };
    case "scrypt": {
      const derived = new Uint8Array(
        scrypt(msg.password, msg.salt, { N: 2 ** msg.hardness, r: 8, p: 1 }),
      );
      return { type: "scrypt", derived };
    }
    case "mlkem-1024-p384/keygen": {
      const { publicKey, secretKey } = ml_kem1024_p384.keygen();
      return { type: "mlkem-1024-p384/keygen", publicKey, privateKey: secretKey };
    }
    case "mlkem-1024-p384/encaps": {
      const { cipherText, sharedSecret } = ml_kem1024_p384.encapsulate(msg.publicKey);
      return { type: "mlkem-1024-p384/encaps", encapsulatedKey: cipherText, sharedSecret };
    }
    case "mlkem-1024-p384/decaps": {
      const sharedSecret = ml_kem1024_p384.decapsulate(msg.encapsulatedKey, msg.privateKey);
      return { type: "mlkem-1024-p384/decaps", sharedSecret };
    }
  }
}
