"use client";

import { useState } from "react";
import GameManager from "../three/globals";
import { PLATFORM_NAME } from "./loading";
import "./overlay.css";

/** The request the ping button sends; the game mode answers it with `{ pong: true }`. */
const DEMO_PING_MESSAGE = "demo:ping";
/** How long the ping waits for the game's answer, in milliseconds. */
const PING_TIMEOUT_MILLISECONDS = 3000;
/** Posted to pause or resume the game. Data: `{ paused: boolean }`. */
const GAME_PAUSE_MESSAGE = "game:pause";

/** The ping button's state: idle, waiting, or the text of the last answer or failure. */
type PingStatus = { kind: "idle" } | { kind: "waiting" } | { kind: "answered"; text: string } | { kind: "failed"; text: string };

/** The fields of the game's `demo:ping` reply. */
type PingReply = { pong?: boolean };

/**
 * The React overlay above the canvas: put menus and dialogs here. The starter shows the platform's name, a Pause / Resume
 * button that posts `game:pause`, and a ping button that sends the `demo:ping` request and shows the answer. Its state is
 * discrete (paused, last ping answer), set on events only; it runs no frame loop.
 */
function CustomOverlay() {
  const [pingStatus, setPingStatus] = useState<PingStatus>({ kind: "idle" });
  const [isPaused, setPaused] = useState<boolean>(false);

  /** Pauses the game, or resumes it when it is paused. */
  const togglePause = (): void => {
    const nextPaused: boolean = !isPaused;
    setPaused(nextPaused);
    GameManager.EventBus.PostMessage(GAME_PAUSE_MESSAGE, { paused: nextPaused });
  };

  /** Sends `demo:ping` and shows the answer and its round-trip time. */
  const sendPing = async (): Promise<void> => {
    setPingStatus({ kind: "waiting" });
    const sentAt: number = performance.now();
    try {
      const reply = await GameManager.EventBus.Request<PingReply>(DEMO_PING_MESSAGE, null, PING_TIMEOUT_MILLISECONDS);
      const roundTripMilliseconds: number = Math.round(performance.now() - sentAt);
      if (reply?.pong === true) setPingStatus({ kind: "answered", text: `Pong in ${roundTripMilliseconds} ms` });
      else setPingStatus({ kind: "failed", text: "Unexpected answer" });
    } catch {
      setPingStatus({ kind: "failed", text: "No answer" });
    }
  };

  const statusText: string = pingStatus.kind === "answered" || pingStatus.kind === "failed" ? pingStatus.text : "";
  return (
    <div className="overlay">
      <div className="overlay-title">{PLATFORM_NAME}</div>
      <div className="overlay-panel">
        <div className="overlay-buttons">
          <button type="button" className="overlay-button overlay-button-pause" aria-pressed={isPaused} onClick={togglePause}>
            {isPaused ? "Resume" : "Pause"}
          </button>
          <button type="button" className="overlay-button" onClick={() => void sendPing()} disabled={pingStatus.kind === "waiting"}>
            Ping
          </button>
        </div>
        <output className={pingStatus.kind === "failed" ? "overlay-answer overlay-answer-failed" : "overlay-answer"} aria-live="polite">
          {statusText}
        </output>
      </div>
    </div>
  );
}

export default CustomOverlay;
