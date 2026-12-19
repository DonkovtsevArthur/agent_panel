/* ============================================================
   Harbor Agents landing — hero 3D scene: abstract harbor
   Lighthouse with a sweeping beam + a floating neural net
   (glowing nodes, links, pulses travelling along them).

   Requires global `THREE` (landing/vendor/three.min.js — UMD build,
   r149, loaded by a classic <script> so the page also works
   when opened straight from disk (file://).
   ============================================================ */
(function () {
  "use strict";

  var canvas = document.getElementById("hero3d");
  var hero = document.querySelector(".hero");
  if (!canvas || !hero || typeof THREE === "undefined") return;

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
  } catch (err) {
    canvas.style.display = "none";
    return;
  }
  if (!renderer.getContext()) {
    canvas.style.display = "none";
    return;
  }
  renderer.setClearColor(0x000000, 0);

  var scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b1220, 14, 44);

  var camera = new THREE.PerspectiveCamera(48, 1, 0.1, 120);
  var camBase = new THREE.Vector3(0, 2.9, 8.8);
  camera.position.copy(camBase);

  /* ---------------- Lights ---------------- */
  scene.add(new THREE.HemisphereLight(0x2b4a6f, 0x06101f, 0.95));
  var key = new THREE.DirectionalLight(0x9fd8ff, 1.05);
  key.position.set(5, 9, 5);
  scene.add(key);
  var warm = new THREE.PointLight(0xfbbf24, 1.1, 26, 2);
  warm.position.set(-10, 3.2, -3);
  scene.add(warm);

  /* ---------------- Lighthouse + sweeping beam ---------------- */
  var lighthouse = new THREE.Group();
  lighthouse.position.set(-10, 0, -3);
  lighthouse.scale.setScalar(0.65);

  var towerMat = new THREE.MeshStandardMaterial({
    color: 0x3c5c80,
    roughness: 0.8,
    metalness: 0.15,
    flatShading: true,
  });
  var bandMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.5,
    metalness: 0.2,
    emissive: 0x0ea5e9,
    emissiveIntensity: 0.45,
    flatShading: true,
  });

  var tower = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.95, 4.6, 20), towerMat);
  tower.position.y = 2.3;
  lighthouse.add(tower);

  [1.15, 2.55, 3.85].forEach(function (y, i) {
    var band = new THREE.Mesh(new THREE.CylinderGeometry(0.62 + i * 0.06, 0.68 + i * 0.06, 0.32, 20), bandMat);
    band.position.y = y;
    lighthouse.add(band);
  });

  var lampRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.62, 0.72, 18),
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xfbbf24,
      emissiveIntensity: 1.35,
      roughness: 0.35,
      metalness: 0.1,
    })
  );
  lampRoom.position.y = 4.95;
  lighthouse.add(lampRoom);

  var roof = new THREE.Mesh(new THREE.ConeGeometry(0.85, 0.85, 18), towerMat);
  roof.position.y = 5.75;
  lighthouse.add(roof);

  // Beam: apex at the lamp, widening outward, additive with a soft fade.
  var beamPivot = new THREE.Group();
  beamPivot.position.y = 4.95;
  var beamGeo = new THREE.ConeGeometry(1.2, 13, 26, 1, true);
  beamGeo.translate(0, -6.5, 0); // apex at origin, base at y = -13
  var beam = new THREE.Mesh(
    beamGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xffd27a) },
        uOpacity: { value: 0.1 },
      },
      vertexShader: [
        "varying vec2 vUv;",
        "void main() {",
        "  vUv = uv;",
        "  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);",
        "}",
      ].join("\n"),
      fragmentShader: [
        "uniform vec3 uColor;",
        "uniform float uOpacity;",
        "varying vec2 vUv;",
        "void main() {",
        "  float a = uOpacity * smoothstep(0.0, 0.55, vUv.y);",
        "  gl_FragColor = vec4(uColor, a);",
        "}",
      ].join("\n"),
    })
  );
  beam.rotation.z = Math.PI / 2; // +Y -> +X: base swings out to the side
  beamPivot.add(beam);
  lighthouse.add(beamPivot);
  scene.add(lighthouse);

  /* ---------------- Soft round sprite for glows ---------------- */
  function makeGlowTexture() {
    var size = 64;
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var ctx = c.getContext("2d");
    var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.22, "rgba(255,255,255,0.5)");
    g.addColorStop(0.55, "rgba(255,255,255,0.12)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }
  var glowTex = makeGlowTexture();

  /* ---------------- Neural net ---------------- */
  // Layers of nodes along X, links between neighbouring layers,
  // pulses travelling along a subset of the links.
  var netGroup = new THREE.Group();
  netGroup.position.set(0.6, 3.2, -3.2);
  scene.add(netGroup);

  var layerSizes = [5, 8, 10, 8, 5];
  var layerGap = 3.6;
  var mid = (layerSizes.length - 1) / 2;
  var nodes = []; // { home: Vector3, phase, amp }

  layerSizes.forEach(function (count, li) {
    for (var j = 0; j < count; j++) {
      var spreadY = 4.2;
      var y = count === 1 ? 0 : (j / (count - 1) - 0.5) * spreadY;
      nodes.push({
        home: new THREE.Vector3(
          (li - mid) * layerGap + (Math.random() - 0.5) * 0.7,
          y + (Math.random() - 0.5) * 0.7,
          (Math.random() - 0.5) * 4.6
        ),
        phase: Math.random() * Math.PI * 2,
        amp: 0.1 + Math.random() * 0.14,
      });
    }
  });

  // Link every node to 2-3 random nodes of the next layer.
  var links = []; // { a, b }
  var offset = 0;
  for (var li = 0; li < layerSizes.length - 1; li++) {
    var from = offset;
    var to = offset + layerSizes[li];
    for (var a = from; a < to; a++) {
      var used = {};
      var fan = 2 + Math.floor(Math.random() * 2);
      for (var k = 0; k < fan; k++) {
        var b = to + Math.floor(Math.random() * layerSizes[li + 1]);
        if (used[b]) continue;
        used[b] = true;
        links.push({ a: a, b: b });
      }
    }
    offset = to;
  }
  // A few long-range links so the graph reads as a mesh, not a funnel.
  for (var s = 0; s < 10; s++) {
    links.push({
      a: Math.floor(Math.random() * nodes.length),
      b: Math.floor(Math.random() * nodes.length),
    });
  }

  // Links
  var linkPos = new Float32Array(links.length * 6);
  var linkGeo = new THREE.BufferGeometry();
  linkGeo.setAttribute("position", new THREE.BufferAttribute(linkPos, 3));
  netGroup.add(
    new THREE.LineSegments(
      linkGeo,
      new THREE.LineBasicMaterial({
        color: 0x2f86c4,
        transparent: true,
        opacity: 0.4,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    )
  );

  // Node glows + cores
  var nodePos = new Float32Array(nodes.length * 3);
  nodes.forEach(function (n, i) {
    nodePos[i * 3] = n.home.x;
    nodePos[i * 3 + 1] = n.home.y;
    nodePos[i * 3 + 2] = n.home.z;
  });
  var nodeGeo = new THREE.BufferGeometry();
  nodeGeo.setAttribute("position", new THREE.BufferAttribute(nodePos, 3));
  netGroup.add(
    new THREE.Points(
      nodeGeo,
      new THREE.PointsMaterial({
        color: 0x7dd3fc,
        size: 1.0,
        map: glowTex,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      })
    )
  );
  netGroup.add(
    new THREE.Points(
      nodeGeo,
      new THREE.PointsMaterial({
        color: 0xe6f6ff,
        size: 0.3,
        map: glowTex,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      })
    )
  );

  // Pulses travelling along random links
  var pulseCount = 26;
  var pulses = [];
  for (var p = 0; p < pulseCount; p++) {
    pulses.push({
      link: Math.floor(Math.random() * links.length),
      t: Math.random(),
      speed: 0.12 + Math.random() * 0.22,
    });
  }
  var pulsePos = new Float32Array(pulseCount * 3);
  var pulseGeo = new THREE.BufferGeometry();
  pulseGeo.setAttribute("position", new THREE.BufferAttribute(pulsePos, 3));
  netGroup.add(
    new THREE.Points(
      pulseGeo,
      new THREE.PointsMaterial({
        color: 0xffe6b0,
        size: 0.72,
        map: glowTex,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      })
    )
  );

  function updateNet(elapsed) {
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      nodePos[i * 3] = n.home.x;
      nodePos[i * 3 + 1] = n.home.y + Math.sin(elapsed * 0.55 + n.phase) * n.amp;
      nodePos[i * 3 + 2] = n.home.z + Math.cos(elapsed * 0.42 + n.phase) * n.amp;
    }
    nodeGeo.attributes.position.needsUpdate = true;

    for (var l = 0; l < links.length; l++) {
      var a = links[l].a * 3;
      var b = links[l].b * 3;
      var o = l * 6;
      linkPos[o] = nodePos[a];
      linkPos[o + 1] = nodePos[a + 1];
      linkPos[o + 2] = nodePos[a + 2];
      linkPos[o + 3] = nodePos[b];
      linkPos[o + 4] = nodePos[b + 1];
      linkPos[o + 5] = nodePos[b + 2];
    }
    linkGeo.attributes.position.needsUpdate = true;

    for (var p = 0; p < pulses.length; p++) {
      var pulse = pulses[p];
      pulse.t += pulse.speed * 0.016;
      if (pulse.t > 1) {
        pulse.t = 0;
        pulse.link = Math.floor(Math.random() * links.length);
      }
      var la = links[pulse.link].a * 3;
      var lb = links[pulse.link].b * 3;
      var t = pulse.t;
      pulsePos[p * 3] = nodePos[la] + (nodePos[lb] - nodePos[la]) * t;
      pulsePos[p * 3 + 1] = nodePos[la + 1] + (nodePos[lb + 1] - nodePos[la + 1]) * t;
      pulsePos[p * 3 + 2] = nodePos[la + 2] + (nodePos[lb + 2] - nodePos[la + 2]) * t;
    }
    pulseGeo.attributes.position.needsUpdate = true;

    netGroup.rotation.y = Math.sin(elapsed * 0.06) * 0.16;
  }

  /* ---------------- Data dust ---------------- */
  var pCount = 240;
  var pPos = new Float32Array(pCount * 3);
  for (var i = 0; i < pCount; i++) {
    pPos[i * 3] = (Math.random() - 0.5) * 30;
    pPos[i * 3 + 1] = Math.random() * 9 + 0.4;
    pPos[i * 3 + 2] = (Math.random() - 0.5) * 26 - 4;
  }
  var dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
  var dust = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({
      color: 0x8fd8ff,
      size: 0.055,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    })
  );
  scene.add(dust);

  /* ---------------- Sizing ---------------- */
  function resize() {
    var w = hero.clientWidth || window.innerWidth;
    var h = hero.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(hero);
  else window.addEventListener("resize", resize);

  /* ---------------- Pointer parallax ---------------- */
  var pointer = { x: 0, y: 0 };
  var smooth = { x: 0, y: 0 };
  window.addEventListener(
    "pointermove",
    function (e) {
      pointer.x = (e.clientX / window.innerWidth - 0.5) * 2;
      pointer.y = (e.clientY / window.innerHeight - 0.5) * 2;
    },
    { passive: true }
  );

  /* ---------------- Render loop ---------------- */
  var clock = new THREE.Clock();

  function renderFrame(elapsed) {
    beamPivot.rotation.y = elapsed * 0.32;
    updateNet(elapsed);

    dust.rotation.y = elapsed * 0.014;
    dust.position.y = Math.sin(elapsed * 0.12) * 0.5;

    smooth.x += (pointer.x - smooth.x) * 0.045;
    smooth.y += (pointer.y - smooth.y) * 0.045;

    camera.position.set(
      camBase.x + Math.sin(elapsed * 0.11) * 0.55 + smooth.x * 0.8,
      camBase.y + Math.sin(elapsed * 0.16) * 0.18 - smooth.y * 0.45,
      camBase.z + Math.cos(elapsed * 0.09) * 0.35
    );
    camera.lookAt(0, 1.9, -1.5);

    renderer.render(scene, camera);
  }

  var running = false;
  var inView = true;

  function start() {
    if (running || reduceMotion || document.hidden || !inView) return;
    running = true;
    clock.start();
    renderer.setAnimationLoop(function () {
      renderFrame(clock.getElapsedTime());
    });
  }

  function stop() {
    if (!running) return;
    running = false;
    renderer.setAnimationLoop(null);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop();
    else start();
  });

  if (window.IntersectionObserver) {
    new IntersectionObserver(
      function (entries) {
        inView = entries[0] ? entries[0].isIntersecting : true;
        if (inView) start();
        else stop();
      },
      { threshold: 0.01 }
    ).observe(hero);
  }

  if (reduceMotion) renderFrame(2.4);
  else start();
})();
