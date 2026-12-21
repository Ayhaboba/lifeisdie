export const transitions = ["reveal", "frame", "focus"];

function smooth(from, to, value) {
  const x = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

export function childPresentation(mode, box, child, viewport, isInActivePath, reduceMotion = false) {
  const density = Math.min(child.width / 9, child.height / 7);
  if (reduceMotion) return { alpha: density >= 1 ? 1 : 0, aperture: 1 };
  const gradual = smooth(.85, 2.2, density);
  if (mode === "frame") {
    return { alpha: gradual, aperture: smooth(1.05, 2.65, density) };
  }
  if (mode === "focus" && !isInActivePath) {
    const screenCoverage = Math.min(box.width / viewport.baseX, box.height / viewport.baseY);
    return { alpha: gradual * smooth(.35, .72, screenCoverage), aperture: 1 };
  }
  return { alpha: gradual, aperture: 1 };
}
