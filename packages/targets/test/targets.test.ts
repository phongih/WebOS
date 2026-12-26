import { contentHash } from "@webos/ir";
import { genericCrawler } from "@webos/adapters";
import { expect, it } from "vitest";
import { ORIGIN, D, siteFetcher } from "../../adapters/test/sites.js";
import { assessCompatibility, TARGET_PROFILES } from "../src/index.js";

it("one document serves two different architectures without changing (IR-017)", async () => {
  const ir = await genericCrawler.extract(
    await genericCrawler.inspect(
      { url: `${ORIGIN}/`, projectId: "8f6f4f75-6d2c-4db8-b48a-98f93e9e0001" },
      { fetcher: siteFetcher(D), maxPages: 50 },
    ),
  );
  const before = contentHash(ir);
  const [app, fixed] = TARGET_PROFILES.map((p) => assessCompatibility(ir, p));
  expect(contentHash(ir)).toBe(before);
  const v = (r: typeof app, c: string) => r!.capabilities.find((x) => x.capability === c)?.verdict;
  expect([v(app, "form_handling"), v(fixed, "form_handling")]).toEqual([
    "needs_decision",
    "not_supported",
  ]);
  expect([v(app, "static_pages"), v(fixed, "static_pages")]).toEqual(["supported", "supported"]);
  expect(app!.readyForContract || fixed!.readyForContract).toBe(false); // open high-impact losses block any contract
});
