/** Minimal RFC 9309 matcher: the group for our agent (or *), longest rule wins, Allow wins a tie. */
export function parseRobots(txt: string, agent = "webos-extractor") {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  const sitemaps: string[] = [];
  let open = false;
  for (const raw of txt.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/.exec(raw.replace(/#.*/, ""));
    if (!m) continue;
    const [key, value] = [m[1]!.toLowerCase(), m[2]!];
    if (key === "sitemap") sitemaps.push(value);
    else if (key === "user-agent") {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(value.toLowerCase());
      open = true;
    } else if (key === "allow" || key === "disallow") {
      open = false;
      if (value) groups.at(-1)?.rules.push({ allow: key === "allow", path: value });
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap(
    (g) => g.rules,
  );
  const matches = (pattern: string, path: string) => {
    const anchored = pattern.endsWith("$");
    const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
    if (!path.startsWith(parts[0]!)) return false;
    let at = parts[0]!.length;
    for (const part of parts.slice(1, -1)) {
      const i = path.indexOf(part, at);
      if (i < 0) return false;
      at = i + part.length;
    }
    if (parts.length === 1) return !anchored || at === path.length;
    const tail = parts.at(-1)!;
    return anchored
      ? path.length - tail.length >= at && path.endsWith(tail)
      : path.indexOf(tail, at) >= 0;
  };
  return {
    sitemaps,
    allowed(path: string): boolean {
      let best = { len: -1, allow: true };
      for (const r of rules)
        if (
          matches(r.path, path) &&
          (r.path.length > best.len || (r.path.length === best.len && r.allow))
        )
          best = { len: r.path.length, allow: r.allow };
      return best.allow;
    },
  };
}
