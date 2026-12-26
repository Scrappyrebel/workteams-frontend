"use client";

import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { formatBooksSendResult } from "../lib/books/books-receipt.mjs";

export default function SendToBooksButton({ companyId }) {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let alive = true;
    if (!companyId) return;
    (async () => {
      try {
        const {
          data: { session },
        } = await supabase().auth.getSession();
        if (!session?.access_token) return;
        const res = await fetch(
          `/api/books/send?company_id=${encodeURIComponent(companyId)}`,
          { headers: { Authorization: `Bearer ${session.access_token}` } }
        );
        const out = await res.json().catch(() => ({}));
        if (alive) setConnected(Boolean(out.connected));
      } catch {
        // Stay hidden if the check cannot be made.
      }
    })();
    return () => {
      alive = false;
    };
  }, [companyId]);

  if (!companyId || !connected) return null;

  async function send() {
    setBusy(true);
    setMessage("");
    try {
      const {
        data: { session },
      } = await supabase().auth.getSession();
      const res = await fetch("/api/books/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {}),
        },
        body: JSON.stringify({ company_id: companyId }),
      });
      const out = await res.json().catch(() => ({}));
      setMessage(formatBooksSendResult(out, res.ok));
    } catch {
      setMessage("The send could not be confirmed. Check Ridgefront Accounting before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
      <h3 style={{ marginTop: 0 }}>Ridgefront Accounting</h3>
      <p style={{ color: "var(--muted)" }}>
        Send this company&rsquo;s invoice payments from the last 45 days to the
        books. Accounting reports which payments were saved or skipped; some skipped payments may need review.
      </p>
      <button type="button" onClick={send} disabled={busy}>
        {busy ? "Sending…" : "Send to books now"}
      </button>
      {message && (
        <p role="status" style={{ color: "var(--muted)", marginBottom: 0 }}>
          {message}
        </p>
      )}
    </section>
  );
}
