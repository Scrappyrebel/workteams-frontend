// Public website wording, English + Spanish (Kelly, 2026-12-19).
// Used ONLY by the signed-out public pages: the "/" sales page, the
// staff sign-in / sign-up pages (auth.*; the forgot/reset pages keep their own
// inline English/Spanish pairs),
// (components/LandingContent.js) and the closed /temp notice
// (components/TempAgencyConstructionNotice.js via components/PublicLang.js).
// The English here is the page's existing wording, unchanged. The Spanish
// is a faithful US-Spanish translation: nothing added, nothing removed;
// prices, numbers, names and links are not in here and never change.
// scripts/check-public-bilingual.mjs fails the build check if any English
// entry is missing its Spanish partner (or the other way round).

export const PUBLIC_LANGS = ["en", "es"];
export const LANG_STORAGE_KEY = "workteams:lang";

export const PUBLIC_TEXT = {
  en: {
    workScenes: {
      caption: "Illustrative scene",
      generatedCaption: "AI-generated illustrative scene",
      crew: "Cleaning crew vacuuming office carpet and preparing supplies",
      cart: "Cleaning supplies arranged on a work cart",
      planning: "A clipboard, phone and measuring tape ready for a job walkthrough",
      desk: "Gloved hands cleaning a work desk",
    },
    banner: "Coming soon — WorkTeams isn't open for new subscriptions yet. Sign-in is for existing accounts.",
    switchAria: "Language",
    meta: {
      homeTitle: "WorkTeams",
      homeDescription: "Simple workforce and operations management for small businesses.",
      tempTitle: "Temporary Staffing | WorkTeams",
      tempDescription: "Temporary staffing is not open yet.",
      // Sign-in page titles (Sammy's review, Dec 20, 2026): these pages
      // used to inherit the home page title.
      pageDescriptions: {"login":"Sign in to your WorkTeams account.","signup":"WorkTeams public preview; new registration is not open.","forgot-password":"Request a WorkTeams password reset link.","reset-password":"Choose a new password for your WorkTeams account."},
      pageTitles: {
        login: "Sign in | WorkTeams",
        signup: "Public preview | WorkTeams",
        "forgot-password": "Reset password | WorkTeams",
        "reset-password": "Choose a new password | WorkTeams",
      },
    },
    nav: {
      aria: "Page sections",
      features: "Features",
      how: "How it works",
      staffing: "Staffing",
      pricing: "Pricing",
      faq: "FAQ",
      signIn: "Sign in",
      explore: "Explore features",
      signupPreview: "Signup coming soon",
    },
    phones: {
      schedule: "Schedule",
      today: "Today · Tue, Oct 8",
      shift1: "City Office Clean",
      shift2: "Downtown Retail",
      inProgress: "In progress",
      scheduled: "Scheduled",
      viewAll: "View all shifts →",
      clockIn: "Clock In",
      clockedIn: "Clocked In",
      location: "Location: City Office Building",
      note: "Example: within configured geofence · GPS verified",
      clockOut: "Clock Out",
    },
    hero: {
      eyebrow: "For cleaning & janitorial companies",
      lines: ["Every shift", "covered.", "Every job", "proven."],
      lede: "WorkTeams runs your cleaning business the way you already run it — walk the building, price it by the hour or by the square foot, schedule the crew, and track their hours by GPS. Then hand payroll-ready reports to your accountant. One app, built mobile-first for the people doing the work.",
      cta: "Explore features",
      seePlans: "See plans & pricing",
      sample: "Illustrative screens with sample data.",
      note: "Public preview only. New accounts and purchases are not open.",
    },
    crew: {
      aria: "Crew sign in",
      lead: "Already use WorkTeams with your crew?",
      rest: "Sign in to see your shifts and clock in.",
      button: "Sign in",
    },
    badges: {
      aria: "Highlights",
      items: [
        "GPS-verified clock-ins",
        "Preview pricing",
        "Built for cleaning & janitorial teams",
        "Designed for supported mobile browsers",
      ],
    },
    founder: {
      eyebrow: "Why it's different",
      title: "Built by a cleaning business owner.",
      body: "Most crew software is designed by people who have never held a mop. WorkTeams was built by a cleaning company owner who got tired of apps that don't understand the job — so the walkthrough works like a real walkthrough, pricing works like real pricing, and the time clock works from a parking lot at 6am. No flat-rate guessing. No office-only features. Just the trade, in your pocket.",
    },
    features: {
      eyebrow: "Features designed for cleaning teams",
      title: "Everything you need to manage your crews",
      items: [
        ["Scheduling", "Build shifts in seconds. Your crew sees them on their phones."],
        ["GPS time clock", "Clock in from the job site — with proof of where they were."],
        ["Inspections with photos", "Quality checks your clients can see."],
        ["Crew messaging", "Reach the whole team without group-text chaos."],
        ["Geofenced clock-in", "Set a geofence radius for each location to help verify clock-ins."],
        ["Late & no-show alerts", "See recorded alerts for late or missed shifts."],
        ["Bids & proposals", "Send a clean online quote and get the contract signed."],
        ["Room-by-room walkthroughs", "Type in each room's measurements and check off the scope as you tour the building."],
        ["Work orders", "Track jobs without the spreadsheet."],
        ["Supply tracking", "Track stock without the spreadsheet."],
        ["Client portal", "Give customers a professional window into their service."],
        ["Job profitability", "See what each contract actually earned after labor and supplies."],
      ],
    },
    how: {
      eyebrow: "How it works",
      title: "From walkthrough to paycheck in four steps.",
      steps: [
        ["Walk in", "Capture the lead and confirm the tour — the job starts at the front door."],
        ["Measure & scope", "Type each room's dimensions and check off exactly what gets cleaned."],
        ["Price it right", "Per hour, per square foot, or base rate. The math follows your trade, not the other way around."],
        ["Quote & sign", "Send the online quote, get the contract signed, schedule the crew."],
      ],
    },
    staffing: {
      eyebrow: "More than cleaning crews",
      title: "Temporary staffing is in development.",
      body: "Planned features include worker rosters, skills and availability, client staffing requests, shift assignments and client confirmation of hours. They are not available for use yet.",
      constructionLabel: "Under construction:",
      constructionText: "the temp agency is still being built and tested. Temporary staffing remains closed. It will be available at a later date.",
      lanesAria: "Staffing types",
      lanes: ["Cleaning", "Office", "Manufacturing", "Hospitality", "General labor"],
      cardTitle: "Staffing release status",
      cardBody: "The planned staffing workspace is being built around client requests, worker assignments and confirmed hours.",
      cardButton: "View staffing release status",
    },
    assurance: {
      eyebrow: "Straight dealing",
      title: "Built to be trusted with your business.",
      items: [
        ["Your data stays yours", "Company information is restricted by account permissions. Authorized customers can see the information shared with them through their portal."],
        ["Designed for supported smartphones", "Use the time clock, schedule and messages on compatible mobile browsers. Some features require device permissions or notifications."],
        ["Switch tiers anytime", "Move up when you add services, move down in a slow season. Your data stays put."],
      ],
    },
    companions: {
      eyebrow: "Companion apps",
      title: "Two companion apps, made to sit alongside WorkTeams.",
      body: "WorkTeams runs your crews out in the field. When the books and the paperwork need a home of their own, add either companion — or both — alongside it. Each one is its own app, on its own site.",
      accountingTitle: "Ridgefront Accounting — the bookkeeping home",
      accountingBody: "Where your bookkeeping lives: your books and records kept in one place, apart from the day-to-day crew work in WorkTeams.",
      accountingLink: "Visit Ridgefront Accounting",
      officeTitle: "Ridgefront Office — documents and office work",
      officeBody: "Documents, spreadsheets, and everyday office work — your files and forms in one place, apart from the crew app.",
      officeLink: "Visit Ridgefront Office",
    },
    pricing: {
      eyebrow: "Pricing",
      title: "Simple, transparent pricing",
      sub: "Compare planned features and current listed prices. Browsing only; plans are not available to purchase.",
      badge: "Plus plan",
      perMonth: "/month",
      loadingPrice: "Checking current pricing…",
      unavailablePrice: "Current price unavailable",
      closed: "Preview only · Not available to purchase",
      taglines: {
        starter: "Get your crew scheduled and your hours counted.",
        plus: "Add quality checks and team communication.",
        pro: "Run the whole business — from bid to profitability.",
      },
      features: {
        "Locations": "Locations",
        "Scheduling": "Scheduling",
        "GPS time clock": "GPS time clock",
        "Payroll-ready hour reports": "Payroll-ready hour reports",
        "Late & no-show alerts": "Late & no-show alerts",
        "Everything in Starter": "Everything in Starter",
        "Inspections with photos": "Inspections with photos",
        "Crew messaging": "Crew messaging",
        "Geofenced clock-in": "Geofenced clock-in",
        "Everything in Plus": "Everything in Plus",
        "Bids & proposals": "Bids & proposals",
        "Room-by-room walkthroughs": "Room-by-room walkthroughs",
        "Work orders": "Work orders",
        "Supply tracking": "Supply tracking",
        "Client portal": "Client portal",
        "Job profitability": "Job profitability",
      },
    },
    faq: {
      eyebrow: "Questions",
      title: "Straight answers.",
      items: [
        ["Does WorkTeams do payroll?", "No — and that's on purpose. You get payroll-ready hour reports and CSV exports, plus links out to Gusto, ADP, and Paychex. Review and verify the hours before submitting them to your payroll provider."],
        ["Do my cleaners need an expensive phone?", "Designed for supported smartphones. WorkTeams is designed for mobile browsers. Check your device and enable the permissions your crew needs."],
        ["I've never used crew software. Is this overkill?", "If you're still texting schedules and guessing at bids, this is exactly for you. Start with Starter: schedules, the GPS time clock, and hour reports. Add the rest when you're ready."],
        ["Can I switch tiers later?", "Plan changes are not available during the public preview. Check back when sales open."],
        ["Who sees my business data?", "Company information is restricted by account permissions. Authorized customers can see the information shared with them through their portal."],
      ],
    },
    final: {
      title: "Ready to keep every shift covered?",
      body: "Take a look at the features and plans we are preparing for cleaning businesses.",
      cta: "Explore plans",
      note: "Public preview only. New accounts and purchases are not open.",
    },
    footer: {
      tagline: "Built by a cleaner, for cleaners. © 2026 WorkTeams.",
      questions: "Questions?",
      temp: "Temp staffing",
      privacy: "Privacy",
      terms: "Terms",
      signIn: "Sign in",
    },
    tempNotice: {
      aria: "Temp agency availability",
      tag: "🚧 UNDER CONSTRUCTION — TEMP AGENCY",
      line1: "The temp agency is still being built and tested.",
      line2: "Temporary staffing remains closed. It will be available at a later date. Please check back for release updates.",
    },
    preview: { eyebrow: "COMING SOON — PUBLIC PREVIEW", heading: "Registration is coming soon.", text: "Browse the website and compare plans. New accounts and purchases are not open yet. Existing approved users can sign in.", browse: "Explore WorkTeams", signIn: "Existing user sign in" },
    auth: {
      backHome: "Back to home",
      emailLabel: "Work email",
      emailPlaceholder: "you@yourcompany.com",
      hidePassword: "Hide password",
      showPassword: "Show password",
      login: {
        eyebrow: "SIGN IN",
        heading: "Welcome back.",
        passwordLabel: "Password",
        passwordPlaceholder: "Your password",
        submitting: "Signing in…",
        submit: "Sign in",
        signUpLink: "New here? Sign up",
        forgotLink: "Forgot password?",
      },
      signup: {
        eyebrow: "SIGN UP",
        heading: "Create your account.",
        passwordLabel: "Choose a password",
        passwordPlaceholder: "At least 6 characters",
        created: "Account created. Check your email to confirm it, then sign in.",
        submitting: "Creating…",
        submit: "Create account",
        agreeBefore: "By signing up you agree to our",
        terms: "Terms",
        and: "and",
        privacy: "Privacy Policy",
        haveOne: "Already have one?",
        signInLink: "Sign in",
      },
    },
  },

  es: {
    workScenes: {
      caption: "Escena ilustrativa",
      generatedCaption: "Escena ilustrativa generada por IA",
      crew: "Equipo de limpieza aspirando la alfombra de una oficina y preparando suministros",
      cart: "Productos de limpieza organizados en un carrito de trabajo",
      planning: "Portapapeles, teléfono y cinta métrica preparados para un recorrido de trabajo",
      desk: "Manos con guantes limpiando un escritorio",
    },
    banner: "Muy pronto — WorkTeams aún no está abierto para nuevas suscripciones. El inicio de sesión es para cuentas existentes.",
    switchAria: "Idioma",
    meta: {
      homeTitle: "WorkTeams",
      homeDescription: "Gestión sencilla de personal y operaciones para pequeñas empresas.",
      tempTitle: "Personal temporal | WorkTeams",
      tempDescription: "El servicio de personal temporal todavía no está disponible.",
      pageDescriptions: {"login":"Inicie sesión en su cuenta de WorkTeams.","signup":"Vista previa pública de WorkTeams; no se permiten nuevos registros.","forgot-password":"Solicite un enlace para restablecer su contraseña de WorkTeams.","reset-password":"Elija una nueva contraseña para su cuenta de WorkTeams."},
      pageTitles: {
        login: "Iniciar sesión | WorkTeams",
        signup: "Vista previa pública | WorkTeams",
        "forgot-password": "Restablecer contraseña | WorkTeams",
        "reset-password": "Elija una nueva contraseña | WorkTeams",
      },
    },
    nav: {
      aria: "Secciones de la página",
      features: "Funciones",
      how: "Cómo funciona",
      staffing: "Personal",
      pricing: "Precios",
      faq: "Preguntas",
      signIn: "Iniciar sesión",
      explore: "Explorar funciones",
      signupPreview: "Registro próximamente",
    },
    phones: {
      schedule: "Horario",
      today: "Hoy · mar., 8 de oct.",
      shift1: "Limpieza – City Office",
      shift2: "Tienda del centro",
      inProgress: "En curso",
      scheduled: "Programado",
      viewAll: "Ver todos los turnos →",
      clockIn: "Marcar entrada",
      clockedIn: "Entrada marcada",
      location: "Ubicación: Edificio City Office",
      note: "Ejemplo: dentro de la geocerca configurada · Verificado por GPS",
      clockOut: "Marcar salida",
    },
    hero: {
      eyebrow: "Para empresas de limpieza y conserjería",
      lines: ["Cada turno", "cubierto.", "Cada trabajo", "comprobado."],
      lede: "WorkTeams maneja su negocio de limpieza tal como usted ya lo hace: recorra el edificio, cotice por hora o por pie cuadrado, programe al equipo y registre sus horas por GPS. Luego entregue a su contador informes listos para la nómina. Una sola app, diseñada primero para el celular, para la gente que hace el trabajo.",
      cta: "Explorar funciones",
      seePlans: "Ver planes y precios",
      sample: "Pantallas ilustrativas con datos de ejemplo.",
      note: "Vista previa pública. Las cuentas nuevas y las compras aún no están disponibles.",
    },
    crew: {
      aria: "Acceso del equipo",
      lead: "¿Ya usa WorkTeams con su equipo?",
      rest: "Inicie sesión para ver sus turnos y marcar su entrada.",
      button: "Iniciar sesión",
    },
    badges: {
      aria: "Lo más destacado",
      items: [
        "Entradas verificadas por GPS",
        "Precios de vista previa",
        "Hecho para equipos de limpieza y conserjería",
        "Diseñado para navegadores móviles compatibles",
      ],
    },
    founder: {
      eyebrow: "Por qué es diferente",
      title: "Creado por una persona propietaria de una empresa de limpieza.",
      body: "La mayoría del software para equipos lo diseñan personas que nunca han agarrado un trapeador. WorkTeams lo creó una persona dueña de una empresa de limpieza que se cansó de apps que no entienden el trabajo; por eso el recorrido funciona como un recorrido de verdad, los precios funcionan como precios de verdad y el reloj de asistencia funciona desde un estacionamiento a las 6 a. m. Sin adivinar con tarifas fijas. Sin funciones que solo sirven en la oficina. Solo el oficio, en su bolsillo.",
    },
    features: {
      eyebrow: "Funciones diseñadas para equipos de limpieza",
      title: "Todo lo que necesita para administrar a sus equipos",
      items: [
        ["Horarios", "Arme turnos en segundos. Su equipo los ve en el teléfono."],
        ["Reloj de asistencia con GPS", "Marcan su entrada desde el lugar de trabajo, con prueba de dónde estaban."],
        ["Inspecciones con fotos", "Controles de calidad que sus clientes pueden ver."],
        ["Mensajes al equipo", "Comuníquese con todo el equipo sin el caos de los chats grupales."],
        ["Entrada con geocerca", "Fije un radio de geocerca para cada ubicación para ayudar a verificar las entradas."],
        ["Alertas de retrasos y ausencias", "Consulte las alertas registradas de retrasos o ausencias."],
        ["Ofertas y propuestas", "Envíe una cotización en línea bien presentada y consiga el contrato firmado."],
        ["Recorridos cuarto por cuarto", "Escriba las medidas de cada cuarto y marque el alcance mientras recorre el edificio."],
        ["Órdenes de trabajo", "Dé seguimiento a los trabajos sin hojas de cálculo."],
        ["Control de suministros", "Controle el inventario sin hojas de cálculo."],
        ["Portal para clientes", "Ofrezca a sus clientes una vista profesional de su servicio."],
        ["Rentabilidad por trabajo", "Vea lo que realmente dejó cada contrato después de mano de obra y suministros."],
      ],
    },
    how: {
      eyebrow: "Cómo funciona",
      title: "Del recorrido al cheque de pago en cuatro pasos.",
      steps: [
        ["Llegue", "Registre al cliente potencial y confirme la visita: el trabajo empieza en la puerta."],
        ["Mida y defina el alcance", "Escriba las medidas de cada cuarto y marque exactamente qué se va a limpiar."],
        ["Cotice bien", "Por hora, por pie cuadrado o con tarifa base. Los cálculos siguen a su oficio, no al revés."],
        ["Cotice y firme", "Envíe la cotización en línea, consiga el contrato firmado y programe al equipo."],
      ],
    },
    staffing: {
      eyebrow: "Más que equipos de limpieza",
      title: "El servicio de personal temporal está en desarrollo.",
      body: "Las funciones previstas incluyen listas de trabajadores, habilidades y disponibilidad, solicitudes de clientes, asignaciones de turnos y confirmación de horas por los clientes. Aún no están disponibles.",
      constructionLabel: "En construcción:",
      constructionText: "la agencia de personal temporal todavía se está construyendo y probando. El servicio de personal temporal sigue cerrado. Estará disponible más adelante.",
      lanesAria: "Tipos de personal",
      lanes: ["Limpieza", "Oficina", "Manufactura", "Hotelería y restaurantes", "Mano de obra general"],
      cardTitle: "Estado del lanzamiento de personal temporal",
      cardBody: "El espacio de trabajo de personal temporal está en desarrollo e incluirá solicitudes de clientes, asignaciones de trabajadores y horas confirmadas.",
      cardButton: "Ver el estado del lanzamiento de personal temporal",
    },
    assurance: {
      eyebrow: "Trato directo",
      title: "Hecho para que nos confíe su negocio.",
      items: [
        ["Sus datos son suyos", "El acceso a la información de la empresa está limitado por los permisos de la cuenta. Los clientes autorizados pueden ver la información compartida con ellos a través de su portal."],
        ["Diseñado para navegadores móviles compatibles", "Use el reloj de asistencia, el horario y los mensajes en navegadores móviles compatibles. Algunas funciones requieren permisos del dispositivo o notificaciones."],
        ["Cambie de plan cuando quiera", "Suba de plan cuando agregue servicios y baje en la temporada lenta. Sus datos se quedan donde están."],
      ],
    },
    companions: {
      eyebrow: "Aplicaciones compañeras",
      title: "Dos aplicaciones compañeras, hechas para acompañar a WorkTeams.",
      body: "WorkTeams maneja a sus equipos en el campo. Cuando la contabilidad y el papeleo necesitan su propio hogar, agregue una de las aplicaciones compañeras — o ambas — junto a ella. Cada una es una app propia, en su propio sitio.",
      accountingTitle: "Ridgefront Accounting — el hogar de la contabilidad",
      accountingBody: "Donde vive la contabilidad de su negocio: sus libros y registros guardados en un solo lugar, separados del trabajo diario de los equipos en WorkTeams.",
      accountingLink: "Visitar Ridgefront Accounting",
      officeTitle: "Ridgefront Office — documentos y trabajo de oficina",
      officeBody: "Documentos, hojas de cálculo y el trabajo de oficina de todos los días: sus archivos y formularios en un solo lugar, separados de la app de los equipos.",
      officeLink: "Visitar Ridgefront Office",
    },
    pricing: {
      eyebrow: "Precios",
      title: "Precios simples y claros",
      sub: "Compare las funciones previstas y los precios publicados. Solo para explorar; los planes no están a la venta.",
      badge: "Plan Plus",
      perMonth: "/mes",
      loadingPrice: "Consultando los precios vigentes…",
      unavailablePrice: "Precio vigente no disponible",
      closed: "Solo vista previa · No disponible para comprar",
      taglines: {
        starter: "Programe a su equipo y lleve la cuenta de sus horas.",
        plus: "Agregue controles de calidad y comunicación con el equipo.",
        pro: "Maneje todo el negocio, desde la oferta hasta la rentabilidad.",
      },
      features: {
        "Locations": "Ubicaciones",
        "Scheduling": "Horarios",
        "GPS time clock": "Reloj de asistencia con GPS",
        "Payroll-ready hour reports": "Informes de horas listos para la nómina",
        "Late & no-show alerts": "Alertas de retrasos y ausencias",
        "Everything in Starter": "Todo lo de Starter",
        "Inspections with photos": "Inspecciones con fotos",
        "Crew messaging": "Mensajes al equipo",
        "Geofenced clock-in": "Entrada con geocerca",
        "Everything in Plus": "Todo lo de Plus",
        "Bids & proposals": "Ofertas y propuestas",
        "Room-by-room walkthroughs": "Recorridos cuarto por cuarto",
        "Work orders": "Órdenes de trabajo",
        "Supply tracking": "Control de suministros",
        "Client portal": "Portal para clientes",
        "Job profitability": "Rentabilidad por trabajo",
      },
    },
    faq: {
      eyebrow: "Preguntas",
      title: "Respuestas directas.",
      items: [
        ["¿WorkTeams hace la nómina?", "No, y es a propósito. Usted recibe informes de horas listos para la nómina y exportaciones CSV, además de enlaces a Gusto, ADP y Paychex. Revise y verifique las horas antes de enviarlas a su proveedor de nómina."],
        ["¿Mis empleados de limpieza necesitan un teléfono caro?", "Diseñado para teléfonos inteligentes compatibles. WorkTeams está diseñado para navegadores móviles. Compruebe la compatibilidad de su dispositivo y habilite los permisos que necesita su equipo."],
        ["Nunca he usado software para equipos. ¿Es demasiado para mí?", "Si todavía manda los horarios por mensaje de texto y calcula sus ofertas a ojo, esto es justo para usted. Empiece con Starter: horarios, el reloj de asistencia con GPS e informes de horas. Agregue lo demás cuando esté listo."],
        ["¿Puedo cambiar de plan más adelante?", "Los cambios de plan no están disponibles durante la vista previa pública. Vuelva cuando se abran las ventas."],
        ["¿Quién ve los datos de mi negocio?", "El acceso a la información de la empresa está limitado por los permisos de la cuenta. Los clientes autorizados pueden ver la información compartida con ellos a través de su portal."],
      ],
    },
    final: {
      title: "¿Listo para tener cada turno cubierto?",
      body: "Conozca las funciones y los planes que estamos preparando para empresas de limpieza.",
      cta: "Explorar planes",
      note: "Vista previa pública. Las cuentas nuevas y las compras aún no están disponibles.",
    },
    footer: {
      tagline: "Hecho por alguien de la limpieza, para la gente de la limpieza. © 2026 WorkTeams.",
      questions: "¿Preguntas?",
      temp: "Personal temporal",
      privacy: "Privacidad",
      terms: "Términos",
      signIn: "Iniciar sesión",
    },
    tempNotice: {
      aria: "Disponibilidad de la agencia de personal temporal",
      tag: "🚧 EN CONSTRUCCIÓN — AGENCIA DE PERSONAL TEMPORAL",
      line1: "La agencia de personal temporal todavía se está construyendo y probando.",
      line2: "El servicio de personal temporal sigue cerrado. Estará disponible más adelante. Vuelva a consultar para ver novedades sobre su lanzamiento.",
    },
    preview: { eyebrow: "PRÓXIMAMENTE — VISTA PREVIA PÚBLICA", heading: "El registro estará disponible próximamente.", text: "Explore el sitio web y compare los planes. Las cuentas nuevas y las compras aún no están disponibles. Los usuarios ya autorizados pueden iniciar sesión.", browse: "Explorar WorkTeams", signIn: "Acceso para usuarios existentes" },
    auth: {
      backHome: "Volver al inicio",
      emailLabel: "Correo de trabajo",
      emailPlaceholder: "usted@suempresa.com",
      hidePassword: "Ocultar contraseña",
      showPassword: "Mostrar contraseña",
      login: {
        eyebrow: "INICIAR SESIÓN",
        heading: "Bienvenido de nuevo.",
        passwordLabel: "Contraseña",
        passwordPlaceholder: "Su contraseña",
        submitting: "Iniciando sesión…",
        submit: "Iniciar sesión",
        signUpLink: "¿Es nuevo? Regístrese",
        forgotLink: "¿Olvidó su contraseña?",
      },
      signup: {
        eyebrow: "REGISTRARSE",
        heading: "Cree su cuenta.",
        passwordLabel: "Elija una contraseña",
        passwordPlaceholder: "Al menos 6 caracteres",
        created: "Cuenta creada. Revise su correo para confirmarla y luego inicie sesión.",
        submitting: "Creando…",
        submit: "Crear cuenta",
        agreeBefore: "Al registrarse, acepta nuestros",
        terms: "Términos",
        and: "y nuestra",
        privacy: "Política de privacidad",
        haveOne: "¿Ya tiene una cuenta?",
        signInLink: "Iniciar sesión",
      },
    },
  },
};

// Pick the starting language: ?lang= wins, then the saved choice on this
// device, then the browser's own language list. English otherwise.
export function pickLang({ query, saved, browserLangs } = {}) {
  const ok = (v) => (PUBLIC_LANGS.includes(v) ? v : null);
  const q = ok(String(query || "").toLowerCase());
  if (q) return q;
  const s = ok(String(saved || "").toLowerCase());
  if (s) return s;
  for (const l of browserLangs || []) {
    const base = String(l || "").toLowerCase().split("-")[0];
    if (base === "es") return "es";
    if (base === "en") return "en";
  }
  return "en";
}

/** Signed-out page metadata follows the page that is actually open. */
export function publicPageDescription(lang, page) {
  const meta = PUBLIC_TEXT[lang === "es" ? "es" : "en"].meta;
  if (Object.prototype.hasOwnProperty.call(meta.pageDescriptions, page)) return meta.pageDescriptions[page];
  return page === "temp" ? meta.tempDescription : meta.homeDescription;
}

// Keep the selected public language on the closed staffing and preview
// navigation even when this device cannot persist localStorage.
export function publicBrochureHref(lang, href) {
  if (!PUBLIC_LANGS.includes(lang) || !["/temp", "/preview"].includes(href)) return href;
  return `${href}?lang=${lang}`;
}
