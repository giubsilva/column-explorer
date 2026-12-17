// The README demo page: the real app on a made-up PC, plus a drawn mouse pointer
// (a headless browser does not draw one, and a viewer needs to see where the clicks go).
import React from "react";
import ReactDOM from "react-dom/client";
import { startDemoBackend } from "./demoBackend";
import "../../src/styles.css";

startDemoBackend();

const pointer = document.createElement("div");
pointer.style.cssText =
  "position:fixed;left:0;top:0;width:22px;height:22px;pointer-events:none;z-index:99999;transition:transform 90ms linear";
pointer.innerHTML =
  '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2 L4 19 L8.5 14.8 L11.6 21.5 L14.4 20.3 L11.4 13.7 L17.6 13.7 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
document.body.appendChild(pointer);
window.addEventListener(
  "mousemove",
  (e) => (pointer.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`),
  true,
);

// Imported after the backend is in place: the app asks it for the first folder at once.
void import("../../src/app/App").then(({ default: App }) => {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
});
