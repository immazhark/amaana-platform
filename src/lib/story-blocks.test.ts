import { describe, expect, it } from "vitest";
import { storyBlocks } from "./story-blocks";

describe("storyBlocks", () => {
  it("separates the lead, subheadings, lists and paragraphs", () => {
    const story = "One family. Two emergencies.\r\n\r\nA family already facing a difficult journey\n\nAs per the bill:\n\n- Total: ₹13,62,278\n- Deposited: ₹4,50,000\n\nEvery contribution helps.";
    expect(storyBlocks(story)).toEqual([
      { kind: "paragraph", text: "One family. Two emergencies." },
      { kind: "heading", text: "A family already facing a difficult journey" },
      { kind: "paragraph", text: "As per the bill:" },
      { kind: "list", items: ["Total: ₹13,62,278", "Deposited: ₹4,50,000"] },
      { kind: "paragraph", text: "Every contribution helps." },
    ]);
  });

  it("never turns the first block, a long line or a sentence into a heading", () => {
    expect(storyBlocks("Short opening line")[0]?.kind).toBe("paragraph");
    expect(storyBlocks(`Lead.\n\n${"word ".repeat(20).trim()}`)[1]?.kind).toBe("paragraph");
    expect(storyBlocks("Lead.\n\nThank you.")[1]?.kind).toBe("paragraph");
  });

  it("keeps a mixed block as one paragraph with its line breaks and returns nothing for empty text", () => {
    expect(storyBlocks("Lead.\n\nIntro line\n- not a list")).toEqual([{ kind: "paragraph", text: "Lead." }, { kind: "paragraph", text: "Intro line\n- not a list" }]);
    expect(storyBlocks(" \n\n ")).toEqual([]);
  });
});
