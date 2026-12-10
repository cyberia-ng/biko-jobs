import type { Bytes } from "@biko-jobs/api-client";

export type CryptoRPCRequest =
  | { type: "scrypt"; password: string; salt: Bytes; hardness: number }
  | { type: "mlkem-1024-p384/keygen" }
  | { type: "mlkem-1024-p384/encaps"; publicKey: Bytes }
  | { type: "mlkem-1024-p384/decaps"; privateKey: Bytes; encapsulatedKey: Bytes }
  | { type: "mldsa-87/keygen" }
  | { type: "mldsa-87/sign"; privateKey: Bytes; message: Bytes }
  | { type: "mldsa-87/verify"; publicKey: Bytes; message: Bytes; signature: Bytes };

export type CryptoRPCResponse =
  | { type: "scrypt"; derived: Bytes }
  | { type: "mlkem-1024-p384/keygen"; publicKey: Bytes; privateKey: Bytes }
  | { type: "mlkem-1024-p384/encaps"; encapsulatedKey: Bytes; sharedSecret: Bytes }
  | { type: "mlkem-1024-p384/decaps"; sharedSecret: Bytes }
  | { type: "mldsa-87/keygen"; publicKey: Bytes; privateKey: Bytes }
  | { type: "mldsa-87/sign"; signature: Bytes }
  | { type: "mldsa-87/verify"; valid: boolean };
