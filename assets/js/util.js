/* Small shared helpers: the element lookup, the view's size and field of view, angle and
   number formatting, CSV cells, and saving or reading a file. Nothing here keeps state. */

// The element with this id, or null.
export const $ = id => document.getElementById(id);
// The view canvas in pixels, and its horizontal field of view in degrees (the virtual room's
// camera, also assumed for the coverage figures of camera and video).
export const VW = 320, VH = 240, FOV = 66;
// An angle in degrees, wrapped to 0 up to 360.
export const wrap360 = a => ((a % 360) + 360) % 360;
// A rounded figure as text without a minus sign on zero ("-0" or "-0.00" become "0", "0.00").
export const noNegZero = s => /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
/* One CSV cell: quoted when it holds a comma, quote or line break. Text that a spreadsheet
   would run as a formula (starting =, +, -, @ and not a number) gets a leading apostrophe. */
export function csvCell(v) {
  let t = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t) && !/^[-+]?\d/.test(t)) t = "'" + t;
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
// The signed angle from yaw to az, in degrees from -180 to 180 (minus is to the left).
export function relAz(az, yaw) { return ((az - yaw + 540) % 360) - 180; }
// A duration in seconds as words: "1.50 seconds" or "250 milliseconds".
export function secondsWords(s) { return s >= 1 ? `${s.toFixed(2)} seconds` : `${Math.round(s * 1000)} milliseconds`; }
// The text with its first letter in capitals.
export const cap1 = t => t[0].toUpperCase() + t.slice(1);
// Saves text as a downloaded file with this name and media type.
export function saveFile(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// The text of the file chosen in a file input, or null when there is none or it cannot be read.
export function readFile(input) {
  return new Promise(res => {
    const f = input.files && input.files[0]; if (!f) return res(null);
    const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(null); r.readAsText(f);
  });
}
// A plain object: not null and not an array.
export const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
