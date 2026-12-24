export type StoryBlock =
  | { kind: "heading"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "paragraph"; text: string };

const LIST_ITEM = /^\s*[-•]\s+/;

/** Splits a plain-text story into paragraphs, short subheadings and "- " lists. Text only: React escapes the output.
 * A heading is a later one-line block of at most 70 characters that does not end in sentence punctuation. */
export function storyBlocks(text: string): StoryBlock[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map(block => block.trim())
    .filter(Boolean)
    .map((block, index): StoryBlock => {
      const lines = block.split("\n").map(line => line.trim()).filter(Boolean);
      if (lines.every(line => LIST_ITEM.test(line))) return { kind: "list", items: lines.map(line => line.replace(LIST_ITEM, "")) };
      if (index > 0 && lines.length === 1 && block.length <= 70 && !/[.:;,!?…)"”’]$/.test(block)) return { kind: "heading", text: block };
      return { kind: "paragraph", text: lines.join("\n") };
    });
}
