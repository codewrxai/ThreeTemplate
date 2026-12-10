import { MESSAGE_SOURCE_TAG } from "./protocol.ts";
import type { MessageBus, MessageData, MessageEnvelope, MessageHandler } from "./protocol.ts";

/** How long a {@link WindowMessageBus.Request} waits for its reply when the caller names no timeout, in milliseconds. */
export const DEFAULT_REQUEST_TIMEOUT_MILLISECONDS = 5000;

/**
 * The part of a browser `Window` the bus uses. A real `window` satisfies it; tests pass a fake built on `EventTarget`.
 */
export interface MessageWindow {
    /** Adds the bus's `message` listener. */
    addEventListener(type: "message", listener: (event: Event) => void): void;
    /** Removes the bus's `message` listener. */
    removeEventListener(type: "message", listener: (event: Event) => void): void;
    /** Posts one envelope, transferring the buffers in `transfer`. */
    postMessage(message: MessageEnvelope, targetOrigin: string, transfer?: Transferable[]): void;
    /** The window's location; only `origin` is read. */
    location: { origin: string };
}

/** A request waiting for its reply. */
interface PendingRequest {
    /** Resolves the request's promise with the reply's data. */
    resolve: (data: MessageData) => void;
    /** Rejects the request's promise. */
    reject: (reason: Error) => void;
    /** The timeout that rejects the request when no reply arrives. */
    timeoutHandle: ReturnType<typeof setTimeout>;
}

/**
 * The message bus of the three.js game platform: the game and the React chrome share one window, so messages ride on
 * `window.postMessage` to the page's own origin, in the Babylon Toolkit EventBus envelope. Only messages whose
 * `event.source` is this window, whose origin is this page's origin and that carry the `eventbus` tag are delivered.
 *
 * Replies (envelopes with `replyTo`) settle the matching {@link WindowMessageBus.Request} and never reach handlers.
 *
 * @example
 * const bus = new WindowMessageBus(window);
 * bus.OnMessage("demo:ping", (data, envelope) => bus.Reply(envelope, { pong: true }));
 * const reply = await bus.Request<{ pong: boolean }>("demo:ping");
 */
export class WindowMessageBus implements MessageBus {
    /** The window messages are posted to and received from. */
    private readonly targetWindow: MessageWindow;
    /** The only origin messages are posted to and accepted from. */
    private readonly allowedOrigin: string;
    /** Handlers by message name. */
    private readonly handlersByName: Map<string, Set<MessageHandler>> = new Map();
    /** Requests waiting for a reply, by request id. */
    private readonly pendingRequests: Map<number, PendingRequest> = new Map();
    /** The id the next request gets. */
    private nextRequestId: number = 1;
    /** True once {@link WindowMessageBus.Dispose} ran: posts are then dropped. */
    private isDisposed: boolean = false;
    /** The window `message` listener, kept so Dispose can remove it. */
    private readonly messageListener: (event: Event) => void;

    /**
     * Creates the bus and starts listening on the window.
     * @param targetWindow The shared window (`window` in the browser).
     * @param allowedOrigin The origin to post to and accept; defaults to the window's own origin.
     */
    constructor(targetWindow: MessageWindow, allowedOrigin?: string) {
        this.targetWindow = targetWindow;
        this.allowedOrigin = allowedOrigin ?? targetWindow.location.origin;
        this.messageListener = (event: Event): void => this.handleWindowMessage(event as MessageEvent);
        this.targetWindow.addEventListener("message", this.messageListener);
    }

    /**
     * Calls `handler` for every message named `messageName`.
     * @param messageName The message name, for example `"game:paused"`.
     * @param handler Receives the message data and the whole envelope.
     */
    public OnMessage<TData extends MessageData>(messageName: string, handler: MessageHandler<TData>): void {
        let handlers: Set<MessageHandler> | undefined = this.handlersByName.get(messageName);
        if (handlers == null) {
            handlers = new Set();
            this.handlersByName.set(messageName, handlers);
        }
        handlers.add(handler as unknown as MessageHandler);
    }

    /**
     * Posts a message to every handler on this window.
     * @param messageName The message name.
     * @param data The payload, omitted when there is none.
     * @param binary Bytes sent beside the payload. Transferred, so the caller's buffer is detached afterwards.
     */
    public PostMessage(messageName: string, data?: MessageData, binary?: ArrayBuffer): void {
        this.postEnvelope(this.createEnvelope(messageName, data, binary));
    }

    /**
     * Stops calling `handler` for `messageName`.
     * @param messageName The message name it was added for.
     * @param handler The handler passed to {@link WindowMessageBus.OnMessage}.
     */
    public RemoveHandler<TData extends MessageData>(messageName: string, handler: MessageHandler<TData>): void {
        const handlers: Set<MessageHandler> | undefined = this.handlersByName.get(messageName);
        if (handlers == null) return;
        handlers.delete(handler as unknown as MessageHandler);
        if (handlers.size === 0) this.handlersByName.delete(messageName);
    }

    /** Removes every handler. Pending requests keep waiting for their replies. */
    public ResetHandlers(): void {
        this.handlersByName.clear();
    }

    /**
     * Posts a request and resolves with the reply's data.
     * @param messageName The request's message name, for example `"demo:ping"`.
     * @param data The request payload.
     * @param timeoutMilliseconds How long to wait for the reply (default 5000).
     * @returns The reply's data.
     * @throws {Error} Rejects when no reply arrives in time or the bus is disposed first.
     */
    public Request<TReply extends MessageData>(messageName: string, data?: MessageData, timeoutMilliseconds: number = DEFAULT_REQUEST_TIMEOUT_MILLISECONDS): Promise<TReply> {
        if (this.isDisposed) return Promise.reject(new Error(`WindowMessageBus: cannot send "${messageName}", the bus is disposed.`));
        const requestId: number = this.nextRequestId++;
        const replyPromise: Promise<TReply> = new Promise<TReply>((resolve, reject) => {
            const timeoutHandle: ReturnType<typeof setTimeout> = setTimeout(() => {
                this.pendingRequests.delete(requestId);
                reject(new Error(`WindowMessageBus: request "${messageName}" got no reply within ${timeoutMilliseconds} ms.`));
            }, timeoutMilliseconds);
            this.pendingRequests.set(requestId, { resolve: resolve as (data: MessageData) => void, reject, timeoutHandle });
        });
        const envelope: MessageEnvelope = this.createEnvelope(messageName, data);
        envelope.requestId = requestId;
        this.postEnvelope(envelope);
        return replyPromise;
    }

    /**
     * Answers a request received by a handler. Does nothing when the envelope is not a request.
     * @param request The envelope the handler received.
     * @param data The reply payload.
     */
    public Reply(request: MessageEnvelope, data?: MessageData): void {
        if (request.requestId == null) return;
        const envelope: MessageEnvelope = this.createEnvelope(request.message, data);
        envelope.replyTo = request.requestId;
        this.postEnvelope(envelope);
    }

    /** Removes the window listener and every handler, and rejects pending requests. */
    public Dispose(): void {
        if (this.isDisposed) return;
        this.isDisposed = true;
        this.targetWindow.removeEventListener("message", this.messageListener);
        this.handlersByName.clear();
        for (const [requestId, pendingRequest] of this.pendingRequests) {
            clearTimeout(pendingRequest.timeoutHandle);
            pendingRequest.reject(new Error(`WindowMessageBus: request ${requestId} was cancelled because the bus was disposed.`));
        }
        this.pendingRequests.clear();
    }

    /**
     * Builds an envelope, leaving out the fields that carry nothing.
     * @param messageName The message name.
     * @param data The payload.
     * @param binary The bytes sent beside the payload.
     * @returns The envelope.
     */
    private createEnvelope(messageName: string, data?: MessageData, binary?: ArrayBuffer): MessageEnvelope {
        const envelope: MessageEnvelope = { source: MESSAGE_SOURCE_TAG, message: messageName };
        if (data !== undefined) envelope.data = data;
        if (binary !== undefined) envelope.binary = binary;
        return envelope;
    }

    /**
     * Posts an envelope to the window at the allowed origin, transferring its binary payload.
     * @param envelope The envelope to post.
     */
    private postEnvelope(envelope: MessageEnvelope): void {
        if (this.isDisposed) return;
        const transferList: Transferable[] = envelope.binary !== undefined ? [envelope.binary] : [];
        this.targetWindow.postMessage(envelope, this.allowedOrigin, transferList);
    }

    /**
     * Validates one window message and delivers it: a reply settles its request, anything else goes to the handlers of
     * its name.
     * @param event The window `message` event.
     */
    private handleWindowMessage(event: MessageEvent): void {
        if (event.source !== (this.targetWindow as unknown) || event.origin !== this.allowedOrigin) return;
        const envelope: MessageEnvelope | null = WindowMessageBus.readEnvelope(event.data);
        if (envelope == null) return;
        if (envelope.replyTo != null) {
            this.settleRequest(envelope);
            return;
        }
        const handlers: Set<MessageHandler> | undefined = this.handlersByName.get(envelope.message);
        if (handlers == null) return;
        const payload: MessageData = envelope.data ?? null;
        // A copy, so a handler that removes itself or adds another does not change this delivery.
        for (const handler of [...handlers]) {
            try {
                handler(payload, envelope);
            } catch (handlerError) {
                console.error(`WindowMessageBus: a handler of "${envelope.message}" threw.`, handlerError);
            }
        }
    }

    /**
     * Resolves the request a reply answers. A reply to a request this bus did not send is ignored.
     * @param reply The reply envelope.
     */
    private settleRequest(reply: MessageEnvelope): void {
        const requestId: number = reply.replyTo as number;
        const pendingRequest: PendingRequest | undefined = this.pendingRequests.get(requestId);
        if (pendingRequest == null) return;
        this.pendingRequests.delete(requestId);
        clearTimeout(pendingRequest.timeoutHandle);
        pendingRequest.resolve(reply.data ?? null);
    }

    /**
     * Returns the data as an envelope when it carries the `eventbus` tag and a message name, otherwise null.
     * @param data The `MessageEvent.data` received.
     * @returns The envelope, or null for an unrelated window message.
     */
    private static readEnvelope(data: unknown): MessageEnvelope | null {
        if (data == null || typeof data !== "object") return null;
        const candidate = data as Partial<MessageEnvelope>;
        if (candidate.source !== MESSAGE_SOURCE_TAG || typeof candidate.message !== "string") return null;
        return candidate as MessageEnvelope;
    }
}
