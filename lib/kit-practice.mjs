import { janitorialPlanningKits as kits } from "./janitorialPlanningKits.mjs";

// Scenario, preferred action, common mistake, verification and handoff.
export const cases = {
  cleaning: [
    "The work list says weekly detail. The customer asks for it every visit. What belongs in today's plan?|La lista indica detalle semanal. El cliente lo pide en cada visita. ¿Qué se incluye hoy?",
    "Keep the approved frequency and refer the change for confirmation.|Mantener la frecuencia aprobada y pedir confirmación del cambio.",
    "Replace the frequency on every room list immediately.|Cambiar de inmediato la frecuencia en todas las listas.",
    "Identify the rooms, extra time and supplies. Record who can approve the change and when the revised list takes effect.|Identifique salas, tiempo adicional y materiales. Anote quién puede aprobar el cambio y cuándo entra en vigor.",
  ],
  "office and common areas": [
    "Papers cover a desk listed for surface cleaning. What can the crew verify?|Hay papeles sobre un escritorio incluido en la limpieza. ¿Qué puede verificar el equipo?",
    "Follow the site rule for occupied desks and record any area skipped.|Seguir la regla para escritorios ocupados y registrar el área omitida.",
    "Stack the papers elsewhere to finish the full surface.|Apilar los papeles en otro lugar para terminar toda la superficie.",
    "Distinguish clear areas from covered areas. Request a clear surface for the next visit if needed. Keep document details private.|Distinga zonas despejadas y cubiertas. Si hace falta, pida despejar la superficie para la próxima visita. Proteja los datos privados.",
  ],
  restrooms: [
    "The refill stock fits one dispenser model but another model is empty. Can the room be marked fully stocked?|Los repuestos sirven para un modelo de dispensador pero otro está vacío. ¿Está todo abastecido?",
    "Record the missing compatible refill and assign a return check.|Registrar el repuesto compatible que falta y asignar una revisión.",
    "Count all unopened refills together and mark the room stocked.|Sumar todos los repuestos y marcar el baño como abastecido.",
    "Count each dispenser type separately. Give the lead the location, model reference and quantity. Verify the replacement fits before closing the shortage.|Cuente cada tipo por separado. Informe al responsable el lugar, modelo y cantidad. Verifique que el repuesto encaje antes de cerrar el faltante.",
  ],
  "break rooms": [
    "The agreement covers counters. A note asks for the refrigerator interior. What should happen?|El acuerdo cubre las encimeras. Una nota pide limpiar dentro del refrigerador. ¿Qué corresponde?",
    "Confirm interior scope and responsibility for stored items first.|Confirmar primero el alcance interior y quién responde por lo almacenado.",
    "Treat appliance interiors as part of every counter service.|Incluir el interior de los aparatos en cada limpieza de encimeras.",
    "Complete the agreed surfaces. Ask who authorizes interior work, how contents will be handled and when access is available.|Complete las superficies acordadas. Pregunte quién autoriza el interior, cómo se manejará el contenido y cuándo habrá acceso.",
  ],
  "floors and entrances": [
    "A new entrance surface differs from the one on the site list. Which kit should be used?|La superficie nueva de la entrada difiere de la lista. ¿Qué equipo corresponde?",
    "Verify the finish and approved method with the site lead.|Verificar el acabado y método aprobado con el responsable.",
    "Use the previous floor kit because the room name is unchanged.|Usar el equipo anterior porque el nombre del área no cambió.",
    "Pause the affected work. Identify the surface and obtain the approved method, equipment and traffic plan. Update the room reference through the lead.|Pause esa tarea. Identifique la superficie y confirme método, equipo y circulación. Actualice la referencia con el responsable.",
  ],
  "periodic detail": [
    "A monthly blind detail was missed because one room was locked. How should it appear in the handoff?|No se limpiaron las persianas de una sala cerrada en el detalle mensual. ¿Cómo se informa?",
    "Keep that room open with an access request and recheck date.|Dejar la sala pendiente con solicitud de acceso y fecha de revisión.",
    "Close the entire monthly list because the other rooms passed.|Cerrar toda la lista mensual porque las demás salas se aprobaron.",
    "Name the outstanding room and task. Separate this exception from the next regular cycle so neither visit is counted twice.|Identifique la sala y tarea pendientes. Separe la excepción del próximo ciclo para evitar contar dos veces una visita.",
  ],
  "schools and childcare": [
    "A classroom is still occupied during the planned service. How should the crew handle it?|Una sala de clases sigue ocupada durante el servicio previsto. ¿Qué debe hacer el equipo?",
    "Follow site access instructions and arrange an approved return.|Seguir las instrucciones de acceso y acordar un regreso autorizado.",
    "Count the classroom as complete with the adjoining hallway.|Contar el aula como terminada junto con el pasillo.",
    "List the room reference, work remaining and contact for release. Avoid student names or identifying details. Verify the return separately.|Anote la referencia del aula, tareas pendientes y contacto para autorizar el acceso. Omita datos de estudiantes. Verifique el regreso por separado.",
  ],
  "medical office": [
    "An unscheduled clinical room is added verbally to a non-clinical office visit. What is the next decision?|Se agrega verbalmente una sala clínica a una visita de oficinas no clínicas. ¿Qué corresponde?",
    "Leave the clinical area to authorized staff and notify the lead.|Dejar el área clínica al personal autorizado y avisar al responsable.",
    "Extend the ordinary office kit to all rooms in the building.|Extender el equipo normal de oficina a todas las salas.",
    "Confirm boundaries, approved personnel and the site's separate procedures. Report the scope question without patient information.|Confirme límites, personal autorizado y procedimientos específicos del sitio. Informe la duda sin datos de pacientes.",
  ],
  "bank and secure offices": [
    "A restricted office is unavailable during the visit. What belongs in the worksheet?|Una oficina restringida no está disponible durante la visita. ¿Qué se anota?",
    "Use a room reference and request authorized follow-up.|Usar una referencia de sala y pedir seguimiento autorizado.",
    "Copy access credentials into the general worksheet for the next crew.|Copiar credenciales de acceso en la hoja general para el siguiente equipo.",
    "Keep credentials and sensitive details in approved channels. State the skipped task, responsible contact and return decision only.|Mantenga credenciales y datos sensibles en canales autorizados. Indique solo tarea omitida, contacto responsable y decisión de regreso.",
  ],
  "retail and public facilities": [
    "A display blocks part of the agreed aisle. What can the inspection confirm?|Un exhibidor bloquea parte del pasillo acordado. ¿Qué puede confirmar la inspección?",
    "Record the accessible portion and agree on a return for the rest.|Registrar la parte accesible y acordar un regreso para el resto.",
    "Assume the covered section matches the visible section.|Suponer que la sección cubierta coincide con la visible.",
    "Identify the boundary and coordinate display access with the site contact. Keep the unverified portion open until checked.|Identifique el límite y coordine el acceso con el contacto del sitio. Deje pendiente la parte sin verificar hasta revisarla.",
  ],
  "carpet extraction": [
    "A customer requests extraction on a vacuum-only visit. How should it be planned?|Un cliente pide extracción en una visita de solo aspirado. ¿Cómo se planifica?",
    "Treat extraction as a separate scope and readiness decision.|Tratar la extracción como una decisión aparte de alcance y preparación.",
    "Include extraction whenever a carpet spot remains visible.|Incluir extracción siempre que quede visible una mancha.",
    "If the company offers this specialty, confirm material, condition, approved equipment, trained operator, drying access and customer acceptance before committing.|Si la empresa ofrece este servicio, confirme material, estado, equipo aprobado, operador capacitado, acceso para secado y aceptación antes de comprometerse.",
  ],
  "hard floor specialty": [
    "The requested finish work differs from routine floor care. What is needed before promising it?|El acabado solicitado difiere del cuidado habitual del piso. ¿Qué se necesita antes de ofrecerlo?",
    "Verify a separate approved scope and compatible system.|Verificar un alcance aprobado por separado y un sistema compatible.",
    "Assume the existing floor allowance covers any finish request.|Suponer que el servicio actual cubre cualquier acabado.",
    "Confirm whether the service is offered. Record the finish, manufacturer guidance, equipment availability, authorized operator and return-to-use decision with the lead.|Confirme si se ofrece el servicio. Registre acabado, indicaciones del fabricante, equipo disponible, operador autorizado y decisión de reapertura con el responsable.",
  ],
  "move-in move-out": [
    "Personal property remains in a unit described as vacant. Which items can be removed?|Quedan pertenencias en una unidad descrita como vacía. ¿Qué se puede retirar?",
    "Hold uncertain items and obtain documented disposal instructions.|Dejar los artículos dudosos y pedir instrucciones documentadas.",
    "Treat everything remaining as approved debris.|Tratar todo lo restante como desecho autorizado.",
    "Separate agreed cleaning from removal. Ask the authorized contact to identify retained items, exclusions and who handles disposal. Verify the final room list.|Separe limpieza y retiro. Pida al contacto autorizado identificar artículos que se conservan, exclusiones y responsable del retiro. Verifique la lista final de salas.",
  ],
  "post-construction": [
    "Another trade is still working in a room listed for final cleaning. Is it ready for acceptance?|Otro oficio sigue trabajando en una sala indicada para limpieza final. ¿Está lista para aceptación?",
    "Hold that room until the responsible lead confirms release.|Dejarla pendiente hasta que el responsable confirme la entrega.",
    "Count it as a completed final clean after a visual check from outside.|Contarla como limpieza final terminada tras verla desde afuera.",
    "Confirm the company offers the specialty. Request documented handover, site review and authorized scope. Distinguish repeat visits caused by later trade work.|Confirme que la empresa ofrece el servicio. Pida entrega documentada, revisión del sitio y alcance autorizado. Distinga visitas repetidas por trabajos posteriores.",
  ],
  "interior glass": [
    "The scope lists entry door glass. A request adds exterior upper panes. What should be included?|El alcance incluye el vidrio de la entrada. Se agregan paneles exteriores altos. ¿Qué se incluye?",
    "Keep to authorized reachable glass and refer the separate request.|Limitarse al vidrio alcanzable autorizado y remitir la solicitud aparte.",
    "Count all exterior panes as entry glass.|Contar todos los paneles exteriores como vidrio de entrada.",
    "List sides, pane counts, reach limits and coatings. Confirm exclusions and whether the company offers the additional service before quoting it.|Anote lados, cantidad de paneles, límites de alcance y recubrimientos. Confirme exclusiones y si se ofrece el servicio antes de cotizar.",
  ],
};
const words = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
export function findKits(query) {
  const terms = words(query);
  return Object.keys(kits).filter((key) => {
    const k = kits[key],
      text = words(
        [
          key,
          k.label,
          ...k.equipment,
          ...k.supplies,
          ...k.review,
          ...cases[key],
        ].join(" "),
      ).join(" ");
    return terms.every((term) => text.includes(term));
  });
}
export function choices(key) {
  return Object.keys(cases).indexOf(key) % 2 ? [2, 1] : [1, 2];
}
export function rotation(values) {
  if (
    values.length !== 4 ||
    values.some((v) => !/^\d{1,6}$/.test(String(v).trim()))
  )
    return null;
  const [items, rounds, reserve, ready] = values.map(Number);
  return rounds > 0 ? Math.max(0, items * rounds + reserve - ready) : null;
}
export const rotationLabels = [
  "Units per round|Unidades por ronda",
  "Rounds before replenishment|Rondas antes de reponer",
  "Reserve units|Unidades de reserva",
  "Ready units|Unidades disponibles",
];
export const noteLabel =
  "Other tools, quantities and supplier for this kit|Otras herramientas, cantidades y proveedor de este equipo";
export const unitLabel =
  "Item and unit for this kit|Artículo y unidad de este equipo";
export function kitNotes(plan = {}, t) {
  const lines = [
    t(noteLabel) + " — " + (plan.note?.trim() || t("Pending|Pendiente")),
  ];
  if (!plan.item && !plan.counts) return lines;
  const counts = plan.counts || ["", "", "0", "0"];
  const result = plan.item?.trim() ? rotation(counts) : null;
  return [
    ...lines,
    t(unitLabel) + " — " + (plan.item?.trim() || t("Pending|Pendiente")),
    ...counts.map((v, i) => t(rotationLabels[i]) + " — " + v),
    result === null
      ? t(
          "Incomplete or invalid quantity plan|Plan de cantidades incompleto o inválido",
        )
      : t("Additional units needed|Unidades adicionales necesarias") +
        " — " +
        result,
  ];
}
