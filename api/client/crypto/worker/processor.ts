import type {
  CryptoRPCRequest,
  CryptoRPCResponse,
} from "@biko-jobs/api-client/crypto/worker/messages.ts";
import { scrypt } from "@noble/hashes/scrypt";
import { ml_kem1024_p384 } from "@noble/post-quantum/hybrid.js";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";

export function processRequest(msg: CryptoRPCRequest): CryptoRPCResponse {
  switch (msg.type) {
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
    case "mldsa-87/keygen": {
      const { publicKey, secretKey } = ml_dsa87.keygen();
      return { type: "mldsa-87/keygen", publicKey, privateKey: secretKey };
    }
    case "mldsa-87/sign": {
      const signature = ml_dsa87.sign(msg.message, msg.privateKey);
      return { type: "mldsa-87/sign", signature };
    }
    case "mldsa-87/verify": {
      const valid = ml_dsa87.verify(msg.signature, msg.message, msg.publicKey);
      return { type: "mldsa-87/verify", valid };
    }
  }
}
