// Odie's face (components/Orb.tsx) draws with two gradients; each face on a page gets its own ids.

/** Each face's own gradient ids, so several faces on one page never share one (a shared id draws from whichever face
 *  comes first, and from none once that one is hidden):  useId() ":r3:" -> {iris: "odie-iris-r3", shine: "odie-shine-r3"} */
export function gradientIds(reactId: string): { iris: string; shine: string } {
  const tail = reactId.replace(/[^a-zA-Z0-9_-]/g, "");
  return { iris: `odie-iris-${tail}`, shine: `odie-shine-${tail}` };
}
