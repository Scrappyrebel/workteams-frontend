// Temp staffing — safety record constants.
//
// The default training-split topics for an assignment. OSHA's rule for
// temporary workers (the Temporary Worker Initiative): the staffing
// agency and the host employer are jointly responsible; the agency
// owes the GENERAL training, the host owes the SITE-SPECIFIC training
// on its own hazards, chemicals, machines and procedures, and who
// provides PPE is agreed in advance. These defaults encode that split;
// a manager can adjust the responsible party per assignment, and the
// record — not memory — is what an inspector or an insurer sees.

export const DEFAULT_TRAINING_SPLIT = [
  { topic: "General safety orientation", responsible: "agency" },
  { topic: "Hazard communication — general (labels, pictograms, SDS)", responsible: "agency" },
  { topic: "Site-specific hazards and safe work procedures", responsible: "client" },
  { topic: "Site chemicals — SDS and safe handling for the actual products on site", responsible: "client" },
  { topic: "Emergency exits, alarms and evacuation", responsible: "client" },
  { topic: "Machine- and task-specific training", responsible: "client" },
  { topic: "PPE — provided, fitted and its use trained", responsible: "client" },
  { topic: "Injury and hazard reporting — who to tell, same shift", responsible: "shared" },
];

export const INCIDENT_TYPES = [
  ["injury", "Injury"],
  ["illness", "Illness / exposure"],
  ["near_miss", "Near miss"],
  ["property_damage", "Property damage"],
  ["complaint", "Complaint (safety or conduct)"],
];
