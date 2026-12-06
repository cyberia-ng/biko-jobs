import uniqueId from "lodash/uniqueId.js";
import type { Salt } from "@biko-jobs/api-client/crypto/index.ts";
import type {
  ClientMessage,
  RPCMessage,
  ServerMessage,
} from "@biko-jobs/api-client/crypto/rpc-types.ts";
import type { Bytes } from "@biko-jobs/api-client";

export class CryptoWorkerManager {
  private worker: Worker;
  private inFlightRequests: Map<
    string,
    { resolve: (data: ClientMessage) => void; reject: (error: unknown) => void }
  >;

  constructor() {
    this.worker = this.startWorker();
    this.inFlightRequests = new Map();
  }

  private startWorker(): Worker {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    worker.onerror = (evt) => {
      for (const { reject } of this.inFlightRequests.values()) {
        reject(evt);
      }
      this.inFlightRequests.clear();
      console.error(evt);
      this.worker = this.startWorker();
    };
    worker.onmessage = (evt: MessageEvent<RPCMessage<ClientMessage>>) =>
      this.handleMessage(evt.data);
    return worker;
  }

  private handleMessage(msg: RPCMessage<ClientMessage>) {
    const requestCb = this.inFlightRequests.get(msg.requestId);
    this.inFlightRequests.delete(msg.requestId);
    requestCb?.resolve(msg.message);
  }

  private async rpc<Type extends ClientMessage["type"], T = Extract<ClientMessage, { type: Type }>>(
    message: ServerMessage,
    expectedResponseType: Type,
  ): Promise<T> {
    const requestId = uniqueId();
    const response = await new Promise<ClientMessage>((resolve, reject) => {
      this.inFlightRequests.set(requestId, { resolve, reject });
      this.worker.postMessage({ requestId, message } satisfies RPCMessage<ServerMessage>);
    });
    if (response.type !== expectedResponseType) {
      throw new Error("unexpected response type");
    }
    return response as T;
  }

  close() {
    this.worker.terminate();
  }

  async ping() {
    await this.rpc({ type: "ping" }, "pong");
  }

  async scrypt(password: string, salt: Salt, hardness: number) {
    const response = await this.rpc(
      { type: "scrypt", password, salt: salt.data, hardness },
      "scrypt",
    );
    return response.derived;
  }

  async mlkem1024p384Keygen() {
    const response = await this.rpc({ type: "mlkem-1024-p384/keygen" }, "mlkem-1024-p384/keygen");
    return { publicKey: response.publicKey, privateKey: response.privateKey };
  }

  async mlkem1024p384Encaps(publicKey: Bytes) {
    const response = await this.rpc(
      { type: "mlkem-1024-p384/encaps", publicKey },
      "mlkem-1024-p384/encaps",
    );
    return { encapsulatedKey: response.encapsulatedKey, sharedSecret: response.sharedSecret };
  }

  async mlkem1024p384Decaps(privateKey: Bytes, encapsulatedKey: Bytes) {
    const response = await this.rpc(
      { type: "mlkem-1024-p384/decaps", privateKey, encapsulatedKey },
      "mlkem-1024-p384/decaps",
    );
    return { sharedSecret: response.sharedSecret };
  }
}
