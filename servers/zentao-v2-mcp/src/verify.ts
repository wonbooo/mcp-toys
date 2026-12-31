import type { Raw } from "zentao-client";

function normalized(field: string, v: unknown): string | undefined {
  if (v == null) return;
  if (/^(?:openedBuild|resolvedBuild)$/.test(field)) {
    const ids = Array.isArray(v) ? v : String(v).split(",");
    if (ids.some((id) => id == null || typeof id === "object")) return;
    return JSON.stringify(
      ids
        .map((id) => String(id).trim())
        .filter(Boolean)
        .sort(),
    );
  }
  if (typeof v === "object") return;
  const value = String(v);
  if (
    /^(?:consumed|left|estimate|pri|severity|module|productID|executionID|story|task|project|branch|parent)$/.test(
      field,
    )
  ) {
    if (!/^\d+(?:\.\d+)?$/.test(value)) return;
    return value
      .replace(/^0+(?=\d)/, "")
      .replace(/(\.\d*?)0+$/, "$1")
      .replace(/\.$/, "");
  }
  if (/^(?:assignedTo|finishedBy|resolvedBy)$/.test(field)) return value.trim().toLowerCase();
  if (/^(?:estStarted|deadline|realStarted|finishedDate|resolvedDate)$/.test(field))
    return value.replace("T", " ").replace(/ 00:00:00$/, "");
  return value;
}
export function verify(body: Raw, after: Raw, status?: string) {
  const observed: Raw = {
    ...after,
    name: after.title,
    executionID: after.execution,
    productID: after.product,
  };
  const verifiedFields: string[] = [],
    mismatchedFields: string[] = [],
    unverifiedFields: string[] = [];
  for (const [key, v] of Object.entries({ ...body, ...(status ? { status } : {}) })) {
    const a = normalized(key, v),
      b = normalized(key, observed[key]);
    if (a === undefined || b === undefined) unverifiedFields.push(key);
    else if (a === b) verifiedFields.push(key);
    else mismatchedFields.push(key);
  }
  const partial = !!(mismatchedFields.length || unverifiedFields.length);
  return {
    verifiedFields,
    mismatchedFields,
    unverifiedFields,
    mismatch: mismatchedFields,
    needsReview: partial,
    partial,
  };
}
