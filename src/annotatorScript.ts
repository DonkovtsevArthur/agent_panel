/**
 * Скрипт-аннотатор для встроенного браузера Desktop.
 *
 * Внедряется локальным прокси (`src/browserProxy.ts`) в HTML localhost-страниц
 * и общается с оболочкой Desktop через `window.postMessage`:
 *   host → page: { source: "harbor-annotator-host", type: "set-active",
 *                  active: boolean } | { type: "remove-note", id }
 *   page → host: { source: "harbor-annotator", type: "ready" }
 *              | { type: "note-added", note: { id, selector, tag, text, comment } }
 *              | { type: "deactivate-request" }
 *
 * Пока режим не включён, скрипт ничего не делает: только слушает сообщения
 * родителя. В активном режиме подсвечивает элемент под курсором, по клику
 * открывает попап с комментарием и ставит номерной бейдж на элемент.
 */
export const BROWSER_ANNOTATOR_SCRIPT = String.raw`(function () {
  if (window.parent === window) return;
  if (window.__harborAnnotatorInstalled) return;
  window.__harborAnnotatorInstalled = true;

  var HOST_SOURCE = "harbor-annotator-host";
  var SELF_SOURCE = "harbor-annotator";
  var UI_ATTR = "data-harbor-annotator-ui";

  var active = false;
  var notes = [];
  var nextId = 1;
  var highlight = null;
  var markers = null;
  var popup = null;
  var popupArea = null;
  var pendingElement = null;

  function post(message) {
    try {
      window.parent.postMessage(Object.assign({ source: SELF_SOURCE }, message), "*");
    } catch (error) {
      /* родитель недоступен — молча игнорируем */
    }
  }

  function isUiNode(node) {
    return !!(node && node.closest && node.closest("[" + UI_ATTR + "]"));
  }

  function ensureMarkers() {
    if (markers && markers.isConnected) return markers;
    markers = document.createElement("div");
    markers.setAttribute(UI_ATTR, "");
    markers.style.cssText =
      "position:absolute;top:0;left:0;width:0;height:0;z-index:2147483645;pointer-events:none;";
    document.documentElement.appendChild(markers);
    return markers;
  }

  function ensureHighlight() {
    if (highlight && highlight.isConnected) return highlight;
    highlight = document.createElement("div");
    highlight.setAttribute(UI_ATTR, "");
    highlight.style.cssText =
      "position:fixed;z-index:2147483646;pointer-events:none;" +
      "border:2px solid #005fb8;border-radius:2px;background:rgba(0,95,184,0.12);" +
      "box-sizing:border-box;display:none;";
    document.documentElement.appendChild(highlight);
    return highlight;
  }

  function hideHighlight() {
    if (highlight) highlight.style.display = "none";
  }

  function showHighlight(element) {
    var box = ensureHighlight();
    if (!box || !element || !element.getBoundingClientRect) {
      hideHighlight();
      return;
    }
    var rect = element.getBoundingClientRect();
    box.style.display = "block";
    box.style.left = rect.left + "px";
    box.style.top = rect.top + "px";
    box.style.width = Math.max(1, rect.width) + "px";
    box.style.height = Math.max(1, rect.height) + "px";
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
    return String(value).replace(/[^a-zA-Z0-9_-]/g, function (char) {
      return "\\" + char;
    });
  }

  function selectorFor(element) {
    if (!element || element.nodeType !== 1) return "";
    var parts = [];
    var node = element;
    while (node && node.nodeType === 1 && node !== document.documentElement) {
      var part = node.tagName.toLowerCase();
      if (node.id) {
        var idPart = "#" + cssEscape(node.id);
        var byId = document.querySelectorAll(idPart);
        if (byId.length === 1) {
          parts.unshift(idPart);
          break;
        }
      }
      var classes = (node.getAttribute("class") || "")
        .split(/\s+/)
        .filter(function (name) {
          return !!name && !/^harbor/.test(name);
        })
        .slice(0, 2);
      if (classes.length) part += "." + classes.map(cssEscape).join(".");
      var parent = node.parentElement;
      if (parent) {
        var total = 0;
        var index = 0;
        var children = parent.children;
        for (var i = 0; i < children.length; i += 1) {
          if (children[i].tagName === node.tagName) {
            total += 1;
            if (children[i] === node) index = total;
          }
        }
        if (total > 1) part += ":nth-of-type(" + index + ")";
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(" > ");
  }

  function describeElement(element) {
    var tag = element.tagName ? element.tagName.toLowerCase() : "";
    var text = "";
    if (tag === "input" || tag === "textarea" || tag === "select") {
      text = String(element.value || element.getAttribute("placeholder") || "");
    } else {
      text = String(element.innerText || element.textContent || "");
    }
    text = text.replace(/\s+/g, " ").trim();
    if (text.length > 80) text = text.slice(0, 79) + "…";
    return { tag: tag, text: text, selector: selectorFor(element) };
  }

  function positionBadge(note) {
    if (!note.badge) return;
    var rect =
      note.element && note.element.isConnected ? note.element.getBoundingClientRect() : null;
    if (!rect) {
      note.badge.style.display = "none";
      return;
    }
    note.badge.style.display = "flex";
    note.badge.style.left = rect.left + window.scrollX + "px";
    note.badge.style.top = rect.top + window.scrollY + "px";
  }

  function repositionBadges() {
    for (var i = 0; i < notes.length; i += 1) positionBadge(notes[i]);
  }

  function renumberNotes() {
    for (var i = 0; i < notes.length; i += 1) {
      if (notes[i].badge) notes[i].badge.textContent = String(i + 1);
    }
  }

  function addNote(element, comment) {
    var info = describeElement(element);
    var container = ensureMarkers();
    var badge = document.createElement("div");
    badge.setAttribute(UI_ATTR, "");
    badge.style.cssText =
      "position:absolute;display:flex;align-items:center;justify-content:center;" +
      "width:18px;height:18px;border-radius:9px;background:#005fb8;color:#fff;" +
      "font:600 11px system-ui,sans-serif;transform:translate(-9px,-9px);" +
      "box-shadow:0 1px 4px rgba(0,0,0,.3);pointer-events:none;";
    container.appendChild(badge);
    var note = {
      id: nextId++,
      selector: info.selector,
      tag: info.tag,
      text: info.text,
      comment: comment,
      element: element,
      badge: badge,
    };
    notes.push(note);
    renumberNotes();
    positionBadge(note);
    post({
      type: "note-added",
      note: {
        id: note.id,
        selector: note.selector,
        tag: note.tag,
        text: note.text,
        comment: note.comment,
      },
    });
  }

  function removeNote(id) {
    for (var i = 0; i < notes.length; i += 1) {
      if (notes[i].id !== id) continue;
      var badge = notes[i].badge;
      if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
      notes.splice(i, 1);
      renumberNotes();
      return;
    }
  }

  function closePopup() {
    if (popup && popup.parentNode) popup.parentNode.removeChild(popup);
    popup = null;
    popupArea = null;
    pendingElement = null;
  }

  function submitPopup() {
    if (!popup || !popupArea || !pendingElement) return;
    var comment = popupArea.value.replace(/\s+/g, " ").trim();
    if (!comment) {
      popupArea.focus();
      return;
    }
    var target = pendingElement;
    closePopup();
    if (target) addNote(target, comment);
  }

  function openPopup(element) {
    closePopup();
    pendingElement = element;
    var rect = element.getBoundingClientRect();
    var info = describeElement(element);
    var box = document.createElement("div");
    box.setAttribute(UI_ATTR, "");
    box.style.cssText =
      "position:fixed;z-index:2147483647;width:264px;padding:8px;box-sizing:border-box;" +
      "background:#fff;color:#303238;border:1px solid #dedfe3;border-radius:8px;" +
      "box-shadow:0 8px 28px rgba(0,0,0,.2);font:12px/1.4 system-ui,sans-serif;";
    var title = document.createElement("div");
    title.textContent = info.text ? "«" + info.text + "»" : "<" + info.tag + ">";
    title.style.cssText =
      "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" +
      "color:#62656d;font-size:11.5px;";
    var area = document.createElement("textarea");
    area.rows = 3;
    area.placeholder = "Что не так с элементом?";
    area.style.cssText =
      "display:block;width:100%;box-sizing:border-box;margin:6px 0;resize:vertical;" +
      "border:1px solid #dedfe3;border-radius:6px;padding:6px;font:inherit;" +
      "color:inherit;background:#fff;";
    var actions = document.createElement("div");
    actions.style.cssText = "display:flex;justify-content:flex-end;gap:6px;";
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Отмена";
    cancel.style.cssText =
      "border:1px solid #dedfe3;border-radius:6px;padding:4px 10px;background:transparent;" +
      "color:inherit;font:inherit;cursor:pointer;";
    var save = document.createElement("button");
    save.type = "button";
    save.textContent = "Сохранить";
    save.style.cssText =
      "border:1px solid #005fb8;border-radius:6px;padding:4px 10px;background:#005fb8;" +
      "color:#fff;font:inherit;cursor:pointer;";
    actions.append(cancel, save);
    box.append(title, area, actions);
    var left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - 272));
    var top = rect.bottom + 8;
    if (top + 150 > window.innerHeight) top = Math.max(8, rect.top - 150);
    box.style.left = left + "px";
    box.style.top = top + "px";
    document.documentElement.appendChild(box);
    popup = box;
    popupArea = area;
    cancel.addEventListener("click", closePopup);
    save.addEventListener("click", submitPopup);
    area.focus();
  }

  function eventTargetElement(event) {
    var target = event.target;
    if (target && target.nodeType === 3) target = target.parentElement;
    return target && target.nodeType === 1 ? target : null;
  }

  function setActive(next) {
    active = !!next;
    if (!active) {
      hideHighlight();
      closePopup();
    }
  }

  document.addEventListener(
    "mousemove",
    function (event) {
      if (!active || popup) return;
      if (isUiNode(event.target)) return;
      var element = eventTargetElement(event);
      if (!element || element === document.documentElement || element === document.body) {
        hideHighlight();
        return;
      }
      showHighlight(element);
    },
    true
  );

  document.addEventListener(
    "click",
    function (event) {
      if (isUiNode(event.target)) {
        event.stopPropagation();
        return;
      }
      if (!active) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (popup) {
        closePopup();
        return;
      }
      var element = eventTargetElement(event);
      if (!element) return;
      showHighlight(element);
      openPopup(element);
    },
    true
  );

  document.addEventListener(
    "keydown",
    function (event) {
      if (event.key === "Escape") {
        if (popup) {
          event.preventDefault();
          event.stopPropagation();
          closePopup();
          return;
        }
        if (active) {
          event.preventDefault();
          event.stopPropagation();
          post({ type: "deactivate-request" });
          return;
        }
      }
      if (
        event.key === "Enter" &&
        !event.shiftKey &&
        popup &&
        popupArea &&
        event.target === popupArea
      ) {
        event.preventDefault();
        event.stopPropagation();
        submitPopup();
        return;
      }
      if (isUiNode(event.target)) event.stopPropagation();
    },
    true
  );

  // Клики/ввод внутри попапа не должны доходить до скриптов страницы.
  ["pointerdown", "mousedown", "mouseup", "dblclick", "input", "submit"].forEach(function (name) {
    document.addEventListener(
      name,
      function (event) {
        if (isUiNode(event.target)) event.stopPropagation();
      },
      true
    );
  });

  window.addEventListener(
    "scroll",
    function () {
      repositionBadges();
    },
    true
  );
  window.addEventListener("resize", function () {
    repositionBadges();
  });

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.source !== HOST_SOURCE) return;
    if (data.type === "set-active") setActive(data.active);
    else if (data.type === "remove-note") removeNote(Number(data.id));
    else if (data.type === "ping") post({ type: "ready" });
  });

  function announceReady() {
    post({
      type: "ready",
      path: String(window.location.pathname || "/") + String(window.location.search || "") + String(window.location.hash || ""),
    });
  }
  announceReady();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", announceReady);
  }
})();`;
