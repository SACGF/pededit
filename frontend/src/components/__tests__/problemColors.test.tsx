import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Problem } from "../../pedigree/validation";
import { ProblemHighlight } from "../panel/fields";
import { ProblemIcon } from "../ProblemsMenu";

const problem = (severity: Problem["severity"]): Problem => ({ id: `r:${severity}`, rule: "r", severity, individualId: "a", field: "dob", message: "Looks wrong." });
const html = (...problems: Problem[]) => renderToStaticMarkup(<ProblemHighlight problemFor="a" problemField="dob" problems={problems}><input /></ProblemHighlight>);

describe("editor warning colours", () => {
  it("are amber for a warning and red for an error, outline and message", () => {
    expect(html(problem("warning"))).toMatch(/outline-amber-.*text-amber-/);
    expect(html(problem("warning"))).not.toContain("red");
    expect(html(problem("error"))).toMatch(/outline-red-.*text-red-/);
    expect(html(problem("error"))).not.toContain("amber");
  });

  it("outline a field with both in the error's, each message in its own", () => {
    const both = html(problem("warning"), problem("error"));
    expect(both).toContain("outline-red-");
    expect(both).not.toContain("outline-amber-");
    expect(both).toMatch(/text-amber-.*text-red-/);
  });

  it("add nothing to a field with no problem", () => {
    expect(html()).not.toMatch(/outline|amber|red-/);
  });

  it("leave the icon in the colour around it, and different in shape", () => {
    const icon = (s: Problem["severity"]) => renderToStaticMarkup(<ProblemIcon severity={s} />);
    expect(icon("warning")).toMatch(/<circle[^>]*fill="white"[^>]*stroke="currentColor"/);
    expect(icon("error")).toMatch(/<circle[^>]*fill="currentColor"/);
  });
});
