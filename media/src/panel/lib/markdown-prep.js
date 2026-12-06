
  /**
   * Pure text/markdown preparation helpers — no DOM, no panel state.
   *
   * Extracted from 16-render-utils.js so they can be covered by real behavioral
   * tests (tests/markdownPrep.test.js) instead of greps over the bundle.
   * See docs/ui-ts-module-plan.md, phase 2.
   *
   * This file is loaded two ways:
   *  - concatenated into media/panel.js (scripts/build-panel.js), where these
   *    become IIFE-scope declarations exactly as before;
   *  - required directly by tests, hence the CommonJS export at the bottom —
   *    `module` is undefined inside the webview, so the guard is inert there.
   */

  const FILE_EXT =
    "ts|tsx|js|jsx|mjs|cjs|json|css|scss|less|sass|md|mdx|py|go|rs|java|kt|kts|vue|svelte|html|htm|yml|yaml|toml|xml|svg|sh|bash|zsh|env|lock|swift|dart|php|rb|cs|cpp|cc|cxx|h|hpp|sql|graphql|gql|proto|txt|csv|gitignore|dockerignore|editorconfig";

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isFilePath(value) {
    const s = String(value || "").trim();
    if (!s || /\s/.test(s) || s.includes("://")) {
      return false;
    }
    if (/^https?:\/\//i.test(s)) {
      return false;
    }
    if (s.includes("/")) {
      if (new RegExp(`\\.(?:${FILE_EXT})$`, "i").test(s)) {
        return true;
      }
      if (/^(?:\.\/|\.\.\/)?(?:[\w.\u2026-]+\/)+[\w.\u2026-]+$/.test(s)) {
        return true;
      }
      return false;
    }
    return new RegExp(`^[\\w.-]+\\.(?:${FILE_EXT})$`, "i").test(s);
  }

  function splitTrailingPunctuation(url) {
    let href = String(url);
    let trailing = "";
    while (href.length > 8 && /[*_~.,);:!?]$/.test(href)) {
      trailing = href.slice(-1) + trailing;
      href = href.slice(0, -1);
    }
    return { href, trailing };
  }

  // Chat models glue sentence punctuation onto file paths ("…see foo.ts.");
  // a trailing dot/comma must stay outside the clickable link.
  function splitFilePathPunctuation(path) {
    let href = String(path);
    let trailing = "";
    while (href.length > 4 && /[.,;:!?)\]]$/.test(href)) {
      trailing = href.slice(-1) + trailing;
      href = href.slice(0, -1);
    }
    return { href, trailing };
  }

  function parseCodeFenceMeta(langRaw) {
    const lang = String(langRaw || "").trim();
    if (!lang) {
      return { language: "", path: "", startLine: 0, endLine: 0 };
    }
    // language start:end:path  (напр. css 27:29:src/foo.module.css)
    const langCite = lang.match(
      /^([\w.+#-]+)\s+(\d+)(?::(\d+))?:(.+)$/
    );
    if (langCite) {
      return {
        language: langCite[1],
        path: langCite[4].trim(),
        startLine: Number(langCite[2]),
        endLine: langCite[3] ? Number(langCite[3]) : Number(langCite[2]),
      };
    }
    // start:end:path  или  start:path
    const cite = lang.match(/^(\d+)(?::(\d+))?:(.+)$/);
    if (cite) {
      const startLine = Number(cite[1]);
      const endLine = cite[2] ? Number(cite[2]) : startLine;
      return {
        language: "",
        path: cite[3].trim(),
        startLine,
        endLine,
      };
    }
    // language path:start-end  /  language path:start
    const withPath = lang.match(
      /^([\w.+#-]+)\s+(.+?):(\d+)(?:-(\d+))?$/
    );
    if (withPath) {
      return {
        language: withPath[1],
        path: withPath[2].trim(),
        startLine: Number(withPath[3]),
        endLine: withPath[4] ? Number(withPath[4]) : Number(withPath[3]),
      };
    }
    // language path
    const langPath = lang.match(/^([\w.+#-]+)\s+(\S.+)$/);
    if (langPath && (langPath[2].includes("/") || langPath[2].includes("."))) {
      return {
        language: langPath[1],
        path: langPath[2].trim(),
        startLine: 0,
        endLine: 0,
      };
    }
    return { language: lang, path: "", startLine: 0, endLine: 0 };
  }

  /**
   * Citation-fence ```start:end:path … ``` — вытаскиваем до marked, чтобы пути
   * вроде foo.module.css и CSS с ~= не ломали разбор.
   *
   * Pure: только вырезает блоки и расставляет плейсхолдеры. Рендер каждого
   * блока остаётся у вызывающего (replaceCitationFences в 16-render-utils.js).
   *
   * @returns {{ text: string, fences: Array<{ meta: string, body: string, lead: string }> }}
   */
  function extractCitationFences(raw) {
    const fences = [];
    // ```27:29:path/to/file.module.css ... ```
    const re =
      /(^|\n)[ \t]*(`{3,}|~{3,})[ \t]*(\d+:\d+:[^\n]+|\d+:[^\n]+)\r?\n([\s\S]*?)\r?\n?[ \t]*\2[ \t]*(?=\r?\n|$)/g;
    const text = String(raw || "").replace(
      re,
      (full, lead, _fence, meta, body) => {
        const id = fences.length;
        fences.push({
          meta: meta.trim(),
          body: body.replace(/\r/g, ""),
          lead,
        });
        return `${lead}\n\n\u0002CITE${id}\u0002\n\n`;
      }
    );
    return { text, fences };
  }

  function restoreCitationFences(html, blocks) {
    if (!blocks.length) {
      return html;
    }
    return String(html || "").replace(/\u0002CITE(\d+)\u0002/g, (_, id) => {
      return blocks[Number(id)] || "";
    });
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      FILE_EXT,
      escapeHtml,
      isFilePath,
      splitTrailingPunctuation,
      splitFilePathPunctuation,
      parseCodeFenceMeta,
      extractCitationFences,
      restoreCitationFences,
    };
  }
