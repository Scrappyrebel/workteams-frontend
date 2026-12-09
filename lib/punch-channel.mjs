export const MOBILE_APP_CHANNEL = "mobile_app";
export const DESKTOP_WEB_CHANNEL = "desktop_web";

export function normalizePunchChannel(value) {
  return value === DESKTOP_WEB_CHANNEL ? DESKTOP_WEB_CHANNEL : MOBILE_APP_CHANNEL;
}

export function locationAllowsPunchChannel(location, requested) {
  return normalizePunchChannel(location?.employee_clock_mode) === normalizePunchChannel(requested);
}

export function proofRequiredForPunchChannel(channel) {
  return normalizePunchChannel(channel) !== DESKTOP_WEB_CHANNEL;
}
