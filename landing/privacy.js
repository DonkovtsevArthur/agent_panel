/* ============================================================
   Harbor Agents landing — live network monitor
   Shows every origin this page talks to, straight from the
   Resource Timing API. No telemetry: nothing is sent anywhere.
   ============================================================ */
(function () {
  "use strict";

  var listEl = document.getElementById("netmon-list");
  var scoreEl = document.getElementById("netmon-external");
  if (!listEl || !scoreEl) return;

  // origin -> { count, self }
  var stats = {};

  function classify(url) {
    if (!url) return null;
    var u;
    try {
      u = new URL(url, location.href);
    } catch (e) {
      return null;
    }
    if (u.protocol === "file:") return { key: "file://", self: true };
    if (u.origin === location.origin) return { key: u.host || location.host, self: true };
    return { key: u.host, self: false };
  }

  function add(url) {
    var info = classify(url);
    if (!info) return;
    var row = stats[info.key];
    if (!row) {
      row = stats[info.key] = { count: 0, self: info.self };
    }
    row.count += 1;
  }

  function render() {
    var keys = Object.keys(stats);
    var externalKeys = keys.filter(function (k) {
      return !stats[k].self;
    });

    scoreEl.textContent = String(externalKeys.length);

    if (!keys.length) return;

    listEl.textContent = "";
    keys
      .sort(function (a, b) {
        // this site first, then everything else by traffic
        if (stats[a].self !== stats[b].self) return stats[a].self ? -1 : 1;
        return stats[b].count - stats[a].count;
      })
      .forEach(function (key) {
        var row = stats[key];
        var li = document.createElement("li");
        if (!row.self) li.className = "is-external";

        var origin = document.createElement("span");
        origin.className = "origin";
        origin.textContent = key;

        var count = document.createElement("span");
        count.className = "count";
        count.textContent = "×" + row.count;

        li.appendChild(origin);
        li.appendChild(count);
        listEl.appendChild(li);
      });
  }

  function collect() {
    var entries = [];
    try {
      entries = performance.getEntriesByType("resource") || [];
    } catch (e) {
      /* very old browsers — leave the list empty */
    }
    entries.forEach(function (entry) {
      add(entry.name);
    });
    // the page itself
    add(location.href);
    render();
  }

  collect();

  // Late resources (3D scene, fonts) show up as they land.
  if (window.PerformanceObserver) {
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          add(entry.name);
        });
        render();
      }).observe({ type: "resource", buffered: true });
    } catch (e) {
      /* ignore — the initial collect() already covers most of it */
    }
  }

  window.addEventListener("load", collect);
})();
