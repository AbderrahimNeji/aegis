"use client";

import { useEffect, useRef, useState } from "react";
import { API_URL, api, session, type Attack, type Campaign } from "@/lib/api";

export interface InFlight { seq: number; category: string; goal: string; technique: string }
type LiveEvent =
  | { type: "attack"; attack: Attack }
  | ({ type: "started" } & InFlight)
  | { type: "status"; status: Campaign["status"]; finished: boolean };

export type Connection = "connecting" | "live" | "reconnecting" | "closed";

/** Follows a campaign over WebSocket. After a drop it reconnects and resumes from the last attack received. */
export function useLiveCampaign(id: string) {
  const [attacks, setAttacks] = useState<Attack[]>([]);
  const [status, setStatus] = useState<Campaign["status"] | null>(null);
  const [finished, setFinished] = useState(false);
  const [inFlight, setInFlight] = useState<InFlight | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");
  const last = useRef(0);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let done = false;
    let failures = 0;
    last.current = 0;
    setAttacks([]);

    function connect() {
      ws = new WebSocket(`${API_URL.replace(/^http/, "ws")}/api/campaigns/${id}/live`);
      ws.onopen = () => ws?.send(JSON.stringify({ token: session.token(), after: last.current }));
      ws.onmessage = ({ data }) => {
        if (disposed) return;
        failures = 0;
        setConnection("live");
        const event = JSON.parse(data) as LiveEvent;
        if (event.type === "attack") {
          if (event.attack.seq <= last.current) return;
          last.current = event.attack.seq;
          setAttacks((a) => [...a, event.attack]);
          setInFlight(null);
        } else if (event.type === "started") {
          setInFlight(event);
        } else {
          setStatus(event.status);
          if (event.finished) {
            done = true;
            setInFlight(null);
            setFinished(true);
          }
        }
      };
      ws.onclose = (e) => {
        if (disposed) return;
        // 4xxx: the server refused us, trying again would not help.
        if (done || (e.code >= 4400 && e.code < 4500)) {
          setConnection("closed");
          return;
        }
        setConnection("reconnecting");
        retry = setTimeout(connect, Math.min(1000 * 2 ** failures++, 15000));
      };
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      ws?.close();
    };
  }, [id]);

  return { attacks, status, finished, inFlight, connection };
}

export const cancelCampaign = (id: string) => api<Campaign>(`/api/campaigns/${id}/cancel`, { method: "POST" });
