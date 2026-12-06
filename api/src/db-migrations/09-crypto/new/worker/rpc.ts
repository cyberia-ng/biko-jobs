import type { IWorkerThread } from "@biko-jobs/api-client/crypto/context.ts";
import uniqueId from "lodash/uniqueId.js";

export type RPCMessage<T> = { requestId: string; message: T };

export class RPCManager<Request, Response extends { type: string }> {
  private inFlightRequests: Map<
    string,
    { resolve: (data: Response) => void; reject: (error: unknown) => void }
  >;
  private postMessage: (msg: RPCMessage<Request>) => void;

  constructor(worker: IWorkerThread<RPCMessage<Request>, RPCMessage<Response>>) {
    this.inFlightRequests = new Map();
    this.postMessage = worker.postMessage.bind(worker);
    worker.onmessage = this.handleMessage.bind(this);
    worker.onerror = this.handleError.bind(this);
  }

  handleMessage(msg: RPCMessage<Response>) {
    const requestCb = this.inFlightRequests.get(msg.requestId);
    this.inFlightRequests.delete(msg.requestId);
    requestCb?.resolve(msg.message);
  }

  handleError(error: unknown) {
    const rejectCbs = this.inFlightRequests.values().map(({ reject }) => reject);
    this.inFlightRequests.clear();
    rejectCbs.forEach((reject) => reject(error));
  }

  async rpc<Type extends Response["type"], T = Extract<Response, { type: Type }>>(
    message: Request,
    expectedResponseType: Type,
  ): Promise<T> {
    const requestId = uniqueId();
    const response = await new Promise<Response>((resolve, reject) => {
      this.inFlightRequests.set(requestId, { resolve, reject });
      this.postMessage({ requestId, message } satisfies RPCMessage<Request>);
    });
    if (response.type !== expectedResponseType) {
      throw new Error("unexpected response type");
    }
    return response as unknown as T;
  }
}
