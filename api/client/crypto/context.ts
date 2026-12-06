import type { Bytes } from "@biko-jobs/api-client";
import type {
  CryptoRPCRequest,
  CryptoRPCResponse,
} from "@biko-jobs/api-client/crypto/worker/messages.ts";
import { RPCManager, type RPCMessage } from "@biko-jobs/api-client/crypto/worker/rpc.ts";
import { CryptoWebWorker } from "@biko-jobs/api-client/crypto/worker/web/manager.ts";
import pick from "lodash/pick.js";

export class CryptoContext {
  private worker: IWorkerThread<RPCMessage<CryptoRPCRequest>, RPCMessage<CryptoRPCResponse>>;
  private rpcManager: RPCManager<CryptoRPCRequest, CryptoRPCResponse>;

  constructor() {
    this.worker = new CryptoWebWorker();
    this.rpcManager = new RPCManager(this.worker);
  }

  close() {
    this.worker.terminate();
  }

  async scrypt(password: string, salt: Bytes, hardness: number) {
    const response = await this.rpcManager.rpc(
      { type: "scrypt", password, salt, hardness },
      "scrypt",
    );
    return response.derived;
  }

  async mlkem1024p384Encaps(publicKey: Bytes) {
    const response = await this.rpcManager.rpc(
      { type: "mlkem-1024-p384/encaps", publicKey },
      "mlkem-1024-p384/encaps",
    );
    return pick(response, ["sharedSecret", "encapsulatedKey"]);
  }

  async mlkem1024p384Decaps(privateKey: Bytes, encapsulatedKey: Bytes) {
    const response = await this.rpcManager.rpc(
      { type: "mlkem-1024-p384/decaps", privateKey, encapsulatedKey },
      "mlkem-1024-p384/decaps",
    );
    return { sharedSecret: response.sharedSecret };
  }

  async mlkem1024p384Keygen() {
    const response = await this.rpcManager.rpc(
      { type: "mlkem-1024-p384/keygen" },
      "mlkem-1024-p384/keygen",
    );
    return pick(response, ["publicKey", "privateKey"]);
  }
}

export interface IWorkerThread<Request, Response> {
  onmessage: ((msg: Response) => void) | undefined;
  onerror: ((error: unknown) => void) | undefined;
  postMessage: (msg: Request) => void;
  terminate: () => void;
}
