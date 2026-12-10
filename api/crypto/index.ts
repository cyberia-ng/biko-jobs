import { Decoder, Encoder } from "@msgpack/msgpack";
import { CryptoContext } from "./context.ts";

export { CryptoContext };

export type Bytes = Uint8Array<ArrayBuffer>;

const textEncoder = new TextEncoder();
const mpEncoder = new Encoder();
const mpDecoder = new Decoder();

export type Plaintext = { type: "plaintext"; data: Bytes };
export type Ciphertext = { type: "ciphertext"; data: Bytes };
export type UnencryptedKeyMaterial = { type: "unencrypted key material"; data: Bytes };

export const AES_LENGTH = 256;

export type Salt = { type: "salt"; data: Bytes };
export class ScryptPassword {
  private derived: Bytes;
  private salt: Salt;
  private constructor(derived: Bytes, salt: Salt) {
    this.derived = derived;
    this.salt = salt;
  }

  static async derive(context: CryptoContext, password: string, salt: Salt, hardness: number) {
    if (!Number.isSafeInteger(hardness) || hardness < 16 || hardness > 24) {
      throw new Error("hardness must be an integer in the range [16, 24]");
    }
    const bytes = await context.scrypt(password, salt.data, hardness);
    return new ScryptPassword(new Uint8Array(bytes), salt);
  }

  async hkdf(context: string, length: number): Promise<UnencryptedKeyMaterial> {
    const hkdfKey = await crypto.subtle.importKey("raw", this.derived, "HKDF", false, [
      "deriveBits",
    ]);
    const bits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: this.salt.data,
        info: textEncoder.encode(context),
      },
      hkdfKey,
      length,
    );
    return { type: "unencrypted key material", data: new Uint8Array(bits) };
  }

  async hash(): Promise<Bytes> {
    const hash = await crypto.subtle.digest("SHA-256", this.derived);
    return new Uint8Array(hash);
  }
}

export class AESKey {
  key: CryptoKey;
  private constructor(key: CryptoKey) {
    this.key = key;
  }

  static async generate() {
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: AES_LENGTH }, true, [
      "encrypt",
      "decrypt",
    ]);
    return new AESKey(key);
  }

  async encryptKey(
    ctx: CryptoContext,
    masterKey: MLKEM1024P384PublicKey,
    messageContext: string,
  ): Promise<Ciphertext> {
    const rawKey: Plaintext = {
      type: "plaintext",
      data: new Uint8Array(await crypto.subtle.exportKey("raw", this.key)),
    };
    return masterKey.encrypt(ctx, rawKey, messageContext);
  }

  static async decryptKey(
    ctx: CryptoContext,
    masterKey: MLKEM1024P384PrivateKey,
    key: Ciphertext,
    messageContext: string,
  ): Promise<AESKey> {
    const decrypted = await masterKey.decrypt(ctx, key, messageContext);
    const imported = await crypto.subtle.importKey("raw", decrypted.data, "AES-GCM", true, [
      "encrypt",
      "decrypt",
    ]);
    return new AESKey(imported);
  }

  async trustedExport(): Promise<UnencryptedKeyMaterial> {
    return {
      type: "unencrypted key material",
      data: new Uint8Array(await crypto.subtle.exportKey("raw", this.key)),
    };
  }

  static async import(raw: UnencryptedKeyMaterial): Promise<AESKey> {
    if (raw.data.length * 8 !== AES_LENGTH) {
      throw new Error("bad AES key length");
    }
    const key = await crypto.subtle.importKey("raw", raw.data, "AES-GCM", true, [
      "encrypt",
      "decrypt",
    ]);
    return new AESKey(key);
  }

  async decrypt(ct: Ciphertext): Promise<Plaintext> {
    const [iv, encrypted] = mpDecoder.decode(ct.data) as [Bytes, Bytes];
    const buf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, this.key, encrypted);
    return { type: "plaintext", data: new Uint8Array(buf) };
  }

  async encrypt(pt: Plaintext): Promise<Ciphertext> {
    const iv = crypto.getRandomValues(new Uint8Array(16));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, this.key, pt.data);
    const encoded = mpEncoder.encode([iv, new Uint8Array(encrypted)]);
    return { type: "ciphertext", data: encoded };
  }
}

export class VerificationError extends Error {
  constructor() {
    super("Message verification failed");
  }
}

export type SignedData = {
  data: Bytes;
  signature: Bytes;
};

export class MLKEM1024P384PublicKey {
  private key: Bytes;
  fingerprint: string;
  private constructor(key: Bytes, fingerprint: string) {
    this.key = key;
    this.fingerprint = fingerprint;
  }

  static async import(bytes: Bytes) {
    const fingerprint = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).toHex();
    return new MLKEM1024P384PublicKey(bytes, fingerprint);
  }

  async encrypt(ctx: CryptoContext, pt: Plaintext, messageContext: string): Promise<Ciphertext> {
    const { encapsulatedKey, sharedSecret } = await ctx.mlkem1024p384Encaps(this.key);
    const hkdfKey = await crypto.subtle.importKey("raw", sharedSecret, "HKDF", false, [
      "deriveBits",
    ]);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hkdfBits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt,
        info: textEncoder.encode(messageContext),
      },
      hkdfKey,
      AES_LENGTH,
    );
    const aesKey = await AESKey.import({
      type: "unencrypted key material",
      data: new Uint8Array(hkdfBits),
    });
    const encrypted = await aesKey.encrypt(pt);
    const packed = mpEncoder.encode([encapsulatedKey, salt, encrypted.data]);
    return { type: "ciphertext", data: packed };
  }

  export(): Bytes {
    return this.key;
  }
}

export class MLKEM1024P384PrivateKey {
  private key: Bytes;
  constructor(key: Bytes) {
    this.key = key;
  }

  async decrypt(ctx: CryptoContext, ct: Ciphertext, messageContext: string): Promise<Plaintext> {
    const [encapsulatedKey, salt, encrypted] = mpDecoder.decode(ct.data) as [Bytes, Bytes, Bytes];
    const { sharedSecret } = await ctx.mlkem1024p384Decaps(this.key, encapsulatedKey);
    const hkdfKey = await crypto.subtle.importKey("raw", sharedSecret, "HKDF", false, [
      "deriveBits",
    ]);
    const hkdfBits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: salt,
        info: textEncoder.encode(messageContext),
      },
      hkdfKey,
      AES_LENGTH,
    );
    const aesKey = await AESKey.import({
      type: "unencrypted key material",
      data: new Uint8Array(hkdfBits),
    });
    const decrypted = await aesKey.decrypt({ type: "ciphertext", data: encrypted });
    return decrypted;
  }

  static async import(
    encryptedPrivateKey: Ciphertext,
    password: ScryptPassword,
  ): Promise<MLKEM1024P384PrivateKey> {
    const rawAESKey = await password.hkdf("mlkem-1024-p384 key encryption", AES_LENGTH);
    const encryptionKey = await AESKey.import(rawAESKey);
    const rawPrivateKey = await encryptionKey.decrypt(encryptedPrivateKey);
    return new MLKEM1024P384PrivateKey(rawPrivateKey.data);
  }

  async export(password: ScryptPassword): Promise<Ciphertext> {
    const rawAESKey = await password.hkdf("mlkem-1024-p384 key encryption", AES_LENGTH);
    const encryptionKey = await AESKey.import(rawAESKey);
    const encryptedPrivateKey = await encryptionKey.encrypt({ type: "plaintext", data: this.key });
    return encryptedPrivateKey;
  }
}

export async function generateMLKEM1024P384KeyPair(ctx: CryptoContext) {
  const { publicKey: publicKeyBytes, privateKey: privateKeyBytes } =
    await ctx.mlkem1024p384Keygen();
  const publicKey = await MLKEM1024P384PublicKey.import(publicKeyBytes);
  const privateKey = new MLKEM1024P384PrivateKey(privateKeyBytes);
  return { publicKey, privateKey };
}

export class MLDSA87P384PrivateKey {
  private mldsa: Bytes;
  private p384: CryptoKey;
  constructor(mldsa: Bytes, p384: CryptoKey) {
    this.mldsa = mldsa;
    this.p384 = p384;
  }

  async sign(ctx: CryptoContext, data: Bytes, messageContext: string): Promise<SignedData> {
    const message = mpEncoder.encode(["mldsa87-p384", messageContext, data]);
    const p384Sig = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-512" }, this.p384, message),
    );
    const mldsaSig = (await ctx.mldsa87Sign(this.mldsa, message)).signature;
    const packed = mpEncoder.encode([p384Sig, mldsaSig]);
    return { data, signature: packed };
  }

  async export(password: ScryptPassword): Promise<Ciphertext> {
    const rawAESKey = await password.hkdf("mldsa-87-p384 key encryption", AES_LENGTH);
    const encryptionKey = await AESKey.import(rawAESKey);
    const p384Bytes = new Uint8Array(await crypto.subtle.exportKey("pkcs8", this.p384));
    const packed = mpEncoder.encode([p384Bytes, this.mldsa]);
    const encryptedPrivateKey = await encryptionKey.encrypt({ type: "plaintext", data: packed });
    return encryptedPrivateKey;
  }

  static async import(
    encryptedPrivateKey: Ciphertext,
    password: ScryptPassword,
  ): Promise<MLDSA87P384PrivateKey> {
    const rawAESKey = await password.hkdf("mldsa-87-p384 key encryption", AES_LENGTH);
    const encryptionKey = await AESKey.import(rawAESKey);
    const decrypted = await encryptionKey.decrypt(encryptedPrivateKey);
    const [p384Bytes, mldsa] = mpDecoder.decode(decrypted.data) as [Bytes, Bytes];
    const p384 = await crypto.subtle.importKey(
      "pkcs8",
      p384Bytes,
      { name: "ECDSA", namedCurve: "P-384" },
      true,
      ["sign"],
    );
    return new MLDSA87P384PrivateKey(mldsa, p384);
  }
}

export class MLDSA87P384PublicKey {
  private mldsa: Bytes;
  private p384: CryptoKey;
  constructor(mldsa: Bytes, p384: CryptoKey) {
    this.mldsa = mldsa;
    this.p384 = p384;
  }

  async verify(ctx: CryptoContext, signed: SignedData, messageContext: string): Promise<Bytes> {
    const message = mpEncoder.encode(["mldsa87-p384", messageContext, signed.data]);
    const [p384Sig, mldsaSig] = mpDecoder.decode(signed.signature) as [Bytes, Bytes];
    const p384Valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-512" },
      this.p384,
      p384Sig,
      message,
    );
    const mldsaValid = (await ctx.mldsa87Verify(this.mldsa, message, mldsaSig)).valid;
    if (!p384Valid || !mldsaValid) throw new VerificationError();
    return signed.data;
  }

  async export(): Promise<Bytes> {
    const p384Bytes = new Uint8Array(await crypto.subtle.exportKey("raw", this.p384));
    return mpEncoder.encode([p384Bytes, this.mldsa]);
  }

  static async import(bytes: Bytes): Promise<MLDSA87P384PublicKey> {
    const [p384Bytes, mldsaBytes] = mpDecoder.decode(bytes) as [Bytes, Bytes];
    const p384 = await crypto.subtle.importKey(
      "raw",
      p384Bytes,
      { name: "ECDSA", namedCurve: "P-384" },
      true,
      ["verify"],
    );
    return new MLDSA87P384PublicKey(mldsaBytes, p384);
  }
}

export async function generateMLDSA87P384KeyPair(ctx: CryptoContext) {
  const ecdsaKeyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-384" },
    true,
    ["sign", "verify"],
  );
  const mldsaKeyPair = await ctx.mldsa87KeyGen();
  const publicKey = new MLDSA87P384PublicKey(mldsaKeyPair.publicKey, ecdsaKeyPair.publicKey);
  const privateKey = new MLDSA87P384PrivateKey(mldsaKeyPair.privateKey, ecdsaKeyPair.privateKey);
  return { publicKey, privateKey };
}
