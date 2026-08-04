import type { HTMLElement } from "node-html-parser";

const REMOVED_SELECTORS = [
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "nav",
  "footer",
];

const BOILERPLATE_PATTERN =
  /cookie|consent|newsletter|subscribe|social-share|share-buttons|related-post|sidebar|site-footer|navigation|menu/u;

export function sanitizeHtmlRoot(root: HTMLElement): HTMLElement {
  for (const selector of REMOVED_SELECTORS) {
    for (const node of root.querySelectorAll(selector)) node.remove();
  }
  for (const node of root.querySelectorAll("*")) {
    const hidden = node.hasAttribute("hidden");
    const ariaHidden = node.getAttribute("aria-hidden")?.toLowerCase() === "true";
    const style = node.getAttribute("style")?.toLowerCase() ?? "";
    const identity =
      `${node.getAttribute("id") ?? ""} ${node.getAttribute("class") ?? ""}`.toLowerCase();
    if (
      hidden ||
      ariaHidden ||
      /display\s*:\s*none|visibility\s*:\s*hidden/u.test(style) ||
      BOILERPLATE_PATTERN.test(identity)
    ) {
      node.remove();
    }
  }
  return root;
}
