// Built-in starter forms for the Documents & Forms library (D-WT-58).
//
// These are the paper forms WorkTeams' work already implies — the same
// jobs the app's Walkthroughs, Inspections, Emergency and Supplies
// sections do on screen, in a fillable/printable form for the truck,
// the site office, or a customer who wants paper. They are part of the
// app itself: no database row, no upload, available to every company
// the day the section ships. A filled form can be printed or saved as
// a PDF from the browser and then uploaded back into the library.
//
// Field types: text, textarea, number, date, select (with options),
// checkbox. Keep every starter self-contained on this list — the form
// page renders any entry from these definitions alone.

export const STARTER_FORMS = [
  {
    key: "incident-report",
    title: "Incident Report",
    category: "safety",
    description:
      "Record an injury, near miss, property damage, or safety concern at a job site. Fill it in the same day it happens.",
    fields: [
      { name: "date", label: "Date of incident", type: "date" },
      { name: "time", label: "Time of incident", type: "text" },
      { name: "location", label: "Location / site", type: "text" },
      { name: "reported_by", label: "Reported by", type: "text" },
      { name: "people_involved", label: "People involved", type: "textarea" },
      {
        name: "kind",
        label: "Type of incident",
        type: "select",
        options: ["Injury", "Near miss", "Property damage", "Chemical spill or exposure", "Vehicle", "Other"],
      },
      { name: "what_happened", label: "What happened", type: "textarea" },
      { name: "injuries", label: "Injuries or damage", type: "textarea" },
      { name: "first_aid", label: "First aid or treatment given", type: "textarea" },
      { name: "witnesses", label: "Witnesses (names and phone numbers)", type: "textarea" },
      { name: "follow_up", label: "Follow-up needed", type: "textarea" },
      { name: "manager_notified", label: "Manager notified", type: "checkbox" },
    ],
  },
  {
    key: "supply-request",
    title: "Supply Request",
    category: "operations",
    description:
      "Ask for cleaning supplies, chemicals, paper goods, or equipment for a site. Matches the Supplies section's items.",
    fields: [
      { name: "requested_by", label: "Requested by", type: "text" },
      { name: "location", label: "Location / site", type: "text" },
      { name: "date_needed", label: "Date needed by", type: "date" },
      { name: "items", label: "Items and quantities", type: "textarea" },
      {
        name: "urgency",
        label: "Urgency",
        type: "select",
        // Wendy's three levels (walkthrough 2026-11-19, #33) — the
        // same levels the Inventory page's Restock requests use.
        options: [
          "Urgent — OUT of it, need it ASAP (someone brings it that evening)",
          "Running low — needed within the next couple of days",
          "Low — at least a week of runway left",
        ],
      },
      { name: "notes", label: "Notes (brand, size, or safety requirements)", type: "textarea" },
    ],
  },
  {
    key: "walkthrough-form",
    title: "Walkthrough Form",
    category: "customers",
    description:
      "Paper walkthrough for a prospective customer's site — the same information the Walkthroughs section captures on screen.",
    fields: [
      { name: "customer", label: "Customer / business name", type: "text" },
      { name: "contact", label: "Contact name and phone", type: "text" },
      { name: "address", label: "Site address", type: "text" },
      { name: "date", label: "Walkthrough date", type: "date" },
      { name: "square_feet", label: "Approximate square feet", type: "number" },
      { name: "areas", label: "Areas to clean (offices, restrooms, floors, glass)", type: "textarea" },
      { name: "frequency", label: "Service frequency requested", type: "text" },
      { name: "access", label: "Access, keys, and alarm notes (no codes on paper)", type: "textarea" },
      { name: "special", label: "Special conditions or exclusions", type: "textarea" },
      { name: "walked_by", label: "Walked by", type: "text" },
    ],
  },
  {
    key: "inspection-form",
    title: "Inspection Form",
    category: "inspections",
    description:
      "Paper quality inspection for a cleaned site — mirrors the Inspections section for sites checked without a device.",
    fields: [
      { name: "location", label: "Location / site", type: "text" },
      { name: "date", label: "Inspection date", type: "date" },
      { name: "inspector", label: "Inspector", type: "text" },
      { name: "restrooms", label: "Restrooms — rating and notes", type: "textarea" },
      { name: "floors", label: "Floors — rating and notes", type: "textarea" },
      { name: "trash", label: "Trash and recycling — rating and notes", type: "textarea" },
      { name: "glass", label: "Glass and touchpoints — rating and notes", type: "textarea" },
      { name: "supplies", label: "Supplies stocked — rating and notes", type: "textarea" },
      { name: "corrections", label: "Corrections needed and by when", type: "textarea" },
      { name: "overall", label: "Overall result", type: "select", options: ["Pass", "Pass with corrections", "Fail — re-clean required"] },
    ],
  },
  // Everyday forms (Wendy, walkthrough 2026-11-19, #18): the basic
  // paperwork a cleaning company reaches for week in, week out — not
  // just incident reports. Same self-contained shape as the originals.
  {
    key: "time-off-request",
    title: "Time Off Request",
    category: "operations",
    description:
      "Ask for days off. Fill it in as early as you can — time off is approved in the order requests come in, and your manager answers on this form.",
    fields: [
      { name: "requested_by", label: "Your name", type: "text" },
      { name: "date_from", label: "First day off", type: "date" },
      { name: "date_to", label: "Last day off", type: "date" },
      { name: "reason", label: "Reason (optional)", type: "textarea" },
      { name: "covering", label: "Who could cover your shifts, if you know", type: "textarea" },
      { name: "manager_decision", label: "Manager decision", type: "select", options: ["Approved", "Denied", "Pending"] },
      { name: "manager_notes", label: "Manager notes", type: "textarea" },
    ],
  },
  {
    key: "end-of-shift-report",
    title: "End-of-Shift Report",
    category: "operations",
    description:
      "The paper twin of the shift book: what got cleaned, what you found, and what the next person needs to know, left at the end of a shift.",
    fields: [
      { name: "date", label: "Date", type: "date" },
      { name: "location", label: "Location / site", type: "text" },
      { name: "cleaned_by", label: "Cleaned by", type: "text" },
      { name: "areas_completed", label: "Areas completed", type: "textarea" },
      { name: "issues", label: "Issues found (damage, leaks, anything broken or unusual)", type: "textarea" },
      { name: "supplies", label: "Supplies used or running low", type: "textarea" },
      { name: "notes_next", label: "Notes for the next person", type: "textarea" },
      { name: "secured", label: "Building locked and alarm set when I left", type: "checkbox" },
    ],
  },
  {
    key: "key-sign-out-log",
    title: "Key Sign-Out Log",
    category: "operations",
    description:
      "Track site keys and fobs: who took them, when, and when they came back. One line per key, every time it changes hands.",
    fields: [
      { name: "location", label: "Location / site", type: "text" },
      { name: "key_description", label: "Key or fob (label or number on it)", type: "text" },
      { name: "taken_by", label: "Taken by", type: "text" },
      { name: "date_out", label: "Date taken", type: "date" },
      { name: "date_back", label: "Date returned", type: "date" },
      { name: "returned", label: "Returned and checked back in", type: "checkbox" },
      { name: "notes", label: "Notes (never write alarm or door codes here)", type: "textarea" },
    ],
  },
  {
    key: "customer-feedback",
    title: "Customer Feedback",
    category: "customers",
    description:
      "Hand to a customer or fill in from a call: how the cleaning went and what to do better. Anything marked for follow-up goes to a manager the same day.",
    fields: [
      { name: "customer", label: "Customer / business name", type: "text" },
      { name: "location", label: "Location / site", type: "text" },
      { name: "date", label: "Date", type: "date" },
      { name: "rating", label: "Overall, how did we do?", type: "select", options: ["Excellent", "Good", "Fair", "Poor"] },
      { name: "went_well", label: "What went well", type: "textarea" },
      { name: "improve", label: "What should we do better", type: "textarea" },
      { name: "follow_up", label: "Please follow up with me", type: "checkbox" },
      { name: "contact", label: "Best phone or email for the follow-up", type: "text" },
    ],
  },
  {
    key: "new-customer-information",
    title: "New Customer Information",
    category: "customers",
    description:
      "Set up a new cleaning customer: who they are, where the work is, and how the service runs. Access details only — never write alarm or door codes on this form.",
    fields: [
      { name: "customer", label: "Customer / business name", type: "text" },
      { name: "contact", label: "Main contact (name, phone, email)", type: "textarea" },
      { name: "billing", label: "Billing contact and address, if different", type: "textarea" },
      { name: "address", label: "Service address", type: "text" },
      { name: "frequency", label: "Service frequency and days", type: "text" },
      { name: "start_date", label: "First service date", type: "date" },
      { name: "access", label: "How the crew gets in (keys held, where to park, where supplies are kept — no codes)", type: "textarea" },
      { name: "special", label: "Special instructions or areas to skip", type: "textarea" },
    ],
  },
  {
    "key": "janitorial-room-scope",
    "title": "Janitorial Room Scope",
    "category": "customers",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site_and_room",
        "label": "Site and room",
        "type": "text"
      },
      {
        "name": "surface_types_and_measured_area",
        "label": "Surface types and measured area",
        "type": "textarea"
      },
      {
        "name": "tasks_by_daily_weekly_monthly_and_periodic_frequency",
        "label": "Tasks by daily, weekly, monthly and periodic frequency",
        "type": "textarea"
      },
      {
        "name": "excluded_items_and_do_not_touch_instructions",
        "label": "Excluded items and do-not-touch instructions",
        "type": "textarea"
      },
      {
        "name": "access_and_service_window_without_entry_codes",
        "label": "Access and service window without entry codes",
        "type": "textarea"
      },
      {
        "name": "client_supplies_versus_crew_supplies",
        "label": "Client supplies versus crew supplies",
        "type": "textarea"
      },
      {
        "name": "inspection_standard_and_reviewer",
        "label": "Inspection standard and reviewer",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "cleaning-supply-replenishment",
    "title": "Cleaning Supply Replenishment",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site_and_storage_area",
        "label": "Site and storage area",
        "type": "text"
      },
      {
        "name": "item_specification_and_unit",
        "label": "Item, specification and unit",
        "type": "textarea"
      },
      {
        "name": "usable_quantity_and_target_level",
        "label": "Usable quantity and target level",
        "type": "textarea"
      },
      {
        "name": "pack_size_and_packs_needed",
        "label": "Pack size and packs needed",
        "type": "textarea"
      },
      {
        "name": "who_supplies_and_approves",
        "label": "Who supplies and approves",
        "type": "textarea"
      },
      {
        "name": "delivery_date_and_receipt_check",
        "label": "Delivery date and receipt check",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "periodic-detail-plan",
    "title": "Periodic Detail Plan",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site_and_zone",
        "label": "Site and zone",
        "type": "text"
      },
      {
        "name": "task_and_surface_restrictions",
        "label": "Task and surface restrictions",
        "type": "textarea"
      },
      {
        "name": "approved_equipment_and_products",
        "label": "Approved equipment and products",
        "type": "textarea"
      },
      {
        "name": "frequency_and_last_service_date",
        "label": "Frequency and last service date",
        "type": "textarea"
      },
      {
        "name": "next_due_date_and_responsible_person",
        "label": "Next due date and responsible person",
        "type": "textarea"
      },
      {
        "name": "completion_notes_and_inspection_result",
        "label": "Completion notes and inspection result",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "customer-service-resolution",
    "title": "Customer Service Resolution",
    "category": "customers",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "customer_and_case_reference",
        "label": "Customer and case reference",
        "type": "text"
      },
      {
        "name": "date_received_and_preferred_contact_method",
        "label": "Date received and preferred contact method",
        "type": "textarea"
      },
      {
        "name": "reported_concern_and_requested_outcome",
        "label": "Reported concern and requested outcome",
        "type": "textarea"
      },
      {
        "name": "immediate_response",
        "label": "Immediate response",
        "type": "textarea"
      },
      {
        "name": "action_owner_and_deadline",
        "label": "Action owner and deadline",
        "type": "textarea"
      },
      {
        "name": "customer_follow_up_and_confirmation",
        "label": "Customer follow-up and confirmation",
        "type": "textarea"
      },
      {
        "name": "closure_or_escalation_reason",
        "label": "Closure or escalation reason",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "service-agreement-review",
    "title": "Service Agreement Review",
    "category": "customers",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "agreement_reference_and_version",
        "label": "Agreement reference and version",
        "type": "text"
      },
      {
        "name": "scope_frequency_and_exclusions",
        "label": "Scope, frequency and exclusions",
        "type": "textarea"
      },
      {
        "name": "customer_and_provider_responsibilities",
        "label": "Customer and provider responsibilities",
        "type": "textarea"
      },
      {
        "name": "pricing_reference_and_payment_terms_to_verify",
        "label": "Pricing reference and payment terms to verify",
        "type": "textarea"
      },
      {
        "name": "start_end_renewal_and_notice_dates",
        "label": "Start, end, renewal and notice dates",
        "type": "textarea"
      },
      {
        "name": "outstanding_changes_and_reviewer",
        "label": "Outstanding changes and reviewer",
        "type": "textarea"
      },
      {
        "name": "approved_copy_location_and_delivery_status",
        "label": "Approved copy location and delivery status",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "service-change-request",
    "title": "Service Change Request",
    "category": "customers",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "account_and_agreement_reference",
        "label": "Account and agreement reference",
        "type": "text"
      },
      {
        "name": "current_scope",
        "label": "Current scope",
        "type": "textarea"
      },
      {
        "name": "requested_additions_or_removals",
        "label": "Requested additions or removals",
        "type": "textarea"
      },
      {
        "name": "proposed_effective_date",
        "label": "Proposed effective date",
        "type": "textarea"
      },
      {
        "name": "labor_materials_and_price_impact",
        "label": "Labor, materials and price impact",
        "type": "textarea"
      },
      {
        "name": "approval_needed_and_decision_reference",
        "label": "Approval needed and decision reference",
        "type": "textarea"
      },
      {
        "name": "customer_notification_and_team_handoff",
        "label": "Customer notification and team handoff",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "contract-renewal-review",
    "title": "Contract Renewal Review",
    "category": "customers",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "account_and_agreement_reference",
        "label": "Account and agreement reference",
        "type": "text"
      },
      {
        "name": "expiration_and_notice_deadline",
        "label": "Expiration and notice deadline",
        "type": "textarea"
      },
      {
        "name": "service_history_and_unresolved_concerns",
        "label": "Service history and unresolved concerns",
        "type": "textarea"
      },
      {
        "name": "proposed_scope_and_pricing_review",
        "label": "Proposed scope and pricing review",
        "type": "textarea"
      },
      {
        "name": "decision_owner_and_next_contact_date",
        "label": "Decision owner and next contact date",
        "type": "textarea"
      },
      {
        "name": "renewal_decision_and_signed_copy_reference",
        "label": "Renewal decision and signed copy reference",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "employee-onboarding-checklist",
    "title": "Employee Onboarding Checklist",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "employee_reference_and_role",
        "label": "Employee reference and role",
        "type": "text"
      },
      {
        "name": "supervisor_and_start_date",
        "label": "Supervisor and start date",
        "type": "textarea"
      },
      {
        "name": "required_forms_and_policy_acknowledgments_outstanding",
        "label": "Required forms and policy acknowledgments outstanding",
        "type": "textarea"
      },
      {
        "name": "orientation_and_role_training",
        "label": "Orientation and role training",
        "type": "textarea"
      },
      {
        "name": "equipment_issued_and_return_expectations",
        "label": "Equipment issued and return expectations",
        "type": "textarea"
      },
      {
        "name": "outstanding_items_owner_and_deadline",
        "label": "Outstanding items, owner and deadline",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "training-and-credential-review",
    "title": "Training and Credential Review",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "worker_reference_and_role",
        "label": "Worker reference and role",
        "type": "text"
      },
      {
        "name": "training_or_credential_required",
        "label": "Training or credential required",
        "type": "textarea"
      },
      {
        "name": "verification_status_and_reviewer",
        "label": "Verification status and reviewer",
        "type": "textarea"
      },
      {
        "name": "completion_expiration_and_renewal_dates",
        "label": "Completion, expiration and renewal dates",
        "type": "textarea"
      },
      {
        "name": "restrictions_pending_review",
        "label": "Restrictions pending review",
        "type": "textarea"
      },
      {
        "name": "follow_up_owner_and_deadline",
        "label": "Follow-up owner and deadline",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "equipment-issue-and-return",
    "title": "Equipment Issue and Return",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "worker_reference_and_site",
        "label": "Worker reference and site",
        "type": "text"
      },
      {
        "name": "item_asset_tag_and_quantity",
        "label": "Item, asset tag and quantity",
        "type": "textarea"
      },
      {
        "name": "condition_at_issue",
        "label": "Condition at issue",
        "type": "textarea"
      },
      {
        "name": "issued_by_and_date",
        "label": "Issued by and date",
        "type": "textarea"
      },
      {
        "name": "expected_return_date",
        "label": "Expected return date",
        "type": "textarea"
      },
      {
        "name": "return_condition_missing_items_and_follow_up",
        "label": "Return condition, missing items and follow-up",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "staffing-client-intake",
    "title": "Staffing Client Intake",
    "category": "customers",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "client_and_location",
        "label": "Client and location",
        "type": "text"
      },
      {
        "name": "requested_role_and_headcount",
        "label": "Requested role and headcount",
        "type": "textarea"
      },
      {
        "name": "dates_hours_and_reporting_contact",
        "label": "Dates, hours and reporting contact",
        "type": "textarea"
      },
      {
        "name": "duties_and_excluded_tasks",
        "label": "Duties and excluded tasks",
        "type": "textarea"
      },
      {
        "name": "required_skills_and_credentials",
        "label": "Required skills and credentials",
        "type": "textarea"
      },
      {
        "name": "site_orientation_equipment_and_protective_gear_responsibilities",
        "label": "Site orientation, equipment and protective gear responsibilities",
        "type": "textarea"
      },
      {
        "name": "rate_approval_reference_and_next_action",
        "label": "Rate approval reference and next action",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "assignment-readiness",
    "title": "Assignment Readiness",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "request_and_worker_references",
        "label": "Request and worker references",
        "type": "text"
      },
      {
        "name": "role_and_reporting_location",
        "label": "Role and reporting location",
        "type": "textarea"
      },
      {
        "name": "required_skills_checked_by",
        "label": "Required skills checked by",
        "type": "textarea"
      },
      {
        "name": "orientation_and_protective_equipment_status",
        "label": "Orientation and protective equipment status",
        "type": "textarea"
      },
      {
        "name": "offer_response_and_client_confirmation",
        "label": "Offer response and client confirmation",
        "type": "textarea"
      },
      {
        "name": "outstanding_restrictions_and_escalation_contact",
        "label": "Outstanding restrictions and escalation contact",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "replacement-handoff",
    "title": "Replacement Handoff",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "assignment_reference_and_site",
        "label": "Assignment reference and site",
        "type": "text"
      },
      {
        "name": "coverage_gap_and_number_needed",
        "label": "Coverage gap and number needed",
        "type": "textarea"
      },
      {
        "name": "role_requirements",
        "label": "Role requirements",
        "type": "textarea"
      },
      {
        "name": "replacement_contacts_and_response_status",
        "label": "Replacement contacts and response status",
        "type": "textarea"
      },
      {
        "name": "confirmed_coverage_and_remaining_gap",
        "label": "Confirmed coverage and remaining gap",
        "type": "textarea"
      },
      {
        "name": "client_notification_and_follow_up_owner",
        "label": "Client notification and follow-up owner",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "assignment-closeout",
    "title": "Assignment Closeout",
    "category": "operations",
    "description": "Working record only. Use references instead of sensitive details. Keep completed copies in authorized storage. This form does not sign agreements, approve work or update app records.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "assignment_and_client_references",
        "label": "Assignment and client references",
        "type": "text"
      },
      {
        "name": "work_completed_and_exceptions",
        "label": "Work completed and exceptions",
        "type": "textarea"
      },
      {
        "name": "client_feedback_and_open_concerns",
        "label": "Client feedback and open concerns",
        "type": "textarea"
      },
      {
        "name": "equipment_and_access_items_returned",
        "label": "Equipment and access items returned",
        "type": "textarea"
      },
      {
        "name": "outstanding_paperwork_and_billing_review_reference",
        "label": "Outstanding paperwork and billing review reference",
        "type": "textarea"
      },
      {
        "name": "next_action_and_owner",
        "label": "Next action and owner",
        "type": "textarea"
      }
    ]
  },
  // Janitorial department worksheets (December 8): additive, draft-only.
  {
    "key": "physical-stock-count",
    "title": "Physical Stock Count",
    "category": "operations",
    "description": "Reconcile a counted quantity against the inventory register without changing the inventory balance. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "storage_area",
        "label": "Storage location",
        "type": "text"
      },
      {
        "name": "reviewer",
        "label": "Prepared by / reviewer",
        "type": "text"
      },
      {
        "name": "item_reference",
        "label": "Item / SKU / unit",
        "type": "text"
      },
      {
        "name": "expected",
        "label": "Recorded quantity and date",
        "type": "text"
      },
      {
        "name": "counted",
        "label": "Counted usable quantity",
        "type": "text"
      },
      {
        "name": "damaged",
        "label": "Damaged, held or unusable quantity",
        "type": "text"
      },
      {
        "name": "difference",
        "label": "Difference and explanation",
        "type": "textarea"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "supply-receiving-discrepancy",
    "title": "Supply Receiving & Discrepancy",
    "category": "operations",
    "description": "Record incoming quantities and differences from an order; use the inventory workflow for actual receipts. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "order_reference",
        "label": "Purchase order / delivery reference",
        "type": "text"
      },
      {
        "name": "vendor",
        "label": "Supplier",
        "type": "text"
      },
      {
        "name": "expected",
        "label": "Expected item, pack size and quantity",
        "type": "textarea"
      },
      {
        "name": "received",
        "label": "Received usable quantity and unit",
        "type": "textarea"
      },
      {
        "name": "problem",
        "label": "Shortage, damage, substitution or mismatch",
        "type": "textarea"
      },
      {
        "name": "hold",
        "label": "Held items / location without sensitive access information",
        "type": "textarea"
      },
      {
        "name": "contact",
        "label": "Supplier contact and response reference",
        "type": "text"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "equipment-pre-use-observation",
    "title": "Equipment Pre-Use Observation",
    "category": "safety",
    "description": "Record condition observed against the equipment’s approved instructions and site requirements; route concerns for review before use. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "reviewer",
        "label": "Prepared by / reviewer",
        "type": "text"
      },
      {
        "name": "asset",
        "label": "Equipment type and asset tag",
        "type": "text"
      },
      {
        "name": "instructions",
        "label": "Approved equipment instructions / checklist reference",
        "type": "text"
      },
      {
        "name": "condition",
        "label": "Observed condition, parts, accessories and existing damage",
        "type": "textarea"
      },
      {
        "name": "concerns",
        "label": "Concerns or missing items",
        "type": "textarea"
      },
      {
        "name": "disposition",
        "label": "Record disposition",
        "type": "select",
        "options": [
          "Observation recorded",
          "Hold for supervisor review",
          "Maintenance requested",
          "Reviewed per site procedure"
        ]
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "equipment-maintenance-request",
    "title": "Equipment Maintenance Request",
    "category": "operations",
    "description": "Document equipment faults, service history and handoff to the person responsible for repair. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "asset",
        "label": "Equipment type and asset tag",
        "type": "text"
      },
      {
        "name": "issue",
        "label": "Observed fault or problem",
        "type": "textarea"
      },
      {
        "name": "last_used",
        "label": "Date last used / last known service",
        "type": "text"
      },
      {
        "name": "availability",
        "label": "Current availability",
        "type": "select",
        "options": [
          "Awaiting review",
          "Held from use",
          "Repair scheduled",
          "Returned after authorized review"
        ]
      },
      {
        "name": "service",
        "label": "Maintenance provider / work order reference",
        "type": "text"
      },
      {
        "name": "resolution",
        "label": "Service findings and follow-up reference",
        "type": "textarea"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "chemical-storage-inventory",
    "title": "Chemical Storage Inventory Review",
    "category": "safety",
    "description": "Record existing product labels, document references, quantities and storage observations without specifying mixing or handling instructions. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "storage",
        "label": "Storage area",
        "type": "text"
      },
      {
        "name": "reviewer",
        "label": "Prepared by / reviewer",
        "type": "text"
      },
      {
        "name": "product",
        "label": "Product name as labeled",
        "type": "text"
      },
      {
        "name": "quantity",
        "label": "Container size and quantity",
        "type": "text"
      },
      {
        "name": "label",
        "label": "Label and safety data sheet reference / availability",
        "type": "textarea"
      },
      {
        "name": "condition",
        "label": "Container condition / storage observation",
        "type": "textarea"
      },
      {
        "name": "restriction",
        "label": "Site or manufacturer restrictions to review",
        "type": "textarea"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "hazard-observation",
    "title": "Site Hazard Observation & Follow-Up",
    "category": "safety",
    "description": "Record a potential hazard separately from an incident report, with an escalation and review reference. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "reviewer",
        "label": "Prepared by / reviewer",
        "type": "text"
      },
      {
        "name": "area",
        "label": "Exact area or equipment reference",
        "type": "text"
      },
      {
        "name": "observation",
        "label": "Observed condition and people or activities potentially affected",
        "type": "textarea"
      },
      {
        "name": "reported",
        "label": "Reported to / date",
        "type": "text"
      },
      {
        "name": "temporary_action",
        "label": "Immediate action already taken, if any",
        "type": "textarea"
      },
      {
        "name": "followup",
        "label": "Assigned follow-up and review reference",
        "type": "textarea"
      },
      {
        "name": "status",
        "label": "Review status",
        "type": "select",
        "options": [
          "Open",
          "Escalated",
          "Awaiting review",
          "Follow-up recorded"
        ]
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "restroom-detail-check",
    "title": "Restroom Detail Inspection Worksheet",
    "category": "inspections",
    "description": "Use alongside the site-specific scope to record observations by fixture and surface, with exceptions and corrective follow-up. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "reviewer",
        "label": "Prepared by / reviewer",
        "type": "text"
      },
      {
        "name": "scope",
        "label": "Site scope / inspection standard reference",
        "type": "text"
      },
      {
        "name": "fixtures",
        "label": "Toilets, urinals, sinks and counters — observations",
        "type": "textarea"
      },
      {
        "name": "surfaces",
        "label": "Mirrors, partitions, doors and touchpoints — observations",
        "type": "textarea"
      },
      {
        "name": "floor",
        "label": "Floors, corners and accessible waste areas — observations",
        "type": "textarea"
      },
      {
        "name": "supplies",
        "label": "Paper, soap and liner stock — observations",
        "type": "textarea"
      },
      {
        "name": "exceptions",
        "label": "Excluded or inaccessible areas and reason",
        "type": "textarea"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "floor-condition-survey",
    "title": "Floor & Surface Condition Survey",
    "category": "inspections",
    "description": "Capture floor type, existing wear and service restrictions before deciding on a site-approved cleaning method. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "reviewer",
        "label": "Prepared by / reviewer",
        "type": "text"
      },
      {
        "name": "floor",
        "label": "Floor or surface designation / area",
        "type": "text"
      },
      {
        "name": "finish",
        "label": "Known surface type, finish and approved method reference",
        "type": "textarea"
      },
      {
        "name": "condition",
        "label": "Existing marks, staining, wear or damage",
        "type": "textarea"
      },
      {
        "name": "restrictions",
        "label": "Client restrictions, access limits or unknown conditions",
        "type": "textarea"
      },
      {
        "name": "equipment",
        "label": "Approved equipment, attachments and materials to verify",
        "type": "textarea"
      },
      {
        "name": "photo_reference",
        "label": "Authorized condition-record reference (no attachments here)",
        "type": "text"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "quality-corrective-followup",
    "title": "Quality Corrective Action Follow-Up",
    "category": "inspections",
    "description": "Track an inspection finding through corrective work and subsequent review without changing its status in the app. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "finding_reference",
        "label": "Inspection / issue reference",
        "type": "text"
      },
      {
        "name": "finding",
        "label": "Original finding and expected condition",
        "type": "textarea"
      },
      {
        "name": "assigned",
        "label": "Responsible person and target date",
        "type": "text"
      },
      {
        "name": "action",
        "label": "Corrective action reported",
        "type": "textarea"
      },
      {
        "name": "recheck",
        "label": "Recheck date, reviewer and observation",
        "type": "textarea"
      },
      {
        "name": "outcome",
        "label": "Follow-up result",
        "type": "select",
        "options": [
          "Open",
          "Awaiting recheck",
          "Meets stated standard on recheck",
          "Further work needed",
          "Escalated"
        ]
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "inspection-calibration",
    "title": "Supervisor Inspection Calibration",
    "category": "inspections",
    "description": "Compare two reviewers’ observations against the same written site standard to make scoring more consistent. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "standard",
        "label": "Site standard / checklist version",
        "type": "text"
      },
      {
        "name": "area",
        "label": "Area and task reviewed",
        "type": "text"
      },
      {
        "name": "first",
        "label": "First reviewer observation and rating",
        "type": "textarea"
      },
      {
        "name": "second",
        "label": "Second reviewer observation and rating",
        "type": "textarea"
      },
      {
        "name": "difference",
        "label": "Difference and applicable standard",
        "type": "textarea"
      },
      {
        "name": "agreed",
        "label": "Agreed interpretation or unresolved disagreement",
        "type": "textarea"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "training-practice-observation",
    "title": "Training Practice Observation",
    "category": "training",
    "description": "Document practice coaching separately from formal enrollment, exam, or certification decisions. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "course",
        "label": "Course / lesson / practice reference",
        "type": "text"
      },
      {
        "name": "learner",
        "label": "Learner reference",
        "type": "text"
      },
      {
        "name": "trainer",
        "label": "Coach or supervisor",
        "type": "text"
      },
      {
        "name": "exercise",
        "label": "Practice task and expected outcome",
        "type": "textarea"
      },
      {
        "name": "observed",
        "label": "Observed steps and questions",
        "type": "textarea"
      },
      {
        "name": "coaching",
        "label": "Coaching given and next practice goal",
        "type": "textarea"
      },
      {
        "name": "followup",
        "label": "Follow-up date and training record reference",
        "type": "text"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "janitorial-site-launch-readiness",
    "title": "Janitorial Site Launch Readiness",
    "category": "operations",
    "description": "Review the practical setup for a new janitorial site without activating a schedule, recording a credential, or approving a contract. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "agreement",
        "label": "Approved scope / agreement reference",
        "type": "text"
      },
      {
        "name": "contact",
        "label": "Site contact / supervisor reference",
        "type": "text"
      },
      {
        "name": "access",
        "label": "Access readiness and authorized key reference — no codes",
        "type": "textarea"
      },
      {
        "name": "supplies",
        "label": "Site supplies, storage and equipment checklist",
        "type": "textarea"
      },
      {
        "name": "orientation",
        "label": "Crew orientation and applicable training reference",
        "type": "textarea"
      },
      {
        "name": "quality",
        "label": "Inspection standard and escalation procedure reference",
        "type": "textarea"
      },
      {
        "name": "gaps",
        "label": "Outstanding setup items and responsible person",
        "type": "textarea"
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
  {
    "key": "lost-access-item-report",
    "title": "Missing Access Item Report",
    "category": "operations",
    "description": "Record a missing key, fob or access item and handoff to management; never enter alarm codes or passwords. Working worksheet only; keep the completed copy in authorized storage. It does not update app records or certify completion.",
    "fields": [
      {
        "name": "review_date",
        "label": "Review date",
        "type": "date"
      },
      {
        "name": "site",
        "label": "Site / service area",
        "type": "text"
      },
      {
        "name": "item",
        "label": "Item label / inventory reference",
        "type": "text"
      },
      {
        "name": "last_known",
        "label": "Last known location, date and time",
        "type": "text"
      },
      {
        "name": "reported_by",
        "label": "Reported by",
        "type": "text"
      },
      {
        "name": "notification",
        "label": "Manager / authorized site contact notified and time",
        "type": "text"
      },
      {
        "name": "actions",
        "label": "Actions taken and authorized case reference",
        "type": "textarea"
      },
      {
        "name": "status",
        "label": "Follow-up status",
        "type": "select",
        "options": [
          "Reported",
          "Awaiting authorized response",
          "Recovered",
          "Replacement / escalation pending"
        ]
      },
      {
        "name": "next_action",
        "label": "Next action, owner and due date",
        "type": "textarea"
      }
    ]
  },
];

export function starterFormByKey(key) {
  return STARTER_FORMS.find((f) => f.key === key) || null;
}
