import "./prototypes.css";
import { useState } from "react";
import { FlowA } from "./FlowA";
import { FlowB } from "./FlowB";
import { FlowC } from "./FlowC";
import { Home } from "./Home";

/**
 * Throwaway design prototypes for the mobile redesign, served only by the dev server at
 * /prototypes?flow=a|b|c&style=slate|mint&mode=dark|light&screen=home|update.
 */
export default function Prototypes() {
  const params = new URLSearchParams(location.search);
  const flow = params.get("flow") ?? "a";
  const [screen, setScreen] = useState(params.get("screen") ?? "home");
  const close = () => setScreen("home");
  return (
    <div
      className="proto"
      data-style={params.get("style") ?? "slate"}
      data-mode={params.get("mode") ?? "dark"}
    >
      {screen === "home" ? (
        <Home onUpdate={() => setScreen("update")} />
      ) : flow === "b" ? (
        <FlowB onClose={close} />
      ) : flow === "c" ? (
        <FlowC onClose={close} />
      ) : (
        <FlowA onClose={close} fakeKeyboard={params.has("kb")} />
      )}
    </div>
  );
}
