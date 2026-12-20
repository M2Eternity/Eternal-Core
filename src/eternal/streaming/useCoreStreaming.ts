// Core 1.4.0: Settings.tsx calls this once. It reads Vibepollo while Settings › Streaming is open (every few seconds,
// so On/Off and "Streaming right now" stay true), Steam's switches for Library (moved there from Gaming Mode), and
// subscribes Settings to both, so the rows re-render when they change.
import { useEffect } from "react";
import { refreshSteamTools } from "../devices/steam";
import { useCoreSecrets } from "../coreApi";
import { refreshVibepollo, useVibepollo } from "./vibepollo";

export function useCoreStreaming(active: boolean, category: string) {
  const streaming = active && category === "streaming";
  useEffect(() => {
    if (!streaming) return;
    void refreshVibepollo();
    const timer = window.setInterval(() => { if (!useVibepollo.getState().busy) void refreshVibepollo(); }, 6000);
    return () => window.clearInterval(timer);
  }, [streaming]);
  useEffect(() => { if (active && category === "library") void refreshSteamTools(); }, [active, category]);
  useVibepollo((state) => state.host);
  useVibepollo((state) => state.config);
  useVibepollo((state) => state.apps);
  useVibepollo((state) => state.clients);
  useVibepollo((state) => state.error);
  useVibepollo((state) => state.busy);
  useVibepollo((state) => state.restartDue);
  useCoreSecrets((state) => state.set);
}
