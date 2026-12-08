// Each example uses the same calculation as the editable worksheet.
// Translation pairs share a stable ID so a language change preserves work.
export const topics = [
  {
    id: "stock",
    title: "How many cases should I order?|¿Cuántas cajas debo pedir?",
    start:
      "Count one product and size at a time. Multiply use per visit by visits before delivery. Add reserve units and subtract usable stock.|Cuente un producto y tamaño a la vez. Multiplique el uso por visita por las visitas hasta la entrega. Sume la reserva y reste las existencias utilizables.",
    tools:
      "Stock card, count sheet, matching dispenser, liners or paper refills and the supplier case label.|Ficha de inventario, hoja de conteo, dispensador compatible, bolsas o repuestos de papel y etiqueta del proveedor.",
    check:
      "Round the shortage up to whole cases. Keep backorders and incompatible refills out of usable stock. If a case size changes, recalculate before ordering.|Redondee el faltante hacia arriba a cajas enteras. Excluya pedidos atrasados y repuestos incompatibles. Si cambia el tamaño de la caja, vuelva a calcular antes de pedir.",
    fields: [
      "Units per visit|Unidades por visita",
      "Visits|Visitas",
      "Reserve units|Reserva en unidades",
      "Usable units|Unidades utilizables",
      "Units per case|Unidades por caja",
    ],
    positive: [4],
    example: [7, 5, 4, 12, 10],
    unit: "Cases to order|Cajas por pedir",
    explain:
      "35 needed plus 4 in reserve, less 12 available, leaves 27. Three cases supply 30 units.|Se necesitan 35 más 4 de reserva menos 12 disponibles. Faltan 27 y tres cajas aportan 30.",
    prompt:
      "Product, size, supplier and delivery check|Producto, tamaño, proveedor y verificación de entrega",
    calc: ([u, v, r, s, c]) => Math.ceil(Math.max(0, u * v + r - s) / c),
  },
  {
    id: "survey",
    title: "How much area is actually in scope?|¿Qué superficie se incluye?",
    start:
      "Sketch one rectangular zone. Measure both sides in feet. Mark excluded spaces inside it once, even when two exclusions overlap.|Dibuje una zona rectangular. Mida ambos lados en pies. Marque una sola vez las exclusiones que se superpongan.",
    tools:
      "Tape or distance meter, floor plan, pencil, surface list and room tags.|Cinta o medidor de distancia, plano, lápiz, lista de superficies y etiquetas de salas.",
    check:
      "Subtract excluded square feet from gross square feet. Divide irregular rooms into separate rectangles. Flag locked rooms as unverified and obtain scope approval before quoting them.|Reste los pies cuadrados excluidos del total. Divida las salas irregulares en rectángulos. Marque las salas cerradas como pendientes y confirme el alcance antes de cotizar.",
    fields: [
      "Length in whole feet|Largo en pies enteros",
      "Width in whole feet|Ancho en pies enteros",
      "Excluded square feet|Pies cuadrados excluidos",
    ],
    positive: [0, 1],
    example: [30, 20, 75],
    unit: "Included square feet|Pies cuadrados incluidos",
    explain:
      "30 × 20 gives 600 square feet. Removing a 75 square foot storage area leaves 525.|30 × 20 da 600 pies cuadrados. Al excluir un almacén de 75 quedan 525.",
    prompt:
      "Zone, surface, exclusions and dimensions to verify|Zona, superficie, exclusiones y medidas por verificar",
    calc: ([l, w, x]) => l * w - x,
  },
  {
    id: "bid",
    title:
      "How much work should the proposal allow?|¿Cuánto trabajo debe incluir la propuesta?",
    start:
      "Observe a representative room. Use total minutes of effort across the people doing the task. Count only comparable rooms.|Observe una sala típica. Use la suma de minutos de trabajo de todas las personas. Cuente solo salas comparables.",
    tools:
      "Walkthrough sketch, task list, observation sheet, equipment setup list and refill quantities.|Croquis de visita, lista de tareas, hoja de observación, lista de preparación de equipos y cantidades de repuestos.",
    check:
      "Multiply rooms by effort and add shared setup and cleanup once per visit. Multiply by visits. Review first cleans and periodic work separately. This estimates effort only.|Multiplique las salas por el esfuerzo y sume preparación y limpieza general una vez por visita. Multiplique por visitas. Revise aparte la primera limpieza y las tareas periódicas. Solo se estima el esfuerzo.",
    fields: [
      "Rooms per visit|Salas por visita",
      "Person-minutes per room|Minutos de trabajo por sala",
      "Shared person-minutes per visit|Minutos compartidos por visita",
      "Visits in proposal|Visitas propuestas",
    ],
    positive: [0, 1, 3],
    example: [6, 12, 18, 4],
    unit: "Total person-minutes|Minutos totales de trabajo",
    explain:
      "Six rooms take 72 person-minutes. With 18 shared minutes each visit takes 90. Four visits take 360 person-minutes, or six labor hours.|Seis salas requieren 72 minutos. Con 18 compartidos son 90 por visita. Cuatro visitas requieren 360 minutos o seis horas de trabajo.",
    prompt:
      "Comparable rooms, assumptions and separate tasks|Salas comparables, supuestos y tareas aparte",
    calc: ([r, m, s, v]) => (r * m + s) * v,
  },
  {
    id: "quality",
    title:
      "Which inspection items still need attention?|¿Qué puntos de inspección necesitan atención?",
    start:
      "Use one checklist version. Count each applicable item once. Separate first-pass acceptance from later verified corrections.|Use una versión de la lista. Cuente cada punto aplicable una vez. Separe la aceptación inicial de las correcciones verificadas después.",
    tools:
      "Room checklist, approved standard, inspection light where appropriate, correction list and recheck record.|Lista por sala, norma aprobada, luz de inspección cuando corresponda, lista de correcciones y registro de revisión.",
    check:
      "Subtract first passes and verified corrections from applicable items. Include unchecked and inaccessible items in the remainder. A reported fix still needs its agreed recheck.|Reste las aprobaciones iniciales y correcciones verificadas del total aplicable. Mantenga pendientes las áreas sin revisar o inaccesibles. Una corrección informada aún requiere verificación.",
    fields: [
      "Applicable items|Puntos aplicables",
      "Passed first check|Aprobados al inicio",
      "Additional items verified later|Otros verificados después",
    ],
    example: [24, 18, 4],
    unit: "Items still open|Puntos pendientes",
    explain:
      "18 passed initially and 4 more were verified. Two of the original 24 still need attention.|Se aprobaron 18 al inicio y 4 después. Quedan dos de los 24 originales.",
    prompt:
      "Area, acceptance standard and recheck owner|Área, criterio de aceptación y responsable de revisar",
    calc: ([total, passed, fixed]) => total - passed - fixed,
  },
  {
    id: "equipment",
    title:
      "Do we have enough working machines?|¿Tenemos suficientes máquinas disponibles?",
    start:
      "List machines needed at the same time by exact type and attachment. Count only compatible units on hand.|Enumere las máquinas necesarias al mismo tiempo por tipo y accesorio. Cuente solo unidades compatibles presentes.",
    tools:
      "Asset tags, equipment register, condition cards, matching attachments, bags, pads and spare filters.|Etiquetas de activos, registro de equipo, fichas de estado, accesorios compatibles, bolsas, almohadillas y filtros de repuesto.",
    check:
      "Remove held units from stock before comparing with demand. Count each held unit once. Obtain a verified replacement or revise the plan if a unit is unavailable.|Reste las unidades retenidas antes de comparar con la demanda. Cuente cada una solo una vez. Confirme un reemplazo o ajuste el plan si falta una unidad.",
    fields: [
      "Units needed together|Unidades necesarias a la vez",
      "Compatible units present|Unidades compatibles presentes",
      "Of those, unavailable|De ellas, no disponibles",
    ],
    example: [5, 6, 2],
    unit: "Additional units needed|Unidades adicionales necesarias",
    explain:
      "Two of six are unavailable, leaving four usable machines for five simultaneous needs. Find one more.|Dos de seis no están disponibles. Quedan cuatro para cinco necesidades simultáneas. Falta una.",
    prompt:
      "Equipment, missing accessory, replacement and verifier|Equipo, accesorio faltante, reemplazo y verificador",
    calc: ([need, stock, held]) =>
      held > stock ? null : Math.max(0, need - stock + held),
  },
  {
    id: "orders",
    title: "What remains on a work order?|¿Qué queda en una orden de trabajo?",
    start:
      "Break the request into checkable tasks. Mark added work separately until the authorized person approves it.|Divida la solicitud en tareas verificables. Separe el trabajo adicional hasta recibir autorización.",
    tools:
      "Original work order, approved change reference, room list, task-specific kit and acceptance checklist.|Orden original, referencia del cambio aprobado, lista de salas, equipo por tarea y lista de aceptación.",
    check:
      "Add approved changes, subtract formally removed tasks and then verified tasks. Leave blocked or disputed items open with a reason and next contact.|Sume cambios aprobados y reste tareas retiradas formalmente y tareas verificadas. Deje pendientes las bloqueadas o disputadas con motivo y próximo contacto.",
    fields: [
      "Original tasks|Tareas originales",
      "Approved additions|Adiciones aprobadas",
      "Removed by agreement|Retiradas por acuerdo",
      "Verified remaining-scope tasks|Tareas verificadas del alcance vigente",
    ],
    example: [9, 3, 1, 8],
    unit: "Open tasks|Tareas pendientes",
    explain:
      "Nine plus three less one gives eleven agreed tasks. Eight verified leaves three open.|Nueve más tres menos una da once tareas acordadas. Ocho verificadas dejan tres pendientes.",
    prompt:
      "Open task, cause, decision and acceptance check|Tarea pendiente, causa, decisión y verificación",
    calc: ([a, b, c, d]) => a + b - c - d,
  },
  {
    id: "service",
    title:
      "Which complaints need another contact?|¿Qué quejas requieren otro contacto?",
    start:
      "Agree on a review period. Count open cases at the start, new cases and reopenings. Keep each case reference with the promised next update.|Defina el período. Cuente casos iniciales, nuevos y reabiertos. Anote la referencia y la próxima actualización prometida.",
    tools:
      "Case register, agreed service scope, contact log and resolution checklist.|Registro de casos, alcance acordado, historial de contacto y lista de resolución.",
    check:
      "Subtract closures during the same period. Count each reopening and its later closure as separate events. A reply alone does not establish resolution.|Reste cierres del mismo período. Cuente cada reapertura y su cierre posterior como eventos separados. Responder por sí solo no confirma la resolución.",
    fields: [
      "Open at start|Abiertos al inicio",
      "New cases|Casos nuevos",
      "Reopenings|Reaperturas",
      "Closures|Cierres",
    ],
    example: [5, 4, 2, 6],
    unit: "Open at end|Abiertos al final",
    explain:
      "Start with five, add four new cases and two reopenings, then subtract six closures. Five remain.|Cinco iniciales más cuatro nuevos y dos reaperturas menos seis cierres dejan cinco.",
    prompt:
      "Case reference, promised update and resolution check|Referencia, actualización prometida y verificación de resolución",
    calc: ([a, b, c, d]) => a + b + c - d,
  },
  {
    id: "documents",
    title:
      "Which locations still have an old form?|¿Qué sitios aún tienen un formulario anterior?",
    start:
      "Identify the approved version and every location that uses it. Count only sites where someone checked the actual working copy.|Identifique la versión aprobada y cada sitio que la usa. Cuente solo sitios donde se verificó la copia de trabajo.",
    tools:
      "Version register, distribution list, current master, replacement copies and acknowledgment log.|Registro de versiones, lista de distribución, original vigente, copias de reemplazo y registro de confirmación.",
    check:
      "Separate verified current copies from unverified sites. Sending a file alone does not confirm replacement. Follow company retention instructions for superseded records.|Separe las copias vigentes verificadas de sitios sin verificar. Enviar un archivo no confirma el reemplazo. Siga las reglas de conservación de la empresa para versiones anteriores.",
    fields: [
      "Sites needing this version|Sitios que necesitan esta versión",
      "Sites verified current|Sitios verificados al día",
    ],
    example: [18, 13],
    unit: "Sites to verify or update|Sitios por verificar o actualizar",
    explain:
      "Thirteen of eighteen sites confirmed the current copy. Check the other five before declaring distribution complete.|Trece de dieciocho sitios confirmaron la copia vigente. Revise los otros cinco antes de cerrar la distribución.",
    prompt:
      "Form reference, version, distribution point and follow-up|Referencia, versión, punto de distribución y seguimiento",
    calc: ([a, b]) => a - b,
  },
  {
    id: "training",
    title:
      "Who still needs a practical demonstration?|¿Quién necesita una demostración práctica?",
    start:
      "Define the task and success criteria. Count learners who need the demonstration. Have each explain the steps, choose the kit and show how to report an exception.|Defina la tarea y los criterios de éxito. Cuente a quienes necesitan demostrarla. Pida que expliquen los pasos, elijan el equipo y muestren cómo informar una excepción.",
    tools:
      "Sample room plan, demonstration kit, mock work order, observation rubric and coaching notes.|Plano de ejemplo, equipo de demostración, orden simulada, criterios de observación y notas de capacitación.",
    check:
      "Count first attempts and successful retries separately. Reading or attending alone does not demonstrate the skill. Use the authorized process for formal completion.|Cuente por separado éxitos iniciales y repeticiones aprobadas. Leer o asistir no demuestra la habilidad. Use el proceso autorizado para registrar la finalización formal.",
    fields: [
      "Learners in scope|Participantes",
      "Passed first demonstration|Aprobaron al inicio",
      "Additional learners passing a retry|Otros que aprobaron al repetir",
    ],
    example: [12, 7, 3],
    unit: "Learners needing follow-up|Participantes pendientes",
    explain:
      "Seven passed initially and three more passed later. Two of twelve still need follow-up.|Siete aprobaron al inicio y tres más después. Quedan dos de doce.",
    prompt:
      "Task, observable standard, coaching need and reviewer|Tarea, criterio observable, apoyo necesario y revisor",
    calc: ([a, b, c]) => a - b - c,
  },
  {
    id: "contract",
    title:
      "How many periodic visits remain in the agreement?|¿Cuántas visitas periódicas quedan en el acuerdo?",
    start:
      "Choose one service and one contract period. Read the current signed quantity and any approved changes. Count a visit only under the agreed acceptance rule.|Elija un servicio y período del contrato. Revise la cantidad firmada y cambios aprobados. Cuente una visita según la regla de aceptación acordada.",
    tools:
      "Current agreement, change register, service history, site list and review calendar.|Acuerdo vigente, registro de cambios, historial de servicio, lista de sitios y calendario de revisión.",
    check:
      "Subtract accepted visits from the revised total. Check cancellations, disputed visits and unused allowances against the agreement before promising a carryover.|Reste las visitas aceptadas del total revisado. Verifique cancelaciones, disputas y saldos según el acuerdo antes de prometer transferencias.",
    fields: [
      "Original visits|Visitas originales",
      "Added visits|Visitas agregadas",
      "Removed visits|Visitas retiradas",
      "Accepted visits|Visitas aceptadas",
    ],
    example: [12, 2, 1, 9],
    unit: "Visits to reconcile|Visitas por conciliar",
    explain:
      "The revised total is thirteen. Nine accepted visits leave four to reconcile.|El total actualizado es trece. Nueve visitas aceptadas dejan cuatro por conciliar.",
    prompt:
      "Service, period, change reference and disputed items|Servicio, período, referencia del cambio y puntos disputados",
    calc: ([a, b, c, d]) => a + b - c - d,
  },
];

export function calculate(topic, values) {
  if (
    values.length !== topic.fields.length ||
    !values.every((v) => /^\d{1,6}$/.test(String(v).trim()))
  )
    return null;
  const nums = values.map(Number);
  if (topic.positive?.some((i) => !nums[i])) return null;
  const result = topic.calc(nums);
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}
const fold = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
export function findTopics(query) {
  const ignored = new Set(
    "a an the how do i my what is are to for of many can we el la los las de del por para como que un una cuantos cuantas".split(
      " ",
    ),
  );
  const terms = fold(query).filter((w) => !ignored.has(w));
  return topics.filter((t) => {
    const body = fold(
      [
        t.title,
        t.start,
        t.tools,
        t.check,
        t.explain,
        t.prompt,
        ...t.fields,
        t.unit,
      ].join(" "),
    ).join(" ");
    return terms.every((w) => body.includes(w));
  });
}
