"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getSafetyRegistry } from "../lib/ridgefront-update-safety.mjs";
import { makeEmergencyUpdateObservation, verifiedEmergencyReceipt } from "../lib/dashboard-update-observations.mjs";
import { supabase } from "../lib/supabase";
import { useCompany } from "../lib/company-context";

// Big red emergency button. Opens a sheet: pick who gets alerted (Owner or
// Managers & Supervisors), type what's wrong, send. The alert goes out as a
// push notification plus an in-app record.
export default function EmergencyButton({ compact = false, updateScopeLabel }) {
  const { company, member } = useCompany();
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState("owner");
  const [message, setMessage] = useState("");
  const [category, setCategory] = useState("emergency");
  const [sending, setSending] = useState(false);
  const updateCurrent=useRef(null);
  updateCurrent.current={open,message,category,sending};
  const updateObservation = useMemo(() => makeEmergencyUpdateObservation(() => {
    if(typeof window!=="undefined")getSafetyRegistry().invalidate();
  }),[company?.id,member?.id]);
  useEffect(() => {
    if(!company?.id||!member?.id)return;
    return getSafetyRegistry().registerGuard(()=>updateObservation.safe()&&!updateCurrent.current?.open&&
      updateCurrent.current?.message===""&&updateCurrent.current?.category==="emergency"&&!updateCurrent.current?.sending,
      {retainOnUnmount:updateObservation.retain,label:updateScopeLabel});
  },[company?.id,member?.id,updateObservation,updateScopeLabel]);
  useEffect(()=>{
    if(!open&&!message&&category==="emergency"&&!sending&&updateObservation.safe())
      getSafetyRegistry().signalCheckpoint();
  },[open,message,category,sending,updateObservation]);
  function observedOpen(value){updateObservation.opening(value);setOpen(value)}
  function observedMessage(value){updateObservation.message(value);setMessage(value)}
  function observedCategory(value){updateObservation.category(value);setCategory(value)}
  function observedAudience(value){updateObservation.audience();setAudience(value)}

  async function send() {
    if (!message.trim()) {
      alert("Tell them what's wrong first.");
      return;
    }
    const updateTicket=updateObservation.begin();
    setSending(true);
    try {
      const { data: { session } } = await supabase().auth.getSession();
      const res = await fetch("/api/emergency/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify({
          companyId: company.id,
          audience,
          category,
          message: message.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Send failed");
      updateObservation.finish(updateTicket,verifiedEmergencyReceipt(res,json));
      observedOpen(false);
      observedMessage("");
      observedCategory("emergency");
      alert(
        json.pushReady
          ? "🚨 Alert sent. They're being notified now."
          : "Alert saved in the app. Push notifications aren't set up yet — tell your manager to enable them in the app menu."
      );
    } catch (e) {
      updateObservation.finish(updateTicket,false);
      alert("Could not send: " + e.message);
    }
    setSending(false);
  }

  if (!company || !member) return null;

  return (
    <>
      <button
        data-rf-managed-work=""
        onClick={() => observedOpen(true)}
        style={{
          background: "#b3261e",
          color: "#fff",
          border: "none",
          borderRadius: compact ? 12 : 999,
          padding: compact ? "8px 14px" : "14px 30px",
          fontWeight: 800,
          fontSize: compact ? "0.9rem" : "1.05rem",
          cursor: "pointer",
          boxShadow: "0 2px 8px rgba(179,38,30,.35)",
        }}
      >
        🚨 Emergency
      </button>

      {open && (
        <div
          data-rf-managed-work=""
          onClick={() => observedOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.5)",
            zIndex: 1000,
            display: "flex",
            alignItems: "flex-end",
            justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              borderRadius: "20px 20px 0 0",
              padding: 24,
              width: "100%",
              maxWidth: 520,
              maxHeight: "85vh",
              overflowY: "auto",
            }}
          >
            <h3 style={{ margin: "0 0 6px", color: "#b3261e" }}>🚨 Send emergency alert</h3>
            <p style={{ color: "var(--muted)", fontSize: "0.9rem", margin: "0 0 16px" }}>
              If they&apos;ve enabled notifications, this buzzes their phone immediately, even with the app closed.
            </p>

            <div style={{ fontWeight: 800, fontSize: "0.9rem", marginBottom: 8 }}>Who should get it?</div>
            <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
              {[
                { key: "owner", label: "The owner", desc: "Goes straight to the owner only" },
                { key: "leaders", label: "Managers & supervisors", desc: "Everyone who can respond and acknowledge" },
              ].map((a) => (
                <button
                  key={a.key}
                  onClick={() => observedAudience(a.key)}
                  style={{
                    textAlign: "left",
                    padding: "12px 16px",
                    borderRadius: 12,
                    border: audience === a.key ? "2px solid #b3261e" : "1px solid var(--line)",
                    background: audience === a.key ? "#fdf0ef" : "#fff",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontWeight: 800 }}>{a.label}</div>
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>{a.desc}</div>
                </button>
              ))}
            </div>

            <div style={{ fontWeight: 800, fontSize: "0.9rem", marginBottom: 8 }}>What kind of help is needed?</div>
            <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
              {[
                ["clock_issue", "Clock-in / clock-out problem"],
                ["safety", "Safety or emergency"],
                ["customer_issue", "Customer / communication-book problem"],
                ["schedule_coverage", "Schedule / coverage / no-show problem"],
                ["proof_upload", "Photo / video / proof upload problem"],
                ["equipment", "Equipment or supply problem"],
                ["emergency", "Other urgent problem"],
              ].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => observedCategory(key)}
                  style={{
                    textAlign: "left",
                    padding: "10px 14px",
                    borderRadius: 12,
                    border: category === key ? "2px solid #b3261e" : "1px solid var(--line)",
                    background: category === key ? "#fdf0ef" : "#fff",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ fontWeight: 800, fontSize: "0.9rem", marginBottom: 8 }}>What's wrong?</div>
            <textarea
              value={message}
              onChange={(e) => observedMessage(e.target.value)}
              placeholder="e.g. Pipe burst at a client's site, water everywhere — need help now"
              rows={3}
              maxLength={500}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "12px",
                borderRadius: 12,
                border: "1px solid var(--line)",
                fontSize: "1rem",
                fontFamily: "inherit",
              }}
            />

            <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
              <button
                onClick={() => observedOpen(false)}
                style={{
                  flex: 1,
                  padding: "14px",
                  borderRadius: 999,
                  border: "1px solid var(--line)",
                  background: "#fff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                onClick={send}
                disabled={sending}
                style={{
                  flex: 2,
                  padding: "14px",
                  borderRadius: 999,
                  border: "none",
                  background: "#b3261e",
                  color: "#fff",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                {sending ? "Sending…" : "🚨 Send alert now"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
