# Диаграммы в чате и карты проекта — tasks

Схема: [`design.md`](design.md) (ADR-1…ADR-4). Целевая поверхность: Harbor Desktop
(веб + десктопное приложение); host-инструменты общие (`src/piTools.ts` → один путь для всех
шеллов), UI общий (`media/src/panel/`).

Итерация 1 — диаграммы в ленте + тул `render_diagram`. Кластер A — движок,
B — host-тул, C — интеграция в панель. Тесты red→green внутри каждой задачи.

## Кластер A — движок (pure, `media/src/panel/lib/`)

**T-1.1 Парсер источника диаграммы.** Файл-цель: `media/src/panel/lib/diagram-parse.js`
(CJS-guard как у `lib/markdown-prep.js`). Экспорт: `parseDiagramSource(text)` →
`{kind: "graph"|"mermaid", graph}` | `null`; `normalizeGraph(raw)`; подмножество Mermaid
(flowchart/graph TD|LR|BT|RL, узлы `A[Label]`/`A(Label)`/`A{Label}`, рёбра `-->`/`---`/`-.->`/
`==>`, подписи `-- text -->`, `&`-цепочки) по design.md §3. Тест: `tests/diagramParse.test.js`.

**T-1.2 Layout графа.** Файл-цель: `media/src/panel/lib/diagram-layout.js`. Экспорт:
`layoutDiagram(graph, opts)` → `{width, height, nodes:[{x,y,w,h,…}], edges:[{points,labelX,labelY,…}]}`:
слои longest-path, порядок барицентром (2 прохода), размер блока по подписи, рёбра —
ортогональные трассы со скруглением. Чистая функция, без DOM. Тест:
`tests/diagramLayout.test.js` (слойность, порядок, вписывание в bbox, ветки/циклы).

**T-1.3 SVG-сборщик.** Файл-цель: `media/src/panel/lib/diagram-svg.js`. Экспорт:
`diagramToSvg(layout, opts)` → строка `<svg …>` (классы `dg-*`, слои `dg-layer-*`,
маркеры стрел, inline `<style>` — чтобы скопированный SVG был самодостаточным).
Тест: `tests/diagramLayout.test.js` (маркеры, viewBox, классы слоёв).

## Кластер B — host-тул

**T-2.1 Тул `render_diagram`.** Файл-цель: `src/renderDiagramTool.ts` (по образцу
`src/renderArtifactTool.ts`): `RENDER_DIAGRAM_TOOL = "render_diagram"`,
`RENDER_DIAGRAM_STEP_ID = "render-diagram"` (стабильный, апсерт по имени файла);
`writeDiagram({name, kind, content}, workspaceRoot)` → `.harbor/diagrams/<name>.mmd|.json`
(санитайз имени, лимит 2 МБ, лёгкая проверка непустоты — без парсинга, рендер в webview);
`emitTodoStep({… text: source, resultPreview: file})`. Тест: `tests/renderDiagram.test.js`.

**T-2.2 Регистрация.** Файлы-цели: `src/piTools.ts` (`enableDiagrams` в
`HarborPiExtraToolsInput`, фабрика в `harborPiExtraTools`), `src/runtime/piTurnRunner.ts`
(флаг = гейт корневого Agent как у `enableArtifacts`; имя в `toolNames` и
`notePresentTools`), `src/subagentOrchestration.ts` (`enableDiagrams: false` для детей).

## Кластер C — панель

**T-3.1 Рендер ```mermaid / ```diagram в ленте.** Файлы-цели: `media/src/panel/16-render-utils.js`
(ветка `language === "mermaid" | "diagram"` в `renderCodeBlockHtml` →
`renderDiagramHtml(source)`; при ошибке парсинга — обычный код-блок), новый
`media/src/panel/16b-diagrams.js` (HTML-обёртка карточки диаграммы, клик по блоку с
`data-href` → `openFile`, кнопки «Копировать SVG»/«Копировать исходник» → `copyText`),
`scripts/build-panel.js` (MODULES: `lib/diagram-*.js` в блоке lib, `16b-diagrams.js` после
`16-render-utils.js`), `media/panel.css`, i18n (`01-bootstrap-i18n.js`, en/ru).
Тест: `tests/diagramRender.test.js` (greps по `media/panel.js`/`media/panel.css`, в духе
`tests/codeBlocks.test.js`).

**T-3.2 Карточка `render_diagram` в ленте шагов.** Файл-цель: `media/src/panel/09-timeline-tools.js`:
`"render_diagram"` в `GENERATED_ARTIFACT_TOOLS`, `"render-diagram"` в `GENERATED_STEP_IDS`;
в `renderGeneratedExtras` — инлайн-превью из `step.text` (как `generate_images` кладёт
`dataUrl` в `text`) + кнопка «Открыть файл» (существующий `openFile`).

## Гейты

`npm run lint:media` (baseline `scripts/panel-type-baseline.txt`), `npm test` (сборка +
node --test), `npm run test:builds` (оба бандла). Протокол **не меняем**: карточке достаточно
`openFile` и `copyText` — симметрия `tests/panelProtocol.test.js` не затрагивается.

## Вне объёма итерации 1

Карта проекта и её точки входа (итерация 2, design.md §5); сообщение протокола
`exportTextFile` для сохранения SVG/PNG файлом; настройки `agentPanel.diagrams.*`
(гейт итерации 1 — общий флаг `enableArtifacts`); паритет host-тулов для IDE-оболочек —
отдельная задача (тул зарегистрирован в общем `piTools.ts`, включение для IDE — по требованию).
