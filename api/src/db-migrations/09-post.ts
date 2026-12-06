import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { DatabaseSync } from "node:sqlite";
import * as oldCrypto from "./09-crypto/old/index.ts";
import * as newCrypto from "./09-crypto/new/index.ts";
import { CryptoContext as NewCryptoContext } from "./09-crypto/new/context.ts";

type Bytes = Uint8Array<ArrayBuffer>;

export async function dataMigration9Pre(db: DatabaseSync) {
  const rl = createInterface({ input: stdin, output: stdout });
  const ctx = await NewCryptoContext.node();
  try {
    const selectMasterKeys = db.prepare(
      `SELECT
        id,
        name,
        password_salt,
        password_hardness,
        encryption_private_key_encrypted
      FROM master_keys;`,
    );
    const selectStreamKeysByMasterKey = db.prepare(
      `SELECT
        id,
        encrypted_stream_key,
        streams.name as stream_name
      FROM stream_keys
      LEFT JOIN streams ON stream_keys.stream = streams.number
      WHERE master_key = ?;`,
    );
    const updateMasterKey = db.prepare(
      `UPDATE master_keys
      SET
        encryption_public_key = ?,
        encryption_private_key_encrypted = ?,
        signing_public_key = ?,
        signing_private_key_encrypted = ?
      WHERE id = ?;`,
    );
    const updateStreamKey = db.prepare(
      `UPDATE stream_keys
      SET encrypted_stream_key = ?
      WHERE id = ?;`,
    );
    const masterKeyRows = selectMasterKeys.all();
    for (const {
      id: masterKeyId,
      name: masterKeyName,
      encryption_private_key_encrypted: privateEncrypted,
      password_hardness: passwordHardness,
      password_salt: passwordSalt,
    } of masterKeyRows) {
      const password = await rl.question(`Password for master key "${masterKeyName as string}": `);
      const oldScrypt = await oldCrypto.ScryptPassword.derive(
        password,
        { type: "salt", data: passwordSalt as Bytes },
        passwordHardness as number,
      );
      const newScrypt = await newCrypto.ScryptPassword.derive(
        ctx,
        password,
        { type: "salt", data: passwordSalt as Bytes },
        passwordHardness as number,
      );
      let oldEncryptionPrivKey: oldCrypto.X25519PrivateKey;
      try {
        oldEncryptionPrivKey = await oldCrypto.X25519PrivateKey.import(
          { type: "ciphertext", data: privateEncrypted as Bytes },
          oldScrypt,
        );
      } catch (_e) {
        console.error("Bad password");
        process.exit(1);
      }
      const newEncryptionKeyPair = await newCrypto.generateMLKEM1024P384KeyPair(ctx);
      const newSigningKeyPair = await newCrypto.generateMLDSA87P384KeyPair(ctx);
      const newEncryptionPrivKeyEncrypted = await newEncryptionKeyPair.privateKey.export(newScrypt);
      const newSigningPrivKeyEncrypted = await newSigningKeyPair.privateKey.export(newScrypt);
      updateMasterKey.run(
        newEncryptionKeyPair.publicKey.export(),
        newEncryptionPrivKeyEncrypted.data,
        await newSigningKeyPair.publicKey.export(),
        newSigningPrivKeyEncrypted.data,
        masterKeyId as number,
      );

      const streamKeyRows = selectStreamKeysByMasterKey.all(masterKeyId as number);
      for (const { id: streamKeyId, encrypted_stream_key, stream_name } of streamKeyRows) {
        const streamKey = await oldCrypto.AESKey.decryptKey(
          oldEncryptionPrivKey,
          {
            type: "ciphertext",
            data: encrypted_stream_key as Bytes,
          },
          `stream key/${stream_name as string}`,
        );
        const rawStreamKey = await streamKey.trustedExport();
        const newStreamKey = await newCrypto.AESKey.import(rawStreamKey);
        const newEncryptedStreamKey = await newStreamKey.encryptKey(
          ctx,
          newEncryptionKeyPair.publicKey,
          `stream key/${stream_name as string}`,
        );
        updateStreamKey.run(newEncryptedStreamKey.data, streamKeyId as number);
      }
    }
  } finally {
    rl.close();
    ctx.close();
  }
}
