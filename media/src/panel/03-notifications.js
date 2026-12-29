  import { host } from "./01-bootstrap-i18n.js";

  // Module-local audio handle. This is its only user, so it lives here instead
  // of the shared 02-dom-refs state — see docs/ui-ts-module-plan.md, phase 3.
  let notificationAudioContext = null;

  /** Mirrors src/soundPrefs.ts DEFAULT_SOUND_PREFS (panel has no TS imports). */
  const SOUND_PREFS_FALLBACK = {
    successSound: "chime",
    errorSound: "low",
    successPath: "",
    errorPath: "",
    volume: 80,
    quietHoursEnabled: false,
    quietStart: "22:00",
    quietEnd: "08:00",
  };
  const SOUND_PRESET_IDS = ["chime", "bell", "soft", "low", "buzz", "none", "custom"];
  const HHMM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

  /** Current sound preferences (updated from settings/init payloads). */
  let soundNotificationPrefs = { ...SOUND_PREFS_FALLBACK };

  function normalizeSoundPrefs(raw) {
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const preset = (value, fallback) => {
      const s = String(value ?? "").trim().toLowerCase();
      return SOUND_PRESET_IDS.includes(s) ? s : fallback;
    };
    const path = (value) =>
      typeof value === "string" ? value.trim().slice(0, 1024) : "";
    const time = (value, fallback) => {
      const s = String(value ?? "").trim();
      return HHMM_PATTERN.test(s) ? s : fallback;
    };
    const volume = (() => {
      const rawVolume = src.volume;
      const n = typeof rawVolume === "number" ? rawVolume : Number(rawVolume);
      if (rawVolume === undefined || rawVolume === null || rawVolume === "" || !Number.isFinite(n)) {
        return SOUND_PREFS_FALLBACK.volume;
      }
      return Math.min(100, Math.max(0, Math.round(n)));
    })();
    return {
      successSound: preset(src.successSound, SOUND_PREFS_FALLBACK.successSound),
      errorSound: preset(src.errorSound, SOUND_PREFS_FALLBACK.errorSound),
      successPath: path(src.successPath),
      errorPath: path(src.errorPath),
      volume,
      quietHoursEnabled: src.quietHoursEnabled === true,
      quietStart: time(src.quietStart, SOUND_PREFS_FALLBACK.quietStart),
      quietEnd: time(src.quietEnd, SOUND_PREFS_FALLBACK.quietEnd),
    };
  }

  /** Replace the live prefs (called from settings fill / init / soundPrefsUpdated). */
  export function applySoundNotificationPrefs(raw) {
    soundNotificationPrefs = normalizeSoundPrefs(raw);
    return { ...soundNotificationPrefs };
  }

  export function getSoundNotificationPrefs() {
    return { ...soundNotificationPrefs };
  }

  function ensureNotificationAudioContext() {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }
    if (
      !notificationAudioContext ||
      notificationAudioContext.state === "closed"
    ) {
      notificationAudioContext = new AudioContextCtor();
    }
    return notificationAudioContext;
  }

  function unlockNotificationAudio() {
    const ctx = ensureNotificationAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  }

  function scheduleNotificationTone(ctx, frequency, start, duration, peak, type) {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type || "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.015);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      start + Math.max(0.05, duration)
    );
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  /** Preset tone definitions: list of [frequency, offsetSec, durationSec, wave?]. */
  const SOUND_PRESET_TONES = {
    chime: [
      [523.25, 0, 0.12, "sine"],
      [659.25, 0.13, 0.2, "sine"],
    ],
    bell: [
      [880, 0, 0.35, "sine"],
      [1318.5, 0.02, 0.28, "sine"],
    ],
    soft: [[392, 0, 0.22, "sine"]],
    low: [
      [220, 0, 0.16, "sine"],
      [165, 0.17, 0.24, "sine"],
    ],
    buzz: [
      [150, 0, 0.09, "sawtooth"],
      [150, 0.13, 0.09, "sawtooth"],
    ],
  };

  function schedulePresetTones(ctx, preset, volume) {
    const tones = SOUND_PRESET_TONES[preset];
    if (!tones) {
      return;
    }
    // Base peak matches the historical fixed signal at volume 100.
    const peak = 0.15 * (Math.min(100, Math.max(0, volume)) / 100);
    if (peak <= 0) {
      return;
    }
    const start = ctx.currentTime + 0.02;
    for (const [frequency, offset, duration, wave] of tones) {
      scheduleNotificationTone(
        ctx,
        frequency,
        start + offset,
        duration,
        peak,
        wave
      );
    }
  }

  function parseClockMinutes(value) {
    const m = HHMM_PATTERN.exec(String(value || "").trim());
    if (!m) {
      return null;
    }
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function isWithinQuietHours(prefs, now) {
    if (!prefs.quietHoursEnabled) {
      return false;
    }
    const start = parseClockMinutes(prefs.quietStart);
    const end = parseClockMinutes(prefs.quietEnd);
    if (start === null || end === null || start === end) {
      return false;
    }
    const current = now.getHours() * 60 + now.getMinutes();
    if (start < end) {
      return current >= start && current < end;
    }
    return current >= start || current < end;
  }

  // --- custom sound files: host reads the file and returns a data URL ---

  /** @type {Map<string, { resolve: (url: string) => void, reject: (err: Error) => void, timer: number }>} */
  const pendingSoundFileRequests = new Map();
  /** @type {Map<string, string>} */
  const soundFileDataUrlCache = new Map();

  function requestSoundFileDataUrl(path) {
    const key = String(path || "").trim();
    if (!key) {
      return Promise.reject(new Error("No sound file path"));
    }
    const cached = soundFileDataUrlCache.get(key);
    if (cached) {
      return Promise.resolve(cached);
    }
    return new Promise((resolve, reject) => {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      let requestId = "";
      for (const b of bytes) {
        requestId += b.toString(36).padStart(2, "0");
      }
      const timer = window.setTimeout(() => {
        pendingSoundFileRequests.delete(requestId);
        reject(new Error("Sound file request timeout"));
      }, 5000);
      pendingSoundFileRequests.set(requestId, {
        resolve: (url) => {
          soundFileDataUrlCache.set(key, url);
          resolve(url);
        },
        reject,
        timer,
      });
      host.postMessage({ type: "soundFileRead", requestId, path: key });
    });
  }

  /** Router hook: resolve a pending custom sound file request. */
  export function handleSoundFileData(msg) {
    const requestId = String(msg && msg.requestId ? msg.requestId : "");
    const pending = pendingSoundFileRequests.get(requestId);
    if (!pending) {
      return;
    }
    pendingSoundFileRequests.delete(requestId);
    window.clearTimeout(pending.timer);
    if (msg && msg.ok && typeof msg.dataUrl === "string" && msg.dataUrl) {
      pending.resolve(msg.dataUrl);
    } else {
      pending.reject(new Error((msg && msg.error) || "Cannot read sound file"));
    }
  }

  function playCustomSoundFile(path, volume) {
    requestSoundFileDataUrl(path)
      .then((dataUrl) => {
        const audio = new Audio(dataUrl);
        audio.volume = Math.min(1, Math.max(0, Number(volume) / 100));
        void audio.play().catch(() => {});
      })
      .catch(() => {});
  }

  /**
   * Play the cue for a run outcome with explicit prefs (used by settings preview).
   * Quiet hours are ignored for previews.
   */
  export function previewSoundNotification(outcome, rawPrefs) {
    const prefs = rawPrefs ? normalizeSoundPrefs(rawPrefs) : getSoundNotificationPrefs();
    playNotificationForOutcome(outcome === "error" ? "error" : "success", prefs);
  }

  function playNotificationForOutcome(outcome, prefs) {
    const preset =
      outcome === "error" ? prefs.errorSound : prefs.successSound;
    if (!preset || preset === "none") {
      return;
    }
    if (preset === "custom") {
      const filePath = outcome === "error" ? prefs.errorPath : prefs.successPath;
      if (!filePath) {
        return;
      }
      playCustomSoundFile(filePath, prefs.volume);
      return;
    }
    const ctx = ensureNotificationAudioContext();
    if (!ctx) {
      return;
    }
    const play = () => schedulePresetTones(ctx, preset, prefs.volume);
    if (ctx.state === "suspended") {
      void ctx.resume().then(play).catch(() => {});
    } else {
      play();
    }
  }

  // The one entry point the rest of the panel calls (20-message-router.js).
  export function playRunFinishedSound(outcome) {
    const prefs = getSoundNotificationPrefs();
    if (isWithinQuietHours(prefs, new Date())) {
      return;
    }
    playNotificationForOutcome(outcome === "error" ? "error" : "success", prefs);
  }
  /**
   * Load-time side effects of 03-notifications.js (docs/ui-ts-remaining-work.md, §4).
   * Called from 23-panel-init.js in MODULES order — module bodies must stay
   * free of side effects, esbuild runs them in import-graph order.
   */
  export function init03Notifications() {


  document.addEventListener("pointerdown", unlockNotificationAudio, {
    once: true,
    capture: true,
  });
  document.addEventListener("keydown", unlockNotificationAudio, {
    once: true,
    capture: true,
  });  }
