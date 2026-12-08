"use client";
import { useState } from "react";
import { order } from "./materialPackageCount.mjs";
const kits = {
  "office and common areas": [
    [
      "Vacuum",
      "Extension duster",
      "Glass tools",
      "Cart"
    ],
    [
      "Liners",
      "Microfiber cloths",
      "Glass cleaner",
      "Approved surface cleaner",
      "Dusting pads"
    ]
  ],
  "restrooms": [
    [
      "Dedicated mop",
      "Bowl brush",
      "Wet floor signs",
      "Restocking cart"
    ],
    [
      "Dedicated cloths",
      "Gloves",
      "Approved restroom products",
      "Paper towels",
      "Tissue",
      "Soap",
      "Sanitary liners"
    ]
  ],
  "break rooms": [
    [
      "Dedicated mop",
      "Scrub brushes",
      "Waste cart"
    ],
    [
      "Surface appropriate cleaner",
      "Nonabrasive pads",
      "Towels",
      "Liners",
      "Dish soap if included"
    ]
  ],
  "floors and entrances": [
    [
      "Dust mop",
      "Vacuum with edge tool",
      "Mop bucket",
      "Wet floor signs",
      "Mat tools"
    ],
    [
      "Floor compatible cleaner",
      "Mop pads",
      "Vacuum bags",
      "Filters",
      "Spot cleaning cloths"
    ]
  ],
  "periodic detail": [
    [
      "Extension duster",
      "Crevice tool",
      "Interior glass tools"
    ],
    [
      "Dusting sleeves",
      "Cloths",
      "Approved polish if specified",
      "Glass cleaner",
      "Replacement pads"
    ]
  ]
,
    "cleaning": [
        [
            "Vacuum",
            "mop system",
            "bucket",
            "wet floor signs",
            "duster",
            "cart",
            "glass tools"
        ],
        [
            "Liners by size",
            "color coded cloths",
            "mop heads",
            "approved surface cleaners",
            "glass cleaner",
            "restroom supplies",
            "soap",
            "paper goods",
            "gloves"
        ]
    ]
};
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
    const [kit, choose] = useState(trade);
    const [tools, pack] = useState({});
    const [extra, add] = useState("");
    const [equipment, supplies] = kits[kit] || [[], []];
    const results = rows.map(([name, ...values]) => name.trim() ? order(values) : null);
    const result = (i) => results[i] === null ? t("Incomplete or invalid line|Línea incompleta o inválida") : t("Packages to buy|Paquetes para comprar") + " " + results[i];
    const summary = [title, ...(materials ? [...Object.entries(tools).filter(([, v]) => v).map(([name, v]) => name + " — " + v), extra] : []), ...fields[kind].map((s, i) => t(s) + " — " + (notes[i]?.trim() || t("Pending|Pendiente"))), ...(materials ? rows.map((row, i) => row.map((x, j) => t(labels[j]) + " " + x).join(", ") + " — " + result(i)) : [])].join("\n");
    return <details className="card" lang={es ? "es" : "en"} style={{ marginBlock: 16 }}>
 <summary style={{ cursor: "pointer" }}>{title}</summary>
 <button type="button" onClick={() => set(!es)}>{es ? "English" : "Español"}</button>
 <p>{t("Planning only. Copy before leaving. Nothing here is saved, signed or sent. Keep confidential details in authorized records.|Solo planificación. Copie antes de salir. Aquí no se guarda, firma ni envía nada. Mantenga datos confidenciales en registros autorizados.")}</p>
 {fields[kind].map((s, i) => <label key={i} style={{ display: "block" }}>{t(s)}<textarea style={{ display: "block", width: "100%" }} value={notes[i] || ""} onChange={e => write({ ...notes, [i]: e.target.value })}/></label>)}
 {materials && <>
 <label>{t("Job kit (English item names)|Equipo de trabajo (artículos en inglés)")}<select value={kit} onChange={e => choose(e.target.value)}>{Object.keys(kits).map(k => <option key={k}>{k}</option>)}</select></label>
 <p>{t("Starting list only. Verify plans, sizes, site requirements, protective equipment and who supplies each item. Include quantities in your notes.|Lista inicial. Verifique planos, medidas, requisitos, protección y proveedor. Anote cantidades.")}</p>
 {equipment.concat(["Protective equipment", "Site protection", "Delivery and access"]).map(name => <label key={name} style={{ display: "block" }}>{name} <select value={tools[name] || ""} onChange={e => pack({ ...tools, [name]: e.target.value })}>{["", "Bring", "On site", "Rent", "Missing", "Not needed"].map((v, i) => <option key={v} value={v}>{es ? ["Revisar", "Llevar", "En sitio", "Alquilar", "Falta", "No necesario"][i] : v || "Review"}</option>)}</select></label>)}
 <label>{t("Other tools, quantities and supplier|Otras herramientas, cantidades y proveedor")}<textarea value={extra} onChange={e => add(e.target.value)}/></label>
 <p>{t("Select supplies to add to the calculator|Seleccione materiales para calcular")}</p>
 {supplies.map(name => <button key={name} type="button" disabled={rows.some(r => r[0] === name)} onClick={() => change(old => [...old.filter(r => r.join("|") !== blank().join("|")), [name, ...blank().slice(1)]])}>{name} +</button>)}
 <p>{t("Add waste before rounding up to whole packages. Subtract unopened stock last. Use one line per material.|Agregue desperdicio antes de redondear hacia arriba. Luego reste los paquetes disponibles. Use una línea por material.")}</p>
 {rows.map((row, i) => <fieldset key={i} style={{ minWidth: 0 }}><legend>{i + 1}</legend>{row.map((x, j) => <label key={j} style={{ display: "block" }}>{t(labels[j])}<input style={{ display: "block", maxWidth: "100%" }} inputMode={j ? "decimal" : "text"} value={x} onChange={e => change(rows.map((r, n) => n === i ? r.map((v, m) => m === j ? e.target.value : v) : r))}/></label>)}
 <p aria-live="polite">{result(i)}</p><button type="button" onClick={() => change(rows.length === 1 ? [blank()] : rows.filter((_, n) => n !== i))}>{t("Remove line|Eliminar línea")}</button></fieldset>)}
 <button type="button" onClick={() => change([...rows, blank()])}>{t("Add material|Agregar material")}</button></>}
 <label style={{ display: "block" }}>{t("Select and copy worksheet|Seleccione y copie la hoja")}<textarea readOnly rows={8} style={{ display: "block", width: "100%" }} value={summary} onFocus={e => e.target.select()}/></label>
 </details>;
}
