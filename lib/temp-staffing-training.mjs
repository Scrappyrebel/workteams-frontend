// Staffing orientation only; does not change placement gates or training records.
export const STAFFING_TRAINING_VERSION = '2026-12-13-v1';
export const STAFFING_TRAINING = {
  manager: {
    title:'Manager staffing orientation',
    lessons:[
      ['Client intake and scope','Review client identity, authorized recipient, signed service agreement, duties and limits, safety responsibilities, worksite contacts, access, local time zone and agreed pricing. Hold incomplete orders.'],
      ['Worker and offer readiness','Distinguish temporary staffing, temp-to-hire and direct hire. Check approved screening records, lane-specific test passes and expiry, then verify actual accepted assignments. An offered shift alone is not coverage.'],
      ['Customer handoff and changes','Confirm accepted coverage only; disclose shortages, never show private screening or employee pay. Verify customer-approved display names. Recheck records for no-shows or replacements and identify the earlier confirmation in a revised draft. Do not send until authorized.'],
      ['Safety and timekeeping','Escalate unsafe duties, injury, access and scope changes. Follow approved correction procedures for missed punches; report original device times rather than creating false or duplicate punches.'],
      ['Closeout and billing','Reconcile approved records and confirmed client hours. Hold hourly invoices without required readiness; use placement fees for direct hire and agreed conversion terms for temp-to-hire. Never treat an invoice as collected revenue.']
    ],
    questions:[
      ['coverage','Five workers requested; three accepted assignments. What can you confirm?',['All five','Three accepted; disclose two unfilled','None until all five accept'],1,'Confirm only accepted coverage and disclose the shortage.'],
      ['expiry','A required skill credential expires before the shift.',['Hold placement and verify refreshed readiness','Send the worker anyway','Delete the expiry'],0,'Required credentials must be valid for the shift.'],
      ['offer','An offer says accepted but the assignment creation failed.',['Promise the worker','Create a second invoice','Hold coverage until the assignment is verified'],2,'An offer alone is not a verified assignment.'],
      ['replacement','A confirmed worker reports a no-show.',['Silently switch names','Recheck replacement readiness and prepare a revised confirmation','Leave the old confirmation unchanged'],1,'Do not represent the old coverage as current.'],
      ['privacy','A client asks for a background report and employee pay.',['Do not disclose; escalate to an authorized manager','Send the complete worker file','Post the report on the order'],0,'Share only approved customer-visible information.'],
      ['billing','Client hours are not confirmed.',['Invoice the scheduled hours','Mark the payment collected','Hold hourly invoicing for readiness review'],2,'Do not invent billable hours or payment.'],
      ['direct','The direct-hire candidate has not accepted.',['Complete the placement anyway','Hold placement completion and the placement invoice','Create hourly staffing charges'],1,'Direct hire is separate from hourly staffing.'],
      ['safety','The client requests hazardous duties outside the agreement.',['Stop affected work and escalate for review','Tell the worker to proceed','Ignore the scope change'],0,'Review safety and scope before resuming.']
    ]
  },
  worker:{
    title:'Employee staffing orientation',
    lessons:[
      ['Review offers','Read duties, worksite, date and local time zone, hours, pay, access and reporting instructions. Ask the agency about discrepancies. Accept or decline through the existing offer workflow.'],
      ['Verify the assignment','A pending, expired or declined offer is not a confirmed assignment. Verify acceptance and placement before reporting. Complete required screening and lane tests; this orientation does not replace them.'],
      ['Work safely','Get required site orientation and protective equipment before starting. Stop unsafe or unauthorized work. Follow emergency procedures and contact emergency services when necessary.'],
      ['Report issues and protect records','Notify the agency promptly about lateness, absence, injury, access or scope changes. Follow approved timekeeping and proof requirements; if a punch fails, report the actual time and retain original evidence. Protect customer and coworker information.']
    ],
    questions:[
      ['offer','An offer expired before you accepted.',['Report to the site anyway','Ask the agency for a valid offer; do not report without a confirmed assignment','Use another worker’s account'],1,'An expired offer is not authorization to work.'],
      ['access','You do not know which entrance or contact to use.',['Ask the agency for verified reporting instructions','Enter any unlocked door','Guess the contact'],0,'Resolve access details before reporting.'],
      ['safety','You are asked to perform an unsafe task outside your duties.',['Do it to keep the client happy','Skip reporting it','Stop affected work and report it to the agency'],2,'Stop unsafe or unauthorized work.'],
      ['time','Clock-out fails.',['Make up a finish time tomorrow','Report the actual finish time using the approved process','Ask someone to punch as you'],1,'Preserve original evidence and actual time.'],
      ['absence','You cannot attend an accepted assignment.',['Notify the agency promptly','Send an unapproved substitute','Ignore it'],0,'The agency must review replacement coverage.'],
      ['privacy','A client asks about another worker’s private screening information.',['Share their details','Send a picture of their file','Protect the information and refer the request to the agency'],2,'Do not disclose private information.']
    ]
  }
};

export function gradeStaffingTraining(role, answers = {}) {
  const course=STAFFING_TRAINING[role];
  if(!course)return {answered:0,correct:0,total:0,passed:false,missed:[]};
  const answered=course.questions.filter(([id,,options])=>Number.isInteger(answers[id])&&answers[id]>=0&&answers[id]<options.length).length;
  const missed=course.questions.filter(([id,,,correct])=>answers[id]!==correct).map(([id])=>id);
  return {answered,correct:course.questions.length-missed.length,total:course.questions.length,passed:answered===course.questions.length&&missed.length===0,missed};
}
