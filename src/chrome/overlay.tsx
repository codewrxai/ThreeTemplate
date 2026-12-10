"use client";

import { useState } from "react";
import GameManager from "../three/globals";
import "./overlay.css";

/** The request the ping button sends; the default game mode answers it with `{ pong: true }`. */
const DEMO_PING_MESSAGE = "demo:ping";
/** How long the ping waits for the game's answer, in milliseconds. */
const PING_TIMEOUT_MILLISECONDS = 3000;

/** The ping button's state: idle, waiting, or the text of the last answer or failure. */
type PingStatus = { kind: "idle" } | { kind: "waiting" } | { kind: "answered"; text: string } | { kind: "failed"; text: string };

/** The fields of the game's `demo:ping` reply. */
type PingReply = { pong?: boolean };

/**
 * The React overlay above the canvas: put menus and dialogs here. The starter has one button that sends the
 * `demo:ping` request to the game over the shared message bus and shows the answer. Its state changes only when the
 * request is sent and when the reply (or a timeout) arrives; it runs no frame loop.
 */
function CustomOverlay() {
  const [pingStatus, setPingStatus] = useState<PingStatus>({ kind: "idle" });

  /** Sends `demo:ping` and shows the reply and its round-trip time. */
  const sendPing = async (): Promise<void> => {
    setPingStatus({ kind: "waiting" });
    const sentAt: number = performance.now();
    try {
      const reply = await GameManager.EventBus.Request<PingReply>(DEMO_PING_MESSAGE, null, PING_TIMEOUT_MILLISECONDS);
      const roundTripMilliseconds: number = performance.now() - sentAt;
      setPingStatus({ kind: "answered", text: `Game answered pong: ${String(reply?.pong)} in ${roundTripMilliseconds.toFixed(1)} ms` });
    } catch (requestError) {
      setPingStatus({ kind: "failed", text: requestError instanceof Error ? requestError.message : String(requestError) });
    }
  };

  const statusText: string = pingStatus.kind === "answered" || pingStatus.kind === "failed" ? pingStatus.text : "";
  return (
    <div className="overlay">
      <div className="overlay-panel">
        <button type="button" className="overlay-button" onClick={() => void sendPing()} disabled={pingStatus.kind === "waiting"}>
          {pingStatus.kind === "waiting" ? "Pinging ..." : "Ping game"}
        </button>
        <output className={pingStatus.kind === "failed" ? "overlay-answer overlay-answer-failed" : "overlay-answer"} aria-live="polite">
          {statusText}
        </output>
      </div>
    </div>
  );
}

export default CustomOverlay;
