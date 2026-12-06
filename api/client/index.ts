import type { CryptoContext } from "@biko-jobs/api-client/crypto/context.ts";
import {
  AESKey,
  generateMLDSA87P384KeyPair,
  generateMLKEM1024P384KeyPair,
  MLDSA87P384PrivateKey,
  MLDSA87P384PublicKey,
  MLKEM1024P384PrivateKey,
  MLKEM1024P384PublicKey,
  ScryptPassword,
  type Salt,
} from "@biko-jobs/api-client/crypto/index.ts";
import { mpDecoder, mpEncoder } from "@biko-jobs/api-client/messagepack.ts";
import type { Bytes } from "@biko-jobs/api-client/schemas.ts";
import * as schemas from "@biko-jobs/api-client/schemas.ts";
import pick from "lodash/pick.js";
import { z } from "zod";

export type { Bytes } from "@biko-jobs/api-client/schemas.ts";

export type ClientErrorInfo =
  | { type: "http error"; status: number }
  | { type: "websocket error"; event: Event }
  | { type: "stream create conflict"; name: string }
  | { type: "blob create conflict"; uuid: string }
  | { type: "duplicate event"; uuid: string }
  | { type: "stream keys incomplete" }
  | { type: "master key post conflict"; name: string; uuid: string }
  | { type: "not authorized" };

export class ClientError extends Error {
  info: ClientErrorInfo;

  constructor(info: ClientErrorInfo) {
    let message: string = `[${info.type}]`;
    switch (info.type) {
      case "http error":
        message += ` status ${info.status}`;
        break;
      case "websocket error":
      case "stream keys incomplete":
      case "not authorized":
        break;
      case "stream create conflict":
        message += ` ${info.name}`;
        break;
      case "blob create conflict":
      case "duplicate event":
        message += ` ${info.uuid}`;
        break;
      case "master key post conflict":
        message += `${info.uuid} (${info.name})`;
        break;
      default:
        info satisfies never;
    }
    super(message);
    this.info = info;
  }
}

function raiseForStatus(res: { ok: boolean; status: number }) {
  if (!res.ok) {
    if (res.status === 401) throw new ClientError({ type: "not authorized" });
    throw new ClientError({ type: "http error", status: res.status });
  }
}

async function apiFetch(
  baseUrl: string,
  endpointComponents: string[],
  options?: {
    method?: RequestInit["method"];
    body?: unknown;
    query?: Record<string, string>;
    auth?: AuthToken;
  },
): Promise<{ ok: boolean; status: number; body: unknown }> {
  const endpoint = endpointComponents.map((c) => encodeURIComponent(c)).join("/");
  const fetchOptions: RequestInit = {};
  if (options?.method !== undefined) fetchOptions.method = options.method;
  if (options?.body !== undefined) {
    fetchOptions.body = mpEncoder.encode(options.body);
    fetchOptions.headers = { "Content-Type": "application/vnd.msgpack" };
  }
  const searchParams = new URLSearchParams();
  if (options?.query !== undefined) {
    for (const [param, value] of Object.entries(options.query)) {
      searchParams.append(param, value);
    }
  }
  if (options?.auth !== undefined) {
    fetchOptions.headers = fetchOptions.headers ?? {};
    Object.assign(fetchOptions.headers, { Authorization: options.auth.tokenStr });
  }
  const res = await fetch(`${baseUrl}/${endpoint}?${searchParams.toString()}`, fetchOptions);
  const bodyBytes = await res.bytes();
  let body: unknown = undefined;
  if (res.headers.get("Content-Type") === "application/vnd.msgpack") {
    body = mpDecoder.decode(bodyBytes);
  } else {
    body = bodyBytes;
  }
  return { ...pick(res, ["ok", "status"]), body };
}

export type WebSocketSubscriber = {
  getStream: (name: string) => Stream | undefined;
  getMasterKey: (uuid: string) => MasterKeyPair | undefined;
  onClose: () => void;
  onError: (error: unknown) => void;
  onEvent: (event: SubscriptionEvent) => void;
};

export class ApiClient {
  baseUrl: string;
  private ws: WebSocket | undefined;
  private subscribers: Set<WebSocketSubscriber>;
  private cryptoContext: CryptoContext;

  constructor(baseUrl: string, cryptoContext: CryptoContext) {
    this.baseUrl = baseUrl;
    this.subscribers = new Set();
    this.cryptoContext = cryptoContext;
  }

  async listMasterKeys(): Promise<MasterKeyPublic[]> {
    const res = await apiFetch(this.baseUrl, ["master-keys"]);
    raiseForStatus(res);
    const body = z.array(schemas.MasterKeyPublic).parse(res.body);
    return Promise.all(body.map((k) => MasterKeyPublic.fromWireFormat(k)));
  }

  async getMasterKeyPair(password: MasterKeyPassword): Promise<MasterKeyPair> {
    const res = await apiFetch(this.baseUrl, ["master-keys", password.uuid, "get-private"], {
      method: "POST",
      body: password.hash,
    });
    raiseForStatus(res);
    const body = schemas.MasterKey.parse(res.body);
    const mkPublic = await MasterKeyPublic.fromWireFormat(body);
    const encryptionKeyPrivate = await MLKEM1024P384PrivateKey.import(
      { type: "ciphertext", data: body.encryptionKeyPrivateEncrypted },
      password.scryptPassword,
    );
    const signingKeyPrivate = await MLDSA87P384PrivateKey.import(
      { type: "ciphertext", data: body.signingKeyPrivateEncrypted },
      password.scryptPassword,
    );
    return new MasterKeyPair({
      publicKey: mkPublic,
      password,
      encryptionKeyPrivate: encryptionKeyPrivate,
      signingKeyPrivate: signingKeyPrivate,
    });
  }

  async addMasterKeyPair(keyPair: MasterKeyPair, auth: AuthToken): Promise<void> {
    const res = await apiFetch(this.baseUrl, ["master-keys"], {
      method: "POST",
      body: await keyPair.toWireFormat(),
      auth,
    });
    if (res.status === 409) {
      throw new ClientError({
        type: "master key post conflict",
        uuid: keyPair.uuid,
        name: keyPair.name,
      });
    }
    raiseForStatus(res);
  }

  async addStream(request: AddStreamRequest, auth: AuthToken): Promise<Stream> {
    const streamKey = await AESKey.generate();
    const encryptedStreamKeysArrayP = request.access.map(
      async (mkp) =>
        [
          mkp.uuid,
          (
            await streamKey.encryptKey(
              this.cryptoContext,
              mkp.encryptionPublicKey,
              `stream key/${request.name}`,
            )
          ).data,
        ] as const,
    );
    const encryptedStreamKeys = new Map(await Promise.all(encryptedStreamKeysArrayP));
    const body: schemas.AddStreamRequest = {
      name: request.name ?? null,
      keys: encryptedStreamKeys,
    };
    const res = await apiFetch(this.baseUrl, ["streams", request.name], {
      method: "PUT",
      body,
      auth,
    });
    switch (res.status) {
      case 409:
        throw new ClientError({ type: "stream create conflict", name: request.name });
      case 422:
        throw new ClientError({ type: "stream keys incomplete" });
    }
    raiseForStatus(res);
    return new Stream(request.name, streamKey, z.number().parse(res.body));
  }

  async listStreams(masterKey: MasterKeyPair, authToken: AuthToken): Promise<Array<Stream>> {
    const res = await apiFetch(this.baseUrl, ["streams"], {
      method: "GET",
      auth: authToken,
    });
    raiseForStatus(res);
    const body = schemas.StreamList.parse(res.body);
    const streamsP = body.map(async ({ name, keys, number }) => {
      const encryptedKey = keys.get(masterKey.uuid)!;
      const key = await AESKey.decryptKey(
        this.cryptoContext,
        masterKey.encryptionKeyPrivate,
        {
          type: "ciphertext",
          data: encryptedKey,
        },
        `stream key/${name}`,
      );
      return new Stream(name, key, number);
    });
    return Promise.all(streamsP);
  }

  async getEventsByStreams(streams: Stream[], authToken: AuthToken): Promise<StreamEvent[]> {
    const res = await apiFetch(this.baseUrl, ["events"], {
      method: "GET",
      auth: authToken,
      query: {
        streams: mpEncoder.encode(new Set(streams.map((stream) => stream.number))).toBase64(),
      },
    });
    raiseForStatus(res);
    const responseBody = schemas.StreamEvents.parse(res.body);
    const streamsMap = new Map(streams.map((stream) => [stream.name, stream]));
    const eventPs = responseBody.events.map(async (event) => {
      const stream = streamsMap.get(event.stream)!;
      const decrypted = await stream.key.decrypt({ type: "ciphertext", data: event.data });
      const decoded = mpDecoder.decode(decrypted.data);
      return { uuid: event.uuid, data: decoded, stream } satisfies StreamEvent;
    });
    return Promise.all(eventPs);
  }

  async addEvent(event: StreamEvent, auth: AuthToken) {
    const encoded = mpEncoder.encode(event.data);
    const encrypted = await event.stream.key.encrypt({ type: "plaintext", data: encoded });
    const res = await apiFetch(this.baseUrl, ["events"], {
      method: "POST",
      body: {
        stream: event.stream.name,
        uuid: event.uuid,
        data: encrypted.data,
      } satisfies schemas.StreamEvent,
      auth,
    });
    if (res.status === 409) throw new ClientError({ type: "duplicate event", uuid: event.uuid });
    raiseForStatus(res);
  }

  async putBlob(blob: StreamBlob, auth: AuthToken) {
    const encrypted = await blob.stream.key.encrypt({ type: "plaintext", data: blob.data });
    const res = await apiFetch(this.baseUrl, ["blobs", blob.uuid], {
      method: "PUT",
      body: encrypted.data,
      auth,
    });
    if (res.status === 409) {
      throw new ClientError({ type: "blob create conflict", uuid: blob.uuid });
    }
    raiseForStatus(res);
  }

  async getBlob(uuid: string, stream: Stream, auth: AuthToken): Promise<StreamBlob | undefined> {
    const res = await apiFetch(this.baseUrl, ["blobs", uuid], { auth });
    if (res.status === 404) {
      return undefined;
    }
    raiseForStatus(res);
    const body = schemas.Bytes.parse(res.body);
    const decrypted = await stream.key.decrypt({ type: "ciphertext", data: body });
    return { uuid, data: decrypted.data, stream };
  }

  private async eventsSocketMessageHandler(msgEvent: MessageEvent<Blob>) {
    const data = await msgEvent.data.bytes();
    const decoded = mpDecoder.decode(data);
    const socketEvent = schemas.SocketEvent.parse(decoded);
    for (const subscriber of this.subscribers) {
      switch (socketEvent.type) {
        case "new stream":
          {
            let streamKey: AESKey | undefined = undefined;
            for (const [masterKeyUUID, encryptedStreamKey] of socketEvent.stream.keys.entries()) {
              const mk = subscriber.getMasterKey(masterKeyUUID);
              if (mk === undefined) continue;
              streamKey = await AESKey.decryptKey(
                this.cryptoContext,
                mk.encryptionKeyPrivate,
                {
                  type: "ciphertext",
                  data: encryptedStreamKey,
                },
                `stream key/${socketEvent.stream.name}`,
              );
              break;
            }
            if (streamKey === undefined) continue;
            const stream = new Stream(
              socketEvent.stream.name,
              streamKey,
              socketEvent.stream.number,
            );
            subscriber.onEvent({ type: "new stream", stream });
          }
          break;
        case "stream event":
          {
            const stream = subscriber.getStream(socketEvent.event.stream);
            if (stream === undefined) continue;
            const decrypted = await stream.key.decrypt({
              type: "ciphertext",
              data: socketEvent.event.data,
            });
            const decoded = mpDecoder.decode(decrypted.data);
            subscriber.onEvent({
              type: "stream event",
              event: { uuid: socketEvent.event.uuid, data: decoded, stream },
            });
          }
          break;
        case "blob": {
          subscriber.onEvent({ type: "blob", uuid: socketEvent.uuid });
          break;
        }
        default:
          socketEvent satisfies never;
      }
    }
  }

  syncSocketState() {
    if (this.subscribers.size === 0) {
      if (this.ws === undefined || this.ws.readyState === WebSocket.CLOSED) {
        this.ws = undefined;
        return;
      }
      const ws = this.ws;
      this.ws = undefined;
      ws.close();
    } else {
      if (this.ws !== undefined && this.ws.readyState !== WebSocket.CLOSED) {
        return;
      }
      const ws = new WebSocket(`${this.baseUrl}/events`);
      ws.onmessage = (msgEvent: MessageEvent<Blob>) =>
        this.eventsSocketMessageHandler(msgEvent).catch((error: unknown) => {
          for (const subscriber of this.subscribers) {
            subscriber.onError(error);
          }
        });
      ws.onerror = (event: Event) => {
        for (const subscriber of this.subscribers) {
          subscriber.onError(new ClientError({ type: "websocket error", event }));
        }
      };
      ws.onclose = () => {
        for (const subscriber of this.subscribers) {
          subscriber.onClose();
        }
      };
      this.ws = ws;
    }
  }

  subscribeEvents(subscriber: WebSocketSubscriber): () => void {
    this.subscribers.add(subscriber);
    this.syncSocketState();
    return () => {
      this.subscribers.delete(subscriber);
      this.syncSocketState();
    };
  }
}

export class MasterKeyPassword {
  uuid: string;
  scryptPassword: ScryptPassword;
  hash: Bytes;
  private constructor(opts: { uuid: string; password: ScryptPassword; hash: Bytes }) {
    this.uuid = opts.uuid;
    this.scryptPassword = opts.password;
    this.hash = opts.hash;
  }

  static async init(context: CryptoContext, publicKey: MasterKeyPublic, password: string) {
    const scryptPassword = await ScryptPassword.derive(
      context,
      password,
      publicKey.passwordSalt,
      publicKey.passwordHardness,
    );
    return new MasterKeyPassword({
      uuid: publicKey.uuid,
      password: scryptPassword,
      hash: await scryptPassword.hash(),
    });
  }
}

export class MasterKeyPublic {
  name: string;
  uuid: string;
  passwordSalt: Salt;
  passwordHardness: number;
  encryptionPublicKey: MLKEM1024P384PublicKey;
  signingPublicKey: MLDSA87P384PublicKey;
  constructor(opts: {
    name: string;
    uuid: string;
    passwordSalt: Salt;
    passwordHardness: number;
    encryptionKey: MLKEM1024P384PublicKey;
    signingKey: MLDSA87P384PublicKey;
  }) {
    this.name = opts.name;
    this.uuid = opts.uuid;
    this.passwordSalt = opts.passwordSalt;
    this.passwordHardness = opts.passwordHardness;
    this.encryptionPublicKey = opts.encryptionKey;
    this.signingPublicKey = opts.signingKey;
  }

  static async fromWireFormat(mk: schemas.MasterKeyPublic): Promise<MasterKeyPublic> {
    const encryptionPublicKey = await MLKEM1024P384PublicKey.import(mk.encryptionKeyPublic);
    const signingPublicKey = await MLDSA87P384PublicKey.import(mk.signingKeyPublic);
    return new MasterKeyPublic({
      name: mk.name,
      uuid: mk.uuid,
      passwordSalt: { type: "salt", data: mk.passwordSalt },
      passwordHardness: mk.passwordHardness,
      encryptionKey: encryptionPublicKey,
      signingKey: signingPublicKey,
    });
  }
}

export class MasterKeyPair {
  publicKey: MasterKeyPublic;
  encryptionKeyPrivate: MLKEM1024P384PrivateKey;
  signingKeyPrivate: MLDSA87P384PrivateKey;
  password: MasterKeyPassword;
  constructor(opts: {
    publicKey: MasterKeyPublic;
    password: MasterKeyPassword;
    encryptionKeyPrivate: MLKEM1024P384PrivateKey;
    signingKeyPrivate: MLDSA87P384PrivateKey;
  }) {
    this.publicKey = opts.publicKey;
    this.encryptionKeyPrivate = opts.encryptionKeyPrivate;
    this.signingKeyPrivate = opts.signingKeyPrivate;
    this.password = opts.password;
  }

  get uuid() {
    return this.publicKey.uuid;
  }

  get name() {
    return this.publicKey.name;
  }

  static async generate(
    context: CryptoContext,
    uuid: string,
    name: string,
    password: string,
    hardness: number = 16,
  ) {
    const salt: Salt = { type: "salt", data: crypto.getRandomValues(new Uint8Array(16)) };
    const encryptionKeyPair = await generateMLKEM1024P384KeyPair(context);
    const signingKeyPair = await generateMLDSA87P384KeyPair(context);
    const publicKey = new MasterKeyPublic({
      name,
      uuid,
      passwordSalt: salt,
      passwordHardness: hardness,
      encryptionKey: encryptionKeyPair.publicKey,
      signingKey: signingKeyPair.publicKey,
    });
    const mkPassword = await MasterKeyPassword.init(context, publicKey, password);
    return new MasterKeyPair({
      publicKey,
      encryptionKeyPrivate: encryptionKeyPair.privateKey,
      signingKeyPrivate: signingKeyPair.privateKey,
      password: mkPassword,
    });
  }

  async toWireFormat(): Promise<schemas.MasterKey> {
    return {
      name: this.publicKey.name,
      uuid: this.publicKey.uuid,
      passwordSalt: this.publicKey.passwordSalt.data,
      passwordHardness: this.publicKey.passwordHardness,
      passwordHash: this.password.hash,
      encryptionKeyPublic: this.publicKey.encryptionPublicKey.export(),
      encryptionKeyPrivateEncrypted: (
        await this.encryptionKeyPrivate.export(this.password.scryptPassword)
      ).data,
      signingKeyPublic: await this.publicKey.signingPublicKey.export(),
      signingKeyPrivateEncrypted: (
        await this.signingKeyPrivate.export(this.password.scryptPassword)
      ).data,
    };
  }
}

export class AuthToken {
  token: schemas.AuthToken;
  tokenStr: string;
  private constructor(token: schemas.AuthToken) {
    this.token = token;
    this.tokenStr = mpEncoder.encode(token).toBase64();
  }

  static async init(opts: {
    cryptoContext: CryptoContext;
    masterKey: MasterKeyPair;
    expiry: Temporal.Instant;
    permissions: Set<schemas.Permission>;
  }): Promise<AuthToken> {
    const expiryStr = opts.expiry.toString();
    const authorization: schemas.Authorization = {
      expiry: expiryStr,
      permissions: opts.permissions,
    };
    const packed = mpEncoder.encode(authorization);
    const signed = await opts.masterKey.signingKeyPrivate.sign(
      opts.cryptoContext,
      packed,
      "auth token",
    );
    const token: schemas.AuthToken = {
      masterKeyId: opts.masterKey.publicKey.uuid,
      authorization,
      signature: signed.signature,
    };
    return new AuthToken(token);
  }

  static import(bytes: Bytes) {
    const token = schemas.AuthToken.parse(mpDecoder.decode(bytes));
    return new AuthToken(token);
  }

  static fromStr(tokenStr: string) {
    return AuthToken.import(Uint8Array.fromBase64(tokenStr));
  }
}

export class Stream {
  name: string;
  key: AESKey;
  number: number;
  constructor(uuid: string, key: AESKey, number: number) {
    this.name = uuid;
    this.key = key;
    this.number = number;
  }

  async trustedSerialize(): Promise<string> {
    const toPack = {
      number: this.number,
      name: this.name,
      key: (await this.key.trustedExport()).data,
    };
    const packed = mpEncoder.encode(toPack);
    return packed.toBase64();
  }

  static async deserialize(serialize: string): Promise<Stream> {
    const unpacked = mpDecoder.decode(Uint8Array.fromBase64(serialize)) as {
      number: number;
      name: string;
      key: Bytes;
    };
    const key = await AESKey.import({ type: "unencrypted key material", data: unpacked.key });
    return new Stream(unpacked.name, key, unpacked.number);
  }
}

export type SubscriptionEvent =
  | {
      type: "new stream";
      stream: Stream;
    }
  | {
      type: "stream event";
      event: StreamEvent;
    }
  | { type: "blob"; uuid: string };

export type StreamEvent<T = unknown> = {
  uuid: string;
  stream: Stream;
  data: T;
};

export type StreamBlob = {
  uuid: string;
  data: Bytes;
  stream: Stream;
};

export type AddStreamRequest = {
  name: string;
  access: MasterKeyPublic[];
};
