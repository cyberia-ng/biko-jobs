import type { Bytes } from "@biko-jobs/api-client";

export type CryptoRPCRequest =
  | { type: "scrypt"; password: string; salt: Bytes; hardness: number }
  | { type: "mlkem-1024-p384/keygen" }
  | { type: "mlkem-1024-p384/encaps"; publicKey: Bytes }
  | { type: "mlkem-1024-p384/decaps"; privateKey: Bytes; encapsulatedKey: Bytes };

export type CryptoRPCResponse =
  | { type: "scrypt"; derived: Bytes }
  | { type: "mlkem-1024-p384/keygen"; publicKey: Bytes; privateKey: Bytes }
  | { type: "mlkem-1024-p384/encaps"; encapsulatedKey: Bytes; sharedSecret: Bytes }
  | { type: "mlkem-1024-p384/decaps"; sharedSecret: Bytes };
