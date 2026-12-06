import type { Request, Response, NextFunction } from "express";
import type { Database } from "./database.ts";
import { AuthToken, Permission } from "@biko-jobs/api-client/schemas.ts";
import { mpDecoder, mpEncoder } from "@biko-jobs/api-client/messagepack.ts";
import { MLDSA87P384PublicKey } from "@biko-jobs/api-client/crypto/index.ts";
import type { CryptoContext } from "@biko-jobs/api-client/crypto/context.ts";

export function verifier(cryptoContext: CryptoContext, db: Database, permission: Permission) {
  return (req: Request, res: Response, next: NextFunction) => {
    const authorizationStr = req.header("authorization");
    if (authorizationStr === undefined) {
      res.status(401).send();
      return;
    }
    let authToken: AuthToken;
    try {
      const authorizationBytes = mpDecoder.decode(Uint8Array.fromBase64(authorizationStr));
      authToken = AuthToken.parse(authorizationBytes);
    } catch (_e) {
      res.status(401).send();
      return;
    }
    const keyBytes = db.getMasterSigningKey(authToken.masterKeyId);
    if (keyBytes === undefined) {
      res.status(401).send();
      return;
    }
    MLDSA87P384PublicKey.import(keyBytes)
      .then((key) =>
        key.verify(
          cryptoContext,
          {
            signature: authToken.signature,
            data: mpEncoder.encode(authToken.authorization),
          },
          "auth token",
        ),
      )
      .then(() => authToken.authorization)
      .then((authorization) => {
        if (!authorization.permissions.has(permission)) {
          res.status(401).send();
          return;
        }
        const expiry = Temporal.Instant.from(authorization.expiry);
        if (Temporal.Instant.compare(expiry, Temporal.Now.instant()) === -1) {
          res.status(401).send();
        } else {
          next();
        }
      })
      .catch(() => res.status(401).send());
  };
}
