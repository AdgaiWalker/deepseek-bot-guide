// The public feed uses three non-negative decimal components and an optional "v".
export function versionParts(value: unknown) {
  if (typeof value !== 'string' || !/^v?\d{1,16}\.\d{1,16}\.\d{1,16}$/.test(value)) return;
  const parts = value.replace(/^v/, '').split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : undefined;
}

export function sameVersion(a: unknown, b: unknown) {
  const left = versionParts(a), right = versionParts(b);
  return !!left && !!right && left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
}
