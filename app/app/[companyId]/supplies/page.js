"use client";

import FieldPractice from "../../../../components/FieldPractice";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { useClockedIn, requireClockedIn } from "../../../../lib/use-clocked-in";
import { canUseWithRole } from "../../../../lib/tiers";
import { buildIdentityPayload, identityValuesEntered, isMissingIdentityColumnError, identityLineParts, supplyItemMatchesSearch } from "../../../../lib/supply-item-identity";

import { readSupplyRows, missingSupplyReadColumn } from "../../../../lib/supply-register-read.mjs";

const emptyForm = {
  name: "",
  category: "",
  vendor: "",
  sku: "",
  quantity_on_hand: "0",
  unit: "units",
  reorder_level: "0",
  cost_per_unit: "",
  notes: "",
  location_id: "",
};

const CONDITION_LABEL = {
  good: "Good",
  needs_repair: "Needs repair",
  broken: "Broken",
  replaced: "Replaced",
};

// Display only (W19): the stored default unit label is the plural
// "units", which reads wrong at a quantity of exactly 1 ("1 units
// on hand"). Singularize only that exact default at exactly 1 —
// every other stored unit label renders as recorded.
function unitFor(unit, qty) {
  return Number(qty) === 1 && unit === "units" ? "unit" : unit;
}

function conditionOf(item) {
  return item?.condition && CONDITION_LABEL[item.condition] ? item.condition : "good";
}

function fmtDate(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}

function fmtWhen(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}

export default function SuppliesPage() {
  const { company, member } = useCompany();
  return <CompanySupplies key={JSON.stringify([company?.id, member?.id, member?.role, company?.effectiveTier || company?.tier])} />;
}

function CompanySupplies() {
  const { company, member, loading } = useCompany();
  const readVersion = useRef(0);
  const inventoryVersion = useRef(0);
  const historyVersion = useRef(0);
  const locationVersion = useRef(0);
  const [locationsState, setLocationsState] = useState("loading");
  const [historyState, setHistoryState] = useState("loading");
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [readState, setReadState] = useState("loading");
  const { clockedIn } = useClockedIn();
  const [items, setItems] = useState([]);
  // Item identity (migration 087): where the stock is kept, plus the
  // probe that says whether the new columns exist yet. Fail-soft: an
  // empty locations list or a failed probe changes nothing else.
  const [locations, setLocations] = useState([]);
  const [identityReady, setIdentityReady] = useState(false);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(null);
  // Inventory control (migration 078). Everything below is additive and
  // fail-soft: until 078 runs, the probes fail quietly and the page
  // behaves exactly as the plain supplies list always has.
  const [invReady, setInvReady] = useState(false);
  const [roster, setRoster] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [requests, setRequests] = useState([]);
  const [changeNote, setChangeNote] = useState("");
  const [jobReference, setJobReference] = useState("");
  const [historyFor, setHistoryFor] = useState(null);
  const [history, setHistory] = useState({ movements: [], events: [], assignments: [] });
  const [checkoutFor, setCheckoutFor] = useState(null);
  const [checkoutForm, setCheckoutForm] = useState({ memberId: "", quantity: "1", due: "", note: "" });
  const [returnFor, setReturnFor] = useState(null);
  const [returnCondition, setReturnCondition] = useState("good");
  const [replaceFor, setReplaceFor] = useState(null);
  const [replaceForm, setReplaceForm] = useState({ replacementId: "", note: "" });
  const [requestForm, setRequestForm] = useState({ supplyId: "", quantity: "1", neededBy: "", note: "", urgency: "low" });
  const [scanOpen, setScanOpen] = useState(false);
  const [scanCode, setScanCode] = useState("");
  const [scanMsg, setScanMsg] = useState("");
  const [scanItem, setScanItem] = useState(null);
  const [scanMiss, setScanMiss] = useState("");
  const videoRef = useRef(null);
  const scanStreamRef = useRef(null);
  const scanTimerRef = useRef(null);

  useEffect(() => () => {
    if (scanTimerRef.current) clearInterval(scanTimerRef.current);
    if (scanStreamRef.current) scanStreamRef.current.getTracks().forEach((t) => t.stop());
  }, []);
  const [requestSaving, setRequestSaving] = useState(false);

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "supplies", member?.role);

  async function load() {
    if (!isManager) return loadMemberItems();
    const current = ++readVersion.current;
    setReadState("loading");
    try {
      const { data, error } = await readSupplyRows(() => supabase()
        .from("supplies")
        .select("*", { count: "exact" })
        .eq("company_id", company.id)
        .order("name").order("id"));
      if (error || !Array.isArray(data)) throw new Error("Inventory unavailable");
      if (current !== readVersion.current) return;
      setItems(data);
      setReadState("ready");
    } catch {
      if (current === readVersion.current) setReadState("failed");
    }
  }

  // Member view loads the same list WITHOUT the cost column. Only a
  // missing schema column triggers the backwards-compatible fallback.
  async function loadMemberItems() {
    const current = ++readVersion.current;
    setReadState("loading");
    try {
      const baseCols = "id, company_id, name, category, quantity_on_hand, unit, reorder_level, notes, condition";
      const read = columns => readSupplyRows(() => supabase()
        .from("supplies").select(columns, { count: "exact" })
        .eq("company_id", company.id).order("name").order("id"));
      let { data, error } = await read(`${baseCols}, vendor, sku, location_id`);
      if (missingSupplyReadColumn(error, ["vendor", "sku", "location_id", "condition"])) {
        ({ data, error } = await read(baseCols));
      }
      if (missingSupplyReadColumn(error, ["condition"])) {
        ({ data, error } = await read("id, company_id, name, category, quantity_on_hand, unit, reorder_level, notes"));
      }
      if (error || !Array.isArray(data)) throw new Error("Inventory unavailable");
      if (current !== readVersion.current) return;
      setItems(data);
      setReadState("ready");
    } catch {
      if (current === readVersion.current) setReadState("failed");
    }
  }

  // Unresolved locations must not masquerade as an empty picker.
  async function loadLocations() {
    const current = ++locationVersion.current;
    setLocationsState("loading");
    const { data, error } = await readSupplyRows(() => supabase()
      .from("locations").select("id, name", { count: "exact" })
      .eq("company_id", company.id).order("name").order("id"));
    if (current !== locationVersion.current) return;
    setLocations(error ? [] : data);
    setLocationsState(error ? "failed" : "ready");
  }

  // Probe for the migration-087 identity columns. Fail-soft both ways:
  // the form fields render either way and the save ladder is the
  // authority — this only drives the "turns on" note by the fields.
  async function probeIdentity() {
    try {
      const { error } = await supabase()
        .from("supplies")
        .select("vendor, sku, location_id")
        .eq("company_id", company.id)
        .limit(1);
      setIdentityReady(!error);
    } catch {
      setIdentityReady(false);
    }
  }

  function locationNameOf(item) {
    if (!item?.location_id) return null;
    const found = locations.find((l) => l.id === item.location_id);
    return found ? found.name : null;
  }

  // Probes + loads for the inventory-control tables. Any failure leaves
  // invReady false and the new sections simply stay off.
  async function loadInventory() {
    const current = ++inventoryVersion.current;
    setInventoryLoading(true);
    try {
      const [rosterRes, assignRes, requestRes] = await Promise.all([
        readSupplyRows(() => supabase().from("team_directory").select("id, display_name, role", { count: "exact" }).eq("company_id", company.id).order("id")),
        readSupplyRows(() => supabase()
          .from("supply_assignments").select("*", { count: "exact" })
          .eq("company_id", company.id)
          .order("checked_out_at", { ascending: false }).order("id")),
        readSupplyRows(() => supabase()
          .from("supply_restock_requests").select("*", { count: "exact" })
          .eq("company_id", company.id)
          .order("created_at", { ascending: false }).order("id")),
      ]);
      if (current !== inventoryVersion.current) return;
      if (rosterRes.error || assignRes.error || requestRes.error ||
          ![rosterRes.data, assignRes.data, requestRes.data].every(Array.isArray)) {
        throw new Error("Inventory supporting records unavailable");
      }
      setRoster(rosterRes.data);
      setAssignments(assignRes.data || []);
      setRequests(requestRes.data || []);
      setInvReady(true);
    } catch {
      if (current === inventoryVersion.current) {
        setInvReady(false);
        setRoster([]);
        setAssignments([]);
        setRequests([]);
      }
    } finally {
      if (current === inventoryVersion.current) setInventoryLoading(false);
    }
  }

  useEffect(() => {
    if (!loading && company && allowed) {
      if (isManager) load();
      else loadMemberItems();
      loadInventory();
      loadLocations();
      probeIdentity();
    }
    return () => { readVersion.current++; inventoryVersion.current++; historyVersion.current++; locationVersion.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company?.id, member?.id, allowed]);

  function nameOf(memberId, fallbackName) {
    if (fallbackName) return fallbackName;
    const found = roster.find((r) => r.id === memberId);
    return found ? found.display_name || "Unknown" : "A former member";
  }

  // Best-effort movement record. A missing log table (pre-078) or any
  // other failure never blocks the stock change itself.
  async function recordMovement(supplyId, movementType, quantityChange, quantityAfter, note, jobRef) {
    try {
      await supabase().from("supply_movements").insert({
        company_id: company.id,
        supply_id: supplyId,
        movement_type: movementType,
        quantity_change: quantityChange,
        quantity_after: quantityAfter,
        member_id: member.id,
        note: note?.trim() || null,
        job_reference: jobRef?.trim() || null,
      });
    } catch {
      /* history turns on when migration 078 runs */
    }
  }

  async function save(e) {
    e.preventDefault();
    if (!requireClockedIn(clockedIn, "add a supply item")) return;
    if (!form.name.trim()) {
      alert("Name the supply.");
      return;
    }
    setSaving(true);
    const payload = {
      company_id: company.id,
      name: form.name.trim(),
      category: form.category.trim() || null,
      quantity_on_hand: parseFloat(form.quantity_on_hand) || 0,
      unit: form.unit.trim() || "units",
      reorder_level: parseFloat(form.reorder_level) || 0,
      cost_per_unit: form.cost_per_unit === "" ? null : parseFloat(form.cost_per_unit),
      notes: form.notes.trim() || null,
    };
    // Migration 087 identity fields, written tolerantly: the full
    // payload goes first. If those columns are not there yet, values a
    // manager entered are never silently dropped — the save stops and
    // says so. Only when nothing was entered does it step down to the
    // exact payload this form has always written.
    const identity = buildIdentityPayload(form);
    const entered = identityValuesEntered(form);
    const fullPayload = { ...payload, ...identity };
    let error;
    let savedId = editing;
    const original = editing ? items.find((i) => i.id === editing) : null;
    async function writeItem(body) {
      if (editing) {
        const res = await supabase().from("supplies").update(body).eq("id", editing);
        return { error: res.error, id: editing };
      }
      const res = await supabase().from("supplies").insert(body).select("id").single();
      return { error: res.error, id: res.data?.id || null };
    }
    let writeRes = await writeItem(fullPayload);
    if (writeRes.error && isMissingIdentityColumnError(writeRes.error)) {
      if (entered) {
        setSaving(false);
        alert(`"${form.name.trim()}" could not be saved yet: the vendor, SKU and stocked-at fields turn on with the latest WorkTeams update. Nothing was saved — try again once the update is in, or clear those three fields to save the item without them.`);
        return;
      }
      writeRes = await writeItem(payload);
    }
    error = writeRes.error;
    savedId = writeRes.id || savedId;
    setSaving(false);
    if (error) alert("Could not save: " + error.message);
    else {
      // Record the quantity side of the save in the movement history:
      // a new item's starting stock is an "in"; an edit that changed the
      // count is an "adjustment" for the difference.
      if (savedId) {
        if (!editing && payload.quantity_on_hand !== 0) {
          await recordMovement(savedId, "in", payload.quantity_on_hand, payload.quantity_on_hand, changeNote, jobReference);
        } else if (editing && original) {
          const delta = payload.quantity_on_hand - Number(original.quantity_on_hand);
          if (delta !== 0) {
            await recordMovement(savedId, "adjustment", delta, payload.quantity_on_hand, changeNote, jobReference);
          }
        }
      }
      setForm(emptyForm);
      setEditing(null);
      setChangeNote("");
      setJobReference("");
      load();
    }
  }

  async function adjust(id, delta) {
    if (!requireClockedIn(clockedIn, "adjust inventory")) return;
    const item = items.find((i) => i.id === id);
    if (!item) return;
    const previous = Number(item.quantity_on_hand);
    const next = Math.max(0, previous + delta);
    if (!Number.isFinite(previous) || !Number.isFinite(next)) {
      alert("The current stock count is unavailable. Refresh before adjusting.");
      load();
      return;
    }
    if (next === previous) return;
    // Compare against the observed count in the same database update. A
    // second manager cannot overwrite an adjustment made since our read.
    const { data: confirmed, error } = await supabase().from("supplies")
      .update({ quantity_on_hand: next }).eq("company_id", company.id)
      .eq("id", id).eq("quantity_on_hand", previous).select("id").maybeSingle();
    if (error) {
      alert("Stock adjustment not confirmed. Refresh and check the count before retrying.");
    } else if (!confirmed) {
      alert("The stock count changed or is unavailable. Refresh and review it before adjusting again.");
    } else {
      const applied = next - previous;
      await recordMovement(id, applied > 0 ? "in" : "out", applied, next, null, null);
    }
    load();
  }

  async function removeItem(id, name) {
    if (!requireClockedIn(clockedIn, "remove a supply item")) return;
    if (!confirm(`Delete "${name}" from inventory?`)) return;
    const { error } = await supabase().from("supplies").delete().eq("id", id);
    if (error) alert("Could not delete: " + error.message);
    else load();
  }

  function startEdit(item) {
    setEditing(item.id);
    setForm({
      name: item.name,
      category: item.category || "",
      vendor: item.vendor || "",
      sku: item.sku || "",
      quantity_on_hand: String(item.quantity_on_hand),
      unit: item.unit || "units",
      reorder_level: String(item.reorder_level),
      cost_per_unit: item.cost_per_unit == null ? "" : String(item.cost_per_unit),
      notes: item.notes || "",
      location_id: item.location_id || "",
    });
    setChangeNote("");
    setJobReference("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function toggleHistory(item) {
    if (historyFor === item.id) {
      historyVersion.current++;
      setHistoryFor(null);
      return;
    }
    setHistoryFor(item.id);
    await loadHistory(item);
  }

  async function loadHistory(item) {
    const current = ++historyVersion.current;
    setHistoryState("loading");
    setHistory({ movements: [], events: [], assignments: [] });
    const read = (table, date) => readSupplyRows(() => supabase().from(table)
      .select("*", { count: "exact" }).eq("supply_id", item.id)
      .eq("company_id", company.id).order(date, { ascending: false }).order("id"));
    const [mv, ev, asg] = await Promise.all([
      read("supply_movements", "created_at"),
      read("supply_condition_events", "created_at"),
      read("supply_assignments", "checked_out_at"),
    ]);
    if (current !== historyVersion.current) return;
    if (mv.error || ev.error || asg.error) {
      setHistoryState("failed");
      return;
    }
    setHistory({ movements: mv.data, events: ev.data, assignments: asg.data });
    setHistoryState("ready");
  }

  async function setCondition(item, next) {
    if (!requireClockedIn(clockedIn, "update an item's condition")) return;
    const from = conditionOf(item);
    if (next === from) return;
    const { error } = await supabase().from("supplies").update({ condition: next }).eq("id", item.id);
    if (error) {
      alert("Could not update condition: " + error.message);
      return;
    }
    try {
      await supabase().from("supply_condition_events").insert({
        company_id: company.id,
        supply_id: item.id,
        event_type: "condition_change",
        from_condition: from,
        to_condition: next,
        member_id: member.id,
        note: null,
      });
    } catch {
      /* event log turns on when migration 078 runs */
    }
    load();
  }

  async function recordReplacement(item) {
    if (!requireClockedIn(clockedIn, "record a replacement")) return;
    const replacement = items.find((i) => i.id === replaceForm.replacementId);
    if (!replacement) {
      alert("Pick the item that replaced it.");
      return;
    }
    const from = conditionOf(item);
    const { error } = await supabase().from("supplies").update({ condition: "replaced" }).eq("id", item.id);
    if (error) {
      alert("Could not record the replacement: " + error.message);
      return;
    }
    try {
      await supabase().from("supply_condition_events").insert({
        company_id: company.id,
        supply_id: item.id,
        event_type: "replacement",
        from_condition: from,
        to_condition: "replaced",
        replacement_supply_id: replacement.id,
        replacement_name: replacement.name,
        member_id: member.id,
        note: replaceForm.note.trim() || null,
      });
    } catch {
      /* event log turns on when migration 078 runs */
    }
    setReplaceFor(null);
    setReplaceForm({ replacementId: "", note: "" });
    load();
  }

  async function checkout(item) {
    if (!requireClockedIn(clockedIn, "check out an item")) return;
    const holder = roster.find((r) => r.id === checkoutForm.memberId);
    if (!holder) {
      alert("Pick who is taking it.");
      return;
    }
    const qty = parseFloat(checkoutForm.quantity) || 0;
    if (qty <= 0) {
      alert("Enter a quantity greater than zero.");
      return;
    }
    const { error } = await supabase().from("supply_assignments").insert({
      company_id: company.id,
      supply_id: item.id,
      assigned_to_member_id: holder.id,
      assigned_to_name: holder.display_name || "Unknown",
      assigned_by_member_id: member.id,
      quantity: qty,
      due_back_at: checkoutForm.due || null,
      note: checkoutForm.note.trim() || null,
    });
    if (error) alert("Could not check out: " + error.message);
    else {
      setCheckoutFor(null);
      setCheckoutForm({ memberId: "", quantity: "1", due: "", note: "" });
      loadInventory();
    }
  }

  async function returnAssignment(assignment, item) {
    if (!requireClockedIn(clockedIn, "return an item")) return;
    const { error } = await supabase()
      .from("supply_assignments")
      .update({ returned_at: new Date().toISOString(), return_condition: returnCondition })
      .eq("id", assignment.id);
    if (error) {
      alert("Could not record the return: " + error.message);
      return;
    }
    // Damage found on return moves the item's condition and is recorded
    // as a condition event, so breakage is never a silent edit.
    if (item && returnCondition !== "good" && conditionOf(item) !== "replaced") {
      const { error: condError } = await supabase()
        .from("supplies")
        .update({ condition: returnCondition })
        .eq("id", item.id);
      if (!condError) {
        try {
          await supabase().from("supply_condition_events").insert({
            company_id: company.id,
            supply_id: item.id,
            event_type: "condition_change",
            from_condition: conditionOf(item),
            to_condition: returnCondition,
            member_id: member.id,
            note: "Reported on return",
          });
        } catch {
          /* event log turns on when migration 078 runs */
        }
        load();
      }
    }
    setReturnFor(null);
    setReturnCondition("good");
    loadInventory();
  }

  async function submitRequest(e) {
    e.preventDefault();
    if (!requireClockedIn(clockedIn, "request a restock")) return;
    const item = items.find((i) => i.id === requestForm.supplyId);
    if (!item) {
      alert("Pick the item you need.");
      return;
    }
    const qty = parseFloat(requestForm.quantity) || 0;
    if (qty <= 0) {
      alert("Enter a quantity greater than zero.");
      return;
    }
    setRequestSaving(true);
    const payload = {
      company_id: company.id,
      supply_id: item.id,
      supply_name: item.name,
      requested_by_member_id: member.id,
      quantity: qty,
      needed_by: requestForm.neededBy || null,
      note: requestForm.note.trim() || null,
      // Urgency level (Wendy, walkthrough 2026-11-19, #33; migration 099).
      urgency: requestForm.urgency || "low",
    };
    let { error } = await supabase().from("supply_restock_requests").insert(payload);
    let sentWithoutUrgency = false;
    if (error && /urgency/.test(error.message || "")) {
      // Migration 099 has not run yet on this database: send the
      // request without the level rather than blocking the request,
      // and say so — the level turns on with the latest update.
      const { urgency: _omit, ...rest } = payload;
      ({ error } = await supabase().from("supply_restock_requests").insert(rest));
      sentWithoutUrgency = !error;
    }
    setRequestSaving(false);
    if (error) alert("Could not send the request: " + error.message);
    else {
      if (sentWithoutUrgency) alert("Request sent. The urgency level turns on with the latest WorkTeams update.");
      setRequestForm({ supplyId: "", quantity: "1", neededBy: "", note: "", urgency: "low" });
      loadInventory();
    }
  }

  async function handleRequest(request, status) {
    if (!requireClockedIn(clockedIn, "update a restock request")) return;
    const { error } = await supabase()
      .from("supply_restock_requests")
      .update({ status, handled_by_member_id: member.id, handled_at: new Date().toISOString() })
      .eq("id", request.id);
    if (error) alert("Could not update the request: " + error.message);
    else loadInventory();
  }

  // Barcode scan (Wendy, walkthrough 2026-11-19, #17): scan a
  // chemical's barcode and the supply it belongs to comes up — the
  // code is matched against each item's SKU (migration 087). Phones
  // whose browsers can read barcodes from the camera (BarcodeDetector
  // — Chrome on Android) scan live; everywhere else the same lookup
  // works by typing the numbers printed under the barcode.
  function stopScanCamera() {
    if (scanTimerRef.current) { clearInterval(scanTimerRef.current); scanTimerRef.current = null; }
    if (scanStreamRef.current) { scanStreamRef.current.getTracks().forEach((t) => t.stop()); scanStreamRef.current = null; }
  }

  function handleScanCode(raw) {
    const code = String(raw || "").trim();
    if (!code) return;
    setScanCode(code);
    // UPC scans sometimes gain or lose a leading zero against the
    // stored SKU (UPC-A vs EAN-13), so compare with leading zeros off
    // as well as exactly.
    const strip = (s) => String(s || "").replace(/^0+/, "");
    const exact = items.filter(i => String(i.sku || "").trim() === code);
    const normalized = exact.length ? exact : items.filter(i => {
      const sku = String(i.sku || "").trim();
      return sku && strip(sku) === strip(code);
    });
    if (normalized.length > 1) {
      setScanItem(null);
      setScanMiss("");
      setScanMsg("More than one supply matches this barcode. Search by item name and stock location to select the correct item.");
      return;
    }
    const found = normalized[0];
    if (found) {
      setScanItem(found);
      setScanMiss("");
      setScanMsg("");
      setSearch(code);
    } else {
      setScanItem(null);
      setScanMiss(code);
      setScanMsg("");
    }
  }

  async function startScan() {
    setScanOpen(true);
    setScanMsg("");
    setScanItem(null);
    setScanMiss("");
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
      setScanMsg("This phone's browser can't read barcodes from the camera — type the numbers printed under the barcode below instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      scanStreamRef.current = stream;
      // The video element renders with the open panel; give it a tick.
      setTimeout(async () => {
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        const detector = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"] });
        scanTimerRef.current = setInterval(async () => {
          try {
            const codes = await detector.detect(video);
            if (codes && codes.length && codes[0].rawValue) {
              const value = String(codes[0].rawValue).trim();
              stopScanCamera();
              handleScanCode(value);
            }
          } catch { /* keep trying until the panel closes */ }
        }, 400);
      }, 50);
    } catch {
      setScanMsg("The camera didn't open — check the camera permission, or type the barcode numbers below instead.");
    }
  }

  function scanSection() {
    const canCamera = typeof window !== "undefined" && "BarcodeDetector" in window;
    return (
      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>📷 Scan a barcode</h3>
        <p style={{ color: "var(--muted)", marginTop: 0 }}>
          Scan or enter a barcode to look for a matching SKU in your own supply register.
        </p>
        {!scanOpen ? (
          <button type="button" onClick={() => void startScan()} style={button}>Scan a barcode</button>
        ) : (
          <div style={{ display: "grid", gap: 10, maxWidth: 520 }}>
            {canCamera && <video ref={videoRef} playsInline muted style={{ width: "100%", borderRadius: 14, background: "#000" }} />}
            {scanMsg && <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>{scanMsg}</p>}
            <div style={{ display: "flex", gap: 8 }}>
              <input
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                placeholder="Barcode numbers"
                inputMode="numeric"
                style={{ ...input, flex: 1, minWidth: 0 }}
              />
              <button type="button" onClick={() => handleScanCode(scanCode)} style={button}>Look it up</button>
            </div>
            {scanItem && (
              <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14 }}>
                <strong>{scanItem.name}</strong>
                <p style={{ margin: "6px 0 0", fontSize: "0.92rem" }}>
                  {Number(scanItem.quantity_on_hand)} {unitFor(scanItem.unit, scanItem.quantity_on_hand)} on hand
                  {scanItem.vendor ? ` • ${scanItem.vendor}` : ""}
                  {scanItem.category ? ` • ${scanItem.category}` : ""}
                  {locationNameOf(scanItem) ? ` • kept at ${locationNameOf(scanItem)}` : ""}
                </p>
                <p style={{ margin: "6px 0 0", fontSize: "0.85rem", color: "var(--muted)" }}>
                  It's in the list below too — the search box now shows its code.
                </p>
              </div>
            )}
            {scanMiss && (
              <div style={{ border: "1px dashed var(--line)", borderRadius: 14, padding: 14 }}>
                <p style={{ margin: 0, fontSize: "0.92rem" }}>
                  No supply in your inventory carries the code <strong>{scanMiss}</strong> yet. Put the
                  code on the supply's SKU when you add or edit it, and scans will find it.
                </p>
                {isManager && (
                  <button
                    type="button"
                    onClick={() => { setEditing(null); setForm({ ...emptyForm, sku: scanMiss }); stopScanCamera(); setScanOpen(false); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                    style={{ ...button, marginTop: 10 }}
                  >
                    Add it as a new supply with this code
                  </button>
                )}
              </div>
            )}
            <button type="button" onClick={() => { stopScanCamera(); setScanOpen(false); }} style={ghostButton}>Close scanner</button>
          </div>
        )}
      </section>
    );
  }

  function openAssignmentsFor(itemId) {
    return assignments.filter((a) => a.supply_id === itemId && !a.returned_at);
  }

  function conditionBadge(item) {
    const c = conditionOf(item);
    if (c === "good") return null;
    const style =
      c === "broken"
        ? { color: "#b3261e", fontWeight: 800 }
        : c === "needs_repair"
          ? { color: "#9a6a00", fontWeight: 800 }
          : { color: "var(--muted)", fontWeight: 800 };
    return <span style={style}> • {c === "broken" ? "✖ broken" : c === "needs_repair" ? "🔧 needs repair" : "replaced"}</span>;
  }

  function restockSection() {
    if (!invReady) {
      return (
        <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
          <h3 style={{ marginTop: 0 }}>Restock requests</h3>
          {inventoryLoading ? <p role="status">Loading assignments and requests…</p> : <>
            <p role="status">Inventory assignments and requests are currently unavailable. Check your connection or ask a manager to verify setup.</p>
            <button type="button" onClick={loadInventory}>Retry assignments and requests</button>
          </>}
        </section>
      );
    }
    // Open requests sort urgent first (Wendy, walkthrough 2026-11-19,
    // #33); requests are loaded newest-first and the sort is stable,
    // so requests at the same level stay newest-first.
    const URGENCY_RANK = { urgent: 0, running_low: 1, low: 2 };
    const open = requests
      .filter((r) => r.status === "open")
      .sort((a, b) => (URGENCY_RANK[a.urgency] ?? 2) - (URGENCY_RANK[b.urgency] ?? 2));
    const closed = requests.filter((r) => r.status !== "open");
    const ordered = [...open, ...closed];
    return (
      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>Restock requests</h3>
        <form onSubmit={submitRequest} style={{ display: "grid", gap: 10, maxWidth: 520 }}>
          <select
            value={requestForm.supplyId}
            onChange={(e) => setRequestForm({ ...requestForm, supplyId: e.target.value })}
            style={input}
            required
          >
            <option value="">Pick the item you need…</option>
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({Number(i.quantity_on_hand)} {unitFor(i.unit, i.quantity_on_hand)} on hand)
              </option>
            ))}
          </select>
          <div style={{ display: "flex", gap: 8 }}>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              How many
              <input
                type="number"
                min="0"
                step="any"
                value={requestForm.quantity}
                onChange={(e) => setRequestForm({ ...requestForm, quantity: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              Needed by
              <input
                type="date"
                value={requestForm.neededBy}
                onChange={(e) => setRequestForm({ ...requestForm, neededBy: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
          </div>
          <label style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
            How urgent
            <select
              value={requestForm.urgency}
              onChange={(e) => setRequestForm({ ...requestForm, urgency: e.target.value })}
              style={{ ...input, marginTop: 6 }}
            >
              <option value="urgent">🔴 Urgent — we're OUT, need it ASAP</option>
              <option value="running_low">🟠 Running low — needed in the next couple of days</option>
              <option value="low">⚪ Low — at least a week left</option>
            </select>
          </label>
          <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--muted)" }}>
            Urgent requests flag an immediate need; running low suggests the next couple of days, and low suggests at least a week of supply remaining. Delivery depends on manager approval and stock availability.
          </p>
          <input
            value={requestForm.note}
            onChange={(e) => setRequestForm({ ...requestForm, note: e.target.value })}
            placeholder="Note (optional)"
            style={input}
          />
          <button type="submit" disabled={requestSaving} style={button}>
            {requestSaving ? "Sending…" : "Request restock"}
          </button>
        </form>
        <div style={{ display: "grid", gap: 8, marginTop: 16 }}>
          {ordered.length === 0 && <p style={{ color: "var(--muted)", margin: 0 }}>No restock requests yet.</p>}
          {ordered.map((r) => {
            const overdue = r.status === "open" && r.needed_by && new Date(r.needed_by) < new Date(new Date().toDateString());
            return (
              <div key={r.id} style={{ fontSize: "0.92rem" }}>
                <strong>{r.supply_name}</strong> × {Number(r.quantity)}
                {r.urgency === "urgent" && <span style={{ color: "#b3261e", fontWeight: 800 }}> • 🔴 URGENT — out of it</span>}
                {r.urgency === "running_low" && <span style={{ color: "#9a6a00", fontWeight: 800 }}> • 🟠 running low</span>}
                {r.needed_by ? ` • needed by ${fmtDate(r.needed_by)}` : ""}
                {overdue && <span style={{ color: "#b3261e", fontWeight: 800 }}> • overdue</span>}
                <span style={{ color: "var(--muted)" }}>
                  {" "}• asked by {nameOf(r.requested_by_member_id, null)}
                  {r.note ? ` • ${r.note}` : ""}
                  {r.status === "handled" ? ` • ✅ handled by ${nameOf(r.handled_by_member_id, null)}` : ""}
                  {r.status === "dismissed" ? ` • dismissed by ${nameOf(r.handled_by_member_id, null)}` : ""}
                </span>
                {isManager && r.status === "open" && (
                  <span style={{ marginLeft: 8 }}>
                    <button onClick={() => handleRequest(r, "handled")} style={smallGhostButton}>Mark handled</button>{" "}
                    <button onClick={() => handleRequest(r, "dismissed")} style={smallGhostButton}>Dismiss</button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  if (loading || !company) return <p>Loading…</p>;
  if (!allowed) {
    return (
      <div>
        <p className="eyebrow">SUPPLIES</p>
        <h2 style={{ fontSize: "1.8rem" }}>🔒 Inventory</h2>
        <section className="panel" style={{ padding: 22, marginTop: 18 }}>
          <p>Supply tracking is a <strong>Pro</strong> feature.</p>
          <Link href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
            See plans →
          </Link>
        </section>
      </div>
    );
  }

  if (readState === "loading") return <p role="status">Loading inventory…</p>;
  if (readState === "failed") return <div role="alert">Inventory could not load. <button type="button" onClick={isManager ? load : loadMemberItems}>Retry inventory</button></div>;

  const locationReadNotice = locationsState !== "ready" && (locationsState === "loading"
    ? <p role="status">Loading stocked-at locations…</p>
    : <p role="alert">Stocked-at locations could not be verified. Location names and location search may be incomplete. <button type="button" onClick={loadLocations}>Retry locations</button></p>);
  const lowStock = items.filter((i) => Number(i.quantity_on_hand) <= Number(i.reorder_level));
  // Search is purely additive: an empty search shows the list exactly
  // as it has always been, and every count above still uses all items.
  const displayedItems = items.filter((i) => supplyItemMatchesSearch(i, locationNameOf(i), search));

  // ---- Member view: the list, who has what, and restock requests.
  // No costs, no editing — costs stay manager-only, exactly as before.
  if (!isManager) {
    const mine = assignments.filter((a) => a.assigned_to_member_id === member.id && !a.returned_at);
    return (
      <div>
        <p className="eyebrow">SUPPLIES</p>
        <h2 style={{ fontSize: "1.8rem" }}>Inventory</h2>
        {locationReadNotice}
        {lowStock.length > 0 && (
          <p style={{ color: "#b3261e", fontWeight: 700 }}>
            ⚠️ {lowStock.length} item{lowStock.length === 1 ? "" : "s"} at or below reorder level
          </p>
        )}
        <FieldPractice initial="stock" />
        {invReady && mine.length > 0 && (
          <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
            <h3 style={{ marginTop: 0 }}>Checked out to you</h3>
            {mine.map((a) => {
              const item = items.find((i) => i.id === a.supply_id);
              return (
                <p key={a.id} style={{ margin: "6px 0" }}>
                  <strong>{item ? item.name : "An item"}</strong> × {Number(a.quantity)}
                  {a.due_back_at ? ` • due back ${fmtDate(a.due_back_at)}` : ""}
                  {a.note ? ` • ${a.note}` : ""}
                </p>
              );
            })}
          </section>
        )}
        {scanSection()}
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search supplies — name, category, vendor, SKU, location, notes…"
          style={{ ...input, marginBottom: 14 }}
        />
        <div style={{ display: "grid", gap: 10 }}>
          {items.length === 0 && <p style={{ color: "var(--muted)" }}>No supplies tracked yet.</p>}
          {items.length > 0 && displayedItems.length === 0 && (
            <p style={{ color: "var(--muted)" }}>No supplies match “{search}”.</p>
          )}
          {displayedItems.map((i) => {
            const low = Number(i.quantity_on_hand) <= Number(i.reorder_level);
            const out = openAssignmentsFor(i.id);
            return (
              <div
                key={i.id}
                className="portal-card"
                style={{
                  minHeight: 0,
                  padding: "14px 18px",
                  borderLeft: low ? "4px solid #b3261e" : undefined,
                }}
              >
                <strong>{i.name}</strong>
                {low && <span style={{ color: "#b3261e", fontWeight: 800 }}> ⚠️ low</span>}
                {conditionBadge(i)}
                <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                  {i.category ? `${i.category} • ` : ""}
                  {Number(i.quantity_on_hand)} {unitFor(i.unit, i.quantity_on_hand)} on hand
                </div>
                {identityLineParts(i, locationNameOf(i)).length > 0 && (
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                    {identityLineParts(i, locationNameOf(i)).join(" • ")}
                  </div>
                )}
                {i.notes && <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>{i.notes}</div>}
                {out.map((a) => (
                  <div key={a.id} style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                    📤 Out with {nameOf(a.assigned_to_member_id, a.assigned_to_name)} × {Number(a.quantity)}
                    {a.due_back_at ? ` • due back ${fmtDate(a.due_back_at)}` : ""}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        {restockSection()}
      </div>
    );
  }

  // ---- Manager view: the original page, extended.
  const needsAttention = items.filter((i) => ["needs_repair", "broken"].includes(conditionOf(i)));

  return (
    <div>
      <p className="eyebrow">SUPPLIES</p>
      <h2 style={{ fontSize: "1.8rem" }}>Inventory</h2>
        {locationReadNotice}
      {lowStock.length > 0 && (
        <p style={{ color: "#b3261e", fontWeight: 700 }}>
          ⚠️ {lowStock.length} item{lowStock.length === 1 ? "" : "s"} at or below reorder level
        </p>
      )}
      <FieldPractice initial="stock" />
      {invReady && needsAttention.length > 0 && (
        <p style={{ color: "#9a6a00", fontWeight: 700 }}>
          🔧 {needsAttention.length} item{needsAttention.length === 1 ? "" : "s"} need{needsAttention.length === 1 ? "s" : ""} repair or {needsAttention.length === 1 ? "is" : "are"} broken
        </p>
      )}

      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>{editing ? "Edit supply" : "Add supply"}</h3>
        <form onSubmit={save} style={{ display: "grid", gap: 10, maxWidth: 520 }}>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Name (e.g. All-purpose cleaner)"
            required
            style={input}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              placeholder="Category (optional)"
              style={{ ...input, flex: 1 }}
            />
            <input
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              placeholder="Unit (bottles, rolls…)"
              style={{ ...input, flex: 1 }}
            />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={form.vendor}
              onChange={(e) => setForm({ ...form, vendor: e.target.value })}
              placeholder="Vendor (optional)"
              style={{ ...input, flex: 1 }}
            />
            <input
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
              placeholder="SKU / item code (optional)"
              style={{ ...input, flex: 1 }}
            />
          </div>
          <label style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
            Stocked at (optional)
            <select
              value={form.location_id}
              disabled={locationsState !== "ready"}
              onChange={(e) => setForm({ ...form, location_id: e.target.value })}
              style={{ ...input, marginTop: 6 }}
            >
              <option value="">Not set</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
              {form.location_id && !locations.some((l) => l.id === form.location_id) && (
                <option value={form.location_id}>Current location</option>
              )}
            </select>
          </label>
          {!identityReady && (
            <p style={{ fontSize: "0.82rem", color: "var(--muted)", margin: 0 }}>
              Vendor, SKU and stocked-at turn on with the latest WorkTeams update.
            </p>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              On hand
              <input
                type="number"
                min="0"
                step="any"
                value={form.quantity_on_hand}
                onChange={(e) => setForm({ ...form, quantity_on_hand: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              Reorder at
              <input
                type="number"
                min="0"
                step="any"
                value={form.reorder_level}
                onChange={(e) => setForm({ ...form, reorder_level: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              Cost each ($)
              <input
                type="number"
                min="0"
                step="any"
                value={form.cost_per_unit}
                onChange={(e) => setForm({ ...form, cost_per_unit: e.target.value })}
                placeholder="Optional"
                style={{ ...input, marginTop: 6 }}
              />
            </label>
          </div>
          <input
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Notes (optional)"
            style={input}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={changeNote}
              onChange={(e) => setChangeNote(e.target.value)}
              placeholder="Stock change note (optional)"
              style={{ ...input, flex: 1 }}
            />
            <input
              value={jobReference}
              onChange={(e) => setJobReference(e.target.value)}
              placeholder="Job / location (optional)"
              style={{ ...input, flex: 1 }}
            />
          </div>
          <p style={{ fontSize: "0.82rem", color: "var(--muted)", margin: 0 }}>
            The note and job are saved to the item's movement history when the on-hand count changes.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" disabled={saving} style={{ ...button, flex: 1 }}>
              {saving ? "Saving…" : editing ? "Save changes" : "Add supply"}
            </button>
            {editing && (
              <button
                type="button"
                onClick={() => { setEditing(null); setForm(emptyForm); setChangeNote(""); setJobReference(""); }}
                style={ghostButton}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      {scanSection()}
      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search supplies — name, category, vendor, SKU, location, notes…"
        style={{ ...input, marginBottom: 14 }}
      />
      <div style={{ display: "grid", gap: 10 }}>
        {items.length === 0 && <p style={{ color: "var(--muted)" }}>No supplies tracked yet.</p>}
        {items.length > 0 && displayedItems.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No supplies match “{search}”.</p>
        )}
        {displayedItems.map((i) => {
          const low = Number(i.quantity_on_hand) <= Number(i.reorder_level);
          const cond = conditionOf(i);
          const out = openAssignmentsFor(i.id);
          return (
            <div
              key={i.id}
              className="portal-card"
              style={{
                minHeight: 0,
                padding: "14px 18px",
                borderLeft: low ? "4px solid #b3261e" : undefined,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={{ flex: 1 }}>
                  <strong>{i.name}</strong>
                  {low && <span style={{ color: "#b3261e", fontWeight: 800 }}> ⚠️ low</span>}
                  {invReady && conditionBadge(i)}
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                    {i.category ? `${i.category} • ` : ""}
                    {Number(i.quantity_on_hand)} {unitFor(i.unit, i.quantity_on_hand)} on hand
                    {i.cost_per_unit != null ? ` • $${Number(i.cost_per_unit).toFixed(2)} each` : ""}
                  </div>
                  {identityLineParts(i, locationNameOf(i)).length > 0 && (
                    <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                      {identityLineParts(i, locationNameOf(i)).join(" • ")}
                    </div>
                  )}
                  {i.notes && <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>{i.notes}</div>}
                  {invReady && out.map((a) => (
                    <div key={a.id} style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                      📤 Out with {nameOf(a.assigned_to_member_id, a.assigned_to_name)} × {Number(a.quantity)}
                      {a.due_back_at ? ` • due back ${fmtDate(a.due_back_at)}` : ""}
                      {a.note ? ` • ${a.note}` : ""}
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                  <button onClick={() => adjust(i.id, -1)} style={stepButton} aria-label="Use one">−</button>
                  <button onClick={() => adjust(i.id, 1)} style={stepButton} aria-label="Add one">+</button>
                </div>
              </div>

              {invReady && out.length > 0 && (
                <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                  {out.map((a) => (
                    <div key={a.id}>
                      {returnFor === a.id ? (
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <span style={{ fontSize: "0.9rem" }}>Came back:</span>
                          <select
                            value={returnCondition}
                            onChange={(e) => setReturnCondition(e.target.value)}
                            style={{ ...input, width: "auto", padding: "8px 10px" }}
                          >
                            <option value="good">Good</option>
                            <option value="needs_repair">Needs repair</option>
                            <option value="broken">Broken</option>
                          </select>
                          <button onClick={() => returnAssignment(a, i)} style={smallGhostButton}>Record return</button>
                          <button onClick={() => setReturnFor(null)} style={smallGhostButton}>Cancel</button>
                        </span>
                      ) : (
                        <button onClick={() => { setReturnFor(a.id); setReturnCondition("good"); }} style={smallGhostButton}>
                          Return from {nameOf(a.assigned_to_member_id, a.assigned_to_name)}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <button onClick={() => startEdit(i)} style={ghostButton}>Edit</button>
                <button onClick={() => removeItem(i.id, i.name)} style={dangerButton}>Delete</button>
                {invReady && (
                  <>
                    <button onClick={() => toggleHistory(i)} style={ghostButton}>
                      {historyFor === i.id ? "Hide history" : "History"}
                    </button>
                    {cond !== "replaced" && (
                      <button
                        onClick={() => {
                          setCheckoutFor(checkoutFor === i.id ? null : i.id);
                          setCheckoutForm({ memberId: "", quantity: "1", due: "", note: "" });
                        }}
                        style={ghostButton}
                      >
                        Check out
                      </button>
                    )}
                    {cond !== "replaced" && (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.9rem", color: "var(--muted)" }}>
                        Condition
                        <select
                          value={cond}
                          onChange={(e) => setCondition(i, e.target.value)}
                          style={{ ...input, width: "auto", padding: "8px 10px" }}
                        >
                          <option value="good">Good</option>
                          <option value="needs_repair">Needs repair</option>
                          <option value="broken">Broken</option>
                        </select>
                      </label>
                    )}
                    {(cond === "needs_repair" || cond === "broken") && (
                      <button
                        onClick={() => {
                          setReplaceFor(replaceFor === i.id ? null : i.id);
                          setReplaceForm({ replacementId: "", note: "" });
                        }}
                        style={ghostButton}
                      >
                        Record replacement
                      </button>
                    )}
                  </>
                )}
              </div>

              {invReady && checkoutFor === i.id && (
                <div style={{ marginTop: 12, display: "grid", gap: 8, maxWidth: 520 }}>
                  <select
                    value={checkoutForm.memberId}
                    onChange={(e) => setCheckoutForm({ ...checkoutForm, memberId: e.target.value })}
                    style={input}
                  >
                    <option value="">Who is taking it…</option>
                    {roster.map((r) => (
                      <option key={r.id} value={r.id}>{r.display_name || "Unknown"}</option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: 8 }}>
                    <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                      How many
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={checkoutForm.quantity}
                        onChange={(e) => setCheckoutForm({ ...checkoutForm, quantity: e.target.value })}
                        style={{ ...input, marginTop: 6 }}
                      />
                    </label>
                    <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                      Due back
                      <input
                        type="date"
                        value={checkoutForm.due}
                        onChange={(e) => setCheckoutForm({ ...checkoutForm, due: e.target.value })}
                        style={{ ...input, marginTop: 6 }}
                      />
                    </label>
                  </div>
                  <input
                    value={checkoutForm.note}
                    onChange={(e) => setCheckoutForm({ ...checkoutForm, note: e.target.value })}
                    placeholder="Note (optional)"
                    style={input}
                  />
                  <p style={{ fontSize: "0.82rem", color: "var(--muted)", margin: 0 }}>
                    Checking out tracks who has it — it does not change the on-hand count.
                  </p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => checkout(i)} style={button}>Check out</button>
                    <button onClick={() => setCheckoutFor(null)} style={ghostButton}>Cancel</button>
                  </div>
                </div>
              )}

              {invReady && replaceFor === i.id && (
                <div style={{ marginTop: 12, display: "grid", gap: 8, maxWidth: 520 }}>
                  <select
                    value={replaceForm.replacementId}
                    onChange={(e) => setReplaceForm({ ...replaceForm, replacementId: e.target.value })}
                    style={input}
                  >
                    <option value="">What replaced it…</option>
                    {items
                      .filter((o) => o.id !== i.id && conditionOf(o) !== "replaced")
                      .map((o) => (
                        <option key={o.id} value={o.id}>{o.name}</option>
                      ))}
                  </select>
                  <input
                    value={replaceForm.note}
                    onChange={(e) => setReplaceForm({ ...replaceForm, note: e.target.value })}
                    placeholder="Note (optional)"
                    style={input}
                  />
                  <p style={{ fontSize: "0.82rem", color: "var(--muted)", margin: 0 }}>
                    This marks “{i.name}” as replaced and records the replacement in its history. The old item stays on the list so its history is kept.
                  </p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => recordReplacement(i)} style={button}>Record replacement</button>
                    <button onClick={() => setReplaceFor(null)} style={ghostButton}>Cancel</button>
                  </div>
                </div>
              )}

              {invReady && historyFor === i.id && historyState === "loading" && <p role="status">Loading item history…</p>}
              {invReady && historyFor === i.id && historyState === "failed" && <p role="alert">Item history could not be verified. <button type="button" onClick={() => loadHistory(i)}>Retry item history</button></p>}
              {invReady && historyFor === i.id && historyState === "ready" && (
                <div style={{ marginTop: 12, fontSize: "0.9rem", display: "grid", gap: 12 }}>
                  <div>
                    <strong>Stock movements</strong>
                    {history.movements.length === 0 && <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>No movements recorded yet.</p>}
                    {history.movements.map((m) => (
                      <p key={m.id} style={{ margin: "4px 0 0", color: "var(--muted)" }}>
                        {fmtWhen(m.created_at)} — {m.movement_type === "in" ? "In" : m.movement_type === "out" ? "Out" : "Adjustment"}{" "}
                        {Number(m.quantity_change) > 0 ? "+" : ""}{Number(m.quantity_change)} (now {Number(m.quantity_after)} on hand) — {nameOf(m.member_id, null)}
                        {m.job_reference ? ` • ${m.job_reference}` : ""}
                        {m.note ? ` • ${m.note}` : ""}
                      </p>
                    ))}
                  </div>
                  <div>
                    <strong>Condition history</strong>
                    {history.events.length === 0 && <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>No condition changes recorded yet.</p>}
                    {history.events.map((ev) => (
                      <p key={ev.id} style={{ margin: "4px 0 0", color: "var(--muted)" }}>
                        {fmtWhen(ev.created_at)} —{" "}
                        {ev.event_type === "replacement"
                          ? `Replaced by ${ev.replacement_name || "another item"}`
                          : `Condition: ${CONDITION_LABEL[ev.from_condition] || ev.from_condition || "—"} → ${CONDITION_LABEL[ev.to_condition] || ev.to_condition || "—"}`}
                        {" "}— {nameOf(ev.member_id, null)}
                        {ev.note ? ` • ${ev.note}` : ""}
                      </p>
                    ))}
                  </div>
                  <div>
                    <strong>Check-out history</strong>
                    {history.assignments.length === 0 && <p style={{ color: "var(--muted)", margin: "4px 0 0" }}>Never checked out.</p>}
                    {history.assignments.map((a) => (
                      <p key={a.id} style={{ margin: "4px 0 0", color: "var(--muted)" }}>
                        {fmtWhen(a.checked_out_at)} — out to {nameOf(a.assigned_to_member_id, a.assigned_to_name)} × {Number(a.quantity)}
                        {a.due_back_at ? ` • due back ${fmtDate(a.due_back_at)}` : ""}
                        {a.returned_at
                          ? ` • returned ${fmtWhen(a.returned_at)} (${CONDITION_LABEL[a.return_condition] || a.return_condition || "good"})`
                          : " • still out"}
                        {a.note ? ` • ${a.note}` : ""}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {restockSection()}
    </div>
  );
}

const input = {
  padding: "11px 13px",
  borderRadius: 12,
  border: "1px solid var(--line)",
  fontSize: "1rem",
  width: "100%",
};

const button = {
  padding: "12px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};

const ghostButton = {
  border: "1px solid var(--line)",
  background: "#fff",
  borderRadius: 999,
  padding: "9px 18px",
  fontWeight: 700,
  cursor: "pointer",
};

const smallGhostButton = {
  border: "1px solid var(--line)",
  background: "#fff",
  borderRadius: 999,
  padding: "5px 12px",
  fontWeight: 700,
  fontSize: "0.85rem",
  cursor: "pointer",
};

const dangerButton = {
  border: "1px solid #f0c9c4",
  background: "#fff",
  color: "#b3261e",
  borderRadius: 999,
  padding: "9px 18px",
  fontWeight: 700,
  cursor: "pointer",
};

const stepButton = {
  width: 44,
  height: 44,
  borderRadius: "50%",
  border: "1px solid var(--line)",
  background: "#fff",
  fontSize: "1.3rem",
  fontWeight: 800,
  cursor: "pointer",
};
