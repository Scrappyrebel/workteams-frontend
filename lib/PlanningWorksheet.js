"use client";
import { useState } from "react";
import { cases, choices, findKits, rotation, rotationLabels, noteLabel, unitLabel, kitNotes } from "./kit-practice.mjs";
import { order } from "./materialPackageCount.mjs";
import { janitorialPlanningKits as kits, sharedEquipment, equipmentStatuses, equipmentStatusLabels, label, equipmentSummary } from "./janitorialPlanningKits.mjs";
const fields = {
    survey: ["Site and contact|Lugar y contacto", "Rooms, measurements and units|Áreas, medidas y unidades", "Surfaces and condition|Superficies y estado", "Tasks and frequency|Tareas y frecuencia", "Access restrictions and exclusions|Restricciones y exclusiones", "Equipment and supplies|Equipo y materiales", "Open questions, responsible person and proposal date|Preguntas, responsable y fecha de propuesta"],
    service: ["Case reference|Referencia", "Customer request and date|Solicitud y fecha", "Agreed action|Acción acordada", "Responsible person and deadline|Responsable y plazo", "Customer response|Respuesta del cliente", "Resolution and follow-up|Resolución y seguimiento"],
    contract: ["Agreement reference and version|Referencia y versión", "Scope and exclusions|Alcance y exclusiones", "Price and payment terms|Precio y condiciones de pago", "Start and end dates|Inicio y fin", "Renewal terms and notice deadline|Renovación y plazo de aviso", "Changes requiring review|Cambios para revisar", "Approval, signature status and copy delivery|Aprobación, firmas y entrega de copia"],
    hr: ["Document type and version|Tipo y versión", "Applicable role|Puesto correspondiente", "Required approvals|Aprobaciones necesarias", "Due date and review owner|Fecha y responsable", "Acknowledgment status|Estado de confirmación", "Missing items and follow-up|Pendientes y seguimiento"],
    materials: ["Job and measurement basis|Trabajo y base de medición"]
};
const labels = ["Material and unit|Material y unidad", "Amount required|Cantidad necesaria", "Coverage per package in same unit|Cobertura por paquete en la misma unidad", "Waste %|Desperdicio %", "Unopened packages on hand|Paquetes disponibles"];
const blank = () => ["", "", "", "0", "0"];
export default function Sheet({ kind, spanish = false, trade = "cleaning" }) {
    const [es, set] = useState(spanish), [notes, write] = useState({}), [rows, change] = useState([blank()]);
    const t = (s) => s.split("|")[es ? 1 : 0];
    const materials = kind === "survey" || kind === "materials";
    const title = t(({ survey: "Walkthrough worksheet|Hoja de inspección", service: "Customer follow-up worksheet|Seguimiento del cliente", contract: "Agreement review worksheet|Revisión de contrato", hr: "HR document checklist|Lista de documentos de personal", materials: "Materials order calculator|Calculadora de materiales" })[kind]);
    const [kit, choose] = useState(Object.hasOwn(kits,trade) ? trade : "cleaning");
    const [tools, pack] = useState({});
    const [plans, savePlan] = useState({});
    const [answers, answer] = useState({});
    const [search, find] = useState("");
    const matches = findKits(search);
    const plan = plans[kit] || {};
    const edit = patch => savePlan(old => ({ ...old, [kit]: { ...old[kit], ...patch } }));
    const counts = plan.counts || ["", "", "0", "0"];
    const needed = plan.item?.trim() ? rotation(counts) : null;
    const currentKit = kits[kit] || kits.cleaning;
    const { equipment, supplies, review } = currentKit;
    const results = rows.map(([name, ...values]) => name.trim() ? order(values) : null);
    const result = (i) => results[i] === null ? t("Incomplete or invalid line|Línea incompleta o inválida") : t("Packages to buy|Paquetes para comprar") + " " + results[i];
    const summary = [title, ...(materials ? [...new Set([kit, ...Object.keys(tools), ...Object.keys(plans)])].flatMap(k => [...equipmentSummary(k, tools[k], es), ...kitNotes(plans[k], t)]) : []), ...fields[kind].map((s, i) => t(s) + " — " + (notes[i]?.trim() || t("Pending|Pendiente"))), ...(materials ? rows.map((row, i) => row.map((x, j) => t(labels[j]) + " " + x).join(", ") + " — " + result(i)) : [])].join("\n");
    return <details className="card" lang={es ? "es" : "en"} style={{ marginBlock: 16 }}>
 <summary style={{ cursor: "pointer" }}>{title}</summary>
 <button type="button" onClick={() => set(!es)}>{es ? "English" : "Español"}</button>
 <p>{t("Planning only. Copy before leaving. Nothing here is saved, signed or sent. Keep confidential details in authorized records.|Solo planificación. Copie antes de salir. Aquí no se guarda, firma ni envía nada. Mantenga datos confidenciales en registros autorizados.")}</p>
 {fields[kind].map((s, i) => <label key={i} style={{ display: "block" }}>{t(s)}<textarea style={{ display: "block", width: "100%" }} value={notes[i] || ""} onChange={e => write({ ...notes, [i]: e.target.value })}/></label>)}
 {materials && <>
 <label style={{display:"block"}}>{t("Find a kit by room, tool or problem|Buscar por sala, herramienta o problema")}
 <input type="search" value={search} onChange={e=>find(e.target.value)} style={{width:"100%",minHeight:44}}/></label>
 {search.trim() && <div><p role="status">{matches.length} {t("matching kits. Choose one to switch.|equipos encontrados. Elija uno para cambiar.")}</p>
 {matches.map(k=><button key={k} type="button" style={{minHeight:44,whiteSpace:"normal"}} onClick={()=>{choose(k);find("")}}>{t(kits[k].label)}</button>)}</div>}
 <label>{t("Job kit|Equipo de trabajo")}<select style={{maxWidth:"100%",minHeight:44}} value={kit} onChange={e => choose(e.target.value)}>{Object.keys(kits).map(k => <option key={k} value={k}>{label(kits[k].label, es)}</option>)}</select></label>
 <p>{t("Starting list only. Verify plans, sizes, site requirements, protective equipment and who supplies each item. Include quantities in your notes.|Lista inicial. Verifique planos, medidas, requisitos, protección y proveedor. Anote cantidades.")}</p>
 <details key={kit} style={{marginBlock:14}}>
 <summary style={{cursor:"pointer",paddingBlock:10}}>{t("Practice a site decision|Practique una decisión del sitio")}</summary>
 <p>{t(cases[kit][0])}</p>
 {choices(kit).map(n=><button key={n} type="button" aria-pressed={answers[kit]===n} style={{display:"block",whiteSpace:"normal",maxWidth:"100%",minHeight:44,marginBlock:8}} onClick={()=>answer(old=>({...old,[kit]:n}))}>{t(cases[kit][n])}</button>)}
 <div role="status">{answers[kit]&&<p><strong>{answers[kit]===1?t("Correct.|Correcto."):t("Try again.|Inténtelo de nuevo.")}</strong> {t(cases[kit][3])}</p>}</div>
 <p>{t("Practice only. A kit does not add a service to your agreement or approve specialty work.|Solo práctica. Un equipo no agrega servicios al acuerdo ni autoriza trabajo especializado.")}</p>
 </details>
 <ul>{review.map(pair => <li key={pair}>{label(pair, es)}</li>)}</ul>
 {equipment.concat(sharedEquipment).map(pair => { const name = label(pair, false); return <label key={name} style={{ display: "block" }}>{label(pair, es)} <select value={tools[kit]?.[name] || ""} onChange={e => pack(old => ({ ...old, [kit]: { ...old[kit], [name]: e.target.value } }))}>{equipmentStatuses.map((v, i) => <option key={v} value={v}>{label(equipmentStatusLabels[i], es)}</option>)}</select></label>; })}
 <label style={{display:"block"}}>{t(noteLabel)}<textarea style={{width:"100%"}} value={plan.note||""} onChange={e=>edit({note:e.target.value})}/></label>
 <details style={{marginBlock:14}}>
 <summary style={{cursor:"pointer",paddingBlock:10}}>{t("How many units must I bring before restocking?|¿Cuántas unidades debo llevar antes de reponer?")}</summary>
 <p>{t("Plan one item per kit. Multiply units per round by rounds, add the reserve and subtract ready units. Example — 6 cloths × 3 rounds + 2 spare − 5 ready means 15 more cloths. Use whole numbers up to six digits and at least one round.|Planifique un artículo por equipo. Multiplique unidades por rondas, sume la reserva y reste las disponibles. Ejemplo — 6 paños × 3 rondas + 2 de reserva − 5 disponibles requiere 15 paños más. Use enteros de hasta seis cifras y al menos una ronda.")}</p>
 <label>{t(unitLabel)}<input style={{display:"block",width:"100%"}} value={plan.item||""} onChange={e=>edit({item:e.target.value})}/></label>
 {counts.map((v,i)=><label key={i} style={{display:"block"}}>{t(rotationLabels[i])}<input inputMode="numeric" style={{display:"block",width:"100%"}} value={v} onChange={e=>edit({counts:counts.map((x,j)=>j===i?e.target.value:x)})}/></label>)}
 <p role="status">{needed===null?t("Enter an item and valid whole counts.|Escriba un artículo y cantidades enteras válidas."):t("Additional units needed|Unidades adicionales necesarias")+" — "+needed}</p>
 <p>{t("This count stays with the kit. The purchase lines below are shared. If you transfer a shortage, avoid subtracting the same stock again.|Esta cantidad queda con el equipo. Las líneas de compra se comparten. Si transfiere un faltante, evite restar las mismas existencias otra vez.")}</p>
 </details>
 <p>{t("Select supplies to add to the shared calculator. Material names stay in English when added; you can edit them.|Seleccione materiales para la calculadora compartida. Los nombres se agregan en inglés; puede editarlos.")}</p>
 {supplies.map(pair => { const name = label(pair, false); return <button key={name} type="button" disabled={rows.some(r => r[0] === name)} onClick={() => {edit({});change(old => [...old.filter(r => r.join("|") !== blank().join("|")), [name, ...blank().slice(1)]])}}>{label(pair, es)} +</button>; })}
 <p>{t("Add waste before rounding up to whole packages. Subtract unopened stock last. Use one line per material.|Agregue desperdicio antes de redondear hacia arriba. Luego reste los paquetes disponibles. Use una línea por material.")}</p>
 {rows.map((row, i) => <fieldset key={i} style={{ minWidth: 0 }}><legend>{i + 1}</legend>{row.map((x, j) => <label key={j} style={{ display: "block" }}>{t(labels[j])}<input style={{ display: "block", maxWidth: "100%" }} inputMode={j ? "decimal" : "text"} value={x} onChange={e => change(rows.map((r, n) => n === i ? r.map((v, m) => m === j ? e.target.value : v) : r))}/></label>)}
 <p aria-live="polite">{result(i)}</p><button type="button" onClick={() => change(rows.length === 1 ? [blank()] : rows.filter((_, n) => n !== i))}>{t("Remove line|Eliminar línea")}</button></fieldset>)}
 <button type="button" onClick={() => change([...rows, blank()])}>{t("Add material|Agregar material")}</button></>}
 <label style={{ display: "block" }}>{t("Select and copy worksheet|Seleccione y copie la hoja")}<textarea readOnly rows={8} style={{ display: "block", width: "100%" }} value={summary} onFocus={e => e.target.select()}/></label>
 </details>;
}
