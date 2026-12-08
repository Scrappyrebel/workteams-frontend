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
  {
    id: "receiving",
    title:
      "Did the supplier deliver enough usable refills?|¿El proveedor entregó suficientes repuestos utilizables?",
    start:
      "Match the packing slip to one product, size and unit. Count sealed cases separately from loose pieces outside those cases.|Compare el albarán con un producto, tamaño y unidad. Cuente las cajas cerradas aparte de las piezas sueltas.",
    tools:
      "Purchase order, delivery slip, case label, dispenser model and a separate place for rejected pieces.|Orden de compra, comprobante de entrega, etiqueta de la caja, modelo del dispensador y espacio para piezas rechazadas.",
    check:
      "A substitute can have the same case size but the wrong fit. Count incompatible and damaged pieces once in the rejected total. Document any overdelivery separately.|Un sustituto puede traer igual cantidad pero no encajar. Cuente una sola vez cada pieza incompatible o dañada. Registre aparte cualquier excedente.",
    fields: [
      "Units ordered|Unidades pedidas",
      "Cases received|Cajas recibidas",
      "Units per case|Unidades por caja",
      "Loose units|Piezas sueltas",
      "Rejected units|Unidades rechazadas",
    ],
    example: [80, 6, 12, 5, 3],
    unit: "Units still needed|Unidades pendientes",
    explain:
      "Six cases of twelve plus five loose pieces give 77. Three are unusable, leaving 74 of 80. Six are missing.|Seis cajas de doce más cinco piezas suman 77. Tres no sirven. Quedan 74 de 80 y faltan seis.",
    prompt:
      "Item, rejected quantity, reason and supplier response|Producto, cantidad rechazada, motivo y respuesta del proveedor",
    positive: [2],
    calc: ([n, c, p, l, r]) =>
      r > c * p + l ? null : Math.max(0, n - (c * p + l - r)),
  },
  {
    id: "linen",
    title:
      "How many clean cloths should I pack for a route?|¿Cuántos paños limpios llevo para la ruta?",
    start:
      "Count rooms with the same site requirement. Use the approved number of fresh cloths for one room and one designated use. Repeat for other uses.|Cuente salas con el mismo requisito. Use la cantidad aprobada de paños limpios por sala para un solo uso. Repita para otros usos.",
    tools:
      "Room list, labeled clean bags, separate return containers, approved cloths and a cart count sheet.|Lista de salas, bolsas limpias etiquetadas, recipientes separados para devoluciones, paños aprobados y hoja del carro.",
    check:
      "Exclude used or unverified stock. Check separate zones against site instructions and arrange replenishment before accepting extra rooms.|Excluya existencias usadas o sin verificar. Revise cada zona según las instrucciones del sitio y consiga repuestos antes de aceptar más salas.",
    fields: [
      "Rooms|Salas",
      "Fresh cloths per room|Paños limpios por sala",
      "Reserve cloths|Paños de reserva",
      "Verified clean cloths packed|Paños limpios verificados ya empacados",
    ],
    example: [14, 2, 4, 19],
    unit: "Additional clean cloths|Paños limpios adicionales",
    explain:
      "Fourteen rooms need 28 cloths. With four extra, pack 32 in total. Nineteen are ready, so add thirteen.|Catorce salas requieren 28 paños. Con cuatro extra son 32. Hay 19 listos y se agregan trece.",
    prompt:
      "Zone, designated use and return arrangement|Zona, uso asignado y plan de devolución",
    positive: [1],
    calc: ([n, p, r, s]) => Math.max(0, n * p + r - s),
  },
  {
    id: "liners",
    title:
      "Which trash bag rolls do I need for this building?|¿Cuántos rollos de bolsas de basura necesita el edificio?",
    start:
      "Group bins by approved liner size. Count actual planned replacements per visit and read the number of bags on a full roll.|Agrupe los recipientes por tamaño de bolsa aprobado. Cuente los cambios previstos por visita y lea cuántas bolsas trae cada rollo.",
    tools:
      "Bin map, size labels, compatible liners, cart tray and roll label.|Mapa de recipientes, etiquetas de tamaño, bolsas compatibles, bandeja del carro y etiqueta del rollo.",
    check:
      "Combine partial rolls by counting usable bags. If two sizes are needed, calculate each separately and label the cart positions.|Sume los rollos parciales contando bolsas utilizables. Calcule cada tamaño por separado y marque su lugar en el carro.",
    fields: [
      "Changes per visit|Cambios por visita",
      "Visits before restock|Visitas antes de reponer",
      "Usable bags already packed|Bolsas útiles ya empacadas",
      "Bags per full roll|Bolsas por rollo entero",
    ],
    example: [17, 3, 8, 20],
    unit: "Additional whole rolls|Rollos enteros adicionales",
    explain:
      "Three visits use 51 bags. Subtract eight to get 43. Two rolls supply only 40, so pack three.|Tres visitas usan 51 bolsas. Al restar ocho quedan 43. Dos rollos solo tienen 40, por eso se llevan tres.",
    prompt:
      "Bin type, liner size and partial roll count|Tipo de recipiente, tamaño de bolsa y conteo de rollos parciales",
    positive: [3],
    calc: ([n, v, s, p]) => Math.ceil(Math.max(0, n * v - s) / p),
  },
  {
    id: "periodic",
    title:
      "How do I catch missed detail cleaning in a rotation?|¿Cómo detecto tareas de limpieza detallada pendientes en una rotación?",
    start:
      "List distinct areas due for the same periodic task, such as sills or partitions. Mark each accepted area once, even after a repeat visit.|Enumere áreas distintas donde toca la misma tarea periódica, como alféizares o divisiones. Marque cada área aceptada una sola vez aunque se repita la visita.",
    tools:
      "Area map, frequency sheet, surface list, approved duster or cloth, and inspection notes.|Mapa, tabla de frecuencias, lista de superficies, plumero o paño aprobado y notas de inspección.",
    check:
      "Count deferred rooms only when the change is approved for this period. Keep blocked rooms on the follow-up list with a named reviewer.|Descuente salas aplazadas solo con autorización para este período. Mantenga las salas bloqueadas en seguimiento con un responsable.",
    fields: [
      "Areas due|Áreas previstas",
      "Distinct areas accepted|Áreas distintas aceptadas",
      "Other areas formally deferred|Otras áreas aplazadas con autorización",
    ],
    example: [24, 16, 3],
    unit: "Areas needing attention this period|Áreas pendientes en este período",
    explain:
      "Sixteen passed and three others moved to a later period. Five of the original 24 still need attention now.|Se aceptaron dieciséis y se aplazaron otras tres. De las 24 iniciales, cinco siguen pendientes.",
    prompt:
      "Task, frequency, blocked areas and return check|Tarea, frecuencia, áreas bloqueadas y revisión posterior",
    positive: [],
    calc: ([n, a, d]) => n - a - d,
  },
  {
    id: "handoff",
    title:
      "Did everyone receive and confirm the new instructions?|¿Todos recibieron y confirmaron las nuevas instrucciones?",
    start:
      "Define who needs the current version. Count distinct confirmations against that list. Keep delivery failures separate for follow-up.|Defina quién necesita la versión vigente. Cuente confirmaciones únicas de esa lista. Separe los fallos de entrega para seguimiento.",
    tools:
      "Approved instruction, recipient list, version date, response log and contact plan.|Instrucción aprobada, lista de destinatarios, fecha de versión, registro de respuestas y plan de contacto.",
    check:
      "A repeated reply counts once. If the instruction changed after people replied, verify the updated version with everyone affected. Check practical understanding separately.|Una respuesta repetida cuenta una vez. Si cambió la instrucción, confirme la versión actualizada con todos los afectados. Compruebe aparte la comprensión práctica.",
    fields: [
      "Required recipients|Destinatarios requeridos",
      "Unique confirmations of this version|Confirmaciones únicas de esta versión",
      "Other recipients with delivery failure|Otros destinatarios con fallo de entrega",
    ],
    example: [18, 11, 2],
    unit: "People needing follow-up including failed deliveries|Personas pendientes incluidos los fallos de entrega",
    explain:
      "Eleven confirmed. Seven need follow-up, including two delivery failures and five others awaiting a reply.|Once confirmaron. Faltan siete, incluidos dos fallos de entrega y cinco respuestas pendientes.",
    prompt:
      "Revision, contact method and unresolved groups|Revisión, método de contacto y grupos pendientes",
    positive: [],
    calc: ([n, c, f]) => (c + f > n ? null : n - c),
  },
  {
    id: "invoice",
    title:
      "What is left to reconcile on a customer invoice?|¿Qué queda por conciliar en una factura del cliente?",
    start:
      "Use a sample invoice. Convert every amount to cents. Match posted credits and applied payments to that single invoice.|Use una factura de ejemplo. Convierta todo a centavos. Verifique créditos registrados y pagos aplicados a esa misma factura.",
    tools:
      "Invoice reference, approved credit record, payment allocation and customer statement.|Referencia de factura, crédito aprobado, distribución del pago y estado de cuenta.",
    check:
      "Leave pending payments out. If credits and payments exceed the invoice, investigate the excess separately before contacting the customer. This worksheet cannot post a balance.|Excluya pagos pendientes. Si los créditos y pagos superan la factura, revise el excedente por separado antes de contactar al cliente. Esta hoja no registra saldos.",
    fields: [
      "Invoice total in cents|Total en centavos",
      "Posted credits in cents|Créditos registrados en centavos",
      "Applied payments in cents|Pagos aplicados en centavos",
    ],
    example: [18550, 1550, 12000],
    unit: "Unmatched balance in cents|Saldo por conciliar en centavos",
    explain:
      "18,550 less 1,550 and 12,000 leaves 5,000 cents, or $50. Verify outstanding transactions before following up.|Al restar 1 550 y 12 000 de 18 550 quedan 5 000 centavos, o $50. Verifique las transacciones pendientes.",
    prompt:
      "Invoice reference, disputed amount and review step|Referencia de factura, monto disputado y revisión",
    positive: [],
    calc: ([n, c, p]) => n - c - p,
  },
  {
    id: "allocation",
    title:
      "How much shared supply cost belongs to one site?|¿Qué costo de suministros compartidos corresponde a un sitio?",
    start:
      "Choose one product with identical units. Use the full cost in cents and the total units in that purchase. Count the units assigned to this site.|Elija un producto con unidades idénticas. Use el costo total en centavos y las unidades de esa compra. Cuente las asignadas a este sitio.",
    tools:
      "Supplier receipt, package count, site issue log and a separate count of unassigned stock.|Recibo, conteo de paquetes, registro de entregas al sitio y conteo separado de existencias sin asignar.",
    check:
      "Round each estimate to the nearest cent. Reconcile rounding differences and unused stock across locations. Keep unrelated products separate.|Redondee cada estimación al centavo más cercano. Concilie diferencias de redondeo y existencias sin usar entre sitios. Separe los productos distintos.",
    fields: [
      "Purchase cost in cents|Costo en centavos",
      "Identical units purchased|Unidades idénticas compradas",
      "Units assigned here|Unidades asignadas aquí",
    ],
    example: [4800, 24, 7],
    unit: "Estimated site share in cents|Parte estimada del sitio en centavos",
    explain:
      "Each unit costs 200 cents. Seven units account for 1,400 cents, or $14.|Cada unidad cuesta 200 centavos. Siete corresponden a 1 400 centavos, o $14.",
    prompt:
      "Product, allocation basis and rounding review|Producto, base de distribución y revisión de redondeo",
    positive: [1],
    calc: ([c, n, s]) => (s > n ? null : Math.round((c * s) / n)),
  },
  {
    id: "rework",
    title:
      "How much repeat work came from the same inspection issue?|¿Cuánto retrabajo causó el mismo problema de inspección?",
    start:
      "Group one defect type and use total minutes of effort per correction. Include a separate verification allowance once for the group.|Agrupe un tipo de defecto y use los minutos totales de trabajo por corrección. Incluya una revisión adicional una vez por grupo.",
    tools:
      "Inspection findings, room references, approved finish example, correction kit and review sheet.|Hallazgos, referencias de salas, ejemplo de acabado aprobado, equipo de corrección y hoja de revisión.",
    check:
      "Compare similar rooms and separate access delays. If one issue repeats, check the standard, available supplies and coaching before assuming the cause.|Compare salas similares y separe demoras de acceso. Si se repite un problema, revise el estándar, los suministros y la capacitación antes de suponer la causa.",
    fields: [
      "Corrections|Correcciones",
      "Effort minutes per correction|Minutos de trabajo por corrección",
      "Shared review minutes|Minutos de revisión común",
    ],
    example: [6, 8, 12],
    unit: "Estimated minutes of repeat work and review|Minutos estimados de retrabajo y revisión",
    explain:
      "Six corrections take 48 minutes. Add twelve minutes for one review to get sixty.|Seis correcciones toman 48 minutos. Sume doce de revisión para obtener sesenta.",
    prompt:
      "Defect, likely contributors and verification sample|Defecto, posibles causas y muestra de verificación",
    positive: [],
    calc: ([n, m, r]) => n * m + r,
  },
  {
    id: "proposal",
    title:
      "How many comparable proposals still need a decision?|¿Cuántas propuestas comparables siguen sin decisión?",
    start:
      "Count distinct opportunities in one review period. Use one current proposal for each opportunity, even if you sent several revisions.|Cuente oportunidades distintas de un período. Use una propuesta vigente por oportunidad aunque haya enviado varias revisiones.",
    tools:
      "Proposal list, revision history, client decision record and agreed follow-up dates.|Lista de propuestas, historial de versiones, decisiones del cliente y fechas de seguimiento.",
    check:
      "Separate declined bids from withdrawn or duplicate proposals. Review outstanding scope questions before promising a price or start date.|Separe ofertas rechazadas de propuestas retiradas o duplicadas. Revise dudas de alcance antes de prometer precio o fecha de inicio.",
    fields: [
      "Distinct opportunities|Oportunidades distintas",
      "Accepted|Aceptadas",
      "Declined|Rechazadas",
      "Other withdrawn opportunities|Otras oportunidades retiradas",
    ],
    example: [17, 5, 4, 2],
    unit: "Decisions pending|Decisiones pendientes",
    explain:
      "Five accepted, four declined and two withdrawn account for eleven of seventeen. Six remain open.|Cinco aceptadas, cuatro rechazadas y dos retiradas suman once de diecisiete. Quedan seis abiertas.",
    prompt:
      "Open question, decision contact and next review|Pregunta pendiente, contacto y próxima revisión",
    positive: [],
    calc: ([n, a, d, w]) => n - a - d - w,
  },
  {
    id: "opening",
    title:
      "Is the new location ready for its first service?|¿Está listo el nuevo sitio para el primer servicio?",
    start:
      "Make one checklist for the approved scope, access confirmation, site orientation, equipment, materials and customer handoff. Give each requirement a responsible reviewer.|Prepare una lista de alcance aprobado, acceso confirmado, orientación, equipo, materiales y entrega al cliente. Asigne un revisor a cada requisito.",
    tools:
      "Site plan, approved contact reference, room list, equipment inventory, supply labels and acceptance checklist.|Plano, referencia de contacto autorizado, lista de salas, inventario de equipo, etiquetas y lista de aceptación.",
    check:
      "A single unresolved mandatory item can prevent a start. Report the specific blocker to the decision maker. A zero count still needs the authorized readiness decision.|Un solo requisito obligatorio pendiente puede impedir el inicio. Informe el obstáculo al responsable. Incluso con cero pendientes se necesita la decisión autorizada.",
    fields: [
      "Required checks|Verificaciones requeridas",
      "Verified checks|Verificaciones confirmadas",
      "Other checks with known blockers|Otras verificaciones con obstáculos conocidos",
    ],
    example: [15, 10, 2],
    unit: "Unverified checks including blocked items|Verificaciones pendientes incluidas las bloqueadas",
    explain:
      "Ten of fifteen are verified. Five remain, including two blocked items and three other checks.|Se verificaron diez de quince. Quedan cinco, incluidas dos bloqueadas y tres más.",
    prompt:
      "Site reference, remaining blocker and decision owner|Referencia del sitio, obstáculo pendiente y responsable de decidir",
    positive: [0],
    calc: ([n, v, b]) => (v + b > n ? null : n - v),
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
  // A blank filter browses everything. A vague submitted question must never
  // label the entire workbook as related.
  if (query.trim() && !terms.length) return [];
  const variants = (word) => [
    word,
    ...(word.length > 4 && word.endsWith("s") && !word.endsWith("ss")
      ? [word.slice(0, -1)]
      : []),
  ];
  return topics.filter((t) => {
    const body = fold(
      [
        t.id,
        t.title,
        t.start,
        t.tools,
        t.check,
        t.explain,
        t.prompt,
        ...t.fields,
        t.unit,
      ].join(" "),
    );
    return terms.every((w) =>
      variants(w).some((prefix) =>
        body.some((token) => token.startsWith(prefix)),
      ),
    );
  });
}
