"use client";
import { useEffect, useId, useState } from "react";
import { ridgefrontAiPage } from "../lib/ridgefront-ai-page.mjs";

// Development interface only. No provider, entitlement endpoint, or data access.
// Drafts exist only in component memory, never in local storage or network calls.
export function RidgefrontAiPanel({ pathname }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const panelId = useId();
  const draftId = useId();
  const page = ridgefrontAiPage(pathname);
  // Close on navigation so shift and incident controls are never covered.
  // Discard drafts when the page changes.
  useEffect(() => { setOpen(false); setDraft(""); }, [pathname]);

  return (
    <section aria-label="Ridgefront AI Assistant" style={{ margin: "12px 0", padding: 12,
      border: "1px solid #a5b4fc", borderRadius: 12, background: "#fff", color: "#18203a",
      boxSizing: "border-box", minWidth: 0 }}>
      <button type="button" aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen(value => !value)}
        style={{ minHeight: 44, maxWidth: "100%", padding: "8px 14px", border: 0,
          borderRadius: 8, background: "#3730a3", color: "#fff", fontWeight: 700,
          cursor: "pointer", whiteSpace: "normal" }}>
        {open ? "Close Ridgefront AI Assistant" : "✦ Ridgefront AI Assistant"}
      </button>
      <span style={{ display: "inline-block", margin: "8px 12px", fontSize: "0.9em" }}>
        Development preview · AI not connected
      </span>
      <div id={panelId} hidden={!open}>
        <h2 style={{ fontSize: "1.1em", margin: "8px 0" }}>Ridgefront AI Assistant</h2>
        <p style={{ margin: "8px 0" }}>Current area: <strong>{page}</strong></p>
        <p>Prepare a question as a temporary draft. AI responses, company data access and allowance tracking are not connected yet. Do not enter confidential information.</p>
        <label htmlFor={draftId} style={{ display: "block", fontWeight: 600 }}>Your question</label>
        <textarea id={draftId} rows={3} maxLength={2000} value={draft}
          onChange={event => setDraft(event.target.value)}
          placeholder="What would you like help with?"
          style={{ display: "block", width: "100%", maxWidth: "100%", boxSizing: "border-box",
            margin: "8px 0", padding: 10, font: "inherit", border: "1px solid #64748b",
            borderRadius: 8, background: "#fff", color: "#18203a", resize: "vertical" }} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button type="button" disabled style={{ minHeight: 44 }}>Send · not connected</button>
          <button type="button" onClick={() => setDraft("")} disabled={!draft}
            style={{ minHeight: 44 }}>Clear draft</button>
        </div>
        <p role="status" style={{ fontSize: "0.9em", margin: "8px 0" }}>Nothing is sent or saved. Drafts disappear on navigation, company changes, reload or sign out.</p>
      </div>
    </section>
  );
}
