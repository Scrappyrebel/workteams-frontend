"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { formatBooksSendResult } from "../lib/books/books-receipt.mjs";

export default function SendToBooksButton({ companyId }) {
  // Retain the immediate per-company tap lock across company selection
  // changes in this mounted wrapper; the keyed panel never carries a
  // previous company's connection status or receipt into the next panel.
  const pending = useRef(new Set());
  if (!companyId) return null;
  return <CompanyBooksSend key={companyId} companyId={companyId} pending={pending.current} />;
}

function CompanyBooksSend({ companyId, pending }) {
  const [connected, setConnected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const scopeRef = useRef(null);

  useLayoutEffect(() => {
    const scope = {};
    scopeRef.current = scope;
    return () => {
      if (scopeRef.current === scope) scopeRef.current = null;
    };
  }, [companyId]);

  useEffect(() => {
    const scope = scopeRef.current;
    const active = () => Boolean(scope) && scopeRef.current === scope;
    setConnected(null);
    (async () => {
      try {
        const { data: { session }, error } = await supabase().auth.getSession();
        if (!active() || error || !session?.access_token || !session.user?.id) return;
        const res = await fetch(
          `/api/books/send?company_id=${encodeURIComponent(companyId)}`,
          { headers: { Authorization: `Bearer ${session.access_token}` } }
        );
        const out = await res.json().catch(() => null);
        if (active() && res.ok && out?.connected === true) {
          setConnected({ userId: session.user.id, scope });
        }
      } catch {
        // Stay hidden if the current company's connection cannot be verified.
      }
    })();
  }, [companyId]);

  if (!companyId || !connected) return null;

  async function send() {
    const scope = scopeRef.current;
    const active = () => Boolean(scope) && scopeRef.current === scope;
    if (!active() || connected.scope !== scope) return;
    if (pending.has(companyId)) {
      setMessage("A send is already pending for this company. Check Accounting after it finishes.");
      return;
    }
    pending.add(companyId);
    setBusy(true);
    setMessage("");
    try {
      const { data: { session }, error } = await supabase().auth.getSession();
      if (!active()) return;
      if (error || !session?.access_token || session.user?.id !== connected.userId) {
        setConnected(null);
        return;
      }
      const res = await fetch("/api/books/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ company_id: companyId }),
      });
      const out = await res.json().catch(() => null);
      if (!active()) return;
      const { data: { session: current }, error: sessionError } = await supabase().auth.getSession();
      if (!active()) return;
      if (sessionError || !current?.access_token || current.user?.id !== connected.userId) {
        setConnected(null);
        return;
      }
      if (res.ok && out?.companyId !== companyId) {
        setMessage("The send could not be confirmed for this company. Check Ridgefront Accounting before trying again.");
      } else {
        setMessage(formatBooksSendResult(out, res.ok));
      }
    } catch {
      if (active()) setMessage("The send could not be confirmed. Check Ridgefront Accounting before trying again.");
    } finally {
      pending.delete(companyId);
      if (active()) setBusy(false);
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
