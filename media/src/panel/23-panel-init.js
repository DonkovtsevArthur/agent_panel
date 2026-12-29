
  /**
   * Explicit boot order for the panel (docs/ui-ts-remaining-work.md, §4).
   *
   * Module bodies only declare things; everything that used to run at load
   * (event listeners, initial renders, the `ready` handshake) lives in each
   * module's `init…()` and is called from here in the same top-to-bottom order
   * the concatenating build always had. Keeping that order in one place is
   * what makes esbuild bundling safe: there module bodies run in import-graph
   * order, which is not this one.
   */
  import { init01BootstrapI18n } from "./01-bootstrap-i18n.js";
  import { init02DomRefs } from "./02-dom-refs.js";
  import { init03Notifications } from "./03-notifications.js";
  import { initPanelMotion } from "./lib/motion.js";
  import { init04I18nApply } from "./04-i18n-apply.js";
  import { init06JetbrainsPolyfills } from "./06-jetbrains-polyfills.js";
  import { init07ComposerDom } from "./07-composer-dom.js";
  import { init09TimelineTools } from "./09-timeline-tools.js";
  import { init16Diagrams } from "./16b-diagrams.js";
  import { init12SettingsMcpSkills } from "./12-settings-mcp-skills.js";
  import { init12bSettingsPlugins } from "./12b-settings-plugins.js";
  import { init13SettingsPersistModes } from "./13-settings-persist-modes.js";
  import { init14AgentsArchive } from "./14-agents-archive.js";
  import { initGitPanel } from "./15b-git-panel.js";
  import { initWorktreePanel } from "./15c-worktree.js";
  import { initSpecProgressDock } from "./15d-spec-progress.js";
  import { init18PickersAndSend } from "./18-pickers-and-send.js";
  import { init19ClipboardBindings } from "./19-clipboard-bindings.js";
  import { init20MessageRouter } from "./20-message-router.js";
  import { init21FeedUx } from "./21-feed-ux.js";
  import { init22ContextPopover } from "./22-context-popover.js";
  import { init24ChatWidth } from "./24-chat-width.js";
  import { persistSettingsNow } from "./13-settings-persist-modes.js";

  init01BootstrapI18n();
  init02DomRefs();
  initPanelMotion();
  init03Notifications();
  init04I18nApply();
  init06JetbrainsPolyfills();
  init07ComposerDom();
  init09TimelineTools();
  init16Diagrams();
  init12SettingsMcpSkills();
  init12bSettingsPlugins();
  init13SettingsPersistModes();
  init14AgentsArchive();
  initGitPanel();
  initWorktreePanel();
  initSpecProgressDock();
  init18PickersAndSend();
  init19ClipboardBindings();
  init20MessageRouter();
  init21FeedUx();
  init22ContextPopover();
  init24ChatWidth({ persist: persistSettingsNow });
