import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import type { Database } from "./database.ts";
import { mpDecoder, mpEncoder } from "@biko-jobs/api-client/messagepack.ts";
import { z } from "zod";
import {
  StreamEvent,
  StreamList,
  StreamEvents,
  SocketEvent,
  Bytes,
  MasterKey,
  AddStreamRequest,
} from "@biko-jobs/api-client/schemas.ts";
import { verifier } from "./verification.ts";
import type { BlobStore } from "./blob-store.ts";
import type { CryptoContext } from "@biko-jobs/api-client/crypto/context.ts";

function msgPackBody(schema: z.ZodType, limit?: number) {
  return (req: Request, res: Response, next: NextFunction) =>
    express.raw({ type: "application/vnd.msgpack", limit })(req, res, (e: unknown) => {
      // oxlint-disable-next-line typescript/strict-boolean-expressions
      if (e) return next(e);
      try {
        const decoded = mpDecoder.decode(req.body);
        const validated = schema.parse(decoded);
        req.body = validated;
        next();
      } catch (_e) {
        res.status(400).send();
      }
    });
}

export function addRoutes(
  app: ReturnType<typeof express>,
  db: Database,
  blobStore: BlobStore,
  cryptoContext: CryptoContext,
  onEvent: (event: SocketEvent) => void,
) {
  app.use((_req, res, next) => {
    const originalSend = res.send.bind(res);
    res.send = (body: unknown) => {
      if (body === undefined) {
        return originalSend();
      } else if (body instanceof Uint8Array) {
        return originalSend(body);
      } else {
        const buf = mpEncoder.encode(body);
        res.header("Content-Type", "application/vnd.msgpack");
        return originalSend(buf);
      }
    };
    next();
  });

  app.get("/health", (_, res) => {
    res.status(200).send();
  });

  app.post(
    "/master-keys",
    verifier(cryptoContext, db, "add master key"),
    msgPackBody(MasterKey),
    (req, res) => {
      try {
        db.addMasterKey(req.body as MasterKey);
        res.status(200).send();
      } catch (e) {
        if (e === "already exists") res.status(409).send();
        else throw e;
      }
    },
  );

  app.get("/master-keys", (_req, res) => {
    const keys = db.listMasterKeys();
    res.status(200).send(keys);
  });

  app.post("/master-keys/:uuid/get-private", msgPackBody(Bytes), (req, res) => {
    try {
      const key = db.getMasterKey(req.params.uuid as string, req.body as Bytes);
      res.status(200).send(key);
    } catch (e) {
      switch (e) {
        case "not found":
          res.status(404).send();
          return;
        case "bad hash":
          res.status(403).send();
          return;
        default:
          throw e;
      }
    }
  });

  app.put(
    "/streams/:name",
    verifier(cryptoContext, db, "create streams"),
    msgPackBody(AddStreamRequest),
    (req, res) => {
      try {
        const name = req.params.name as string;
        const addStreamReq = req.body as AddStreamRequest;
        const streamNumber = db.addStream(name, addStreamReq.keys);
        onEvent({
          type: "new stream",
          stream: { number: streamNumber, name, keys: addStreamReq.keys },
        } satisfies SocketEvent);
        res.status(201).send(streamNumber);
      } catch (e) {
        switch (e) {
          case "already exists":
            res.status(409).send();
            break;
          case "key mismatch":
            res.status(422).send();
            break;
          default:
            throw e;
        }
      }
    },
  );

  app.get("/streams", verifier(cryptoContext, db, "list streams"), (_req, res) => {
    const list: StreamList = db.getStreams();
    res.status(200).send(list);
  });

  app.get("/events", verifier(cryptoContext, db, "read stream data"), (req, res) => {
    let streams: Set<number>;
    try {
      const streamsStr = z.string().parse(req.query["streams"]);
      const streamsData = Uint8Array.fromBase64(streamsStr);
      const decoded = mpDecoder.decode(streamsData);
      streams = z.set(z.number().int()).parse(decoded);
    } catch (_e) {
      return res.status(400).send();
    }
    const events: StreamEvents = db.getEventsByStreams(streams);
    res.status(200).send(events);
  });

  app.post(
    "/events",
    verifier(cryptoContext, db, "write stream data"),
    msgPackBody(StreamEvent),
    (req, res) => {
      const event = req.body as StreamEvent;
      try {
        db.addEvent(event);
        onEvent({ type: "stream event", event });
        res.status(200).send();
      } catch (e) {
        if (e === "already exists") res.status(409).send();
        else throw e;
      }
    },
  );

  app.put(
    "/blobs/:uuid",
    verifier(cryptoContext, db, "write stream data"),
    msgPackBody(Bytes, 15 * 1024 * 1024),
    (req, res, next) => {
      blobStore
        .put(req.params.uuid as string, req.body as Bytes)
        .then(() => onEvent({ type: "blob", uuid: req.params.uuid as string }))
        .then(() => res.status(201).send())
        .catch((e) => {
          if (e === "already exists") res.status(409).send();
          else next(e);
        });
    },
  );

  app.get("/blobs/:uuid", verifier(cryptoContext, db, "read stream data"), (req, res, next) => {
    blobStore
      .get(req.params.uuid as string)
      .then((blob) => {
        if (blob === undefined) {
          res.status(404).send();
        } else {
          res.status(200).send(blob);
        }
      })
      .catch(next);
  });

  app.use(((err: any, _req, _res, next) => {
    console.debug(err);
    next(err);
  }) satisfies ErrorRequestHandler);
}
