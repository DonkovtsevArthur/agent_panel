// One-shot preview generator: renders a demo diagram with the iteration-1
// engine (parse → layout → SVG) into docs/mockups/diagrams-live-preview.html.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const { parseDiagramSource } = require(path.join(root, "media/src/panel/lib/diagram-parse.js"));
const { layoutDiagram } = require(path.join(root, "media/src/panel/lib/diagram-layout.js"));
const { diagramToSvg } = require(path.join(root, "media/src/panel/lib/diagram-svg.js"));

const src = [
  "flowchart TD",
  "  P[Панель: composer, лента, карточки] <--> H[Host: agentPanelProvider]",
  "  H --> C[runPiAgentTurn: живая Pi-сессия]",
  "  CT[turnContext: editor, git, @db] --> C",
  "  C --> T1[read / grep / ls]",
  "  C --> T2[edit / write / bash]",
  "  C --> T3[MCP: Jira, Confluence]",
  "  C --> T4[render_diagram]",
  "  T1 & T2 & T3 & T4 --> E[AgentStepEvent] --> P",
  "  T4 --> S[(.harbor/diagrams/)]",
].join("\n");

const parsed = parseDiagramSource(src);
const svg = diagramToSvg(layoutDiagram(parsed.graph));
const fence = "```";
const html =
  "<!DOCTYPE html><html lang=ru><head><meta charset=utf-8>" +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>render_diagram — живой рендер</title><style>" +
  "body{margin:0;background:#17191d;color:#d9dee5;font:15px/1.6 -apple-system,sans-serif;padding:24px}" +
  "h1{font-size:20px}p{color:#9aa3ad;max-width:720px}" +
  "code{background:#1c1f24;border:1px solid #2e333a;border-radius:4px;padding:1px 6px}" +
  ".card{background:#212429;border:1px solid #2e333a;border-radius:10px;padding:16px;overflow:auto}" +
  "</style></head><body>" +
  "<h1>Живой рендер движком итерации 1</h1>" +
  "<p>Эту схему собрал собственный движок (parse → layout → SVG) из Mermaid-подмножества — " +
  "ровно то, что пользователь увидит в карточке <code>render_diagram</code> и в блоке " +
  "<code>" + fence + "mermaid</code> ленты чата. Клик по блоку с <code>href</code> открывает файл.</p>" +
  '<div class="card">' + svg + "</div>" +
  "</body></html>";

fs.writeFileSync(path.join(root, "docs", "mockups", "diagrams-live-preview.html"), html);
console.log("ok:", svg.length, "bytes of svg → docs/mockups/diagrams-live-preview.html");
