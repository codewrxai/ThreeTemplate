/** Tag every bridge message carries, so unrelated window messages are ignored. Matches the Babylon Toolkit EventBus. */
export const MESSAGE_SOURCE_TAG = "eventbus";

/** Version of the bridge handshake. Raised only when the envelope changes incompatibly. */
export const BRIDGE_PROTOCOL_VERSION = 1;

/** Any value JSON can carry. */
export type MessageData = null | boolean | number | string | MessageData[] | { [key: string]: MessageData };

/** One message on the wire, in either direction. */
export interface MessageEnvelope {
    /** Always {@link MESSAGE_SOURCE_TAG}. */
    source: typeof MESSAGE_SOURCE_TAG;
    /** Message name, for example `"game:paused"`. */
    message: string;
    /** Structured payload. Omitted when the message carries none. */
    data?: MessageData;
    /** Raw bytes sent beside the payload. Transferred, never encoded as text. */
    binary?: ArrayBuffer;
    /** Set on a request. The reply repeats it in {@link MessageEnvelope.replyTo}. */
    requestId?: number;
    /** Set on a reply: the `requestId` it answers. */
    replyTo?: number;
}

/** Message names the bridge itself uses. Game code never posts these. */
export const BridgeMessage = {
    /** Game to host: the game side is listening. Data: `{ protocol: number }`. */
    Ready: "bridge:ready",
    /** Host to game: the host accepts the game. Data: `{ protocol: number }`. */
    Hello: "bridge:hello",
    /** Game to host: loading progress. Data: `{ progress: number }` from 0 to 100. */
    LoadProgress: "OnLoadProgress",
    /** Game to host: the game is ready to be shown. */
    LoadComplete: "OnLoadComplete",
    /** Game to host: the game ended. Data: `{ code: number, message: string }`. */
    Exit: "bridge:exit",
    /** Host to game: whether the game may hold the pointer. Data: `{ wanted: boolean }`. */
    PointerLock: "bridge:pointer-lock",
    /** Host to game: open another level of the running game. Data: `{ level: string }`, for example `"/Game/Maps/Level02"`. */
    OpenLevel: "bridge:open-level",
    /** Game to host: a level finished loading. Data: `{ level: string }`. */
    LevelChanged: "bridge:level-changed",
} as const;

/** Handler for one named message. */
export type MessageHandler<TData extends MessageData = MessageData> = (data: TData, envelope: MessageEnvelope) => void;

/** The API every bus offers — the Babylon Toolkit EventBus API plus `Request`. */
export interface MessageBus {
    /** Calls `handler` for every message named `messageName`. */
    OnMessage<TData extends MessageData>(messageName: string, handler: MessageHandler<TData>): void;
    /** Posts a message. `binary` is transferred, so the caller's buffer is detached. */
    PostMessage(messageName: string, data?: MessageData, binary?: ArrayBuffer): void;
    /** Stops calling `handler` for `messageName`. */
    RemoveHandler<TData extends MessageData>(messageName: string, handler: MessageHandler<TData>): void;
    /** Removes every handler. */
    ResetHandlers(): void;
    /** Posts a request and resolves with the reply's data, or rejects after `timeoutMilliseconds` (default 5000). */
    Request<TReply extends MessageData>(messageName: string, data?: MessageData, timeoutMilliseconds?: number): Promise<TReply>;
    /** Removes the window listener and every handler, and rejects pending requests. */
    Dispose(): void;
}
