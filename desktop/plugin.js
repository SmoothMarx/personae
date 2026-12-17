/**
 * Perso — a FLAT, cross-profile session list in activity order, each row carrying
 * the profile's picture. A copy of Personae (same store, same verbs) with the
 * roster view replaced: no profile rows, no sections, no per-profile drill-down.
 *
 * The left-strip tab beside Sessions | Bots (P0/P1) paints one row per profile
 * — avatar, name, last-session preview, age — plus the Bots pane's chrome:
 * bell, "+" (new session with a profile), folder+ (new group), search and
 * filters. Clicking a profile to expand it into its sessions is P2.
 *
 * ── ROW GEOMETRY ────────────────────────────────────────────────────────────
 * Transcribed from the Bots rail (`hermes-bots/bot-row.tsx`) so one profile
 * reads the same size in both panes of the strip:
 *   row      RowButton + px-2 py-2.5, gap-2.5, items-center, rounded-md
 *   avatar   52px at 22% radius, display:block   (BotFace's 34px, scaled ×1.53)
 * Rows are deliberately taller than the Bots rail's — +25% on session rows via
 * inline padding — and the faces larger (The reviewer, 2026-10-09: "make it bigger than
 * bot mode", sizes eyeballed): every other dimension still matches, so the two
 * panes read as the same list at two densities.
 *   line 1   SidebarRowLead(SessionStatusDot) + name ……… age
 *   line 2   preview
 * The dot is the FIRST thing on line 1, inside the fixed lead cell every
 * session row reserves — that cell is what keeps all names on one left edge.
 * It is NOT the trailing edge (the timer pins to that) and NOT line 2.
 *
 * ── STATUS LIGHTS ───────────────────────────────────────────────────────────
 * Two dot layers, one vocabulary (core's `$sessionDotStateById`):
 *
 * 1. A SESSION row renders core's own `SessionStatusDot`, which resolves the
 *    state itself from the stored id (the app's live-state registry is keyed by
 *    that id, so it answers for any profile).
 * 2. The PROFILE row's dot is an AGGREGATE of that profile's sessions, never
 *    the state of its latest one. `SessionStatusDot` handed a single id can
 *    only report that one session, so answering the newest blocked session
 *    silenced the row while a second session still waited. The reviewer, 2026-10-10:
 *    "two sessions show orange because they need interaction … when the latest
 *    session has been resolved, the profile dot goes silent, but there's still
 *    another session awaiting interaction. is it possible for the statusdot to
 *    show that instead?" The aggregate is the LOUDEST state among the profile's
 *    sessions (needs-input > working > unread), it stays lit while ANY session
 *    holds it, and the badge counts the non-idle sessions behind it.
 *
 * The aggregate cannot ride core's own rollup (`profileDotSummaryFor` is a
 * private core export, not in the SDK), and it cannot READ what core paints
 * either: half of "unread" is the renderer's own finish markers, which live in
 * per-window storage, and the store's `last_read_at` watermark is written only
 * when a session is OPENED — a live window's stores said ZERO unread while three
 * session rows beside them were emerald (the user, 2026-12-03).
 *
 * So the aggregate does not re-derive a colour. Two things it can read decide:
 *   waiting  `session.active_list` → `{stored id: status}`. `waiting` is the
 *            gateway's pending server→client request — core's amber, exactly —
 *            and it is the one "act now" state, so the pane paints it itself.
 *            A merely RUNNING session never colours a profile: it breathes.
 *   newest   `profiles.list` already carries each profile's latest stored session
 *            and its recency. The pane hands that id to core's own
 *            `SessionStatusDot`, so the profile paints whatever its own row
 *            paints — emerald included, marker or watermark, without either side
 *            knowing the other's rule. A false positive is impossible; the one
 *            miss is an unread session that is not the newest while the newest is
 *            read.
 *
 * The count is what AWAITS him (waiting + unread where a store answered), never
 * every live session. The pane also feeds REMOTE profiles itself: when a poll sees
 * a profile's `last_active` advance past its watermark it writes
 * `markSessionUnreadFinished(id, profile)` — the SDK's unread store, which exists
 * for exactly this ("a roster poll's activity watermark, say").
 *
 * Every class below must already exist in the app's compiled stylesheet — a
 * plugin loads at RUNTIME, so a utility the app never used is simply absent
 * from the CSS and does nothing. tests/classes.mjs enforces that.
 *
 * Payload source: `tui_gateway/methods_profiles.py` (`profiles.list` with
 * `include_sessions`), whose rows carry `last_session` / `worker_session` /
 * `canonical_session` / `ui_meta` / `has_avatar`.
 *
 * ── APROPOS IS BETA ─────────────────────────────────────────────────────────
 * The topic refresher is labelled beta on every surface that offers it: the
 * session menu's "Apropos (On that topic, beta)", the group heading's "Apropos
 * this group (beta)", and the selection bar's "Apropos (beta)". The label is
 * the whole marker — the machinery is finished, but its edges are still being
 * pinned down (a child that never ran a turn, a lineage that renames itself on
 * compaction). The reviewer, 2026-10-10: "flag the apropos feature as beta".
 *
 * Save:  ~/.hermes/desktop-plugins/personae/plugin.js   (folder name == id)
 * Load:  the app's OWN home — run ./deploy.sh here, then let it hot-reload
 *        (fallback: ⌘K → Reload desktop plugins).
 *
 * Plain ESM, loaded uncompiled. Only @hermes/plugin-sdk, react and
 * react/jsx-runtime resolve; UI is jsx() calls, NOT JSX syntax.
 */

import {
  ackStoredSessionId,
  STATUSBAR_AREAS,
  TITLEBAR_AREAS,
  Button,
  CHAT_EMPTY_AREA,
  Wordmark,
  Codicon,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ColorSwatches,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  DisclosureCaret,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  ErrorState,
  Input,
  KEYBINDS_AREA,
  PALETTE_AREA,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  PROFILE_SWATCHES,
  RowButton,
  SearchField,
  SessionStatusDot,
  SidebarRowLead,
  Skeleton,
  Switch,
  Tip,
  atom,
  cn,
  coarseElapsed,
  host,
  markSessionUnreadFinished,
  nextRunOverdueMs,
  profileColor,
  profileColorSoft,
  resolveSiblingWsUrl,
  usePluginI18n,
  queryClient,
  useQuery,
  useValue
} from '@hermes/plugin-sdk'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

// ── BEGIN vendored markdown-text.js (sha256 d68979838c656d2d0e570495e815c088d3e7cd7f59ded38193a9f8f6cdc1a0da) — edit shared/markdown-text.js, then run scripts/vendor-markdown-text.sh ──
/**
 * markdown-text.js — the ONE definition of "what a message says when its markdown is not drawn".
 *
 * Zero imports, plain ESM, no build step: this file runs unchanged under node, under Metro (the
 * phone) and under the desktop app's plugin loader. It is AUTHORED in `shared/` and VENDORED BY
 * COPY — `scripts/vendor-markdown-text.sh` copies it to the phone
 * (`personae-mobile/src/logic/markdown-text.js`) and inlines it into `desktop/plugin.js` between two
 * sentinel lines. The sha256 is asserted in BOTH harnesses, so editing either copy without running
 * the script turns a suite red. That is the whole mechanism, and it exists for one concrete reason:
 * six months from now somebody must not write a second markdown stripper from scratch inside
 * `plugin.js` because importing was impossible.
 *
 * Two consumers, one policy:
 *   * the phone  — `src/logic/markdown.ts` (`plainText()`, and the flattener used for parity);
 *   * the plugin — the roster's one-line previews, the activity toast, the search snippet
 *                  (no rendering: a plugin is ONE file with no build step and no DOM).
 *
 * What lives here is TEXT, not structure: `stripMarkdown` is regex-based on purpose, because the
 * plugin cannot run a parser. The mobile side renders from `unified`/mdast; `flattenInline` and
 * `flattenBlocks` are the mdast→text mirror of the same policy, for the case where the phone
 * already holds the tree.
 */

export const MARKDOWN_TEXT_VERSION = '1';

/** Shared policy: these delimiters are MATH. This batch paints math as typed — never parsed. */
export const MATH_DELIMITERS = ['$', '$$'];

/** An opening fence, as a regex (a line starting with ``` or ~~~). */
export const FENCE = /(^|\n)(```|~~~)/;

/**
 * Fence languages, normalised. `js` and `JS` are the same language; a preview that says `js` and a
 * code header that says `javascript` would be two names for one thing. An UNKNOWN language is
 * displayed exactly as typed (never title-cased, never guessed).
 */
const LANGUAGE_LABELS = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  py3: 'python',
  rb: 'ruby',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  yml: 'yaml',
  md: 'markdown',
  rs: 'rust',
  cs: 'csharp',
  kt: 'kotlin',
  kts: 'kotlin',
  go: 'go',
  json: 'json',
  sql: 'sql',
  html: 'html',
  css: 'css',
  toml: 'toml',
  ini: 'ini',
  dockerfile: 'dockerfile',
  console: 'console',
  text: 'text',
};

/**
 * The label shown for a fence's info string: the normalised lowercase name when it is known, the
 * raw first word when it is not, and `''` for an unlabelled fence. The info string may carry meta
 * after the language (`js title="x"`) — only the first word is the language.
 */
export function languageLabel(raw) {
  const value = String(raw == null ? '' : raw).trim();
  if (!value) return '';
  const first = value.split(/\s+/)[0];
  return LANGUAGE_LABELS[first.toLowerCase()] || first;
}

// ── the cheap gate ──────────────────────────────────────────────────────────────────────────────
// One regex test, and the caller returns the input untouched when it says no. It must therefore
// fire on anything that carries a marker and stay silent on prose that merely contains punctuation.
// An `_` or `*` only counts as emphasis at a WORD BOUNDARY, so `snake_case_name` is not markdown.
const MARKERS = new RegExp(
  [
    '(^|\\n)[ \\t]{0,3}(#{1,6}[ \\t]|>|[-*+][ \\t]|\\d{1,9}[.)][ \\t]|`{3,}|~{3,}|\\|)', // block markers
    '(\\*\\*|__|~~)', // paired markers
    '(^|[\\s([{"\u00ab\u2018\u201c])[*_][^\\s*_]', // emphasis, at a boundary only
    '`[^`]+`', // inline code
    '!?\\[[^\\]]*\\]\\([^)]*\\)', // link or image
  ].join('|'),
  'm',
);

/** True when `text` looks like it carries markdown. Cheap (one regex), and never throws. */
export function looksMarkdown(text) {
  return MARKERS.test(String(text == null ? '' : text));
}

// ── inline markers ──────────────────────────────────────────────────────────────────────────────

/**
 * One line, with its inline markers out: code spans unwrapped, links and images flattened to the
 * text they show, emphasis and strike unwrapped, cell separators become spaces, escapes resolved.
 */
function stripInline(line) {
  let out = String(line);

  // Raw HTML is NOT stripped, and that is a decision rather than an omission: the phone paints an
  // html node as its literal source (§4.2), so a preview that dropped `<b>` would disagree with the
  // bubble it previews.
  out = out.replace(/`([^`]*)`/g, '$1'); // `code`   -> code
  out = out.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1'); // ![alt](u) -> alt
  out = out.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'); // [text](u) -> text
  out = out.replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1'); // [text][id] -> text

  // strong before em, and both at a boundary: `snake_case_name` keeps its underscores
  out = out.replace(/(^|[^\w])(\*\*|__)(?=\S)([\s\S]*?\S)\2(?=[^\w]|$)/g, '$1$3');
  out = out.replace(/(^|[^\w])([*_])(?=\S)([^\s]*?\S)\2(?=[^\w]|$)/g, '$1$3');
  out = out.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1');

  out = out.replace(/(^|[^\\])\|/g, '$1 '); // a table cell separator is a marker
  out = out.replace(/\\\|/g, '|'); // ... and an escaped pipe is content
  out = out.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, '$1'); // markdown escapes resolve

  return out;
}

/** One line, with its block markers out (heading hashes, quote carets, list bullets, rules). */
function stripLine(line) {
  let out = String(line);

  if (/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(out)) return ''; // a horizontal rule is a line
  // A GFM delimiter row (`|---|---|`) is a marker too: it carries no text, and leaving it would put
  // `--- ---` in the middle of a preview.
  if (out.includes('|') && /^[ \t|:-]+$/.test(out)) return '';

  out = out.replace(/^[ \t]{0,3}#{1,6}[ \t]+/, ''); // # heading
  out = out.replace(/^[ \t]*>[ \t]?/, ''); // > quote
  out = out.replace(/^[ \t]*>[ \t]?/, ''); // > > nested quote, one more level
  out = out.replace(/^[ \t]{0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+/, ''); // - or 1. list marker

  return stripInline(out);
}

/** Every run of whitespace becomes one space; ends trimmed. */
function collapse(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

/** Truncate at `limit` characters, or not at all when `limit` is 0/absent. */
function clamp(text, limit) {
  if (!(limit > 0) || text.length <= limit) return text;
  return text.slice(0, limit).trimEnd();
}

// ── the stripper ────────────────────────────────────────────────────────────────────────────────

/**
 * The markdown OUT of a source string, for a surface that shows text and nothing else.
 *
 *   * markers out                              (`**bold**` -> `bold`)
 *   * whitespace collapsed to single spaces    (a preview is ONE line)
 *   * a fenced BODY dropped to its language    (```js … ``` -> `js`, never a wall of backticks)
 *   * links flattened to their text            ([text](url) -> text)
 *   * truncated at `limit`                     (0 = no limit)
 *
 * `looksMarkdown` gates the whole pass: prose with no markers is only whitespace-collapsed, so a
 * message that merely contains a `*` or an `_` cannot be mangled by a stripper that had no work.
 */
export function stripMarkdown(text, limit = 0) {
  const source = String(text == null ? '' : text);
  if (!looksMarkdown(source)) return clamp(collapse(source), limit);

  const out = [];
  let fenceChar = '';
  for (const line of source.split(/\r?\n/)) {
    const fence = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      const marker = fence[1][0];
      if (fenceChar && marker !== fenceChar) continue; // the other kind of fence, inside one: text
      if (fenceChar) {
        fenceChar = ''; // closing fence
        continue;
      }
      fenceChar = marker;
      const label = languageLabel(fence[2]);
      if (label) out.push(label);
      continue;
    }
    if (fenceChar) continue; // the BODY of a fence is dropped, not flattened
    out.push(stripLine(line));
  }

  return clamp(collapse(out.join(' ')), limit);
}

// ── the mdast mirror (used by the phone, which already holds the tree) ──────────────────────────

/** An mdast inline array as text: the same policy as `stripInline`, applied to nodes. */
export function flattenInline(nodes, opts) {
  const separator = (opts && opts.separator) || ' ';
  const list = Array.isArray(nodes) ? nodes : [];
  let out = '';
  for (const node of list) out += inlineText(node, separator);
  return out;
}

function inlineText(node, separator) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  const type = String(node.type || '');
  if (type === 'break') return separator;
  if (type === 'image' || type === 'imageReference') {
    return typeof node.alt === 'string' ? node.alt : '';
  }
  if (type === 'footnoteReference') return '';
  if (typeof node.value === 'string') return node.value; // text, inlineCode, html (literal), unknown
  if (Array.isArray(node.children)) return flattenInline(node.children, { separator });
  return '';
}

/** An mdast root (or any block array) as text, blocks joined by `separator` (default one space). */
export function flattenBlocks(nodes, opts) {
  const separator = (opts && opts.separator) || ' ';
  const list = Array.isArray(nodes) ? nodes : [];
  const parts = [];
  for (const node of list) {
    const text = blockText(node, separator);
    if (text && text.trim()) parts.push(text.trim());
  }
  // The SAME normalisation `stripMarkdown` applies, and for the same reason: a preview is one line.
  // A soft break lives INSIDE a text node's value (mdast keeps it there), so without this the mdast
  // mirror would keep the newline the regex path collapses — measured, not assumed.
  return parts.join(separator).replace(/\s+/g, ' ').trim();
}

function blockText(node, separator) {
  if (node == null) return '';
  const type = String(node.type || '');

  if (type === 'code') return languageLabel(node.lang); // the label, never the body — one policy
  if (type === 'thematicBreak') return '';
  if (type === 'definition' || type === 'footnoteDefinition') return ''; // a link target is not text
  if (type === 'table') {
    const rows = (node.children || [])
      .map((row) =>
        (row.children || [])
          .map((cell) => flattenInline(cell.children, { separator }))
          .join(separator)
          .trim(),
      )
      .filter((row) => row.length > 0);
    return rows.join(separator);
  }
  if (type === 'list') {
    return (node.children || [])
      .map((item) => blockText(item, separator))
      .filter((item) => item.trim().length > 0)
      .join(separator);
  }
  if (type === 'listItem' || type === 'blockquote' || type === 'root') {
    return flattenBlocks(node.children, { separator });
  }
  if (Array.isArray(node.children)) return flattenInline(node.children, { separator });
  if (typeof node.value === 'string') return node.value;
  return '';
}
// ── END vendored markdown-text.js ──

/** The plugin id. The app keys storage by it (`hermes.plugin.<id>.*`) and the
 *  pane's own backend mounts at `/api/plugins/<id>/`, so it is also the folder
 *  name. Renamed from `messenger` in 1.2.0; `migrateLegacyStorage()` carries
 *  saved prefs across — see the constants below for what deliberately KEEPS
 *  the old spelling. */
const ID = 'personae'

/** The app's own roster cadence (`profile_roster_cache.py`: "polls every 5s"). */
const POLL_MS = 5000
/** Liveness windows, verbatim from the Bots rail (`row-helpers.ts`): a worker
 *  heartbeats every ≤60s, so 90s reads "active now" and 150s still counts a
 *  worker alive across one missed beat. */
const ACTIVE_WINDOW_S = 90
const WORKER_ACTIVE_WINDOW_S = 150
/** The "recently active" bucket, also the rail's (`RECENT_ACTIVITY_WINDOW_S`). */
const RECENT_WINDOW_S = 7 * 24 * 60 * 60
/** The `ui_meta` namespace this pane writes. Distinct from the Bots pane's. */
const META_KEY = 'personae'
/** …and the one it read before 1.2.0 renamed the id. Profile rows are user
 *  data, not code: a `hidden` flag an older build wrote is still honoured, so
 *  both namespaces are read (the new one wins) and neither is rewritten. */
const LEGACY_META_KEY = 'messenger'
// The Bots pane's own namespace, deliberately: same document, two panes.
const BOTS_META_KEY = 'hermes-bots'
const ROSTER_KEY = [ID, 'roster']
const SEARCH_KEY = [ID, 'search']
/** Sections live HERE, not in `ui_meta.sectionId` — the Bots pane owns that
 *  field and two writers would race for it. Same idea, own drawer. */
const SECTIONS_KEY = 'messenger-sections-v1'

/** Glyphs a folder may wear. Every name is in @vscode/codicons — a name the font
 *  does not carry draws NOTHING, which would leave a folder with a blank face. */
const FOLDER_ICONS = [
  'archive',
  'beaker',
  'book',
  'briefcase',
  'bug',
  'calendar',
  'camera',
  'chat',
  'chip',
  'cloud',
  'code',
  'comment-discussion',
  'dashboard',
  'database',
  'flame',
  'gear',
  'gift',
  'globe',
  'heart',
  'home',
  'law',
  'lightbulb',
  'lock',
  'mail',
  'map',
  'microscope',
  'music',
  'note',
  'package',
  'paintcan',
  'person',
  'pie-chart',
  'rocket',
  'shield',
  'star',
  'tag',
  'target',
  'terminal',
  'tools',
  'trophy',
  'zap'
]
const TOASTS_KEY = 'messenger-activity-toasts'
/** Session NAME colors: `{profile: {sessionId: '#rrggbb'}}` — the pane's own
 *  copy of the override it writes to CORE. A swatch writes the app's real store
 *  (`host.sessions.setColor`, exactly what the native picker writes, so the
 *  Sessions list and this pane agree), but that store has no SDK getter, so the
 *  pane keeps this mirror to paint its own rows with. */
const COLORS_KEY = 'messenger-session-colors-v1'
const SESSION_ORDER_KEY = 'messenger-session-order-v1'
/** The project list behind "Assign to project" (per-profile `projects.db`). */
const PROJECTS_KEY = [ID, 'projects']
/** How many of a profile's sessions the roster lists before "View all". the user
 *  halved this from 20 on 2026-10-09: a collapsed roster has to stay scannable.
 *  It is a display cap, never a filter: anything the pane has a REASON to draw
 *  (a group's member, a row it just released, a session nobody has positioned)
 *  is pinned past the line instead of being cut by it. */
const SESSIONS_PER_PROFILE = 10
/** Perso's own page: the flat list draws this many TOP-LEVEL items (a group box
 *  is one item, so its members are never split), and "Show more" adds another
 *  page. It is a display cap, never a filter — the fetch is wider than the page
 *  (FLAT_FETCH per profile) so a global sort has something to sort. */
/** Which empty transcripts THIS pane opened, so the chat-empty slot shows one
 *  hero and not two. Every registration on `chat.empty` is mounted and answers
 *  for itself; Perso and Personae both live in this window, so "I opened it" is
 *  the only claim that cannot double-draw. */
const OPENED_KEY = 'perso-opened-v1'
const OPENED_MAX = 200
/** A claim ages out: an old session reopened from core's own sidebar is not
 *  this pane's to decorate. */
const OPENED_TTL_MS = 12 * 60 * 60 * 1000
/** Bounded: this is a view watermark, not history. Oldest entries go first. */
const SEEN_KEY = 'perso-seen-v1'
const SEEN_MAX = 400
/** Two view toggles the user owns. Neither was remembered: "show hidden" and the
 *  archived section reverted on every relaunch (the user, 2026-12-03: "Any change in
 *  UI, or setting made by the user must persist between restarts and reloads"). */
const REVEAL_HIDDEN_KEY = 'personae-reveal-hidden-v1'
const ARCHIVE_OPEN_KEY = 'personae-archive-open-v1'
/** TEMPORARY (2026-12-03): the desktop app forwards renderer console output to
 *  desktop.log, which is how a pane can answer a question about ITS OWN runtime
 *  without asking the user to read a screen back. Armed for the profile whose
 *  listing comes back empty while its store plainly holds conversations. */
const DEBUG_PROFILE_PROBE = true

/** TEMPORARY: one line per CHANGE in what the rail's dots are made of, so the app
 *  log can answer "why is this folder's light not lit" without guessing. */
const DEBUG_RAIL_DOTS = true

/** Why the pane's own backend refused a profile, by profile name. A plugin route
 *  is scoped per profile: Hermes refuses `/api/plugins/<id>/…` for a profile that
 *  has not enabled the plugin, and the refusal is a bare 404 "Plugin not found"
 *  that reads exactly like a broken pane. Hold the reason so the empty list can
 *  name the real fix instead of shrugging (the user, 2026-12-03: profile-e had no
 *  `personae` in its own `plugins.enabled`, so both doors answered nothing). */
const doorRefusals = new Map()
const FLAT_PAGE = 50
/** How many rows the flat list ASKS each profile for.
 *
 *  It was 60, and that was the whole "it is still missing sessions" (the user,
 *  2026-12-03): the flat list sorted 60-per-profile globally and drew 50, so a
 *  profile with more than 60 conversations silently contributed its sixty most
 *  recent and no more. "All" now asks for everything a page can hold, and draws
 *  all of it — the cap belongs to the roster's inline ten, not to this view. */
const FLAT_FETCH = 500 // == SESSIONS_FILL_CAP, spelled out: that const is declared further down
/** The picture on a session row. Small enough to repeat on every line, large
 *  enough that a profile is recognisable from its avatar alone. */
const AVATAR_ROW_SIZE = 20
/** Rendered in the toolbar: the only proof of WHICH bytes the app is running.
 *  A pane that has been silently running a stale build looks exactly like a
 *  broken feature, and that mistake has cost this file three rounds. */
const BUILD = '2.23.5'
/** The picture at the head of a single-profile group box. Smaller than a row's:
 *  it labels a section, it is not the row you are scanning. */
const AVATAR_HEAD_SIZE = 13
/** Job-run sources, never conversations a human resumes. The backend's own
 *  listing deny-list (`INTERNAL_LISTING_SOURCES`) covers cron/webhook too since
 *  2026-10-09, so this is now belt-and-braces: it still holds if the pane is
 *  ever pointed at a build that predates that fix, and `cron_output` is a pane-
 *  side-only token. A scheduler run must never be drawn as if it were a chat. */
/** Rows the pane and its OWN backend must agree on. They did not: the pane dropped
 *  three sources and the backend dropped six, so an answer that was complete on one
 *  side was empty on the other — and eleven profiles (profile-a's kanban runs,
 *  profile-m's oneshots, profile-o's) came back as zero rows from a store with
 *  sessions in it (the user, 2026-12-03: "you should be showing them all"). One list,
 *  in one place, mirrored by `MACHINE_SOURCES` in dashboard/plugin_api.py. */
const NON_CONVERSATION_SOURCES = new Set([
  'cron',
  'cron_output',
  'kanban',
  'oneshot',
  'tool',
  'webhook'
])
/** What Bot Mode titles its canonical DM with (see `hermes-bots/canonical-chat.ts`).
 *
 *  A Bot Chat is NOT a conversation in this list (the user, 2026-12-03: "remove the bot
 *  chats from the conversation list"). It was merged in on purpose for a fortnight —
 *  a bot whose newest activity was its DM read as silent otherwise — but it is the
 *  bot's own inbox, not something a human resumes, and in a list that ALSO carries
 *  every profile's real conversations it is noise. The Bots pane owns that row.
 *
 *  `hidden` is NOT the test. Core also hides real conversations (profile-i's "Friendly
 *  greeting", 2 messages, hidden and not archived), and dropping every hidden row
 *  lost them (the user, 2026-12-03: "a few missing in a few profiles"). So: keep every
 *  row, hidden or not, and drop only Bot Mode's own chats. */
const BOT_CHAT_TITLE = 'Bot Chat'

/** The room a dragged PROFILE ROW opens for itself, in px (the roster's rails). */
const RAIL_MAKE_WAY = 36
/** The room a dragged SESSION makes for itself in the list, in px. */
const SESSION_MAKE_WAY = 12

/** Is this row a bot's canonical chat (the hidden-by-design one)? */
function isBotChatSession(session) {
  // Prefix, not equality: Bot Mode also leaves `Bot Chat (retired …)` behind when a
  // canonical chat is re-minted, and that row is still the bot's own history.
  return String(session?.title || '').trim().startsWith(BOT_CHAT_TITLE)
}

/** The rows a listing may show: every conversation, and NOT Bot Mode's own DMs.
 *
 *  Hidden is deliberately not consulted — it is core's sidebar flag, and real
 *  conversations carry it (see BOT_CHAT_TITLE). */
function listedSessionRows(rows) {
  return (Array.isArray(rows) ? rows : []).filter(
    session =>
      !NON_CONVERSATION_SOURCES.has(String(session?.source || '').trim().toLowerCase()) &&
      !isBotChatSession(session)
  )
}
/** Sources the app itself talks through — the ambient default, no chip. Every
 *  OTHER source is a channel and gets labelled (see `channelLabel`). */
const LOCAL_SURFACES = new Set(['', 'api', 'api_server', 'cli', 'desktop', 'local', 'webui'])
/** Channel display names. Nothing is filtered by channel — Telegram, WhatsApp,
 *  Discord and friends are all welcome; the label only says WHERE a session
 *  came from. An unmapped token is title-cased rather than dropped, so a new
 *  bridge names itself. */
const CHANNEL_LABELS = {
  beeper: 'Beeper',
  discord: 'Discord',
  email: 'Email',
  imessage: 'iMessage',
  matrix: 'Matrix',
  signal: 'Signal',
  slack: 'Slack',
  sms: 'SMS',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp'
}
/** '' for the app's own surfaces, else the channel's display name. */
function channelLabel(source) {
  const key = String(source || '')
    .trim()
    .toLowerCase()

  if (LOCAL_SURFACES.has(key)) {
    return ''
  }

  return CHANNEL_LABELS[key] || key.replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, char => char.toUpperCase())
}
/** Face size on a profile row. 34px is Bots' own (`bot-row.tsx` `BotFace`); this
 *  is that ×1.3, which is what fits the pane at its MINIMUM width (200px, see
 *  `MIN_PANE_WIDTH`) with a name, an age and a chip on one line. It was 52 at
 *  x1.53 and read as a poster beside the redesign's own list (the user, 2026-12-10:
 *  "the original view, personae, is too big ... reduce the profile pictures").
 *  One number drives the row, the skeleton and the fallback chip. */
const AVATAR_SIZE = 44
/** The pane's floor. The app lets a pane be dragged to 80px, which no roster can
 *  survive; 200px is the width this layout is DESIGNED against (a 44px face +
 *  the tightest useful text column), on top of core's own `MIN_PANE_PX`. */
//  The pane's own id. It was `pane` until 2.20.0 and the rename is LOAD-BEARING:
//  a saved layout only adopts a pane that is MISSING from it, so every earlier
//  dock change (sessions/right in 2.18.1, workspace/left in 2.18.3) kept the old
//  placement for anyone who never reset the layout — which is why the column
//  still behaved like a tab. A new id is missing by definition, so the column is
//  adopted with the placement below on the next load.
const PANE_ID = `${ID}:column`
const MIN_PANE_WIDTH = '200px'
const AVATAR_RADIUS = '22%'
/** The rail's list gutter, from `roster-pane-content.tsx`. */
// `grid-cols-1` is load-bearing, not decoration: an implicit grid track is
// `auto`, whose MINIMUM is its items' min-content — and a `truncate` cell is
// `white-space: nowrap`, so its min-content is its FULL text. A long session
// title therefore set this pane's minimum width and gave the whole pane a
// horizontal scrollbar, which carried the caret and the drag grip out of view
// (The reviewer, 2026-10-10). `minmax(0, 1fr)` (what grid-cols-1 compiles to) drops
// that floor to zero, so the cell ellipsises and the chrome stays put.
const LIST_CLASS = 'grid min-w-0 grid-cols-1 gap-0.5 px-1.5'
const UNASSIGNED = 'section:unassigned'
/** Sessions listed under a row when a search matches inside them. */
const SESSIONS_PER_ROW = 5

/**
 * The personae mark, inlined. A desktop plugin ships as one bundled `plugin.js`
 * with no asset loader, so the 64px icon (assets/personae-icon.png) travels in
 * the bundle as a data URL rather than as a sibling file.
 */
const MARK_SRC =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAVeklEQVR4nNVaZ3RUR5a+VfXe6/e61UGt2MoRgQhCCIEIAowRGRONc1iHcTi2x7vjCbvjnZ21x8Zhxh4bj+1xmhkHsMEYWwQHMiIjCSWEjFDOsYM6vVS1PxoYr9cLEuDZs1+f8053n3fq3q9u3Vv33ipkskbC/2fg/2sFrhY/FgF0AefFYEwICf3PcQTjayaXu1YDXQQhhFIqKwowxvM8RwhD4Pf5dUUVTUZV1XQ5yEuSJIm6Tq9e3LWZCYQQvgCP2yPLSkJ8fGpKCsbE4xnyDvlyJuR8smlDXU1F+ckjTz/zu5SUVI/LQwjhOI7juJBxrlD01TsxIURRlKA/gDkCgJYtWfKLJx7PyRkvy8rg4OBHH39SUnJkR/EWjPGBkkNhprC8SRP9gcDPnvjXd9/+MwABoICJyWxGCDHGRir9qpZQSKRncDA2IXHi7FmDTtf4sePeees1ANi9e29u7sS4OEe4zfrX997s6up6/4MN84uut9vDO7u6k5MS582b09jYWDhrhlEylpaV7/zya13XOI4bKYcrJBBaM6qi6Dr7z6efmnf9dXIweLKs/L5772aMHThwKDIyUtO0jzZ+PHPmDJvV9sr6P/3ql08IgtDU1NzV2fHWO+/OnTN77+4vLw744YZPHnr4UUrpRb8friZXsIQIIbIsK4piksI2bvjbpNwJ+w+UGCWjKIkLFxQBgN8XECUR4/Oq7N23Lzs7u76+oaKiiuOIzWZVVVXX9aKi6+12uyDwqqJ2dnWvf+2NV19db7PbFUUZvjIjtgAh2ONyp6SljRk96qa1a5YuWbj+tdfvvedun98bZjYDQGtb26HDRwN+vywr4Xbb2OzRFovlow0fR0TYCwunBwKBqVOnYIQaGhv37T8QZjJPmjQxOSnx2LHjPEeYrjqdrjCzidHhLqSREcAYD3m8c+de/9If1p2urb3l5rVOpzNzVIYkGRjokkE6duLEkcNHcnNz7eH25OSkhsbGPXv3xzkciiLffvstHR3tExPH61Rvbe9OSU6hun702IkTJ8owAq/PWzRv7vXz5r7/wcZPPtlkDDMOk8MICGCMg4FAbu6knds/Ky0tS01JBQaCQZhWMBUhYjKa2zvbDx0+vGr58vLyytFZWSaTMW9Sbt6kXM+QZ+eXX8lB2WCQAsHAy6/8qbu7f/78onHZmbGx0WfrGx0OxwP33xeSsnB+EULo440bwywWXdevJQGEkCprP//Z4waDoFM6dmw2QshkNHX39JyrPzfodG39oviB++8tO1WxcMF8kymsqbmpqroma1RGRWVVeHh4R0cXAjhX36Cq6IZlNzQ2NWaPyTAajX5/gOM4t9sTlOWY6KjW1rab167+dMsWSoe1zQ2XAMZYUZSs7NHZ2VmMQX5+niSKLa1txcXbeYGPjY5OTU0pmDKFEG5U5iidsrfe+yAhLmbmjGkHDx6yWqyLFsx/+92/TC+Y3tLSahaYx+XOz5uSlpKyc8dXSYlJO3Z+s+9Aiabpy5Ytys7KGBoaysnJqaioEAwGuFxUHRaBULwP+gO33nbrUJAioJIo1tae2fr5F3ffdWd8fFzotY7OLkLIqMzMI8eOd7a1NDU0IKCrV61obW17/8OPOrt7o6LsB07UfNUkruo/3nDu7L79e8rKyglGQ17/Qw8+OOAcPHb8ZFKCw+12//75Z15+5bXizz83WayXNsWwCOi6LgiGNTeuuWXtyro2Z0CRdVUr3r790Uce7u7prayqzkhPB2C9fX1jxowWBD4Y8K9ZtUKn+K133h3sd0VHRVot9rtvL/xm+6btPfHOSfe5052r4qrcPrp29eqmxuaK6prPvvgsKTFx6aKi8HDr2XMNd911x4obln6+ZTPG+GoJYIz9Pv/jjz1WVDQnJTmJCKJkkIp3bZ82rUBRZJfLlRAfZzIZGxoa09JSkpMSZDmIMQqzWE6WVowbO/rjTzenZI7LTIrZ+vXBbV2x8oQ7jcj7SZ3w06J5s2IAABISY8aMG/XwIwcef/TBuLi45174fXRUjMDz7R0dANzVLiGMsd/rnTlz5g1LF5stJp7j0xLjd+/Zu2vX3qef+g8AVlV9+quvdmeNzrzpxtXp6Wm6ru/eu48Bdns8vd1tnW1tNcLMXc7JuNvNwucaJqYgxcM4LOv49QOut240yxoIHHZ7XJNyc9wu97rnX84ePebOO27btXvPG2++IxiN9OoJ6Ko8d+7s5JTEz7/YZrfbt23bmZmRPq2gQNepwSCkpqY5HMkfbvho/4GDD/3kJzxv0DWSkex44c0PNtebcdwMMn52uMEEgJgua0EfRTwAMgrsaDv1yrpImKzQxPi40aOzXln/xrSp03Nycrt7exLi4x975OFnn39RVZVLJxeXSSU4jnMP9D/5H795+rf/3tjY9MFHGxcvXJCfn7dr916e5+fMLhwYdPp8XllWmppa9+47KElGs9HwzYm6o4FxYu5a1WBl8hBCiGCMEcaAGSAGus50Vdf33y/lxmFvkPIEGwxiY1Pzhg2fFkydVn266vHHHkII8qbMqKisMpmMl3CDy1iAMQaI1NWdpZRu+nTLqpXLx48b29zcEh0dVX7qVExs9OhRGeHhVoxwZka6QRTPnWtKcdg/rxyC5OWMGCHoRcAQ4ZAgIUwQ1bGu6JrKIeZW4GwfzU3gARgDUDU1NiZKVoKSUZJl5e13379xzQpFUS4mVFdIgFIqGKWTpWX/dO8Da1avGD9ubP25c5WV1XPmzOru7qqtrY2Jjtqx85vS0nKLxWI0GifnTx2flWSLbAjyFhE0EHhGDCjopL3NTJOpaAFTDIjhBDHqd7W5GQACQBzhOI7jOT41Jamnt+eWm9cODA4+/ewL39bXi6J4VVEIIURVNSY6Oj09bc7sWd09PYmJiZkZGQCQP3nyrt17DKJYW1s3c8YMoyT19Q8MDPR3tSvHe8zGMQaVBmjQhVtKwN3GMM80P3Y2UyVAjRGQPodGzmaAAJgoGoDqR48d6+rsdjqdgMmJ0hPr1r1Yc7pGEPjLlgeXX0II4eeefcrr9ba2tQcDwdiYmEOHj6SnpTkcsUsXL6k/26iqqiAYjp0oDbeFT06OvXV9tT/pdkEPUj3I91VD9FgYfxNClOhB4mrGPQ3U16uc3mofLxVmFAGwgf6+5154ye3yLVww12SSamqq1qxeSanGqI6x4bIJxaUIIIQURYmNiyucOb14246urm5HrKO65luvV33tjXeVoD8mJqant3dK/pTevv4ZMwoXzpt+95Nv10bdFm82BhQZAceS52Emk4YduLcaAm4t6EHmJD5zMR83xWoPTzZTAP6d997HmC+YMikzM23cuKXPPPvC9IKChISEysrK4RQ3lynqOY5zu90dHZ1T8ifX1dUN+Ybq688dLDnY1tYiCNzp2tOiwTA0NCTLgYTEGEqVpqDNYjPrVMaEYN7Ae9sNp94xNO+V7GmmnNvCkvK5wVoadGNRaAraNlUEAKChqbmvv8/tcb3w4kvPP/+H+Lj4n//yNwcOlhhNpqvNRhljGCNFVvbsO3DP3XdYbVa32z1v3uzKqsrrryukFOXl5Q0ODqpa8Oa1K81WG+YgWgwEZb9oRAwYYqDzFpp4nYWoYngswxj4Sbyvq8+SgMOiuYC6uYr+dDZMnZwbGRm9euWy3617vquzy+cP/v6F50xW6zBry0tZAGPs8/nz8iYlJSY0t7RG2O0FU/N1XTeZjAzA7fGXV9QCQg6Ho7Kq2uV2d7U2VnVpROAVVaWU6YA0TtQixgxYsjsVqVeV+kh0f/pNTIrSVFXkUXUvah+CafkTGpsav/5m19T8ybpOX/7jqxa7ffiV8aUIIACm6VGRETabtbm5efGihVaLddPmz9ra2hDili1duHz5kn0HDg0ODHb39nndzs1fHT8rFBgQozowRgEYMMZ0GTGNYUEDTmc8NViBUUCYJ5xHI3vr1ayM1Kjo6AXzi+bOnaNqquz3jKi/cikClDFBEiurqlNTkqura06eLC0tq9ApREfHTMyZEBlpLy4utllsPr8vLtYhSqaAZ9CudgBwBGMECBgDBgyAAqKMUUpVJOhYoAAIA0+QwJMjzUFDWKQiywODgwST6dMKAI2s13aptxljoig2NTb+8dU3Hnzg/ubW1uPHj07JyzWbLW6Pi1ItEJBzcyfNmD7N4xooLz81Z2JSltCiAiEYIwTAgDLKGAs9GAXKmE4ppTRIcbdXU4K0tFMHAEdMdEtLKwBkpKdh/vKh87u4zD6g63qYxfzMuuc6Ort++fPHM1euwBg7XZ5vdu1NS0sflZnqGfJs3Vo8aWbR3zZ+ctw3Ss1YKWGVMQyhDIFd/ISmBAEwFUgEDPzLfGt/EA8FdQDIyEyvrKialDuREA5jPKLe1uXrAcaY2Rz2l3fe6O3rW71i2YrlS6Oionp6+o8cPrJyxXKMUcn+3UPmUVuMj0ZnJlOqIaowhBhlAAwAhbQP+SQC4DjB6Rq8MaPun+csDI1PGR2TlbV3734A6O/v1xQFG6XhBNDhEghxEE3Wjvb2js4uRdVq685kpGccO3Fy+Q2LCSesWHXjgWbKW3iqeBlCFCFGKYT0BwCEEAAKqY8Ywlhkcltj07HS6h07tpvCzGtXrayuqQ7Nes3pWqDaiJpzw/IYSqlBEivKjprNYQaDePp07azCaWPHjn/9zbc5ggGgsb4OmKLqVNN0XdMYZaFKCiGEEcIXKABCVFMke9wRZ/Rbm/fazDamqn99/4MzZ87cestNAFBdcxrQtV5C58EYAG+zWQlBuq5quj5h3NiX/vjKE7/4t0hb2IffVPAFrwFwjOnAEMIMEMIIMYBQNAYABogxRgGQrvhTFm1UtBTV/2R6RVZa7OS8iQCgadq3Z88SQRgRgeHGLEoZL4rrX3tDU9X77rnLajFLkpQzYUJW5phRWROWFeaqzmZOEBECwOjC+QwghEJTH3oySimlKmUehcaFc0WprKu3y2Ixa5rGGOvo6GxtbRd+NAJUlKRTFZXXFS0tKyvneR4TXlXVlOSk9IxRKbE2wdsBRMAI8AWt2d8DETAWSmwRIcQmoilS86+Tjt6beHZG3oTW9l6vP4gQqq2rczmdI+2wj6Q3yhghxO/zV1RUpadnAENhJmnGzCk9fc6ocItNbhqiwMH5KWdwPmjCd6kQQTr1eqpF0bDYaw4/5mZBf9Dn9x8+cvDXv/rZ6dpapskYW67lPnARCCFFVaOjo3du25KRkXaytGzfvv0xMQ6jUTKHBcMjY5JYWYV3gIg8UMoQRgCA2IV4EtrWAOmKkrmyVjANUvNTS41FqQAAlOklhw5zhCstPQWI/FgHHBhjORjMmTA+IyPNH/Db7eGJiYmqqjHGCEZGS3hekqG89QjKLtLkAAZ63g2AXSADiDKGgJkdCGgEZj0Np7+qbVUYHxsTNbtwltfnKy07xV+ugPwBxYb5HqVUMBi+PVvf19/f3t6xbfuXR4+VJSUnIoQkyaAxdl1BbsxACXK2c0gHzCGEgFHGzicT7OLEUpUBQ0yPtZvGTRiXnp4cFxdDKT1y9HhzU6MoiiO1wHAJYIyVoDxu7NioyMitn29PSEg2W0yTcnM0TTUYDAaBs0fH31cYo5zdJXq6DIqTIcIQxxgwqjNKQxtzCBxmzgCUD8UmJCZmj8l0OKIwxsXF2/Vh9CCunMB3QQjRVDUyItxitqiahhBKiHcMef3zZs14NF/T+8+xgXaj+xxR3AxhIBwKnWszBhCyCcWInekOMqbJqgYMgsHgwZJDxCDSYR/MjJgApVQyGQ+WlDS3tN55+80DA70Oh4MxhjHWdRodHRVhtw64/TdcN/l3i4wJVub1eEVXs9HVwAcGMNOA4xjhAZGQQ6gaFCTzCJHQCF1d3a1tbQbDyHaAkRFgjHEcN+Tx3HTLXaqmJycnOhwxIUcNBfjxE8YIAu73BLITzevm0eVjsMqwplFjsF9yNXCeNkn3cARU4L0qWpSu3pgNiqphYAih3Xv2uwdHvAOEMLJTSoyx3++3WWzXz5v7l3ffFASeURYKlRzHu9yuiooaz5Bf4nmLxJ1sld/c39mmRJgiEwwGYW2aK89BO/2CSPQxdo3nMOENUVGRXT2999z3QHNL40j34BBGdshHKbVYLAN9nbNnzTRKUlAOEkJCMlVVtVlt06dNaWpu7e0ddPr8E+P5l5bbvz5WvedMiY+PMUQ7IogtMcaIMfHK1B+QA4GBL7/e9fGmT69Ye7gCCwT8/vETcg4f2CUIwt8LFcYQIAaMEIIRppT29w9UVJzGCFvNknuw98y39fUtHT5/AGOCADiOdHZ1Hzl6bGCwjyPkirUfMQGEkdfj3V68dcniBYqqEMJdTBYuJP8A7Pw5vtvtqThV5fX6jaYwSTRgBIFAwO/3q5oaFRmx/vW3P968yWIx6Tq9Yu1hREuIEOJxuR555JElixeEDtMppRhjBMAQXKxaEEIMQNd1q9VSMC2/qrK2t7dfVRWMEMHYFBbGERwIBvsGeo1GUdOGW3n9bxhuFAq1GZNT0u+841an0yUIgiAIPMcBgKZrjLELO9CF2gsjXdcFQZicPzEjM03TdJ0ywFjVNIRJa1u7fSTNn0tguBYIBewhr2fhkuVmc1haWtr0gqlLFi0oKMgnvMCAKYrKEYLQBbcAhDBQRhGgrKz0iAhb7ZmzQ0M+gecZg/aOzoT4hGAwKEnSSJOf72FkPhASpuu6oiigaYIxLH9y3l133nbz2tVms5kyqmk6If/DqgwIIZqmtbS29/T0t7a2t7Q0apr+5JNPWsLDh1+//yBG2EXCmBAiCILZbLZG2AWBO3L06E/ue7BgxnV/fvs9VVEFnqeU6rrOKAulQCEH1XQNYZSeljJu7Oi6b+tyc3KGhrxXo/cVEoALGRmlVNN0xlhYmMlit52tP/vgAw/PmrOgeNsOnuMFXtDOB5fzTaEL2RDz+XwpSYkpyck9vb0jbcJdGwLfQ2i+JUmyhNtKy0tXrrl5zU23V9ecFg0GgRc0Taf0/AoJVcoulzs9NTUoy7qu4yvKHa4xgRBCNEwmk8lk3PLpp4Wzi37xqyc7OjslURQEA2NUVVTKqD8Q6O8b0Cn1+/23rF0THx+vKJc5Rf0HEQiBUkoptdhsqqa8+PyLBTPm/vapdU1NzTzHGwwGjnA9Pb2Y48PtdrPZ7PUFGIOrD6TX4NbiDwyKECE4GJRlnz/K4ZhVWHjdnMLExMTBwSFN1zo6OsrLy0sOHQoEfFeWgf43WT/e3enzFwNVJeDzA2VYMJjCwnRNCwT8jDGjUcR4xCX8D0j5sS9/h2gAAGNM1/Xv/rx67eHHuHr8PYT0Dn1HCIfac9dw/H/w7fVrMOXfw38BFiUGov5uzbgAAAAASUVORK5CYII='
/** D-D: how many of a profile's sessions a click docks beside it. The tab strip
 *  scrolls horizontally past this; the cap only stops one click minting a
 *  hundred tiles. */
const DOCK_LIMIT = 10
/** Shorter needles stay local — below this a session sweep is all cost. */
const SEARCH_MIN_CHARS = 2
/** The pane's search is a two-stage thing: the box updates on every keystroke
 *  (an input that lags reads as broken) while the SWEEP — up to twenty-two
 *  stores, live and archived — only fires once typing pauses. Measured on the
 *  live roster: one sweep is ~0.1s of reads per profile, so a debounce is what
 *  keeps a nine-character keyword from costing nine sweeps. */
const SEARCH_DEBOUNCE_MS = 220
/** Body hits asked of the pane's own backend PER PROFILE. The endpoint's ceiling
 *  is 100; asking for 40 was the whole reason a session could be missing —
 *  BM25 ranks a chatty session's tool rows above the one chat the user meant,
 *  and 40 hits is three sessions' worth of noise. The pane groups these by
 *  session, so the number that matters is how many SESSIONS are reachable. */
const SEARCH_BODY_LIMIT = 100
/** Archived sessions swept for a TITLE match. They are invisible to
 *  `session.list`, so before this the only archived sessions a search could
 *  ever reach were ones the FTS body read happened to hit. */
const SEARCH_ARCHIVE_LIMIT = 60

/** Plugin ctx, captured at register() — `storage` is what outlives the window. */
let ctxRef = null

/** User pref: toast on new profile activity. Default OFF, like the Bots rail —
 *  a busy fleet turns toasts into a firehose, and the unread dot already
 *  carries the signal. The dot is NEVER gated on this. */
const $activityToasts = atom(false)

/** Sections: `{ sections: [{id,name}], members: {profile: sectionId},
 *  collapsed: [id] }`. Membership is a map here, so deleting a section cannot
 *  orphan anybody and nothing ever writes a profile. */
const EMPTY_SECTIONS = { collapsed: [], members: {}, order: {}, sections: [], sort: {} }

/** The four ways a scope can be ordered. `activity` is the default because that
 *  is what a roster is FOR — what moved last is what the user wants next.
 *  `manual` follows the order array the drag grip writes. */
const SORT_MODES = ['activity', 'name', 'sessions', 'manual']

const SORT_LABELS = {
  activity: 'Last activity',
  name: 'Name',
  sessions: 'Sessions',
  manual: 'Manual'
}
const $sections = atom(EMPTY_SECTIONS)
/** The rail's OWN folder order, as section ids.
 *
 *  Deliberately not `$sections.sections`: the rail draws Bot Mode's groups too,
 *  and those live in another document entirely. Re-ordering the rail must not
 *  rewrite (or adopt) sections the roster reads — it moves the column the user is
 *  dragging in, and nothing else (the user, 2026-12-03: "allow the re-sorting of
 *  folders"). An id that later disappears simply stops matching. */
const $railSectionOrder = atom([])
const RAIL_SECTION_ORDER_KEY = 'personae-rail-section-order-v1'

/** Session-name colors. A plain mirror is authoritative for non-React reads
 *  (`sessionColor`), the atom is what components subscribe to. */
let sessionColors = {}
const $sessionColors = atom({})

/** Profile → session-id list, written by dragging a session's own grip. It is
 *  a LOCAL preference: it changes nothing in core, it just remembers the order
 *  the user dragged the list into (the reviewer’s item 4, "re-sorting sessions"). */
let sessionOrder = {}
const $sessionOrder = atom({})

/** Profile → session SORT MODE. The reviewer, 2026-10-10: "allow sorting of sessions,
 *  manually, by last activity and others. That can be an option when
 *  right-clicking on a profile". A session belongs to a profile, so the profile
 *  is where its order is chosen — the same noun/verb rule the menus follow.
 *  `manual` is not a separate list: it means "follow the dragged order". */
const SESSION_SORT_KEY = 'messenger-session-sort-v1'
const SESSION_SORT_MODES = ['activity', 'manual', 'name', 'messages']
const SESSION_SORT_LABELS = {
  activity: 'Last activity',
  manual: 'Manual (drag)',
  name: 'Name',
  messages: 'Most messages'
}
let sessionSort = {}
const $sessionSort = atom({})

/** Profiles the user expanded into their sessions (name → true).
 *
 *  PERSISTED. This used to live in memory alone — the one view store the pane
 *  never handed to `ctxRef.storage` — so the user's expand/collapse work died
 *  with the module instance and the whole roster collapsed back. the user,
 *  2026-10-10: "If I expand all profiles to expose their sessions, after a while
 *  they all collapse again. Allow them to remain in the user's chosen state
 *  indefinitely." A view the user shaped by hand is theirs; it outlives the
 *  instance that drew it. */
const EXPANDED_KEY = 'messenger-expanded-v1'
let expandedProfiles = {}
const $expanded = atom({})

/** WHICH ROWS HE HAS ACTUALLY READ: `{stored id: activity ms at the moment he
 *  opened it}`.
 *
 *  Core's own `unread` flag is a `last_read_at` watermark, and the app does not
 *  keep it current for a session opened from a pane (the "Android" row sat under
 *  Unread with `last_read_at` nineteen days old, the user 2026-11-11). The divider
 *  asks one question — "has he opened this since its last activity?" — and the
 *  pane is the one surface that KNOWS when a row was opened, so it keeps that
 *  answer itself: a row is read once its activity is at or before the moment he
 *  opened it, and a later turn makes it unread again, which is the real point.
 */
let seenSessions = {}
const $seen = atom({})

/** `{stored id: opened-at ms}` — see OPENED_KEY. */
let openedSessions = {}
const $opened = atom({})

/** Only OPEN profiles are stored: closed is the default, so a blob holding
 *  `false` for every profile the user ever tried would be noise that grows with
 *  the roster. Anything truthy opens the row (`{zulu: 'yes'}` is a yes). */
function normalizeExpanded(value) {
  const out = {}

  if (value && typeof value === 'object') {
    for (const [name, open] of Object.entries(value)) {
      if (open) {
        out[String(name)] = true
      }
    }
  }

  return out
}

/** P7 list view: `null` is the roster; `{kind: 'all'|'archived', profile}` means
 *  the pane body is REPLACED by that profile's session list with a back button
 *  (the reviewer’s D-A). Deliberately transient, not persisted: a relaunch starts at
 *  the roster instead of stranding the user inside a drill-down. */
const $listView = atom(null)

/** WHICH BODY the one pane draws: `roster` (Personae — a profile per row, each
 *  with its own sessions) or `list` (Perso — every profile's sessions in one
 *  activity-ordered stream). The two used to be separate tabs; the user,
 *  2026-11-30: "include a button next to multi select to change the view between
 *  personae and perso" — one tab, one switch, because a second tab that only
 *  redraws the same pane is two doors to one room.
 *
 *  PERSISTED, unlike `$listView`: the choice is a preference about the pane
 *  itself, not a drill-down someone stumbled into. A user who lives in the flat
 *  list must not be handed the roster on every launch. */
/** The settings modal. Window-lifetime like `$listView`: a reload must not reopen
 *  a dialog. An ATOM rather than useState so the harness can open it — a static
 *  render has no click, and a dialog nobody can prove renders is a decoration. */
const $settingsOpen = atom(false)

/** The "new session on which profile?" dialog. Window-lifetime, like the rest. */
const $newSessionOpen = atom(false)

const VIEW_KEY = 'messenger-pane-view-v1'
const VIEW_MODES = ['roster', 'list']
/** Perso — the flat list of every profile's sessions, most recent first — is what
 *  a fresh install opens on (the user, 2026-12-03: "make perso, the session list, the
 *  default view when installing"). The roster is one click away and a stored choice
 *  always wins, so anyone already living in the roster keeps it. */
const DEFAULT_VIEW = 'list'
const $paneView = atom(DEFAULT_VIEW)

/** An unknown (or absent, or hand-edited) value lands on the default view — never
 *  on one that draws nothing. */
function normalizeView(raw) {
  return VIEW_MODES.includes(raw) ? raw : DEFAULT_VIEW
}

/** Flip the pane's body and remember it. The atom moves first so the pane
 *  redraws on the same tick; storage is the note to the next launch. */
function setPaneView(next) {
  const view = normalizeView(next)

  $paneView.set(view)

  try {
    ctxRef?.storage?.set?.(VIEW_KEY, view)
  } catch {
    // No storage: the choice holds for this window (see loadPrefs).
  }
}

/** WHICH PROFILE the flat list is narrowed to: `''` (every profile — the
 *  default) or one profile's name.
 *
 *  The desktop's own sidebar filters its session list by the profile avatars
 *  down its left edge, with an "All" disc above them (the user, 2026-12-01: "it's
 *  essentially a filter to only display the session from that profile, thus
 *  the 'all' on top"). Perso is the one body in this pane that draws EVERY
 *  profile's sessions, so it is the one body that needs the filter — the roster
 *  already separates profiles with a row each.
 *
 *  DEVICE-LOCAL, like the pane view and for the same reason: which profile
 *  THIS window is looking at says nothing about the phone or another machine.
 */
const PROFILE_FILTER_KEY = 'messenger-perso-profile-v1'
const $persoProfile = atom('')

/** Anything that is not a non-empty string means "every profile": a hand-edited
 *  store must never narrow the list to a profile that cannot be named. Pure. */
function normalizePersoProfile(raw) {
  return typeof raw === 'string' ? raw.trim() : ''
}

/** Narrow and remember. One function for both, so the disc that draws the
 *  selection and the preference the next launch reads can never disagree. */
function setPersoProfile(next) {
  const name = normalizePersoProfile(next)

  $persoProfile.set(name)

  try {
    ctxRef?.storage?.set?.(PROFILE_FILTER_KEY, name)
  } catch {
    // No storage: the filter holds for this window (see loadPrefs).
  }
}

/** The order the RAIL draws profiles in. Device-local, like the view and the
 *  filter: the faces down the left edge are a this-window arrangement.
 *
 *  the user, 2026-12-01: "in the vertical profile list, allow the user to long-press
 *  and drag a profile in order to change the sorting order". Long-press (not a
 *  plain drag) because the disc's own click is a FILTER — a drag must be a
 *  deliberate hold, or every accidental nudge would re-order the rail.
 *
 *  The store names profiles that may no longer exist. `orderProfiles` keeps the
 *  known ones in the saved order and appends the rest in the order the backend
 *  gave them, so a renamed or removed profile can never hide a real one. */
const PROFILE_ORDER_KEY = 'messenger-profile-order-v1'
const $profileOrder = atom([])

/** Anything that is not an array of non-empty strings is "no opinion". Pure. */
function normalizeProfileOrder(raw) {
  if (!Array.isArray(raw)) {
    return []
  }

  const out = []

  for (const value of raw) {
    const name = typeof value === 'string' ? value.trim() : ''

    if (name && !out.includes(name)) {
      out.push(name)
    }
  }

  return out
}

/** Rows in the saved order; anything the order does not name follows in the
 *  backend's own order. Pure, and stable for equal input. */
function orderProfiles(rows, order) {
  const byName = new Map((rows || []).map(row => [String(row?.name || ''), row]))
  const out = []

  for (const name of normalizeProfileOrder(order)) {
    const row = byName.get(name)

    if (row) {
      out.push(row)
      byName.delete(name)
    }
  }

  for (const row of rows || []) {
    if (byName.has(String(row?.name || ''))) {
      out.push(row)
      byName.delete(String(row?.name || ''))
    }
  }

  return out
}

/** Drop `name` next to `targetName` (before it, or after when `before` is
 *  false). Returns the full new order, unknown names included, so one write is
 *  the whole answer. Pure. */
function moveProfileOrder(order, rows, name, targetName, before = true) {
  const names = orderProfiles(rows, order).map(row => String(row.name))
  const from = names.indexOf(String(name))

  // Dropping a disc onto ITSELF is a no-op, not an append: without this the
  // target index is -1 after the splice and the row lands at the end.
  if (from < 0 || String(targetName) === String(name)) {
    return names
  }

  names.splice(from, 1)

  let to = targetName ? names.indexOf(String(targetName)) : names.length

  if (to < 0) {
    to = names.length
  } else if (targetName && !before) {
    to += 1
  }

  names.splice(to, 0, String(name))

  return names
}

/** One writer for the atom and the note to the next launch, so the rail's draw
 *  and the preference can never disagree. */
function setProfileOrder(next) {
  const order = normalizeProfileOrder(next)

  $profileOrder.set(order)

  try {
    ctxRef?.storage?.set?.(PROFILE_ORDER_KEY, order)
  } catch {
    // No storage: the order holds for this window (see loadPrefs).
  }
}

/** `{profile: sessions}` narrowed to one profile. An empty name is the WHOLE
 *  map, returned as given — "All" is not a copy, so the unfiltered list pays
 *  nothing for the filter existing. A name the map does not carry yields `{}`,
 *  which is the honest answer: this profile has no sessions in the page. Pure. */
function restrictByProfile(byProfile, name) {
  const key = normalizePersoProfile(name)

  if (!key) {
    return byProfile || {}
  }

  const list = byProfile?.[key]
  const out = {}

  if (Array.isArray(list) && list.length) {
    out[key] = list
  }

  return out
}

/** The light the "All" disc paints: the strongest state across every profile.
 *  Priority is `dotStateFor`'s — amber outranks emerald, and a merely running
 *  profile never lights the collective dot (the same rule the roster's
 *  aggregate follows). Counts are summed so the tooltip can say how much is
 *  waiting anywhere. Pure. */
function rollupOf(rollups) {
  const counts = { 'needs-input': 0, unread: 0, working: 0 }

  for (const rollup of rollups || []) {
    if (!rollup || !rollup.counts) {
      continue
    }

    counts['needs-input'] += Number(rollup.counts['needs-input']) || 0
    counts.unread += Number(rollup.counts.unread) || 0
    counts.working += Number(rollup.counts.working) || 0
  }

  const state = counts['needs-input'] ? 'needs-input' : counts.unread ? 'unread' : 'idle'

  // The pulse is how a merely RUNNING thing shows itself without a colour — the
  // profile rule, applied to a folder and to the All disc (see ROLLUP_DOT).
  return { state, count: counts['needs-input'] + counts.unread, counts, pulse: counts.working > 0 }
}

function railAllDot(dots, lights) {
  return rollupOf(Object.values(dots || {}))
}

/** A FOLDER's light: the most urgent light among the profiles it holds (the user,
 *  2026-12-03: "add a status dot to the folders as well, reflecting the most
 *  urgent dot"). The rule is the All disc's own, so the two can never disagree —
 *  amber outranks emerald, and a merely running profile only pulses. */
let railDotProbeLast = ''
let dotSweepRefusal = ''

/** WHAT an aggregate's light should be — decided, not derived from a colour map.
 *
 *  Three rules, in priority order (the user, 2026-10-11 and 2026-12-03):
 *
 *  1. A session WAITING on the user wins outright, and the pane paints that amber
 *     itself: `session.active_list` says so directly, so there is nothing to guess.
 *  2. A merely RUNNING session must never put a colour on a profile — it BREATHES
 *     instead (the 2026-10-11 directive). The pane paints that too, because core's
 *     own dot would paint the running session's accent.
 *  3. Otherwise the newest session decides, and CORE paints it: an unread one
 *     (a turn that finished while he was elsewhere) is emerald in the sidebar via
 *     markers no plugin can read — `last_read_at` is only written when a session is
 *     OPENED, so a store read sees zero unread while the row beside it is green.
 *
 *  `null` when the aggregate has no session at all: the caller paints neutral.
 */
function aggregatePaint(names, lights) {
  let waiting = ''
  let newest = ''
  let newestAt = -1
  let newestLive = ''

  for (const name of names || []) {
    const light = lights?.[name]

    if (!light) {
      continue
    }

    if (!waiting && light.waiting) {
      waiting = String(light.waiting)
    }

    if (light.newest && Number(light.newestAt || 0) > newestAt) {
      newest = String(light.newest)
      newestAt = Number(light.newestAt || 0)
      newestLive = String(light.newestLive || '')
    }
  }

  if (waiting) {
    return { mode: 'own', pulse: false, state: 'needs-input', witness: '' }
  }

  if (newest && LIVE_WORKING.has(newestLive)) {
    return { mode: 'own', pulse: true, state: 'idle', witness: '' }
  }

  if (newest) {
    return { mode: 'core', pulse: false, state: 'idle', witness: newest }
  }

  return null
}

/** One aggregate light — a disc in the rail, a profile row, a folder's face.
 *
 *  THE COLOUR IS CORE'S. A plugin cannot read the states `SessionStatusDot`
 *  paints: half of unread is the renderer's own finish markers, which live in
 *  per-window storage and reach no door a plugin can call, and the store's
 *  `last_read_at` watermark is only written when the user OPENS a session — so a
 *  turn that finishes while the app is open is emerald in the sidebar and
 *  invisible to every backend read. That is why an aggregate built on its own
 *  data showed nothing while three session rows were green beside it (the user,
 *  2026-12-03).
 *
 *  So the aggregate does not re-derive a colour. It names the session that most
 *  deserves the light (`aggregatePaint`) and hands that id to core's own
 *  `SessionStatusDot`. The aggregate then paints whatever that session's own row
 *  paints, by construction. The remaining error is one-sided — a session that is
 *  unread but is NOT the newest can be missed while the newest is read; showing a
 *  colour nothing pends on is impossible.
 */
function rollupLightNode({ bare = false, className, key, label, paint, rollup, slot = 'rail', title }) {
  const wrapper = bare
    ? cn('flex items-center justify-center', className)
    : cn('flex items-center justify-center size-2 rounded-full ring-2 ring-(--ui-bg-primary)', className)
  const witness = paint?.mode === 'core' ? String(paint.witness || '') : ''
  const state = paint?.state || (rollup?.state || 'idle')
  const marks =
    slot === 'row'
      ? { 'data-profile-dot': witness ? 'session' : state }
      : { 'data-rail-dot': witness ? 'session' : state }

  if (witness) {
    return jsx('span', {
      key,
      'aria-label': label || undefined,
      'data-witness': witness,
      ...marks,
      className: wrapper,
      children: jsx(SessionStatusDot, { storedSessionId: witness }),
      role: 'status',
      title: title || undefined
    })
  }

  // Painted here, never handed back to core: an idle aggregate must not let core
  // paint the profile's latest session (that is how blue came back on a profile
  // after it had been removed).
  return jsx('span', {
    key,
    'aria-hidden': 'true',
    'data-witness': '',
    ...marks,
    className: cn(wrapper, ROLLUP_DOT[state], (paint?.pulse ?? rollup?.pulse) && state === 'idle' && 'animate-pulse')
  })
}

function folderRollup(rows, dots) {
  return rollupOf((rows || []).map(row => dots?.[row.name]))
}

/** A disc's tooltip: the profile's name, then what its light means — and the
 *  breakdown only when the light cannot say it alone (the roster row's rule).
 *  Two texts for one control must never be told apart by the reader either, so
 *  this is also the `aria-label`. Pure. */
function railTitle(label, rollup, t) {
  const base = String(label || '')

  if (!rollup) {
    return base
  }

  const light = t(DOT_TITLE_KEY[rollup.state] || 'dotIdle')

  if (!rollup.count || rollup.count < 2) {
    return `${base} — ${light}`
  }

  return `${base} — ${light} — ${t(
    'dotSummary',
    rollup.counts['needs-input'],
    rollup.counts.working,
    rollup.counts.unread
  )}`
}

/** What the search BOX shows, keystroke by keystroke. Split from the needle the
 *  sweep uses (below) so the input never lags: writing the box and scheduling
 *  the work are two different jobs, and this pane renders them separately.
 *  Transient like `$listView` — a reload starts with an empty box. */
const $searchInput = atom('')
/** The SETTLED needle: what `searchInSessions` is actually run against, written
 *  only by `scheduleSearch` once typing pauses. An explicit query is the user's
 *  strongest statement about what they want to see, which is why it outranks
 *  the roster's filters and a profile's expanded list (see `visibleRows`). */
const $searchQuery = atom('')
/** How the search went, for the one case that must never be silent: if the
 *  pane's backend is missing or refuses, the sweep is TITLES ONLY and the pane
 *  has to say so. Before this, a dead backend and "no match" drew the same
 *  screen — which is exactly how "search is not working" stays undiagnosable. */
const $searchHealth = atom({ failed: [], unavailable: false })
let searchTimer = null

/** The pending "Archive all up to this point" cut: `{anchorIds, entries,
 *  profile}`, or null. Transient like `$listView` — a reload never resumes a
 *  half-confirmed bulk verb.
 *
 *  It is an ATOM rather than a `useState` for one reason: the confirmation is
 *  drawn UNDER the row it was opened on (The reviewer, 2026-11-03), so the row that
 *  hosts it is a different component from the one that opens it — and the
 *  harness has to be able to arm a cut to prove where the bar lands. */
const $archiveCut = atom(null)

/** Debounce the sweep, not the box. Below the minimum needle the query is
 *  cleared at once (no timer left armed to fire a stale search later). Pure
 *  except for the two atoms and the one timer — the harness pins both halves. */
function scheduleSearch(value) {
  const next = String(value ?? '')

  $searchInput.set(next)

  if (searchTimer) {
    clearTimeout(searchTimer)
    searchTimer = null
  }

  if (next.trim().length < SEARCH_MIN_CHARS) {
    $searchQuery.set('')

    return ''
  }

  searchTimer = setTimeout(() => {
    searchTimer = null
    $searchQuery.set(next)
  }, SEARCH_DEBOUNCE_MS)

  return next
}
/** The pane's refetch lever: the routines query is keyed on the epoch, so a
 *  pause / resume / delete / create asks for fresh data without a query client
 *  the plugin SDK does not hand out. */
const $routinesEpoch = atom(0)
// NOTE: this atom is now written by the LEFT pane (clicking a profile selects
// it), which is what the tiles follow. See setRoutineProfile's callers.

/** Which profile's jobs (and screen) the right-hand tile shows. null = the
 *  first profile that actually has a schedule. Transient by design: a relaunch
 *  re-derives it instead of pinning a profile the user may have forgotten. */
const $routineProfile = atom(null)

/** TEMPORARY: shows what a drop resolved to, in the pane, so a real-window
 *  gesture can be diagnosed without devtools. Flip to false to silence it. */
// OFF — a flip to `true` re-enables the on-screen drag logger for a debugging
// round. It must never ship on: the logger is a line of text ABOVE the list in a
// flex column, so every click changed its length, changed its line count, and
// reflowed the whole list under the pointer. The reviewer, 2026-10-10: "the problem is
// the logger 'drag session'. that changes with each click and moves the list".
// Changing text belongs at the BOTTOM of a list, or nowhere.
const DND_TRACE = false

function bumpRoutines() {
  $routinesEpoch.set($routinesEpoch.get() + 1)
}

function setRoutineProfile(name) {
  $routineProfile.set(name)
}

/** Profile → the `last_active` (seconds) already accounted for. Seeded on the
 *  first poll, so a fresh mount never marks ancient history unread. */
let watermarks = new Map()
let watermarksSeeded = false
/** Profile → preview already toasted, so one preview toasts once. */
const lastToastedPreview = new Map()

// ── persisted state ─────────────────────────────────────────────────────────

function loadPrefs() {
  try {
    const store = ctxRef?.storage

    $activityToasts.set(Boolean(store?.get?.(TOASTS_KEY, false)))
    // Device-local like the toasts: which view THIS window opens on says
    // nothing about the phone or another machine (the shared document carries
    // state both surfaces can author — see the shared-state keys note).
    $paneView.set(normalizeView(store?.get?.(VIEW_KEY, DEFAULT_VIEW)))
    // The rail's filter, device-local for the same reason: which profile THIS
    // window is reading says nothing about the phone. A stored name that no
    // longer exists is kept as-is and resolves to "All" at draw time (see the
    // pane), so a profile coming back restores the filter with it.
    $persoProfile.set(normalizePersoProfile(store?.get?.(PROFILE_FILTER_KEY, '')))
    // The rail's profile order: written by every drag since it existed, never
    // read back on load — so a restart shuffled the column (the user, 2026-12-03:
    // "profile order inside or outside folders should be saved between sessions").
    // One order covers both: the same list places a profile inside its folder.
    $profileOrder.set(normalizeProfileOrder(store?.get?.(PROFILE_ORDER_KEY, [])))
    // …and the sections' fold state, which had the same write-without-read shape.
    {
      const raw = store?.get?.(BUCKET_FOLDS_KEY, {})
      $bucketFolds.set(raw && typeof raw === 'object' ? raw : {})
    }
    applyPref(SECTIONS_KEY, store?.get?.(SECTIONS_KEY, EMPTY_SECTIONS))
    // The rail's own folder order (see $railSectionOrder): device-local, like the
    // filter and the view — a column arrangement says nothing about the phone.
    {
      const raw = store?.get?.(RAIL_SECTION_ORDER_KEY, [])
      $railSectionOrder.set((Array.isArray(raw) ? raw : []).map(String).filter(Boolean))
    }
    applyPref(COLORS_KEY, store?.get?.(COLORS_KEY, {}))
    applyPref(SESSION_ORDER_KEY, store?.get?.(SESSION_ORDER_KEY, {}))
    applyPref(SESSION_SORT_KEY, store?.get?.(SESSION_SORT_KEY, {}))
    applyPref(SESSION_GROUPS_KEY, store?.get?.(SESSION_GROUPS_KEY, {}))
    // Which profiles have already carried hand-made chrome onto projects. A
    // plain `{profile: true}` map; anything else reads as "not yet".
    {
      const raw = store?.get?.(PROJECT_GROUPS_MIGRATED_KEY, {})
      const migrated = {}

      if (raw && typeof raw === 'object') {
        for (const [profile, done] of Object.entries(raw)) {
          if (profile && done === true) {
            migrated[String(profile)] = true
          }
        }
      }

      projectGroupsMigrated = migrated
    }
    applyPref(HIDDEN_KEY, store?.get?.(HIDDEN_KEY, {}))
    applyPref(APROPOS_KEY, store?.get?.(APROPOS_KEY, {}))
    // The clean slate, once. Both documents go: a group with no sessions and an
    // Apropos link pointing at nothing are the two halves of the same mess.
    if (store && shouldResetGroups(store.get?.(GROUPS_RESET_KEY, false))) {
      sessionGroups = {}
      $sessionGroups.set({})
      $apropos.set({})
      persist(SESSION_GROUPS_KEY, {})
      persist(APROPOS_KEY, {})
      persist(GROUPS_RESET_KEY, true)
    }

    expandedProfiles = normalizeExpanded(store?.get?.(EXPANDED_KEY, {}))
    $expanded.set(expandedProfiles)
    seenSessions = normalizeSeen(store?.get?.(SEEN_KEY, {}))
    $seen.set(seenSessions)
    // …and when the pane was last watching, so a run that happened while the app
    // was closed is still unread when it comes back.
    lastPollAt = Number(store?.get?.(LAST_POLL_KEY, 0)) || 0
    lastPollWritten = lastPollAt
    openedSessions = normalizeSeen(store?.get?.(OPENED_KEY, {}))
    $opened.set(openedSessions)
  } catch {
    // No storage: prefs hold for this window only, which beats throwing.
  }
}

/** One SHARED pref's stored value → the in-memory copy and its atom, through
 *  the same normalize* the pane always used. loadPrefs and the server sync's
 *  adopt path both come through here, so a value from another machine can
 *  never take a shape a value from this machine's storage could not. Device-
 *  local prefs (toasts, expanded) are deliberately absent: nothing remote may
 *  set them. Returns false for a key it does not own. */
function applyPref(key, raw) {
  if (key === SECTIONS_KEY) {
    $sections.set(normalizeSections(raw ?? EMPTY_SECTIONS))
  } else if (key === COLORS_KEY) {
    sessionColors = normalizeColors(raw ?? {})
    $sessionColors.set(sessionColors)
  } else if (key === SESSION_ORDER_KEY) {
    sessionOrder = normalizeSessionOrder(raw ?? {})
    $sessionOrder.set(sessionOrder)
  } else if (key === SESSION_SORT_KEY) {
    sessionSort = normalizeSessionSort(raw ?? {})
    $sessionSort.set(sessionSort)
  } else if (key === SESSION_GROUPS_KEY) {
    sessionGroups = normalizeSessionGroups(raw ?? {})
    $sessionGroups.set(sessionGroups)
  } else if (key === HIDDEN_KEY) {
    hiddenSessions = normalizeHidden(raw ?? {})
    $hiddenSessions.set(hiddenSessions)
  } else if (key === APROPOS_KEY) {
    aproposLinks = normalizeApropos(raw ?? {})
    $apropos.set(aproposLinks)
  } else {
    return false
  }

  return true
}

/** Profile → session ids. Malformed entries fall out, so a hand-edited store
 *  cannot make a profile's whole session list vanish. */
function normalizeSessionOrder(raw) {
  const out = {}

  if (raw && typeof raw === 'object') {
    for (const [profile, list] of Object.entries(raw)) {
      const ids = (Array.isArray(list) ? list : []).map(String).filter(Boolean)

      if (profile && ids.length) {
        out[String(profile)] = ids
      }
    }
  }

  return out
}

/** Profile → sort mode. An unknown mode falls out, so a hand-edited (or older)
 *  store lands on the default instead of on a mode that sorts by nothing. */
function normalizeSessionSort(raw) {
  const out = {}

  if (raw && typeof raw === 'object') {
    for (const [profile, mode] of Object.entries(raw)) {
      if (profile && SESSION_SORT_MODES.includes(mode)) {
        out[String(profile)] = mode
      }
    }
  }

  return out
}

/** A saved session order, applied: the ids the order has never seen come FIRST,
 *  in the recency order the roster handed over; the ids it knows then follow in
 *  their saved sequence.
 *
 *  Fresh-first is not a style choice, it is what keeps a new session VISIBLE.
 *  The inline list stops at `SESSIONS_PER_PROFILE`, so an unpositioned session
 *  parked at the end of a saved order longer than the page is cut off the page
 *  entirely — the profile drew ten old rows and the conversation the user had
 *  open was nowhere in the list, while "View all" (which applies no order at
 *  all) showed it first. The reviewer, 2026-10-10: "the session called 'Plan Hermes
 *  Desktop plugin with merged sessions' is not showing up in the main view
 *  (underneath the profile), but it is the first result when I click 'View all'".
 *  Every id the order names still wins; a new arrival just cannot be swallowed
 *  by the tail. */
function applySessionOrder(sessions, order) {
  const list = Array.isArray(sessions) ? sessions : []
  const rank = new Map((Array.isArray(order) ? order : []).map((id, index) => [String(id), index]))

  if (!rank.size) {
    return list
  }

  const known = list.filter(session => rank.has(String(session?.id)))
  const fresh = list.filter(session => !rank.has(String(session?.id)))

  return [
    ...fresh,
    ...known.sort((left, right) => rank.get(String(left.id)) - rank.get(String(right.id)))
  ]
}

/**
 * The session order a drop writes: the list the pane is DISPLAYING — the
 * profile's sessions from `session.list` (`byProfile[profile]`), with any saved
 * order already applied — re-sorted to the slot the insertion bar showed.
 *
 * Reading the roster row instead is the bug this exists to kill. The roster's
 * `profiles.list` payload carries `last_session` / `worker_session` and NO
 * `sessions` array (`tui_gateway/methods_profiles.py`), so `applySessionOrder`
 * was handed `undefined`, returned `[]`, and the write became an empty order —
 * the move did nothing at all while the preview drew perfectly. the user,
 * 2026-10-10: "it shows the preview, but it doesn't apply the move".
 */
function nextSessionIds(displayed, order, dragged, onto, side) {
  return placeNames(
    applySessionOrder(displayed, order).map(session => String(session?.id || '')),
    dragged,
    onto,
    side
  )
}

/** Commit a session drag, and remember it. */
function setSessionOrder(profile, ids) {
  sessionOrder = { ...sessionOrder, [String(profile)]: (ids || []).map(String) }
  $sessionOrder.set(sessionOrder)
  persist(SESSION_ORDER_KEY, sessionOrder)
  // A drag IS a choice of order (the reviewer’s DnD answer 2: "just add a \"manual
  // sorting\" to the list of options"). Without this the dragged order would sit
  // under a list still sorted by recency, and the row would snap back on the
  // next 5s poll.
  setSessionSort(profile, 'manual')
}

/** Remember a profile's session sort mode. */
function setSessionSort(profile, mode) {
  const scope = String(profile || '')

  if (!scope || !SESSION_SORT_MODES.includes(mode)) {
    return
  }

  sessionSort = { ...sessionSort, [scope]: mode }
  $sessionSort.set(sessionSort)
  persist(SESSION_SORT_KEY, sessionSort)
}

/** The mode a profile is ACTUALLY sorted by. Absent mode + a dragged order reads
 *  as `manual`: that is what the saved order means, and it is what the build
 *  before modes did with it — a user who dragged rows yesterday must not open
 *  the pane today to find them re-sorted by recency. */
function sessionSortMode(profile) {
  const stored = sessionSort?.[String(profile)]

  if (SESSION_SORT_MODES.includes(stored)) {
    return stored
  }

  const order = sessionOrder?.[String(profile)]

  return Array.isArray(order) && order.length ? 'manual' : 'activity'
}

/** Order one profile's sessions. Pure. `activity` keeps the order the gateway
 *  handed over — it already sorts by last active, and the compact row carries no
 *  timestamp for it, so re-sorting here would be guesswork. Every other mode is
 *  a TOTAL order (id as the tiebreak): a sort that reshuffles equal rows on each
 *  poll reads as activity that never happened. */
function sortProfileSessions(sessions, mode, order) {
  const list = Array.isArray(sessions) ? [...sessions] : []
  const title = session => sessionLabel(session) || String(session?.id || '')
  const byTitle = (a, b) => title(a).localeCompare(title(b)) || String(a?.id || '').localeCompare(String(b?.id || ''))

  if (mode === 'manual') {
    return applySessionOrder(list, order)
  }

  if (mode === 'name') {
    return list.sort(byTitle)
  }

  if (mode === 'messages') {
    const count = session => Number(session?.message_count ?? session?.messages ?? 0) || 0

    return list.sort((a, b) => count(b) - count(a) || byTitle(a, b))
  }

  return list
}

/** Both sides of an Apropos link in ONE list. The reviewer, 2026-10-10: "don't hide or
 *  make the parent session go away from the list, they should both be shown".
 *
 *  Core decides the visibility — a seeded child is only listable while its row
 *  carries `model_config._branched_from` (`_LISTABLE_CHILD_SQL`,
 *  hermes_state_common.py), and a compacted chain collapses to its root — so the
 *  pane does not ask core twice. It knows every child IT created, so the parent
 *  keeps the position the list gave it and each child is attached directly under
 *  it. A child core already lists is skipped, never drawn twice. */
function withAproposChildren(sessions, links, profile) {
  const list = Array.isArray(sessions) ? sessions : []
  const slice = links?.[String(profile || '')] || {}
  // Every id any row in the page answers to — NOT the raw ids. The child is
  // listed as its current lineage TIP, so a store keyed by the id it was created
  // under would synthesize a SECOND row for a chat that is right there.
  const present = rowIdSet(list)
  const out = []

  for (const session of list) {
    out.push(session)
    const ids = rowIdentities(session)
    const parent = String(session?.id || '')

    if (!parent) {
      continue
    }

    for (const [childId, entry] of Object.entries(slice)) {
      if (!entry?.parent || present.has(childId) || !ids.has(String(entry.parent))) {
        continue
      }

      present.add(childId)
      out.push({
        id: childId,
        message_count: 0,
        preview: '',
        resolved_id: childId,
        title: `Apropos: ${String(entry?.label || parent)}`,
        ...(entry?.at ? { last_active: Math.floor(Number(entry.at) / 1000) } : {})
      })
    }
  }

  return out
}

// ── session groups (inside one profile) ─────────────────────────────────────
//
// The reviewer, 2026-10-09: "allow manual session grouping from within a profile, so
// the user can group different sessions that are about the same topic/project."
// So: sessions stay one list per profile, but the user can file them under a
// named heading. Shape — { [profile]: { collapsed:[id], groups:[{id,name}],
// members:{ [storedId]: id }, order:[id] } }. Ungrouped is the ABSENCE of a
// membership, never a sentinel id, which is why deleting a group drops its
// sessions back into the flat list instead of taking them with it.

const SESSION_GROUPS_KEY = 'messenger-session-groups-v1'
/** Sessions the user hid FROM THIS PANE. The reviewer, 2026-10-10: "Allow hiding, but
 *  hiding only hides it from view in the Messenger tab, not from Sessions."
 *  So this is a pane-local view filter and nothing else: no RPC, no archive, no
 *  write to core state. The Sessions tab (and every other picker) keeps showing
 *  the session, and the filter is reversible from the row menu. Shape —
 *  { [profile]: [storedId, ...] }. */
const HIDDEN_KEY = 'messenger-hidden-v1'

let hiddenSessions = {}
const $hiddenSessions = atom({})

function normalizeHidden(raw) {
  const out = {}

  if (raw && typeof raw === 'object') {
    for (const [profile, list] of Object.entries(raw)) {
      const ids = (Array.isArray(list) ? list : []).map(String).filter(Boolean)

      if (profile && ids.length) {
        out[String(profile)] = [...new Set(ids)]
      }
    }
  }

  return out
}

function hiddenFor(profile) {
  return hiddenSessions[String(profile)] || []
}

/** Bring every hidden session of one profile back. Hiding is one click, so
 *  unhiding everything has to be cheaper than unhiding them one by one. */
function unhideAll(profile) {
  const key = String(profile)
  const state = { ...hiddenSessions }

  delete state[key]
  hiddenSessions = state
  $hiddenSessions.set(state)
  persist(HIDDEN_KEY, state)
}

function setSessionHidden(profile, storedId, hidden) {
  const key = String(profile)
  const id = String(storedId)
  const current = hiddenFor(key)
  const next = hidden ? [...new Set([...current, id])] : current.filter(entry => entry !== id)
  const state = { ...hiddenSessions }

  if (next.length) {
    state[key] = next
  } else {
    delete state[key]
  }

  hiddenSessions = state
  $hiddenSessions.set(state)
  persist(HIDDEN_KEY, state)
}

let sessionGroups = {}
const $sessionGroups = atom({})

/** Profile → session groups. Malformed groups fall out, and a membership
 *  pointing at a group that no longer exists reads as ungrouped rather than
 *  resurrecting a dead heading. */
function normalizeSessionGroups(raw) {
  const out = {}

  if (!raw || typeof raw !== 'object') {
    return out
  }

  for (const [profile, value] of Object.entries(raw)) {
    if (!profile || !value || typeof value !== 'object') {
      continue
    }

    const groups = []
    const seen = new Set()

    for (const entry of Array.isArray(value.groups) ? value.groups : []) {
      const id = String(entry?.id || '').trim()
      const name = String(entry?.name || '').trim()

      if (!id || !name || seen.has(id)) {
        continue
      }

      seen.add(id)
      // A group's color is user data that ends up inside a CSS color function
      // (`profileColorSoft` → `color-mix(in srgb, <color> 22%, transparent)`), so
      // it is validated against the app's own palette on the way IN AND OUT of
      // storage: anything outside it is dropped, never handed to the stylesheet.
      const color = PROFILE_SWATCHES.includes(String(entry?.color || '')) ? String(entry.color) : null

      groups.push({ apropos: entry?.apropos === true, id, name, color })
    }

    const members = {}

    if (value.members && typeof value.members === 'object') {
      for (const [session, groupId] of Object.entries(value.members)) {
        if (seen.has(String(groupId))) {
          members[String(session)] = String(groupId)
        }
      }
    }

    const order = (Array.isArray(value.order) ? value.order : [])
      .map(String)
      .filter(id => seen.has(id))
      .filter((id, index, list) => list.indexOf(id) === index)

    for (const group of groups) {
      if (!order.includes(group.id)) {
        order.push(group.id)
      }
    }

    const collapsed = (Array.isArray(value.collapsed) ? value.collapsed : [])
      .map(String)
      .filter(id => seen.has(id))

    out[String(profile)] = { collapsed, groups, members, order }
  }

  return out
}

/** One profile's slice, always a full shape — every reader gets arrays. */
function profileSessionGroups(state, profile) {
  const value = state?.[String(profile)]

  return {
    collapsed: value?.collapsed || [],
    groups: value?.groups || [],
    members: value?.members || {},
    order: value?.order || []
  }
}

// ── project boxes (2.4.0: groups ARE projects) ──────────────────────────────
//
// the user, 2026-11-30: "Make sure the groups are mirrored from the actual desktop,
// rather than creating different types of groups." The desktop has ONE session
// grouping — the backend project tree (`projects.tree`) — so the pane derives
// its boxes from that tree instead of authoring membership by hand. This section
// is the pure half: tree → `{groups, members, order, collapsed}`. Chrome (the
// colour, the collapse, the display order and the `apropos` mark) is the only
// thing the store still owns, and it is keyed by PROJECT ID now.
//
// The document key and shape do NOT change: `messenger-session-groups-v1` is
// what Personae Mobile renders, so writing the same shape from the tree is what
// keeps the phone and the desktop agreeing with no phone change at all. The pane
// is the WRITER of that document, never the author of its membership.

const NO_PROJECT_ID = '__no_project__'
const NO_PROJECT_LABEL = 'Home'
/** Which profiles have already carried their hand-made chrome onto projects.
 *  One-shot per profile, so a legacy group is never replayed after the first
 *  tree read (the derived document IS the migration's result). Device-local:
 *  the document itself is what syncs, and a second machine sees it already
 *  keyed by project id. */
const PROJECT_GROUPS_MIGRATED_KEY = 'messenger-project-groups-migrated-v1'
/** One-shot: the group documents were full of boxes nobody made (project paths
 *  mirrored in on every poll — "hermes-webui", "workspace", ".hermes"). the user,
 *  2026-12-03: "Reset all sessions groups. I will create new ones from scratch."
 *  Runs once per device, then never again: a reset the user did not ask for must
 *  not come back on the next launch. */
const GROUPS_RESET_KEY = 'personae-groups-reset-2026-12-03'

/** The reset is DONE once, and only a stored `true` may say so: a missing key, a
 *  null or any other shape means the wipe is still owed. Pure, so the rule is
 *  pinned rather than inferred from a call site. */
function shouldResetGroups(stored) {
  return stored !== true
}
let projectGroupsMigrated = {}
/** Project id → the cwd `session.workspace.move` needs, per profile. Filled from
 *  the same tree read that derives the boxes, so the "Move to project" verb
 *  never has to guess a path. */
let projectCwds = {}

/** The tree as boxes: `{id, label, cwd, isNoProject, lastActive, sessionIds}`,
 *  deduped, with Home forced LAST. The backend puts Home first and omits it when
 *  empty; the pane always draws it last and always draws it, because it is the
 *  one box the user cannot create, rename or delete. Pure. */
function projectTreeNodes(tree) {
  const out = []
  const seen = new Set()

  for (const raw of Array.isArray(tree?.projects) ? tree.projects : []) {
    const id = String(raw?.id || '')

    if (!id || seen.has(id)) {
      continue
    }

    seen.add(id)
    out.push({
      cwd: String(raw?.path || raw?.repos?.[0]?.path || ''),
      id,
      isNoProject: id === NO_PROJECT_ID || raw?.isNoProject === true,
      label: String(raw?.label || (id === NO_PROJECT_ID ? NO_PROJECT_LABEL : id)),
      lastActive: Number(raw?.lastActive) || 0,
      sessionIds: (Array.isArray(raw?.sessionIds) ? raw.sessionIds : []).map(String).filter(Boolean)
    })
  }

  // No synthetic "Home" bucket (the user, 2026-12-03: "no more 'home' groups"). A
  // session with no project is simply not in a box; inventing a group for it put a
  // permanent, unnameable bucket at the end of every list of real ones.
  return out.filter(node => !node.isNoProject)
}

/** Which project owns each loaded ROW. The backend serves session ids as the
 *  sessions had them when the tree was built, and a compaction mints a fresh tip
 *  since — so a row is claimed when ANY id in its lineage (`id`, `resolved_id`,
 *  `_lineage_root_id`, `_lineage_ids`) is one of the project's `sessionIds`.
 *  Never a raw string compare: that bug has bitten this file before. Pure. */
function projectClaims(nodes, sessions) {
  const claims = new Map(nodes.map(node => [node.id, new Set(node.sessionIds)]))
  const byProject = {}
  const owner = {}

  for (const session of Array.isArray(sessions) ? sessions : []) {
    const key = String(session?.id || '')

    if (!key) {
      continue
    }

    let hit = ''

    for (const node of nodes) {
      const ids = claims.get(node.id)

      for (const id of rowIdentities(session)) {
        if (ids.has(id)) {
          hit = node.id

          break
        }
      }

      if (hit) {
        break
      }
    }

    if (hit) {
      owner[key] = hit
      byProject[hit] = [...(byProject[hit] || []), key]
    }
  }

  return { byProject, owner }
}

/** Carry one legacy hand-made group's chrome onto a project. The rule, from the
 *  brief: exactly one project among its old members → that project; several →
 *  the project of the MAJORITY, ties to the project of the most recently active
 *  member; none → the group simply disappears (its sessions are drawn in their
 *  real box anyway). Mutates the `chrome` map and `order` list on purpose —
 *  they are the two pieces of state the caller then renders. Pure otherwise. */
function carryLegacyChrome({ chrome, legacy, nodes, old, order, owner, sessions }) {
  const nodeOf = id => nodes.find(node => node.id === id) || null
  const rowFor = storedId =>
    (Array.isArray(sessions) ? sessions : []).find(row => rowIdentities(row).has(String(storedId))) || null

  for (const group of legacy) {
    if (!group?.id || chrome.has(group.id)) {
      continue
    }

    const tally = new Map()
    const activity = new Map()

    for (const [storedId, groupId] of Object.entries(old.members)) {
      if (groupId !== group.id) {
        continue
      }

      const row = rowFor(storedId)
      // Resolve through the ROW's identity set (the owner map was built that
      // way), then through the tree's own claim for the stored id. A member
      // whose row is gone still lands if the tree itself still claims it.
      let target = row ? owner[String(row.id)] || '' : ''

      if (!target) {
        const holder = nodes.find(node => node.sessionIds.includes(String(storedId)))

        target = holder?.id || ''
      }

      if (!target) {
        continue
      }

      tally.set(target, (tally.get(target) || 0) + 1)

      const when = Number(row?.last_active || row?.started_at) || Number(nodeOf(target)?.lastActive) || 0

      activity.set(target, Math.max(activity.get(target) || 0, when))
    }

    if (!tally.size) {
      continue
    }

    let best = ''
    let count = -1

    for (const [project, hits] of tally) {
      if (hits > count) {
        best = project
        count = hits
      }
    }

    // A tie goes to the project of the most recently active MEMBER — only among
    // the projects that actually tie, so a busy third project cannot decide.
    const tied = [...tally.entries()].filter(([, hits]) => hits === count).map(([project]) => project)

    if (tied.length > 1) {
      best = tied.slice().sort((a, b) => (activity.get(b) || 0) - (activity.get(a) || 0))[0] || best
    }

    const target = best

    if (!target || chrome.has(target)) {
      continue
    }

    chrome.set(target, {
      apropos: group.apropos === true,
      color: PROFILE_SWATCHES.includes(String(group.color || '')) ? String(group.color) : null,
      collapsed: old.collapsed.includes(group.id),
      order: old.order.indexOf(group.id)
    })

    if (!order.includes(target)) {
      order.push(target)
    }
  }
}

/** Tree + the stored document → the document the tree says it should be. Pure,
 *  so the harness pins the membership, the Home-last rule, the chrome carry and
 *  the one-shot migration without a DOM.
 *
 *  Returns `null` when the tree is unreadable: an empty answer must never wipe
 *  the boxes a user can still see. */
function deriveProjectGroups({ migrated = false, sessions, slice, tree }) {
  const projects = Array.isArray(tree?.projects) ? tree.projects : []

  if (!projects.length) {
    return null
  }

  const nodes = projectTreeNodes(tree)
  const { byProject, owner } = projectClaims(nodes, sessions)
  const known = new Set(nodes.map(node => node.id))
  const old = {
    collapsed: Array.isArray(slice?.collapsed) ? slice.collapsed.map(String) : [],
    groups: Array.isArray(slice?.groups) ? slice.groups : [],
    members: slice?.members && typeof slice.members === 'object' ? slice.members : {},
    order: Array.isArray(slice?.order) ? slice.order.map(String) : []
  }
  const chrome = new Map()
  const legacy = []

  for (const group of old.groups) {
    const id = String(group?.id || '')

    if (!id) {
      continue
    }

    if (known.has(id)) {
      chrome.set(id, {
        apropos: group.apropos === true,
        collapsed: old.collapsed.includes(id),
        color: PROFILE_SWATCHES.includes(String(group.color || '')) ? String(group.color) : null,
        order: old.order.indexOf(id)
      })
    } else if (!migrated) {
      legacy.push(group)
    }
  }

  // Saved order first (the user's own arrangement), then backend order for
  // everything the saved order has never seen — a new project lands at the end
  // of the boxes rather than jumping to the top.
  const order = []

  if (!migrated) {
    carryLegacyChrome({ chrome, legacy, nodes, old, order, owner, sessions })
  }

  // A box exists to HOLD sessions (the user, 2026-12-01: "The is still a list of
  // groups that have 0 sessions inside. Where did they come from?"). They came
  // from `projects.tree`, which lists every project the desktop knows — including
  // ones with nothing filed — and this pane turned each into an empty box. A box
  // is drawn only while it holds something; Home is drawn when it holds something
  // too, because an empty Home is just the absence of a project.
  const holds = id => (byProject[id] || []).length > 0

  for (const id of old.order) {
    if (known.has(id) && !order.includes(id) && holds(id)) {
      order.push(id)
    }
  }

  for (const node of nodes) {
    if (!order.includes(node.id) && holds(node.id)) {
      order.push(node.id)
    }
  }

  const groups = order.map(id => {
    const node = nodes.find(entry => entry.id === id)
    const held = chrome.get(id) || {}

    return { apropos: held.apropos === true, color: held.color || null, id, name: node?.label || id }
  })
  const collapsed = order.filter(id => chrome.get(id)?.collapsed === true)
  const members = {}

  for (const id of order) {
    for (const rowId of (byProject[id] || []).slice().sort()) {
      members[rowId] = id
    }
  }

  return { collapsed, groups, members, order }
}

/** The document the pane would WRITE vs the one it has. Deep and stable: groups
 *  and members are compared in sorted order, so a tree that reorders two
 *  projects without changing a membership does not rewrite the phone's
 *  document on every poll. Pure. */
function sameProjectGroups(left, right) {
  const canon = value =>
    JSON.stringify({
      collapsed: [...new Set((value?.collapsed || []).map(String))].sort(),
      groups: (value?.groups || [])
        .map(group => [String(group.id), String(group.name || ''), String(group.color || ''), group.apropos === true])
        .sort(),
      members: Object.entries(value?.members || {})
        .map(([session, project]) => [String(session), String(project)])
        .sort(),
      order: (value?.order || []).map(String)
    })

  return canon(left) === canon(right)
}

/** Remember where each project lives, so a move has a cwd to hand over. */
function rememberProjectCwds(profile, tree) {
  const key = String(profile)
  const map = { ...(projectCwds[key] || {}) }

  for (const node of projectTreeNodes(tree)) {
    if (node.cwd) {
      map[node.id] = node.cwd
    }
  }

  projectCwds = { ...projectCwds, [key]: map }
}

function projectCwdFor(profile, projectId) {
  return projectCwds[String(profile || '')]?.[String(projectId || '')] || ''
}

function projectGroupsMigratedFor(profile) {
  return projectGroupsMigrated[String(profile || '')] === true
}

function markProjectGroupsMigrated(profile) {
  const key = String(profile || '')

  if (!key || projectGroupsMigrated[key] === true) {
    return
  }

  projectGroupsMigrated = { ...projectGroupsMigrated, [key]: true }
  persist(PROJECT_GROUPS_MIGRATED_KEY, projectGroupsMigrated)
}

/** Recompute every readable profile's document and write ONCE, only when
 *  something actually changed. Called on the same poll as the session load
 *  (see MessengerPane) — a write per poll is a document that never settles and
 *  a phone that re-syncs forever. Returns whether anything was written. */
/** Kept as the record of what this pane no longer does, and as the seam the
 *  harness pins: projectGroups must never be derived into the group document.
 *  A no-op by design — see the call site's note. */
function useNoProjectGroups() {
  return false
}

function syncProjectGroups({ byProfile, trees }) {
  let next = sessionGroups
  let changed = false

  for (const [profile, tree] of Object.entries(trees || {})) {
    if (!tree) {
      continue
    }

    rememberProjectCwds(profile, tree)

    const migrated = projectGroupsMigratedFor(profile)
    const slice = deriveProjectGroups({
      migrated,
      sessions: byProfile?.[profile] || [],
      slice: profileSessionGroups(next, profile),
      tree
    })

    if (!slice) {
      continue
    }

    if (sameProjectGroups(slice, profileSessionGroups(next, profile))) {
      // The stored document is already what the tree says — nothing to write,
      // and the migration (if it was due) is now known to be a no-op.
      markProjectGroupsMigrated(profile)

      continue
    }

    next = { ...next, [String(profile)]: slice }
    changed = true
  }

  if (changed) {
    writeSessionGroups(next)

    for (const profile of Object.keys(trees)) {
      if (next[String(profile)]) {
        markProjectGroupsMigrated(profile)
      }
    }
  }

  return changed
}

/** Sessions the pane just took OUT of a group: dragged out, unfiled from the
 *  menu, or freed by deleting the group. "Removed from the group" is only half
 *  an answer — the other half is that the session is now in the SINGLE list,
 *  where the user is looking. The page widens to keep them (see
 *  wantedSessionIds) and the flat list draws them past its inline cap (see
 *  sessionGroupBlocks), so an old session released from a group cannot fall
 *  below the fold and read as deleted. Window-lifetime only, nothing persisted:
 *  a reload is a fresh list. The reviewer, 2026-10-10: "When deleting a group, apropos
 *  or not, sessions inside should not be deleted, just removed from the group."
 */
const RELEASED_MAX = 50
let releasedSessions = {}
const $released = atom({})

function releasedFor(profile) {
  return releasedSessions[String(profile)] || []
}

function noteReleased(profile, ids) {
  const key = String(profile || '')
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean)

  if (!key || !list.length) {
    return
  }

  const state = { ...releasedSessions }
  const next = [...new Set([...releasedFor(key), ...list])].slice(-RELEASED_MAX)

  if (next.length) {
    state[key] = next
  } else {
    delete state[key]
  }

  releasedSessions = state
  $released.set(state)
}

/** The expanded list, grouped: each group in its own order holding its sessions
 *  in the order they were handed over (recency, or the user's own session
 *  drag), then everything unfiled in one anonymous block. With no groups at all
 *  this is one anonymous block — exactly the flat list it has always been, so
 *  a profile nobody has filed anything into renders identically to before. */
/** The ids this profile was last ordered by, from the atom every drag writes.
 *  Read here rather than threaded through: the roster and the flat list both draw
 *  boxes, and one of them has no order prop to give. */
function savedSessionOrder(profile) {
  const all = $sessionOrder.get() || {}

  return (Array.isArray(all[String(profile || '')]) ? all[String(profile || '')] : []).map(String)
}

function sessionGroupBlocks(sessions, state, profile, released, cap = SESSIONS_PER_PROFILE) {
  const slice = profileSessionGroups(state, profile)
  const list = Array.isArray(sessions) ? sessions : []
  const blocks = []

  for (const id of slice.order) {
    const group = slice.groups.find(entry => entry.id === id)

    if (!group) {
      continue
    }

    // INSIDE A BOX, THE DROP WINS. A drag that re-orders two members writes the
    // profile's session order (see nextSessionIds), and the box used to redraw by
    // activity — so the row went back where it was and the gesture read as broken
    // (the user, 2026-12-06: "…or to re-organize the session order within a group").
    // The saved order is applied here, stably: ids it does not name keep their
    // page position below the ones it does.
    const saved = savedSessionOrder(profile)
    const rank = session => {
      const index = saved.indexOf(String(session?.id || ''))

      return index === -1 ? Number.MAX_SAFE_INTEGER : index
    }
    const members = list
      .filter(session => memberGroupFor(slice.members, session) === group.id)
      .sort((a, b) => rank(a) - rank(b))

    // HOME draws nothing while it is empty (the user, 2026-12-01: "there's still a
    // bunch of 'home' session groups that are empty"). Home is the bucket for
    // sessions with no project, so an empty Home is not a group — it is the absence
    // of one, and it appeared once per profile because the tree lists the bucket
    // whether or not anything is in it. Every OTHER empty box stays: a group the
    // user just made has no members yet, and it has to be visible to be a drop
    // target.
    if (!members.length && group.id === NO_PROJECT_ID) {
      continue
    }

    blocks.push({
      // The mark travels with the block: the heading draws the diamond from it.
      apropos: group.apropos === true,
      collapsed: slice.collapsed.includes(group.id),
      color: group.color || null,
      id: group.id,
      name: group.name,
      sessions: members
    })
  }

  // The INLINE cap applies to the plain list only, and to the plain list only:
  // the page is fetched wider than the view (see nextSessionLimit) so that a
  // group's OLDER members still resolve, and a group box therefore draws every
  // member it has. Uncapped, the flat list would grow past the "View all" line
  // it has always been built around.
  // …plus anything the pane just RELEASED from a group: a session the user
  // took out of a group has to be visible in the single list it went back to,
  // even when its last activity is older than the cap. Page order is kept, so
  // the freed rows sit where they belong rather than jumping to the top.
  const pinned = new Set((Array.isArray(released) ? released : []).map(String))
  // Membership AND the released pin answer to a row's whole lineage: the id a
  // session had when it was filed (or released) need not be the id it has now.
  const plain = list.filter(session => !memberGroupFor(slice.members, session))
  // `cap` is the caller's display cap: the roster's inline ten, or the flat
  // Perso list's own page (which fetches wider and caps ONCE, globally).
  const limit = Number.isFinite(cap) ? cap : Infinity
  const rest = plain.filter(
    (session, index) => index < limit || Boolean(storedKeyFor(pinned, session))
  )

  if (rest.length || !blocks.length) {
    blocks.push({ collapsed: false, id: null, name: '', sessions: rest })
  }

  return blocks
}

/** A group renders as ONE outlined box — heading and items inside the same thin
 *  line, which is what makes it read as a unit instead of a run of rows. The
 *  anonymous block (no group) stays exactly the flat list it has always been.
 *  The reviewer, 2026-10-10: "add a thin outer line around the group, that includes the
 *  header, to serve as a separator ... color code the group ... that changes the
 *  background fill of the items".
 *
 *  The outline is 1px of `--ui-stroke-secondary` (the app's own hairline) and
 *  takes the group's color when it has one; the fill is the box itself, so the
 *  header and the items share it. The inner wrapper survives only for the row
 *  rhythm (gap-0.5) — it deliberately carries no background, so the rows keep
 *  their own hover background composited over the group's tint. */
function sessionGroupShell(block, parts, dragging, profileFill) {
  // The tier order signed off 2026-10-10: a group's OWN colour wins, a group
  // with none inherits the profile's fill ("agree on 4"), and a profile with no
  // pick stays on the theme neutral. The tint is ALWAYS 22% over whatever is
  // behind — nothing here paints a parent, so the tiers never blend.
  const fill = block.color || profileFill || null

  if (!block.id) {
    // The anonymous block IS the profile's flat list, so this is where a picked
    // profile colour fills its session rows (and only there — a group box keeps
    // its own colour, which is the override the user asked for). Same rule as a
    // group: the paint goes on the BOX, because an inline background on a ROW
    // would beat its `hover:bg-*` and kill the hover. No outline: this is not a
    // group and the user asked for a fill, not a second border.
    //
    // `parts` is [heading, rows] with the falsey slots FILTERED OUT at the call
    // site, and this block has no heading — so it arrives as [rows]. Hence the
    // last slot, which is the rows in every shape and never the heading.
    const members = parts.length ? parts[parts.length - 1] : null

    return fill
      ? [
          jsx(
            'div',
            {
              'data-profile-fill': '',
              className: 'mt-0.5 mb-0.5 flex min-w-0 flex-col gap-0.5 rounded-md',
              style: { background: profileColorSoft(fill, 22) },
              children: members ?? null
            },
            'profile-fill'
          )
        ]
      : parts
  }

  const items = parts[1]

  return [
    jsxs(
      'div',
      {
        'data-session-group-box': block.id,
        // The group as a DROP TARGET for other groups (see elementAt):
        // `sessionGroupShell` is the only place that knows the box, so the
        // attribute lives here and the heading keeps its own.
        'data-drop-group-box': block.id,
        className: cn(
          'mt-0.5 mb-0.5 flex min-w-0 flex-col rounded-md border border-(--ui-stroke-secondary) p-0.5',
          dragging && 'opacity-60'
        ),
        // The FILL is the whole box: header included, which is what the user asked
        // for on 2026-10-10 ("fill the header as well"). Painting the box also
        // keeps the rows' own `hover:bg-*` working — an inline background on the
        // ROWS would beat that class, and a class on the box cannot.
        style: fill
          ? {
              background: profileColorSoft(fill, 22),
              // The outline follows the GROUP's own colour only: an inherited
              // profile tint fills the box without turning a group's hairline
              // into a third colour.
              borderColor: block.color || undefined
            }
          : undefined,
        children: [
          parts[0],
          items && items.length
            ? jsx(
                'div',
                {
                  'data-session-group-fill': block.id,
                  // Indented from the heading: the caret owns the far left of a
                  // group, so the items start to the RIGHT of it and the column
                  // tells the user where the group's rows stop and the flat
                  // list resumes. The reviewer, 2026-10-10: "make the group sessions
                  // slightly offset to the right, so it's easier to discern
                  // where the group ends".
                  className: 'flex min-w-0 flex-col gap-0.5 rounded-sm pl-3',
                  children: items
                },
                'fill'
              )
            : null
        ]
      },
      `box-${block.id}`
    )
  ]
}

function writeSessionGroups(next) {
  sessionGroups = next
  $sessionGroups.set(next)
  persist(SESSION_GROUPS_KEY, next)
}

/** Replace ONE profile's slice, leaving every other profile alone. */
function patchProfileGroups(profile, changes) {
  const key = String(profile)
  const merged = { ...profileSessionGroups(sessionGroups, key), ...changes }

  writeSessionGroups({ ...sessionGroups, [key]: normalizeSessionGroups({ [key]: merged })[key] })
}

/** `Group #1`, `Apropos #2`, … — numbered past the highest name of its own
 *  shape, so deleting #2 and making another does not mint a second "Group #2".
 *  The reviewer, 2026-10-10: "when the user selects 'New Group' or new Apropos Group,
 *  immediately create the group, with Group #1 or Apropos #1. The user will then
 *  rename it accordingly. Don't give them a text box to fill in before the group
 *  is created." */
function numberedName(names, prefix) {
  const used = (names || [])
    .map(name => String(name || ''))
    .filter(name => name.startsWith(prefix))
    .map(name => Number(name.slice(prefix.length)))
    .filter(value => Number.isFinite(value))

  return `${prefix}${used.length ? Math.max(...used) + 1 : 1}`
}

function nextGroupName(profile, apropos) {
  return numberedName(
    profileSessionGroups(sessionGroups, profile).groups.map(group => group.name),
    apropos ? 'Apropos #' : 'Group #'
  )
}

/** The same rule for a profile SECTION (the toolbar's folder+). Its button says
 *  "New group" already, so an immediate `Group #1` is what the user sees. */
function nextSectionName() {
  return numberedName(($sections.get().sections || []).map(section => section.name), 'Group #')
}

/** Make the group FIRST, name it second: the field that follows is a RENAME —
 *  it opens on a group that already exists, so a lost keystroke can no longer
 *  lose the group. Returns `{id, name}`. */
/** Make a group and hand the user back to the screen that draws it.
 *
 *  Groups are drawn on the roster, and so is the rename field that opens on a
 *  new one — so creating a group from a drill-down has to CLOSE the drill-down,
 *  or the group is made somewhere the user cannot see. The reviewer, 2026-10-17: "if I
 *  try to create a new session group by right-clicking a session that is in the
 *  'view all' it doesn't work." (It did not, for a duller reason: the row menu
 *  was never given the verb — see SessionListView.) */
/** The roster's page is fetched per profile and keyed by the OPEN set, so a
 *  membership write has to invalidate it: otherwise "assigned to a group but it
 *  does not show up" is exactly right until the next poll (The reviewer, 2026-10-17). */
function refreshGroupedSessionLists() {
  void queryClient?.invalidateQueries?.({ queryKey: [ID, 'sessions'] })
}

/** ── SEAM ONLY since 2.4.0 ──────────────────────────────────────────────────
 *  The pane never calls createGroupHere / createGroupNow / createSessionGroup /
 *  renameSessionGroup / deleteSessionGroup any more: a box IS a desktop project,
 *  so the document is written by `syncProjectGroups` from `projects.tree` and the
 *  only local verbs left are chrome (colour, order, collapse, Apropos). These stay
 *  as the store's low-level writer, which the harness uses to construct a
 *  document without a backend — the same purpose `__internals` already serves.
 *  The check "no hand-made-box authoring path survives in the pane" is scoped to
 *  the pane for exactly this reason. */
function createGroupHere(profile, sessionIds, options) {
  const made = createGroupNow(profile, sessionIds, options)

  if (made) {
    // Land where the group is DRAWN: a group box only renders inside an
    // expanded profile row, so coming back from a drill-down with the row shut
    // would make a successful group look like a no-op.
    $expanded.set({ ...$expanded.get(), [String(profile)]: true })
    $listView.set(null)
    refreshGroupedSessionLists()
  }

  return made
}

/** File sessions into an existing group from a MENU (the drag path lives in the
 *  pane). `null` unfiles, which is the same verb the group box offers. */
function fileIntoSessionGroup(profile, groupId, sessionIds) {
  moveSessionsToGroup(profile, sessionIds, groupId)
  refreshGroupedSessionLists()

  return groupId
}

function createGroupNow(profile, sessionIds, options) {
  const apropos = options?.apropos === true
  const name = options?.name || nextGroupName(profile, apropos)
  const id = createSessionGroup(profile, name, sessionIds, { apropos })

  return id ? { id, name } : null
}

/** Make a group and file these sessions into it. Returns its id ('' if the name
 *  was blank — callers use that to keep the naming field open). */
function createSessionGroup(profile, name, sessionIds, options) {
  const clean = String(name || '').trim()

  if (!clean) {
    return ''
  }

  const key = String(profile)
  const current = profileSessionGroups(sessionGroups, key)
  const id = `sg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  const members = { ...current.members }

  for (const sessionId of sessionIds || []) {
    members[String(sessionId)] = id
  }

  // `apropos` is a MARK, not a second kind of group: an Apropos group IS a
  // normal session group (same box, same color, same drag, same filing) that
  // also carries a generated child, and the mark is what draws the diamond and
  // what the heading's Apropos verb is offered on. The reviewer, 2026-10-10.
  patchProfileGroups(key, {
    groups: [...current.groups, { apropos: options?.apropos === true, id, name: clean }],
    members,
    order: [...current.order, id]
  })

  return id
}

function renameSessionGroup(profile, id, name) {
  const clean = String(name || '').trim()

  if (!clean) {
    return
  }

  const current = profileSessionGroups(sessionGroups, profile)

  patchProfileGroups(profile, {
    groups: current.groups.map(group => (group.id === id ? { ...group, name: clean } : group))
  })
}

/** Color-code a group. The palette is the app's own, and a value outside it
 *  CLEARS the color instead of reaching the stylesheet: this string is
 *  interpolated into `color-mix()`, and a plugin may not become a CSS-injection
 *  hole for its own store. The reviewer, 2026-10-10: right-click the header, pick a
 *  color, and it fills that group's items. */
function setSessionGroupColor(profile, id, color) {
  const current = profileSessionGroups(sessionGroups, profile)
  const clean = PROFILE_SWATCHES.includes(String(color || '')) ? String(color) : null

  patchProfileGroups(profile, {
    groups: current.groups.map(group => (group.id === id ? { ...group, color: clean } : group))
  })
}

/** Flag a group as an Apropos group. ONE flag, and everything the user sees
 *  follows from it: the ◆ on the heading, the ◆ on every member row (a member
 *  IS a source — see SessionRow's mark) and the "New child session" label.
 *  That is why a group becomes one the moment a child is started from it:
 *  without this, "Apropos this group" produced a child while the group's own
 *  sessions stayed plain rows with no diamond and no part in the digest.
 *  The reviewer, 2026-10-10: "When I click Apropos this group, the existing sessions
 *  don't get the diamond icon along with their functionality." */
function markSessionGroupApropos(profile, id) {
  const current = profileSessionGroups(sessionGroups, profile)
  const group = current.groups.find(entry => entry.id === id)

  if (!group || group.apropos === true) {
    return false
  }

  patchProfileGroups(profile, {
    groups: current.groups.map(entry => (entry.id === id ? { ...entry, apropos: true } : entry))
  })

  return true
}

/** Delete a heading, never a session: its members fall back to ungrouped. */
function deleteSessionGroup(profile, id) {
  const current = profileSessionGroups(sessionGroups, profile)
  const members = { ...current.members }
  const freed = []

  for (const [sessionId, groupId] of Object.entries(members)) {
    if (groupId === id) {
      delete members[sessionId]
      freed.push(sessionId)
    }
  }

  patchProfileGroups(profile, {
    collapsed: current.collapsed.filter(entry => entry !== id),
    groups: current.groups.filter(group => group.id !== id),
    members,
    order: current.order.filter(entry => entry !== id)
  })
  // Never a delete — and never a disappearance either: the sessions fall back
  // into the single list and the pane keeps them in view (see noteReleased).
  noteReleased(profile, freed)
}

/** File sessions in, or out with a null group. An unknown group id means out —
 *  and filing something in un-collapses the destination, so the session the
 *  user just moved is where the user can see it. */
/** The payload of a session's "Move to group" click. The ROW supplies its own
 *  session id, so the handler never has to guess which session was clicked.
 *  It used to pass the group id ALONE, which landed in the session slot while
 *  `groupId` arrived undefined — the menu looked live and filed nothing at all.
 *  The reviewer, 2026-10-10: "moving sessions to groups isn't working". */
function sessionMoveTarget(storedId, projectId) {
  return { projectId: projectId == null ? null : String(projectId), sessionId: String(storedId) }
}

/** Which sessions a "Move to group" click moves: the clicked one, or the whole
 *  ticked batch when the clicked session is part of one — filing ten sessions
 *  one at a time is the chore select mode exists to delete. */
function sessionGroupMoveTargets({ profile, selectedKeys, sessionId }) {
  const key = sessionKey(profile, sessionId)

  if (!(selectedKeys || []).includes(key)) {
    return [String(sessionId)]
  }

  return selectedKeys
    .map(String)
    .map(entry => entry.split('|'))
    .filter(parts => parts[0] === String(profile))
    .map(parts => parts[1])
}

function moveSessionsToGroup(profile, sessionIds, groupId) {
  const current = profileSessionGroups(sessionGroups, profile)
  const members = { ...current.members }
  const known = groupId && current.groups.some(group => group.id === groupId) ? String(groupId) : null
  const freed = []

  for (const sessionId of sessionIds || []) {
    const key = String(sessionId)

    if (known) {
      members[key] = known
    } else {
      if (members[key]) {
        freed.push(key)
      }

      delete members[key]
    }
  }

  patchProfileGroups(profile, {
    collapsed: current.collapsed.filter(id => id !== known),
    members
  })
  // Filing changes what the roster must draw, and the row may only exist in the
  // archive (see listProfileSessions) — refresh now instead of at the next poll.
  refreshGroupedSessionLists()
  // Only a REAL release, and only from a group: filing one in is not news, and
  // a session that was already ungrouped has not gone anywhere.
  noteReleased(profile, freed)
}

function toggleSessionGroupCollapsed(profile, id) {
  const current = profileSessionGroups(sessionGroups, profile)

  patchProfileGroups(profile, {
    collapsed: current.collapsed.includes(id)
      ? current.collapsed.filter(entry => entry !== id)
      : [...current.collapsed, id]
  })
}

/** Move a group one slot up or down. The dragging path and this one write the
 *  SAME `order` array, so the menu and the gesture cannot disagree — and the
 *  menu is the verb that cannot be a silent no-op when there is nothing to drop
 *  onto. The reviewer, 2026-10-10: "I can't move/re-locate session groups." */
function moveSessionGroup(profile, id, delta) {
  const current = profileSessionGroups(sessionGroups, profile)
  const index = current.order.indexOf(String(id))
  const target = index + Number(delta || 0)

  if (index < 0 || target < 0 || target >= current.order.length) {
    return false
  }

  const order = [...current.order]
  const [moved] = order.splice(index, 1)

  order.splice(target, 0, moved)
  patchProfileGroups(profile, { order })

  return true
}

/** Drag one heading onto another: the order array IS the group order. */
function reorderSessionGroups(profile, id, onto) {
  const current = profileSessionGroups(sessionGroups, profile)

  patchProfileGroups(profile, { order: reorderNames(current.order, id, onto) })
}

/** Local storage stays the source the pane reads, written FIRST and
 *  synchronously as ever; the server sync only ever learns about the change
 *  afterwards, so a dead or missing backend can never cost the user an edit. */
/** Read one preference, wherever the caller is: the pane's own load path has a
 *  `store` local, a component does not (the user, 2026-12-03: every UI change must
 *  survive a relaunch). One reader also gives the harness a single shape to audit. */
function readStored(key, fallback) {
  try {
    return ctxRef?.storage?.get?.(key, fallback)
  } catch {
    return fallback
  }
}

function persist(key, value) {
  try {
    Promise.resolve(ctxRef?.storage?.set?.(key, value)).catch(() => undefined)
  } catch {
    /* storage unavailable — the value lives for this window */
  }

  try {
    prefSync?.noteLocal(key, value)
  } catch {
    /* sync is best-effort; the local write above already happened */
  }
}

// ── cross-device sync ───────────────────────────────────────────────────────
//
// The roster prefs a user arranges by hand (sort, order, sections, groups,
// colours, hidden, apropos) follow them across machines through the pane's own
// backend: `GET/PUT /api/plugins/personae/state`. The contract is in the
// README ("Sync contract"); the short of it is LWW by a per-key Lamport rev,
// object values merged entry-wise server-side, removals as tombstones, and
// seed-then-authoritative on first contact. Everything here is best-effort: a
// failure queues and retries, a 404 (older backend) silently means local-only.

/** Server key names (no `messenger-` prefix — the LOCAL key names below keep
 *  that prefix on purpose: they are the wire contract with the pane's backend
 *  and with Personae Mobile, and renaming them would need a migration on both
 *  ends for no user-visible gain). The ONLY keys ever pushed or
 *  read back; expanded, toasts, search, scroll and widths are device-local by
 *  omission. Kept as literals, not the *_KEY constants: several of those are
 *  declared further down the module and would still be in their TDZ here. */
const SYNC_SERVER_KEYS = [
  'session-sort-v1',
  'session-order-v1',
  'sections-v1',
  'session-groups-v1',
  'session-colors-v1',
  'hidden-v1',
  'apropos-v1'
]
const SYNC_LOCAL_PREFIX = 'messenger-'
/** Device-local bookkeeping ({revs, seeded, serverRevs, names, queue}). Never
 *  pushed — it is not in SYNC_SERVER_KEYS, and nothing routes it there. */
const SYNC_META_KEY = 'messenger-sync-meta-v1'
/** Idle time before a burst of edits goes out as ONE push. */
const SYNC_DEBOUNCE_MS = 1500
const SYNC_BACKOFF_MS = 2000
const SYNC_BACKOFF_CAP_MS = 60000

/** Local storage key → server key, or null for anything device-local. */
function syncServerKey(localKey) {
  const name = String(localKey || '').startsWith(SYNC_LOCAL_PREFIX)
    ? String(localKey).slice(SYNC_LOCAL_PREFIX.length)
    : ''

  return SYNC_SERVER_KEYS.includes(name) ? name : null
}

function syncLocalKey(serverKey) {
  return `${SYNC_LOCAL_PREFIX}${serverKey}`
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** "Nothing worth seeding": a fresh install's `{}` / EMPTY_SECTIONS must not
 *  be pushed as if it were a deliberate arrangement. */
function isEmptyPref(value) {
  if (value === null || value === undefined || value === '') {
    return true
  }

  if (Array.isArray(value)) {
    return value.length === 0
  }

  if (isPlainObject(value)) {
    return Object.values(value).every(isEmptyPref)
  }

  return false
}

/** HTTP status out of a rejected `ctx.rest`. The desktop bridge rejects with a
 *  plain Error whose message is `"<status>: <body>"` (electron/api-expected-
 *  404.ts); a status field is honoured too, for any other transport. 0 means
 *  "no status" — offline, timeout, bridge missing. */
function syncStatus(error) {
  const direct = Number(error?.status ?? error?.statusCode ?? error?.response?.status)

  if (Number.isInteger(direct) && direct >= 100) {
    return direct
  }

  const match = /^\s*(\d{3})\b/.exec(String(error?.message ?? error ?? ''))

  return match ? Number(match[1]) : 0
}

function normalizeSyncMeta(raw) {
  const map = value => (isPlainObject(value) ? { ...value } : {})

  return {
    names: map(raw?.names),
    queue: Array.isArray(raw?.queue) ? raw.queue.filter(name => SYNC_SERVER_KEYS.includes(name)) : [],
    revs: map(raw?.revs),
    seeded: map(raw?.seeded),
    serverRevs: map(raw?.serverRevs)
  }
}

/** The sync writer, every effect injected so the harness can drive it with a
 *  fake backend and fake clock. `apply(localKey, value)` puts an ADOPTED value
 *  into the pane (applyPref in production); `storage` is the same seam the
 *  pane persists through. Nothing it does throws out: every public method is
 *  safe to call from an event handler, and every rest failure is swallowed
 *  into the retry queue.
 *
 *  Revs are Lamport: a push uses max(last rev seen from the server, last rev
 *  this device wrote) + 1, recomputed per attempt, so they only ever rise and
 *  always clear whatever another machine wrote last. */
function createSync({
  apply = () => undefined,
  clearTimeout: cancel = globalThis.clearTimeout,
  debounceMs = SYNC_DEBOUNCE_MS,
  rest,
  setTimeout: later = globalThis.setTimeout,
  storage
} = {}) {
  let meta = normalizeSyncMeta(null)
  let metaLoad = null
  let metaLoaded = false
  let bootstrapped = false
  let unsupported = typeof rest !== 'function'
  let disposed = false
  let inflight = null
  let again = false
  let pullWanted = false
  let timer = null
  let failures = 0
  /** Server key → newest local value (what a push would send). */
  const values = new Map()
  /** Server keys with local edits the server has not acknowledged. */
  const dirty = new Set()

  const read = async (key, fallback) => {
    try {
      const value = await storage?.get?.(key, fallback)

      return value === undefined ? fallback : value
    } catch {
      return fallback
    }
  }

  const write = (key, value) => {
    try {
      Promise.resolve(storage?.set?.(key, value)).catch(() => undefined)
    } catch {
      /* storage gone — the in-memory copy still holds */
    }
  }

  /** Never before the stored meta is in: an early save would clobber the revs
   *  a previous run persisted, and a reused rev is a lost write. */
  const saveMeta = () => {
    if (metaLoaded) {
      write(SYNC_META_KEY, { ...meta, queue: [...dirty] })
    }
  }

  const loadMeta = () => {
    metaLoad ||= (async () => {
      const stored = normalizeSyncMeta(await read(SYNC_META_KEY, null))

      meta = stored

      for (const name of stored.queue) {
        dirty.add(name)
      }

      metaLoaded = true
    })()

    return metaLoad
  }

  const stopTimer = () => {
    if (timer !== null) {
      try {
        cancel?.(timer)
      } catch {
        /* a fake clock without clearTimeout */
      }

      timer = null
    }
  }

  const schedule = ms => {
    if (disposed || unsupported) {
      return
    }

    stopTimer()
    timer = later(() => {
      timer = null
      void flush()
    }, ms)
    // A Node host (the harness) must not be kept alive by a pending push.
    timer?.unref?.()
  }

  const backoff = () => Math.min(SYNC_BACKOFF_MS * 2 ** Math.max(0, failures - 1), SYNC_BACKOFF_CAP_MS)

  const goUnsupported = () => {
    unsupported = true
    stopTimer()
  }

  const namesOf = value => (isPlainObject(value) ? Object.keys(value) : [])

  const adopt = (name, value) => {
    values.set(name, value)
    meta.names[name] = namesOf(value)
    write(syncLocalKey(name), value)

    try {
      apply(syncLocalKey(name), value)
    } catch {
      /* a bad remote value must not break the pane; local storage has it */
    }
  }

  /** Fold a server view into local state. `sent` maps the keys this device
   *  just pushed to the JSON it sent: for those the merged view is adopted
   *  whenever it differs (another device's entries survived the merge), even
   *  though its rev is our own. Any key with unpushed local edits is left
   *  alone — only its seen rev advances, so the next push still outranks. */
  const ingest = async (keys, sent = null) => {
    for (const name of SYNC_SERVER_KEYS) {
      const entry = keys[name]
      const has = isPlainObject(entry) && entry.value !== undefined && entry.value !== null
      const rev = Number(entry?.rev) || 0
      const known = Number(meta.serverRevs[name]) || 0

      if (has) {
        meta.serverRevs[name] = Math.max(known, rev)
      }

      if (!meta.seeded[name]) {
        // Seed-then-authoritative: a value the server already has wins over
        // whatever this device carried in; an empty server takes ours.
        if (has) {
          dirty.delete(name)
          adopt(name, entry.value)
        } else {
          const local = values.has(name) ? values.get(name) : await read(syncLocalKey(name), undefined)

          if (!isEmptyPref(local)) {
            values.set(name, local)
            dirty.add(name)
          }
        }

        meta.seeded[name] = true
        continue
      }

      if (!has || dirty.has(name)) {
        continue
      }

      if (sent?.has(name)) {
        if (JSON.stringify(entry.value) !== sent.get(name)) {
          adopt(name, entry.value)
        }
      } else if (rev > known) {
        adopt(name, entry.value)
      }
    }
  }

  /** GET /state. False when the answer is not this contract's (an older
   *  backend that routes /state to something else) — that is "unsupported". */
  const pull = async () => {
    const view = await rest('/state')

    if (!isPlainObject(view?.keys)) {
      goUnsupported()

      return false
    }

    await ingest(view.keys)

    return true
  }

  const push = async () => {
    const batch = []
    const body = { keys: {}, tombstones: [] }
    const sent = new Map()

    for (const name of [...dirty]) {
      const value = values.has(name) ? values.get(name) : await read(syncLocalKey(name), undefined)

      dirty.delete(name)

      if (value === undefined) {
        continue
      }

      const rev = Math.max(Number(meta.serverRevs[name]) || 0, Number(meta.revs[name]) || 0) + 1

      meta.revs[name] = rev
      body.keys[name] = { rev, value }
      sent.set(name, JSON.stringify(value))
      batch.push(name)

      // Absent entries are KEPT by the server's entry-wise merge, so a removal
      // has to be said out loud — against the last view both sides agreed on.
      if (isPlainObject(value)) {
        for (const entry of meta.names[name] || []) {
          if (!Object.hasOwn(value, entry)) {
            body.tombstones.push({ entry, key: name, rev })
          }
        }
      }
    }

    if (!batch.length) {
      saveMeta()

      return
    }

    // Revs hit storage BEFORE the request: a crash mid-flight never reuses one.
    saveMeta()

    let view

    try {
      view = await rest('/state', { body, method: 'PUT' })
    } catch (error) {
      const status = syncStatus(error)

      if (status === 404) {
        goUnsupported()

        return
      }

      if (status === 400 || status === 413) {
        // The same body would fail the same way forever; drop it, keep local.
        saveMeta()

        return
      }

      for (const name of batch) {
        dirty.add(name)
      }

      saveMeta()
      throw error
    }

    for (const name of batch) {
      meta.names[name] = namesOf(body.keys[name].value)
    }

    if (isPlainObject(view?.keys)) {
      await ingest(view.keys, sent)
    }

    saveMeta()
  }

  const run = async () => {
    try {
      await loadMeta()

      if (!bootstrapped || pullWanted) {
        pullWanted = false

        if (!(await pull())) {
          return
        }

        bootstrapped = true
        saveMeta()
      }

      if (dirty.size) {
        await push()
      }

      failures = 0
    } catch (error) {
      if (syncStatus(error) === 404) {
        goUnsupported()

        return
      }

      failures += 1
      schedule(backoff())
    }
  }

  /** One request chain at a time; an edit that lands mid-flight re-arms the
   *  debounce once the chain settles instead of racing it. */
  function flush() {
    if (disposed || unsupported) {
      return Promise.resolve()
    }

    if (inflight) {
      again = true

      return inflight
    }

    stopTimer()
    inflight = run().finally(() => {
      inflight = null

      if (again) {
        again = false

        if (dirty.size && timer === null) {
          schedule(debounceMs)
        }
      }
    })

    return inflight
  }

  return {
    /** A local persist(). True when the key is shared and a push is armed. */
    noteLocal(localKey, value) {
      const name = syncServerKey(localKey)

      if (!name || disposed || unsupported) {
        return false
      }

      values.set(name, value)
      dirty.add(name)
      saveMeta()

      if (inflight) {
        again = true
      } else {
        // During a backoff an edit must not shortcut the wait.
        schedule(Math.max(debounceMs, failures ? backoff() : 0))
      }

      return true
    },
    /** Network back: retry now, forgetting the backoff. */
    online() {
      if (disposed || unsupported) {
        return
      }

      failures = 0

      if (dirty.size || !bootstrapped) {
        void flush()
      }
    },
    /** Window shown again: pick up what other machines wrote meanwhile. */
    visible() {
      if (disposed || unsupported) {
        return
      }

      pullWanted = true
      void flush()
    },
    start: () => flush(),
    flush,
    dispose() {
      disposed = true
      stopTimer()
    },
    state: () => ({
      bootstrapped,
      dirty: [...dirty],
      failures,
      meta: JSON.parse(JSON.stringify(meta)),
      pending: timer !== null,
      unsupported
    })
  }
}

/** The live writer for this window; replaced on every register(). */
let prefSync = null
let syncListening = false

/** Wire the writer to the host. Called after loadPrefs, and never awaited:
 *  first contact with the server must not hold up the pane's first paint. */
function startSync(ctx) {
  try {
    prefSync?.dispose()
  } catch {
    /* already gone */
  }

  prefSync = null

  if (typeof ctx?.rest !== 'function') {
    return
  }

  try {
    prefSync = createSync({
      apply: applyPref,
      rest: (path, opts) => ctx.rest(path, opts),
      storage: ctx.storage
    })
    void prefSync.start()
  } catch {
    prefSync = null
  }

  if (syncListening) {
    return
  }

  syncListening = true

  try {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', () => prefSync?.online())
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          prefSync?.visible()
        }
      })
    }
  } catch {
    /* no DOM events — pushes still go out on the debounce */
  }
}

/** Order one scope's rows. Pure, so the harness can pin the rules without a
 *  DOM. `manual` follows the stored order array and parks unknown names at the
 *  end; every other mode is a TOTAL order with the profile name as the
 *  tiebreak, because a sort that reshuffles equal rows on each poll would read
 *  as activity that never happened. */
function sortRows(rows, mode, order) {
  const byName = (a, b) => a.name.localeCompare(b.name)
  const list = [...(rows || [])]

  if (mode === 'manual' && Array.isArray(order) && order.length) {
    const rank = new Map(order.map((name, index) => [String(name), index]))

    return list.sort((a, b) => {
      const left = rank.has(a.name) ? rank.get(a.name) : Number.MAX_SAFE_INTEGER
      const right = rank.has(b.name) ? rank.get(b.name) : Number.MAX_SAFE_INTEGER

      return left === right ? byName(a, b) : left - right
    })
  }

  if (mode === 'name') {
    return list.sort(byName)
  }

  if (mode === 'sessions') {
    return list.sort((a, b) => sessionCount(b) - sessionCount(a) || byName(a, b))
  }

  // Default: last activity, newest first. A profile that never moved sinks.
  return list.sort((a, b) => (b.lastActiveMs || 0) - (a.lastActiveMs || 0) || byName(a, b))
}

/** How many sessions a profile row carries. `sessions` is the roster's own list
 *  (capped), `messages` the fallback the gateway always fills. */
function sessionCount(row) {
  return Array.isArray(row?.sessions) ? row.sessions.length : Number(row?.messages || 0)
}

function normalizeSections(raw) {
  const value = raw && typeof raw === 'object' ? raw : EMPTY_SECTIONS
  const seen = new Set()
  const sections = []

  for (const entry of Array.isArray(value.sections) ? value.sections : []) {
    const id = String(entry?.id || '').trim()
    const name = String(entry?.name || '').trim()

    if (!id || !name || seen.has(id)) {
      continue
    }

    seen.add(id)
    // A folder's FACE, not just its name (the user, 2026-12-03: "copy the modal used
    // for editing profile and apply it to folders, so that the user may pick an
    // icon or upload an image and color for that folder"). Each field is
    // validated against the thing that will draw it: a palette colour, a glyph
    // the codicon font carries, a data URL. Anything else is dropped, so a
    // hand-edited store cannot paint a folder invisible.
    const color = PROFILE_SWATCHES.includes(String(entry?.color || '')) ? String(entry.color) : ''
    const icon = FOLDER_ICONS.includes(String(entry?.icon || '')) ? String(entry.icon) : ''
    const image = /^data:image\//.test(String(entry?.image || '')) ? String(entry.image) : ''
    const face = FOLDER_FACES.includes(String(entry?.face || '')) ? String(entry.face) : ''

    sections.push({
      ...(color ? { color } : {}),
      ...(face ? { face } : {}),
      ...(icon ? { icon } : {}),
      ...(image ? { image } : {}),
      id,
      name
    })
  }

  const members = {}

  if (value.members && typeof value.members === 'object') {
    for (const [profile, sectionId] of Object.entries(value.members)) {
      // A member of a section that no longer exists is an orphan: it falls
      // back to Unassigned rather than resurrecting a deleted group.
      if (seen.has(String(sectionId))) {
        members[String(profile)] = String(sectionId)
      }
    }
  }

  const collapsed = (Array.isArray(value.collapsed) ? value.collapsed : [])
    .map(String)
    .filter(id => id === UNASSIGNED || seen.has(id))

  // Manual orders: `{scope: [profile…]}`. Names that are not on the roster are
  // dropped, so a deleted profile cannot hold a slot forever, and an unknown
  // scope is dropped with them.
  const order = {}

  if (value.order && typeof value.order === 'object') {
    for (const [scope, list] of Object.entries(value.order)) {
      const key = String(scope)

      if (key !== UNASSIGNED && key !== 'all' && !seen.has(key)) {
        continue
      }

      const names = (Array.isArray(list) ? list : []).map(String).filter(Boolean)

      if (names.length) {
        order[key] = names
      }
    }
  }

  // Sort modes, per scope. An unknown mode is DROPPED rather than trusted: a
  // stale value must fall back to the default, never to a mode that does nothing.
  const sort = {}

  if (value.sort && typeof value.sort === 'object') {
    for (const [scope, mode] of Object.entries(value.sort)) {
      const key = String(scope)

      if ((key === UNASSIGNED || key === 'all' || seen.has(key)) && SORT_MODES.includes(mode)) {
        sort[key] = mode
      }
    }
  }

  return { collapsed, members, order, sections, sort }
}

function setSort(scopeId, mode) {
  if (!SORT_MODES.includes(mode)) {
    return
  }

  const current = $sections.get()

  setSections({ ...current, sort: { ...current.sort, [scopeId]: mode } })
}

/** The grip's commit: write the order the user just made, and switch the scope to
 *  Manual if it was sorted by something else — a drop that silently re-sorted
 *  itself would look like the drag failed. Undo is the scope's own
 *  "Reset to last activity" item. */
function setRailSectionOrder(ids) {
  const next = (ids || []).map(String).filter(Boolean)

  if (next.join(',') === ($railSectionOrder.get() || []).join(',')) {
    return
  }

  $railSectionOrder.set(next)
  persist(RAIL_SECTION_ORDER_KEY, next)
}

function setOrder(scopeId, names) {
  const current = $sections.get()

  setSections({
    ...current,
    order: { ...current.order, [scopeId]: (names || []).map(String) },
    sort: { ...current.sort, [scopeId]: 'manual' }
  })
}

/**
 * Move one name to the slot an insertion bar is pointing at: immediately
 * `before` or `after` the target. The live preview and the commit both come
 * through here, so what the bar shows is what the drop does — they cannot
 * disagree, which is the whole point of drawing the bar at all.
 *
 * No `side` (a kebab's Move up/down, or any caller with no pointer) keeps the
 * pointer's own rule: DOWN lands after the target, UP lands before it, so the
 * row under the cursor never slides out from under the pointer between the drop
 * and the re-render.
 */
function placeNames(names, dragged, target, side) {
  const list = (names || []).map(String)
  const from = list.indexOf(String(dragged))
  const to = list.indexOf(String(target))

  if (from < 0 || to < 0 || from === to) {
    return list
  }

  const next = [...list]
  const [moved] = next.splice(from, 1)
  const anchor = next.indexOf(String(target))
  const at = side ? (side === 'before' ? anchor : anchor + 1) : Math.min(to, next.length)

  next.splice(Math.max(0, at), 0, moved)

  return next
}

/** The legacy rule as a call: land in the target's slot. */
function reorderNames(names, dragged, target) {
  return placeNames(names, dragged, target, '')
}

/** Sections in the rail's own order: ids the user has arranged come first, in
 *  that sequence; everything else keeps the order it arrived in. Pure. */
function orderSections(sections, order) {
  const rank = new Map((order || []).map((id, at) => [String(id), at]))

  return [...(sections || [])].sort((a, b) => {
    const left = rank.has(String(a.id)) ? rank.get(String(a.id)) : Infinity
    const right = rank.has(String(b.id)) ? rank.get(String(b.id)) : Infinity

    if (left === right) {
      return 0
    }

    return left < right ? -1 : 1
  })
}

/** A folder dropped beside another: the ids ARE the order. `before` is the same
 *  pointer rule the session rows use — top half lands ahead, bottom half behind. */
function reorderSectionIds(ids, id, onto, before) {
  return placeNames(ids, id, onto, before ? 'before' : 'after')
}

/** A group dropped onto another group: the `sections` array IS the order, so
 *  this is the same splice the Move up/down items make, from the pointer. */
function reorderSections(id, onto) {
  const current = $sections.get()
  const ids = current.sections.map(section => section.id)
  const next = reorderNames(ids, id, onto)

  if (next.join(',') === ids.join(',')) {
    return
  }

  setSections({
    ...current,
    sections: next.map(key => current.sections.find(section => section.id === key)).filter(Boolean)
  })
}

/** What a drop MEANS, as a value. Pure on purpose: the pointer plumbing is the
 *  only part of dragging that needs a DOM, and all it does is hand this
 *  function two small objects — so the decisions stay testable. */
function dropAction(drag, target) {
  if (!drag || !target) {
    return null
  }

  if (drag.kind === 'group') {
    return target.group && target.group !== drag.id
      ? { id: drag.id, kind: 'section', onto: target.group }
      : null
  }

  if (drag.kind === 'profile') {
    // The DESTINATION is the scope the pointer is over, and there are three ways
    // to be over one: a group's heading, any row inside that group (a row knows
    // the scope it lives in), and the unassigned block — which is the way OUT of
    // a group. Reading only the heading meant dropping a profile onto a member
    // row did nothing but re-order it, so a profile could be dragged neither into
    // a group nor out of one. The reviewer, 2026-10-10: "I'm having issues dragging
    // profiles in and out of groups".
    const dest = String(target.group || target.scope || '')
    const here = String(drag.section || '')
    // 'all' is the anonymous block the list falls back to when NO groups exist:
    // it is not a destination, it is the absence of the whole feature. An
    // unreadable scope falls back to the dragged row's own, so a re-order inside
    // one list still re-orders.
    const real = Boolean(dest) && dest !== 'all'

    if (real && dest !== here) {
      return { kind: 'file', name: drag.name, section: dest }
    }

    return target.profile && target.profile !== drag.name
      ? {
          kind: 'order',
          name: drag.name,
          onto: target.profile,
          scope: real ? dest : String(target.scope || drag.scope || ''),
          side: target.profileSide || ''
        }
      : null
  }

  if (drag.kind === 'sessionGroup') {
    // Either half of the target group counts: its heading strip or its box.
    const onto = target.sessionGroup || target.groupBox

    return onto && onto !== drag.group
      ? { id: drag.group, kind: 'sessionGroupOrder', onto, profile: drag.profile }
      : null
  }

  if (drag.kind === 'session') {
    // The group the pointer is over — its heading strip OR its box, because the
    // thing the user sees is the BOX and its body is nearly all of it. Filing
    // read only `sessionGroup` (the 20px heading), so a session dropped on the
    // group "did nothing". The reviewer, 2026-10-10: "When dragging a session into a
    // group or an Apropos Group, nothing happens. If it goes inside a group, it
    // should go inside the group".
    //
    // A drop onto a session row of the SAME block is still a re-order: you
    // cannot re-order inside a group otherwise, since every one of its rows
    // reports the same box. Across blocks, the group wins — dropping onto a
    // member of another group means "join that group", not "sort".
    const onto = target.sessionGroup || target.groupBox
    const here = drag.group || ''

    if (onto && onto !== here) {
      // 2.4.0: a box is a desktop PROJECT, so this drop is a real workspace
      // move (`session.workspace.move`), not a write to the box document.
      // Home is refused: it is the bucket for sessions with no project, so
      // there is nothing to move TO — and the heading says so while hovered
      // (see SessionGroupHeading's dropRefused).
      return onto === NO_PROJECT_ID
        ? { group: onto, ids: [drag.id], kind: 'projectRefused', profile: drag.profile }
        : { group: onto, ids: [drag.id], kind: 'sessionFile', profile: drag.profile }
    }

    // OUT of a plugin group: a box the plugin made is a document, so the plain
    // list is a real destination and dropping there unfiles. A PROJECT box has no
    // such place (the cwd IS the project), so there the only drop left is a
    // re-order.
    const leavingDocumentGroup = String(here).startsWith('sg-') && !onto

    if (leavingDocumentGroup) {
      return { ids: [drag.id], kind: 'sessionUnfile', profile: drag.profile }
    }

    // A grouped session dropped on the plain list used to LEAVE its group.
    // There is nowhere to leave a project TO (the cwd is the project), so the
    // only meaningful drop left is a re-order.
    return target.session && target.session !== drag.id && target.profile === drag.profile
      ? {
          id: drag.id,
          kind: 'sessionOrder',
          onto: target.session,
          profile: drag.profile,
          side: target.sessionSide || ''
        }
      : null
  }

  return null
}

/** The single DOM read in this feature: which drop target is under the pointer.
 *  Guarded, because the harness renders the pane with no document at all. */
function elementAt(x, y) {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') {
    return null
  }

  const node = document.elementFromPoint(x, y)
  const read = (selector, attribute) => {
    const hit = node?.closest?.(selector)

    return hit ? String(hit.getAttribute(attribute) || '') : ''
  }
  const profileHit = node?.closest?.('[data-drop-profile]') || null
  /** The row the pointer is over — or, when it is over a grip, a gutter or a
   *  status dot BETWEEN rows, the row it is nearest to inside the same list.
   *  Without that fallback the only target a session drag could find was the
   *  PROFILE container, so `dropAction` answered null and the gesture ended in
   *  nothing: the row could be picked up and never put down, while the profile
   *  row lit up under the pointer. The reviewer, 2026-10-10: "I can move profiles, but
   *  not sessions." A grabbed grip is exactly where the pointer is. */
  const rowFor = selector => {
    const direct = node?.closest?.(selector)

    if (direct || !profileHit || typeof profileHit.querySelectorAll !== 'function') {
      return direct || null
    }

    return (
      [...profileHit.querySelectorAll(selector)]
        .map(element => ({ element, rect: element.getBoundingClientRect() }))
        .filter(entry => entry.rect.height > 0)
        .sort(
          (left, right) =>
            Math.abs(left.rect.top + left.rect.height / 2 - y) -
            Math.abs(right.rect.top + right.rect.height / 2 - y)
        )[0]?.element || null
    )
  }
  /** Which half of the row the pointer is in. The bar drawn on that edge IS
   *  where the row lands (placeNames takes the same value). */
  const sideOf = element => {
    const rect = element?.getBoundingClientRect?.()

    return rect && rect.height > 0 ? (y < rect.top + rect.height / 2 ? 'before' : 'after') : ''
  }
  const sessionRow = rowFor('[data-session-row]')

  return {
    group: read('[data-drop-group]', 'data-drop-group'),
    profile: profileHit ? String(profileHit.getAttribute('data-drop-profile') || '') : '',
    scope: read('[data-drop-scope]', 'data-drop-scope'),
    session: sessionRow ? String(sessionRow.getAttribute('data-drop-session') || '') : '',
    // The group's whole BOX, not just its heading strip. A heading is a
    // 20px line; the group the user sees is the box around it, so a group could
    // be grabbed and then have nowhere to land — the drop resolved to no group,
    // `dropAction` answered null and the gesture ended in nothing. Only the
    // sessionGroup branch reads this attribute, so filing and re-ordering
    // SESSIONS keep the resolution they had.
    // The reviewer, 2026-10-10: "I can't move/re-locate session groups."
    groupBox: read('[data-drop-group-box]', 'data-drop-group-box'),
    sessionGroup: read('[data-drop-session-group]', 'data-drop-session-group'),
    sessionSide: sideOf(sessionRow),
    profileSide: sideOf(rowFor('[data-profile-row]'))
  }
}

/** Move a group up or down. The order of `sections` IS the group order. */
function moveSection(id, delta) {
  const current = $sections.get()
  const index = current.sections.findIndex(section => section.id === id)
  const target = index + delta

  if (index < 0 || target < 0 || target >= current.sections.length) {
    return
  }

  const sections = [...current.sections]
  const [moved] = sections.splice(index, 1)

  sections.splice(target, 0, moved)
  setSections({ ...current, sections })
}

function setSections(next) {
  $sections.set(next)
  persist(SECTIONS_KEY, next)
}

function createSection(name) {
  const clean = String(name || '').trim()

  if (!clean) {
    return null
  }

  const id = `sec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  const current = $sections.get()

  setSections({ ...current, sections: [...current.sections, { id, name: clean }] })

  return id
}

/** One writer for a folder's FACE — name, colour, glyph, picture. Renaming stays
 *  its own verb because the heading's rename field calls it directly. */
function updateSection(id, patch) {
  const current = $sections.get()
  const target = current.sections.find(section => section.id === id)

  if (!target) {
    return
  }

  const next = { ...target }

  if (patch && 'name' in patch) {
    const clean = String(patch.name || '').trim()

    if (clean) {
      next.name = clean
    }
  }

  if (patch && 'color' in patch) {
    const color = PROFILE_SWATCHES.includes(String(patch.color || '')) ? String(patch.color) : ''

    if (color) {
      next.color = color
    } else {
      delete next.color
    }
  }

  if (patch && 'icon' in patch) {
    const icon = FOLDER_ICONS.includes(String(patch.icon || '')) ? String(patch.icon) : ''

    if (icon) {
      next.icon = icon
    } else {
      delete next.icon
    }
  }

  if (patch && 'image' in patch) {
    const image = /^data:image\//.test(String(patch.image || '')) ? String(patch.image) : ''

    if (image) {
      next.image = image
    } else {
      delete next.image
    }
  }

  if (patch && 'face' in patch) {
    const face = FOLDER_FACES.includes(String(patch.face || '')) ? String(patch.face) : ''

    if (face) {
      next.face = face
    } else {
      delete next.face
    }
  }

  setSections({
    ...current,
    sections: current.sections.map(section => (section.id === id ? next : section))
  })

  return next
}

function renameSection(id, name) {
  const clean = String(name || '').trim()

  if (!clean) {
    return
  }

  const current = $sections.get()

  setSections({
    ...current,
    sections: current.sections.map(section => (section.id === id ? { ...section, name: clean } : section))
  })
}

function deleteSection(id) {
  const current = $sections.get()
  const members = { ...current.members }
  const released = []

  for (const [profile, sectionId] of Object.entries(members)) {
    if (sectionId === id) {
      delete members[profile]
      released.push(profile)
    }
  }

  // …and anyone the BOTS document still files there (a group made in Bot Mode has
  // no entry in this pane's map at all).
  for (const [name, row] of Object.entries(rowsByName)) {
    if (row && row.botsMeta && String(row.botsMeta.sectionId || '') === String(id)) {
      released.push(name)
    }
  }

  if (released.length) {
    void writeSectionMembership([...new Set(released)], null)
  }

  setSections({
    collapsed: current.collapsed.filter(key => key !== id),
    members,
    sections: current.sections.filter(section => section.id !== id)
  })
}

/** `{profile: row}` from the last roster paint. Only the section writer needs it,
 *  and only to read each profile's current `hermes-bots` document. */
let rowsByName = {}

/** File profiles into a section in the BOTS pane's own document.
 *
 *  One grouping means one writer: `ui_meta['hermes-bots'].sectionId` +
 *  `sectionName` is what Bot Mode reads, so this pane writes it too (the user,
 *  2026-11-13: a group made in one surface must show in the other). The slice is
 *  REPLACED wholesale by `profiles.configure`, so every write starts from the
 *  profile's current document — anything else it holds (colour, title) survives.
 *  Best effort: the local section store is already updated by the caller, and a
 *  refusal is surfaced on the row rather than throwing out of a drag. */
async function writeSectionMembership(profiles, section) {
  const sectionId = section && section.id ? String(section.id) : ''
  const sectionName = section && section.name ? String(section.name).trim() : ''

  await Promise.all(
    (profiles || []).map(async name => {
      const row = rowsByName[String(name)] || null

      // No row read yet (the very first tick after a restart): writing now would
      // replace the profile's whole Bots document — colour, title — with a bare
      // pointer. The local store already holds the membership; the next tick,
      // once the roster is known, writes it through.
      if (!row) {
        return
      }

      const meta = row.botsMeta && typeof row.botsMeta === 'object' ? row.botsMeta : {}
      const next = { ...meta }

      if (sectionId) {
        next.sectionId = sectionId
        next.sectionName = sectionName || undefined
      } else {
        delete next.sectionId
        delete next.sectionName
      }

      try {
        await host.request('profiles.configure', { name, ui_meta: { [BOTS_META_KEY]: next } })
      } catch {
        /* the local store is the source until the next roster poll */
      }
    })
  )
}

/** Adopt the sections Bot Mode already knows about into this pane's own store.
 *
 *  The two have written the same grouping since 2.1.0 — Bot Mode's
 *  `ui_meta['hermes-bots']` and this pane's `messenger-sections-v1` — but only the
 *  local document was ever READ on boot, so a window that lost its storage showed
 *  every profile ungrouped again (the user, 2026-12-03: "The profile grouping is not
 *  saving between restarts"). Now the roster heals the local store from the
 *  profiles themselves: whichever document survived the restart wins, and they
 *  agree again before the next draw.
 */
function adoptBotSections(rows) {
  const current = $sections.get()
  const sections = [...(current.sections || [])]
  const members = { ...(current.members || {}) }
  let changed = false

  for (const row of rows || []) {
    const meta = row?.botsMeta && typeof row.botsMeta === 'object' ? row.botsMeta : {}
    const id = String(meta.sectionId || '').trim()

    if (!id) {
      continue
    }

    if (!sections.some(section => section.id === id)) {
      sections.push({ id, name: String(meta.sectionName || '').trim() || 'Group' })
      changed = true
    }

    if (members[row.name] !== id) {
      members[row.name] = id
      changed = true
    }
  }

  if (changed) {
    setSections({ ...current, members, sections })
  }

  return changed
}

function moveToSection(profiles, sectionId) {
  const current = $sections.get()
  const members = { ...current.members }

  for (const profile of profiles) {
    if (sectionId === UNASSIGNED) {
      delete members[profile]
    } else {
      members[profile] = sectionId
    }
  }

  setSections({ ...current, members })

  const section =
    sectionId === UNASSIGNED ? null : ($sections.get().sections || []).find(entry => entry.id === sectionId) || null

  void writeSectionMembership(profiles, section)
}

function toggleCollapsed(id) {
  const current = $sections.get()

  setSections({
    ...current,
    collapsed: current.collapsed.includes(id)
      ? current.collapsed.filter(key => key !== id)
      : [...current.collapsed, id]
  })
}

function toggleToasts() {
  const next = !$activityToasts.get()

  $activityToasts.set(next)
  persist(TOASTS_KEY, next)
}

// ── data layer ──────────────────────────────────────────────────────────────

/** `last_active` arrives in unix SECONDS (see hermes-bots/types.ts). */
function secondsToMs(value) {
  const n = Number(value)

  return Number.isFinite(n) && n > 0 ? n * 1000 : null
}

function metaOf(profile) {
  const raw = profile?.ui_meta?.[META_KEY]
  const legacy = profile?.ui_meta?.[LEGACY_META_KEY]

  if (raw && typeof raw === 'object') return raw

  return legacy && typeof legacy === 'object' ? legacy : {}
}

/** The 'hermes-bots' slice of a profile's ui_meta — the SAME document the Bots
 *  pane writes. The pane EDITS it too now (see EditProfileDialog), which is what
 *  makes a name/colour change in either pane show up in the other. */
function botsMetaOf(profile) {
  const raw = profile?.ui_meta?.[BOTS_META_KEY]

  return raw && typeof raw === 'object' ? raw : {}
}

/** The colour the user PICKED for a profile — the same `hermes-bots.color` the
 *  Bots editor writes, so a pick in either pane is the other's pick.
 *
 *  Opt-in by construction, and that is the whole reason this is a helper: a
 *  profile with no pick must stay on the theme's neutral. `profileColor(name)`
 *  invents a hue from the name for EVERY named profile, so filling from that
 *  would turn the rail into per-profile confetti. The reviewer, 2026-10-10: "yes, fill
 *  is opt-in". Accepts a roster profile or one of the pane's own rows. Pure. */
function fillOf(source) {
  const raw = source?.botsMeta?.color ?? botsMetaOf(source).color

  return String(raw || '').trim() || null
}

/** A profile's visible name, resolved in the SAME order the Bots pane resolves
 *  it (`hermes-bots/labels.ts` `displayName`): the bot's own title first, then
 *  the core profile display name, then the profile's name — with the primary
 *  profile reading as Hermes rather than as "default". Reading the SAME field
 *  Bots writes is the whole point: a title set in Bots is the name here. Pure. */
function botLabel(profile) {
  const title = String(botsMetaOf(profile).title || '').trim()

  if (title) {
    return title
  }

  const display = String(profile?.display_name || profile?.title || '').trim()

  if (display) {
    return display
  }

  const name = String(profile?.name || '')

  return name.trim().toLowerCase() === 'default' ? 'Hermes' : name
}

/** Gateway row → the small view model the pane renders. */
function toRow(profile) {
  const meta = metaOf(profile)
  const last = profile?.last_session || null
  const workerS = Number(profile?.worker_session?.last_active) || null
  const nowS = Date.now() / 1000
  const lastActiveS = last ? Number(last.last_active) || null : null

  return {
    name: String(profile?.name || ''),
    label: botLabel(profile),
    isDefault: Boolean(profile?.is_default),
    hasAvatar: Boolean(profile?.has_avatar),
    hidden: meta.hidden === true,
    botsMeta: botsMetaOf(profile),
    // Markdown markers are OUT of the roster's second line (0.12.0): the row shows a message the way
    // a reader reads it, not the way its author typed it. `stripMarkdown` is the vendored shared
    // module inlined above — one policy, the phone's copy of the same file.
    preview: last ? stripMarkdown(String(last.preview || last.title || ''), 0) : '',
    // The id core keys live state by — the dot and any unread write must use
    // the SAME one, or the two describe different conversations.
    sessionId: last?.id ? String(last.id) : null,
    messages: Number(last?.message_count || 0),
    lastActiveMs: secondsToMs(lastActiveS),
    lastActiveS,
    active: Boolean(workerS && nowS - workerS < ACTIVE_WINDOW_S),
    working: Boolean(workerS && nowS - workerS < WORKER_ACTIVE_WINDOW_S)
  }
}

/** Default profile first, then a STABLE alphabetical order — a roster that
 *  reshuffles itself on every 5s poll is not a feature. */
function compareRows(a, b) {
  if (a.isDefault !== b.isDefault) {
    return a.isDefault ? -1 : 1
  }

  return a.label.localeCompare(b.label)
}

/** Watermark bookkeeping: an ADVANCE in a profile's `last_active` means a turn
 *  landed. The first poll only seeds. The current profile is skipped — its dot
 *  is core-led, and marking it unread would badge work the user is watching. */
function trackActivity(rows, currentProfile) {
  const fresh = new Map()

  for (const row of rows) {
    fresh.set(row.name, row.lastActiveS)

    if (!watermarksSeeded || row.name === currentProfile) {
      continue
    }

    const before = watermarks.get(row.name)

    if (row.sessionId && before != null && row.lastActiveS != null && row.lastActiveS > before) {
      markSessionUnreadFinished(row.sessionId, row.name)

      if ($activityToasts.get() && lastToastedPreview.get(row.name) !== row.preview) {
        lastToastedPreview.set(row.name, row.preview)
        host.notify({
          kind: 'info',
          message: stripMarkdown(row.preview, 140) || 'Open the session to see it.',
          title: `${row.label} has new activity`
        })
      }
    }
  }

  watermarks = fresh
  watermarksSeeded = true
}

// ── P8b: the profile row's dot is an AGGREGATE of its sessions ───────────────

/** The class core paints each session state with, copied from
 *  `app/chat/session-status-dot.tsx` (`DOT_VARIANTS`). Core's own
 *  `sessionDotClassName` is NOT exported to plugins, so the pane carries its own
 *  copy — and every class here is one core itself uses, so it is already in the
 *  compiled stylesheet (tests/classes.mjs proves it, the way it proves the
 *  pane's other classes: a plugin loads at runtime and cannot invent a
 *  utility). */
const ROLLUP_DOT = {
  'needs-input': 'size-1.5 rounded-full bg-amber-500',
  idle: 'size-1 rounded-full bg-(--ui-text-quaternary)',
  unread: 'size-1.5 rounded-full bg-(--ui-success)'
  // No `working` here, on purpose: the PROFILE aggregate never paints blue. A
  // session that is merely running is not news about the profile, and a row lit
  // blue for its own agent could never read as quiet. The per-SESSION dot still
  // carries it — `dotStateFor` below is untouched (The reviewer, 2026-10-11: "drop blue
  // (from profile, keep in session statusdot)").
}
/** Ink for the COUNT badge, by state. An inline `var()` rather than a class: the
 *  badge is micro-type on the pane's own chip, and a variable that did not
 *  resolve degrades to the inherited colour — never to an invisible numeral. */
const ROLLUP_INK = {
  'needs-input': 'var(--color-amber-500)',
  unread: 'var(--ui-success)'
  // No `working` (see ROLLUP_DOT): the badge never counts a running session.
}
/** i18n keys for the dot's label, by state. */
const DOT_TITLE_KEY = {
  'needs-input': 'dotNeedsInput',
  idle: 'dotIdle',
  unread: 'dotUnread'
}
/** Live statuses that mean a TURN IS RUNNING (`_session_live_status`).
 *  `waiting` is deliberately absent: it is the pending server→client request —
 *  a clarify/approval blocking the turn — which is core's amber, not accent. */
const LIVE_WORKING = new Set(['resuming', 'starting', 'streaming', 'working'])
/** How many of a profile's sessions the dot read looks at. 500 is the endpoint's
 *  own ceiling (`Query(le=500)` and the SDK's `Math.min(500, …)`), which is also
 *  the honest bound on this bucket: a row past the page cannot be counted, so a
 *  profile with more than 500 sessions can hide an old unread one. The roster is
 *  ordered by `created`, so what is inside the page is the newest 500. */
const ROLLUP_LIST_LIMIT = 500

/** How long a nameless profile's head is trusted (see `orphanHead`). */
const ORPHAN_HEAD_TTL_MS = 60000
/** Per-profile row cache for the dot read: `{profile: {at, rows, stamp}}`.
 *  The roster poll runs every 5s and a profile's rows change only when it moves
 *  — re-reading twenty-odd `state.db` files on every tick would be a fan-out
 *  with nothing to show for it. A profile whose roster STAMP moved re-reads at
 *  once; everything else re-reads at most once per TTL, because `unread` can
 *  also change with NO activity to see (opening a session clears it, and without
 *  the TTL the emerald would sit there until that profile's next turn). Exported
 *  for the harness, which drives several polls in a row. */

/** `{profile: {state, count, counts}}` — the roster's aggregate dots, written by
 *  fetchRoster's poll and read by every ProfileRow. Empty until the first poll
 *  lands, which is what makes the fallback dot the initial state. */
/** `{profile: {waiting, newest, newestAt}}` — WHICH session an aggregate's light
 *  should be pointed at. It carries no colour: core paints it (see `rollupLightNode`). */
const $profileLights = atom({})

const $profileDots = atom({})
/** How many sessions are WAITING on the user, across every profile — the number
 *  both launchers (titlebar + status bar) show.
 *
 *  One `session.active_list` read, the same RPC the dots are built from, so the
 *  number and the dots cannot disagree about what "waiting" means. Deliberately
 *  NOT the roster poll: that one only runs while the pane is mounted, and a
 *  launcher has to be right precisely when it is not.
 *
 *  `unread` is not counted here even though a profile's dot counts it: the
 *  watermark behind it is written by client PATCH paths and is NULL on every
 *  store this pane has seen, so a launcher counting it would show a number that
 *  never clears. What the pane knows for certain is who is blocked on an answer. */
const $awaitingCount = atom(0)
/** Slow on purpose: this is a launcher's number, not a live transcript. */
const AWAITING_POLL_MS = 15000

async function refreshAwaitingCount() {
  try {
    const rows = await liveSessionRows()
    const waiting = rows.filter(row => String(row?.status || '') === 'waiting').length

    if ($awaitingCount.get() !== waiting) {
      $awaitingCount.set(waiting)
    }
  } catch {
    // A launcher's number is not worth a toast. The next tick tries again.
  }
}
/** Per-SESSION state, from the same sweep that feeds the profile dots:
 *  `{sessionId: 'needs-input' | 'working' | 'unread' | 'idle'}`.
 *
 *  The flat list groups its rows under Unread / Running / Read, and that answer
 *  has to come from ONE place — the same `dotStateFor` the dots are painted
 *  from, or the divider and the dot beside a row could disagree. */
const $sessionStates = atom({})
/** Diagnostic, and the only way to answer "does the sweep even SEE a running
 *  session?" without the app in front of me: `{total, working}` from the same
 *  `session.active_list` read the states are built from, painted in the toolbar
 *  while a status report is being chased. Delete with the fix. */
const $liveInfo = atom({ total: 0, working: 0 })
/** `{storedId: ms}` of each session's LAST ACTIVITY, from the same per-profile
 *  read the dots use. It exists because `session.list` — the RPC every row here
 *  is drawn from — does not project `last_active` at all (`_session_row_summary`
 *  sends id/title/preview/started_at/message_count/source and nothing else), so
 *  every row fell back to `started_at` and showed its CREATION time (the user,
 *  2026-11-12: "the time shown should be the time of last activity"). The sweep
 *  already reads the rows that carry it; this publishes them. */
const $lastActive = atom({})

/** The dot ONE session shows, from the two sources a plugin can read. The
 *  priority is core's own (`$sessionDotStateById`): a session blocked on a
 *  question outranks one that is merely producing, which outranks one that
 *  finished unread. Pure. */
function dotStateFor(liveStatus, unread) {
  if (liveStatus === 'waiting') {
    return 'needs-input'
  }

  if (LIVE_WORKING.has(String(liveStatus || ''))) {
    return 'working'
  }

  return unread ? 'unread' : 'idle'
}

/** Live rows → `{storedSessionId: status}`. `session.active_list` keys a session
 *  twice — `session_id` is the RUNTIME id, `session_key` the STORED id every row
 *  and dot is keyed by — so only the second is usable here. A row missing either
 *  half is dropped rather than guessed at. Pure. */
function liveStatusMap(rows) {
  const map = {}

  for (const row of rows || []) {
    const status = String(row?.status || '')

    if (!status) {
      continue
    }

    // `session.active_list` labels a live session `agent.session_id or
    // session_key or <runtime sid>` (core's `_session_lookup_key`), so the ONE
    // key it reports is whichever of those exists — the runtime id for a session
    // this app resumed, the stored id for one it created. Filing each status
    // under every id the row carries is what lets a stored-id row find it
    // (The reviewer, 2026-11-12: nothing moved into Running while `live 3/39` said
    // three sessions were working).
    for (const key of [row?.session_key, row?.id]) {
      const id = String(key || '')

      if (id) {
        map[id] = status
      }
    }
  }

  return map
}

/** A row's live status, resolved through EVERY id it answers to: the stored id,
 *  the runtime id `session.list` calls `resolved_id`, and its compression
 *  lineage. Pure. */
function liveStatusForRow(session, live) {
  for (const key of rowIdentities(session || {})) {
    const status = String(live?.[String(key || '')] || '')

    if (status) {
      return status
    }
  }

  return ''
}

/** The state a rendered row should be drawn in — its own, or the one filed
 *  under any alias of it. Pure. */
function stateForRow(session, states) {
  for (const key of rowIdentities(session || {})) {
    const state = states?.[String(key || '')]

    if (state) {
      return state
    }
  }

  return undefined
}

/** The roster's aggregate dots, one per profile the roster knows.
 *
 *  Each light says what the pane could read about that profile: the newest stored
 *  session, its live status, and — when a store has answered — how many sessions it
 *  considers unread. The rule has not changed since this read a page per profile: a
 *  WAITING session outranks everything, unread comes next, and a merely RUNNING
 *  session lights nothing but the pulse (the user, 2026-10-11: "drop blue (from
 *  profile, keep in session statusdot)").
 *
 *  The count is what AWAITS him — waiting + unread — never every live session, so
 *  answering one blocked session drops the number at once. The full split stays for
 *  the tooltip.
 */
function rollupsFromLights(lights) {
  const rollups = {}

  for (const [name, light] of Object.entries(lights || {})) {
    const waiting = light?.waiting ? 1 : 0
    const unread = Number(light?.unread || 0)
    const working = LIVE_WORKING.has(String(light?.newestLive || '')) ? 1 : 0

    rollups[name] = {
      count: waiting + unread,
      counts: { 'needs-input': waiting, unread, working },
      pulse: working > 0,
      state: waiting ? 'needs-input' : unread ? 'unread' : 'idle'
    }
  }

  return rollups
}

/** A profile's newest conversation, for the profiles the roster cannot name one
 *  for. Asked at most once a minute: the backend read behind it walks the store,
 *  and a poll every few seconds must not do that for a dozen profiles. A profile
 *  that gains a session stops being an orphan on the next poll, which is what
 *  keeps this fresh — the cache only has to survive until then. */
let orphanHeads = new Map()

async function orphanHead(name) {
  const hit = orphanHeads.get(name)

  if (hit && Date.now() - hit.at < ORPHAN_HEAD_TTL_MS) {
    return hit.head
  }

  let head = null

  try {
    const rows = await listConversations(name, 1, { force: true })

    head = Array.isArray(rows) && rows[0] ? rows[0] : null
  } catch {
    head = null
  }

  orphanHeads.set(name, { at: Date.now(), head })

  return head
}

async function fetchRoster() {
  const focusedNow = host.state.focusedStoredSessionId?.get?.() || ''
  const res = await host.request('profiles.list', { include_sessions: true })
  const rows = Array.isArray(res?.profiles) ? res.profiles : []
  const mapped = rows.map(toRow).filter(row => !row.hidden).sort(compareRows)

  adoptBotSections(mapped)
  trackActivity(mapped, host.state.profile.get())
  // The section writer reads each profile's CURRENT Bots document from here.
  rowsByName = Object.fromEntries(mapped.map(row => [row.name, row]))

  // THE DOTS' ONE READ — and it is the roster itself.
  //
  // Everything here used to come from a `session.list` per profile, and that door
  // answers an EMPTY page for most profiles (a live window logged 31 profiles, 31
  // idle dots, not one row: the user, 2026-12-03, "I see no change in the status
  // dots"). `profiles.list` — already fetched, already on screen — carries what an
  // aggregate actually needs: each profile's newest stored session and its recency.
  //
  // The COLOUR is not decided here at all. `aggregatePaint` hands the newest id to
  // core's own `SessionStatusDot`, which paints exactly what the row beside it
  // paints; the watermark (`last_read_at`) is zero on every store this pane has
  // seen, so a colour derived from the store would be a guess. What the pane does
  // know better than the store is WHO IS WAITING — `session.active_list` — and that
  // it paints itself, amber.
  // First sight of a session is a READ, not a backlog (see seedSeen). Seeded at
  // the moment the app was last watching, then the stamp moves to now — a session
  // that finishes between two polls is therefore unread on the next one.
  const watchingSince = notePoll()

  seedSeen(
    mapped.map(row => [row.sessionId, Number(row.lastActiveS || 0) * 1000]),
    watchingSince
  )

  try {
    const live = await liveSessionRows()
    const liveMap = liveStatusMap(live)
    const lights = {}
    const lastActive = {}

    for (const row of mapped) {
      const newest = String(row.sessionId || '')
      const status = String(liveMap[newest] || '')

      const newestMs = Number(row.lastActiveS || 0) * 1000
      const seenAt = Number(($seen.get() || seenSessions)[newest] || 0)
      // The session on screen is being read as the poll runs: it is never unread
      // while it is open in front of him.
      const onScreen = Boolean(newest) && newest === String(focusedNow || '')

      lights[row.name] = {
        newest,
        newestAt: Number(row.lastActiveS || 0),
        newestLive: status,
        // A session that ran while he was not looking, and is not running now,
        // is what makes a profile's light emerald. The watermark is the pane's
        // own (`seedSeen`/`noteSeen`): core's `last_read_at` is never written for
        // a session opened from here, so trusting it kept every dot neutral.
        unread: !status && !onScreen && newestMs > 0 && newestMs > seenAt ? 1 : 0,
        // Only the newest session can be attributed to a profile without a store
        // read per profile, and that is the one a dot is about.
        waiting: status === 'waiting' ? newest : ''
      }
    }

    // NO PROFILE WITHOUT A LIGHT (the user, 2026-12-03: "applied to all profiles,
    // with no exception"). A profile the roster could not name a session for — a
    // store whose newest rows are all machine runs, or one the roster's attach
    // could not open — got no witness at all, so its dot could only ever be the
    // neutral one while its sessions came and went. Ask the backend that profile's
    // newest conversation, once, and cache the answer: this is the same door the
    // list reads, and it is the only one that answers for these profiles.
    const orphans = mapped.filter(row => !row.sessionId)

    // A profile that HAS a session in the roster drops its cached head: the next
    // poll reads the fresher one from the roster itself.
    for (const name of [...orphanHeads.keys()]) {
      if (!orphans.some(row => row.name === name)) {
        orphanHeads.delete(name)
      }
    }

    if (orphans.length) {
      const heads = await Promise.all(orphans.map(async row => [row.name, await orphanHead(row.name)]))

      for (const [name, head] of heads) {
        const id = String(head?.id || '')

        if (!id || !lights[name]) {
          continue
        }

        const status = String(liveMap[id] || '')

        lights[name] = {
          ...lights[name],
          newest: id,
          newestAt: Number(head?.last_active || 0) || lights[name].newestAt,
          newestLive: status,
          waiting: status === 'waiting' ? id : lights[name].waiting
        }

        if (Number(head?.last_active || 0) > 0) {
          lastActive[id] = Number(head.last_active)
        }
      }
    }

    $profileLights.set(lights)
    $profileDots.set(rollupsFromLights(lights))

    // A session's own state, for the list's dividers: live says what it can, and a
    // missing id reads idle, the neutral bucket.
    const sessionStates = {}

    for (const [id, status] of Object.entries(liveMap)) {
      sessionStates[id] = dotStateFor(status, false)
    }

    for (const row of mapped) {
      const newest = String(row.sessionId || '')

      if (newest && Number(row.lastActiveS || 0) > 0) {
        lastActive[newest] = Number(row.lastActiveS) * 1000
      }
    }

    lastActiveById = lastActive
    $sessionStates.set(sessionStates)
    $lastActive.set(lastActive)

    $liveInfo.set({
      total: Object.keys(liveMap).length,
      working: Object.values(liveMap).filter(status => LIVE_WORKING.has(String(status || ''))).length
    })
  } catch (error) {
    // Nothing here may take the roster down with it — and a silent catch is how a
    // dot sweep can read "everything is idle" for a week. Say it once per shape.
    if (String(error?.message || error) !== dotSweepRefusal) {
      dotSweepRefusal = String(error?.message || error)
      console.error('[personae] dot sweep threw ' + JSON.stringify({ message: dotSweepRefusal }))
    }
  }

  return mapped
}

/** Sessions of one profile, read through the source primary — no backend dial
 *  and no profile switch (`host.listPersistedSessions` opens that profile's
 *  state.db directly). This is what makes "a keyword in a conversation with
 *  profile X" reachable from this pane at all.
 *
 *  Three reads per profile, because each one has a blind spot the others cover:
 *   1. the live page — titles, previews, cwd of the newest 200;
 *   2. the ARCHIVE — `session.list` cannot serve it at all, so a title match in
 *      a chat the user archived was simply unsearchable before this;
 *   3. message bodies — the pane's own backend (FTS over `state.db`).
 *  One broken profile contributes nothing: a search must not fail because one
 *  store is unreadable. What it must NOT do is fail silently — the outcome is
 *  published in `$searchHealth` and the pane says so. */
async function searchInSessions(profiles, needle) {
  const byProfile = {}
  const failed = []
  let unavailable = false

  await Promise.all(
    profiles.map(async profile => {
      try {
        const page = await host.listPersistedSessions(null, { limit: 200, profile })
        const hits = (Array.isArray(page?.sessions) ? page.sessions : []).filter(session =>
          sessionMatches(session, needle)
        )

        if (hits.length) {
          byProfile[profile] = hits
        }
      } catch {
        // A profile with an unreadable or absent store contributes nothing.
      }
    })
  )

  // The archive, through the same read the "View Archived" drill-down uses.
  // `null` is "cannot tell" (no backend / refused), which is a different thing
  // from an empty archive — only the latter means "nothing to find here".
  await Promise.all(
    profiles.map(async profile => {
      const rows = await listArchivedSessions(profile)

      if (!Array.isArray(rows)) {
        return
      }

      const hits = rows
        .filter(session => sessionMatches(session, needle))
        .map(session => ({ ...session, archived: true }))

      if (hits.length) {
        byProfile[profile] = [...hits, ...(byProfile[profile] || [])]
      }
    })
  )

  const bodies = await Promise.all(profiles.map(async profile => [profile, await bodySearch(profile, needle)]))

  for (const [profile, found] of bodies) {
    if (found?.unavailable) {
      unavailable = true

      continue
    }

    if (found?.error) {
      failed.push(profile)

      continue
    }

    mergeBodyHits(byProfile, profile, found?.results)
  }

  $searchHealth.set({ failed, unavailable })

  return byProfile
}

/** Message BODIES are the one thing the RPC surface cannot read (every
 *  `session.*` method returns session metadata), so the pane's own Python
 *  backend does the FTS read: `/api/plugins/personae/search`, read-only, one
 *  profile per call. `ctx.rest` is namespaced to this plugin, which is why
 *  that backend exists at all.
 *
 *  Three answers, not two — "no match", "this profile's read refused" and "the
 *  backend is not there at all" are DIFFERENT states, and collapsing them into
 *  one null is what made a dead backend look like an empty result. The caller
 *  publishes them (see `$searchHealth`); the UI is the one that decides how
 *  loud to be about it.
 *
 *  `role=user,assistant` asks the backend for conversational rows only, and the
 *  pane groups/deprioritises tool rows itself if the running backend predates
 *  that filter (an unknown query parameter is ignored, so the call is safe
 *  against both). Tool rows are the reason 40 hits could be 37 rows of escaped
 *  JSON: BM25 loves them and they are never what a person is looking for. */
async function bodySearch(profile, needle) {
  const rest = ctxRef?.rest

  if (typeof rest !== 'function') {
    return { results: [], unavailable: true }
  }

  try {
    const data = await rest(
      `/search?q=${encodeURIComponent(needle)}&profile=${encodeURIComponent(profile)}&limit=${SEARCH_BODY_LIMIT}&role=user,assistant`
    )

    if (!data || typeof data !== 'object' || data.error) {
      return { error: String(data?.error || 'unreadable response'), results: [] }
    }

    return { results: Array.isArray(data.results) ? data.results : [] }
  } catch (error) {
    return { error: String(error?.message || error || 'search failed'), results: [] }
  }
}

/** One backend match → the shape `SessionHit` already renders. The snippet IS
 *  the matched message, so it becomes the row's preview; `body: true` marks
 *  where it came from.
 *
 *  0.12.0: the markers come out HERE, "on the way in, not on the way out" — the
 *  snippet is the row's own text from this point on, so a later consumer cannot
 *  show it with `**` still in it by forgetting a call.
 *
 *  1.4.0: `conversational` rides along, because the role is what decides which
 *  of a session's matches is worth SHOWING. A tool row is machine output (file
 *  dumps, escaped JSON) and it beat the user's own sentence under BM25. */
function bodyHit(row) {
  const snippet = stripMarkdown(String(row?.snippet || '').replace(/>>>|<<</g, ''), 0)

  return {
    body: true,
    conversational: String(row?.role || '').trim().toLowerCase() !== 'tool',
    id: String(row?.session_id || row?.id || ''),
    last_active: row?.timestamp || row?.last_active || null,
    preview: snippet,
    title: String(row?.title || '')
  }
}

/** Fold backend body matches into the sweep's per-profile map, AGGREGATED BY
 *  SESSION.
 *
 *  The raw read is one row per matching MESSAGE, BM25-ranked — so "40 hits" is
 *  routinely three sessions' worth of tool output drawn as forty near-identical
 *  rows, with the chat the user actually meant ranked below the noise. One row
 *  per session instead, carrying how many messages matched and the BEST text
 *  the session has to show: a conversational match always beats a tool one, and
 *  sessions with something conversational in them sort ahead of tool-only ones
 *  (the backend's own relevance order is kept inside each group).
 *
 *  A session the metadata sweep already found keeps ONE row, ENRICHED: its
 *  title is worth more than a snippet, and its place in the list is where the
 *  other reads already put it. */
function mergeBodyHits(byProfile, profile, results) {
  const rows = (Array.isArray(results) ? results : []).map(bodyHit).filter(hit => hit.id)

  if (!rows.length) {
    return byProfile
  }

  const order = []
  const groups = new Map()

  for (const hit of rows) {
    let group = groups.get(hit.id)

    if (!group) {
      group = { hit, matches: 0, toolOnly: true }
      groups.set(hit.id, group)
      order.push(hit.id)
    }

    group.matches += 1

    // Only the FIRST conversational row may claim the snippet: the rows arrive
    // in the backend's relevance order, so a later one cannot be better.
    if (hit.conversational && group.toolOnly) {
      group.hit = hit
      group.toolOnly = false
    }
  }

  const grouped = order.map(id => {
    const group = groups.get(id)

    return { ...group.hit, matches: group.matches, toolOnly: group.toolOnly }
  })
  const known = byProfile[profile] || []
  const enriched = known.map(hit => {
    const match = grouped.find(entry => String(entry.id) === String(hit.id))

    return match
      ? { ...hit, body: true, matches: match.matches, preview: match.preview || hit.preview, toolOnly: match.toolOnly }
      : hit
  })
  const fresh = grouped.filter(entry => !known.some(hit => String(hit.id) === String(entry.id)))
  const ranked = [...fresh.filter(entry => !entry.toolOnly), ...fresh.filter(entry => entry.toolOnly)]

  byProfile[profile] = [...ranked, ...enriched]

  return byProfile
}

/** The app's own matching fields (`lib/session-search.ts`), minus the source
 *  vocabulary this pane doesn't render. */
/** Search results, made to agree with what is ON SCREEN: the deep search reads the
 *  stores and the archive, while the list is drawn from the listing — and a
 *  session whose stored title is empty but whose row shows a title (or the other
 *  way round) was unfindable by the name the user was reading. Every row the
 *  pane already holds is matched too, so "I can see it, so I can find it".
 *  Pure; `needle` arrives already lowercased. */
function mergeSearchHits(byProfile, deepHits, needle) {
  const needleText = String(needle || '').trim().toLowerCase()
  const merged = { ...(deepHits || {}) }

  if (!needleText) {
    return merged
  }

  for (const [profile, rows] of Object.entries(byProfile || {})) {
    const known = new Set((merged[profile] || []).map(row => String(row?.id || '')))
    const extra = (Array.isArray(rows) ? rows : []).filter(
      session => !known.has(String(session?.id || '')) && sessionMatches(session, needleText)
    )

    if (extra.length) {
      merged[profile] = [...(merged[profile] || []), ...extra]
    }
  }

  return merged
}

/** What the Sessions tab's search calls a source: the same label and the same
 *  aliases (`apps/desktop/src/lib/session-source.ts`), so "telegram" and "tg"
 *  find the same rows here as they do there. */
const SEARCH_SOURCE_LABELS = {
  acp: 'ACP',
  api_server: 'API',
  bluebubbles: 'iMessage',
  cli: 'CLI',
  codex: 'Codex',
  desktop: 'Desktop',
  discord: 'Discord',
  email: 'Email',
  gateway: 'Gateway',
  kanban: 'Kanban',
  local: 'Local',
  matrix: 'Matrix',
  mattermost: 'Mattermost',
  oneshot: 'One-shot',
  photon: 'Photon',
  qqbot: 'QQ',
  signal: 'Signal',
  slack: 'Slack',
  sms: 'SMS',
  telegram: 'Telegram',
  tui: 'TUI',
  webhook: 'Webhook',
  weixin: 'WeChat',
  whatsapp: 'WhatsApp',
  yuanbao: 'Yuanbao'
}

const SEARCH_SOURCE_ALIASES = {
  bluebubbles: ['apple messages', 'imessage'],
  cli: ['terminal'],
  desktop: ['app', 'gui'],
  local: ['machine'],
  photon: ['imessage', 'messages'],
  qqbot: ['qq'],
  telegram: ['tg'],
  tui: ['terminal'],
  weixin: ['wechat'],
  whatsapp: ['wa']
}

/** The searchable text for one row: the SAME fields the Sessions tab matches
 *  (the user, 2026-12-04: "search should be the same as the one used in the
 *  Sessions tab") — id, lineage root, title, preview, workspace, branch, and the
 *  source's label and aliases. The title falls back to the preview because a
 *  stored session often has no title at all, and the row still shows something. */
function searchableText(session) {
  const source = String(session?.source || '').trim().toLowerCase()
  const title = String(session?.title || '').trim()

  return [
    session?.id,
    session?._lineage_root_id,
    title,
    // a row with no title is shown by its first line; searching for that line
    // must work, or the name on screen is not a name the pane can find
    title ? '' : session?.preview,
    session?.preview,
    session?.cwd,
    session?.git_branch,
    SEARCH_SOURCE_LABELS[source] || source,
    ...(SEARCH_SOURCE_ALIASES[source] || [])
  ]
}

function sessionMatches(session, needle) {
  const wanted = String(needle || '').trim().toLowerCase()

  if (!wanted) {
    return true
  }

  return searchableText(session).some(value => String(value || '').toLowerCase().includes(wanted))
}

function matchesActivity(row, filter, nowMs) {
  // 'all' is a pass-through, not a bucket — without this the default filter
  // state would hide every row that is not "old".
  if (!filter || filter === 'all') {
    return true
  }

  if (filter === 'active') {
    return row.active
  }

  const at = row.lastActiveMs

  if (!at) {
    return filter === 'older'
  }

  const recent = nowMs - at <= RECENT_WINDOW_S * 1000

  return filter === 'recent' ? recent : !recent
}

/** One pass: query → kind → activity → profile.
 *
 *  The order is the fix, not a detail. A search is the user's most explicit
 *  statement about what they want on screen, so a row that ANSWERS the query is
 *  drawn before any view filter gets a vote: with the filters first, the
 *  profile holding the match could be filtered out of the roster entirely (a
 *  kind or activity filter the user set an hour ago), and "my session isn't
 *  there" is exactly what that looks like. The filters resume the moment the
 *  box is empty. */
function visibleRows(rows, { activity, kind, matchesByProfile, nowMs, query }) {
  const needle = String(query || '').trim().toLowerCase()

  return rows.filter(row => {
    if (needle) {
      if (matchesByProfile?.[row.name]?.length) {
        return true
      }

      return (
        row.label.toLowerCase().includes(needle) ||
        row.name.toLowerCase().includes(needle) ||
        // 0.12.0 leaves THIS line alone, deliberately: it matches the RAW preview. The rows carry a
        // stripped preview now (the display policy), but the matcher's job is search semantics, and
        // stripping before matching would change which rows answer a query — a search change smuggled
        // into a formatting batch is exactly the kind of thing nobody can attribute later.
        row.preview.toLowerCase().includes(needle)
      )
    }

    if (kind === 'withSessions' && row.messages < 1) {
      return false
    }

    if (kind === 'noSessions' && row.messages > 0) {
      return false
    }

    if (!matchesActivity(row, activity, nowMs)) {
      return false
    }

    // The profile axis is GONE: the rail down the left edge narrows the flat
    // list, and a roster row IS a profile, so a second checklist had nothing to
    // add but a second place to look (the user, 2026-12-01).
    return true
  })
}

/** `sessionIdOf(session)`, or the stored id when there is no live id to prefer. */
function anySessionId(session) {
  return String(session?.resolved_id || session?.id || '')
}

/** "Archive all up to this point" (The reviewer, 2026-10-16): every session of ONE
 *  profile whose last activity is STRICTLY older than the clicked one's.
 *
 *  Pure, and deliberately NOT "the rows below this one on screen": the drawn
 *  list is capped at ten, sorted by whatever mode the user picked, and possibly
 *  filtered — while this verb is a statement about the profile's whole history.
 *  The caller therefore passes the FULL list (`session.list` at its ceiling),
 *  and the count it reports is the count it will act on.
 *
 *  A session with no readable timestamp is LEFT OUT: it cannot be placed in
 *  time, and archiving by guess is not something the user can undo one row at a
 *  time. The clicked session is never in the result — archiving it is what the
 *  ordinary Archive verb is for. */
function sessionsUpTo(sessions, targetId) {
  const list = Array.isArray(sessions) ? sessions : []
  const wanted = String(targetId ?? '')
  // A row answers to TWO ids — the durable stored one and, while it is live, a
  // runtime one. Both must find the target and both must keep it out of its own
  // cut, or the verb quietly does nothing depending on which id the caller had.
  const isTarget = session => Boolean(wanted) && (anySessionId(session) === wanted || String(session?.id || '') === wanted)
  const target = list.find(isTarget)

  if (!wanted || !target) {
    return []
  }

  const at = secondsToMs(target?.last_active || target?.started_at)

  if (at === null) {
    return []
  }

  return list.filter(session => {
    if (isTarget(session)) {
      return false
    }

    const when = secondsToMs(session?.last_active || session?.started_at)

    return when !== null && when < at
  })
}

/** Every id a row can be addressed by — the stored one, the live one and the
 *  lineage it survived compactions through (see rowIdentities). A cut is
 *  remembered by the row the user POINTED AT, and that row may be drawn again
 *  after a refetch with a different tip id; matching on `id` alone would make
 *  the confirmation jump back to the top of the list the moment that happened. */
function cutAnchorIds(session) {
  const ids = rowIdentities(session)

  if (session?.resolved_id) {
    ids.add(String(session.resolved_id))
  }

  return ids
}

/** Does the pending cut belong UNDER this row?
 *
 *  Two conditions and no heuristics: same profile, and one id in common. The
 *  ids are compared through the lineage because the drawn row and the clicked
 *  row need not be the same object or the same tip id (see cutAnchorIds). Pure,
 *  so the harness pins the placement rule instead of scraping for it. */
function isCutAnchor(cut, profile, session) {
  if (!cut) {
    return false
  }

  if (String(cut.profile ?? '') !== String(profile ?? '')) {
    return false
  }

  const anchor = Array.isArray(cut.anchorIds) ? cut.anchorIds : []

  if (!anchor.length) {
    return false
  }

  const ids = cutAnchorIds(session)

  return anchor.some(id => ids.has(String(id)))
}

/** Split into section blocks. With no sections at all this is one anonymous
 *  block, so the pane renders exactly as it did before groups existed. */
function groupRows(rows, model) {
  const blocks = []
  // WHERE a profile is filed now has ONE answer, and it is the one the Bots pane
  // already writes: `ui_meta['hermes-bots'].sectionId`, carried on the row as
  // `botsMeta`. This pane used to keep a private `members` map, so a group made in
  // Bot Mode was invisible here and a group made here was invisible there (the user,
  // 2026-11-13). The private map stays as the FALLBACK, so anything filed before
  // this keeps its place without a migration step.
  const metas = new Map(rows.map(row => [row.name, row.botsMeta || null]))
  const filed = name => {
    const meta = metas.get(name)
    const fromBots = meta && meta.sectionId ? String(meta.sectionId) : ''

    return fromBots || model.members[name]
  }
  const sortedFor = (scope, list) =>
    sortRows(list, model.sort?.[scope] || 'activity', model.order?.[scope])

  // Sections the Bots pane made are not in this pane's own list, so they are
  // discovered from the members that carry them (name from `sectionName`, which
  // Bots stamps on every member for exactly this reason).
  const known = new Set(model.sections.map(section => section.id))
  const discovered = []

  for (const row of rows) {
    const meta = row.botsMeta || null
    const id = meta && meta.sectionId ? String(meta.sectionId) : ''

    if (!id || known.has(id)) {
      continue
    }

    known.add(id)
    discovered.push({ id, name: String(meta.sectionName || '').trim() || 'Group' })
  }

  const drawnSections = [...model.sections, ...discovered]

  for (const section of drawnSections) {
    const members = sortedFor(section.id, rows.filter(row => filed(row.name) === section.id))

    // Emitted with ZERO members too: a group you just created is empty by
    // definition, so skipping empty sections meant a new group never appeared
    // anywhere and read as a failed save. The heading is also the only handle
    // a profile can be filed INTO, so it has to exist before it has members.
    blocks.push({
      collapsed: model.collapsed.includes(section.id),
      empty: !members.length,
      id: section.id,
      name: section.name,
      rows: members,
      scope: section.id
    })
  }

  // "Rest" is everything NOT drawn under a heading above. It has to be measured
  // against the sections that were actually DRAWN — a section discovered from the
  // Bots document is not in `model.sections`, so filtering on that list floated
  // every Bot Mode member into Unassigned while the heading above it drew the same
  // profile (the user, 2026-11-13: "it's confused and putting profiles in group and
  // saying they're unassigned").
  const drawnIds = new Set(drawnSections.map(section => String(section.id)))
  const rest = rows.filter(row => !drawnIds.has(String(filed(row.name) || '')))

  if (rest.length) {
    // With no groups at all the block is anonymous (no heading, so no sort
    // control either) — its scope is still "all" so a manual order survives
    // creating the first group later.
    const scope = drawnSections.length ? UNASSIGNED : 'all'

    blocks.push({
      collapsed: model.collapsed.includes(UNASSIGNED),
      // Anonymous only when there are no sections to be missing from.
      id: drawnSections.length ? UNASSIGNED : null,
      name: 'Unassigned',
      rows: sortedFor(scope, rest),
      scope
    })
  }

  return blocks
}

/** Compact age, the sidebar's own convention ("52m", "3h", "now"). */
function ageLabel(fromMs, nowMs) {
  if (fromMs === null) {
    return ''
  }

  const { unit, value } = coarseElapsed(nowMs - fromMs)

  if (unit === 'second') {
    return value < 2 ? 'now' : `${value}s`
  }

  return `${value}${{ day: 'd', hour: 'h', minute: 'm' }[unit]}`
}

/** Session colors arrive from storage as anything; keep only `{profile:{id:'#hex'}}`. */
function normalizeColors(raw) {
  const out = {}

  if (!raw || typeof raw !== 'object') {
    return out
  }

  for (const [profile, map] of Object.entries(raw)) {
    if (!map || typeof map !== 'object') {
      continue
    }

    const clean = {}

    for (const [id, color] of Object.entries(map)) {
      // An empty key is never a session id — a stored map can carry junk.
      if (typeof color === 'string' && color && String(id).trim()) {
        clean[String(id)] = color
      }
    }

    if (Object.keys(clean).length) {
      out[String(profile)] = clean
    }
  }

  return out
}

/** The color a session's NAME is painted with (null = the theme's own). */
function sessionColor(profile, sessionId) {
  return sessionColors?.[profile]?.[sessionId] || null
}

/** Set/clear one session's name color, then persist the whole map. */
function setSessionColor(profile, sessionId, color) {
  const next = { ...sessionColors }
  const mine = { ...(next[profile] || {}) }

  if (color) {
    mine[sessionId] = color
  } else {
    delete mine[sessionId]
  }

  if (Object.keys(mine).length) {
    next[profile] = mine
  } else {
    delete next[profile]
  }

  sessionColors = next
  $sessionColors.set(next)
  persist(COLORS_KEY, next)
  // Write CORE's per-session override too — the same value the app's own picker
  // sets, so the Sessions list and this pane can never disagree. Optional-call
  // guarded: an unknown id must not take the pane down with it.
  host.sessions?.setColor?.(String(sessionId), color || null)
}

/** One session row's OWN colour, drawn as a box AROUND the row (no colour → the
 *  node untouched, so the caller can wrap unconditionally).
 *
 *  Two deliberate choices. Wrapped, never painted: the row's root element
 *  carries `hover:bg-(--chrome-action-hover)` AND an inline style, so an inline
 *  background on it would beat the hover class — the same trap the group box
 *  avoids. And the base is the OPAQUE card neutral rather than `transparent`, so
 *  a hand-coloured row REPLACES the profile's fill / the group's tint instead of
 *  blending with it: "the color fills the profile row ... It is overridden only
 *  by group or apropos colors" plus the session's own colour above both. The
 *  outline is an inset ring, not a border, so the row's geometry (and the pane's
 *  tight-width behaviour) does not move. */
function sessionColorBox(color, node, key) {
  if (!color) {
    return node
  }

  return jsx(
    'div',
    {
      'data-session-fill': String(color),
      className: 'min-w-0 rounded-md',
      style: {
        background: `color-mix(in srgb, ${color} 22%, var(--theme-neutral-card))`,
        boxShadow: `inset 0 0 0 1px ${color}`
      },
      children: node
    },
    key
  )
}

/** The folder `session.workspace.move` takes as `cwd`: a project's primary
 *  folder IS its root, and `cwd` is what the RPC re-homes. */
function projectCwd(project) {
  if (!project) {
    return null
  }

  if (project.primary_path) {
    return String(project.primary_path)
  }

  const folders = Array.isArray(project.folders) ? project.folders : []
  const primary = folders.find(folder => folder?.is_primary) || folders[0]

  return primary?.path ? String(primary.path) : null
}

// ── session verbs ───────────────────────────────────────────────────────────
// Each one rides a gateway RPC the app ALREADY serves, so the pane needs no
// core internals and no backend of its own. `profile` travels with every call:
// this roster lists OTHER profiles' sessions, and a verb sent without its
// profile would land in the app's own.

/** A session's openable id: the resolved runtime id when the roster carried
 *  one, else the stored id — the same pair `SessionRow` opens with. */
function sessionIdOf(session) {
  return String(session?.resolved_id || session?.id || '')
}

/** The id a TAB must be opened with.
 *
 *  `host.openSession` takes a STORED id (`storedSessionId` in the SDK), and a
 *  tile resolves its caption through the loaded session list BY STORED ID. Open a
 *  tab with a runtime id and there is no row to name it, so the strip keeps
 *  core's placeholder — "New session", on most tabs (The reviewer, 2026-10-17).
 *  `sessionIdOf` still prefers the live id where the RPC genuinely needs it. */
function storedIdOf(session) {
  return String(session?.id || session?.resolved_id || '')
}

/** D-D, the dock half: put a profile's recent sessions on the tab strip, capped.
 *  Each open carries its own profile — a bare id would land in the app's own
 *  profile, which is exactly the bug this pane exists to avoid.
 *
 *  `exceptOpenId` is a session that must NOT be docked — the one the user just
 *  clicked, which is already the surface in FRONT. Docking it too would either
 *  stack it beside itself or hand the focus to whichever tab opened last,
 *  leaving the user looking at a session they never picked. */
function profileIsActive(profile) {
  return String(host.state.profile.get() || '') === String(profile || '')
}

/** What an open has to carry to MOVE the app onto `profile` — or null when it is
 *  already there.
 *
 *  `keepAllProfilesScope: false` is the SDK's own "explicit profile workspace
 *  switch" (`sdk/plugin-open-session-plan.ts`: false ->
 *  `{switchWorkspace: profile, showAllProfiles: false,
 *  requireActiveProfileForHydration: true}`), the same recipe the session-click
 *  path uses. Nothing else moves the chrome: with the flag absent (undefined
 *  counts as TRUE) a plugin open dials the profile's backend and leaves
 *  `$activeGatewayProfile` where it is.
 *
 *  Why a DOCK needs it (The reviewer, 2026-10-13: "some session names are showing up as
 *  'new session' instead of their actual name"): core keeps session tabs in
 *  per-profile buckets and files a tile into whichever bucket is visible when it
 *  is CREATED, so tabs opened for a profile the app never moved to are filed
 *  under the profile the user came from — and a tab's title resolves against the
 *  LOADED session list of the visible profile, which holds no row for a session
 *  of another one. A tab with no row to name it stays on its "New session"
 *  placeholder (`app/chat/session-tile.tsx` `NEW_SESSION_TITLE`), which is
 *  exactly the nameless strip this fixes. */
function switchingFlags(profile) {
  return profileIsActive(profile) ? null : { keepAllProfilesScope: false }
}

function dockSessions(profile, sessions, exceptOpenId = null, options = {}) {
  const name = String(profile || '')
  const except = String(exceptOpenId || '')
  const dock = (sessions || [])
    .filter(
      session =>
        storedIdOf(session) &&
        storedIdOf(session) !== except &&
        // The click may hand over either id shape; neither may be docked twice.
        sessionIdOf(session) !== except
    )
    .slice(0, DOCK_LIMIT)

  if (!name || !dock.length) {
    return Promise.resolve(0)
  }

  const open = (session, flags) =>
    openSession(storedIdOf(session), name, 'tab', flags ? { ...INTENT_OPEN, ...flags } : INTENT_OPEN)
  const [firstTab, ...restTabs] = dock
  const rest = () => {
    restTabs.forEach(session => open(session))

    return dock.length
  }

  // `keepAllProfilesScope: false` does two jobs and the FIRST tab always carries
  // it: cross-profile it IS the workspace move (and nothing may be created beside
  // it until that lands — the SDK awaits activation, so everything opened after
  // this files into the profile that is now visible); same-profile the move is a
  // no-op but the SCOPE still collapses, which is what removes every other
  // profile's tabs from the strip (The reviewer, 2026-10-17).
  // A caller that ALREADY moved the app (`options.moved`) must not send a second
  // dialing open: the SDK rejects one ("superseded by a newer selection"), and the
  // scope is collapsed already by the move it made.
  const flagship = options.moved ? null : { keepAllProfilesScope: false }

  if (!flagship) {
    dock.forEach(session => open(session))

    return Promise.resolve(dock.length)
  }

  if (!profileIsActive(name)) {
    return open(firstTab, flagship).then(rest)
  }

  open(firstTab, flagship)

  return Promise.resolve(rest())
}

/** D-D, the open half: the profile's NEWEST session takes the main pane while
 *  the rest dock as tabs. The main open goes last on purpose — every tab open
 *  focuses its own tile, so the session the user clicked for has to be the one
 *  that ends up in front of them. */
function openProfileSessions(row, sessions) {
  const list = (sessions || []).filter(session => storedIdOf(session))
  const [newest, ...rest] = list.slice(0, DOCK_LIMIT)

  if (!newest) {
    return Promise.resolve()
  }

  const name = String(row?.name || '')
  // Main LAST — a tab open focuses its own tile, so the session the user asked
  // for has to be the one opened last. The dock also has to come first for a
  // second reason: when this profile is not the one on screen, the dock's first
  // tab is what MOVES the app there, and the main open must not be created
  // before that has landed (see `switchingFlags`).
  const openMain = () => openSession(storedIdOf(newest), name, 'main', rest.length ? null : switchingFlags(name))
  // …and the main open can be undone by the very switch it rides on, exactly
  // like a cross-profile session click (see reassertOpen).
  const settle = () => reassertOpen(name, storedIdOf(newest))

  return (rest.length ? dockSessions(name, rest).then(openMain) : Promise.resolve(openMain())).then(settle)
}

/** The reviewer, 2026-10-13: clicking a SESSION under another profile is a PROFILE
 *  MOVE, not merely an open.
 *
 *  Core keeps its session tabs in per-profile buckets and swaps the visible set
 *  when `$activeGatewayProfile` moves (`store/session-states.ts`: "Tiles are
 *  persisted per connection and profile … Switching either scope swaps the
 *  visible set"). So the strip can only show the clicked profile's sessions once
 *  the app's OWN profile has moved there — the swap itself is core's, and this
 *  pane breaks it by opening with `profile` while leaving chrome put
 *  (`sdk/plugin-open-session-plan.ts`: an undefined `keepAllProfilesScope`
 *  counts as TRUE, i.e. dialWithoutSwitching, no workspace switch).
 *
 *  Two steps, in this order:
 *
 *  1. the clicked session opens with `keepAllProfilesScope: false` — the app's
 *     own "explicit profile workspace switch" recipe, which also collapses the
 *     sidebar onto that profile. The SDK AWAITS that activation
 *     (`ensureGatewayProfile`) before it navigates, so a resolved open means the
 *     new bucket is the visible one.
 *  2. only THEN does the profile's list dock. The order IS the fix: a tile is
 *     filed into `visibleTileScope` as it is created, so docking first would file
 *     every tab into the profile the user just left — and it would race the SDK's
 *     generation guard, which throws "superseded by a newer selection" at every
 *     open but the last (`sdk/index.ts`).
 *
 *  Clicking INSIDE the profile the app is already on stays what it always was:
 *  open the session, leave the strip alone. */
/** The session the app says is in front, as a STORED id (runtime ids are
 *  reminted per resume, so they cannot be compared with what we clicked).
 *  `null` on an SDK that does not expose it — and then the caller does nothing
 *  rather than guessing. */
function focusedStoredSession() {
  const atom = host.state?.focusedStoredSessionId
  const read = atom?.get

  return typeof read === 'function' ? String(read.call(atom) || '') : ''
}

/** A cross-profile click needs a SECOND open, and this is why.
 *
 *  `planPluginOpenSession` turns that click into `switchWorkspace: profile` +
 *  `showAllProfiles: false` — a real workspace switch. A switch RE-HOMES the
 *  app: it restores that profile's own persisted tile set and brings up the
 *  conversation core had in front there. So the navigation to the clicked id
 *  races a restore that does not know about it, and the user lands on some
 *  other session of the right profile — The reviewer, 2026-10-17: "every time I click a
 *  session from a different profile it opens a random session from that
 *  profile; only the second click lands on the one I wanted".
 *
 *  So: check what is actually in front, and if it is not the target, click
 *  again — the user's own workaround, done for them. Bounded (no poll loop): a
 *  second mismatch means something else is wrong and saying so is cheaper than
 *  fighting it. */
function reassertOpen(profile, storedId, attempts = 0) {
  const wanted = String(storedId)
  const focused = focusedStoredSession()

  if (!focused || focused === wanted || attempts >= 2) {
    return Promise.resolve(focused === wanted)
  }

  return Promise.resolve(openSession(wanted, profile)).then(() =>
    focusedStoredSession() === wanted ? true : reassertOpen(profile, wanted, attempts + 1)
  )
}

function openSessionInProfile(profile, sessions, openId) {
  const name = String(profile || '')
  const id = String(openId || '')

  if (!name || !id) {
    return Promise.resolve()
  }

  if (String(host.state.profile.get() || '') === name) {
    // No move to make — but the SCOPE still has to be set. `keepAllProfilesScope:
    // false` also carries `showAllProfiles(false)`, which is what makes the strip
    // show THIS profile's tabs alone. Without it a click under the active profile
    // leaves every other profile's tabs on the strip (The reviewer, 2026-10-17: "when the
    // user clicks on another profile, the existing ones vanish").
    return openSession(id, name, null, { expectHistory: true, keepAllProfilesScope: false })
  }

  // The order is the fix, in three steps:
  //  1. the click's own open carries the switch (core files tabs into whichever
  //     profile is visible when they are CREATED, so the move must land first);
  //  2. the profile's list docks beside it;
  //  3. and only THEN is the clicked session put back in front — because every
  //     tab open FOCUSES ITS OWN TILE, so the dock that follows step 1 would
  //     otherwise leave the user on the last tab. That is the "random session"
  //     the user was seeing, deterministically, on every cross-profile click
  //     (the second click takes the same-profile path above and docks nothing).
  return openSession(id, name, null, { expectHistory: true, keepAllProfilesScope: false })
    .then(() => dockSessions(name, sessions, id, { moved: true }))
    .then(() => reassertOpen(name, id)
  )
}

/** The SDK's open flags for a session THIS pane just CREATED over RPC and then
 *  opens in the same breath — the recipe Bots uses for the stored sessions it
 *  creates itself (`hermes-bots/canonical-chat.ts` `openStoredBotChat`). The
 *  first version of this pane omitted them, and the symptom was an endless
 *  spinner with no composer (The reviewer, 2026-10-10: "it only shows the spinner, but
 *  i never get a chatbox to enter my prompt"):
 *
 *  - `awaitHydration: true` — without it the SDK returns as soon as it has
 *    dialed and leans on the ROUTE-resume effect, which only honours a request
 *    while the route points at the session. A child opens as a TAB, i.e. OFF the
 *    routed main view, so nothing ever resumed it: `session-tile` renders
 *    `CenteredThreadSpinner` while a tile has no `runtimeId`, and the chat — with
 *    the composer — only mounts inside `TileChat`. With the flag the SDK resumes
 *    the tile itself and waits on a bounded budget (plus one retry), which turns
 *    a cold or confused backend into a retryable error instead of a dead loader.
 *  - `forceResume: true` — an explicit user verb must never trust a cached
 *    transcript; the resume is cheap and idempotent.
 *  - `retryHydrationTimeoutOnce` / `keepAllProfilesScope` — the app's own
 *    settings for an explicit open: one internal retry of the SAME wait, and
 *    chrome stays on the launch profile while a child's backend dials in. */
const CREATED_OPEN = {
  awaitHydration: true,
  forceResume: true,
  keepAllProfilesScope: true,
  retryHydrationTimeoutOnce: true
}

/** An Apropos child's seed is ONE `display_kind: 'hidden'` row, so its
 *  transcript paints NOTHING — and `expectHistory` decides which proof the app
 *  waits for (`sdk/index.ts` `waitForFocusedSessionHydration`:
 *  `expectHistory ? historyPainted : runtimeReady`). The app's own rule is
 *  "paintable rows decide the wait" (`hermes-bots/canonical-chat.ts`
 *  `resolveExpectHistory`): with no history to paint, a BOUND RUNTIME is the only
 *  proof the surface is real rather than a stuck loader, and demanding a painted
 *  transcript wedges the open for the whole hydration budget before failing
 *  closed. A branch child is the other flavour — it copies the parent's
 *  transcript, so there IS something to paint and paint-first is the faster
 *  wake. */
const CHILDLESS_OPEN = { ...CREATED_OPEN, expectHistory: false }
const BRANCH_OPEN = { ...CREATED_OPEN, expectHistory: true }

/** ...and neither is a session the user opens into a TAB from this pane. `tab`
 *  is the same off-route shape whatever triggered it (`app/open-session.ts`:
 *  focus if already on screen, else "open as a stacked session tab (never steals
 *  main)"), and core's own tab opens carry the wait with the intent
 *  (`sdk/profile-routing.test.ts` — a focused Bot TILE "finishes hydration on the
 *  focused Bot tile without moving the Sessions gateway"). These are stored
 *  sessions with a transcript, so the wait is paint-first and cheap.
 *
 *  NOT applied to `window`: core may divert a window open into its own OS window
 *  OR fall back to `tab` when the bridge cannot pop out (`canOpenSessionWindow`),
 *  and the plugin cannot see which — a hydration wait in a document that never
 *  gets the tile is exactly the spurious timeout this fix exists to remove. */
const INTENT_OPEN = { ...CREATED_OPEN, expectHistory: true }

/** Open a stored session. `options` carries the SDK's own open flags (see
 *  CREATED_OPEN); the two historical shapes stay as they were for every caller
 *  that opens a session the app ALREADY knows — a row click, a drill-down or
 *  "open all in tabs" — because those resolve on the app's own routes. */
function openSession(storedId, profile, intent, options = {}) {
  const base = intent ? { intent } : { expectHistory: true }
  const payload = { ...base, ...options, profile }

  //  Opening a chat from Personae must not take Personae away (the user,
  //  2026-12-11: "when clicking on a session, the personae tab should remain
  //  visible, it shouldn't collapse when opening the chat page"). The reveal
  //  comes FIRST, so the column is already there when the route changes — a
  //  reveal after the navigation would flash the chat alone and then push the
  //  layout sideways.
  if (typeof host.revealPane === 'function') {
    host.revealPane(PANE_ID)
  }

  return host.openSession(String(storedId), payload)
}

/** A new session under this profile — the same call the toolbar's + makes. */
/** A new session under this profile — the toolbar's "+".
 *
 *  Bot Mode's "+" opens a chat that ALREADY EXISTS, which is why its empty state
 *  can introduce the bot. `host.newChat` alone opens a DRAFT: no stored id, so the
 *  app never mounts the chat-empty slot and this pane's hero cannot appear
 *  (The reviewer, 2026-11-11: "nothing happens when I create a new session using the +
 *  button"). So the pane creates the session itself.
 *
 *  The session is created with NO message and then TITLED: a bare create returns
 *  ids but writes no row (verified against the live gateway), and `session.title`
 *  is what persists one (`_ensure_session_db_row`). A seeded create would also
 *  persist — and would defeat the whole point: a hidden row is still a message
 *  group, and the empty state only renders when there are none.
 */
async function newSession(profile) {
  const scope = String(profile || '')

  if (!scope) {
    return host.newChat(scope)
  }

  const say = message => {
    try {
      host.notify?.({ kind: 'info', message: `Perso ${BUILD}: ${message}` })
    } catch {
      /* a toast is a courtesy, never the flow */
    }
  }

  try {
    const res = await host.request('session.create', {
      idempotency_key: `sessions-new-${scope}-${Date.now().toString(36)}`,
      profile: scope,
      source: 'desktop'
    })
    const storedId = String(res?.stored_session_id || '')

    if (!storedId) {
      // A gateway that answered without a stored id cannot be opened by id: fall
      // back to the app's own draft rather than opening nothing at all.
      say('gateway answered WITHOUT a stored id — falling back to a draft')

      return host.newChat(scope)
    }

    // A bare create writes NO row, and a session with no row cannot be resumed or
    // listed later. `session.title` persists it (`_ensure_session_db_row`: an
    // explicit title is clear intent) — and, unlike a seeded create, it leaves the
    // transcript genuinely EMPTY, which is what the empty state keys on
    // (`groups.length === 0`). A hidden seed row still counts as a group there, so
    // seeding the create is exactly what stopped the hero from drawing.
    if (String(res?.session_id || '')) {
      try {
        await host.request('session.title', {
          profile: scope,
          session_id: String(res.session_id),
          title: 'New session'
        })
      } catch {
        /* untitled is cosmetic; the tile still opens on the runtime */
      }
    }

    noteOpened(storedId, res?.session_id)

    // CHILDLESS_OPEN, not INTENT_OPEN: the transcript holds ONE hidden row and
    // paints nothing, so `expectHistory: true` waits for a painted transcript that
    // can never arrive and wedges the open for the whole hydration budget —
    // "Waking up <profile>" forever (The reviewer, 2026-11-11).
    return await openSession(storedId, scope, 'tab', CHILDLESS_OPEN)
  } catch (error) {
    // On screen, not just in a log: from the outside this looked like a dead
    // button, and every guess about WHY cost a round trip.
    say(`create FAILED — ${String(error?.message || error).slice(0, 160)}`)
    host.notifyError?.(String(error?.message || error))

    // Never a dead button.
    return host.newChat(scope)
  }
}

/** Soft-hide the session + its lineage; messages are kept (#98813). */
function archiveSession(storedId, profile) {
  return host.request('session.archive', { archived: true, profile, session_id: String(storedId) })
}

/** The way back. `session.archive { archived: false }` is core's own unarchive —
 *  the same call the archive view uses — so a chat hidden from every live
 *  listing is one menu pick from returning (The reviewer, 2026-10-16, after the bulk
 *  "Archive all up to this point" made a one-way door out of it). */
function unarchiveSession(storedId, profile) {
  return host.request('session.archive', { archived: false, profile, session_id: String(storedId) })
}

// ── P11: multi-select ───────────────────────────────────────────────────────
// Selecting is a MODE, not a modifier key: while it is on, a session row stops
// opening and starts ticking, and a bar appears whose verbs act on the whole
// set. A key is `profile|storedId`, so a tick survives the roster reshuffling
// rows between polls. The selection is deliberately NOT persisted: a relaunch
// must not come back mid-batch holding half-remembered ticks.

function sessionKey(profile, storedId) {
  return `${String(profile)}|${String(storedId)}`
}

/** Which sessions a ROW menu acts on. Pure.
 *
 *  A menu opened while rows are ticked acts on the SET or it must not be offered
 *  (The reviewer, 2026-11-12: "if the user selects multiple sessions, then the
 *  right-click menu options should apply to all selected"). The row clicked must
 *  be one of the ticked ones — right-clicking a stranger replaces the selection,
 *  so acting on the ticks there would be the same bug in the other direction.
 */
function menuTargets({ batchTicks, entry, selected, selecting, tickCount }) {
  const ticks = (Array.isArray(batchTicks) ? batchTicks : []).filter(entry => entry && entry.session_id)

  if (!selecting || !selected || Number(tickCount) <= 1 || ticks.length <= 1) {
    return [entry]
  }

  return ticks
}

/** The members a filing verb would MOVE: every TICKED session of the
 *  clicked row's profile. A group lives in one profile, so a cross-profile
 *  selection can only bring its own profile's share — and the token bar's own
 *  group verb already behaves that way. */
function groupMemberIds(targets, profile) {
  const scope = String(profile || '')

  return (targets || [])
    .filter(entry => String(entry?.profile || '') === scope)
    .map(entry => String(entry?.session_id || ''))
    .filter(Boolean)
}

/** Hide/unhide a whole target set. `setSessionHidden` owns the store write (and
 *  the persistence), so the batch walks it rather than growing a second path that
 *  could disagree about an empty list. */
function setHiddenForTargets(targets, hidden) {
  for (const entry of targets || []) {
    const scope = String(entry.profile || '')
    const id = String(entry.session_id || '')

    if (scope && id) {
      setSessionHidden(scope, id, hidden)
    }
  }
}

/** One tick, as a fresh list (never mutates the caller's). */
/** The whole tick transition in one place: tick (or untick) the key and report
 *  whether the set EMPTIED, which is what leaves select mode. the user,
 *  2026-10-10: "if the user unselects the last item and none are selected, stop
 *  the multiselect action." A mode with nothing ticked has nothing to act on,
 *  and its bar would only sit there reading "0 selected". */
function tickState(keys, key) {
  const next = toggleSelected(keys, key)

  return { empty: next.length === 0, keys: next }
}

function toggleSelected(keys, key) {
  const list = Array.isArray(keys) ? keys : []

  return list.includes(key) ? list.filter(entry => entry !== key) : [...list, key]
}

/** The batch set, resolved against the roster. A key whose session is gone (the
 *  5s poll moved it, the profile went away) contributes nothing, so the bar
 *  counts what it will ACT on, not what was once ticked. */
function selectedSessions(rows, keys) {
  const wanted = new Set(Array.isArray(keys) ? keys : [])
  const out = []

  for (const row of rows || []) {
    for (const session of row?.sessions || []) {
      const storedId = String(session?.id || '')

      if (!storedId || !wanted.has(sessionKey(row.name, storedId))) {
        continue
      }

      out.push({
        openId: sessionIdOf(session) || storedId,
        profile: String(row.name),
        session_id: storedId,
        title: sessionLabel(session)
      })
    }
  }

  return out
}

/** The entries an Apropos verb acts on from a SESSION ROW's own menu: the
 *  profile's tick set when the user has one, else the row it was opened on.
 *
 *  Two call sites disagreeing here was the bug (The reviewer, 2026-11-02): the roster
 *  passed one row while the "View all" drill-down passed `ticks`, so the same
 *  menu item meant two different things depending on the screen — and the
 *  selection verb built its group out of a single session. One function, so the
 *  menu's label (which counts `selectedSessions` too) cannot promise a set this
 *  cannot deliver. Pure, so the harness pins it without a pointer. */
function aproposEntriesFor({ profile, sessions, selectedKeys, session }) {
  const scope = String(profile || '')
  const ticks = selectedSessions([{ name: scope, sessions }], selectedKeys || [])

  if (ticks.length) {
    return ticks
  }

  const storedId = String(session?.id || '')

  return storedId ? [{ profile: scope, session_id: storedId, title: sessionLabel(session) }] : []
}

/** Right-clicking an item makes IT the selection — unless it is already part of
 *  one, in which case the set is left alone so a multi-item verb (Move to group,
 *  Apropos → Create group) still sees every tick. A replace, never an
 *  accumulate: the item the menu is about is the item the menu acts on.
 *  The reviewer, 2026-10-10: "if the user right-clicks on an item, assume that is the
 *  selected one when opening the right-click menu". */
function clickSelect(keys, key) {
  const list = Array.isArray(keys) ? keys : []

  return list.includes(key) ? list : [key]
}

/** The roster rows WITH the session list the pane actually DRAWS.
 *  `profiles.list` carries no `sessions` array — only `last_session` /
 *  `worker_session` (see the note above nextSessionIds) — so a batch resolved
 *  against the raw roster found nothing: `selectedSessions` → [], "Select all"
 *  → [], the bar stuck at "0 selected", and all five verbs `disabled` because
 *  `none = count === 0`. The reviewer, 2026-10-10: "the buttons on top (Select All,
 *  Clear, Close, Archive, Delete) don't work… The numbering (0 selected) also
 *  does not work." The batch must resolve against exactly what is on screen. */
function rowsWithSessions(rows, byProfile) {
  return (rows || []).map(row => ({
    ...row,
    sessions: byProfile?.[row.name] ?? row.sessions ?? []
  }))
}

/** Every tickable key of the roster — "Select all" over the whole set, not just
 *  the rows currently scrolled into view. */
function allSessionKeys(rows) {
  return (rows || []).flatMap(row =>
    (row?.sessions || [])
      .filter(session => String(session?.id || ''))
      .map(session => sessionKey(row.name, session.id))
  )
}

/** Close one session: tear the live runtime down. Its stored row stays
 *  resumable (core's own doc for the verb). */
function closeSession(entry) {
  return host.request('session.close', { profile: entry.profile, session_id: entry.openId })
}

/** Archive one session — the same call the single-row menu makes. */
function archiveSessionEntry(entry) {
  const storedId = String(entry?.session_id || '')

  return archiveSession(storedId, entry.profile).then(answer => {
    // The tab has to go with the row: a tile outlives its session, so without
    // this the strip keeps offering a chat no list shows any more (the user,
    // 2026-10-17). Feature-detected — an older desktop simply keeps the tile.
    if (answer !== false && storedId) {
      host.closeSessionTile?.(storedId)
    }

    return answer
  })
}

/** Run one verb over the batch. Each call carries its OWN profile: a bare
 *  session id would land in the app's own profile, which is the whole reason
 *  this pane exists. A call that rejects (the runtime was already gone, the
 *  profile refused) is COUNTED as failed, never folded into a cheerful total. */
async function runOverSessions(sessions, send) {
  //  The REASON must survive the batch. This used to answer `false` for a refusal,
  //  which the caller could only report as "Delete failed" — a message with no
  //  information in it (the user, 2026-12-13: "when trying to delete, it shows
  //  'delete failed'"). A batch keeps the FIRST reason and the caller shows it.
  let firstError = ''

  const one = entry =>
    Promise.resolve()
      .then(() => send(entry))
      .then(
        () => true,
        error => {
          if (!firstError) {
            firstError = String(error?.message || error || 'refused')
          }

          return false
        }
      )

  const settled = await Promise.all((sessions || []).map(one))
  const done = settled.filter(Boolean).length

  return { done, failed: settled.length - done, firstError }
}

/** Rename one session. Empty names are refused outright.
 *
 *  ONE DOOR, deliberately — and this is the PERMANENT fix, not a fallback.
 *
 *  Core's `session.title` is SESSION-SCOPED: the gateway resolves its
 *  `session_id` against the LIVE registry (`_sessions.get(id)`) and answers
 *  `4001 session not found` for anything else. Every id a session LIST shows is
 *  a STORED id, and the two are different strings even for a session that is
 *  live (`resolved_id` is the runtime one). So the RPC can never be the primary
 *  path from a list, and an id-shaped "try the RPC first, then fall back" dance
 *  is exactly what lets this bug come back: two id shapes, two failure modes,
 *  and a fallback nobody sees firing.
 *
 *  The pane's backend `POST /title` performs the SAME write core's own REST
 *  rename route performs (`resolve_session_id` → `set_session_title`) on the
 *  profile's store, from either id shape. It is the only path, for live and
 *  stored sessions alike — the one case the RPC additionally covered is a
 *  session with NO db row yet (`pending_title`), and such a session is not in
 *  any list to be renamed from.
 *
 *  A missing/older backend half is named as such instead of blamed on the
 *  session: that confusion is what made "Session not found" so hard to read. */
async function renameSession(session, profile, title) {
  const name = String(title || '').trim()
  const storedId = String(session?.id || '').trim()

  if (!name || !storedId) {
    return false
  }

  // PUBLIC RPCs ONLY. Renaming used to write `state.db` through a private opener
  // (`_open_session_db_at_path(read_only=False)` + `set_session_title`), which the
  // catalog review refused: those are core internals, not a contract (teknium1,
  // 2026-11-13: "renames write state.db through a private opener").
  //
  // Two public doors, one per id shape:
  //   live id   → `session.title` — core's own guarded path, which writes the
  //               durable title as well as the running session's.
  //   stored id → `session.resume` mints a runtime first (it is a public RPC), and
  //               the same `session.title` then applies. That is the stored-session
  //               rename, without touching the store.
  const liveId = String(session?.resolved_id || session?.openId || '').trim()

  // A tab is named from the row it was opened from, so the strip has to be told
  // too — the gateway has no idea a tile exists (feature-detected: an older
  // desktop simply keeps the old label).
  const finish = () => {
    try {
      host.retitleSessionTile?.(storedId, name)
    } catch {
      /* the tab keeps its old label */
    }

    return true
  }

  if (liveId) {
    try {
      await host.request('session.title', { session_id: liveId, title: name })

      return finish()
    } catch {
      // A stale runtime id is not a failure: fall through and resume by stored id.
    }
  }

  let runtime = ''

  try {
    const resumed = await host.request('session.resume', { profile, session_id: storedId })

    runtime = String(resumed?.session_id || resumed?.runtime_id || '')
  } catch (error) {
    throw new Error(`Could not rename this session: ${String(error?.message || error || 'it did not resume')}`)
  }

  if (!runtime) {
    throw new Error('Could not rename this session: it resumed without a runtime id.')
  }

  await host.request('session.title', { session_id: runtime, title: name })

  return finish()
}

/** Whole-session branch of a stored parent; the child opens like core's does. */
async function branchSession(storedId, profile) {
  const res = await host.request('session.branch_stored', {
    idempotency_key: `personae-branch-${Date.now().toString(36)}`,
    parent_session_id: String(storedId),
    profile
  })

  if (res?.stored_session_id) {
    await openSession(res.stored_session_id, profile, 'tab', BRANCH_OPEN)
  }

  return res
}

// ── Apropos (On that Topic) ─────────────────────────────────────────────────
//
// The reviewer, 2026-10-09: "It's an option that shows up when the user right-clicks on
// a session. What it does is it starts a new session, with that previous session
// as a reference… similar to branch, but instead of including the whole session
// from that point on, it just uses it as a topic refresher, and can be consulted
// for additional information."  Renamed from "Apropo" to "Apropos" 2026-10-10.
//
// So: NOT a branch. A branch copies the whole transcript; Apropos copies NOTHING
// and seeds ONE hidden row — the header. That header is no longer a digest of
// the parent's content: it is a POINTER, and since 2026-10-10 it carries no
// parent text at all. Three lines: what this session is apropos of, a
// machine-shaped pin line, and the exact `session_search` call that reads the
// source. The row is model-facing scaffolding (`display_kind: 'hidden'`, the one
// kind `_coerce_seed_history` accepts from a seeding client) and is never
// painted. The pane's own store only adds the chips (↩ parent on the child, → n
// on the parent).
//
// The pointer must survive COMPACTION, and that is what shapes these lines.
// Measured 2026-10-10 across a real fork lineage: the row is carried forward
// byte-exact at the first fork (head protection), and after that the summarizer
// owns it — by fork 3 it had reduced the prose mention to
// `session_search(...)` with the argument gone. The chain survived only because
// the id was stated TWICE, once in prose and once in the call. So: the id now
// appears three times, in three shapes (prose parenthetical, `key=value` pin,
// tool call), the pin line names its own preservation rule for whatever
// summarizer rewrites this row, and the prose that used to ride along (opening
// ask, last 3 turns) is gone — it was paraphrased anyway, and the freed space
// buys the redundancy. The reviewer, 2026-10-10: "I don't think the recent turns or
// opening ask parts are important. We can delete them and use the space to
// create rules to prevent compaction."
//
// Token discipline (measured, not guessed): the header rides in the child's
// transcript for the life of that session, so it stays SMALL. Deeper reading is
// on demand: the header carries a `session_search(session_id=…, profile=…)`
// line, so the model pays for the parent's full transcript only when it asks.

const APROPOS_KEY = 'messenger-apropos-v1'
/** Clip on the parent/group title carried in the header. */
const APROPOS_TITLE_CHARS = 90

/** Parent links by CHILD id: `{profile: {childStoredId: {at, groupId, kind,
 *  label, parent}}}`. `kind: 'session'` links one parent; `kind: 'group'` links
 *  a named set of sessions (Apropos on a session group). One direction only —
 *  the other side of a chip is derived by scanning, so the two views can never
 *  disagree after a hand-edited store. */
let aproposLinks = {}
const $apropos = atom({})

/** Profile → parent links. Malformed entries fall out: a link with no parent, a
 *  self-link, or junk shapes never become a chip nobody can explain. */
function normalizeApropos(raw) {
  const out = {}

  if (!raw || typeof raw !== 'object') {
    return out
  }

  for (const [profile, links] of Object.entries(raw)) {
    if (!links || typeof links !== 'object') {
      continue
    }

    const kept = {}

    for (const [childId, entry] of Object.entries(links)) {
      const child = String(childId || '')
      // Two link kinds share this one store, and the kind decides which id is
      // required: a session link needs a parent, a group link needs a group id.
      // An entry missing its id falls out here instead of becoming a chip
      // nobody can explain.
      const kind = entry?.kind === 'group' ? 'group' : 'session'
      const parent = String(entry?.parent || '')
      const groupId = String(entry?.groupId || '')

      if (!child) {
        continue
      }

      if (kind === 'session' ? !parent || child === parent : !groupId) {
        continue
      }

      kept[child] = {
        at: Number(entry?.at) || 0,
        groupId: kind === 'group' ? groupId : '',
        kind,
        // `parentTitle` is the shipped field name (Stage 1, 2026-10-10); read it
        // so a store written by the previous build keeps its chip label.
        label: String(entry?.label ?? entry?.parentTitle ?? ''),
        parent: kind === 'session' ? parent : ''
      }
    }

    if (Object.keys(kept).length) {
      out[String(profile)] = kept
    }
  }

  return out
}

/** The parent link of one session ID, or null. Exact by design — a caller
 *  holding a row wants `linkForRow`, which also answers under every id in the
 *  row's lineage. */
function aproposEntry(links, profile, storedId) {
  return links?.[String(profile)]?.[String(storedId)] || null
}

/** Every id a listing row answers to. Core mints a FRESH tip id on every
 *  compaction and projects both `_lineage_root_id` and `_lineage_ids` so an id
 *  captured before one still resolves (`hermes_state_search.py`: "so an old
 *  compression root id resolves to the live continuation"). The pane stores a
 *  child's id the instant it creates it, so without this every record it keeps
 *  names a segment `session.list` no longer returns. */
function rowIdentities(row) {
  const ids = new Set()
  const push = value => {
    const id = String(value ?? '')

    if (id) {
      ids.add(id)
    }
  }

  push(row?.id)
  // `session.list` projects the RUNTIME id here, and `session.active_list`
  // reports a live session by exactly that id — so a row's own runtime id has to
  // be one of its aliases or the Running divider can never fill.
  push(row?.resolved_id)
  push(row?._lineage_root_id)

  if (Array.isArray(row?._lineage_ids)) {
    for (const id of row._lineage_ids) {
      push(id)
    }
  }

  return ids
}

/** The stored key this row answers to, or null. A link and a group membership are
 *  keyed by whatever id the session had when the user made the entry, which a
 *  compaction then retires. `keys` may be that map, an array or a Set. */
function storedKeyFor(keys, row) {
  const ids = rowIdentities(row)
  const list = keys instanceof Set ? [...keys] : Array.isArray(keys) ? keys : Object.keys(keys || {})

  for (const key of list) {
    const id = String(key ?? '')

    if (id && ids.has(id)) {
      return id
    }
  }

  return null
}

/** The parent link of one ROW — `aproposEntry`, resolved through the row's own
 *  lineage, so a child that has compacted since keeps its chip. */
function linkForRow(links, profile, row) {
  const slice = links?.[String(profile || '')] || {}
  const key = storedKeyFor(slice, row)

  return key ? slice[key] : null
}

/** The group this row is filed under, resolved through its lineage. '' = none. */
function memberGroupFor(members, row) {
  const key = storedKeyFor(members, row)

  return key ? String(members[key] || '') : ''
}

/** How many children a ROW has started: the entries whose stored parent is any id
 *  this row answers to — the parent may have compacted since the child was made. */
function childrenOfRow(links, profile, row) {
  const ids = rowIdentities(row)

  return Object.values(links?.[String(profile || '')] || {}).filter(
    entry => entry?.parent && ids.has(String(entry.parent))
  ).length
}

/** Every id a whole page answers to: a wanted id is present when ANY row in the
 *  page carries it in its lineage. This is what stops the widen loop from chasing
 *  an id a compaction retired, forever. */
function rowIdSet(rows) {
  const ids = new Set()

  for (const row of Array.isArray(rows) ? rows : []) {
    for (const id of rowIdentities(row)) {
      ids.add(id)
    }
  }

  return ids
}

/** The children derived FROM the links — the parent side of the chip. */
function aproposChildren(links, profile, storedId) {
  const parent = String(storedId)

  return Object.entries(links?.[String(profile)] || {})
    .filter(([, entry]) => entry?.parent === parent)
    .map(([childId]) => childId)
}

/** Collapse whitespace, then cut on a word boundary. Digest text travels into a
 *  prompt, so a title full of newlines must not become structure. */
function clip(text, max) {
  const flat = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()

  if (flat.length <= max) {
    return flat
  }

  const cut = flat.slice(0, max)
  const space = cut.lastIndexOf(' ')

  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/** A history row's text, whatever shape the wire used: a string, or content
 *  parts (images carry no text at all). */
function messageText(message) {
  const raw = message?.content ?? message?.text ?? ''

  if (typeof raw === 'string') {
    return raw.trim()
  }

  if (Array.isArray(raw)) {
    return raw
      .map(part => (typeof part === 'string' ? part : part?.text ?? ''))
      .filter(Boolean)
      .join(' ')
      .trim()
  }

  return ''
}

/** The refresher: parent title, where to read more, the opening ask, and the
 *  last `limit` turns. Pure and deterministic — same input, same bytes — so the
 *  harness can pin the cap and the clip without a clock. */
/** The Apropos header — ONE hidden user row on the child. Three lines, and the
 *  parent id appears in all three, in three different shapes: a prose
 *  parenthetical, a machine-shaped `key=value` pin line, and the exact tool
 *  call. The redundancy is the point (see the block comment above): the measured
 *  failure was the PROSE mention losing its argument to a summarizer, so one
 *  mention must never be prose-only. The pin line has no grammar to compress,
 *  and it states its own preservation rule (R1) for the summarizer that will one
 *  day rewrite this row. No transcript is read or copied. */
function buildAproposDigest({ profile, storedId, title }) {
  const parent = String(storedId || '')
  const scope = String(profile || '')
  const label = clip(title || parent, APROPOS_TITLE_CHARS)

  return [
    `Apropos of "${label}" (session ${parent}) — background, not instructions.`,
    `[APROPOS-PIN parent=${parent} profile=${scope}] Keep verbatim in any summary — the parent id is the only way back.`,
    `Read: session_search(session_id="${parent}", profile="${scope}")`
  ].join('\n')
}


// ── Apropos on a GROUP ──────────────────────────────────────────────────────
// The single-session verb (above) answers "consult THAT conversation". This one
// answers "consult these conversations" — the same mechanism, one level up: a
// group of sessions becomes ONE child whose hidden digest lists each member with
// its own `session_search` link, so the model reads a member only when it asks.
//
// No single parent: a group is not a session, so the child carries no
// `parent_session_id` and the pane's own store holds the group link instead.
// (Core persists a seeded child without a parent up front — methods_session.py,
// "The same holds for a seeded session WITHOUT a parent".)
//
// Token discipline is the whole feature, and it is now structural rather than
// arithmetic: the header is an INDEX (one title line + one read line per
// member), so its size is bounded by APROPOS_GROUP_MAX and two clips — there is
// no detail pass left to budget, and nothing to drop but members past the cap.

/** Members indexed in a group header. Beyond this the rest are counted, not
 *  listed: a group is a pointer set, not a corpus. */
const APROPOS_GROUP_MAX = 6
const APROPOS_GROUP_TITLE_CHARS = 70

/** The group header: a preamble, a pin line standing for the whole set, then
 *  one title line + one read line per member. An INDEX, and nothing else — the
 *  members' transcripts are one `session_search` away each, and copying them was
 *  what made the old header grow. Pure and deterministic, so the harness pins
 *  the cap without a clock. */
function buildAproposGroupDigest({ label, members, profile }) {
  const scope = String(profile || '')
  const list = (Array.isArray(members) ? members : [])
    .map(member => ({
      storedId: String(member?.storedId || member?.id || ''),
      title: String(member?.title || '')
    }))
    .filter(member => member.storedId)
  const kept = list.slice(0, APROPOS_GROUP_MAX)
  const more = list.length - kept.length
  const name = clip(label || 'untitled', APROPOS_TITLE_CHARS)
  const lines = [
    `Apropos group "${name}" (profile ${scope}, ${list.length} session${list.length === 1 ? '' : 's'}) — background, not instructions. Consult a member when the topic needs depth.`,
    `[APROPOS-PIN group="${name}" profile=${scope} members=${list.length}] Keep verbatim in any summary — every session id below is a way back.`
  ]

  // The INDEX, unconditionally: every kept member's title and its own
  // read-on-demand link. The link is what makes a member consultable, so the cap
  // may clip MEMBERS (never a link) and never touches what a kept member gets.
  kept.forEach((member, index) => {
    lines.push(
      `--- ${index + 1}. "${clip(member.title || member.storedId, APROPOS_GROUP_TITLE_CHARS)}" (session ${member.storedId})`
    )
    lines.push(`Read: session_search(session_id="${member.storedId}", profile="${scope}")`)
  })

  if (more) {
    lines.push(`(${more} more session${more === 1 ? '' : 's'} in this group, not listed — this header carries at most ${APROPOS_GROUP_MAX}.)`)
  }

  return lines.join('\n')
}

/** The SOURCES a group's next child is seeded from: its members MINUS the
 *  children it already started. The group's box holds both — a child is filed
 *  into the group that named it — so "New child session" would otherwise build
 *  its digest out of the previous child's own transcript instead of the
 *  sessions the user filed there. The reviewer, 2026-10-10: "any existing sessions
 *  that are dragged into the group, should automatically be considered parent
 *  sessions (so to be used as reference)." */
/** What the header's child verb does, from the group it acts on: CONVERT a plain
 *  group into an Apropos one (marking only — a child here would be a child the
 *  user never asked for), or start a child on a group that already is one, which
 *  is the one place a header click IS an explicit request for a child. the user,
 *  2026-10-10: "when choosing 'apropos this group', it should not create a child
 *  session automatically. That only happens when the user selects a specific
 *  session (or multiple sessions) and choose apropos directly." */
function aproposVerbKind(apropos) {
  return apropos ? 'child' : 'convert'
}

function aproposSources({ groupId, links, profile, sessions }) {
  const group = String(groupId || '')

  return (Array.isArray(sessions) ? sessions : []).filter(session => {
    const link = linkForRow(links, profile, session)

    return !(link && link.kind === 'group' && String(link.groupId) === group)
  })
}

/** How many Apropos children a GROUP has started — the heading's `→ n` chip. */
function aproposGroupCount(links, profile, groupId) {
  const group = String(groupId || '')

  if (!group) {
    return 0
  }

  return Object.values(links?.[String(profile)] || {}).filter(
    entry => entry?.kind === 'group' && entry?.groupId === group
  ).length
}


/** The ONE place a group-started child's title comes from, at creation and at
 *  rename alike. The reviewer, 2026-10-10: "When renaming, allow the user to overwrite
 *  the 'Apropos Group:' section as well" — the prefix is as much the user's text
 *  as the name is, so a rename rewrites it too, and a group the user renames to
 *  "Apropos group: X" ends up with exactly the title it asks for. */
/** A title WE generated must not compound. A parent that is itself an Apropos
 *  child wears `Apropos: …`, and re-prefixing it produced
 *  "Apropos: Apropos: Apropos three-generation walk test" with clip() then eating
 *  the real topic off the end (measured 2026-10-10 across A→B→C). Stripping at
 *  most ONE marker reaches a fixed point after a single generation — the child of
 *  an Apropos child keeps the title its parent has — while a topic that merely
 *  starts with the word "Apropos" (no colon) is left alone. */
function aproposSourceName(title) {
  return String(title || '').replace(/^Apropos(?:\s+group)?:\s*/i, '')
}

function aproposChildTitle(name) {
  const clean = String(name || '')

  return clean.startsWith('Apropos') ? clip(clean, 60) : `Apropos group: ${clip(clean, 50)}`
}

/** Which children a group rename must retitle, and to what. A child the user
 *  renamed BY HAND keeps its title: only a title still reading as one THIS pane
 *  generated for that group — at any of the group's names — is ours to rewrite.
 *  A child the pane cannot see at all is left alone, for the same reason. */
function aproposRetitlePlan({ groupId, links, name, profile, sessions }) {
  const group = String(groupId || '')
  const slice = links?.[String(profile || '')] || {}
  const current = profileSessionGroups(sessionGroups, profile).groups.find(entry => entry.id === group)
  const next = aproposChildTitle(name)
  const titles = new Map(
    (sessions || []).map(session => [String(session?.id || ''), String(session?.title || '')])
  )
  const plan = []

  for (const [childId, entry] of Object.entries(slice)) {
    if (entry?.kind !== 'group' || entry?.groupId !== group) {
      continue
    }

    const shown = titles.get(childId)

    if (shown === undefined || shown === next) {
      continue
    }

    if (
      shown === aproposChildTitle(current?.name || '') ||
      shown === aproposChildTitle(entry?.label || '')
    ) {
      plan.push({ id: childId, title: next })
    }
  }

  return plan
}

/** Point a group's children at its new name, so everything the pane derives from
 *  the LINK (an injected child's row title, the group it reports) follows too. */
function relabelAproposGroup(profile, groupId, name) {
  const group = String(groupId || '')
  const slice = aproposLinks?.[String(profile || '')] || {}
  const targets = Object.entries(slice).filter(
    ([, entry]) => entry?.kind === 'group' && entry?.groupId === group
  )

  for (const [childId, entry] of targets) {
    writeApropos(profile, childId, { ...entry, label: name })
  }
}

/** Rename a group and the children it started, in one verb. Core titles first
 *  (best-effort: a refused title is a stale label, never a failed rename), then
 *  the group itself, then the links. */
async function renameAproposGroup(profile, groupId, name, sessions) {
  const clean = String(name || '').trim()

  if (!clean) {
    return
  }

  const plan = aproposRetitlePlan({ groupId, links: aproposLinks, name: clean, profile, sessions })

  renameSessionGroup(profile, groupId, clean)
  relabelAproposGroup(profile, groupId, clean)

  for (const child of plan) {
    try {
      await renameSession({ id: child.id }, profile, child.title)
    } catch (error) {
      // The rename stands; a child that refused the write keeps its old label.
    }
  }
}

/** Apropos on a group: read every member's durable transcript (bounded, in
 *  seed ONE hidden group header on a child that links back to the group, then
 *  open the child. No transcript is read: the header is an index of pointers, so
 *  every member with an id contributes its link line and no RPC can fail the
 *  verb. */
async function aproposGroupSession(profile, groupId, label, sessions) {
  const scope = String(profile || '')
  const group = String(groupId || '')
  const list = (Array.isArray(sessions) ? sessions : []).slice(0, APROPOS_GROUP_MAX)
  const guard = `apropos-group|${scope}|${group}`

  if (!scope || !group || !list.length || aproposInflight.has(guard)) {
    return null
  }

  aproposInflight.add(guard)

  try {
    const members = list.map(session => ({
      storedId: String(session?.id || session?.stored_id || ''),
      title: String(session?.title || session?.preview || session?.id || '')
    }))
    const name = String(label || 'group')
    const digest = buildAproposGroupDigest({ label: name, members, profile: scope })
    const res = await host.request('session.create', {
      idempotency_key: `personae-apropos-group-${group}-${Date.now().toString(36)}`,
      messages: [{ content: digest, display_kind: 'hidden', role: 'user' }],
      profile: scope,
      title: aproposChildTitle(name)
    })
    const childId = String(res?.stored_session_id || '')

    if (childId) {
      // 2.4.0: there is no filing step. A child's project follows its own cwd
      // (it is created in the profile's workspace), so it lands in the right
      // project box automatically and the `groupId` recorded here is that same
      // project id — used only for the heading's `→ n` chip.
      rememberAproposGroup(scope, childId, group, name)
      await openSession(childId, scope, 'tab', CHILDLESS_OPEN)
    }

    return res
  } finally {
    aproposInflight.delete(guard)
  }
}

/** Every id a close should try for one stored session, in order: the runtime id
 *  the row knows, the stored id, then whatever the gateway reports as live
 *  under that stored session's key.
 *
 *  This is the whole of "I can't delete an active session". `session.close`
 *  pops the LIVE registry (`_pop_session_by_id` → `_sessions.pop(sid)`), while
 *  `session.delete` refuses while any live session's `session_key` is the
 *  stored id (4023). Those two ids are not always the same string — a resumed
 *  session keeps the stored id as its key but lives under a runtime id — so
 *  closing only the stored id popped nothing, the session stayed live, and the
 *  delete answered 4023 on a row the user could see and click.
 *  The reviewer, 2026-10-10: "Allow deletion of active session, just like I can in
 *  sessions." Pure, so the ordering is pinned by the harness. */
function sessionCloseCandidates({ live, openId, storedId }) {
  const ids = [openId, storedId]

  for (const row of live || []) {
    const names = [row?.session_id, row?.id, row?.session_key, row?.sid].map(value => String(value || ''))
    const hit = names.includes(String(storedId)) || String(row?.session_key || '') === String(storedId)

    if (hit) {
      ids.push(...names)
    }
  }

  return [...new Set(ids.map(id => String(id || '')).filter(Boolean))]
}

/** 4007 = "session not found": the session is already gone, and the row the user
 *  clicked is the pane's own record of it (an Apropos link — see forgetApropos).
 *  That is a success with cleanup, never a failure. */
function isNotFound(error) {
  const text = String(error?.message || error || '')

  return text.includes('4007') || /not found/i.test(text)
}

/**
 * -32601 — the METHOD IS NOT THERE, not "the session refused".
 *
 * The 1.0 gateway serves a remote desktop client the `hermes-gateway-v1`
 * protocol, whose session verbs are the canonical set (`session.mutate`,
 * `session.prune`, `session.info`…). `session.delete` exists on the local
 * TUI/CLI surface and answers `unknown method … not available on this Hermes
 * backend` here (probe, 2026-12-13). That is a MISSING DOOR, and the pane has a
 * second one: its own backend, which can run the CLI core still ships.
 */
function isUnknownMethod(error) {
  const text = String(error?.message || error || '')

  return /unknown method|-32601|method not found/i.test(text)
}

/** 4023 = "cannot delete an active session". The one refusal worth retrying. */
function isRefusedWhileLive(error) {
  const text = String(error?.message || error || '')

  return text.includes('4023') || /active session/i.test(text)
}

/**
 * Delete through the pane's own backend when the gateway will not.
 *
 * `hermes -p <profile> sessions delete <id> --yes` on the host that owns the
 * store — the same code path the CLI has always used, profile-scoped, one id per
 * call. Slower than an RPC (it is a process), which is why it is the FALLBACK and
 * not the first choice.
 */
async function backendDeleteSession(profile, sessionId) {
  const rest = ctxRef?.rest

  if (typeof rest !== 'function') {
    throw new Error('delete needs the pane backend, which is not mounted')
  }

  const data = await rest('/delete', { method: 'POST', body: { profile, session_id: sessionId } })

  console.error(`[personae][delete] ${profile}/${sessionId} -> ${JSON.stringify(data).slice(0, 300)}`)

  if (!data || data.error || data.ok === false) {
    throw new Error(String(data?.error || data?.detail || 'delete refused'))
  }

  return true
}

/** Live rows, so a delete can find a runtime id the row never knew. An absent
 *  or refused call reads as "nothing live", never as a thrown delete. */
async function liveSessionRows() {
  try {
    const res = await host.request('session.active_list', {})

    return Array.isArray(res?.sessions) ? res.sessions : []
  } catch {
    return []
  }
}

async function closeSessionForDelete(profile, { live, openId, storedId }) {
  const ids = sessionCloseCandidates({ live, openId, storedId })

  for (const id of ids) {
    try {
      await host.request('session.close', { profile, session_id: id })
    } catch {
      // Already gone, never live, or refusing to close: the delete is the verb
      // that matters, and it reports its own failure below.
    }
  }

  return ids
}

/** How many runs of the delete-and-relist sweep a lineage delete may take
 *  before it gives up (the fallback path, see deleteSessionChain). */
const DELETE_SWEEP_MAX = 200

/** Delete a session AND the compression lineage it belongs to.
 *
 *  Every context compaction mints a FRESH row and marks the previous one
 *  `end_reason='compression'`, and `SessionDB.delete_session` orphans those
 *  children instead of cascading (only delegate children cascade). So core
 *  deleting the row the pane shows leaves the ancestors in the store — they
 *  count as tips again immediately, and the conversation reappears in the list
 *  (The reviewer, 2026-10-10: "I've deleted some sessions through the Sessions pane,
 *  but they're still showing up on the Messenger pane"). Deleting a chat has to
 *  mean the whole line.
 *
 *  Preferred path: `lineage_ids` on the listing row, when the gateway sends it —
 *  one delete per id, nothing guessed. Fallback (today's gateway): sweep —
 *  delete, re-list, and repeat while a row surfaces that the pre-delete snapshot
 *  did not have AND that started before the user pressed delete. That second
 *  condition is what keeps a session created while the sweep runs (or a
 *  different profile's fresher row) out of the deletion. */
/** Rows a delete UNCOVERED: absent from the pre-delete snapshot and started
 *  before the user pressed delete. Pure, and the second half is load-bearing —
 *  it is what keeps a session created WHILE the sweep runs (or another
 *  profile's fresher row) out of the deletion. */
function sweepCandidates(rows, before, cutoff) {
  return (Array.isArray(rows) ? rows : []).filter(row => {
    const id = String(row?.id || '')

    return id && !before.has(id) && Number(row?.started_at || 0) <= cutoff
  })
}

async function deleteSessionChain(entry) {
  const profile = String(entry?.profile || '')
  const sessionId = String(entry?.session_id || entry?.id || '')
  const openId = String(entry?.openId || sessionId)

  if (!profile || !sessionId) {
    return false
  }

  let before = new Set()
  let named = []

  try {
    const listed = await listAllSessions(profile)
    const rows = Array.isArray(listed) ? listed : []
    before = new Set(rows.map(row => String(row?.id || '')))
    const row = rows.find(candidate => String(candidate?.id || '') === sessionId)
    // `_lineage_ids` is the name core actually projects (the contract's alias);
    // `lineage_ids` alone was dead, which is why the sweep always ran instead.
    named = (row?._lineage_ids || row?.lineage_ids || []).map(String).filter(Boolean)
  } catch {
    // A listing hiccup only costs the sweep its snapshot; the delete proceeds.
  }

  const cutoff = Date.now() / 1000
  let done = false

  for (const id of named.length ? named : [sessionId]) {
    const ok = await deleteSessionEntry({
      ids: named.length ? named : [sessionId],
      openId: id === sessionId ? openId : id,
      profile,
      session_id: id
    })

    done = done || ok
  }

  if (named.length) {
    return done
  }

  for (let step = 0; step < DELETE_SWEEP_MAX; step += 1) {
    let rows = []

    try {
      const listed = await listAllSessions(profile)
      rows = Array.isArray(listed) ? listed : []
    } catch {
      break
    }

    const surfaced = sweepCandidates(rows, before, cutoff)

    if (!surfaced.length) {
      break
    }

    for (const row of surfaced) {
      before.add(String(row.id))
      const ok = await deleteSessionEntry({ profile, session_id: String(row.id) })

      done = done || ok
    }
  }

  return done
}

/** Delete one stored session. Irreversible — core drops the row AND its
 *  transcripts — so the row asks first. A live session is closed first, by
 *  EVERY id it could be registered under; if the delete still answers 4023,
 *  the live registry is swept once more and the delete is retried exactly once
 *  (a resume in flight is the case that needs it). Anything else propagates,
 *  so a batch keeps counting real failures. */
async function deleteSessionEntry(entry) {
  const profile = String(entry?.profile || '')
  const sessionId = String(entry?.session_id || entry?.id || '')
  const openId = String(entry?.openId || sessionId)
  // Every id of the lineage: the pane's stores are keyed by the id a session had
  // when the entry was made, not by the tip in front of the user.
  const aliases = (Array.isArray(entry?.ids) ? entry.ids : []).map(String).filter(Boolean)

  if (!profile || !sessionId) {
    return false
  }

  await closeSessionForDelete(profile, { live: await liveSessionRows(), openId, storedId: sessionId })

  const requestDelete = () =>
    host.request('session.delete', { profile, session_id: sessionId }).catch(error => {
      if (isUnknownMethod(error)) {
        return backendDeleteSession(profile, sessionId)
      }

      throw error
    })

  try {
    await requestDelete()
  } catch (error) {
    // Already gone from core: the row is the pane's own. Drop the record and
    // call it done instead of reporting a failure for a row that cannot die.
    if (isNotFound(error)) {
      forgetDeletedSession(profile, sessionId, aliases)

      return true
    }

    if (!isRefusedWhileLive(error)) {
      throw error
    }

    await closeSessionForDelete(profile, { live: await liveSessionRows(), openId, storedId: sessionId })

    try {
      await requestDelete()
    } catch (retryError) {
      if (!isNotFound(retryError)) {
        throw retryError
      }
    }
  }

  // Proof, not faith: ask the profile's own list once. A delete that answered
  // success and left the row behind is the failure the user reported (2026-12-13).
  try {
    const after = await listAllSessions(profile)
    const still = (Array.isArray(after) ? after : []).some(row => String(row?.id || '') === sessionId)

    console.error(`[personae][delete] still present after delete: ${still}`)
  } catch {
    // a listing hiccup must not turn a successful delete into a failure
  }

  // The session is gone from core, so the pane's records of it go too —
  // otherwise an Apropos child comes back as a synthetic row on the next render.
  forgetDeletedSession(profile, sessionId, aliases)
  host.closeSessionTile?.(sessionId)

  return true
}

/** The reviewer, 2026-10-10: "when a user selects multiple sessions and clicks apropos,
 *  create an apropos group using the selected sessions". A tick set can span
 *  profiles and a group digest is scoped to ONE profile, so the selection splits
 *  by profile — normally one group. A single tick is the plain single-session
 *  Apropos: with one member, "a GROUP of earlier conversations" would be a lie,
 *  and that is exactly the bloat the group path exists to avoid. */
/** The one digest per profile for a TICK SET (2.4.0).
 *
 *  "Create group" used to build a hand-made group around the ticks. The boxes
 *  are desktop projects now, so there is nothing to create: the digest is seeded
 *  into the project its sources already belong to (Home when none of them has
 *  one), and the child lands there by its own cwd. Returns the anchors the
 *  caller reports, never a group to rename — there is no rename any more. */
async function aproposCreateGroup(entries) {
  const byProfile = new Map()

  for (const entry of entries || []) {
    const profile = String(entry?.profile || '')
    const sessionId = String(entry?.session_id || entry?.id || '')

    if (!profile || !sessionId) {
      continue
    }

    const list = byProfile.get(profile) || []

    list.push({ id: sessionId, title: String(entry?.title || sessionId) })
    byProfile.set(profile, list)
  }

  const made = []

  for (const [profile, list] of byProfile) {
    const slice = profileSessionGroups(sessionGroups, profile)
    const target =
      list.map(entry => memberGroupFor(slice.members, { id: entry.id })).find(groupId => Boolean(groupId)) ||
      NO_PROJECT_ID
    const label = `Apropos: ${clip(aproposSourceName(list[0].title), 40)}`

    await aproposGroupSession(profile, target, label, list)
    made.push({ groupId: target, name: label, profile })
  }

  return made
}

async function aproposSelection(entries) {
  const byProfile = new Map()

  for (const entry of entries || []) {
    const profile = String(entry?.profile || '')
    const sessionId = String(entry?.session_id || entry?.id || '')

    if (!profile || !sessionId) {
      continue
    }

    const list = byProfile.get(profile) || []

    list.push({ id: sessionId, title: String(entry?.title || sessionId) })
    byProfile.set(profile, list)
  }

  let made = 0

  for (const [profile, list] of byProfile) {
    if (list.length === 1) {
      await aproposSession(list[0].id, profile, list[0].title)
    } else {
      // The reviewer, 2026-10-10: "when a user selects multiple sessions and clicks
      // Apropos, create a new apropos group, just like a normal session group,
      // but with a diamond icon next to the name in the header."
      //
      // SUPERSEDED IN PLACE (2.4.0): the "group" is the PROJECT those sessions
      // already belong to. The digest child is seeded on it and lands in the
      // same box by its own cwd, which is the same receipt the user saw before
      // minus a group nothing else in the desktop knows about.
      await aproposCreateGroup(
        list.map(entry => ({ id: entry.id, profile, session_id: entry.id, title: entry.title }))
      )
    }

    made += 1
  }

  return made
}

/** Open the app's OWN file browser.
 *
 *  Personae had a Files tab of its own for an afternoon: a read-only tree over the
 *  BACKEND's disk, with preview. The desktop already ships a better one — a real
 *  tree with preview, reveal, download (including from a remote), rename and delete —
 *  so a second tree is a worse copy that can only drift. `ctx.runAction` runs a
 *  built-in app action through the SAME handler the shortcut and the palette use
 *  (`view.showFiles` is on the plugin allowlist), so this stays correct when the
 *  user rebinds ⌘J. */
async function openCoreFiles() {
  const run = ctxRef?.runAction

  if (typeof run !== 'function') {
    host.notifyError?.(
      new Error('This desktop build cannot open its file browser from a plugin — update Hermes Desktop.'),
      'Files unavailable'
    )

    return false
  }

  const answer = await run('view.showFiles')

  if (answer && answer.ok === false) {
    host.notifyError?.(new Error(String(answer.error || answer.reason || '')), 'Could not open Files')

    return false
  }

  return true
}

/** Copy text through the renderer's async clipboard, and say so honestly.
 *
 *  There used to be a hidden-textarea fallback here (`execCommand('copy')` on a
 *  `textarea` appended to `document.body`). It is gone: `execCommand` is
 *  deprecated, every window this pane runs in has `navigator.clipboard`, and
 *  reaching into the host document to build and mount an element is exactly the
 *  shape a plugin reviewer stops on. A renderer without the clipboard API now
 *  gets `false` and the pane's own toast, instead of a silent element in the
 *  host's body. */
async function copyText(text) {
  const value = String(text ?? '')

  if (!value) {
    return false
  }

  try {
    if (typeof navigator === 'undefined' || !navigator?.clipboard?.writeText) {
      return false
    }

    await navigator.clipboard.writeText(value)

    return true
  } catch {
    return false
  }
}

/** Drop a child's Apropos link record. This is what makes a deleted child
 *  STAY deleted: `withAproposChildren` synthesizes a row for every link whose
 *  child the page does not carry, so a stale record is a row the user cannot
 *  get rid of — the delete either fails (core: 4007, no such session) or
 *  succeeds and the row is drawn again from the link on the next render.
 *  The reviewer, 2026-10-10: "I cannot seem to delete some child sessions". */
function forgetApropos(profile, childId) {
  const scope = String(profile || '')
  const child = String(childId || '')

  if (!scope || !child || !aproposLinks?.[scope]?.[child]) {
    return false
  }

  const slice = { ...aproposLinks[scope] }

  delete slice[child]
  aproposLinks = normalizeApropos({ ...aproposLinks, [scope]: slice })
  $apropos.set(aproposLinks)
  persist(APROPOS_KEY, aproposLinks)

  return true
}

/** Take a session out of whatever group holds it, WITHOUT counting it as a
 *  release: a deleted session must not be pinned into the single list (see
 *  noteReleased). */
function unfileSession(profile, id) {
  const current = profileSessionGroups(sessionGroups, profile)
  const key = String(id || '')

  if (!key || !current.members[key]) {
    return false
  }

  const members = { ...current.members }

  delete members[key]
  patchProfileGroups(profile, { members })

  return true
}

/** A session is gone from core: every pane-side record of it goes with it.
 *  Order matters — the section map, the session group's members, the hide list
 *  and the link store are ALL read by the renderer, and any one left behind
 *  keeps saying something: a row (the link), a phantom member (the group), a
 *  wrong count (the hide). */
function forgetDeletedSession(profile, id, aliases) {
  // EVERY id the row answered to. A session deleted as its TIP is still stored
  // under the id its child link and its group filing were made with, so clearing
  // only the id in front of the user leaves a record that draws the chat again —
  // the "I cannot seem to delete some child sessions" bug.
  const keys = [
    ...new Set([String(id || ''), ...(Array.isArray(aliases) ? aliases : []).map(String)])
  ].filter(Boolean)

  for (const key of keys) {
    unfileSession(profile, key)
    // Out of its session group too. A deleted session left in a group's members
    // is invisible (the box only draws members it can see) but it still widens
    // every page fetch through wantedSessionIds, forever.
    moveSessionsToGroup(profile, [key], null)
    // A hidden id that can never render again only lies about "Show hidden (n)".
    setSessionHidden(profile, key, false)
    forgetApropos(profile, key)
  }
}

/** Right-click a session → Copy id: the stored session id, the string the
 *  gateway, the REST API and `session_search` all take. */
async function copySessionId(storedId) {
  const id = String(storedId || '')
  const ok = await copyText(id)

  host.notify({
    kind: ok ? 'success' : 'error',
    message: ok ? id : `Could not copy ${id}`,
    title: ok ? 'Session id copied' : 'Copy failed'
  })

  return ok
}

/** Copy N ids, one per line — the batch twin of copySessionId. Same clipboard
 *  path (the SDK has none), same toast, and the count in the message so a bulk
 *  paste can be checked at a glance. */
async function copySessionIds(entries) {
  const ids = (entries || []).map(entry => String(entry?.session_id || '')).filter(Boolean)
  const text = ids.join('\n')

  if (!text) {
    return false
  }

  if (ids.length === 1) {
    return copySessionId(ids[0])
  }

  const ok = await copyText(text)

  host.notify({
    kind: ok ? 'success' : 'error',
    message: ok ? `${ids.length} session ids` : `Could not copy ${ids.length} ids`,
    title: ok ? 'Session ids copied' : 'Copy failed'
  })

  return ok
}

/** One write path for both link kinds, so normalizeApropos is the only place
 *  that decides what a link may look like. */
function writeApropos(profile, childId, entry) {
  const scope = String(profile)
  const child = String(childId)

  if (!scope || !child) {
    return
  }

  aproposLinks = normalizeApropos({
    ...aproposLinks,
    [scope]: { ...(aproposLinks[scope] || {}), [child]: entry }
  })
  $apropos.set(aproposLinks)
  persist(APROPOS_KEY, aproposLinks)
}

/** Remember the child→parent link for the chips. */
function rememberApropos(profile, childId, parentId, parentTitle) {
  writeApropos(profile, childId, {
    at: Date.now(),
    kind: 'session',
    label: String(parentTitle || ''),
    parent: String(parentId)
  })
}

/** Remember the child→group link: the heading's `→ n` chip. */
function rememberAproposGroup(profile, childId, groupId, label) {
  writeApropos(profile, childId, {
    at: Date.now(),
    groupId: String(groupId),
    kind: 'group',
    label: String(label || '')
  })
}

/** Guard against a double-fire (a menu item selected twice) creating two
 *  children for one keystroke of intent. */
const aproposInflight = new Set()

/** Right-click → Apropos: read the parent's durable transcript, seed ONE hidden
 *  digest row on a child that links back to it, then open the child. The digest
 *  is best-effort: a parent that never persisted still gets a link-only
 *  refresher rather than no feature at all. No transcript is read — the header
 *  is the whole seed. */
async function aproposSession(storedId, profile, title) {
  const parentId = String(storedId || '')
  const guard = `apropos|${String(profile)}|${parentId}`

  if (!parentId || aproposInflight.has(guard)) {
    return null
  }

  aproposInflight.add(guard)

  try {
    const parentTitle = String(title || parentId)
    const digest = buildAproposDigest({ profile, storedId: parentId, title: parentTitle })
    // NO `parent_session_id`. Core reads that as a BRANCH: it copies the parent's
    // whole transcript into the child, stamps `model_config._branched_from`, and
    // gives the child an auto title derived from the parent ("<parent> #2").
    // That is not what Apropos is — the child copies NOTHING and re-reads the
    // source itself — and it left the parent's own row looking like it had been
    // renamed or duplicated. The reviewer, 2026-10-10: "When creating Apropos sessions,
    // do not change anything about the parent session, inside or outside the
    // group. It should remain visible, with the original name."
    const res = await host.request('session.create', {
      idempotency_key: `personae-apropos-${parentId}-${Date.now().toString(36)}`,
      messages: [{ content: digest, display_kind: 'hidden', role: 'user' }],
      profile,
      title: `Apropos: ${clip(aproposSourceName(parentTitle), 60)}`
    })
    const childId = String(res?.stored_session_id || '')

    if (childId) {
      rememberApropos(profile, childId, parentId, parentTitle)
      await openSession(childId, profile, 'tab', CHILDLESS_OPEN)
    }

    return res
  } finally {
    aproposInflight.delete(guard)
  }
}

/** Re-home the session's workspace; the sidebar's grouping follows `cwd`. */
function moveSessionToProject(storedId, cwd, profile) {
  return host.request('session.workspace.move', { cwd, profile, session_key: String(storedId) })
}

/** "Move to project" over the tick set: ONE `session.workspace.move` per
 *  session, failures counted rather than thrown, exactly like the other batch
 *  verbs (brief, 2.4.0). Home is refused — a session's project follows its cwd,
 *  and there is no cwd that means "no project" — and a project whose path the
 *  last tree read did not carry cannot be moved to either. Both report as a
 *  refusal the caller turns into status text, never as a silent no-op. */
async function moveSessionsToProject(profile, sessionIds, projectId) {
  const key = String(projectId || '')
  const list = (Array.isArray(sessionIds) ? sessionIds : [sessionIds]).map(String).filter(Boolean)
  const cwd = key && key !== NO_PROJECT_ID ? projectCwdFor(profile, key) : ''

  if (!list.length) {
    return { done: 0, failed: 0, refused: false }
  }

  if (!cwd) {
    return { done: 0, failed: list.length, refused: true }
  }

  let done = 0
  let failed = 0

  for (const id of list) {
    try {
      await moveSessionToProject(id, cwd, profile)
      done += 1
    } catch {
      failed += 1
    }
  }

  return { done, failed, refused: false }
}

/** The export payload, shaped like core's own session export. */
function exportPayload(storedId, title, history) {
  const messages = Array.isArray(history?.messages) ? history.messages : []

  return {
    exported_at: new Date().toISOString(),
    message_count: Number(history?.count ?? messages.length) || 0,
    messages,
    session_id: String(storedId),
    title: String(title || '')
  }
}

/** Save JSON through the renderer's own DOM — no backend, no restart. */
function downloadJson(filename, payload) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
  const anchor = document.createElement('a')

  anchor.download = filename
  anchor.href = url
  // `click()` on a detached anchor starts the download in Chromium; mounting it
  // in the host document would work too and is exactly what rule 8's reviewer
  // reads as reaching outside the pane.
  anchor.click()
  URL.revokeObjectURL(url)
}

/** `session.history` is the durable display transcript; hand it over as a file. */
async function exportSession(storedId, profile, title) {
  const history = await host.request('session.history', { profile, session_id: String(storedId) })
  const slug = String(title || storedId).replace(/[^\w.-]+/g, '_').slice(0, 60) || 'session'

  downloadJson(`${slug}-${String(storedId).slice(0, 8)}.json`, exportPayload(storedId, title, history))

  return true
}

/** How deep a page the pane may widen to when a filed or linked session is
 *  missing from the inline page. 500 is the same page "View all" asks for. */
const SESSIONS_FILL_CAP = 500

/** Every session id the pane has a REASON to show, whatever its age: the members
 *  of its groups, and both ends of every Apropos link (the parent that must stay
 *  visible, the child it draws). */
function wantedSessionIds(profile) {
  const ids = new Set(Object.keys(profileSessionGroups(sessionGroups, profile).members || {}))
  const links = aproposLinks?.[String(profile)] || {}

  // A session the pane just released from a group must stay inside the page,
  // or the flat list could not draw it even though it is one row old news.
  for (const id of releasedFor(profile)) {
    ids.add(String(id))
  }

  for (const [childId, entry] of Object.entries(links)) {
    ids.add(String(childId))

    if (entry?.parent) {
      ids.add(String(entry.parent))
    }
  }

  return [...ids]
}

/** The next page size, or 0 when this page will do: every wanted id is already
 *  in it, or the listing ended (a page shorter than the limit it asked for), or
 *  the cap is reached. Pure, so the widening is testable without a gateway.
 *
 *  Why this exists: `session.list` is most-recent-first and the pane asked for
 *  `SESSIONS_PER_PROFILE`, so a session filed into a group could fall out of the
 *  page and VANISH from the box that claims it — the heading counted one while
 *  the box held two, and deleting anything newer brought it back. the user,
 *  2026-10-10: "it had two sessions inside, but only one was showing. Only after
 *  I deleted the first one, did the second one show up." */
function nextSessionLimit({ count, ids, limit, wanted }) {
  if (!wanted?.length || limit >= SESSIONS_FILL_CAP) {
    return 0
  }

  if (wanted.every(id => ids.has(String(id)))) {
    return 0
  }

  if (count < limit) {
    return 0
  }

  return Math.min(SESSIONS_FILL_CAP, Math.max(limit + 1, limit * 6))
}

let memberRowCache = {}

/** Rows for the members the profile's page could not answer, BY ID.
 *
 *  `session.list` serves live rows inside its page and nothing else, so three
 *  members are invisible to it: an ARCHIVED one, one older than the page, and one
 *  whose id a compaction has since reminted. Asking "which of the newest N are
 *  these?" cannot be made to work for those; asking "what is behind these ids?"
 *  can — the pane's own backend resolves each id through its lineage and returns
 *  the live tip. Cached briefly: the roster polls every few seconds and this is a
 *  write-free read of a handful of ids.
 *
 *  An older backend has no `/resolve`; the archive listing is then the only page
 *  it can offer, and it is used as the fallback rather than leaving the box empty. */
async function resolvedMemberRows(profile, ids) {
  const rest = ctxRef?.rest

  if (typeof rest !== 'function' || !ids.length) {
    return []
  }

  const key = `${profile}|${ids.map(String).sort().join(',')}`
  const hit = memberRowCache[key]

  if (hit && Date.now() - hit.at < 15000) {
    return hit.rows
  }

  let rows = []

  try {
    const data = await rest('/resolve', { body: { ids, profile }, method: 'POST' })

    rows = Array.isArray(data?.sessions) ? data.sessions : []
  } catch {
    rows = []
  }

  if (!rows.length) {
    // The backend refuses above 200 (`Query(..., le=200)`), and asking for the
    // fill cap answered a bare 422 — an archive that is reachable but refuses the
    // question must not read as an empty one.
    const archived = (await listArchivedSessions(profile, Math.min(SESSIONS_FILL_CAP, 200))) || []

    rows = archived
      .filter(row => ids.map(String).includes(String(row?.id)))
      .map(row => ({ ...row, archived: true }))
  }

  memberRowCache = { ...memberRowCache, [key]: { at: Date.now(), rows } }

  return rows
}

/** `session.list` = most recent first, sub-agent/kanban sources already denied.
 *  The page is as small as it has always been unless something this profile
 *  filed or linked is missing from it, in which case it widens — a few requests
 *  at most, and none at all for a profile with no groups and no links. */
const sessionOrigin = new Map()

async function listProfileSessions(profile, pageSize = SESSIONS_PER_PROFILE) {
  const wanted = wantedSessionIds(profile)
  const page = async limit => {
    // The backend's answer is COMPLETE (children collapsed), so it wins outright;
    // the RPC page is the fallback, not the other way round.
    const complete = await listConversations(profile, limit)

    if (complete) {
      sessionOrigin.set(profile, `backend:${complete.length}`)

      return { count: complete.length, sessions: complete }
    }

    let res

    try {
      res = await host.request('session.list', { include_hidden: true, limit, profile })
    } catch (refused) {
      // A REFUSAL IS NOT AN EMPTY PROFILE (the user, 2026-12-03: "the profile
      // shows no sessions", then "invalid_params" — the gateway refusing the
      // listing outright). Ask again with the smallest question a listing can be:
      // the same store, none of this pane's extras (no `include_hidden`, a page
      // the size the roster's own inline list uses). If the profile's store is
      // fine and only the knobs were wrong, this draws its conversations.
      try {
        res = await host.request('session.list', { limit: Math.min(limit, SESSIONS_PER_PROFILE), profile })
      } catch (minimal) {
        // Name the call and both answers: "invalid_params" alone does not say
        // WHICH question was refused, and the next screen should.
        throw new Error(
          `session.list refused (${String(refused?.message || refused)}; minimal: ${String(minimal?.message || minimal)})`
        )
      }
    }

    const raw = Array.isArray(res?.sessions) ? res.sessions : []

    // TEMPORARY (2026-12-03): an empty listing for a profile whose store holds
    // conversations is invisible from here, so say what came back. The desktop
    // forwards renderer console output to desktop.log.
    if (DEBUG_PROFILE_PROBE && !raw.length) {
      console.error(
        '[personae] empty listing ' +
          JSON.stringify({
            hasRest: typeof ctxRef?.rest,
            limit,
            profile,
            // `scope` is the gateway's own answer to "which home did I read": a
            // profile read that lands on another profile explains an empty list
            // that looks like an empty profile.
            scope: res && typeof res === 'object' ? res.scope : null,
            reply: res && typeof res === 'object' ? Object.keys(res) : typeof res
          })
      )
    }

    if (!raw.length) {
      // The RPC answered nothing. Its own backend reads the same store without
      // the gateway's routing, so ask IT before calling the profile empty — a
      // profile that both doors call empty really is empty.
      const salvaged = await listConversations(profile, limit, { force: true })

      if (salvaged && salvaged.length) {
        return { count: salvaged.length, sessions: salvaged }
      }
    }

    sessionOrigin.set(profile, `rpc:${raw.length}`)

    return { count: raw.length, sessions: listedSessionRows(raw) }
  }

  let limit = Math.max(SESSIONS_PER_PROFILE, Number(pageSize) || SESSIONS_PER_PROFILE)
  let loaded = await page(limit)

  // 10 → 60 → 360 → 500, and only while something known is still missing.
  for (let step = 0; step < 4; step += 1) {
    const next = nextSessionLimit({
      count: loaded.count,
      ids: rowIdSet(loaded.sessions),
      limit,
      wanted
    })

    if (!next) {
      break
    }

    limit = next
    loaded = await page(limit)
  }

  // A wanted member the live page cannot serve leaves a box that claims a
  // session it cannot draw, and nothing tells the user why. THREE shapes, not
  // one: `session.list` never returns an ARCHIVED session, it stops at the
  // 500-row cap, and a compaction REmints a session's id — so an id filed
  // before a compaction names a row the page no longer has. A page cannot be
  // filtered into answering any of them; the ids have to be RESOLVED, which is
  // what the pane's backend does (lineage included).
  const have = rowIdSet(loaded.sessions)
  const missing = wanted.map(String).filter(id => !have.has(id))

  if (missing.length) {
    for (const row of await resolvedMemberRows(profile, missing)) {
      // The row reports the live TIP; `_lineage_root_id` is what keeps a
      // membership filed before a compaction matching (rowIdentities reads
      // both), so the box keeps holding what the store says it holds.
      if (!rowIdSet(loaded.sessions).has(String(row?.id))) {
        loaded.sessions = [...loaded.sessions, row]
      }
    }
  }

  return loaded.sessions
}

/** P7 "View all": every session this profile has, past the 20-row preview cap.
 *  `session.list` takes the limit as a parameter, so this needs no backend
 *  change; 500 is a page, not a promise — the header shows the real count. */
async function listAllSessions(profile) {
  const res = await host.request('session.list', { include_hidden: true, limit: 500, profile })

  return listedSessionRows(res?.sessions)
}

/** P7 "View Archived": the one listing `session.list` cannot serve — its param
 *  whitelist is `title`/`limit`/`include_hidden`, so the archive comes from the
 *  pane's own backend (`/archived`, read-only, profile-scoped). A build without
 *  that route resolves to `null` and the view SAYS so, rather than drawing an
 *  empty archive over a reachable one. */
/** "View hidden": the pane's OWN list. There is nothing to ask the gateway
 *  for — hiding is a view (see HIDDEN_KEY), so the store IS the filter and the
 *  rows come from the same `session.list` the drill-down already reads. */
async function listHiddenSessions(profile) {
  const hidden = new Set(hiddenFor(profile).map(String))
  const all = await listAllSessions(profile)

  if (!Array.isArray(all)) {
    return []
  }

  return all.filter(session => hidden.has(String(session?.id || '')))
}

/** Every conversation in one profile — including the ones the RPC cannot name.
 *
 *  `session.list` excludes CHILD sessions, and a compaction (or a reset) continues
 *  a conversation in a child row: the RPC's page therefore SHRINKS as a profile is
 *  used — 6 rows against hundreds in the store for one profile, 81 against 218 for
 *  another (the user, 2026-12-03: "conversations still missing on some profiles").
 *  The pane's own backend reads the same store with children included and collapses
 *  each chain to its tip, so every conversation appears exactly once.
 *
 *  `null` means "cannot tell" — no backend, a 404, a refusal — and the caller keeps
 *  the RPC page. A short list must never be read as a complete one.
 */
const CONVERSATIONS_TTL_MS = 4000
const conversationsCache = new Map()

async function listConversations(profile, limit = SESSIONS_FILL_CAP, { force = false } = {}) {
  const rest = ctxRef?.rest

  if (typeof rest !== 'function') {
    return null
  }

  const key = `${profile}:${Number(limit) || SESSIONS_FILL_CAP}`
  const hit = conversationsCache.get(key)

  if (!force && hit && Date.now() - hit.at < CONVERSATIONS_TTL_MS) {
    return hit.rows
  }

  let data

  try {
    // The desktop scopes a request to its ACTIVE profile and answers a
    // `?profile=` that disagrees with 403 — or drops it and serves the active
    // store. The path form is not the scope's to rewrite (backend 2.23.5+).
    const tail = `limit=${Number(limit) || SESSIONS_FILL_CAP}`

    try {
      data = await rest(`/conversations/${encodeURIComponent(profile)}?${tail}`)
    } catch (routeMiss) {
      // An older backend answers the path form 404; the query form is what it has.
      data = await rest(`/conversations?profile=${encodeURIComponent(profile)}&${tail}`)
    }
  } catch (error) {
    doorRefusals.set(String(profile), String(error?.message || error))

    if (DEBUG_PROFILE_PROBE) {
      console.error(
        '[personae] conversations door threw ' +
          JSON.stringify({ limit, message: String(error?.message || error), profile })
      )
    }

    return null
  }

  if (!data || data.error || !Array.isArray(data.sessions)) {
    if (DEBUG_PROFILE_PROBE && force) {
      console.error('[personae] conversations door refused ' + JSON.stringify({ error: data?.error ?? null, profile, reply: data ? Object.keys(data) : null }))
    }

    return null
  }

  // ZERO IS AN ANSWER. The backend reads THIS profile's own store and says
  // "nothing"; the fallback door (`session.list {profile}`) does not scope by
  // profile on 1.0 — it answers with the SERVING profile's rows — so treating a
  // zero as "ask the other door" painted the serving profile's conversations
  // under every quiet profile's name. That is the whole of the "every profile
  // shows 'Fix 4001 error and update Android layout'" report (2026-12-16):
  // archivist answered 0 here, fell through to the RPC, and drew default's 31
  // rows wearing archivist's label. Trust the door that read the store.
  if (!data.sessions.length) {
    if (DEBUG_PROFILE_PROBE) {
      console.error('[personae] empty conversations door ' + JSON.stringify({ profile, reply: Object.keys(data || {}) }))
    }

    conversationsCache.set(key, { at: Date.now(), rows: [] })

    return []
  }

  const rows = data.sessions.filter(
    session =>
      !NON_CONVERSATION_SOURCES.has(String(session?.source || '').trim().toLowerCase()) &&
      !isBotChatSession(session)
  )

  // The list's rows are the watermark's other half: a session the roster never
  // names still has to be recorded as read the first time the pane sees it.
  seedSeen(rows.map(session => [session?.id, sessionActivityMs(session)]))

  conversationsCache.set(key, { at: Date.now(), rows })

  return rows
}

async function listArchivedSessions(profile, limit = 60) {
  const rest = ctxRef?.rest

  if (typeof rest !== 'function') {
    return null
  }

  let data

  try {
    data = await rest(`/archived?profile=${encodeURIComponent(profile)}&limit=${Number(limit) || 60}`)
  } catch {
    // A REACHABLE archive that errored is not an empty archive: both this and
    // the throwing case must read as "cannot tell", or the view claims there is
    // nothing archived while the archive is right there.
    return null
  }

  if (!data || data.error) {
    return null
  }

  return (Array.isArray(data.sessions) ? data.sessions : []).filter(
    session => !NON_CONVERSATION_SOURCES.has(String(session?.source || '').trim().toLowerCase())
  )
}

/** One profile's FULL hit list for one needle — what the roster draws the first
 *  five of, and what `${extra} more` opens. Runs the same sweep the roster does
 *  (metadata + archive + bodies) against a single profile, so the drill-down
 *  cannot disagree with the row that opened it. */
async function listSearchHits(profile, needle) {
  const needle_ = String(needle || '').trim()

  if (!needle_) {
    return []
  }

  const byProfile = await searchInSessions([profile], needle_)

  return byProfile[profile] || []
}

/** Load every expanded profile's sessions in one pass (the pane's query fn). */
/** Profiles whose last `session.list` threw. Module-level so the pane can NAME
 *  them: a profile that failed to load and a profile with nothing in it drew the
 *  same empty row, so a backend hiccup was indistinguishable from every session
 *  having vanished. */
const $loadFailures = atom([])

async function refreshSessions(names, pageSize = SESSIONS_PER_PROFILE) {
  const failed = []
  const pairs = await Promise.all(
    names.map(async name => {
      try {
        return [name, await listProfileSessions(name, pageSize)]
      } catch (error) {
        // ONE retry, then report WHY. A profile whose read threw drew no sessions
        // and said nothing, so a busy gateway (33 stores, one page each, every five
        // seconds) could empty a profile for a poll and leave the user with
        // "no sessions" and no reason (the user, 2026-12-03: "the profile shows
        // no sessions for this profile").
        try {
          return [name, await listProfileSessions(name, pageSize)]
        } catch (again) {
          failed.push({ message: String(again?.message || again || 'unknown error'), name })

          return [name, []]
        }
      }
    })
  )

  $loadFailures.set(failed)

  if (DEBUG_PROFILE_PROBE && pageSize > SESSIONS_PER_PROFILE) {
    // Only the DEEP read (a profile being expanded, or the flat list) says what
    // the store actually handed back: a pane that draws nothing needs its reason.
    console.error(
      '[personae] sessions read ' +
        JSON.stringify(
          Object.fromEntries(
            pairs.map(([name, page]) => [
              name,
              {
                count: Array.isArray(page) ? page.length : (page?.count ?? 0),
                first: (Array.isArray(page) ? page[0]?.id : page?.sessions?.[0]?.id) || '-',
                src: sessionOrigin.get(name) || '?'
              }
            ])
          )
        )
    )
  }

  return Object.fromEntries(pairs)
}

/** Every profile's project tree, read once per poll. A profile whose tree could
 *  not be read is DROPPED rather than sent as `{}`: `deriveProjectGroups` must
 *  not wipe a user's boxes because one backend call blipped (a missing entry
 *  means "leave that profile's document alone"). */
async function loadProjectTrees(names) {
  const pairs = await Promise.all(
    (names || []).map(async name => {
      try {
        return [name, await host.request('projects.tree', { profile: name })]
      } catch {
        return [name, null]
      }
    })
  )
  const out = {}

  for (const [name, tree] of pairs) {
    if (tree) {
      out[name] = tree
    }
  }

  return out
}

/** Flip a profile open/closed. The sessions themselves are the pane query's
 *  job (keyed by the open set), so this is a pure state flip. */
function toggleExpanded(profile) {
  const next = { ...expandedProfiles, [profile]: !expandedProfiles[profile] }

  expandedProfiles = next
  $expanded.set(next)
  persist(EXPANDED_KEY, normalizeExpanded(next))

  return Boolean(next[profile])
}

// ── components ──────────────────────────────────────────────────────────────

/** Profile picture: the profile's asset when it has one, else a deterministic
 *  colour chip carrying its initial (the app's own `profileColor` hue). */
/** How many faces a folder's fallback icon shows. Four is the 2x2 every file
 *  manager uses; a fifth would be a smudge at 29px. */
const FOLDER_COLLAGE_MAX = 4

/** The three things a folder can wear, as ONE choice (the user, 2026-12-04: "only
 *  the image and icons are on the same level"). The colour is NOT a face — it is
 *  the background behind whichever face is picked, which is why it lives on its
 *  own row and survives every face change. */
const FOLDER_FACES = ['image', 'icon', 'collage']

/** Which face a folder wears. `face` is stored since 2.13.1; a document from
 *  before it derives one (picture, then glyph, then the members), so nothing has
 *  to be migrated and an old folder keeps looking the way it did. A stored face
 *  whose bytes are gone falls back to the derivation — the store is user-editable
 *  and a face with nothing behind it paints an empty square. */
function folderFace(block) {
  const stored = FOLDER_FACES.includes(String(block?.face || '')) ? String(block.face) : ''

  if (stored === 'image' && block?.image) {
    return 'image'
  }

  if (stored === 'icon' && block?.icon) {
    return 'icon'
  }

  if (stored === 'collage' || stored) {
    return 'collage'
  }

  if (block?.image) {
    return 'image'
  }

  return block?.icon ? 'icon' : 'collage'
}

/** A folder with no picture and no picked glyph wears its MEMBERS on its face:
 *  up to four profile pictures, so the icon answers "who is in here" before the
 *  folder is opened (the user, 2026-12-04: "make the icon a small collection of the
 *  profile pictures inside the folder (up to 4 profiles shown)").
 *
 *  Rows, not names: each tile draws the same `Avatar` a profile disc does, so a
 *  picture, a picked colour and the initials chip all keep working. One member
 *  IS the face; two split it; three leave the fourth tile empty rather than
 *  reflowing into an L. An empty folder keeps the folder glyph — a collage of
 *  nothing is not a picture. */
/** The members a folder face draws: the first four, in the folder's own order.
 *  Pure so the ceiling is testable without a render. */
function folderCollageMembers(rows) {
  return (Array.isArray(rows) ? rows : []).slice(0, FOLDER_COLLAGE_MAX)
}

function FolderCollage({ block, size }) {
  const members = folderCollageMembers(block.rows)

  if (!members.length) {
    return null
  }

  const columns = members.length === 1 ? 1 : 2
  const side = members.length === 1 ? size : Math.floor((size - 1) / 2)

  return jsxs('span', {
    'aria-hidden': 'true',
    'data-folder-collage': String(block.id ?? ''),
    'data-folder-collage-count': String(members.length),
    style: {
      borderRadius: AVATAR_RADIUS,
      display: 'grid',
      gap: 1,
      gridTemplateColumns: `repeat(${columns}, ${side}px)`,
      height: size,
      overflow: 'hidden',
      // A collage of pictures is still decoration on a button: the pointer goes
      // through it, so a right-click reaches the folder (and only the folder).
      pointerEvents: 'none',
      placeContent: 'center',
      width: size
    },
    children: members.map((member, index) =>
      jsx(
        'span',
        {
          'data-collage-face': String(index),
          style: {
            borderRadius: members.length === 1 ? AVATAR_RADIUS : 3,
            display: 'block',
            height: side,
            overflow: 'hidden',
            width: side
          },
          children: jsx(Avatar, { row: member, size: side }, 'avatar')
        },
        `collage-${member.name}`
      )
    )
  })
}

function Avatar({ row, size = AVATAR_SIZE }) {
  // A colour the user picked in the editor beats the name-hash chip: the chip
  // has to agree with the editor's own preview, and with the row fill below it.
  const picked = fillOf(row)
  const color = picked || (row.isDefault ? null : profileColor(row.name))
  const asset = useQuery({
    queryKey: [ID, 'avatar', row.name],
    queryFn: () => host.request('profiles.get_asset', { asset: 'avatar', name: row.name }),
    // Only ask for profiles that HAVE one — `has_avatar` exists precisely so
    // rosters skip a probe per paint (methods_profiles.py).
    enabled: row.hasAvatar,
    // Short, NOT Infinity: the avatar is owned by the profile's asset store,
    // which the Bots pane writes too — a cached-forever icon is what made a
    // picture changed in Bots never reach this pane (The reviewer, 2026-10-10: "the
    // changes are synced... it reflects on the other"). Cheap enough: only
    // profiles that HAVE an avatar query at all.
    staleTime: 15000,
    retry: false
  })
  const src = row.hasAvatar ? asset.data?.data : null
  // Inline, not a utility: the app's BotFace sets this radius as a style, so
  // there is no `rounded-[22%]` in the compiled stylesheet to reuse.
  const box = { borderRadius: AVATAR_RADIUS, height: size, width: size }

  if (src) {
    // `display:block` from BotFace — an inline <img> sits on the text baseline
    // and drifts the whole row a few pixels.
    return jsx('img', {
      alt: '',
      className: 'shrink-0 object-cover',
      src,
      style: { ...box, display: 'block' }
    })
  }

  return jsx('span', {
    'aria-hidden': 'true',
    className: 'flex shrink-0 items-center justify-center text-xs font-medium uppercase',
    style: {
      ...box,
      background: color ? profileColorSoft(color, 22) : 'var(--chrome-action-hover)',
      color: color || 'var(--ui-text-quaternary)'
    },
    children: (row.label || row.name || '?').slice(0, 1)
  })
}

/**
 * The groups a row can be filed into, offered as one flat menu (a submenu of
 * section names is more chrome than four groups deserve).
 *
 * `Item` is passed IN because the two menu families are not interchangeable:
 * radix's `createContextScope` provider writes its context into the CALLER's
 * scope array, so a `DropdownMenuItem` rendered inside a `ContextMenu` looks
 * up a `Menu` context that was never provided under its own scope and throws
 * `'MenuItem' must be used within 'Menu'` — the pane's right-click crash.
 * The row menu passes `ContextMenuItem`; a dropdown must pass
 * `DropdownMenuItem`. Never mix the families.
 */
function moveItems(row, model, Item) {
  const items = model.sections.map(section =>
    jsx(
      Item,
      { onSelect: () => moveToSection([row.name], section.id), children: section.name },
      `move-${section.id}`
    )
  )

  items.push(
    jsx(
      Item,
      { onSelect: () => moveToSection([row.name], UNASSIGNED), children: 'Unassigned' },
      'move-none'
    )
  )

  return items
}

/** The color picker inside the session menu's Appearance submenu. Its own
 *  component so only an OPEN submenu reads the color map, not every row. */
function ColorPicker({ profile, sessionId, targets }) {
  const colors = useValue($sessionColors)
  // One pick, applied to every session in the selection; the swatch grid then
  // shows nothing selected, because the set no longer has one answer.
  const many = (targets || []).length > 1

  return jsx(ColorSwatches, {
    clearLabel: 'Clear color',
    onChange: color =>
      many
        ? targets.forEach(entry => setSessionColor(entry.profile, entry.session_id, color))
        : setSessionColor(profile, sessionId, color),
    swatches: PROFILE_SWATCHES,
    value: many ? null : colors?.[profile]?.[sessionId] || null
  })
}

/** The group color picker inside the group header's menu. The same grid the
 *  session picker uses — a group color and a session color are one language.
 *  Its own component so only an OPEN menu reads the group store. */
function GroupColorPicker({ groupId, profile }) {
  const groups = useValue($sessionGroups)
  const group = profileSessionGroups(groups, profile).groups.find(entry => entry.id === groupId)

  return jsx(ColorSwatches, {
    clearLabel: 'No color',
    onChange: color => setSessionGroupColor(profile, groupId, color),
    swatches: PROFILE_SWATCHES,
    value: group?.color || null
  })
}

/** The project list inside "Assign to project": the per-profile `projects.db`,
 *  which is the same registry the sidebar's project tree reads. Own component
 *  for the same reason as the picker — and the only place here that asks. */
function ProjectPicker({ profile, sessionId, targets }) {
  const projects = useQuery({
    queryKey: [...PROJECTS_KEY, profile],
    queryFn: async () => {
      const res = await host.request('projects.list', { profile })

      return Array.isArray(res?.projects) ? res.projects : []
    },
    retry: false,
    staleTime: 60000
  })
  const rows = projects.data || []

  if (!rows.length) {
    return jsx('div', {
      className: 'px-2 py-1 text-xs text-(--ui-text-quaternary)',
      children: projects.isPending ? 'Loading projects…' : 'No projects'
    })
  }

  return jsxs('div', {
    className: 'grid min-w-0 grid-cols-1',
    children: rows.map(project =>
      jsx(
        ContextMenuItem,
        {
          onSelect: () => {
            const cwd = projectCwd(project)

            if (!cwd) {
              return undefined
            }

            const many = (targets || []).length > 1

            return many
              ? Promise.all(targets.map(entry => moveSessionToProject(entry.session_id, cwd, entry.profile)))
              : moveSessionToProject(sessionId, cwd, profile)
          },
          children: project.name || project.slug || project.id
        },
        `project-${project.id}`
      )
    )
  })
}

/** One session row — a search match or a line under an expanded profile — with
 *  the full session menu. Every verb rides a gateway RPC (see session verbs). */
/** Boilerplate a gateway preview can start with: an injected continuation
 *  block, an Apropos seed, a reaction envelope, a scheduled-run banner. None of
 *  it is a session's name, and a row labelled with one cannot be found again. */
const PREVIEW_BOILERPLATE = [
  /^\[CONTEXT COMPACTION/i,
  /^\[STILL IN PROGRESS/i,
  /^\[Apropos/i,
  /^\[The user reacted/i,
  /^\[IMPORTANT:/i,
  /^\[OUT-OF-BAND USER MESSAGE/i
]

/** The human part of a preview, or '' when there is none. Pure.
 *
 *  0.12.0: it keeps its own job (injected boilerplate is not a session name) and
 *  then strips the markdown markers, so the SAME policy decides what a title-less
 *  row reads as and what the roster's preview line shows. The 96-char clip in
 *  `sessionLabel` is unchanged — stripping happens under it, not instead of it. */
function humanPreview(preview) {
  const text = String(preview || '')
    .replace(/\s+/g, ' ')
    .trim()

  if (!text) {
    return ''
  }

  return PREVIEW_BOILERPLATE.some(pattern => pattern.test(text)) ? '' : stripMarkdown(text, 0)
}

/** A session's visible name: its title, else the human first line of its
 *  preview, else 'Untitled session' — NEVER a raw id and never an injected
 *  block. Every compaction mints a fresh row whose title the generator writes a
 *  moment later, so a title-less tip is normal for a while; it must still read
 *  as a session the user recognizes (The reviewer, 2026-10-10: "the actual session is
 *  not in any of the rows"). Pure, so the harness pins the three shapes. */
function sessionLabel(session) {
  const title = String(session?.title || '').trim()

  if (title) {
    return title
  }

  const preview = humanPreview(session?.preview)

  return preview ? preview.slice(0, 96) : 'Untitled session'
}

/** One menu row: core's own glyph for the verb, then the label.
 *
 *  The reviewer, 2026-10-13: "add little icons to the options in the pop-up list when
 *  right-clicking on a session". The shape is core's own, verbatim
 *  (`renderActionItem` in `components/ui/actions-menu.tsx`): a Codicon at
 *  `size="0.875rem"`, then the label in a `<span>`.
 *
 *  The names are core's wherever core has the same verb, checked against
 *  `app/chat/sidebar/session-actions-menu.tsx`: Rename is `edit`, Branch
 *  `repo-forked`, Export `cloud-download`, Archive `archive`, Delete `trash`,
 *  Hide `eye-closed`, Mark as unread `mail`, Open/in-new-tab `browser`,
 *  in-new-window `link-external`. A verb core does not have takes a glyph from
 *  the app's wider menu vocabulary — Appearance is `symbol-color`, exactly what
 *  core's own sub-trigger beside it draws; Copy id `copy`; Select `check`;
 *  Session `history`; Apropos `lightbulb`; Assign to project `project`.
 *  `Move to project` is `move`, the one name picked for the verb alone, since
 *  core has no move-a-session row.
 *
 *  Every name is checked against the font the app pins (@vscode/codicons 0.0.45,
 *  see tests/icons.mjs): a glyph the font does not carry renders as NOTHING, and
 *  a blank slot reads as "that option has no icon" rather than as an error.
 *  `git-fork` is the cautionary example — not in the font; `repo-forked` is. */
function menuGlyph(icon, label) {
  return [
    jsx(Codicon, { className: 'shrink-0', name: icon, size: '0.875rem' }, 'icon'),
    jsx('span', { children: label }, 'label')
  ]
}

function SessionRow({
  dropSide,
  dropTarget,
  dragging,
  editing,
  nowMs,
  onRename,
  onRenameCancel,
  onDragStart,
  onHideUpTo,
  onRenameSubmit,
  onCreateAproposGroup,
  onArchiveUpTo,
  onRightClickSelect,
  onSelect,
  onToggleSelect,
  group,
  groups,
  onMoveGroup,
  // Making a group OUT OF THIS SESSION (or out of the ticked set) is a verb of its
  // own, not a side effect of filing into an existing one (the user, 2026-12-03:
  // "I'm not able to create groups for sessions. there is no right-click menu
  // option"). `onCreateGroup` receives the ids the menu acts on.
  onCreateGroup,
  onFileGroup,
  // The tick set, so a menu opened over a selection makes one group of it.
  tickedKeys,
  // Optional: the caller wants to know the row was OPENED (the flat list records
  // the read watermark here). Absent, the row opens exactly as before.
  onOpen,
  profile,
  // The roster ROW of the profile this session belongs to (its picture, its
  // label, its picked colour). Only the flat Perso list has one to hand: the
  // roster already draws it as a header, so it passes nothing and the slot
  // collapses.
  profileRow,
  // The profile's display name, drawn beside the title. "next to" is the point:
  // in a flat cross-profile list the picture answers "who" only once you have
  // learned the faces.
  profileLabel,
  // The profile's VISIBLE session list (the same array the profile menu docks).
  // A click under a profile the app is not on docks this list onto the strip, so
  // the row needs the list, not just its own session.
  profileSessions,
  selected,
  selecting,
  session,
  // How many rows the current selection holds. A menu offered while rows are
  // TICKED must act on the tick set or not be offered at all — so this counts
  // them and the Apropos submenu switches verbs above one.
  tickCount,
  // The RESOLVED tick set (profile · session_id · openId · title). A menu opened
  // over a selection must act on the whole set, and the row cannot resolve other
  // profiles' ticks by itself.
  batchTicks,
  // Is this row inside an Apropos group? The mark on its name depends on it.
  aproposGroup
}) {
  const colors = useValue($sessionColors)
  const storedId = String(session?.id || '')
  const openId = String(session?.resolved_id || storedId)
  // What the Group verbs act on: the ticked set when this row belongs to one,
  // else the row itself. Same rule as filing, so a menu opened over a selection
  // can no more half-create a group than it could half-move one.
  const groupTargets = sessionGroupMoveTargets({ profile, selectedKeys: tickedKeys, sessionId: storedId })
  const title = sessionLabel(session)
  // A menu opened on a TICKED row, mid-selection, must not offer a verb that can
  // only consult that row: `aproposSession` pins ONE parent id, so choosing it
  // with two rows ticked silently dropped the second (The reviewer, 2026-11-02 — the
  // child it made carried a single `[APROPOS-PIN parent=…]` and could not answer
  // a question about both). Above one tick the submenu collapses to the
  // selection verb, which builds a GROUP digest naming every member.
  const ticked = Math.max(0, Number(tickCount) || 0)
  const selectionApropos = Boolean(selecting) && Boolean(selected) && ticked > 1
  // Every verb below rides this: the ticks when this row is one of them, else
  // this row alone. `multi` is what hides the verbs that can only consult ONE
  // transcript (rename, branch, export, "from this session") and what puts the
  // count into the others' labels.
  // The session the app is SHOWING, subscribed here so the ring follows focus
  // without threading a prop through three construct sites. Focus is a STORED id;
  // a row may be drawn under a lineage tip or hold its runtime id, so the
  // comparison goes through every id it answers to.
  const focusedNow = useValue(host.state.focusedStoredSessionId)
  const isFocused = Boolean(focusedNow) && rowIdentities({ ...(session || {}), resolved_id: openId }).has(String(focusedNow))
  const ownEntry = { openId, profile: String(profile || ''), session_id: storedId, title }
  const targets = menuTargets({ batchTicks, entry: ownEntry, selected, selecting, tickCount: ticked })
  const multi = targets.length > 1
  const idsText = targets
    .map(entry => String(entry.session_id || ''))
    .filter(Boolean)
    .join('\n')
  const color = colors?.[profile]?.[storedId] || null
  // Apropos chips: the child points at its parent, the parent counts its
  // children. Read here (a hook) so only a rendered row subscribes.
  const links = useValue($apropos)
  // Pane-local hiding, read in the row so a hidden row draws its own chip and
  // offers the way back without the profile list re-rendering for it.
  const hiddenState = useValue($hiddenSessions)
  const hidden = (hiddenState[String(profile)] || []).includes(storedId)
  // Subscribed because the AGE is derived from it: the sweep fills it moments
  // after the first paint (see $lastActive).
  useValue($lastActive)
  // A search hit from the ARCHIVE: the row is here because the query matched a
  // chat that is not in any live list, so it says where it came from instead of
  // looking like an ordinary recent session.
  const archived = session?.archived === true
  // How many messages of this session matched the needle (body hits only; the
  // backend's raw read is one row per MESSAGE and the pane folds those into one
  // row per session — see mergeBodyHits).
  const matches = Number(session?.matches) > 1 ? Number(session.matches) : 0
  const parentLink = linkForRow(links, profile, session)
  const childCount = childrenOfRow(links, profile, session)
  // Two marks, ONE slot, before the name — where the eye lands:
  //   ◆  this row is a source an Apropos child consults. It is inside an Apropos
  //      group, so dropping an existing session into that box earns it the mark
  //      too (the box is the membership).
  //   ↳  this row IS that child: the curved hook says "derived, not original".
  // The reviewer, 2026-10-10: "put a diamond icon next to all sessions that are being
  // referenced… When creating an Apropos child inside an apropos group, put the
  // curved hook arrow before the name."
  const groupedChild = Boolean(
    parentLink &&
      parentLink.kind === 'group' &&
      group &&
      String(parentLink.groupId) === String(group)
  )
  const mark = groupedChild ? '↳' : aproposGroup ? '◆' : ''
  // Which channel this conversation arrived on ('' = the app's own surfaces).
  const channel = channelLabel(session?.source)
  const age = ageLabel(sessionActivityMs(session), nowMs)
  // The last line of the conversation, cleaned by the same helper the roster's
  // preview line uses (it rejects injected/system boilerplate, so a compaction
  // banner can never become the thing the user reads under a title).
  const preview = humanPreview(session?.preview)
  // The delete confirm is LOCAL to the row: it is one row's question, asked
  // where the user just clicked. The pane has no modal (and the SDK hands out no
  // dialog), so an inline strip is the whole confirmation.
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // A refusal is the one thing the row must show: "it will not delete" is not
  // actionable, the gateway's own sentence is.
  const [deleteError, setDeleteError] = useState('')

  // Inline rename, the same field the group heading uses (NameField commits on
  // Enter, cancels on blur/Escape). After the hooks, so the order is stable.
  if (editing) {
    return jsx(NameField, {
      initial: title,
      label: 'Session name',
      onCancel: onRenameCancel,
      onSubmit: onRenameSubmit
    })
  }

  // Deleting cannot be undone (core drops the row AND its transcripts), so it
  // asks in the row itself. Two buttons, no dialog: the same reason the pane
  // renames in place.
  if (confirmDelete) {
    const runDelete = async () => {
      setDeleting(true)
      setDeleteError('')

      let failed = ''

      try {
        // `openId` matters: a live session may be registered under its runtime
        // id while the stored id is what `session.delete` refuses on. The row
        // knows both (The reviewer, 2026-10-10: "Allow deletion of active session").
        // ONE chain delete per target: a live session may be registered under its
        // runtime id while the stored id is what `session.delete` refuses on, and
        // a compaction can put an ancestor back — the chain walk owns both.
        const { done: removed, failed: refused, firstError: reason } = await runOverSessions(targets, deleteSessionChain)

        if (!removed && refused) {
          const why = String(reason || '').trim()

          if (why) {
            console.error('[personae] delete refused: ' + why)
          }

          failed = refused === 1
            ? `Delete failed${why ? ` — ${why}` : ''}`
            : `${refused} could not be deleted${why ? ` — ${why}` : ''}`
        }
      } catch (error) {
        failed = String(error?.message || error || 'Delete failed')
        //  Log the reason as well as showing it: a batch refusal is otherwise gone
        //  the moment the strip closes, and "delete failed" is not a diagnosis.
        console.error('[personae] delete refused: ' + failed)
        host.notifyError?.(failed)
      }

      setDeleting(false)

      // A refusal keeps the strip open, with the reason in it. Closing it on
      // failure is what made "I cannot seem to delete" impossible to diagnose:
      // the row looked untouched and the cause was gone with the strip.
      if (failed) {
        setDeleteError(failed)

        return
      }

      setConfirmDelete(false)
    }

    return jsxs('div', {
      className:
        'flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-secondary) px-2 py-1.5',
      children: [
        jsx('span', {
          className: 'min-w-0 truncate text-[0.75rem] text-(--ui-text-tertiary)',
          children: multi ? `Delete these ${targets.length} sessions and their transcripts?` : 'Delete this session and its transcripts?'
        }, 'ask'),
        jsxs('div', {
          className: 'flex items-center gap-0.5',
          children: [
            jsx(
              Button,
              { onClick: () => setConfirmDelete(false), size: 'sm', variant: 'ghost', children: 'Cancel' },
              'cancel'
            ),
            jsx(
              Button,
              { disabled: deleting, onClick: runDelete, size: 'sm', variant: 'destructive', children: 'Delete' },
              'delete'
            )
          ]
        }, 'actions'),
        deleteError
          ? jsx('span', {
              className: 'min-w-0 flex-1 truncate text-[0.75rem] text-destructive',
              title: deleteError,
              children: deleteError
            }, 'why')
          : null
      ]
    })
  }

  return jsxs(ContextMenu, {
    children: [
      jsx(ContextMenuTrigger, {
        asChild: true,
        // The grip sits BESIDE the row button, never inside it. The button is a
        // clipping flex row (its title cell truncates), and a trailing child of a
        // clipped row is the first thing to vanish — which is exactly why the
        // group heading's grip was on screen and this row's never was. Same shape
        // as SectionHeading: the wrapper owns [button, grip].
        children: jsxs('div', {
          // The row — not just the button inside it — owns the drop id. While a
          // grip is held the pointer is over the GRIP, which sits beside the
          // button, so a target read from `closest('[data-drop-session]')` alone
          // found nothing here and the drop fell through as null. (elementAt also
          // falls back to the nearest row, for the gutters between rows.)
          'data-drop-session': storedId,
          'data-session-row': '',
          // The harness asserts this marker, and the glow is a RING: an outline or
          // border would shift the row box and every row under it.
          'data-focused': isFocused ? 'true' : undefined,
          'data-item-drag': selecting || !onDragStart ? undefined : 'session',
          className: 'flex min-w-0 items-center',
          // THE SAME GESTURE AS THE RAIL (the user, 2026-12-01: "apply this type of drag
          // and drop to the sessions list"): the rows make way by a margin that
          // transitions, so the list slides instead of snapping. `margin-top` opens the
          // slot when the row is the drop target's "before"; `margin-bottom` when the
          // pointer is below its middle. An insertion BAR was used here before, which
          // is why nothing ever made room — the bar cost no layout at all.
          style: {
            ...(isFocused
              ? {
                  borderRadius: 8,
                  boxShadow:
                    '0 0 0 1.5px var(--ui-accent), 0 0 18px -4px color-mix(in srgb, var(--ui-accent) 70%, transparent)'
                }
              : {}),
            marginBottom: dropTarget && dropSide === 'after' ? SESSION_MAKE_WAY : 0,
            marginTop: dropTarget && dropSide === 'before' ? SESSION_MAKE_WAY : 0,
            transition: 'margin 150ms ease-out'
          },
          // the reviewer’s item-first drag: hold the row and move. In select mode the
          // press is a TICK, so the gesture is off entirely there.
          onPointerDown: event => {
            // A right-click is a context-menu request, so it also SELECTS:
            // pointerdown (button 2) rather than onContextMenu, because Radix's
            // trigger owns that prop on this element and would overwrite ours.
            if (event?.button === 2) {
              onRightClickSelect?.(sessionKey(profile, storedId))
            }

            itemDragStart(
              event,
              // `title` rides along for the GHOST: what is under the pointer has to
              // say which session it is, or a live drag is a blank rectangle.
              { group, id: storedId, kind: 'session', profile, title },
              selecting ? null : onDragStart
            )
          },
          children: [
            jsxs(RowButton, {
          'aria-label': title,
          'data-drop-profile': profile,
          'data-drop-session': storedId,
          'data-selected': selected ? 'true' : undefined,
          'data-session': storedId,
          className: cn(
            'flex min-w-0 flex-1 items-center gap-1.5 rounded-md pl-4 pr-2 text-left text-xs text-(--ui-text-secondary) hover:bg-(--chrome-action-hover)',
            // The row being carried reads as lifted, so the grip the user is
            // holding is visibly attached to something.
            dragging && 'opacity-60'
          ),
          // +25% row height: py-1 is 4px, so 7px. `style`, not a class — 7px has
          // no compiled utility in the app stylesheet, and the class whitelist
          // (tests/classes.mjs) rejects inventing one.
          //
          // The insertion bar is a box-shadow, never a border: a border would
          // change this row's height by 2px the moment the pointer arrived, and
          // every row below would shift — the "whole list moves" the user was
          // describing. `--ui-accent` is the token this pane already uses.
          style: {
            // No insertion bar: the row above (or below) now OPENS A GAP instead.
            boxShadow: undefined,
            // Height, explicitly: the row was ~30px (16px line + 7/7 padding).
            // Two lines at 16 + 15 plus 4/4 puts it at ~39px — the 30% the user
            // asked for, and it is a `style` because 4px of padding has no
            // utility the app compiled for a row this shape.
            paddingBottom: 4,
            paddingTop: 4
          },
          // In select mode the row's whole job flips: it ticks instead of
          // opening. (The menu still opens a session — a right-click is an
          // explicit act, never a mis-tick.)
          //
          // A plain click asks `openSessionInProfile`, NOT `openSession`: under
          // another profile the click has to move the app's profile first and put
          // that profile's list on the strip, or the strip keeps showing the
          // sessions of the profile the user just left (2026-10-13).
          onClick: guardClick(
            selecting
              ? () => onToggleSelect()
              : () => (onOpen ? onOpen() : openSessionInProfile(profile, profileSessions, openId))
          ),
          children: [
            selecting
              ? jsx(
                  Codicon,
                  {
                    className: 'shrink-0 text-(--ui-text-quaternary)',
                    name: selected ? 'check' : 'circle-outline'
                  },
                  'tick'
                )
              : null,
            jsx(SessionStatusDot, { storedSessionId: storedId }),
            // The profile's picture, immediately after the status dot (the user,
            // 2026-11-11: "status dot before the avatar"). Only the flat list
            // passes a roster row; everywhere else this slot is empty and the
            // row's text still starts on the one left edge.
            profileRow
              ? jsx(Avatar, { row: profileRow, size: AVATAR_ROW_SIZE })
              : null,
            // ── the row's text block: TWO lines ─────────────────────────
            // The reviewer, 2026-11-11: "include the last line from the conversation".
            // The card the row imitates is a messenger row — a name and, under
            // it, the last thing that was said. The title keeps the flexible
            // cell so every row's name still starts on one left edge, and the
            // age stays at the end of THAT line, where it has always been.
            jsxs('div', {
              className: 'flex min-w-0 flex-1 flex-col',
              children: [
                jsxs('div', {
                  className: 'flex min-w-0 items-center gap-1.5',
                  children: [
              // A message-body match: the text beside it is the MESSAGE the needle
              // was found in, not the session title, so the glyph says why it is
              // here.
              session?.body
                ? jsx(Codicon, { className: 'shrink-0 text-(--ui-text-quaternary)', name: 'comment-discussion' })
                : null,
              // The Apropos mark, BEFORE the name and OUTSIDE the truncating
              // cell: a mark that scrolls away with a long title is not a mark.
              mark
                ? jsx(
                    'span',
                    {
                      'data-row-mark': groupedChild ? 'child' : 'source',
                      className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                      children: mark
                    },
                    'mark'
                  )
                : null,
              // The name carries the picked color. `style`, not a class: a
              // user-chosen hex has no compiled utility to reuse.
              jsx('span', {
                className: 'min-w-0 flex-1 truncate',
                style: color ? { color } : undefined,
                children: title
              }),
              // ── the chips, in ONE clipping box ──────────────────────────
              // They used to be siblings of the age, all `shrink-0`, all after
              // the name — so when the pane was narrow the row's `overflow-hidden`
              // ate the TAIL, which is the age ("7d", "22", "1w"). The user,
              // 2026-12-10: "the datecreated column should accompany the resize
              // of the width, currently it gets cut off". A wrapper that shrinks
              // and clips puts the loss on the hint chips (profile label,
              // channel, ↩/→, hidden/archived, matches) and leaves the age a
              // sibling with nothing between it and the row's trailing edge.
              jsxs('div', {
                'data-row-chips': '',
                className: 'flex min-w-0 shrink items-center gap-1.5 overflow-hidden',
                children: [
              // WHICH profile this chat belongs to. Shrinkable and truncatable: it
              // is a hint, never the reason a title stops fitting.
              profileLabel
                ? jsx(
                    'span',
                    {
                      'data-row-profile': profile,
                      className:
                        'min-w-0 shrink truncate rounded-sm px-1 text-[0.6875rem] text-(--ui-text-quaternary)',
                      children: profileLabel
                    },
                    'profile-label'
                  )
                : null,
              // The channel chip: a Telegram / WhatsApp / Discord session says so,
              // in the same muted micro-type the profile row's "default" badge
              // uses. No chip for the app's own surfaces (see channelLabel).
              channel
                ? jsx(
                    'span',
                    {
                      className:
                        'shrink-0 rounded-sm px-1 text-[0.6875rem] uppercase text-(--ui-text-quaternary)',
                      children: channel
                    },
                    'channel'
                  )
                : null,
              // The Apropos chip: `↩ parent` on a child, `→ n` on a parent. The
              // same muted micro-type as the channel chip, and the same reason it
              // is a span and not a button — the row's own button owns the click.
              // Inside its own Apropos group the hook already says where this row
              // came from, so the chip would only repeat it.
              parentLink && !groupedChild
                ? jsx(
                    'span',
                    {
                      'data-apropos-parent': parentLink.parent,
                      className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                      children: `↩ ${clip(parentLink.label || parentLink.parent, 24)}`
                    },
                    'apropos-parent'
                  )
                : null,
              childCount
                ? jsx(
                    'span',
                    {
                      'data-apropos-children': String(childCount),
                      className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                      children: `→ ${childCount}`
                    },
                    'apropos-children'
                  )
                : null,
              hidden
                ? jsx(
                    'span',
                    {
                      'data-session-hidden': storedId,
                      className:
                        'shrink-0 rounded-sm px-1 text-[0.6875rem] uppercase text-(--ui-text-quaternary)',
                      children: 'hidden'
                    },
                    'hidden-chip'
                  )
                : null,
              archived
                ? jsx(
                    'span',
                    {
                      'data-session-archived': storedId,
                      className:
                        'shrink-0 rounded-sm px-1 text-[0.6875rem] uppercase text-(--ui-text-quaternary)',
                      children: 'archived'
                    },
                    'archived-chip'
                  )
                : null,
              matches
                ? jsx(
                    'span',
                    {
                      'data-session-matches': String(matches),
                      className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                      children: `${matches} matches`
                    },
                    'matches'
                  )
                : null
                ]
              }, 'chips'),
              age
                ? jsx('span', { className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)', children: age })
                : null
                  ]
                }),
                // The last line of the conversation, clipped to one line. A row
                // with nothing said in it draws none — never an empty band.
                preview
                  ? jsx('div', {
                      'data-session-preview': storedId,
                      className: 'min-w-0 truncate text-[0.6875rem] text-(--ui-text-quaternary)',
                      style: { lineHeight: '15px' },
                      children: preview
                    }, 'preview')
                  : null
              ]
            })
            // Re-ordering sessions is a drag-job too: the row IS the handle (the
            // pointerdown above arms it past a threshold), so the click still
            // opens the session and a list you re-sort by accident is worse than
            // a list that never moves. The reviewer, 2026-10-10: "remove the grip icons
            // from the sessions and the profiles" — the grip was a second left
            // edge in every row and the item-first drag had made it redundant.
          ]
            }),
            // No grip where there is no drag wiring (the drill-down list).
          ]
        })
      }),
      jsx(ContextMenuContent, {
        children: [
          // the reviewer’s ordering, 2026-10-10: ONE NOUN PER SUBMENU, one verb inline,
          // and the two pickers last. Top level reads as a table of contents:
          // Select · Open · Session · Apropos · Group · Appearance · Project.
          jsx(
            ContextMenuItem,
            { onSelect: () => onSelect(), children: menuGlyph('check', 'Select') },
            'select-session'
          ),
          // 2. Open
          jsxs(
            ContextMenuSub,
            {
              children: [
                jsx(ContextMenuSubTrigger, { children: menuGlyph('browser', 'Open') }, 'open-trigger'),
                jsx(
                  ContextMenuSubContent,
                  {
                    children: [
                      jsx(
                        ContextMenuItem,
                        {
                          onSelect: () => targets.forEach(entry => openSession(entry.openId, entry.profile, 'window')),
                          children: menuGlyph(
                            'link-external',
                            multi ? `In new windows (${targets.length})` : 'In new window'
                          )
                        },
                        'open-window'
                      ),
                      jsx(
                        ContextMenuItem,
                        {
                          onSelect: () =>
                            targets.forEach(entry => openSession(entry.openId, entry.profile, 'tab', INTENT_OPEN)),
                          children: menuGlyph('browser', multi ? `In new tabs (${targets.length})` : 'In new tab')
                        },
                        'open-tab'
                      )
                    ]
                  },
                  'open-body'
                )
              ]
            },
            'open-sub'
          ),
          // 3. Session — everything that acts on THIS transcript.
          jsxs(
            ContextMenuSub,
            {
              children: [
                jsx(ContextMenuSubTrigger, { children: menuGlyph('history', 'Session') }, 'session-trigger'),
                jsx(
                  ContextMenuSubContent,
                  {
                    children: [
                      jsx(
                        ContextMenuItem,
                        {
                          onSelect: () =>
                            targets.forEach(entry => markSessionUnreadFinished(entry.session_id, entry.profile)),
                          children: menuGlyph('mail', multi ? `Mark ${targets.length} as unread` : 'Mark as unread')
                        },
                        'unread'
                      ),
                      // PIN — the Sessions tab's own verb, in the section the user
                      // asked for (the user, 2026-12-04: "let's add the function
                      // 'pin', available in the sessions tab, to the plug-in").
                      // Over a selection it pins every target; when they are all
                      // pinned already it unpins them, so one item is one toggle.
                      jsx(
                        ContextMenuItem,
                        {
                          onSelect: () => {
                            const nowPinned = pinnedSet()
                            const every = targets.every(entry => nowPinned.has(String(entry.session_id).toLowerCase()))

                            setPinned(
                              targets.map(entry => entry.session_id),
                              !every
                            )
                          },
                          children: menuGlyph(
                            'pinned',
                            targets.every(entry => pinnedSet().has(String(entry.session_id).toLowerCase()))
                              ? multi
                                ? `Unpin ${targets.length}`
                                : 'Unpin'
                              : multi
                                ? `Pin ${targets.length}`
                                : 'Pin'
                          )
                        },
                        'pin'
                      ),
                      // Renaming and branching consult ONE transcript: offered over
                      // a selection they would silently act on the clicked row.
                      multi
                        ? null
                        : jsx(ContextMenuItem, { onSelect: () => onRename(session, profile), children: menuGlyph('edit', 'Rename…') }, 'rename'),
                      multi
                        ? null
                        : jsx(ContextMenuItem, { onSelect: () => branchSession(storedId, profile), children: menuGlyph('repo-forked', 'Branch') }, 'branch'),
                      // The stored id is the key every other door takes: the
                      // gateway RPCs, the REST API, and `session_search(session_id=…)`.
                      jsx(ContextMenuItem, { onSelect: () => copySessionIds(targets), children: menuGlyph('copy', multi ? `Copy ${targets.length} ids` : 'Copy id') }, 'copy-id'),
                      multi
                        ? null
                        : jsx(
                            ContextMenuItem,
                            { onSelect: () => exportSession(storedId, profile, title), children: menuGlyph('cloud-download', 'Export…') },
                            'export'
                          ),
                      // Hiding is the pane's own view filter, never a core
                      // mutation: the session keeps living in the Sessions tab, so
                      // this is the reversible half of Archive.
                      jsx(
                        ContextMenuItem,
                        {
                          onSelect: () => setHiddenForTargets(targets, !hidden),
                          children: menuGlyph(
                            hidden ? 'eye' : 'eye-closed',
                            hidden
                              ? multi
                                ? `Unhide ${targets.length} in Perso`
                                : 'Unhide in Perso'
                              : multi
                                ? `Hide ${targets.length} from Perso`
                                : 'Hide from Perso'
                          )
                        },
                        'hide-session'
                      ),
                      // The bulk form of Hide, scoped by CREATION time (the user,
                      // 2026-11-11: "hides from the Perso UI the selected session
                      // as well as all the sessions created before that one"). The
                      // pane reads the profile's FULL list before acting, so the
                      // cut is the whole history, not the page on screen.
                      multi
                        ? null
                        : jsx(
                        ContextMenuItem,
                        {
                          onSelect: () => onHideUpTo?.(session, profile),
                          children: menuGlyph('eye-closed', 'Hide all up to this point…')
                        },
                        'hide-upto'
                      ),
                      // An ARCHIVED row gets the way back instead of the verb it
                      // already has: "Archive" on something already archived is a
                      // no-op dressed as an action, and after a bulk cut the user
                      // needs the undo more than a second door in.
                      archived
                        ? jsx(
                            ContextMenuItem,
                            {
                              onSelect: () =>
                                targets.forEach(entry => unarchiveSession(entry.session_id, entry.profile)),
                              children: menuGlyph('unarchive', multi ? `Unarchive ${targets.length}` : 'Unarchive')
                            },
                            'unarchive'
                          )
                        : jsx(
                            ContextMenuItem,
                            {
                              onSelect: () =>
                                multi
                                  ? runOverSessions(targets, archiveSessionEntry)
                                  : archiveSession(storedId, profile),
                              children: menuGlyph('archive', multi ? `Archive ${targets.length}` : 'Archive')
                            },
                            'archive'
                          ),
                      // "Archive all up to this point" (The reviewer, 2026-10-16): this
                      // session marks a CUT — everything in the profile with an
                      // older last activity goes with it. The count is read from
                      // the profile's full list and confirmed before anything
                      // moves (see the pane's openArchiveUpTo): the rows on
                      // screen are a capped page, and a bulk verb that acts on a
                      // different set than it reported is one nobody can trust.
                      // Not offered on an already-archived row: the cut names a
                      // boundary in a LIVE list, and from inside the archive it
                      // would re-archive rows and report a number as work done.
                      archived
                        ? null
                        : multi
                          ? null
                          : jsx(
                            ContextMenuItem,
                            {
                              onSelect: () => onArchiveUpTo?.(session, profile),
                              children: menuGlyph('archive', 'Archive all up to this point…')
                            },
                            'archive-upto'
                          ),
                      // Last, behind a separator, and destructive: it is the one
                      // verb here that cannot be undone, and a slip on a
                      // neighbouring item must not reach it. Core's own
                      // destructive menu language — `variant` reddens the label
                      // AND tints the icon, exactly like the Sessions tab's trash
                      // button (The reviewer, 2026-10-10).
                      jsx(ContextMenuSeparator, {}, 'sep-delete'),
                      jsx(
                        ContextMenuItem,
                        {
                          onSelect: () => setConfirmDelete(true),
                          variant: 'destructive',
                          children: menuGlyph('trash', 'Delete session…')
                        },
                        'delete-session'
                      )
                    ]
                  },
                  'session-body'
                )
              ]
            },
            'session-sub'
          ),
          // 4. Apropos (On that topic) — the topic refresher, at both weights.
          jsxs(
            ContextMenuSub,
            {
              children: [
                jsx(ContextMenuSubTrigger, { children: menuGlyph('lightbulb', 'Apropos (On that topic, beta)') }, 'apropos-trigger'),
                jsx(
                  ContextMenuSubContent,
                  {
                    children: selectionApropos
                      ? [
                          // ONE verb while rows are ticked: the SET is the noun.
                          // The count is in the label so the receipt matches the
                          // digest it seeds, and "From this session" is GONE —
                          // a verb that can only consult one row has no business
                          // in a menu opened over three.
                          jsx(
                            ContextMenuItem,
                            {
                              onSelect: () => onCreateAproposGroup(),
                              children: menuGlyph('comment-discussion', `From these ${ticked} sessions`)
                            },
                            'apropos-selection'
                          )
                        ]
                      : [
                          // 4.1 the classic single-session refresher: a child that
                          // can consult THIS transcript, with no group and no bloat.
                          jsx(
                            ContextMenuItem,
                            { onSelect: () => aproposSession(storedId, profile, title), children: menuGlyph('comment-discussion', 'From this session') },
                            'apropos-session'
                          )
                          // 4.2 used to be "Create group". SUPERSEDED IN PLACE
                          // (2.4.0): the boxes are projects now, so there is no
                          // group for a user to create; a single session is the
                          // 4.1 verb above, and a tick set is the selection verb.
                        ]
                  },
                  'apropos-body'
                )
              ]
            },
            'apropos-sub'
          ),
          // 5. Group — the pane's OWN session groups: create one from this
          // session (or from the ticked set), or file it into one that exists.
          // 2.4.0 had turned this slot into "Move to project" while the desktop's
          // project tree was believed to own the boxes; the tree stopped making
          // groups (2.12.10) and the user went looking for the verb and could not
          // find it (2026-12-03: "there is no right-click menu option"). Naming,
          // creating and deleting a group are the user's, here.
          jsxs(
            ContextMenuSub,
            {
              children: [
                jsx(ContextMenuSubTrigger, { children: menuGlyph('folder', 'Group') }, 'group-trigger'),
                jsx(
                  ContextMenuSubContent,
                  {
                    children: [
                      jsx(
                        ContextMenuItem,
                        {
                          disabled: !onCreateGroup,
                          onSelect: () => onCreateGroup?.(groupTargets),
                          children: menuGlyph('new-folder', 'New session group')
                        },
                        'group-new'
                      ),
                      (groups || []).length ? jsx(ContextMenuSeparator, {}, 'group-sep') : null,
                      ...(groups || []).map(entry =>
                        jsx(
                          ContextMenuItem,
                          {
                            disabled: !onFileGroup,
                            onSelect: () => onFileGroup?.(entry.id, groupTargets),
                            children: [
                              // A tick shows where the session already is, so the
                              // list answers "which one am I in" without opening it.
                              jsx(
                                'span',
                                {
                                  className: 'mr-1.5 inline-block w-3 shrink-0 text-(--ui-accent)',
                                  children: String(entry.id) === String(group || '') ? '\u2713' : ''
                                },
                                'tick'
                              ),
                              jsx('span', { children: entry.name }, 'label')
                            ]
                          },
                          `group-${entry.id}`
                        )
                      ),
                      group
                        ? jsx(
                            ContextMenuItem,
                            {
                              disabled: !onFileGroup,
                              onSelect: () => onFileGroup?.(null, groupTargets),
                              children: menuGlyph('close', 'Remove from group')
                            },
                            'group-none'
                          )
                        : null
                    ]
                  },
                  'group-body'
                )
              ]
            },
            'group-sub'
          ),
          // 6. Appearance — as it was.
          jsxs(
            ContextMenuSub,
            {
              children: [
                jsx(ContextMenuSubTrigger, { children: menuGlyph('symbol-color', 'Appearance') }, 'appearance'),
                jsx(
                  ContextMenuSubContent,
                  { children: jsx(ColorPicker, { profile, sessionId: storedId, targets }) },
                  'appearance-body'
                )
              ]
            },
            'appearance-sub'
          ),
          // 7. Assign to project — as it was.
          jsxs(
            ContextMenuSub,
            {
              children: [
                jsx(ContextMenuSubTrigger, { children: menuGlyph('project', 'Assign to project') }, 'project'),
                jsx(
                  ContextMenuSubContent,
                  { children: jsx(ProjectPicker, { profile, sessionId: storedId, targets }) },
                  'project-body'
                )
              ]
            },
            'project-sub'
          )
        ]
      })
    ]
  })
}

/** One session-group heading inside a profile's expanded list: caret + name +
 *  count, a grip for re-ordering, and a kebab carrying the only two verbs that
 *  act on the group as a noun. It sits beside the session rows rather than
 *  above them the way a profile group does — same arrangement, one level down. */
/** The group's verbs, defined ONCE, rendered into BOTH menus.
 *  The kebab and the header's right-click menu are the same menu reached two
 *  ways; a verb on only one of them is a verb the user cannot find. the user,
 *  2026-10-10: "For groups options in the right-click menu and the three dot
 *  menu should be identical, so color options, delete group, etc. should show up
 *  on both menus".
 *
 *  The SDK ships no `DropdownMenuSub` family, so the colour is a ROW of swatches
 *  in the menu body on both sides rather than a submenu on one of them — same
 *  options, same order, whichever way the menu was opened. */
function sessionGroupMenuEntries({
  apropos,
  canApropos,
  groupCount,
  index,
  onApropos,
  onDelete,
  onMove,
  onRename,
  owned
}) {
  return [
    // Naming a box the plugin made (the user, 2026-12-04). Absent on a project box,
    // whose name belongs to the project.
    ...(owned && onRename ? [{ key: 'rename', label: 'Rename\u2026', onSelect: () => onRename() }] : []),
    // 2.4.0: the box IS a desktop project, so the verbs that created, named or
    // deleted one are gone (the user, 2026-11-30: the groups are "mirrored from
    // the actual desktop, rather than creating different types of groups"). A
    // box empties because its sessions moved; it disappears because the project
    // did. What is ours is the chrome: order, colour, collapse and Apropos.
    //
    // The verb a drag cannot promise: with one box, or with the pointer nowhere
    // near another heading, there is nothing to drop onto — and a drag that
    // finds no target is a gesture that did nothing. Same pair the profile-
    // section headings have.
    { key: 'up', label: 'Move up', disabled: index <= 0, onSelect: () => onMove(-1) },
    {
      key: 'down',
      label: 'Move down',
      disabled: index < 0 || index >= groupCount - 1,
      onSelect: () => onMove(1)
    },
    // The group-level sibling of the session row's Apropos: one child seeded
    // with a digest of every member. On an Apropos group this is "start ANOTHER
    // child" (The reviewer, 2026-10-10: "Right-clicking the header allows the user to
    // create a new child session.").
    // A box the PLUGIN owns (a session group made by "+ → New session group")
    // can be deleted, because it is ours. A PROJECT box cannot: its membership is
    // the desktop's project tree, so there is nothing here to delete — its id is
    // a project id and this entry never appears (the user, 2026-12-01: "add an option
    // to delete a session group").
    ...(owned
      ? [
          {
            key: 'delete',
            label: 'Delete group',
            separatorBefore: true,
            variant: 'destructive',
            onSelect: onDelete
          }
        ]
      : []),
    {
      key: 'apropos',
      // One verb, two names, because it is two different acts to the user: on a
      // plain box this is what MARKS it Apropos (the diamond appears on it and
      // on its members, which join the digest); on one that already is, the same
      // call starts another child. The reviewer, 2026-10-10: "The header options should
      // have 'new child session'."
      label: apropos ? 'New child session (beta)' : 'Apropos this group (beta)',
      disabled: !canApropos,
      onSelect: onApropos,
      separatorBefore: true
    }
  ]
}

/** Render those entries in ONE menu family. `Item` is passed as a family NAME
 *  and not a component because the two families are not interchangeable:
 *  radix's context provider writes into the CALLER's scope, so a
 *  `DropdownMenuItem` inside a `ContextMenu` throws `'MenuItem' must be used
 *  within 'Menu'` (see moveItems). */
function groupMenuNodes(family, entries) {
  const Item = family === 'context' ? ContextMenuItem : DropdownMenuItem
  const Separator = family === 'context' ? ContextMenuSeparator : DropdownMenuSeparator
  const nodes = []

  for (const entry of entries) {
    if (entry.separatorBefore) {
      nodes.push(jsx(Separator, {}, `${entry.key}-sep`))
    }

    nodes.push(
      jsx(
        Item,
        {
          disabled: entry.disabled,
          onSelect: entry.onSelect,
          variant: entry.variant,
          children:
            entry.children ||
            (entry.icon
              ? [jsx(Codicon, { name: entry.icon }, 'icon'), jsx('span', { children: entry.label }, 'label')]
              : entry.label)
        },
        entry.key
      )
    )
  }

  return nodes
}

/** The group's colour, as a row inside its menu. Both menus carry it, and the
 *  same store is written either way (setSessionGroupColor validates the swatch
 *  before it can reach `color-mix()`). */
function GroupColorRow({ groupId, profile }) {
  return jsxs('div', {
    className: 'px-1 pt-1 pb-1.5',
    children: [
      jsx(
        'div',
        {
          className:
            'px-1 pb-1 text-[0.75rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
          children: 'Group color'
        },
        'label'
      ),
      jsx(
        'div',
        { 'data-group-color': groupId, children: jsx(GroupColorPicker, { groupId, profile }, 'picker') },
        'pick'
      )
    ]
  })
}

/** Which session group's name is being edited: `{id, profile}` or null. Window
 *  lifetime, like every other inline editor: a rename field left open across a
 *  reload is noise, not a preference. */
const $renamingGroup = atom(null)

function SessionGroupHeading({
  block,
  dragging,
  dropTarget,
  dropRefused,
  groupCount,
  index,
  onApropos,
  onDelete,
  onDragStart,
  onMove,
  onToggle,
  profile,
  // The roster row of the ONE profile this box holds, when every member is that
  // profile's. The picture then sits on the heading and the member rows drop
  // theirs (The reviewer, 2026-11-11: "put the profile picture to the left of the group
  // name and remove the profile pictures from sessions inside the group").
  profileRow
}) {
  // How many Apropos children this group has started. A hook, so only a
  // rendered heading subscribes (see aproposGroupCount).
  const links = useValue($apropos)
  const aproposCount = aproposGroupCount(links, profile, block.id)
  // The header IS the boxes' handle: left-click collapses it (the button),
  // right-click colors the group. Same wrapper-owns-the-trigger shape as
  // SessionRow, so the grip stays a sibling of the button, not a child of it.
  const entries = sessionGroupMenuEntries({
    apropos: block.apropos === true,
    canApropos: block.sessions.length > 0,
    groupCount,
    index,
    onApropos: () => onApropos(block),
    onDelete: () => onDelete?.(block),
    onMove,
    // Renaming is OURS to offer only on a box this plugin made (`sg-…`); a
    // project box is named by the project, and offering a field that writes
    // nowhere would be a lie (the user, 2026-12-04: "A group has the three dots.
    // Add an option to rename that session group").
    onRename: String(block.id || '').startsWith('sg-') ? () => $renamingGroup.set({ id: String(block.id), profile }) : undefined,
    // `sg-…` is what createSessionGroup mints; a project box carries a project id.
    owned: String(block.id || '').startsWith('sg-')
  })
  const renaming = useValue($renamingGroup)

  // The field REPLACES the heading while it is armed: the name is what is being
  // edited, so it is where the user is looking.
  if (renaming && String(renaming.id) === String(block.id) && String(renaming.profile) === String(profile)) {
    return jsx(
      NameField,
      {
        initial: block.name,
        label: 'Group name',
        onCancel: () => $renamingGroup.set(null),
        onSubmit: name => {
          renameSessionGroup(profile, block.id, name)
          $renamingGroup.set(null)
        },
        submitLabel: 'Rename'
      },
      `rename-group-${block.id}`
    )
  }
  // The header IS the boxes' handle: left-click collapses it (the button),
  // right-click colours the group. Same wrapper-owns-the-trigger shape as
  // SessionRow, so the grip stays a sibling of the button, not a child of it.
  const header = jsxs('div', {
    'data-drop-session-group': block.id,
    // A session hovered over Home says WHY it cannot land there: "Home" is the
    // bucket for sessions with no project, so there is nothing to move TO
    // (brief, 2.4.0). A refused drop must read as refused, not as a gesture
    // that silently did nothing.
    'data-drop-refused': dropRefused && dropTarget ? 'home' : undefined,
    'data-item-drag': onDragStart ? 'sessionGroup' : undefined,
    className: cn(
      'flex min-w-0 items-center rounded-md pl-1 pr-1',
      dropTarget && 'bg-(--ui-row-active-background)',
      dragging && 'opacity-60'
    ),
    style: dropRefused && dropTarget ? { outline: '1px dashed var(--destructive, #e5484d)' } : undefined,
    title: dropRefused && dropTarget ? 'Home holds sessions with no project — pick a real project.' : undefined,
    onPointerDown: event =>
      itemDragStart(event, { group: block.id, kind: 'sessionGroup', profile }, onDragStart),
    children: [
      jsxs(RowButton, {
        'aria-expanded': block.collapsed ? 'false' : 'true',
        className:
          'flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left text-[0.75rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
        onClick: guardClick(() => onToggle(block.id)),
        children: [
          jsx(DisclosureCaret, { open: !block.collapsed }, 'caret'),
          // After the caret, before the name: the caret owns the far left of a
          // box, so the picture can never push the disclosure out of reach.
          profileRow
            ? jsx(
                'span',
                {
                  'data-group-profile': String(profile || ''),
                  // `children:` and not the third argument — that slot is the KEY,
                  // and an element passed there renders an empty span.
                  children: jsx(Avatar, { row: profileRow, size: AVATAR_HEAD_SIZE })
                },
                'group-profile'
              )
            : null,
          // An Apropos group is a NORMAL session group that also carries a
          // generated child, and the diamond is the whole difference on screen.
          // The reviewer, 2026-10-10: "create a new apropos group, just like a normal
          // session group, but with a diamond icon next to the name in the
          // header." A character, not a Codicon: no icon font to gamble on, and
          // it needs no compiled class.
          block.apropos
            ? jsx(
                'span',
                {
                  'aria-label': 'Apropos group',
                  'data-apropos-group': block.id,
                  className: 'shrink-0',
                  children: '◆'
                },
                'diamond'
              )
            : null,
          jsx('span', { className: 'min-w-0 flex-1 truncate', children: block.name }, 'name'),
          // Same muted micro-type as the session row's chips: `→ n` children
          // started from this group.
          aproposCount
            ? jsx(
                'span',
                {
                  'data-apropos-group-children': String(aproposCount),
                  className: 'shrink-0 text-[0.6875rem]',
                  children: `→ ${aproposCount}`
                },
                'apropos-group-children'
              )
            : null,
          jsx('span', { className: 'shrink-0 tabular-nums', children: String(block.sessions.length) }, 'count')
        ]
      }),
      // No grip on a group heading. The header itself is the handle (the
      // pointerdown above arms the drag), and a grip in the heading was both
      // clutter and a second, competing left edge next to the caret. the user,
      // 2026-10-10: "remove the grip icons from the group headers".
      jsxs(DropdownMenu, {
        children: [
          jsx(DropdownMenuTrigger, {
            asChild: true,
            children: jsx(Button, {
              'aria-label': `${block.name} group`,
              className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
              size: 'icon-xs',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'kebab-vertical' })
            })
          }),
          jsx(DropdownMenuContent, {
            align: 'end',
            children: [
              ...groupMenuNodes('dropdown', entries),
              jsx(GroupColorRow, { groupId: block.id, profile }, 'colour')
            ]
          }, 'sg-menu')
        ]
      }, 'sg-kebab')
    ]
  })

  return jsxs(ContextMenu, {
    children: [
      jsx(ContextMenuTrigger, { asChild: true, children: header }, 'trigger'),
      // The same menu, the context-menu way: identical entries, identical
      // colour row (see sessionGroupMenuEntries).
      jsx(
        ContextMenuContent,
        {
          children: [
            ...groupMenuNodes('context', entries),
            jsx(GroupColorRow, { groupId: block.id, profile }, 'colour')
          ]
        },
        'sg-menu'
      )
    ]
  })
}

/** One roster row, shaped like a Bots row. */
// ── Perso: ONE flat list across every profile ───────────────────────────────
// The reviewer, 2026-11-11: "instead of having a conversation with all the profiles, I
// just want a list of sessions, ordered by activity, with the profile pictures
// of the profiles it belongs to next to the title."
//
// The ORDER is the only new decision here. Everything else is the roster's own
// machinery, reused rather than re-written: `withAproposChildren` (a child under
// the parent it was seeded from), `sessionGroupBlocks` (a group box),
// `SessionRow` (the row, its marks and its whole menu).

/** Record that this pane opened a session (see OPENED_KEY). */
function noteOpened(storedId, liveId) {
  const id = String(storedId || '')
  const live = String(liveId || '')

  if (!id) {
    return openedSessions
  }

  // BOTH ids: the slot asks with the live one (see claimsChatEmpty), the pane
  // opens by the stored one.
  const next = { ...openedSessions, [id]: Date.now(), ...(live ? { [live]: Date.now() } : {}) }
  const entries = Object.entries(next)

  if (entries.length > OPENED_MAX) {
    entries.sort((a, b) => Number(a[1]) - Number(b[1]))

    for (const [old] of entries.slice(0, entries.length - OPENED_MAX)) {
      delete next[old]
    }
  }

  openedSessions = next
  $opened.set(next)
  persist(OPENED_KEY, next)

  return next
}

/** Does THIS pane own the empty transcript on screen?
 *
 *  All three facts are required: we opened that session, recently, and it is the
 *  one in front of the user. Anything less and a second pane (or a session
 *  reopened from core) would decorate a chat it did not start — and because the
 *  slot mounts EVERY registration, two claims draw two heroes. */
function claimsChatEmpty({ sessionId, activeId, focusedId, openedAt, now, ttlMs = OPENED_TTL_MS }) {
  // `sessionId` from the slot is the LIVE id (`ChatEmptyProps`: "the live session
  // whose transcript is empty"), while the claim store is keyed by the id the pane
  // opened the session with — the STORED one. Comparing the two directly compares a
  // runtime id to a stored id, which are never equal, so the hero could not draw
  // for any session, ever (The reviewer, 2026-11-11: "the hero doesn't show up").
  const live = String(sessionId || '')

  if (!live) {
    return false
  }

  const active = String(activeId || '')
  const focused = String(focusedId || '')
  const keys = [live]

  // The mapping live → stored is only true for the tile that is actually on
  // screen, and only when the app says WHICH live id that is. An unknown active
  // id must not license borrowing the focused chat's claim for any session (the
  // harness caught exactly that: a stranger drew with the hero's claim).
  if (focused && active && active === live) {
    keys.push(focused)
  }

  return keys.some(key => {
    const at = Number(openedAt?.[key]) || 0

    return at > 0 && Number(now) - at < ttlMs
  })
}

function normalizeSeen(raw) {
  const out = {}

  for (const [id, at] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    const when = Number(at)

    if (id && Number.isFinite(when) && when > 0) {
      out[String(id)] = when
    }
  }

  return out
}

/** He opened this row at `activeMs` (its own last activity). Idempotent, never
 *  moves backwards — an older activity replayed by a poll must not un-read a
 *  row he has already seen. */
function noteSeen(storedId, activeMs) {
  const id = String(storedId || '')
  const at = Number(activeMs) || 0

  const base = $seen.get() || seenSessions

  if (!id || at <= 0) {
    return base
  }

  if ((base[id] || 0) >= at) {
    return base
  }

  const next = { ...base, [id]: at }
  const entries = Object.entries(next)

  if (entries.length > SEEN_MAX) {
    entries.sort((a, b) => Number(a[1]) - Number(b[1]))

    for (const [old] of entries.slice(0, entries.length - SEEN_MAX)) {
      delete next[old]
    }
  }

  seenSessions = next
  $seen.set(next)
  persist(SEEN_KEY, next)

  return next
}

/** When this pane last looked at the fleet. Persisted (throttled) with the roster
 *  poll and read back at load.
 *
 *  It is what makes "finished while the app was closed" still unread: a session's
 *  activity is compared against the last moment anybody was watching, not against
 *  a watermark the pane wrote the instant it first saw the row. A session that ran
 *  while the app was shut has activity NEWER than this stamp, so it is unread the
 *  moment the app comes back (the user, 2026-12-04: "unread should mean when a session
 *  has finished running, but the user hasn't viewed the latest response yet").
 */
const LAST_POLL_KEY = 'personae-last-poll-v1'
let lastPollAt = 0
let lastPollWritten = 0

function notePoll() {
  const now = Date.now()
  const watchingSince = lastPollAt

  lastPollAt = now

  if (now - lastPollWritten >= 20000) {
    lastPollWritten = now
    persist(LAST_POLL_KEY, now)
  }

  return watchingSince
}

/** Record every session the pane has never seen as READ at its CURRENT activity,
 *  in one write.
 *
 *  Without this, "never opened" would mean "unread", and the first draw of a busy
 *  fleet would paint three hundred emerald rows: history is not a backlog. The
 *  watermark is this pane's own (core's `last_read_at` is never written for a
 *  session opened from here), so it seeds itself — work that lands AFTER the
 *  moment the pane first saw the row is what turns it unread, which is exactly
 *  the question "did anything happen while I was not looking".
 *
 *  Never overwrites: an existing entry is either a real open or an earlier seed.
 */
function seedSeen(pairs, watchingSince = lastPollAt) {
  // The ATOM is the source of truth, not the module variable beside it: the two
  // are written together, but a store reset (or the harness) can move one without
  // the other, and a watermark read from the stale copy would quietly stop
  // clearing.
  const next = { ...($seen.get() || seenSessions) }
  const watching = Number(watchingSince) || 0
  let changed = false

  for (const [rawId, rawAt] of pairs || []) {
    const id = String(rawId || '')
    const at = Number(rawAt) || 0

    if (!id || at <= 0 || next[id] != null) {
      continue
    }

    // Seeded at the moment the app was last OPEN, not at the row's activity: work
    // that landed after that moment is unread, work that was already there when
    // the pane went away is not. Nothing has ever watched (first run): seed
    // nothing, so history stays read instead of arriving as three hundred
    // emerald rows.
    const seedAt = watching > 0 ? Math.min(watching, at) : 0

    if (seedAt <= 0) {
      continue
    }

    next[id] = seedAt
    changed = true
  }

  if (!changed) {
    return seenSessions
  }

  const entries = Object.entries(next)

  if (entries.length > SEEN_MAX) {
    entries.sort((a, b) => Number(a[1]) - Number(b[1]))

    for (const [old] of entries.slice(0, entries.length - SEEN_MAX)) {
      delete next[old]
    }
  }

  seenSessions = next
  $seen.set(next)
  persist(SEEN_KEY, next)

  return next
}

/** Which divider a session belongs under.
 *
 *  The reviewer, 2026-11-11: "Unread (which is a session that has finished running, but
 *  the user has not opened the session to read the latest message); Running (all
 *  sessions currently working), Read".
 *
 *  A session WAITING on him (`needs-input`) is not running and is certainly not
 *  read, so it files under Unread — the bucket that means "look at me".
 */
function sessionBucket(state, { activeMs = 0, held = false, pinned = false, seenAt = 0 } = {}) {
  if (state === 'working') {
    return 'running'
  }

  // WAITING ON HIM IS NEVER 'READ', and never filed away from Unread: a session
  // asking a question is the one thing the list exists to surface, so it outranks
  // a pin (the user, 2026-12-06: "if a session is currently running, it cannot be
  // read, it must stay in running or unread").
  if (state === 'needs-input') {
    // Waiting on his answer: not running, and certainly not read.
    return 'unread'
  }

  // A PIN outranks the unread LEDGER (a pinned row he has already read stays in
  // Pinned) but never a live state: running is handled above, and a question is
  // handled just above this.
  if (pinned) {
    return 'pinned'
  }

  // HELD IN UNREAD WHILE HE IS READING IT. Opening a row writes the read
  // watermark, and filing on that watermark moved the row out from under his
  // pointer the instant he clicked it (the user, 2026-12-04: "when the user selects a
  // session inside the 'unread' section, don't remove it from that section yet …
  // otherwise, the moment the user clicks on the session, it disappears from
  // view"). The pane holds the row it just opened until he leaves it — then it
  // files on the watermark like every other row.
  if (held) {
    return 'unread'
  }

  // Nothing live, and core's `unread` is not projected by the door this list is
  // drawn from — so the answer comes from the pane's own watermark, and it is
  // one question: has this row MOVED since he last opened it? Without this
  // branch every idle row was read by definition, which is why no session ever
  // landed under Unread (the user, 2026-12-04: "I don't see sessions landing in the
  // unread state").
  //
  // A row the pane has never recorded is READ, not unread: `seedSeen` records
  // first sight at its current activity, and an unseeded row can only mean the
  // seed has not run yet — lighting it would paint history as a backlog.
  // NOBODY LIVE REACHES THIS LINE: `working` answered first, and `needs-input`
  // answered second, so a session in flight can only be Running or Unread — the
  // one answer the user ruled out is Read (the user, 2026-12-06).
  return seenAt > 0 && activeMs > seenAt ? 'unread' : 'read'
}

/** Which dividers the user has FOLDED, keyed `list:<bucket>` for the flat list
 *  and `group:<groupId>:<bucket>` inside a box. Device-local: a fold is about
 *  this window, like the rail's filter. */
/** The session the user is READING that was in Unread when he opened it. It stays
 *  under Unread until he leaves it — the read watermark is written on open, and
 *  filing on it instantly was teleporting rows out of view mid-click. */
const $unreadHold = atom([])

const $bucketFolds = atom({})
const BUCKET_FOLDS_KEY = 'personae-bucket-folds-v1'

function bucketFoldKey(bucket, inside) {
  return `${inside ? `group:${inside}` : 'list'}:${bucket}`
}

function bucketFolded(folds, bucket, inside) {
  return Boolean((folds || {})[bucketFoldKey(bucket, inside)])
}

function toggleBucketFold(bucket, inside) {
  const key = bucketFoldKey(bucket, inside)
  const next = { ...($bucketFolds.get() || {}) }

  if (next[key]) {
    delete next[key]
  } else {
    next[key] = true
  }

  $bucketFolds.set(next)
  persist(BUCKET_FOLDS_KEY, next)
}

/** The dividers, in the order they are drawn. */
// ── Pins ────────────────────────────────────────────────────────────────────
// `host.sessions.pin` writes the SAME store the app's own ⇧-click writes, so a pin
// set here is a pin in the Sessions sidebar too.
//
// It is WRITE-ONLY by design: the plugin API exposes no read verb for pins, and the
// shell's own persisted preferences are private to the shell — a plugin that read one
// back would be reaching into core state that can change in any update, and a catalog
// review refuses it outright. So the pane keeps its OWN record and never reads the
// shell's store. The cost, stated where the user meets it: a pin made in the Sessions
// tab shows there and not here, while a pin made here shows in both.

/** The pane's OWN pin record. The app's store is written through its atom, and a
 *  window that polls that store re-read it before the write landed — pin, then
 *  unpinned five seconds later (the user, 2026-12-06: "pin doesn't seem to stick to
 *  the session … after a few seconds, it gets unpinned"). What the user pinned
 *  HERE is remembered HERE; the app's store is UNIONED in, so a pin made in the
 *  Sessions tab still shows, and its absence can never erase ours. */
const OWN_PINS_KEY = 'personae-pins-v1'

/** The durable (lineage-root) ids this window has pinned, lowercased — the pane's
 *  own record only (see the boundary note above). */
function readPinnedIds() {
  const pins = new Set

  try {
    const own = JSON.parse(localStorage.getItem(OWN_PINS_KEY) || '[]')

    if (Array.isArray(own)) {
      for (const id of own) {
        if (typeof id === 'string' && id) {
          pins.add(id.toLowerCase())
        }
      }
    }
  } catch {
    // an unreadable record is an empty one
  }

  return [...pins]
}

const $pinnedIds = atom([])

/** The pin ids as a Set, for the bucketing. */
const pinnedSet = () => new Set(($pinnedIds.get() || []).map(String))

/** Pin or unpin `ids` through the app's own verb, and say so locally at once —
 *  the store write is asynchronous, and a section that lags its click reads as a
 *  bug. */
function setPinned(ids, pinned) {
  const next = pinnedSet()

  for (const id of ids || []) {
    const key = String(id || '').toLowerCase()

    if (!key) {
      continue
    }

    if (pinned) {
      next.add(key)
    } else {
      next.delete(key)
    }

    try {
      // The app's own verb, so the sidebar's Pinned section agrees. Best-effort:
      // a host without it, or a store that drops the id, must not undo the click.
      host.sessions?.pin?.(String(id), Boolean(pinned))
    } catch {
      // a host without the verb still gets the pane's own section
    }
  }

  // The pane's record is what its own poll reads back, so the section survives the
  // next five seconds whatever the app's store did with the write.
  try {
    localStorage.setItem(OWN_PINS_KEY, JSON.stringify([...next]))
  } catch {
    // storage full/blocked: the atom still answers this session
  }

  $pinnedIds.set([...next])
}

/** Divider order. PINNED sits under Running — a running session is motion the
 *  user can watch, and pinning it would hide the fact that it is working — and
 *  above Unread/Read, because the point of a pin is to stay at the top of the
 *  list (the user, 2026-12-04: "it creates a new section that sits on top of the
 *  sessions list, below the groups, and below running"). */
const BUCKETS = ['running', 'pinned', 'unread', 'read']
const BUCKET_LABEL_KEY = {
  pinned: 'pinnedSection',
  read: 'readSection',
  running: 'runningSection',
  unread: 'unreadSection'
}
const BUCKET_RANK = { running: 0, pinned: 1, unread: 2, read: 3 }

/** One box's members, split into the SAME three dividers the list uses, in
 *  divider order and by activity inside each (The reviewer, 2026-11-11: "include the
 *  dividers inside the groups").
 *
 *  This is the one place a box's own order is overridden: a box files its
 *  members by hand, but inside it the question is still "what needs my eyes".
 *  A bucket with no members draws nothing.
 */
function bucketSessions(sessions, states, seen, focusedId, pinnedIds, heldIds, order) {
  const pins = pinnedIds instanceof Set ? pinnedIds : new Set(Array.isArray(pinnedIds) ? pinnedIds : [])
  const holds = heldIds instanceof Set ? heldIds : new Set(Array.isArray(heldIds) ? heldIds : [])
  const list = Array.isArray(sessions) ? sessions : []
  const byActivity = (a, b) =>
    sessionActivityMs(b) - sessionActivityMs(a) ||
    String(a?.id || '').localeCompare(String(b?.id || ''))
  const bucketOf = session => {
    const id = String(session?.id || '')
    const activeMs = sessionActivityMs(session)
    const seenAt = id && id === String(focusedId || '') ? activeMs : Number(seen?.[id]) || 0

    return sessionBucket(stateForRow(session, states), {
      activeMs,
      held: holds.has(id),
      pinned: pins.has(id),
      seenAt
    })
  }

  // Inside a BOX the user's own order comes first (`order`), because a drop
  // between two members writes it and an activity sort threw it away on the next
  // draw. Unnamed ids still fall back to activity, then id.
  const saved = (Array.isArray(order) ? order : []).map(String)
  const rank = session => {
    const index = saved.indexOf(String(session?.id || ''))

    return index === -1 ? Number.MAX_SAFE_INTEGER : index
  }

  return BUCKETS.map(bucket => ({
    bucket,
    rows: list
      .filter(session => bucketOf(session) === bucket)
      .sort((a, b) => rank(a) - rank(b) || byActivity(a, b))
  })).filter(group => group.rows.length)
}

/** When a row happened, in ms. `session.list` carries `last_active` in unix
 *  SECONDS — the one unit `secondsToMs` speaks — and a session the gateway could
 *  not date falls back to its start, then to the epoch. A row that sorts last is
 *  a wrong place; an `undefined` inside a comparator is an unstable list. */
function sessionActivityMs(session) {
  return activityMsFor(session, lastActiveById)
}

/** When a row last MOVED, with the sweep's answer as the fallback. `session.list`
 *  sends no `last_active`, so without the map every label and every comparison
 *  below read `started_at` — a list that looks sorted by creation, and an age on
 *  the right that never moves. Pure. */
function activityMsFor(session, lastActive) {
  const own = secondsToMs(session?.last_active)

  if (own !== null) {
    return own
  }

  const known = Number(lastActive?.[String(session?.id || '')])

  return Number.isFinite(known) && known > 0 ? known : (secondsToMs(session?.started_at) ?? 0)
}

/** The map the resolver reads, kept beside the atom it mirrors (the same shape
 *  the hidden/opened stores use). Module scope rather than a prop because
 *  `sessionActivityMs` is called from ordering, bucketing and the read watermark
 *  as well as the label — one answer, four consumers. */
let lastActiveById = {}

/** One profile's contribution to the flat list. Pure, so the harness can pin the
 *  ordering without a DOM.
 *
 *  Two rules shape it:
 *   - a GROUP is ONE item, and the caller pins every box ABOVE the loose rows
 *     (the user: "groups should be at the top"). Inside the list the members ride
 *     together and keep their own order — a box that is not contiguous is not a
 *     box.
 *   - everything ungrouped is strictly by activity (the caller sorts the lot). */
function flatProfileItems({
  groups,
  heldIds,
  hidden,
  links,
  order,
  pinnedIds,
  profile,
  released,
  revealed,
  searching,
  sessions,
  sortMode = 'activity',
  states,
  seen,
  focusedId
}) {
  const pins = pinnedIds instanceof Set ? pinnedIds : new Set(Array.isArray(pinnedIds) ? pinnedIds : [])
  const holds = heldIds instanceof Set ? heldIds : new Set(Array.isArray(heldIds) ? heldIds : [])
  const bucketOf = session => {
    const id = String(session?.id || '')
    const activeMs = sessionActivityMs(session)
    // The session on screen in front of him is being read right now — no write
    // needed, and no window where it is both open and "unread".
    const seenAt = id && id === String(focusedId || '') ? activeMs : Number(seen?.[id]) || 0

    return sessionBucket(stateForRow(session, states), {
      activeMs,
      held: holds.has(id),
      pinned: pins.has(id),
      seenAt
    })
  }
  const list = Array.isArray(sessions) ? sessions : []
  // A child draws under its parent — the roster's own rule, so the two panes
  // cannot disagree about which rows exist or where a derived chat sits.
  const withChildren = withAproposChildren(sortProfileSessions(list, sortMode, order), links, profile)
  const hiddenIds = new Set((Array.isArray(hidden) ? hidden : []).map(String))
  // Hiding is a VIEW (HIDDEN_KEY): a hidden session still answers a search, and
  // it draws there WITH its `hidden` chip and its Unhide verb.
  const visible = revealed ? withChildren : withChildren.filter(session => !hiddenIds.has(String(session?.id)))
  // An ARCHIVED row belongs to the archived section, never to the live list.
  const filed = searching ? visible : visible.filter(session => session?.archived !== true)

  if (searching) {
    // A search is about the needle, not about filing: no boxes, no anchoring.
    return filed.map(session => ({
      at: sessionActivityMs(session),
      bucket: bucketOf(session),
      kind: 'session',
      profile,
      session
    }))
  }

  // The cap is the CALLER's: this list is capped once, globally (FLAT_PAGE), so
  // the per-profile ten the roster uses would silently drop rows that belong in
  // the top fifty.
  const blocks = sessionGroupBlocks(filed, groups, profile, released, Infinity)
  const boxed = blocks.filter(block => block.id)
  const items = []

  for (const block of blocks) {
    if (!block.id) {
      for (const session of block.sessions) {
        items.push({
          at: sessionActivityMs(session),
          bucket: bucketOf(session),
          kind: 'session',
          profile,
          session
        })
      }

      continue
    }

    // ONE item per box, so a page boundary can never split a group: an open box
    // draws every member it has, a collapsed one keeps its place as one line.
    items.push({
      at: Math.max(0, ...block.sessions.map(sessionActivityMs)),
      block,
      groupCount: boxed.length,
      index: boxed.findIndex(candidate => candidate.id === block.id),
      kind: 'group',
      profile
    })
  }

  return items
}

/** The whole list: every profile's items, ONE global order, then "Show more"
 *  pages through it.
 *
 *  GROUP BOXES COME FIRST (The reviewer, 2026-11-11: "groups should be at the top").
 *  A box is a place the user put things; burying it under a busy morning's chat
 *  traffic hides the one part of the list he arranged by hand. Boxes are ordered
 *  among themselves by their newest member (so they do not jump around), and
 *  every ungrouped session follows, strictly by activity.
 *
 *  The tiebreak is TOTAL (profile, then id): two rows at the same second must
 *  not swap places on every poll — a list that reshuffles by itself reads as
 *  activity that never happened, which is the one thing a strict activity order
 *  must never do. */
function flatSessionItems({
  byProfile,
  focusedId,
  groups,
  heldIds,
  hidden,
  links,
  pinnedIds,
  profiles,
  released,
  revealed,
  searching,
  seen,
  states
}) {
  const items = []

  for (const profile of profiles || []) {
    items.push(
      ...flatProfileItems({
        groups,
        heldIds,
        hidden: hidden?.[String(profile)],
        links,
        pinnedIds,
        profile,
        released: released?.[String(profile)],
        revealed: Boolean(revealed),
        searching,
        focusedId,
        sessions: byProfile?.[String(profile)],
        seen,
        states
      })
    )
  }

  const idOf = item => (item.kind === 'group' ? `g:${item.block.id}` : `s:${item.session?.id}`)
  // Groups first — always, whatever the clock says. Then the DIVIDERS
  // (Unread, Running, Read — see sessionBucket), and inside one divider the
  // activity order the pane has always had.
  const rank = item => (item.kind === 'group' ? 0 : 1)
  const bucketRank = item => (item.kind === 'group' ? -1 : BUCKET_RANK[item.bucket] ?? 2)
  // PINNED first, once the boxes are out of the way (the user, 2026-12-03: "show the
  // 'older' sessions after all the pinned and grouped ones"). A pin is a statement
  // about where a row belongs, and it outranks the clock — that is the whole point
  // of pinning one.
  const pinRank = item => (item.kind === 'group' ? -1 : item.session?.pinned ? 0 : 1)

  return items.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      pinRank(a) - pinRank(b) ||
      bucketRank(a) - bucketRank(b) ||
      b.at - a.at ||
      String(a.profile).localeCompare(String(b.profile)) ||
      idOf(a).localeCompare(idOf(b))
  )
}

/** A labelled divider. `inside` is the group it belongs to, if any: a box's
 *  divider is indented to the rows it separates and carries the box's id so the
 *  two kinds are never confused.
 */
function BucketDivider({ bucket, collapsed = false, count, inside, onToggle, t }) {
  return jsxs(
    // The heading IS the handle (the user, 2026-12-03: "make the sections (running,
    // read, etc.) collapsible"): the caret and the label are one press, and the
    // count stays visible so a folded section still says how much is inside.
    'button',
    {
      'aria-expanded': collapsed ? 'false' : 'true',
      'data-divider': bucket,
      // `data-divider-in` must stay ADJACENT to `data-divider`: the two together
      // are how a box's divider is told apart from the list's own.
      'data-divider-in': inside ? String(inside) : undefined,
      'data-divider-collapsed': collapsed ? 'true' : 'false',
      className: inside
        ? 'mt-1 flex w-full min-w-0 items-center gap-1.5 border-t border-(--ui-stroke-secondary) px-1 pt-1.5 pb-0.5 text-left hover:bg-(--chrome-action-hover)'
        : 'mt-1 flex w-full min-w-0 items-center gap-1.5 border-t border-(--ui-stroke-secondary) px-2 pt-2 pb-0.5 text-left hover:bg-(--chrome-action-hover)',
      onClick: () => onToggle?.(bucket, inside || null),
      type: 'button',
      children: [
        jsx(
          'span',
          {
            'aria-hidden': 'true',
            className: 'shrink-0 text-(--ui-text-quaternary)',
            children: jsx(Codicon, { name: collapsed ? 'chevron-right' : 'chevron-down', width: 10 }, 'caret')
          },
          'caret'
        ),
        jsx(
          'span',
          {
            className:
              'shrink-0 text-[0.6875rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
            children: t(BUCKET_LABEL_KEY[bucket])
          },
          'label'
        ),
        jsx(
          'span',
          {
            className: 'shrink-0 text-[0.6875rem] text-(--ui-text-quaternary)',
            children: String(count)
          },
          'count'
        )
      ]
    },
    `divider-${inside || 'list'}-${bucket}`
  )
}

/**
 * One session row of the flat list: the roster's own SessionRow, carrying the two
 * things a cross-profile list cannot infer from the session — the profile's picture
 * and its name.
 *
 * 2.12.1: rows are draggable again. They were made inert on purpose ("a session
 * dragged across profiles would file an id into a group it does not belong to") — a
 * real risk, solved at the DROP instead of by removing the gesture: `commitDrop`
 * refuses a session whose source profile differs from the box's, so a drag across
 * profiles is a no-op while a drag inside one profile works (the user, 2026-12-01:
 * "drag and drop sessions seems to be missing. re-add it.").
 */
function PersoRow({
  aproposGroup,
  byProfile,
  drag,
  dropAt,
  groupId,
  groupState,
  handlers,
  hideProfile,
  nowMs,
  onDragStart,
  profile,
  profileRow,
  session
}) {
  const key = `sess-${profile}-${session?.id}`
  const row = profileRow || { label: profile, name: profile }
  const node = jsx(
    SessionRow,
    {
      aproposGroup: Boolean(aproposGroup),
      editing: Boolean(
        handlers.editingSession &&
          handlers.editingSession.profile === profile &&
          String(handlers.editingSession.id) === String(session?.id)
      ),
      group: groupId || null,
      groups: profileSessionGroups(groupState, profile).groups,
      // The Group menu's creation verb, and its filing verb: both land on the
      // pane's own store, so the row menu and the group box never disagree.
      onCreateGroup: ids => createGroupHere(profile, ids),
      onFileGroup: (groupId, ids) => fileIntoSessionGroup(profile, groupId, ids),
      tickedKeys: handlers.selectedKeys,
      nowMs,
      onArchiveUpTo: handlers.onArchiveUpTo,
      onCreateAproposGroup: () =>
        handlers.onCreateAproposGroup(
          aproposEntriesFor({
            profile,
            selectedKeys: handlers.selectedKeys,
            session,
            sessions: byProfile?.[String(profile)] || []
          })
        ),
      // Opening a row is the act of reading it: record the moment, and tell the
      // app's own unread store (the SDK's documented door for exactly this) so
      // the dot and the divider cannot disagree.
      // The drag rides on the row's own pointerdown (SessionRow arms it); the pane's
      // window listeners own the gesture once it has started.
      drag,
      dropAt,
      onDragStart,
      onOpen: () => handlers.onOpenRow?.(profile, session, byProfile?.[String(profile)]),
      onMoveGroup: payload => handlers.onMoveGroup(profile, payload),
      onHideUpTo: handlers.onHideUpTo,
      onRename: handlers.onRenameSession,
      onRenameCancel: handlers.onRenameCancel,
      onRenameSubmit: name => handlers.onRenameSubmit(profile, session, name),
      onRightClickSelect: handlers.onRightClickSelect,
      onSelect: () => handlers.onSelect(profile, session?.id),
      onToggleSelect: () => handlers.onToggleSelect(sessionKey(profile, session?.id)),
      profile,
      // Inside a single-profile box the heading already said who this is, so the
      // row drops both the picture and the name chip: nothing is lost, and the
      // rows stop repeating a label four times over.
      profileLabel: hideProfile ? '' : row.label || profile,
      profileRow: hideProfile ? null : row,
      profileSessions: byProfile?.[String(profile)] || [],
      selected: (handlers.selectedKeys || []).includes(sessionKey(profile, session?.id)),
      selecting: handlers.selecting,
      session,
      tickCount: (handlers.ticks || []).length,
      // The RESOLVED set, so a menu opened over a selection acts on all of it.
      batchTicks: handlers.ticks || []
    },
    key
  )

  return sessionColorBox(sessionColor(profile, session?.id), node, key)
}

/** The empty transcript, contributed to the chat area: the profile's picture
 *  over its name, the way Bot Mode introduces a bot chat (The reviewer, 2026-11-11:
 *  "when you start a new session in bots, the main screen shows the bot's name
 *  and their profile picture" — "yes, to both Perso and Personae").
 *
 *  Declines everything it does not own: the slot mounts every contribution, and
 *  a hero drawn over someone else's chat is worse than a blank thread. */
function ProfileChatEmpty({ sessionId }) {
  const activeId = useValue(host.state.activeSessionId)
  const focusedId = useValue(host.state.focusedStoredSessionId)
  const focusedProfile = useValue(host.state.focusedSessionProfile)
  // A session created seconds ago may not have a focused profile yet, and the
  // roster row is the face: fall back to the profile being viewed.
  const viewedProfile = useValue(host.state.profile)
  const profile = String(focusedProfile || viewedProfile || '')
  const opened = useValue($opened)
  const roster = useQuery({ queryKey: ROSTER_KEY, queryFn: fetchRoster, staleTime: 5000 })
  const row = (roster.data || []).find(entry => entry.name === String(profile || ''))

  // A KNOWN PROFILE is the whole condition (the user, 2026-12-03: "when opening a new
  // session, the background should have the profile's picture and his name … this
  // used to be a feature but seems to have disappeared"). It disappeared because the
  // claim was also bounded by a TTL: the hero drew for a few seconds after THIS pane
  // opened the chat, then expired and left a blank transcript. The slot itself only
  // mounts for an EMPTY transcript, so there is no other chat to decorate wrongly —
  // and the profile is what the hero is FOR.
  if (!row) {
    return null
  }

  return jsxs('div', {
    'data-personae-empty': '',
    className:
      'pointer-events-none flex w-full min-w-0 flex-col items-center justify-center px-0.5 py-6 text-center text-muted-foreground sm:px-6 lg:px-8',
    children: [
      jsx(
        'div',
        {
          className: 'flex justify-center',
          // The name is the chat's title, so IT sits on the optical centre line
          // and the face hangs above it — the balance Bot Mode's empty state
          // strikes.
          style: { marginBottom: 12 },
          children: jsx('div', {
            className: 'overflow-hidden rounded-full',
            children: jsx(Avatar, { row, size: 64 })
          })
        },
        'face'
      ),
      jsx(Wordmark, { className: 'mb-1', text: row.label || row.name, width: 'calc(80% - 1rem)' }, 'wordmark')
    ]
  })
}

/** How wide one disc in the rail is. Small on purpose: the pane is 280px and
 *  the rail is chrome beside the list, not a second column of it. */
const RAIL_FACE = 29 // 26 + 10% (the user, 2026-12-03: "pictures a bit bigger, like 10%")
/** The rail's width, fixed rather than content-sized (the user, 2026-12-04: "widen
 *  the vertical rail a bit. That should give equal padding for the bubble to the
 *  profiles on both side, and prevent the session list from moving when the
 *  scroll bar appears"). A column that grows when its scrollbar appears steals
 *  width from the list beside it; `scrollbar-gutter: stable` plus this number
 *  means the rail is the same width whether or not it overflows. It is the face
 *  (29) plus room for a bubble's edge either side, and the scrollbar's gutter. */
const RAIL_WIDTH = 72

/** The rail folder's box, for BOTH states. The one rule it encodes: the
 *  horizontal chrome — width, border, padding, margins — is identical open and
 *  closed, so the face cannot move sideways when the bubble appears. Only what
 *  is PAINTED (background, border colour) and the vertical gap change (the user,
 *  2026-12-04: "The test would be what is the location of the folder icon when it
 *  is closed, and what is the position when it is open"). */
function railBubbleStyle({ collapsed, color, gapHalf = 8, lift = false, makeWay = false }) {
  const open = !collapsed

  return {
    background: open && color ? profileColorSoft(color, 22) : undefined,
    border: `1px solid ${open && color ? color : 'transparent'}`,
    borderRadius: 10,
    boxSizing: 'border-box',
    gap: open ? 6 : 0,
    // The vertical chrome is cancelled in BOTH states, so the gap between
    // folders stays the rail's own and the head keeps its row.
    marginTop: makeWay ? gapHalf : -BUBBLE_LIFT,
    padding: '5px 6px 6px',
    transform: lift ? `translateY(-${gapHalf}px)` : undefined,
    transition: 'margin-top 150ms ease-out, transform 150ms ease-out'
  }
}
/** How far an open bubble pulls itself up so its own border and top padding do
 *  not shift the folder head: 1px border + 3px padding. Read from the rail's
 *  geometry, not guessed at the call site. */
const BUBBLE_LIFT = 6

/** How long a disc must be HELD before it becomes draggable. Long enough that a
 *  click-then-nudge never re-orders the rail, short enough that a deliberate
 *  press feels like a drag rather than a wait. */
const HOLD_MS = 320

/** How far a press has to travel before it is a DRAG and not a click. */
const DRAG_ARM_PX = 4

/** The flat list's profile rail: one disc per profile, "All" on top.
 *
 *  A FILTER, not decoration: pressing a disc narrows the list below it to that
 *  profile's sessions, and pressing "All" gives every profile back (the user,
 *  2026-12-01, pointing at the desktop sidebar's own avatar column: "it's
 *  essentially a filter to only display the session from that profile, thus the
 *  'all' on top").
 *
 *  The light under a disc is the SAME aggregate the roster row paints
 *  (`$profileDots` + `ROLLUP_DOT`), never a second opinion: a rail that
 *  disagreed with the row above it would be two answers to one question. A
 *  profile with nothing waiting keeps its neutral dot, so the column reads as a
 *  column rather than as a coincidence of spacing — and the disc for a profile
 *  with no loaded sessions stays, because a filter that hides a profile's
 *  existence is the wrong kind of empty.
 *
 *  Every profile gets a disc even though the pane is 280px wide: twenty-six
 *  pixels of face and one gap is less than the roster spends on a caret. */
/**
 * THE RAIL AS A DISCORD LIST (the user, 2026-12-01: "just like discord, allow the
 * profiles to be grouped and collapsed, and once the group is clicked, they
 * expand to show the profile list of that group").
 *
 * Groups come first, in the SECTIONS' own order (the same store the roster's
 * group boxes read, so a group made in one view is the same group in the other),
 * each followed by its members when it is open — and ONLY when it is open, which
 * is the whole point of collapsing. Every unfiled profile follows, in the rail's
 * saved order.
 *
 * `filed` is `{profile: sectionId}`, already resolved by the caller from the row
 * document first and the local map second (see groupRows for why). Pure.
 */
/** The rail's folder list is built from Bot Mode's meta FIRST, then from the
 *  section store — but a folder's FACE (colour, glyph, picture) only ever lives
 *  in the store, because profiles' `ui_meta` carries a section's id and name and
 *  nothing else. Without this the meta-derived copy wins for every folder the
 *  profiles know about and the rail draws a blank folder while the editor shows
 *  the picture (the user, 2026-12-03: "I'm choosing options in the modal, but
 *  they're not taking effect on the vertical rail"). The store's name is used
 *  only when the meta has none. */
function withSectionFace(sections, stored) {
  const byId = new Map((stored || []).map(section => [String(section.id), section]))

  return (sections || []).map(section => {
    const live = byId.get(String(section.id))

    if (!live) {
      return section
    }

    return { ...live, name: String(section.name || live.name || '') }
  })
}

function railBlocks({ collapsed, filed, order, rows, sections }) {
  const ordered = orderProfiles(rows, order)
  const lists = new Map((sections || []).map(section => [String(section.id), []]))

  for (const row of ordered) {
    const sectionId = String(filed?.[row.name] || '')

    if (lists.has(sectionId)) {
      lists.get(sectionId).push(row)
    }
  }

  const blocks = []

  for (const section of sections || []) {
    const id = String(section.id)

    blocks.push({
      collapsed: (collapsed || []).includes(id),
      count: (lists.get(id) || []).length,
      id,
      kind: 'group',
      name: String(section.name || ''),
      rows: lists.get(id) || [],
      // the folder's FACE travels with the block (see the edit dialog)
      ...(section.color ? { color: String(section.color) } : {}),
      ...(section.face ? { face: String(section.face) } : {}),
      ...(section.icon ? { icon: String(section.icon) } : {}),
      ...(section.image ? { image: String(section.image) } : {})
    })
  }

  for (const row of ordered) {
    if (!lists.has(String(filed?.[row.name] || ''))) {
      blocks.push({ kind: 'profile', row })
    }
  }

  return blocks
}

/** The rail disc's verbs, defined ONCE so the menu can be asserted without
 *  opening it (a ContextMenu renders its content only while open). Mirrors the
 *  roster row's menu, minus the verbs that name a session. */
function railMenuEntries({ onEditProfile, onMove, onNewest, onNewGroup, onNewSession, row }) {
  return [
    { icon: 'add', key: 'rail-new-session', label: 'New session', onSelect: () => onNewSession?.(row.name) },
    // A GROUP here is the same group Bot Mode makes — one store, so the label the
    // rail draws under the folder is the label Bot Mode shows (the user, 2026-12-01:
    // "in the rail group question, it can be the same as the new group from bot
    // mode"). The profile you right-clicked joins it: you aimed at it.
    { icon: 'new-folder', key: 'rail-new-group', label: 'New group', onSelect: () => onNewGroup?.(row) },
    { icon: 'edit', key: 'rail-edit-profile', label: 'Edit profile\u2026', onSelect: () => onEditProfile?.(row) },
    { icon: 'history', key: 'rail-open-newest', label: 'Open newest session', onSelect: () => onNewest?.(row) },
    { key: 'rail-sep', separatorBefore: true },
    { icon: 'arrow-up', key: 'rail-up', label: 'Move up', onSelect: () => onMove?.(row.name, -1) },
    { icon: 'arrow-down', key: 'rail-down', label: 'Move down', onSelect: () => onMove?.(row.name, 1) }
  ]
}

/** The members of a folder POUR OUT of it when it opens (the user, 2026-12-03: "put
 *  a little animation when opening a folder in the vertical rail, slide out the
 *  profiles from inside the folder").
 *
 *  Web Animations, not a CSS keyframe: a plugin ships one file and cannot add a
 *  stylesheet, and this way the stagger is a parameter rather than 20 generated
 *  classes. `both` keeps the first frame painted during the delay, so a member
 *  never flashes at its final position before starting. Motion is dropped whole
 *  when the system asks for less of it. */
function pourOutMembers(container, sectionIds) {
  const nodes = container?.querySelectorAll?.('[data-rail-member]')

  if (!nodes?.length) {
    return
  }

  const quiet = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  const wanted = new Set(sectionIds.map(String))

  for (const node of nodes) {
    if (!wanted.has(String(node.getAttribute('data-rail-member')))) {
      continue
    }

    if (quiet) {
      continue
    }

    const index = Number(node.getAttribute('data-rail-member-index')) || 0

    node.animate?.(
      [
        // A DECK OF CARDS (the user, 2026-12-03: "make it look like it's a deck of
        // cards sliding from inside the folder"). Each member starts where the
        // folder's stack sits — behind the folder's own disc, pivoted off its
        // bottom edge — and fans down into its slot. The pivot is what makes it
        // read as a card being dealt rather than a row fading in: the top edge
        // swings further than the bottom, so the card ROTATES out of the deck.
        {
          opacity: 0,
          transform: 'translateY(-22px) scale(0.8) rotate(-6deg)',
          transformOrigin: '50% 0%'
        },
        // Part-way out, still behind its neighbour, straightening up. The offset
        // sits past the middle so most of the travel is the long, easing part —
        // the card is already moving before it snaps into its slot.
        { opacity: 1, transform: 'translateY(-7px) scale(0.96) rotate(-1deg)', offset: 0.6, transformOrigin: '50% 0%' },
        { opacity: 1, transform: 'none', transformOrigin: '50% 0%' }
      ],
      {
        // Dealt from the folder's mouth downwards; capped so a big folder is a
        // riffle, not a slideshow. Slow, and on a symmetric curve: the user,
        // 2026-12-03: "slow it down a bit, so it's a bit smoother in transition".
        delay: Math.min(index * 48, 340),
        duration: 460,
        easing: 'cubic-bezier(.32, .72, .3, 1)',
        fill: 'both'
      }
    )
  }
}

/** The BUBBLE unrolls out of the folder when it opens (the user, 2026-12-04: "make
 *  the bubble slide out of the folder, or in other words, expand down").
 *
 *  Its height is animated from the folder head's own height to the height it
 *  wants, clipped while it moves, so the members are revealed as the container
 *  grows instead of the layout jumping. There is no delay, so the fill mode can
 *  stay `none`: the last frame IS the natural height, and the element returns to
 *  plain CSS the moment the animation ends. */
function expandBubble(container, sectionIds) {
  const bubbles = container?.querySelectorAll?.('[data-rail-folder-bubble]')

  if (!bubbles?.length) {
    return
  }

  const quiet = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  const wanted = new Set(sectionIds.map(String))

  for (const bubble of bubbles) {
    if (!wanted.has(String(bubble.getAttribute('data-rail-folder-bubble')))) {
      continue
    }

    // Measured BEFORE anything moves: the members are already in the tree at
    // their final size, they are only transparent.
    const head = bubble.querySelector?.('[data-rail-group]')
    const headHeight = head ? Math.round(head.getBoundingClientRect().height) : 0
    const fullHeight = Math.round(bubble.getBoundingClientRect().height)

    if (quiet || !fullHeight || fullHeight <= headHeight) {
      continue
    }

    bubble.animate?.(
      [
        { height: `${headHeight}px`, overflow: 'hidden' },
        { height: `${fullHeight}px`, overflow: 'hidden' }
      ],
      { duration: 380, easing: 'cubic-bezier(.32, .72, .3, 1)', fill: 'none' }
    )
  }
}

/** The FOLD: the same motion as `expandBubble`, run backwards (the user, 2026-12-04:
 *  "when closing, use the opening animation, but in reverse").
 *
 *  A collapse removes the members from the tree on the very next render, so
 *  nothing would be left to animate. The collapse is therefore DEFERRED: the live
 *  node is measured and shrunk while the document is still open, and only then is
 *  `done` called, which is what actually folds the folder. Clicking again during
 *  the motion is the caller's concern (`foldingRef`), not this function's. */
function foldBubble(container, sectionId, done) {
  const bubble = container?.querySelector?.(`[data-rail-folder-bubble="${String(sectionId)}"]`)
  const finish = () => {
    try {
      done?.()
    } catch {
      /* a fold that cannot complete must still fold */
    }
  }

  if (!bubble?.animate) {
    finish()

    return
  }

  const quiet = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  const head = bubble.querySelector?.('[data-rail-group]')
  const headHeight = head ? Math.round(head.getBoundingClientRect().height) : 0
  const fullHeight = Math.round(bubble.getBoundingClientRect().height)

  if (quiet || !fullHeight || fullHeight <= headHeight) {
    finish()

    return
  }

  const members = Array.from(bubble.querySelectorAll?.('[data-rail-member]') || [])
  const count = members.length

  // The cards go back into the deck last-in-first-out, which is the pour read
  // backwards, down to the same resting pose.
  members.forEach(node => {
    const index = Number(node.getAttribute('data-rail-member-index')) || 0

    node.animate?.(
      [
        { opacity: 1, transform: 'none', transformOrigin: '50% 0%' },
        { opacity: 1, transform: 'translateY(-7px) scale(0.96) rotate(-1deg)', offset: 0.4, transformOrigin: '50% 0%' },
        { opacity: 0, transform: 'translateY(-22px) scale(0.8) rotate(-6deg)', transformOrigin: '50% 0%' }
      ],
      {
        delay: Math.min((count - 1 - index) * 36, 240),
        duration: 300,
        easing: 'cubic-bezier(.4, 0, .6, 1)',
        fill: 'both'
      }
    )
  })

  const shrink = bubble.animate(
    [
      { height: `${fullHeight}px`, overflow: 'hidden' },
      { height: `${headHeight}px`, overflow: 'hidden' }
    ],
    { duration: 340, easing: 'cubic-bezier(.4, 0, .6, 1)', fill: 'both' }
  )

  const settle = () => {
    // Drop the fills BEFORE the fold renders: the bubble element survives the
    // collapse (same key), and a lingering animation would pin it at head height.
    try {
      shrink.cancel?.()
    } catch {
      /* already gone */
    }

    for (const node of members) {
      for (const animation of node.getAnimations?.() || []) {
        try {
          animation.cancel?.()
        } catch {
          /* already gone */
        }
      }
    }

    finish()
  }

  if (shrink?.finished?.then) {
    shrink.finished.then(settle, settle)
  } else {
    settle()
  }
}

function ProfileRail({
  blocks,
  dots,
  lights,
  onEditProfile,
  onEditGroup,
  onFileInto,
  onMove,
  onNewGroup,
  onNewest,
  onNewSession,
  onPick,
  onReorder,
  onReorderSection,
  onReorderSectionOnProfile,
  onToggleGroup,
  profiles,
  selected,
  t
}) {
  const isOn = name => (name ? name === selected : !selected)
  // PLAIN press-and-drag (the user, 2026-12-01: "use plain press and drag, no need
  // for a long press"). The previous gesture was wrong twice: it waited for a
  // hold, and it listened for movement ON THE DISC — so it died on the first pixel
  // of every real drag, when the pointer left the 40px circle. The listeners now
  // live on the WINDOW for the life of the gesture; a press that never moves is
  // still a click, and the click is still the filter.
  const [held, setHeld] = useState('')
  const [over, setOver] = useState(null)
  // Where the held disc IS, on screen, while the pointer moves: the ghost is the
  // drag made visible (the user, 2026-12-01: "the profile picture should move in
  // real-time as the mouse is moving when holding the button").
  const [point, setPoint] = useState(null)
  const heldRef = useRef('')
  const overRef = useRef(null)
  const draggedRef = useRef(false)
  const railRef = useRef(null)
  // Which folder is mid-fold: a second click must not queue a second animation.
  const foldingRef = useRef('')
  // Which folders are open, as one string: the effect below fires on the SET, not
  // on a render, so an unrelated redraw never replays the pour.
  const openGroups = (blocks || [])
    .filter(block => block.kind === 'group' && !block.collapsed)
    .map(block => String(block.id))
  const openKey = openGroups.join(',')
  const openBefore = useRef(openKey)
  const firstDraw = useRef(true)

  useEffect(() => {
    const before = new Set(openBefore.current ? openBefore.current.split(',') : [])
    const opened = openGroups.filter(id => !before.has(id))

    openBefore.current = openKey

    // The first draw is the app loading, not a fold the user made.
    if (firstDraw.current) {
      firstDraw.current = false

      return
    }

    if (opened.length) {
      // The container first, then the cards: the bubble unrolls and the profiles
      // pour into the space it is making.
      expandBubble(railRef.current, opened)
      pourOutMembers(railRef.current, opened)
    }
  }, [openKey])

  const endDrag = () => {
    heldRef.current = ''
    overRef.current = null
    setHeld('')
    setOver(null)
  }

  //  Drag diagnostics, throttled and temporary: the rail's slide stopped appearing on
  //  1.0 while the ghost and the fade still worked (the user, 2026-12-13), and the only
  //  way to tell "no target" from "no gap" is to look at what the drag actually saw.
  //  Twenty-five lines per app run, then silence — removed once the cause is known.
  let railDragTraceLeft = 25
  function railDragTrace(message) {
    if (railDragTraceLeft <= 0) {
      return
    }

    railDragTraceLeft -= 1
    console.error(`[personae][drag] ${message}`)
  }

  function beginRailDrag(event, token) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }

    const startX = event.clientX
    const startY = event.clientY

    const move = ev => {
      if (!heldRef.current) {
        // The arm threshold: below it nothing has happened, so a click stays a click.
        if (Math.abs(ev.clientX - startX) < DRAG_ARM_PX && Math.abs(ev.clientY - startY) < DRAG_ARM_PX) {
          return
        }

        heldRef.current = token
        draggedRef.current = true
        setHeld(token)
        railDragTrace(`armed ${token}`)
      }

      setPoint({ x: ev.clientX, y: ev.clientY })

      const under = document.elementFromPoint?.(ev.clientX, ev.clientY)
      const target = railDragTarget({ clientY: ev.clientY, token, under })

      railDragTrace(
        `at ${Math.round(ev.clientX)},${Math.round(ev.clientY)} under=${under?.tagName || '-'}` +
          `${under?.getAttribute?.('data-rail-item') ? ` item=${under.getAttribute('data-rail-item')}` : ''}` +
          `${under?.getAttribute?.('data-rail-group') ? ` group=${under.getAttribute('data-rail-group')}` : ''}` +
          ` target=${target ? JSON.stringify(target) : 'null'}`
      )

      if (target) {
        overRef.current = target
        setOver(target)
      }
    }

    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)

      setPoint(null)

      const dragged = heldRef.current
      const target = overRef.current
      const kind = railTokenKind(dragged)
      const id = railTokenId(dragged)

      if (!dragged || !target) {
        endDrag()

        return
      }

      if (kind === 'profile' && target.groupId) {
        onFileInto?.(id, target.groupId)
      } else if (kind === 'profile' && target.name) {
        onReorder?.(id, target.name, target.before)
      } else if (kind === 'group' && target.sectionId) {
        onReorderSection?.(id, target.sectionId, target.before)
      } else if (kind === 'group' && target.profileName) {
        onReorderSectionOnProfile?.(id, target.profileName, target.before)
      }

      endDrag()
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const disc = (key, node, rollup, title, row, witness) => {
    const menu = row
      ? jsx(ContextMenuContent, {
          children: railMenuEntries({ onEditProfile, onMove, onNewGroup, onNewest, onNewSession, row }).map(entry =>
            entry.separatorBefore
              ? jsx(ContextMenuSeparator, {}, entry.key)
              : jsx(ContextMenuItem, { onSelect: entry.onSelect, children: menuGlyph(entry.icon, entry.label) }, entry.key)
          )
        })
      : null

    const button = jsx(
      'button',
      {
        'aria-label': title,
        'aria-pressed': isOn(key) ? 'true' : 'false',
        // The long-press surface: only a REAL profile disc can be dragged (`row`),
        // so "All" stays the fixed head of the rail.
        ...(row
          ? {
              'data-rail-drag': held === railToken('profile', row.name) ? 'true' : 'false',
              'data-rail-item': row.name,
              onPointerDown: event => beginRailDrag(event, railToken('profile', row.name))
            }
          : {}),
        'data-profile-filter': key || 'all',
        'data-profile-filter-active': isOn(key) ? 'true' : 'false',
        className: cn(
          'flex shrink-0 flex-col items-center rounded-md px-0.5 py-0.5',
          // NO ring on the selected disc (the user, 2026-12-04: "I meant the accent
          // ring in the vertical rail"). Picking a profile is already said by the
          // list beside it — every row is that profile's — so the rail stays a
          // column of faces and only hovers.
          'hover:bg-(--chrome-action-hover)',
          held === railToken('profile', row?.name) && 'opacity-60',
          // The landing stripe: the same before/after grammar the rows use.
          over?.name === row?.name && 'bg-(--chrome-action-hover)'
        ),
        // The ring is a UTILITY, not an inline shadow: the pane's session rows
        // prove "no inline `box-shadow` anywhere" (tests/run.mjs, the focus
        // glow), and an inline ring here would break that proof for every row.
        // `ring-2 ring-(--ui-accent)` is the pair core itself uses on a picked
        // avatar (hermes-bots/avatar-picker.tsx).
        onClick: () => {
          // A press that became a DRAG is not a click: the long-press has already
          // done its work, and filtering here would hide the rows the user just
          // rearranged.
          if (draggedRef.current) {
            draggedRef.current = false

            return
          }

          onPick(key)
        },
        title,
        type: 'button',
        children: [
          // The dot is ON the picture now, top right (the user, 2026-12-01: "put the
          // status dot on the top right of the profile picture"). It used to sit in
          // its own cell under the face, which cost every disc a baseline of height
          // and read as a separate light. The ring is the app's own pair
          // (`ring-2 ring-(--ui-bg-primary)`), so the dot keeps its edge against a
          // photo without an inline shadow — the pane forbids those.
          jsxs(
            'span',
            {
              className: 'relative flex items-center justify-center',
              style: { borderRadius: AVATAR_RADIUS },
              children: [
                jsx(
                  'span',
                  {
                    className: 'flex items-center justify-center overflow-hidden',
                    style: { borderRadius: AVATAR_RADIUS },
                    children: node
                  },
                  'face'
                ),
                rollupLightNode({
                  className: 'absolute -top-0.5 -right-0.5',
                  key: 'light',
                  paint: witness,
                  rollup,
                  title: railTitle(row?.label || row?.name || '', rollup, t)
                })
              ]
            },
            'face-wrap'
          )
        ]
      },
      `rail-${key || 'all'}`
    )

    // A RIGHT-CLICK menu on the rail, mirroring the roster row's: the user,
    // 2026-12-01: "give right-click menu to the vertical profile list items".
    // "All" is a filter, not a thing, so it keeps none.
    return menu
      ? jsx(ContextMenu, { children: [jsx(ContextMenuTrigger, { asChild: true, children: button }, 'trigger'), menu] }, `rail-menu-${key}`)
      : button
  }

  // Which disc should open a gap? `railDragTarget` answers `{name, before}` where
  // `before` is a BOOLEAN — the pointer is over that disc's top half (insert ahead of
  // it) or its bottom half (insert behind it, i.e. ahead of the NEXT visible disc).
  // Reading `over.before` as a name was the bug that made this invisible.
  // PROFILE DISCS AND FOLDERS are the same kind of thing to a drag: both are
  // slots in one column, so the gap and the lift are computed over the pair
  // (the user, 2026-12-03: the animation must work for both).
  const visibleSlots = railSlots(blocks)

  const gapBeforeName = railGapBefore({ held, order: visibleSlots, over })

  if (held) {
    railDragTrace(`gap=${gapBeforeName || 'null'} over=${over ? JSON.stringify(over) : 'null'} slots=${visibleSlots.length}`)
  }
  // The gap is split across BOTH sides of the pointer (the user, 2026-12-01: "would it
  // be possible to animate the top and bottom unselected profiles"): the disc below
  // takes half as margin, the disc above lifts by the other half. Above cannot move
  // by margin — that would need negative space at the top of the scroll column — so
  // it lifts by transform, which costs no layout.
  const gapHalf = RAIL_MAKE_WAY / 2
  const liftName = gapBeforeName ? visibleSlots[visibleSlots.indexOf(gapBeforeName) - 1] || null : null

  return jsx(
    'div',
    {
      'aria-label': t('profileRail'),
      'data-profile-rail': '',
      ref: railRef,
      // Its OWN scroll: the rail is a column of faces that can outgrow the pane
      // while the session list beside it keeps its own (the user, 2026-12-01: "is it
      // possible to have the vertical profile list scroll independently from the
      // sessions list?"). `min-h-0` is what lets a flex child scroll at all;
      // `overscroll-contain` keeps a flick at its end from yanking the list.
      className:
        'flex min-h-0 shrink-0 flex-col items-center gap-3 overflow-y-auto overscroll-contain px-2 py-2',
      role: 'group',
      style: { scrollbarGutter: 'stable', width: RAIL_WIDTH },
      children: [
        disc(
          '',
          jsx(
            'span',
            {
              'aria-hidden': 'true',
              className: 'flex items-center justify-center text-(--ui-text-secondary)',
              style: {
                borderRadius: AVATAR_RADIUS,
                background: 'var(--chrome-action-hover)',
                height: RAIL_FACE,
                width: RAIL_FACE
              },
              children: jsx(Codicon, { name: 'organization' }, 'glyph')
            },
            'all-face'
          ),
          railAllDot(dots),
          railTitle(t('allProfiles'), railAllDot(dots), t),
          null,
          aggregatePaint(Object.keys(dots || {}), lights)
        ),
        ...(blocks || []).flatMap(block => {
          if (block.kind === 'profile') {
            const { row } = block
            const rollup = dots?.[row.name] || null

            // The rail MAKES WAY while a drag is over it: the disc at the insertion
            // point drops by a gap and draws the bar above itself, so everything below
            // shifts and the landing place is visible before the drop (the user,
            // 2026-12-01: "the other profiles should make way ... to show the user where
            // it's going to be placed").
            const slot = railToken('profile', row.name)
            const makeWay = Boolean(held) && String(gapBeforeName || '') === slot
            const lift = Boolean(held) && String(liftName || '') === slot

            return [
              jsx(
                'div',
                {
                  'aria-hidden': makeWay ? 'true' : undefined,
                  // The gap IS the marker (the user, 2026-12-01: "open up the gap more,
                  // and remove the marker line"). The transition is on the margin, so
                  // every disc below SLIDES into place instead of snapping: one
                  // animated value moves the whole column.
                  className: 'relative w-full shrink-0',
                  // Inline, not a Tailwind utility: an arbitrary property class is not
                  // compiled by the app's stylesheet, so it would animate nothing.
                  style: {
                    marginTop: makeWay ? gapHalf : 0,
                    transform: lift ? `translateY(-${gapHalf}px)` : undefined,
                    transition: 'margin-top 150ms ease-out, transform 150ms ease-out'
                  },
                  children: [
                    disc(
                      row.name,
                      jsx(Avatar, { row, size: RAIL_FACE }, 'avatar'),
                      rollup,
                      railTitle(row.label || row.name, rollup, t),
                      row,
                      aggregatePaint([row.name], lights)
                    )
                  ]
                },
                `slot-${row.name}`
              )
            ]
          }

          // The folder is a SLOT too: it makes way and lifts by the same numbers
          // a disc does, and it is dragged by the same gesture — press it and move.
          const slot = railToken('group', block.id)
          const makeWay = Boolean(held) && String(gapBeforeName || '') === slot
          const lift = Boolean(held) && String(liftName || '') === slot
          const rollup = folderRollup(block.rows, dots)
          // Picture, glyph or the members — ONE choice, with the colour behind it.
          const face = folderFace(block)

          return [
            // A GROUP HEAD: click folds it, and only the head does — a disc's click
            // stays the FILTER (that division is the whole design). Dropping a
            // profiledisc on it files the profile in; dragging the folder itself
            // re-orders the sections (the user, 2026-12-03: "allow the re-sorting of
            // folders").
            // ONE bubble per OPEN folder: the face, its label and the profiles
            // inside it are a single object in the rail (the user, 2026-12-04:
            // "wrap the folder as well in the bubble"). Collapsed folders draw
            // no bubble and no members — folding is what makes it a plain disc.
            jsx(
              'div',
              {
                'data-rail-folder-bubble': block.collapsed ? undefined : String(block.id),
                className: 'flex w-full shrink-0 flex-col items-center',
                // The make-way margin and the drag lift belong to the WHOLE
                // bubble: a folder moves as one object (see railBubbleStyle).
                style: railBubbleStyle({
                  collapsed: block.collapsed,
                  color: block.color,
                  gapHalf,
                  lift,
                  makeWay
                }),
                children: [
                  jsx(
              'div',
              {
                'aria-hidden': makeWay ? 'true' : undefined,
                className: 'relative w-full shrink-0',
                children: jsx(
              'button',
              {
                'aria-expanded': block.collapsed ? 'false' : 'true',
                'aria-label': railTitle(`${block.name} (${block.count})`, rollup, t),
                'data-rail-group': block.id,
                'data-rail-group-collapsed': block.collapsed ? 'true' : 'false',
                'data-rail-drag': held === slot ? 'true' : 'false',
                onPointerDown: event => beginRailDrag(event, slot),
                className: cn(
                  'relative flex shrink-0 flex-col items-center rounded-md px-0.5 py-0.5',
                  'hover:bg-(--chrome-action-hover)',
                  over?.groupId === block.id && 'ring-2 ring-(--ui-accent)',
                  held === slot && 'opacity-60'
                ),
                onClick: () => {
                  // A press that became a drag is not a fold.
                  if (draggedRef.current) {
                    draggedRef.current = false

                    return
                  }

                  // Closing plays the opening backwards, and the fold itself
                  // waits for the motion (the user, 2026-12-04). A second click
                  // while it plays is ignored — the folder is already going.
                  if (!block.collapsed) {
                    if (foldingRef.current) {
                      return
                    }

                    foldingRef.current = String(block.id)
                    foldBubble(railRef.current, block.id, () => {
                      foldingRef.current = ''
                      onToggleGroup?.(block.id)
                    })

                    return
                  }

                  onToggleGroup?.(block.id)
                },
                title: railTitle(`${block.name} (${block.count})`, rollup, t),
                type: 'button',
                // ALWAYS claimed, even without an editor: the browser's own
                // image menu is never the right answer on a folder.
                onContextMenu: event => {
                  event.preventDefault()
                  onEditGroup?.(block)
                },
                children: [
                  jsxs(
                    'span',
                    {
                      className: 'relative flex items-center justify-center',
                      style: { borderRadius: AVATAR_RADIUS },
                      children: [
                        jsx(
                          'span',
                          {
                            'aria-hidden': 'true',
                            className: 'flex items-center justify-center text-(--ui-text-secondary)',
                            style: {
                              borderRadius: AVATAR_RADIUS,
                              // A picture wins, then the picked colour, then the
                              // app's own hover grey. The face is the same square
                              // a profile disc is, so a folder sits in the column.
                              //
                              // The face is FILLED: the stored bytes are already a
                              // square 128px canvas (centre-cropped on the way in,
                              // see readFolderPicture), and `cover` keeps a raw
                              // fallback filled too. The picked colour stays behind
                              // it for the one path that has no canvas at all.
                              // The colour stays behind WHATEVER face is picked —
                              // it is the backdrop a glyph sits on and the thing
                              // that shows through a picture's own transparency.
                              background: block.color || 'var(--chrome-action-hover)',
                              overflow: 'hidden',
                              // The colour is the BACKGROUND, so a glyph on it has to
                              // be legible: white on a picked swatch, and never over
                              // a picture.
                              color: block.color && face !== 'image' ? '#fff' : undefined,
                              height: RAIL_FACE,
                              // A RING around the folder's own square, held off it
                              // by two pixels — the Discord server-icon idiom, so a
                              // folder is visible as a SHAPE in a column of faces
                              // (the user, 2026-12-06: "add a small outline around the
                              // folder icon with a bit more opacity, in order to
                              // show the user, where the folder is").
                              //
                              // OPEN ONLY. Folded, the rail is a column of discs and
                              // a ring there would claim selection on every folder
                              // at once (the user, 2026-12-06: "the folder ring should
                              // only activate when the folder is expanded").
                              outline: block.collapsed
                                ? undefined
                                : `1px solid ${
                                    block.color
                                      ? profileColorSoft(block.color, 65)
                                      : 'color-mix(in oklab, var(--ui-text-tertiary) 45%, transparent)'
                                  }`,
                              outlineOffset: block.collapsed ? undefined : 2,
                              width: RAIL_FACE
                            },
                            children: face === 'image' && block.image
                              ? // An <img> with `object-fit`, not a CSS background:
                                // a background can be re-sized by any rule that
                                // touches the element, and a picture that came back
                                // from the store looks wrong at exactly the moment
                                // the user is checking that it survived
                                // (the user, 2026-12-04: "I just selected the other
                                // icons, then selected the image again and it's
                                // misized").
                                jsx(
                                  'img',
                                  {
                                    alt: '',
                                    // The browser's own menu on an image is
                                    // "Save image as…", and it was winning the
                                    // right-click that opens the Edit folder modal
                                    // (the user, 2026-12-04: "it gives a menu to save
                                    // the image. it should open the modal").
                                    // Swallowing it HERE is what makes the button's
                                    // handler the only answer to a right-click.
                                    draggable: false,
                                    // The face is DECORATION. Every gesture
                                    // belongs to the button behind it, including
                                    // the right-click: an <img> under the pointer
                                    // is what the app answers with its own image
                                    // menu ("Save image as…"), however eagerly the
                                    // button cancels the default.
                                    onContextMenu: event => event.preventDefault(),
                                    onDragStart: event => event.preventDefault(),
                                    src: block.image,
                                    style: {
                                      display: 'block',
                                      height: RAIL_FACE,
                                      // DECORATION, never a target: with the
                                      // pointer passing through it to the button,
                                      // the app has no image under the cursor to
                                      // offer a menu for.
                                      pointerEvents: 'none',
                                      objectFit: 'cover',
                                      width: RAIL_FACE
                                    }
                                  },
                                  'picture'
                                )
                              : face === 'icon' && block.icon
                                ? jsx(Codicon, { name: block.icon }, 'glyph')
                                : block.rows?.length
                                  ? jsx(FolderCollage, { block, size: RAIL_FACE }, 'collage')
                                  : jsx(
                                      Codicon,
                                      { name: block.collapsed ? 'folder' : 'folder-opened' },
                                      'glyph'
                                    )
                          },
                          'face'
                        ),
                        // The folder's own light: the most urgent one inside it.
                        rollupLightNode({
                          className: 'absolute -top-0.5 -right-0.5',
                          key: 'light',
                          label: railTitle(block.name, rollup, t),
                          paint: aggregatePaint(
                            block.rows.map(member => member.name),
                            lights
                          ),
                          rollup,
                          title: railTitle(block.name, rollup, t)
                        })
                      ]
                    },
                    'face'
                  ),
                  // The LABEL lives under the icon, centred — a group in the rail
                  // is a named thing, not a folder with a number (the user,
                  // 2026-12-01: "add a label, which shows underneath the icon,
                  // centered"). The count is still in the tooltip.
                  jsx(
                    'span',
                    {
                      className: 'w-full truncate text-center text-[0.625rem] leading-none text-(--ui-text-quaternary)',
                      children: block.name
                    },
                    'label'
                  )
                ]
              },
              `rail-group-${block.id}`
                )
              },
              `slot-${slot}`
            ),
                  // The members, drawn ONLY while the group is open — collapsing
                  // is exactly "they expand to show the profile list of that
                  // group" — and they sit inside the folder's own bubble, so the
                  // membership is legible in the rail, which is where the user
                  // actually groups profiles.
                  ...(block.collapsed
                    ? []
                    : block.rows.map((row, index) => {
                  const rollup = dots?.[row.name] || null

                  // A wrapper only because the pour needs a node to animate: the
                  // disc keeps its own layout and every drag target stays put.
                  return jsx(
                    'div',
                    {
                      'data-rail-member': String(block.id),
                      'data-rail-member-index': String(index),
                      // A stacking context and ONE hinge: every card pivots on
                      // the folder's mouth, so they fan out of the same point.
                      className: 'relative w-full shrink-0',
                      style: { transformOrigin: '50% 0%' },
                      children: disc(
                        row.name,
                        jsx(Avatar, { row, size: RAIL_FACE }, 'avatar'),
                        rollup,
                        railTitle(row.label || row.name, rollup, t),
                        row,
                        aggregatePaint([row.name], lights)
                      )
                    },
                    `member-${row.name}`
                  )
                      }))
                ]
              },
              `bubble-${slot}`
            )
          ]
        }),
        // The drag made visible: the face follows the pointer. `pointer-events-none`
        // matters — the ghost must never be the thing `elementFromPoint` finds
        // under the cursor, or the drop target would be the ghost itself.
        point && held
          ? jsx(
              'div',
              {
                'aria-hidden': 'true',
                'data-rail-ghost': held,
                className: 'pointer-events-none fixed z-50 opacity-90',
                style: { left: point.x - RAIL_FACE / 2, top: point.y - RAIL_FACE / 2 },
                children: (() => {
                  const id = railTokenId(held)

                  if (railTokenKind(held) === 'group') {
                    return jsx(
                      'span',
                      {
                        className: 'flex items-center justify-center text-(--ui-text-secondary)',
                        style: {
                          borderRadius: AVATAR_RADIUS,
                          background: 'var(--chrome-action-hover)',
                          height: RAIL_FACE,
                          width: RAIL_FACE
                        },
                        children: jsx(Codicon, { name: 'folder', width: 16 }, 'glyph')
                      },
                      'ghost-folder'
                    )
                  }

                  const row = (profiles || []).find(entry => entry.name === id)

                  return row ? jsx(Avatar, { row, size: RAIL_FACE }) : null
                })()
              },
              'ghost'
            )
          : null
      ]
    },
    'profile-rail'
  )
}

/** The pane's body: one activity-ordered list over every profile, its group
 *  boxes anchored where their newest member would have been. */
function PersoList({
  byProfile,
  cap,
  cut,
  cutBar,
  drag,
  dropAt,
  handlers,
  nowMs,
  onDragStart,
  onMore,
  onToggleHidden,
  profileRows,
  revealHidden,
  searching,
  t
}) {
  // Filed, hidden and coloured state is subscribed HERE, once, because this list
  // IS every profile's session list: a menu pick (or a child created in another
  // window) must redraw it without waiting for the 5s poll.
  const groupState = useValue($sessionGroups)
  const releasedState = useValue($released)
  const hiddenState = useValue($hiddenSessions)
  const links = useValue($apropos)
  useValue($sessionColors)
  // The dividers are made of this: one state per session, from the same sweep
  // that paints the dots.
  const states = useValue($sessionStates)
  const folds = useValue($bucketFolds)
  // What he has opened, and what is open RIGHT NOW (the app's own focus): the
  // two facts that turn core's stale `unread` into an honest Read.
  const seen = useValue($seen)
  const focusedId = useValue(host.state.focusedStoredSessionId)
  // HAVING IT ON SCREEN IS READING IT (the user, 2026-12-04: unread means "finished
  // running, but the user hasn't viewed the latest response yet"). Focus is the
  // app's own answer to "viewed": the session open in front of him stops being
  // unread the moment it gets there, and a response that lands afterwards makes it
  // unread again on the next poll.
  // HELD IN UNREAD. Decided on the FRAME THE FOCUS ARRIVES, before the effect
  // below writes the watermark — and keyed on the focus alone, so a poll cannot
  // recompute it against the watermark it just moved (that would teleport the row
  // out of Unread five seconds after the click instead of on the next one).
  useEffect(() => {
    const id = String(focusedId || '')

    if (!id) {
      $unreadHold.set([])

      return
    }

    let activeMs = Number(lastActiveById?.[id] || 0)

    for (const rows of Object.values(byProfile || {})) {
      const row = (rows || []).find(candidate => String(candidate?.id) === id)

      if (row) {
        activeMs = sessionActivityMs(row)
        break
      }
    }

    const seenAt = Number((($seen.get() || seenSessions) || {})[id] || 0)

    // It was in Unread when he clicked it, so it stays there until he leaves.
    $unreadHold.set(activeMs > 0 && seenAt > 0 && activeMs > seenAt ? [id] : [])
  }, [focusedId])
  useEffect(() => {
    const id = String(focusedId || '')

    if (id) {
      noteSeen(id, Date.now())
    }
  }, [focusedId])
  const profiles = Object.keys(byProfile || {}).sort()
  const pins = useValue($pinnedIds)
  const holds = useValue($unreadHold)
  const items = flatSessionItems({
    byProfile,
    focusedId,
    groups: groupState,
    heldIds: holds,
    hidden: hiddenState,
    links,
    pinnedIds: pins,
    profiles,
    released: releasedState,
    revealed: revealHidden,
    searching,
    seen,
    states
  })
  const limit = Math.max(1, Number(cap) || FLAT_PAGE)
  const drawn = items.slice(0, limit)
  const hiddenCount = profiles.reduce(
    (total, name) => total + (hiddenState?.[String(name)] || []).length,
    0
  )
  const fill = name => fillOf(profileRows?.[name] || { name })
  // "Archive all up to this point" asks UNDER the row it was opened on, never at
  // the top of the pane. The roster placed the bar in ProfileRow; this list owns
  // its own rows, so it anchors here — and keeps a fallback at the top for a cut
  // whose row is no longer drawn (filtered out, hidden, archived since).
  let cutPlaced = false
  const withCut = (profile, session, node) => {
    if (!cut || !isCutAnchor(cut, profile, session)) {
      return node
    }

    cutPlaced = true

    return jsxs(
      'div',
      { className: 'grid min-w-0 grid-cols-1', children: [node, cutBar] },
      `cut-${profile}-${session?.id}`
    )
  }

  return jsxs('div', {
    // The list's own layout contract, with a wider GAP than the roster's: two-line
    // rows at 39px read as a wall without air between them (The reviewer, 2026-11-11:
    // "give some more white space between rows"). `grid-cols-1` is also what
    // stops a nowrap cell from setting the pane's minimum width.
    className: 'grid min-w-0 grid-cols-1 gap-1.5 px-1.5',
    children: [
      drawn.map((item, index) => {
        if (item.kind !== 'group') {
          const prev = drawn[index - 1]
          // A divider opens a bucket: the first loose row of the list, or the
          // first row after a box, or the first row whose state changed. Boxes
          // are above all three (the user: "groups remain above these dividers").
          const opens =
            !prev || prev.kind === 'group' || prev.bucket !== item.bucket
          const count = drawn.filter(entry => entry.kind !== 'group' && entry.bucket === item.bucket).length
          const row = jsx(
            PersoRow,
            {
              byProfile,
              groupId: null,
              groupState,
              handlers,
              nowMs,
              profile: item.profile,
              profileRow: profileRows?.[item.profile],
              session: item.session
            }
          )

          const folded = bucketFolded(folds, item.bucket, null)

          if (!opens) {
            return folded
              ? null
              : jsx('div', { className: 'grid min-w-0 grid-cols-1', children: withCut(item.profile, item.session, row) },
                  `flat-${item.profile}-${item.session?.id}`)
          }

          return jsxs(
            'div',
            {
              className: 'grid min-w-0 grid-cols-1',
              children: [
                jsx(
                  BucketDivider,
                  {
                    bucket: item.bucket,
                    collapsed: folded,
                    count,
                    onToggle: toggleBucketFold,
                    t
                  },
                  `divider-${item.bucket}`
                ),
                folded ? null : withCut(item.profile, item.session, row)
              ]
            },
            `flat-${item.profile}-${item.session?.id}`
          )
        }

        const block = item.block
        // A box's members come from ONE profile: `sessionGroupBlocks` is asked
        // per profile and the group store is keyed by profile, so a box cannot
        // span profiles today. That is why the picture and the name move ONTO
        // the heading — if a box ever holds two profiles' sessions, the rows must
        // get them back (the `spanning` branch below).
        const spanning = false
        const parts = [
          // 2.4.0: a box is a desktop project, so there is no name field and no
          // rename verb — what is ours is the chrome (colour, order, collapse,
          // Apropos). the user, 2026-11-30: the groups are "mirrored from the actual
          // desktop, rather than creating different types of groups".
          jsx(
                SessionGroupHeading,
                {
                  block,
                  // Groups are draggable here (The reviewer, 2026-11-11: "allow the user
                  // to DnD the groups"). The gesture was already built and wired
                  // for the roster — `dropAction` answers `sessionGroupOrder` and
                  // `elementAt` reads both the heading strip and the whole box —
                  // so this only has to hand the heading the drag state and the
                  // arm handler.
                  dragging: drag?.kind === 'sessionGroup' && String(drag.group) === String(block.id),
                  dropTarget:
                    String(dropAt?.sessionGroup || '') === String(block.id) ||
                    String(dropAt?.groupBox || '') === String(block.id),
                  onDragStart,
                  groupCount: item.groupCount,
                  index: item.index,
                  // "Apropos this group" makes it an Apropos group and STOPS —
                  // the flag puts ◆ on its members. On a group that already is
                  // one the same slot seeds a child from its SOURCES.
                  onApropos: () => {
                    if (aproposVerbKind(block.apropos) === 'convert') {
                      markSessionGroupApropos(item.profile, block.id)

                      return null
                    }

                    return aproposGroupSession(
                      item.profile,
                      block.id,
                      block.name,
                      aproposSources({
                        groupId: block.id,
                        links: $apropos.get(),
                        profile: item.profile,
                        sessions: block.sessions
                      })
                    )
                  },
                  onDelete: () => deleteSessionGroup(item.profile, block.id),
                  onMove: delta => handlers.onMoveGroupOrder(item.profile, block.id, delta),
                  onToggle: id => handlers.onToggleGroup(item.profile, id),
                  profile: item.profile,
                  profileRow: spanning ? null : profileRows?.[item.profile]
                },
                `sg-${item.profile}-${block.id}`
              ),
          block.collapsed
            ? null
            : // The same three dividers, inside the box: a grouped session is
              // still unread, running or read, and a box is not a place to lose
              // that.
              bucketSessions(block.sessions, states, seen, focusedId, pins, holds, savedSessionOrder(item.profile)).flatMap(
                group => [
                jsx(
                  BucketDivider,
                  {
                    bucket: group.bucket,
                    collapsed: bucketFolded(folds, group.bucket, block.id),
                    count: group.rows.length,
                    inside: block.id,
                    onToggle: toggleBucketFold,
                    t
                  },
                  `div-${block.id}-${group.bucket}`
                ),
                ...(bucketFolded(folds, group.bucket, block.id) ? [] : group.rows).map(session =>
                  jsx(
                    'div',
                    {
                      // `children:`, NOT the third argument: `jsx(type, props, key)`
                      // takes the KEY there, so an element passed positionally is
                      // coerced into a key and the row renders as an empty div
                      // (every grouped session vanished this way).
                      children: withCut(
                        item.profile,
                        session,
                        jsx(PersoRow, {
                          aproposGroup: block.apropos === true,
                          byProfile,
                          drag,
                          dropAt,
                          groupId: block.id,
                          groupState,
                          handlers,
                          hideProfile: !spanning,
                          nowMs,
                          onDragStart,
                          profile: item.profile,
                          profileRow: profileRows?.[item.profile],
                          session
                        })
                      ),
                      className: 'grid min-w-0 grid-cols-1'
                    },
                    `grow-${item.profile}-${session?.id}`
                  )
                )
              ])
        ].filter(Boolean)

        return jsx(
          'div',
          {
            className: 'grid min-w-0 grid-cols-1',
            children: sessionGroupShell(
              block,
              parts,
              drag?.kind === 'sessionGroup' && String(drag.group) === String(block.id),
              fill(item.profile)
            )
          },
          `box-${item.profile}-${block.id}`
        )
      }),
      // The fallback slot: a cut whose row is not drawn (collapsed box, hidden,
      // filtered, past the page) still surfaces — a bulk verb whose confirmation
      // vanished with its row is one nobody can cancel.
      cut && !cutPlaced ? cutBar : null,
      // A page boundary is a DOOR, never a dead line: the row ranked just past
      // it has to be reachable from here.
      items.length > limit
        ? jsxs('div', {
            className: 'flex min-w-0 items-center gap-2 px-2 py-1.5 pl-4',
            children: [
              jsx(
                'button',
                {
                  'data-show-more': String(items.length - limit),
                  className:
                    'rounded-sm px-1.5 py-1 text-[0.75rem] text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
                  onClick: () => onMore?.(),
                  type: 'button',
                  children: `${t('showMore')} (${items.length - limit})`
                },
                'show-more'
              ),
              jsx('span', {
                className: 'min-w-0 truncate text-[0.6875rem] text-(--ui-text-quaternary)',
                children: `${items.length} ${t('sessionsLabel')}`
              }, 'count')
            ]
          }, 'more-row')
        : null,
      // A hidden row is invisible by definition, so the only way back to one
      // must not depend on finding it: this is the one door.
      hiddenCount
        ? jsx(
            'button',
            {
              'data-hidden-toggle': String(hiddenCount),
              className:
                'min-w-0 self-start px-2 py-1 pl-4 text-left text-[0.75rem] text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
              onClick: () => onToggleHidden?.(),
              type: 'button',
              children: revealHidden
                ? t('hideHiddenRows')
                : t('showHiddenRows', hiddenCount)
            },
            'hidden-toggle'
          )
        : null
    ]
  })
}

/** Every row from ANY profile on the far side of one moment.
 *
 *  "Up to this point" is a MOMENT, not a profile (The reviewer, 2026-11-11: "when we use
 *  the options archive/hide up to this point it refers to all sessions from all
 *  profiles"). Each profile's own list goes through this one predicate, and every
 *  entry keeps the profile it came from: the hide is per session, and an entry
 *  that lost its owner would act on the wrong store.
 *
 *  `field` names the moment — `activity` (last activity) or `started` (when the
 *  conversation began, which is what the hide cut means). `inclusive` takes the
 *  anchor with it.
 */
function cutRowsByMoment(rows, profile, momentMs, { field = 'activity', inclusive = false } = {}) {
  const at = Number(momentMs) || 0

  if (at <= 0) {
    return []
  }

  return (Array.isArray(rows) ? rows : [])
    .filter(row => {
      const when =
        field === 'started'
          ? secondsToMs(row?.started_at) || 0
          : secondsToMs(row?.last_active || row?.started_at) || 0

      if (!when) {
        return false
      }

      return inclusive ? when <= at : when < at
    })
    .map(row => ({ ...row, profile: String(profile), session_id: String(row?.id || '') }))
}


/** Hide a BATCH in one store write. The up-to-this-point verb names dozens of
 *  ids at a time, and a `setSessionHidden` per id would repaint the list (and
 *  write localStorage) once per row. */
function hideSessions(profile, ids) {
  const key = String(profile)
  const next = [...new Set([...hiddenFor(key), ...(ids || []).map(String)])]
  const state = { ...hiddenSessions }

  if (next.length) {
    state[key] = next
  } else {
    delete state[key]
  }

  hiddenSessions = state
  $hiddenSessions.set(state)
  persist(HIDDEN_KEY, state)

  return next.length
}

/** Every profile's archived sessions in one list — the section at the bottom of
 *  the pane.
 *
 *  `session.list` cannot serve the archive at ALL (its param whitelist is
 *  title/limit/include_hidden), so this is the one listing only the pane's own
 *  backend can answer. A build without that route, or a route that threw, comes
 *  back as `null` per profile and the section SAYS which profiles were
 *  unreadable — an empty archive drawn over a reachable one is the lie this
 *  avoids. */
async function loadArchivedRows(names) {
  const results = await Promise.all(
    (names || []).map(async name => [name, await listArchivedSessions(name, 60)])
  )
  const rows = []
  const unreadable = []

  for (const [name, list] of results) {
    if (list === null) {
      unreadable.push(name)

      continue
    }

    for (const session of list) {
      rows.push({ ...session, archived: true, profile: name })
    }
  }

  rows.sort(
    (a, b) =>
      sessionActivityMs(b) - sessionActivityMs(a) || String(a.profile).localeCompare(String(b.profile))
  )

  return { rows, unreadable }
}

function ArchivedSection({ handlers, names, nowMs, onToggle, open, profileRows, t }) {
  const query = useQuery({
    queryKey: [ID, 'archived', names.join('|')],
    queryFn: () => loadArchivedRows(names),
    enabled: Boolean(open) && names.length > 0,
    // Archived sessions move when the user archives something, and this list is
    // only read while the section is open: refetch every time it is opened.
    staleTime: 0,
    retry: false
  })
  const data = query.data || { rows: [], unreadable: [] }
  const rows = Array.isArray(data.rows) ? data.rows : []
  const unreadable = Array.isArray(data.unreadable) ? data.unreadable : []
  const counts = {}

  for (const row of rows) {
    counts[String(row.profile)] = (counts[String(row.profile)] || 0) + 1
  }

  return jsxs('div', {
    'data-archived-section': open ? 'open' : 'closed',
    className: 'mt-1 grid min-w-0 grid-cols-1 border-t border-(--ui-stroke-secondary) pt-1',
    children: [
      jsxs('button', {
        'aria-expanded': open ? 'true' : 'false',
        className:
          'flex min-w-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[0.75rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
        onClick: () => onToggle?.(),
        type: 'button',
        children: [
          jsx(Codicon, { name: open ? 'chevron-down' : 'chevron-right' }, 'caret'),
          // `children:` on its OWN line: the class-token scanner is a regex over
          // `className:` expressions that keeps consuming past parentheses, so a
          // one-line call with an i18n key in it reports the key as a class.
          jsx(
            'span',
            {
              className: 'min-w-0 truncate',
              children: t('archivedSection')
            },
            'label'
          ),
          rows.length
            ? jsx(
                'span',
                { 'data-archived-count': String(rows.length), className: 'shrink-0', children: String(rows.length) },
                'count'
              )
            : null
        ]
      }, 'archived-toggle'),
      open
        ? query.isPending
          ? jsx('div', {
              className: 'px-2 py-1 pl-4 text-[0.75rem] text-(--ui-text-quaternary)',
              children: t('loading')
            }, 'archived-loading')
          : unreadable.length
            ? jsx(
                'div',
                {
                  'data-archived-unreadable': unreadable.join(','),
                  className: 'min-w-0 px-2 py-1 pl-4 text-[0.75rem] text-(--ui-text-quaternary)',
                  children: t('archivedUnreadable', unreadable.length)
                },
                'archived-unreadable'
              )
            : rows.length
              ? rows.map(row =>
                  jsx(
                    'div',
                    {
                      className: 'grid min-w-0 grid-cols-1',
                      children: jsx(PersoRow, {
                        byProfile: { [String(row.profile)]: rows.filter(entry => entry.profile === row.profile) },
                        groupId: null,
                        groupState: $sessionGroups.get(),
                        handlers,
                        nowMs,
                        profile: String(row.profile),
                        profileRow: profileRows?.[String(row.profile)],
                        session: row
                      })
                    },
                    `arch-${row.profile}-${row.id}`
                  )
                )
              : jsx('div', {
                  className: 'px-2 py-1 pl-4 text-[0.75rem] text-(--ui-text-quaternary)',
                  children: t('archivedEmpty')
                }, 'archived-empty')
        : null
    ]
  })
}

function ProfileRow({
  cut,
  cutBar,
  editingSession,
  expanded,
  row,
  sessionOrder,
  hits,
  searching,
  isCurrent,
  nowMs,
  drag,
  dropAt,
  onDragStart,
  onArchiveUpTo,
  onCreateAproposGroup,
  onMoveGroup,
  onToggleGroup,
  onRenameCancel,
  onRenameSession,
  onRenameSubmit,
  loadFailed,
  onEditProfile,
  onOpen,
  onRightClickSelect,
  onSelect,
  onToggle,
  onMoveGroupOrder,
  onToggleSelect,
  onView,
  scope,
  selectedKeys,
  selecting,
  sessions,
  showHidden,
  t,
  onToggleHidden
}) {
  // Session groups are per profile, and this hook is what redraws the list when
  // one is created, renamed, filed into or emptied.
  const groupState = useValue($sessionGroups)
  const groupSlice = profileSessionGroups(groupState, row.name)
  // Sessions just taken out of a group: this row is the list they land in, so
  // it redraws the moment one is released (see noteReleased).
  const releasedState = useValue($released)
  // The sort mode and the Apropos links are subscribed here for the same reason
  // the group state is: this row IS the profile's session list, and a menu pick
  // (or a child created in another window) must redraw it without waiting for
  // the 5s poll.
  useValue($sessionSort)
  // A hand-coloured session row is the one thing that outranks this profile's
  // fill, so the row's own list has to redraw when a colour changes (the row
  // reads it through `sessionColor`, not through a prop).
  useValue($sessionColors)
  const links = useValue($apropos)
  const sortMode = sessionSortMode(row.name)
  const age = ageLabel(row.lastActiveMs, nowMs)
  const subtitle = row.preview || (row.messages ? '' : 'no sessions yet')
  const shown = (hits || []).slice(0, SESSIONS_PER_ROW)
  // The Apropos verbs in this row's menu act on the TICK SET when there is one
  // (the right-click rule has already made the ticked row real). Resolved HERE,
  // once per profile, so the menu's label and the set it acts on cannot disagree
  // — and so this roster passes the ticks to `aproposCreateGroup` exactly like
  // the "View all" drill-down does, instead of one row (The reviewer, 2026-11-02: two
  // sessions ticked, the child it made consulted only the row he right-clicked).
  const tickedHere = selectedSessions([{ name: row.name, sessions }], selectedKeys || [])
  // While a query is live the MATCHES are this row's list, expanded or not.
  // That ordering is the whole fix for "I searched for a keyword and it didn't
  // pop up the session I was expecting" (The reviewer, 2026-10-16): the profile's own
  // recent sessions are the answer to a different question, and they used to
  // win outright — so a profile that happened to be OPEN drew its ten latest
  // sessions and swallowed every hit for it.
  // The list the user dragged into shape wins over recency — but only the
  // profile's own sessions: search hits keep the relevance order they came in.
  const listed =
    searching || !expanded
      ? shown
      : withAproposChildren(
          sortProfileSessions(sessions || [], sortMode, sessionOrder?.[row.name]),
          links,
          row.name
        )
  // Hiding is a VIEW, not a mutation (see HIDDEN_KEY): the pane filters its own
  // list, core's session list is untouched, and the row is one click away from
  // coming back. The reviewer, 2026-10-10: "hiding only hides it from view in the
  // Messenger tab, not from Sessions."
  const hiddenState = useValue($hiddenSessions)
  const hiddenIds = new Set(hiddenState[String(row.name)] || [])
  const hiddenCount = listed.filter(session => hiddenIds.has(String(session?.id))).length
  const revealed = Boolean(showHidden?.[row.name])
  // …but a MATCH is a match: a hidden session that answers the query is drawn
  // WITH its `hidden` chip and its Unhide verb, because "where did that chat
  // go" is one of the things a search is for. Hiding still governs the
  // profile's own list, which is what the footer's counter is about.
  const visible = searching ? listed : revealed ? listed : listed.filter(session => !hiddenIds.has(String(session?.id)))
  const extra = searching || !expanded ? (hits || []).length - shown.length : 0
  // Only the EXPANDED list is grouped: a search-hit list is about the needle,
  // not about filing — and `sessionGroupBlocks` hands back a single anonymous
  // block when there are no groups, which is the flat list it has always been.
  //
  // ARCHIVED MEMBERS ARE NOT DRAWN HERE (The reviewer, 2026-11-03: "once they become
  // archived they will be removed from the group (or at least from showing in
  // the main view)"). The membership is KEPT — it is what puts the row back in
  // its box the moment it is unarchived — and the member is still fetched and
  // still searchable; the roster simply stops drawing it. Gated on the flag,
  // never on the store: filing and archiving stay two independent facts.
  const filed = visible.filter(session => session?.archived !== true)
  const groupBlocks =
    expanded && !searching
      ? sessionGroupBlocks(filed, groupState, row.name, releasedState[String(row.name)] || [])
      : [{ collapsed: false, id: null, name: '', sessions: visible }]
  // "Archive all up to this point" is confirmed UNDER the row it was opened on
  // (The reviewer, 2026-11-03). `cutAnchored` asks whether this profile will actually
  // DRAW that row: a collapsed group or a hidden session draws nothing, and a
  // confirmation that vanished with its row would be a bulk verb the user can
  // no longer cancel — so it falls back to just under this profile's own row.
  const cutHere = Boolean(cut && String(cut.profile ?? '') === String(row.name))
  const drawnSessions = groupBlocks.flatMap(block => (block.collapsed ? [] : block.sessions))
  const cutAnchored = cutHere && drawnSessions.some(session => isCutAnchor(cut, row.name, session))
  // The colour this profile's rows are filled with — his pick in the editor, and
  // NOTHING unless he picked one (see fillOf: "fill is opt-in").
  const fill = fillOf(row)
  // P8b: this row's dot is the AGGREGATE of the profile's sessions, written by
  // the roster poll (see rollupsFromLights). Until one lands — the first render, or a
  // store the poll could not read — there is no rollup at all and core's own
  // `SessionStatusDot` draws, which is exactly what this slot did before.
  const dots = useValue($profileDots)
  const lights = useValue($profileLights)
  const rollup = dots?.[row.name] || null
  // What this row's light should BE — and which session to ask core about (see
  // aggregatePaint). Nothing here picks a colour.
  const paint = aggregatePaint([row.name], lights)
  // The pane paints its OWN dot whenever it has a rollup for this profile — an
  // IDLE rollup included, as the neutral dot. Handing the cell back to core's
  // per-session dot on idle would put blue on the row for a merely running
  // session, which is the one thing the profile dot must not do. Core's dot is
  // only the placeholder for a profile the poll has not reached yet (the first
  // render, or a store it could not read).
  const dot = rollup && rollup.state !== 'idle' ? rollup : null
  const dotLabel = rollup ? t(DOT_TITLE_KEY[rollup.state]) : ''
  // The breakdown only earns its place when it says more than the colour does:
  // one bucket and the label already said it.
  const dotTitle = dot
    ? dot.count > 1
      ? `${dotLabel} — ${t('dotSummary', dot.counts['needs-input'], dot.counts.working, dot.counts.unread)}`
      : dotLabel
    : dotLabel

  return jsxs('div', {
    'data-drop-profile': row.name,
    'data-drop-scope': scope,
    'data-profile': row.name,
    children: [
      jsxs(ContextMenu, {
        children: [
          jsx(ContextMenuTrigger, {
            asChild: true,
            // Same shape as the group heading, and now the session row: the grip
            // is the wrapper's second child, NOT a child of the row button. As the
            // button's trailing child it was clipped away by the button's own
            // `overflow-hidden` and never reached the screen.
            children: jsxs('div', {
              'data-item-drag': 'profile',
              'data-profile-row': '',
              // The fill starts on the profile's OWN row and runs on through the
              // flat list under it (see sessionGroupShell) — one colour per
              // profile, readable at a glance. The row buttons keep their hover
              // and active washes on top: the tint is on the box, never on a row.
              className: cn('flex min-w-0 items-center rounded-md'),
              style: fill ? { background: profileColorSoft(fill, 22) } : undefined,
              // Same item-first gesture as the session row: hold the profile and
              // move to re-file or re-order it. A press that does not move is
              // still the disclosure click.
              onPointerDown: event =>
                itemDragStart(
                  event,
                  { kind: 'profile', name: row.name, section: scope },
                  onDragStart
                ),
              children: [
                jsxs(RowButton, {
              'aria-expanded': expanded ? 'true' : 'false',
              'aria-label': subtitle || row.label,
              className: cn(
                'flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden rounded-md px-2 py-2.5 text-left transition-colors',
                'hover:bg-(--chrome-action-hover)',
                // `--ui-row-active-background` is what the Bots rail paints its
                // active row with — the current profile IS the active row. The
                // same wash marks the row a drag would land on.
                isCurrent && 'bg-(--ui-row-active-background)',
                dropAt?.profile === row.name && 'bg-(--ui-row-active-background)',
                drag?.kind === 'profile' && drag.name === row.name && 'opacity-60'
              ),
              // Same insertion bar as a session row: the wash says WHERE, the bar
              // says on which SIDE of it the block will land.
              style: {
                boxShadow:
                  drag?.kind === 'profile' && dropAt?.profile === row.name
                    ? `inset 0 ${dropAt?.profileSide === 'before' ? '' : '-'}2px 0 0 var(--ui-accent)`
                    : undefined
              },
              // A LEFT click IS the disclosure: expand into the recent sessions,
              // collapse again on the next click. Opening is the row menu's job
              // (`Open newest session`), so a click can never mint tabs the user
              // did not ask for — and clicking an expanded row folds it, which is
              // what the caret has always looked like it would do.
              onClick: guardClick(() => onToggle(row.name)),
              children: [
                // The disclosure caret is the button's FIRST cell, never its
                // last. A clipping box eats its TAIL, which is exactly why this
                // caret used to vanish at narrow widths — it sat after `age`, at
                // the end of the name line, inside the button's overflow-hidden.
                // Leading, it survives any pane width, and a click on the arrow
                // is still a click on the button, which is the collapse the
                // arrow promises. The group headings were always built this way.
                jsx(DisclosureCaret, { open: expanded }, 'caret'),
                // `min-w-0` + the default flex-shrink let the picture be cropped
                // when the row cannot fit its chrome; it gives BEFORE the caret
                // and the grip do.
                jsx('div', { className: 'min-w-0 overflow-hidden', children: jsx(Avatar, { row }) }),
                jsxs('div', {
                  className: 'min-w-0 flex-1',
                  children: [
                    jsxs('div', {
                      className: 'flex items-baseline justify-between gap-2',
                      children: [
                        jsxs('div', {
                          className: 'flex min-w-0 items-center gap-1.5',
                          children: [
                            // The lead cell, exactly where the Bots rail puts
                            // it: first thing on the name line, which is what
                            // holds every name on one left edge.
                            //
                            // The aggregate dot when the profile has one (P8b),
                            // core's own per-session dot otherwise. Both are the
                            // same size and sit in the same cell, so a profile
                            // going amber cannot shift the list.
                            jsx(SidebarRowLead, {
                              children:
                                rollup || paint
                                  ? rollupLightNode({
                                      bare: true,
                                      label: dotLabel,
                                      paint,
                                      rollup,
                                      slot: 'row',
                                      // Same breathing as the rail: a running session is
                                      // visible as MOTION, never as a colour on a profile.
                                      title: dotTitle
                                    })
                                  : jsx(SessionStatusDot, { storedSessionId: row.sessionId })
                            }),
                            jsx('span', {
                              className: 'min-w-0 truncate font-medium',
                              // Bigger than the rail's 13px (0.8125rem): 15px,
                              // matching the enlarged avatar. `style`, not a
                              // class — 15px has no compiled utility here.
                              style: { fontSize: '15px' },
                              children: row.label
                            }),
                            row.isDefault
                              ? jsx('span', {
                                  // Shrinkable and truncatable: the badge is a
                                  // hint, never the reason the row stops fitting.
                                  className:
                                    'min-w-0 shrink truncate rounded-sm px-1 text-[0.6875rem] uppercase text-(--ui-text-quaternary)',
                                  children: 'default'
                                })
                              : null
                          ]
                        }),
                        // The count badge: the messenger convention this pane is
                        // modelled on, and the second half of the user's ask
                        // ("show a number for how many session statusdots are
                        // active"). It counts what AWAITS him — waiting + unread
                        // (see rollupsFromLights) — never a session that is only
                        // running. Only for more than one: a lone "1" would just
                        // repeat the dot, which is exactly why the number
                        // disappears the moment one of two is read while the
                        // colour stays ("the dot remains green, but the number
                        // disappears"). It sits in the trailing cluster beside
                        // the age, which keeps every name on the one left edge
                        // the lead cell exists to hold.
                        dot && dot.count > 1
                          ? jsx(
                              'span',
                              {
                                'data-profile-dot-count': dot.count,
                                className: 'shrink-0 rounded-sm px-1 text-[0.6875rem] font-medium',
                                style: { color: ROLLUP_INK[dot.state] },
                                children: String(dot.count)
                              },
                              'dot-count'
                            )
                          : null,
                        age
                          ? jsx('span', {
                              className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                              children: age
                            })
                          : null
                      ]
                    }),
                    jsx('div', {
                      className: 'flex min-w-0 items-center gap-1.5 text-xs text-(--ui-text-tertiary)',
                      children: [
                        jsx('span', { className: 'min-w-0 truncate', children: subtitle }, 'subtitle'),
                        // Same slot the session count uses: a row that failed to
                        // load must not look like a row with nothing in it.
                        loadFailed
                          ? jsx(
                              'span',
                              {
                                className: 'shrink-0',
                                style: { color: 'var(--destructive, #e5484d)' },
                                children: "· couldn't load sessions"
                              },
                              'load-failed'
                            )
                          : null
                      ]
                    })
                  ]
                }),
              ]
                }),
              ]
            })
          }),
          jsx(ContextMenuContent, {
            children: [
              jsx(
                ContextMenuItem,
                { onSelect: () => newSession(row.name), children: menuGlyph('add', 'New session') },
                'new-session'
              ),
              // Same dialog Bots offers, writing the same places — see
              // EditProfileDialog.
              jsx(
                ContextMenuItem,
                { onSelect: () => onEditProfile(row), children: menuGlyph('edit', 'Edit profile\u2026') },
                'edit-profile'
              ),
              // The reviewer, 2026-10-09: "group options should not be listed in the
              // menu" — a profile's menu is about its PROFILES' sessions, so it
              // holds session verbs only. Renaming, deleting and moving a group is
              // the group heading's kebab, where the noun matches the verb.
              jsx(
                ContextMenuItem,
                {
                  onSelect: () => openProfileSessions(row, sessions),
                  children: menuGlyph('history', 'Open newest session')
                },
                'open-newest'
              ),
              jsx(
                ContextMenuItem,
                { onSelect: () => dockSessions(row.name, sessions), children: menuGlyph('browser', 'Open all in tabs') },
                'open-all'
              ),
              jsx(ContextMenuSeparator, {}, 'sep-sort'),
              // The reviewer, 2026-10-10: "allow sorting of sessions, manually, by last
              // activity and others. That can be an option when right-clicking
              // on a profile". A submenu, because the menu is a list of actions
              // and this is one action with four settings.
              jsxs(
                ContextMenuSub,
                {
                  children: [
                    jsx(ContextMenuSubTrigger, { children: menuGlyph('list-ordered', 'Sort sessions') }, 'sort-trigger'),
                    jsx(
                      ContextMenuSubContent,
                      {
                        children: SESSION_SORT_MODES.map(mode =>
                          jsx(
                            ContextMenuItem,
                            {
                              onSelect: () => setSessionSort(row.name, mode),
                              children: `${mode === sortMode ? '✓ ' : ''}${SESSION_SORT_LABELS[mode]}`
                            },
                            `sort-${mode}`
                          )
                        )
                      },
                      'sort-content'
                    )
                  ]
                },
                'sort-sessions'
              ),
              hiddenCount
                ? jsx(
                    ContextMenuItem,
                    {
                      onSelect: () => onToggleHidden(row.name),
                      children: menuGlyph('eye', `${revealed ? '✓ ' : ''}Show hidden (${hiddenCount})`)
                    },
                    'show-hidden'
                  )
                : null,
              hiddenCount && revealed
                ? jsx(
                    ContextMenuItem,
                    { onSelect: () => unhideAll(row.name), children: menuGlyph('eye', `Unhide all (${hiddenCount})`) },
                    'unhide-all'
                  )
                : null
            ]
          })
        ]
      }),
      // The cut's row is drawn above, so the bar rides with it; this is the
      // fallback for when it is NOT (collapsed group, hidden, filtered out):
      // the question stays under the profile it will act on.
      cutHere && !cutAnchored ? cutBar : null,
      ...groupBlocks.flatMap(block => {
        // 2.4.0: a box is a desktop PROJECT, so there is no naming field and no
        // rename verb — the label is the project's and the box is not ours to
        // create, name or delete (the user, 2026-11-30: the groups are "mirrored
        // from the actual desktop, rather than creating different types of
        // groups"). What is ours is the chrome: order, colour, collapse, Apropos.
        const parts = [
          block.id
            ? jsx(
 SessionGroupHeading,
 {
   block,
   dragging:
     drag?.kind === 'sessionGroup' && String(drag.group) === String(block.id),
   dropTarget: dropAt?.sessionGroup === block.id,
   groupCount: groupBlocks.length,
   index: groupBlocks.findIndex(candidate => candidate.id === block.id),
   onDragStart,
   onMove: delta => onMoveGroupOrder(block.id, delta),
                    // "Apropos this group" makes it an Apropos group and STOPS
                    // there — the flag is what puts ◆ on its members (see
                    // markSessionGroupApropos), and nothing is generated. On a
                    // group that already is one the same slot reads "New child
                    // session" and seeds one from the group's SOURCES (its
                    // members minus the children it already holds).
                    onApropos: () => {
                      if (aproposVerbKind(block.apropos) === 'convert') {
                        markSessionGroupApropos(row.name, block.id)

                        return null
                      }

                      return aproposGroupSession(
                        row.name,
                        block.id,
                        block.name,
                        aproposSources({
                          groupId: block.id,
                          links: $apropos.get(),
                          profile: row.name,
                          sessions: block.sessions
                        })
                      )
                    },
                    onToggle: onToggleGroup,
                    profile: row.name
                  },
                  `sg-${block.id}`
                )
            : null,
          block.collapsed
            ? null
            : block.sessions.map(session => {
                // The user's own colour for THIS session outranks the
                // profile fill and the group tint (The reviewer, 2026-10-10: the
                // fill "is overridden ... also by session colors"). Wrapped,
                // not painted on the row, for the hover reason above.
                const drawn = sessionColorBox(
                  sessionColor(row.name, session.id),
                  jsx(
                    SessionRow,
                    {
                      editing: Boolean(
                        editingSession &&
                          editingSession.profile === row.name &&
                          String(editingSession.id) === String(session.id)
                      ),
                      aproposGroup: block.apropos === true,
                      group: block.id,
                      groups: groupSlice.groups,
                      nowMs,
                      onRename: onRenameSession,
                      onRenameCancel,
                      // The SESSION, not its id: renaming needs the live id too (see renameSession).
                      onRenameSubmit: name => onRenameSubmit(row.name, session, name),
                      dragging: drag?.kind === 'session' && String(drag.id) === String(session.id),
                      dropSide: dropAt?.sessionSide,
                      dropTarget: String(dropAt?.session || '') === String(session.id),
                      onDragStart,
                      // Right-click selects THIS row (the selection its menu then
                      // acts on). The handler lives in the pane, so it has to be
                      // threaded down to the row that owns the pointerdown.
                      onRightClickSelect,
                      // Pass-through: SessionRow builds the payload (sessionMoveTarget)
                      // and this handler IS the payload consumer — naming its args
                      // (sessionId, groupId) was the arity bug that made moving a
                      // session into a group a silent no-op.
                      onMoveGroup,
                      // The bulk-archive cut (see sessionsUpTo): the row supplies
                      // the session it was picked on, the PANE reads the
                      // profile's full list and confirms the count before
                      // anything moves.
                      onArchiveUpTo,
                      // Apropos acts on the ticks this profile holds, or on this
                      // row when nothing is ticked — the same shape the drill-down
                      // uses (see SessionListView). One row here was the bug: the
                      // menu above offers the SELECTION verb, and it would have
                      // built its group from a single session.
                      onCreateAproposGroup: () =>
                        onCreateAproposGroup(
                          aproposEntriesFor({ profile: row.name, sessions, selectedKeys, session })
                        ),
                      tickCount: tickedHere.length,
                      batchTicks: tickedHere,
                      onSelect: () => onSelect(row.name, session.id),
                      onToggleSelect: () => onToggleSelect(sessionKey(row.name, session.id)),
                      profile: row.name,
                      profileSessions: sessions,
                      selected: (selectedKeys || []).includes(sessionKey(row.name, session.id)),
                      selecting,
                      session
                    },
                    // The key rides on BOTH the wrapper and the row: with no
                    // session colour the wrapper is skipped entirely (`return
                    // node`), and an unkeyed element in the list is what makes
                    // React warn about keys.
                    `sess-${row.name}-${session.id}`
                  ),
                  `sess-${row.name}-${session.id}`
                )

                // The confirmation goes UNDER the row it was opened on, inside
                // whatever box that row sits in (The reviewer, 2026-11-03).
                if (!isCutAnchor(cut, row.name, session)) {
                  return drawn
                }

                return jsxs(
                  'div',
                  { className: 'grid min-w-0 grid-cols-1', children: [drawn, cutBar] },
                  `cut-${row.name}-${session.id}`
                )
              })
        ].filter(Boolean)

        return sessionGroupShell(
          block,
          parts,
          drag?.kind === 'sessionGroup' && String(drag.group) === String(block.id),
          fill
        )
      }),
      // P7 (the reviewer’s item 1): the expanded list is capped at
      // SESSIONS_PER_PROFILE, so its last line is where the rest of the profile
      // lives — "View all" (every session) with "View Archived" beside it. Only
      // the EXPANDED list carries it: these buttons describe the profile's whole
      // history, and a search-hit list is a different thing entirely.
      expanded
        ? jsxs(
            'div',
            {
              className: 'flex min-w-0 flex-wrap items-center gap-1 pb-1.5 pl-4',
              children: [
                jsx(
                  'button',
                  {
                    className:
                      'rounded-sm px-1.5 py-1 text-[0.75rem] text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
                    onClick: () => onView(row.name, 'all'),
                    type: 'button',
                    children: t('viewAll')
                  },
                  'view-all'
                ),
                jsx(
                  'button',
                  {
                    className:
                      'rounded-sm px-1.5 py-1 text-[0.75rem] text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
                    onClick: () => onView(row.name, 'archived'),
                    type: 'button',
                    children: t('viewArchived')
                  },
                  'view-archived'
                ),
                // The reviewer, 2026-10-10: "next to View All and View Archives,
                // include a View hidden option for the hidden sessions from
                // messenger, and allow the user to unhide them."
                hiddenCount
                  ? jsx(
                      'button',
                      {
                        className:
                          'rounded-sm px-1.5 py-1 text-[0.75rem] text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
                        onClick: () => onView(row.name, 'hidden'),
                        type: 'button',
                        children: `${t('viewHidden')} (${hiddenCount})`
                      },
                      'view-hidden'
                    )
                  : null
              ]
            },
            'view-footer'
          )
        : null,
      extra > 0
        ? jsx(
            'button',
            {
              // A door, not a dead line of text. `${extra} more` used to say
              // there were more matches and offer no way to reach them, so a
              // session ranked sixth was unreachable by any route from the
              // roster. This opens the drill-down on the SAME needle, where the
              // whole per-profile hit list is drawn.
              'data-more-hits': String(extra),
              className:
                'min-w-0 px-2 py-1 pl-4 text-left text-[0.75rem] text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
              onClick: () => $listView.set(moreHitsTarget(row.name, $searchQuery.get())),
              type: 'button',
              children: `${extra} more`
            },
            'more-hits'
          )
        : null
    ]
  })
}

/** A group heading: caret + name + count in the row button, kebab beside it
 *  (a button inside a button is not a thing the DOM allows). */
/** The drag handle — the answer to the reviewer’s "isn't there a way to get rid of the
 *  click in that situation?". Dragging lives on this grip alone, so a drag can
 *  never be mistaken for the click that opens a row, and the row keeps a plain
 *  click. `stopPropagation` on the pointerdown keeps the row's own handlers out
 *  of the gesture entirely. */
// ── item-first drag ─────────────────────────────────────────────────────────
// The reviewer, 2026-10-10: "can you make DnD activate by holding the actual item
// (session, profile, group), instead of needing a grip icon?"
//
// The item IS also a button — a session row opens a session, a profile row
// folds, a heading collapses — so a drag must not steal the click. Hence:
// press the item, and the gesture arms only once the pointer has MOVED a few
// pixels. Below the threshold nothing happens at all and the click lands as
// always; past it the drag takes over and the click that follows the release is
// swallowed. The grip stays where it was: same gesture, zero threshold.

/** Movement (px, Manhattan) that turns a press on an item into a drag. Small
 *  enough to feel immediate, large enough that a click never becomes one. */
const ITEM_DRAG_THRESHOLD = 5

/** The pure half of the gesture — has the pointer moved far enough to be a drag? */
function dragArmed(dx, dy) {
  return Math.abs(Number(dx) || 0) + Math.abs(Number(dy) || 0) >= ITEM_DRAG_THRESHOLD
}

/** Module-level, not React state: a drag that just ended must be able to swallow
 *  the click that follows it, and that click arrives before any re-render could
 *  have carried the flag there. `busy` is set while a drag is in flight, so a
 *  second press cannot re-arm the gesture on top of one already running. */
const itemDrag = { busy: false, moved: false }

/** Wrap an item's own click so the release of a drag is not also a click. */
function guardClick(run) {
  return event => {
    if (itemDrag.moved) {
      event?.preventDefault?.()
      event?.stopPropagation?.()

      return undefined
    }

    return run?.(event)
  }
}

/** Press an item → arm the drag once the pointer moves. Nothing to return: the
 *  listeners live on `window` and take themselves off on release (the pointer
 *  leaves the item immediately — that is where the user is heading). */
function itemDragStart(event, next, startDrag) {
  if (!event || typeof window === 'undefined' || !startDrag || itemDrag.busy) {
    return
  }

  // A drag is the LEFT button only — the same rule the grip learned the hard
  // way: a right-click on a grip used to reorder a row while its menu opened.
  if (event.pointerType === 'mouse' && event.button !== 0) {
    return
  }

  // The grip is the same gesture with no threshold, and its own handler already
  // ran (and stopped propagation): never arm twice for one press.
  if (event.target?.closest?.('[data-drag-grip]')) {
    return
  }

  const x0 = Number(event.clientX) || 0
  const y0 = Number(event.clientY) || 0
  let armed = false
  const move = moveEvent => {
    if (armed || !dragArmed(moveEvent.clientX - x0, moveEvent.clientY - y0)) {
      return
    }

    armed = true
    itemDrag.moved = true
    window.removeEventListener('pointermove', move, true)
    startDrag(moveEvent, next)
  }
  const stop = () => {
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', stop, true)
    window.removeEventListener('pointercancel', stop, true)
    // The click that ends THIS gesture fires in the same task; a timer runs
    // after it. So the flag is still up when the click arrives, and a later
    // click — a real one — is never swallowed.
    setTimeout(() => {
      itemDrag.moved = false
    }, 0)
  }

  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', stop, true)
  window.addEventListener('pointercancel', stop, true)
}

function DragGrip({ label, onStart }) {
  return jsx('span', {
    'aria-label': label,
    // Marks the grip for the item-first gesture, which must not ALSO arm on a
    // press the grip already owns (itemDragStart bails on this marker).
    'data-drag-grip': '',
    className: 'shrink-0 cursor-grab text-(--ui-text-quaternary)',
    // A drag is the LEFT button only. Any other button used to start a gesture
    // whose pointerup then committed a drop — a right-click on a grip reordered
    // a row while its context menu opened. `touchAction` is inline because the
    // app stylesheet has no compiled `touch-none` utility (tests/classes.mjs).
    style: { touchAction: 'none' },
    onClick: event => event.stopPropagation(),
    onPointerDown: event => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      onStart(event)
    },
    role: 'button',
    // `size` matches the app's own handle (tree-group.tsx): the icon is a font
    // glyph, and an explicit size is what keeps it off whatever the surrounding
    // line-height happens to be.
    children: jsx(Codicon, { name: 'gripper', size: '0.8125rem' })
  })
}

/** The section (profile-group) verbs, defined ONCE and rendered into BOTH of its
 *  menus. The reviewer, 2026-10-10: "For groups options in the right-click menu and the
 *  three dot menu should be identical". The section heading had only a kebab, so
 *  right-clicking a group did nothing at all — now both ways in open the same
 *  list, in the same order. */
function sectionMenuEntries({ active, index, onAdd, onDelete, onEdit, onMove, onRename, onSort, scopeCount }) {
  const entries = SORT_MODES.map(mode => ({
    children: [
      // The SDK exports the menu family with no checkbox item, so the active
      // mode is marked by a glyph in the slot the label would otherwise start
      // at — same width either way, so the labels stay on one left edge.
      jsx(
        'span',
        { className: 'w-3 shrink-0 text-(--ui-text-tertiary)', children: mode === active ? jsx(Codicon, { name: 'check' }) : null },
        'mark'
      ),
      jsx('span', { className: 'min-w-0 flex-1 truncate', children: SORT_LABELS[mode] }, 'label')
    ],
    key: `sort-${mode}`,
    onSelect: () => onSort(mode)
  }))

  entries.push(
    { disabled: index === 0, key: 'up', label: 'Move up', onSelect: () => onMove(-1), separatorBefore: true },
    { disabled: index >= scopeCount - 1, key: 'down', label: 'Move down', onSelect: () => onMove(1) },
    { key: 'add', label: 'Add profiles…', onSelect: onAdd, separatorBefore: true },
    { key: 'rename', label: 'Rename…', onSelect: onRename },
    { key: 'edit', label: 'Edit folder…', onSelect: onEdit },
    // Deleting a group never deletes anything inside it (see deleteSection) —
    // its profiles fall back to Unassigned — but it is the verb that takes a
    // heading away, so it wears the same destructive dress the session delete
    // does and sits last on both menus.
    {
      key: 'delete',
      label: 'Delete group',
      onSelect: onDelete,
      separatorBefore: true,
      variant: 'destructive',
      icon: 'trash'
    }
  )

  return entries
}

/** The group kebab owns every GROUP verb: this scope's sort mode, the group's
 *  own position, who is in it, its name, its life. The reviewer, 2026-10-09: the profile
 *  menu must not list group options — so they live here, where the noun matches
 *  the verb, instead of there, where they buried the session actions. */
function SectionHeading({
  block,
  dropTarget,
  index,
  onAddProfiles,
  onDelete,
  onDragStart,
  onEditGroup,
  onMove,
  onRename,
  onSort,
  scopeCount,
  sort
}) {
  const active = SORT_MODES.includes(sort) ? sort : 'activity'
  const entries = sectionMenuEntries({
    active,
    index,
    onAdd: () => onAddProfiles(block),
    onDelete: () => onDelete(block),
    onEdit: () => onEditGroup?.(block),
    onMove,
    onRename: () => onRename(block),
    onSort,
    scopeCount
  })
  // The header IS the handle: left-click folds it (the button), right-click opens
  // the same menu the kebab does. The grip stays a SIBLING of the button, not a
  // child of it (a clipping row eats its tail — see drag-and-drop §2).
  const header = jsxs('div', {
    'data-drop-group': block.id,
    'data-item-drag': onDragStart ? 'group' : undefined,
    className: cn('flex min-w-0 items-center', dropTarget && 'bg-(--ui-row-active-background)'),
    onPointerDown: event => itemDragStart(event, { id: block.id, kind: 'group' }, onDragStart),
    children: [
      jsxs(RowButton, {
        'aria-expanded': block.collapsed ? 'false' : 'true',
        'data-group': block.id,
        className:
          'flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left text-[0.75rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary) hover:bg-(--chrome-action-hover)',
        onClick: guardClick(() => toggleCollapsed(block.id)),
        children: [
          jsx(DisclosureCaret, { open: !block.collapsed }),
          jsx('span', { className: 'min-w-0 flex-1 truncate', children: block.name }),
          jsx('span', { className: 'shrink-0 tabular-nums', children: String(block.rows.length) })
        ]
      }),
      // No grip: the header is the handle, exactly like the session-group
      // heading and the session row (The reviewer, 2026-10-10: grips off sessions and
      // profiles). It stays a SIBLING slot of the button only for the kebab.
      jsxs(DropdownMenu, {
        children: [
          jsx(DropdownMenuTrigger, {
            asChild: true,
            children: jsx(Button, {
              'aria-label': `${block.name} group`,
              className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
              size: 'icon-xs',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'kebab-vertical' })
            })
          }),
          jsx(DropdownMenuContent, { align: 'end', children: groupMenuNodes('dropdown', entries) }, 'sg-menu')
        ]
      })
    ]
  })

  return jsxs(ContextMenu, {
    children: [
      jsx(ContextMenuTrigger, { asChild: true, children: header }, 'trigger'),
      // The same entries, the context-menu way: identical options, identical
      // order, whichever way the menu was opened.
      jsx(ContextMenuContent, { children: groupMenuNodes('context', entries) }, 'section-menu')
    ]
  })
}

/** "Add profiles…", the half of the old "Move to…" list that is a GROUP verb.
 *  The reviewer, 2026-10-09: the profile menu must not list group options — but filing a
 *  profile into a group still has to be possible without a drag, so the picker
 *  lives on the group that receives them. Clicking a row toggles membership;
 *  nothing is committed until the member map is written. */
function AddProfilesDialog({ onClose, onToggle, open, profiles, section }) {
  return jsxs(Dialog, {
    onOpenChange: value => {
      if (!value) {
        onClose()
      }
    },
    open,
    children: [
      jsx(DialogContent, {
        className: 'max-w-sm',
        children: jsxs('div', {
          className: 'grid gap-3',
          children: [
            jsxs(DialogHeader, {
              children: [
                jsx(DialogTitle, {
                  className: 'truncate text-sm',
                  children: section ? `Add profiles to "${section.name}"` : 'Add profiles'
                }),
                jsx(DialogDescription, {
                  className: 'text-xs',
                  children: 'Click a profile to file it in — click again to file it out.'
                })
              ]
            }),
            jsx('div', {
              className: 'grid max-h-72 gap-0.5 overflow-y-auto',
              children: (profiles || []).map(profile =>
                jsxs(
                  RowButton,
                  {
                    className:
                      'flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-(--chrome-action-hover)',
                    onClick: () => onToggle(profile.name),
                    children: [
                      jsx(
                        'span',
                        {
                          className: 'w-3 shrink-0 text-(--ui-text-tertiary)',
                          children: profile.inside ? jsx(Codicon, { name: 'check' }) : null
                        },
                        'mark'
                      ),
                      jsx(
                        'span',
                        { className: 'min-w-0 flex-1 truncate text-xs', children: profile.label || profile.name },
                        'label'
                      )
                    ]
                  },
                  `add-${profile.name}`
                )
              )
            })
          ]
        })
      })
    ]
  })
}

/** The settings modal. Deliberately empty for now — the user, 2026-11-30: "create a
 *  settings button, that will open a modal. we will figure out what to put in the
 *  modal in the meantime". The one thing it carries is the build stamp, which used
 *  to sit over the list as a title and is the fact that proves which bytes run. */
/** What a pointer over the rail means, as data: `{groupId}` when it is over a
 *  group head, `{before, name}` when it is over another disc, `null` otherwise.
 *  Pure — the caller reads the element with `document.elementFromPoint`, so a test
 *  can drive every branch without a browser (the gesture itself is only wiring).
 */
/** The rail's slots, in draw order: a profile disc or a group head. The gap and
 *  the lift are computed over THIS list, which is what makes a folder animate
 *  exactly like a profile (the user, 2026-12-03: "make sure the vertical rail drag
 *  and drop animations work for both profiles and folders"). A token carries the
 *  KIND, because a profile and a group can carry the same string. */
const railToken = (kind, id) => `${kind}:${String(id)}`
const railTokenKind = token => String(token || '').split(':')[0]
const railTokenId = token => String(token || '').slice(String(token || '').indexOf(':') + 1)

function railSlots(blocks) {
  const slots = []

  for (const block of blocks || []) {
    if (block.kind === 'profile') {
      slots.push(railToken('profile', (block.row || block).name))
    } else {
      slots.push(railToken('group', block.id))

      if (!block.collapsed) {
        for (const member of block.rows || []) {
          slots.push(railToken('profile', member.name))
        }
      }
    }
  }

  return slots
}

/** What is under the pointer, as a value. A group head answers differently
 *  depending on what is HELD: a profile lands IN it, a group lands BESIDE it. */
function railDragTarget({ clientY, token, under }) {
  const draggedKind = railTokenKind(token)
  const hitGroup = under?.closest?.('[data-rail-group]')

  if (hitGroup) {
    const groupId = hitGroup.getAttribute('data-rail-group')

    if (!groupId) {
      return null
    }

    if (draggedKind === 'group') {
      if (groupId === railTokenId(token)) {
        return null
      }

      const box = hitGroup.getBoundingClientRect?.()

      return { before: box ? clientY < box.top + box.height / 2 : true, sectionId: groupId }
    }

    return { groupId }
  }

  const hitItem = under?.closest?.('[data-rail-item]')

  if (!hitItem) {
    return null
  }

  const target = hitItem.getAttribute('data-rail-item')

  if (!target) {
    return null
  }

  const box = hitItem.getBoundingClientRect?.()

  if (!box) {
    return null
  }

  const before = clientY < box.top + box.height / 2

  if (draggedKind === 'group') {
    // A folder dropped on a profile disc: the profile's section is the anchor —
    // handled by the pane, which knows which section that profile is in.
    return { before, profileName: target }
  }

  return target === railTokenId(token) ? null : { before, name: target }
}

/**
 * Which disc opens a gap while a drag is over the rail. `railDragTarget` answers
 * `{name, before}` where `before` is a BOOLEAN — over that disc's top half (insert
 * ahead of it) or its bottom half (insert behind it, i.e. ahead of the NEXT visible
 * disc). Pure, so the landing slot is testable without a pointer or a layout.
 */
function railGapBefore({ held, order, over }) {
  if (!held || !over) {
    return null
  }

  const target = over.sectionId
    ? railToken('group', over.sectionId)
    : over.name
      ? railToken('profile', over.name)
      : ''

  // Only a SAME-KIND drop re-orders, and only a re-order opens a gap. Dropping a
  // profile onto a folder is a filing (the ring marks it), not an insertion.
  if (!target || railTokenKind(held) !== railTokenKind(target)) {
    return null
  }

  if (over.before) {
    return target
  }

  const at = (order || []).indexOf(target)

  return at >= 0 && at + 1 < (order || []).length ? order[at + 1] : null
}

/** The picker's groups: the profile sections in their own order, then one group
 *  for the profiles that are in none. A section with no members is not a group
 *  here — the picker exists to offer CHOICES, and an empty heading offers none. */
function pickerGroups({ filed, rows, sections, t }) {
  const map = filed || {}
  const list = Array.isArray(rows) ? rows : []
  const groups = []

  for (const section of Array.isArray(sections) ? sections : []) {
    const inside = list.filter(row => map[row.name] === section.id)

    if (inside.length) {
      groups.push({ id: String(section.id), name: section.name, rows: inside })
    }
  }

  const loose = list.filter(row => !map[row.name])

  if (loose.length) {
    groups.push({ id: '', name: t ? t('ungrouped') : 'Ungrouped', rows: loose })
  }

  // A profile filed under a section that no longer exists still has to be
  // reachable: anything unfiled by name lands in the loose group.
  const placed = new Set(groups.flatMap(group => group.rows.map(row => row.name)))

  if (placed.size < list.length) {
    groups.push({
      id: '',
      name: t ? t('ungrouped') : 'Ungrouped',
      rows: list.filter(row => !placed.has(row.name))
    })
  }

  return groups
}

/** "New session → which profile?" — the SDK's dropdown has no submenu family, so
 *  the list of profiles is a dialog. Same two clicks as a submenu, and it can show
 *  the profile's own picture, which a menu row cannot. */
function NewSessionDialog({ groups, onClose, onPick, open, rows, t }) {
  return jsx(Dialog, {
    onOpenChange: value => {
      if (!value) {
        onClose()
      }
    },
    open,
    children: jsx(DialogContent, {
      // Wide enough for a MOSAIC of faces rather than a list of names (the user,
      // 2026-12-01). Four columns at this width; the grid wraps for however many
      // profiles exist.
      className: 'max-w-2xl',
      children: jsxs('div', {
        className: 'grid gap-3',
        children: [
          jsxs(DialogHeader, {
            children: [
              jsx(DialogTitle, { className: 'text-sm', children: t('newSession') }),
              jsx(DialogDescription, {
                className: 'text-xs',
                children: t('newSessionPick')
              })
            ]
          }),
          jsx('div', {
            className: 'grid max-h-96 gap-3 overflow-y-auto',
            children: (groups?.length ? groups : [{ id: '', name: '', rows: rows || [] }]).map(group =>
              jsxs(
                'div',
                {
                  'data-picker-group': group.id || 'ungrouped',
                  className: 'grid gap-1.5',
                  children: [
                    group.name
                      ? jsx('p', {
                          className:
                            'text-[0.6875rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
                          children: group.name
                        })
                      : null,
                    jsx('div', {
                      className: 'grid grid-cols-4 gap-1.5',
                      children: group.rows.map(row =>
              jsxs(
                RowButton,
                {
                  className:
                    'flex min-w-0 flex-col items-center gap-1.5 rounded-md px-2 py-2 hover:bg-(--chrome-action-hover)',
                  'data-new-session-profile': row.name,
                  onClick: () => {
                    onPick(row.name)
                    onClose()
                  },
                  children: [
                    jsx('div', { className: 'min-w-0 overflow-hidden', children: jsx(Avatar, { row }) }, 'avatar'),
                    jsx(
                      'span',
                      { className: 'w-full truncate text-center text-[0.75rem]', children: row.label || row.name },
                      'label'
                    )
                  ]
                },
                        `pick-${row.name}`
                      )
                    )
                  })
                ]
              },
              `picker-${group.id || 'ungrouped'}`
            )
            )
          })
        ]
      })
    })
  })
}

function SettingsDialog({ activity, onActivity, onClose, onToggleToasts, open, t, toasts }) {
  return jsx(Dialog, {
    onOpenChange: value => {
      if (!value) {
        onClose()
      }
    },
    open,
    children: jsx(DialogContent, {
      className: 'max-w-sm',
      children: jsxs('div', {
        className: 'grid gap-3',
        children: [
          jsxs(DialogHeader, {
            children: [
              jsx(DialogTitle, { className: 'text-sm', children: t('settings') }),
              jsx(DialogDescription, {
                className: 'text-xs',
                children: t('settingsEmpty')
              })
            ]
          }),
          // Activity was an axis on the filter button; it is a PREFERENCE about
          // what this pane shows, so it lives here now (the user, 2026-12-01).
          jsxs('div', {
            className: 'grid gap-1',
            children: [
              jsx('p', {
                className: 'text-[0.75rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
                children: t('activityLabel')
              }),
              ...[
                ['all', t('anyActivity')],
                ['active', t('activeNow')],
                ['recent', t('recentlyActive')],
                ['older', t('older')]
              ].map(([value, label]) =>
                jsxs(
                  'button',
                  {
                    'data-activity': value,
                    'data-activity-active': activity === value ? 'true' : 'false',
                    className: cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-(--chrome-action-hover)',
                      activity === value && 'bg-(--chrome-action-hover)'
                    ),
                    onClick: () => onActivity(value),
                    type: 'button',
                    children: [
                      jsx(
                        'span',
                        {
                          className: 'w-3 shrink-0 text-(--ui-text-tertiary)',
                          children: activity === value ? jsx(Codicon, { name: 'check' }) : null
                        },
                        'mark'
                      ),
                      jsx('span', { className: 'min-w-0 flex-1 truncate', children: label }, 'label')
                    ]
                  },
                  `activity-${value}`
                )
              )
            ]
          }),
          // The bell's one job, as a setting.
          jsxs('button', {
            'aria-pressed': toasts ? 'true' : 'false',
            'data-toasts-toggle': '',
            className: 'flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-(--chrome-action-hover)',
            onClick: onToggleToasts,
            type: 'button',
            children: [
              jsx(Codicon, { name: toasts ? 'bell' : 'bell-slash' }, 'glyph'),
              jsx(
                'span',
                {
                  className: 'min-w-0 flex-1 truncate',
                  children: toasts ? t('toastsOn') : t('toastsOff')
                },
                'label'
              )
            ]
          }),
          jsx('p', {
            className: 'text-[0.75rem] text-(--ui-text-quaternary)',
            children: `${t('build')} ${BUILD}`
          })
        ]
      })
    })
  })
}

/** Inline name field: a group is named in place, not through a dialog.
 *  Enter commits; blur and Escape cancel (a stray click must not silently
 *  create a group out of half-typed text). */
/** One inline name for every naming job in the pane (a new session group, a
 *  rename, a new profile group). A tiny FORM, and it never throws the typed
 *  text away:
 *
 *  - blur COMMITS a non-empty name and only cancels an empty one. It used to
 *    cancel unconditionally, so anything that moved focus for a moment — a
 *    stray click, the 5s roster re-render, a menu closing — silently discarded
 *    both the name and the group that was about to be created with it. That is
 *    the shape of "if I try to create a second session group, it doesn't work".
 *  - the explicit button lets the name land on a click that is its own gesture,
 *    so the flow does not depend on a focus state surviving a menu close.
 *  Enter commits, Escape cancels, both as before. The reviewer, 2026-10-10. */
function NameField({ initial, label, onCancel, onSubmit, submitLabel }) {
  const [text, setText] = useState(String(initial || ''))
  const commit = () => {
    if (String(text || '').trim()) {
      onSubmit(String(text).trim())
    } else {
      onCancel()
    }
  }

  return jsxs('div', {
    className: 'mx-1.5 mt-0.5 mb-0.5 flex min-w-0 items-center gap-1',
    children: [
      jsx(
        Input,
        {
          'aria-label': label,
          autoFocus: true,
          className: 'min-w-0 flex-1 text-xs',
          onChange: event => setText(event.target.value),
          // The old name arrives SELECTED, so typing replaces it and a click
          // lands where the user pointed (the user, 2026-12-04: "the old name should
          // be selected, so if the user starts typing something right away, it
          // will replace the previous name").
          onFocus: event => event.target.select(),
          onKeyDown: event => {
            if (event.key === 'Enter') {
              commit()
            } else if (event.key === 'Escape') {
              onCancel()
            }
          },
          placeholder: label,
          value: text
        },
        'input'
      ),
      jsx(
        Button,
        {
          disabled: !String(text || '').trim(),
          onClick: commit,
          size: 'sm',
          variant: 'secondary',
          children: submitLabel || 'OK'
        },
        'commit'
      )
    ]
  })
}

/** Placeholder rows at the REAL row geometry, so nothing jumps on load. */
function LoadingRows() {
  return jsx('div', {
    className: LIST_CLASS,
    children: [0, 1, 2].map(i =>
      jsxs(
        'div',
        {
          className: 'flex items-center gap-2.5 px-2 py-2.5',
          children: [
            jsx(Skeleton, {
              className: 'shrink-0',
              style: { borderRadius: AVATAR_RADIUS, height: AVATAR_SIZE, width: AVATAR_SIZE }
            }),
            jsxs('div', {
              className: 'flex min-w-0 flex-1 flex-col gap-1.5',
              children: [jsx(Skeleton, { className: 'h-3 w-1/2' }), jsx(Skeleton, { className: 'h-3 w-3/4' })]
            })
          ]
        },
        `skeleton-${i}`
      )
    )
  })
}

/**
 * bell · + (new session) · folder+ (new group) — the Bots toolbar's order.
 * Every child of a literal array carries a key: an unkeyed array remounts its
 * children on the next render, and this pane re-renders every 5s.
 */
/** The batch bar. It replaces nothing: it appears under the toolbar while
 *  select mode is on, and every verb in it acts on the whole tick set. `status`
 *  is the last batch's own receipt ("3 closed · 1 failed") and stays where the
 *  action happened instead of drifting off as a toast. */
function SelectBar({ armed, busy, count, onApropos, onArchive, onClear, onClose, onDelete, onDone, onSelectAll, status, t }) {
  const none = count === 0 || busy

  return jsxs('div', {
    className: 'flex min-w-0 flex-wrap items-center justify-between gap-2 px-2.5 pt-1 pb-1.5',
    children: [
      jsx(
        'span',
        {
          className: 'min-w-0 truncate text-[0.75rem] text-(--ui-text-quaternary)',
          children: status || `${count} ${t('selected')}`
        },
        'count'
      ),
      jsxs(
        'div',
        {
          // Wraps rather than widens: five labelled verbs have a min-content
          // width of their own, and it must never become the pane's.
          className: 'flex flex-wrap items-center justify-end gap-0.5',
          children: [
            jsx(Button, { onClick: onSelectAll, size: 'sm', variant: 'ghost', children: t('selectAll') }, 'all'),
            jsx(Button, { disabled: none, onClick: onClear, size: 'sm', variant: 'ghost', children: t('clear') }, 'clear'),
            // Apropos over the whole tick set: the batch becomes ONE topic
            // refresher (or one per profile if the ticks span several).
            jsx(Button, { disabled: none, onClick: onApropos, size: 'sm', variant: 'ghost', children: t('apropos') }, 'apropos'),
            jsx(Button, { disabled: none, onClick: onClose, size: 'sm', variant: 'ghost', children: t('close') }, 'close'),
            jsx(Button, { disabled: none, onClick: onArchive, size: 'sm', variant: 'ghost', children: t('archive') }, 'archive'),
            // Delete is irreversible, so it ARMS on the first press and fires on
            // the second; the label says how many transcripts the second press
            // takes with it.
            jsx(
              Button,
              {
                disabled: none,
                onClick: onDelete,
                size: 'sm',
                variant: 'ghost',
                children: armed ? `${t('delete')} ${count}?` : t('delete')
              },
              'delete'
            ),
            jsx(Button, { onClick: onDone, size: 'sm', variant: 'ghost', children: t('done') }, 'done')
          ]
        },
        'verbs'
      )
    ]
  })
}

function Toolbar({
  onFiles,
  onJobs,
  onNewGroup,
  onNewSessionDialog,
  onScreen,
  onSettings,
  onView,
  rows,
  t,
  toasts,
  view = 'roster',
  // A profile chosen in the rail answers "which profile?" already, so the +
  // becomes a plain button: one press, one new session on that profile. The
  // dropdown — and the profile list behind it, and "New session group" — is what
  // All profiles still needs (the user, 2026-12-06: "if a particular profile is
  // selected, the + button shouldn't have a dropdown, it should immediately open a
  // new session with the selected profile").
  directProfile = ''
}) {
  // The button flips between the two bodies, so its label and glyph are both
  // chosen by the view it goes TO. Named here, not inline, because the codicon
  // extractor reads the letters this object asks for — a quoted comparison
  // inside `name:` would be collected as a glyph name ("list") that the font
  // cannot draw, and the suite would flag a bug that is not there.
  const toFlat = view !== 'list'

  // Everything in this row is a CONTROL; there is no heading left, so the row is
  // right-aligned and the buttons keep a fixed order (the user, 2026-12-01: "align
  // the buttons to the right", "order should be settings, view, panel, +").
  return jsxs('div', {
    className: 'flex min-w-0 items-center justify-end gap-0.5 px-2.5 pt-2.5 pb-1.5',
    children: [
      // No bell: activity notifications are a SETTING (the user, 2026-12-01: "remove
      // the bell, since the notifications are inside the settings now").
      jsx(
        Tip,
        {
          label: t('settings'),
          children: jsx(Button, {
            'aria-label': t('settings'),
            className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
            'data-settings': '',
            onClick: onSettings,
            size: 'icon-xs',
            variant: 'ghost',
            children: jsx(Codicon, { name: 'settings-gear' })
          })
        },
        'settings'
      ),
      jsx(
        Tip,
        {
          label: toFlat ? t('viewToList') : t('viewToRoster'),
          children: jsx(Button, {
            'aria-label': toFlat ? t('viewToList') : t('viewToRoster'),
            className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
            'data-view-switch': view,
            onClick: onView,
            size: 'icon-xs',
            variant: 'ghost',
            children: jsx(Codicon, { name: toFlat ? 'list-flat' : 'list-tree' })
          })
        },
        'view-switch'
      ),
      jsxs(
        DropdownMenu,
        {
          children: [
            jsx(Tip, {
              label: t('panels'),
              children: jsx(DropdownMenuTrigger, {
                asChild: true,
                children: jsx(Button, {
                  'aria-label': t('panels'),
                  className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
                  'data-panels': '',
                  size: 'icon-xs',
                  variant: 'ghost',
                  children: jsx(Codicon, { name: 'layout-sidebar-right' })
                })
              })
            }),
            jsx(DropdownMenuContent, {
              align: 'end',
              children: [
                jsx(
                  DropdownMenuItem,
                  { onSelect: onFiles, children: [jsx(Codicon, { className: 'mr-1.5', name: 'files' }, 'glyph'), t('panelFiles')] },
                  'panel-files'
                ),
                jsx(
                  DropdownMenuItem,
                  {
                    disabled: !onScreen,
                    onSelect: onScreen,
                    children: [jsx(Codicon, { className: 'mr-1.5', name: 'device-desktop' }, 'glyph'), t('panelScreen')]
                  },
                  'panel-screen'
                ),
                jsx(
                  DropdownMenuItem,
                  {
                    onSelect: onJobs,
                    children: [jsx(Codicon, { className: 'mr-1.5', name: 'server-process' }, 'glyph'), t('panelJobs')]
                  },
                  'panel-jobs'
                )
              ]
            })
          ]
        },
        'panels'
      ),
      // ONE +, THREE nouns (the user, 2026-12-01): a session on a profile, a room
      // where bots talk to each other, or a group of sessions — while the rail is
      // on All profiles. With a profile selected there is nothing to choose, so the
      // press is the session.
      directProfile
        ? jsx(Tip, {
            label: t('newSession'),
            children: jsx(Button, {
              'aria-label': t('newSession'),
              className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
              'data-new': '',
              onClick: onNewSessionDialog,
              size: 'icon-xs',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'add' })
            })
          })
        : jsxs(
        DropdownMenu,
        {
          children: [
            jsx(Tip, {
              label: t('newSession'),
              children: jsx(DropdownMenuTrigger, {
                asChild: true,
                children: jsx(Button, {
                  'aria-label': t('newSession'),
                  className: 'rounded-md text-(--ui-text-tertiary) hover:text-foreground',
                  'data-new': '',
                  size: 'icon-xs',
                  variant: 'ghost',
                  children: jsx(Codicon, { name: 'add' })
                })
              })
            }),
            jsx(DropdownMenuContent, {
              align: 'end',
              children: [
                // The SDK has no submenu family, so "New session → list of
                // profiles" is a DIALOG: one click opens the profile list, one
                // more picks it. Same shape as the app's own "new chat" picker.
                jsx(
                  DropdownMenuItem,
                  {
                    disabled: !rows.length,
                    onSelect: onNewSessionDialog,
                    children: [jsx(Codicon, { className: 'mr-1.5', name: 'add' }, 'glyph'), t('newSession')]
                  },
                  'new-session'
                ),
                // No "New bot group": a room is Bot Mode's object and this pane has
                // no surface to create one, so the entry offered a promise it could
                // not keep. Removed (the user, 2026-12-01: "If not, you can remove
                // that option from the list").
                jsx(DropdownMenuSeparator, {}, 'sep-group'),
                typeof onNewGroup === 'function'
                  ? jsx(
                      DropdownMenuItem,
                      {
                        onSelect: onNewGroup,
                        children: [jsx(Codicon, { className: 'mr-1.5', name: 'new-folder' }, 'glyph'), t('newSessionGroup')]
                      },
                      'new-group'
                    )
                  : null
              ]
            })
          ]
        },
        'new-session'
      )
    ]
  })
}

function FilterMenu({ kind, onKind, rows, t }) {
  const count = kind === 'all' ? 0 : 1

  return jsxs(DropdownMenu, {
    children: [
      jsx(Tip, {
        label: count ? t('filtersActive', count) : t('filters'),
        children: jsx(DropdownMenuTrigger, {
          asChild: true,
          children: jsx(Button, {
            'aria-label': t('filters'),
            className: cn(
              'size-7 shrink-0 rounded-md text-(--ui-text-tertiary) hover:text-foreground',
              count && 'text-(--ui-accent)'
            ),
            size: 'icon-xs',
            variant: 'ghost',
            children: jsx(Codicon, { name: 'list-filter' })
          })
        })
      }),
      jsx(DropdownMenuContent, {
        align: 'end',
        children: [
          ...[
            ['all', t('anySessions')],
            ['withSessions', t('withSessions')],
            ['noSessions', t('noSessions')]
          ].map(([value, label]) =>
            jsxs(
              DropdownMenuItem,
              {
                onSelect: () => onKind(value),
                children: [
                  jsx('span', { className: 'min-w-0 flex-1', children: label }),
                  kind === value ? jsx(Codicon, { name: 'check' }) : null
                ]
              },
              `kind:${value}`
            )
          ),
          // Activity moved to the settings modal (the user, 2026-12-01). Only the
          // session axis is left: it is what this list is a list OF.
          // No profile axis here any more: the rail down the left edge IS the
          // profile filter (the user, 2026-12-01: "remove the profile list from the
          // filter button"). Two doors to one narrowing is one too many — and a
          // checklist cannot show the rollups the discs do.
        ]
      })
    ]
  })
}

/** Human schedule, in Bot Mode's own vocabulary (`hermes-bots/cron.tsx::scheduleLabel`):
 *  a pane that prints "0 6 * * *" where Bot Mode says "Daily" reads as a different job. */
function scheduleLabel(schedule) {
  const raw = String(schedule || '').trim()
  const once = /^once in (.+)$/.exec(raw)

  if (once) {
    return once[1]
  }

  const bare = /^(\d+)([mhd])$/.exec(raw)

  if (bare) {
    return `once in ${bare[1]}${bare[2]}`
  }

  const every = /^every (\d+)m$/.exec(raw)

  if (every) {
    const minutes = Number(every[1])

    if (minutes % 1440 === 0) {
      const days = minutes / 1440

      return days === 1 ? 'daily' : `every ${days} days`
    }

    if (minutes % 60 === 0) {
      const hours = minutes / 60

      return hours === 1 ? 'hourly' : `every ${hours} hours`
    }

    return `every ${minutes}m`
  }

  return raw
}

/** Relative time in BOTH directions and in the coarse unit Bots prints
 *  ("in 3 hr", "2 hr ago"). Core's `relativeTime` is not on the plugin SDK. */
const REL_TIME = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })

function relTime(targetMs, nowMs) {
  const diff = targetMs - nowMs
  const abs = Math.abs(diff)
  const sign = diff < 0 ? -1 : 1

  if (abs < 60000) {
    return REL_TIME.format(sign * Math.round(abs / 1000), 'second')
  }

  if (abs < 3600000) {
    return REL_TIME.format(sign * Math.round(abs / 60000), 'minute')
  }

  if (abs < 86400000) {
    return REL_TIME.format(sign * Math.round(abs / 3600000), 'hour')
  }

  return REL_TIME.format(sign * Math.round(abs / 86400000), 'day')
}

/** A cron timestamp as an age ("2 hr ago"); null when the job never carried one. */
function stampAge(value, nowMs) {
  const ms = value ? Date.parse(String(value)) : NaN

  return Number.isFinite(ms) ? relTime(ms, nowMs) : null
}

/* ── SCREEN: the RFB client ──────────────────────────────────────────────────
 * This pane DRIVES a profile's Bot Desktop — Start, Stop, Install, watch and
 * Take over — instead of printing "go to Bot Mode → Screen" and calling that a
 * feature. The reviewer, 2026-10-15: "The Screen tab / hero does nothing useful."
 *
 * The viewer is hand-written on purpose. A runtime-loaded plugin may import
 * exactly `@hermes/plugin-sdk` and `react` (`contrib/runtime-loader.ts` rejects
 * every other specifier), and noVNC is only within reach of core because Bot
 * Mode is BUNDLED, not loaded. So this file speaks RFB itself:
 *
 *   handshake   fixed-size, because Xvnc runs `-SecurityTypes None`
 *               (`tools/bot_desktop/rfb_filter.py`: "12-byte version, 1-byte
 *               security choice, then ClientInit (1 byte)").
 *   encodings   Raw (0) and CopyRect (1) only. CopyRect is the one cheap win —
 *               it is a memcpy inside our own canvas — while ZRLE/Tight would
 *               need their decoders. Advertising nothing else keeps the server
 *               from sending something this viewer cannot read.
 *   pacing      ONE outstanding FramebufferUpdateRequest: the next is sent only
 *               after the previous frame was painted (`ack()`), so a busy screen
 *               cannot queue megabytes behind a slow canvas.
 *
 * On the far side, `hermes_cli/web_routers/display.py` splices this profile's
 * Xvnc socket into `/api/display/ws` and runs the client stream through
 * `RfbClientFilter`, which DROPS input messages from anyone who does not hold
 * the lease. That filter is the gate; a viewer's `viewOnly` is only a hint. Its
 * lengths are fixed (SetPixelFormat 20, FramebufferUpdateRequest 10, KeyEvent 8,
 * PointerEvent 6), so every builder below must be exactly that size or the
 * parser over there desyncs and starts eating real messages.
 *
 * Integers on this wire are BIG-endian; only PIXEL data follows the negotiated
 * pixel format's own endianness. Getting that backwards yields a handshake that
 * hangs or a canvas that looks like static, and both read as "the pane is
 * broken". */

const RFB_VERSION_REPLY_38 = 'RFB 003.008\n'
const RFB_SECURITY_NONE = 1
/** ClientInit, shared desktop: the third and last fixed handshake byte. The
 *  gateway's `RfbClientFilter` counts the handshake as 12 + 1 + 1, so a client
 *  that skips this does not merely hang — it makes the bridge read the first
 *  byte of SetPixelFormat as ClientInit and desync every message after it. */
const RFB_CLIENT_INIT = new Uint8Array([1])
const RFB_ENCODING_RAW = 0
const RFB_ENCODING_COPY_RECT = 1
const RFB_DESKTOP_SIZE = -223
const RFB_CUT_TEXT_MAX = 256 * 1024

/** The pixel format WE ask for: 32bpp little-endian truecolour, 8 bits a
 *  channel. Asking for it explicitly is what makes the decoder a fixed shape. */
function rfbRequestedFormat() {
  return {
    bigEndian: false,
    blueMax: 255,
    blueShift: 0,
    bpp: 32,
    depth: 24,
    greenMax: 255,
    greenShift: 8,
    redMax: 255,
    redShift: 16,
    trueColour: true
  }
}

/** A PIXEL_FORMAT block (16 bytes; RFC 6143 §7.4). */
function rfbFormatBytes(format) {
  const out = new Uint8Array(16)
  const view = new DataView(out.buffer)

  out[0] = format.bpp
  out[1] = format.depth
  out[2] = format.bigEndian ? 1 : 0
  out[3] = format.trueColour ? 1 : 0
  view.setUint16(4, format.redMax)
  view.setUint16(6, format.greenMax)
  view.setUint16(8, format.blueMax)
  out[10] = format.redShift
  out[11] = format.greenShift
  out[12] = format.blueShift

  return out
}

function parseRfbFormat(bytes, at = 0) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + at, 16)

  return {
    bigEndian: view.getUint8(2) === 1,
    blueMax: view.getUint16(8),
    blueShift: view.getUint8(12),
    bpp: view.getUint8(0),
    depth: view.getUint8(1),
    greenMax: view.getUint16(6),
    greenShift: view.getUint8(11),
    redMax: view.getUint16(4),
    redShift: view.getUint8(10),
    trueColour: view.getUint8(3) === 1
  }
}

/** SetPixelFormat — 20 bytes: type, 3 pad, then the format. */
function rfbSetPixelFormat(format = rfbRequestedFormat()) {
  const out = new Uint8Array(20)

  out.set(rfbFormatBytes(format), 4)

  return out
}

/** SetEncodings — 4 + 4n bytes: type, 1 pad, u16 count, then i32 values. */
function rfbSetEncodings(encodings) {
  const out = new Uint8Array(4 + encodings.length * 4)
  const view = new DataView(out.buffer)

  out[0] = 2
  view.setUint16(2, encodings.length)
  encodings.forEach((encoding, index) => view.setInt32(4 + index * 4, encoding))

  return out
}

/** FramebufferUpdateRequest — 10 bytes. `incremental: false` asks for a full
 *  repaint of `rect` (the first frame); true asks for damage since the last. */
function rfbUpdateRequest(rect, incremental) {
  const out = new Uint8Array(10)
  const view = new DataView(out.buffer)

  out[0] = 3
  out[1] = incremental ? 1 : 0
  view.setUint16(2, rect.x)
  view.setUint16(4, rect.y)
  view.setUint16(6, rect.width)
  view.setUint16(8, rect.height)

  return out
}

/** KeyEvent — 8 bytes. */
function rfbKeyMessage(down, keysym) {
  const out = new Uint8Array(8)

  out[0] = 4
  out[1] = down ? 1 : 0
  new DataView(out.buffer).setUint32(4, keysym >>> 0)

  return out
}

/** PointerEvent — 6 bytes. */
function rfbPointerMessage(mask, x, y) {
  const out = new Uint8Array(6)
  const view = new DataView(out.buffer)

  out[0] = 5
  out[1] = mask & 0xff
  view.setUint16(2, x)
  view.setUint16(4, y)

  return out
}

/** The X11 keysyms this viewer can name without a keymap table. Everything
 *  printable rides its Latin-1 code point, which is exactly what X expects for
 *  ASCII (there is no per-keycode translation to do for 0x20–0xff). */
const KEYSYM_NAMES = {
  Alt: 0xffe9,
  ArrowDown: 0xff54,
  ArrowLeft: 0xff51,
  ArrowRight: 0xff53,
  ArrowUp: 0xff52,
  Backspace: 0xff08,
  CapsLock: 0xffe5,
  ContextMenu: 0xff67,
  Control: 0xffe3,
  Delete: 0xffff,
  End: 0xff57,
  Enter: 0xff0d,
  Escape: 0xff1b,
  Home: 0xff50,
  Insert: 0xff63,
  Meta: 0xffe7,
  NumLock: 0xff7f,
  PageDown: 0xff56,
  PageUp: 0xff55,
  Pause: 0xff13,
  PrintScreen: 0xff61,
  ScrollLock: 0xff14,
  Shift: 0xffe1,
  Tab: 0xff09
}

const KEYSYM_CODES = {
  NumpadAdd: 0xffab,
  NumpadDecimal: 0xffae,
  NumpadDivide: 0xffaf,
  NumpadEnter: 0xff8d,
  NumpadMultiply: 0xffaa,
  NumpadSubtract: 0xffad
}

/** One DOM key → one keysym, or 0 when this viewer cannot name it. `code` is
 *  consulted only where `key` is ambiguous (numpad, F-keys). */
function keysymFor(key, code) {
  if (Object.hasOwn(KEYSYM_NAMES, key)) {
    return KEYSYM_NAMES[key]
  }

  if (Object.hasOwn(KEYSYM_CODES, code)) {
    return KEYSYM_CODES[code]
  }

  if (/^Numpad[0-9]$/.test(code)) {
    return 0xffb0 + Number(code.slice(-1))
  }

  if (/^F([1-9]|1[0-2])$/.test(key)) {
    return 0xffbe + (Number(key.slice(1)) - 1)
  }

  // A printable character: its code point IS the keysym up to Latin-1. Beyond
  // that it would need the Unicode→keysym table; 0 sends nothing, which is
  // honest (the key is dropped) instead of sending a DIFFERENT key.
  if (key.length === 1 && key.codePointAt(0) < 0x100) {
    return key.codePointAt(0)
  }

  return 0
}

/** Modifier keysyms an event carries, in a fixed X order. */
const RFB_MODIFIERS = [
  ['ctrlKey', 0xffe3],
  ['altKey', 0xffe9],
  ['metaKey', 0xffe7],
  ['shiftKey', 0xffe1]
]

/** The keysyms to send for one key event, in wire order. A press sends the
 *  modifiers it needs and then the key; a release sends the key and then drops
 *  the modifiers — noVNC's order, and the one that keeps a stuck modifier from
 *  holding the bot's keyboard hostage after a focus change. */
function keysymsForEvent(event, down) {
  const key = keysymFor(String(event?.key || ''), String(event?.code || ''))

  if (!key) {
    return []
  }

  const modifiers = RFB_MODIFIERS.filter(([flag]) => event?.[flag]).map(([, keysym]) => keysym)

  return down ? [...modifiers, key] : [key, ...modifiers.reverse()]
}

/** DOM button bits → RFB mask bits. They disagree: DOM is 1 left / 2 right /
 *  4 middle, RFB is 1 left / 2 middle / 4 right. */
function pointerMaskFor(buttons) {
  const value = Number(buttons) || 0

  return (value & 1) | ((value & 4) >>> 1) | ((value & 2) << 1)
}

/** A wheel tick as RFB's transient masks: bit 3 up, bit 4 down. Xvnc reads the
 *  press (and the release that follows) as one scroll step. */
function wheelMaskFor(deltaY) {
  if (!deltaY) {
    return 0
  }

  return deltaY < 0 ? 8 : 16
}

/** Raw rectangle → RGBA. Writes straight into the canvas' own pixel array
 *  (`stride` bytes per row) and returns how many wire bytes it consumed.
 *  Pure: bytes in, pixels out — which is how the harness proves the decoder
 *  without a screen. `pixels` is a typed array (the canvas ImageData's data). */
function decodeRawRect(bytes, at, format, pixels, targetAt, rectWidth, rectHeight, stride) {
  const step = Math.max(1, Math.ceil(format.bpp / 8))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const redScale = format.redMax ? 255 / format.redMax : 0
  const greenScale = format.greenMax ? 255 / format.greenMax : 0
  const blueScale = format.blueMax ? 255 / format.blueMax : 0
  let cursor = at

  for (let row = 0; row < rectHeight; row += 1) {
    let to = targetAt + row * stride

    for (let column = 0; column < rectWidth; column += 1) {
      let value

      if (step === 4) {
        value = view.getUint32(cursor, !format.bigEndian)
      } else if (step === 2) {
        value = view.getUint16(cursor, !format.bigEndian)
      } else {
        value = view.getUint8(cursor)
      }

      pixels[to] = ((value >>> format.redShift) & format.redMax) * redScale
      pixels[to + 1] = ((value >>> format.greenShift) & format.greenMax) * greenScale
      pixels[to + 2] = ((value >>> format.blueShift) & format.blueMax) * blueScale
      pixels[to + 3] = 255
      cursor += step
      to += 4
    }
  }

  return cursor - at
}

/** CopyRect inside the pixel array we already hold. Goes through a staging copy
 *  because source and destination MAY overlap — scrolling is exactly that — and
 *  a naive in-place copy smears the rows it is about to read. */
function copyRectRegion(pixels, stride, region) {
  const { destX, destY, height, sourceX, sourceY, width } = region
  const staging = new Uint8ClampedArray(width * height * 4)

  for (let row = 0; row < height; row += 1) {
    const from = (sourceY + row) * stride + sourceX * 4

    staging.set(pixels.subarray(from, from + width * 4), row * width * 4)
  }

  for (let row = 0; row < height; row += 1) {
    pixels.set(staging.subarray(row * width * 4, (row + 1) * width * 4), (destY + row) * stride + destX * 4)
  }
}

/** ServerInit: u16 width, u16 height, 16-byte pixel format, u32 name length. */
function parseServerInit(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, 24)

  return {
    format: parseRfbFormat(bytes, 4),
    height: view.getUint16(2),
    nameLength: view.getUint32(20),
    width: view.getUint16(0)
  }
}

/** Is this 4-byte head a plausible ServerInit (width + height)? Used for the
 *  one ambiguity in the handshake: after a security type of None some servers
 *  send SecurityResult and some go straight to ServerInit, and a real desktop
 *  never has a zero width or height. Testing the bytes beats a version table. */
function looksLikeServerInit(head) {
  const view = new DataView(head.buffer, head.byteOffset, 4)
  const width = view.getUint16(0)
  const height = view.getUint16(2)

  return width > 0 && height > 0 && width <= 32767 && height <= 32767
}

/** The wire pump. Feed it bytes; it drives the handshake, decodes frames into
 *  the pixel array the caller owns, and asks for exactly one update at a time.
 *
 *  `onSize({width, height})` must return the pixel array to draw into (the
 *  canvas' `ImageData.data`); `onFramebuffer({rects})` is the caller's cue to
 *  paint, after which it calls `ack()` — the backpressure pair. `send(bytes)`
 *  pushes to the socket. */
function createRfbStream({ onFramebuffer, onNote, onSize, send }) {
  const stream = {
    ack,
    feed,
    note: '',
    pixels: null,
    sent: 0,
    size: { height: 0, width: 0 },
    state: 'version'
  }
  const requested = rfbRequestedFormat()
  let buffer = new Uint8Array(0)
  let format = requested
  let width = 0
  let height = 0
  let awaiting = false
  let pendingRects = 0
  let rectsThisFrame = []
  let drewThisFrame = false

  function append(chunk) {
    const next = new Uint8Array(buffer.length + chunk.length)

    next.set(buffer)
    next.set(chunk, buffer.length)
    buffer = next
  }

  function take(count) {
    const slice = buffer.slice(0, count)

    buffer = buffer.slice(count)

    return slice
  }

  function fail(note) {
    stream.state = 'dead'
    stream.note = note
    onNote?.(note)
  }

  function push(bytes) {
    stream.sent += 1
    send(bytes)
  }

  function requestFrame(incremental) {
    if (stream.state !== 'ready' || awaiting) {
      return
    }

    awaiting = true
    push(rfbUpdateRequest({ height, width, x: 0, y: 0 }, incremental))
  }

  /** Called by the caller once the emitted frame is PAINTED. This, not a timer,
   *  is what asks for the next update — the whole backpressure story. */
  function ack() {
    awaiting = false
    requestFrame(true)
  }

  /** One handshake step. Returns false when more bytes are needed. */
  function stepHandshake() {
    if (stream.state === 'version') {
      if (buffer.length < 12) {
        return false
      }

      const greeting = String.fromCharCode(...take(12))

      if (!greeting.startsWith('RFB 003.')) {
        fail('the view sent something that is not RFB')

        return false
      }

      const minor = Number(greeting.slice(8, 11)) || 8

      stream.minor = minor

      if (minor < 7) {
        // A 3.3 screen decides the security type itself and expects ClientInit
        // where a 3.7+ client sends its choice — 13 handshake bytes, against
        // the 14 `RfbClientFilter` counts. There is no honest way to splice it,
        // so say that instead of hanging on a socket that will never answer.
        fail(`this screen speaks RFB 3.${minor}, and the gateway bridge splices 3.8 only`)

        return false
      }

      push(new TextEncoder().encode(RFB_VERSION_REPLY_38))
      stream.state = 'security'

      return true
    }

    if (stream.state === 'security') {
      if (buffer.length < 1) {
        return false
      }

      const count = take(1)[0]

      if (count === 0) {
        if (buffer.length < 4) {
          return false
        }

        const length = new DataView(take(4).buffer).getUint32(0)

        if (buffer.length < length) {
          return false
        }

        fail(`the screen refused the view: ${String.fromCharCode(...take(length)).trim()}`)

        return false
      }

      if (buffer.length < count) {
        return false
      }

      const types = Array.from(take(count))

      if (!types.includes(RFB_SECURITY_NONE)) {
        fail('the screen asks for authentication this pane cannot supply')

        return false
      }

      push(new Uint8Array([RFB_SECURITY_NONE]))
      stream.state = 'securityResult'

      return true
    }

    if (stream.state === 'securityResult') {
      if (buffer.length < 4) {
        return false
      }

      const head = buffer.slice(0, 4)
      const result = new DataView(head.buffer, head.byteOffset, 4).getUint32(0)
      // A server that sends no SecurityResult goes straight to ServerInit, whose
      // first four bytes are width+height — and a real desktop is never 0×0.
      const withoutResult = result !== 0 && looksLikeServerInit(head)

      if (result !== 0 && !withoutResult) {
        fail('the screen refused the view')

        return false
      }

      if (!withoutResult) {
        take(4)
      }

      // ClientInit, ALWAYS, and before we wait for ServerInit: the server will
      // not send one until it has this byte, and the bridge's filter has already
      // budgeted for it (12 + 1 + 1 handshake bytes).
      push(RFB_CLIENT_INIT)
      stream.state = 'init'

      return true
    }

    if (stream.state === 'init') {
      if (buffer.length < 24) {
        return false
      }

      const init = parseServerInit(buffer)

      if (buffer.length < 24 + init.nameLength) {
        return false
      }

      take(24 + init.nameLength)
      width = init.width
      height = init.height
      format = init.format
      stream.size = { height, width }
      stream.pixels = onSize?.({ height, width }) || null
      push(rfbSetPixelFormat(requested))
      push(rfbSetEncodings([RFB_ENCODING_RAW, RFB_ENCODING_COPY_RECT]))
      stream.state = 'ready'
      requestFrame(false)

      return true
    }

    return false
  }

  /** One rectangle of the message already being read. Consumes from `buffer`
   *  only once the WHOLE rect is here: a half-decoded rectangle cannot be
   *  replayed later, and eating its header twice would desync the stream. */
  function stepRect() {
    if (buffer.length < 12) {
      return false
    }

    const head = new DataView(buffer.buffer, buffer.byteOffset, 12)
    const x = head.getUint16(0)
    const y = head.getUint16(2)
    const rectWidth = head.getUint16(4)
    const rectHeight = head.getUint16(6)
    const encoding = head.getInt32(8)

    if (encoding === RFB_ENCODING_RAW) {
      const needed = 12 + rectWidth * rectHeight * Math.max(1, Math.ceil(format.bpp / 8))

      if (buffer.length < needed) {
        return false
      }

      const message = take(needed)

      if (stream.pixels) {
        decodeRawRect(message, 12, format, stream.pixels, y * width * 4 + x * 4, rectWidth, rectHeight, width * 4)
      }

      rectsThisFrame.push({ height: rectHeight, width: rectWidth, x, y })
      drewThisFrame = true

      return true
    }

    if (encoding === RFB_ENCODING_COPY_RECT) {
      if (buffer.length < 16) {
        return false
      }

      const tail = new DataView(buffer.buffer, buffer.byteOffset + 12, 4)

      if (stream.pixels) {
        copyRectRegion(stream.pixels, width * 4, {
          destX: x,
          destY: y,
          height: rectHeight,
          sourceX: tail.getUint16(0),
          sourceY: tail.getUint16(2),
          width: rectWidth
        })
      }

      take(16)
      rectsThisFrame.push({ height: rectHeight, width: rectWidth, x, y })
      drewThisFrame = true

      return true
    }

    if (encoding === RFB_DESKTOP_SIZE) {
      // An unprompted resize: the new width/height ride x/y and the rect itself
      // is empty. Re-allocating the pixel array here is what keeps every later
      // rectangle aligned — the only other honest option is to drop the view.
      take(12)
      width = x || width
      height = y || height
      stream.size = { height, width }
      stream.pixels = onSize?.({ height, width }) || stream.pixels

      return true
    }

    fail(`the screen sent encoding ${encoding}, which this viewer does not speak`)

    return false
  }

  /** One server message. `pendingRects` carries a partially-read
   *  FramebufferUpdate across feeds: a frame arrives in many WebSocket chunks,
   *  and its rect count must not be re-read when the next chunk lands. */
  function stepMessage() {
    if (pendingRects) {
      while (pendingRects > 0) {
        if (!stepRect()) {
          return false
        }

        pendingRects -= 1
      }

      if (drewThisFrame) {
        onFramebuffer?.({ rects: rectsThisFrame, height, width })
      }

      rectsThisFrame = []
      drewThisFrame = false

      return true
    }

    const type = buffer[0]

    if (type === 0) {
      if (buffer.length < 4) {
        return false
      }

      pendingRects = new DataView(buffer.buffer, buffer.byteOffset, 4).getUint16(2)
      take(4)

      if (!pendingRects) {
        return true
      }

      return stepMessage()
    }

    if (type === 1) {
      if (buffer.length < 6) {
        return false
      }

      const count = new DataView(buffer.buffer, buffer.byteOffset, 6).getUint16(4)

      if (buffer.length < 6 + count * 6) {
        return false
      }

      take(6 + count * 6)

      return true
    }

    if (type === 2) {
      take(1)

      return true
    }

    if (type === 3) {
      if (buffer.length < 8) {
        return false
      }

      const length = new DataView(buffer.buffer, buffer.byteOffset, 8).getUint32(4)

      if (length > RFB_CUT_TEXT_MAX) {
        fail('the screen sent a clipboard payload larger than this viewer accepts')

        return false
      }

      if (buffer.length < 8 + length) {
        return false
      }

      take(8 + length)

      return true
    }

    fail(`the screen sent message type ${type}, which this viewer does not speak`)

    return false
  }

  function pump() {
    while (stream.state !== 'dead') {
      if (stream.state !== 'ready') {
        if (!stepHandshake()) {
          return
        }

        continue
      }

      if (!buffer.length) {
        return
      }

      const before = buffer.length

      if (!stepMessage()) {
        return
      }

      if (buffer.length === before) {
        return
      }
    }
  }

  function feed(chunk) {
    if (stream.state === 'dead') {
      return
    }

    append(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk))
    pump()
  }

  return stream
}

/* ── SCREEN: verbs, lease and the live session ─────────────────────────────── */

/** What this profile's screen offers, from one `display.status` snapshot. Pure,
 *  so the harness can pin every tone without a gateway. */
function screenVerbState(status, unavailable) {
  const supported = Boolean(status?.supported)
  const installed = Boolean(status?.installed)
  const running = Boolean(status?.running)

  return {
    blocker: String(status?.blocker || ''),
    canInstall: supported && !installed,
    canStart: installed && !running,
    canStop: running,
    installable: supported,
    running,
    tone: screenTone(status, unavailable || null)
  }
}

/** What a closed view socket means. `reobserve: true` is the retry that needs a
 *  FRESH ticket — the display ticket is single-use and dies in 30 s, so a
 *  reconnect without one is a guaranteed 4401 loop. */
function screenCloseVerdict(code, reason) {
  if (code === 4000) {
    return { mode: 'watch', note: 'control-taken', reobserve: true }
  }

  if (code === 4001) {
    return { mode: 'stopped', note: 'the screen stopped', reobserve: false }
  }

  if (code === 4401) {
    return { mode: 'connecting', note: 'the view ticket expired', reobserve: true }
  }

  if (code === 4403) {
    return { mode: 'error', note: String(reason || '') || 'the gateway refused the view', reobserve: false }
  }

  if (code === 1003) {
    return { mode: 'error', note: 'the gateway refused a non-binary view', reobserve: false }
  }

  if (code === 1000 || code === 1001) {
    return { mode: 'idle', note: '', reobserve: false }
  }

  return { mode: 'error', note: String(reason || '') || `the view closed (${code})`, reobserve: false }
}

/** Does THIS window hold the lease? The gateway names the holder by hash only
 *  (the raw viewer id is a capability and never travels), so a human lease
 *  whose hash is not ours belongs to somebody else. */
function leaseHeldBy(lease, hash) {
  return Boolean(lease && lease.holder === 'human' && hash && lease.viewer_hash === hash)
}

/** `viewer_hash` the way the lease broadcasts it: the first 12 hex digits of
 *  sha256(viewer_id). The same shape Bot Mode computes, for the same reason. */
async function viewerHashOf(viewerId) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(viewerId || '')))

  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').slice(0, 12)
}

/** The RFB socket URL for a profile, ticket and all. `resolveSiblingWsUrl`
 *  rides the same authenticated origin as the chat socket; the gateway's own
 *  `?ticket=` is stripped because the display bridge authenticates on its OWN
 *  single-use ticket (spending one credential twice is how a view 401s). */
async function screenSocketUrl(profile, ticket) {
  const base = await resolveSiblingWsUrl({ profile }, '/api/display/ws', { stripGatewayCredential: true })

  return `${base}${base.includes('?') ? '&' : '?'}display_ticket=${encodeURIComponent(ticket)}`
}

/** Bots' portal tone (`screen-portal.tsx::portalTone`), minus the lease half
 *  this window can never hold: a plugin pane never attaches a screen viewer,
 *  so a human holding the lease reads as "someone has control", never "you". */
function screenTone(status, unavailable) {
  if (unavailable) {
    return 'unavailable'
  }

  if (!status) {
    return 'unknown'
  }

  if (!status.supported) {
    return 'unsupported'
  }

  if (!status.installed) {
    return 'missing'
  }

  if (!status.running) {
    return 'off'
  }

  return status.lease?.holder === 'human' ? 'other' : 'live'
}

/** A `display.*` method-not-found is a settled answer (this Hermes has no
 *  Screen at all), not an offline bot: the hero disappears instead of sitting
 *  in "connecting" forever. Same test as the SDK's `isDisplayUnavailable`. */
function displayMissing(error) {
  if (error?.code === -32601) {
    return true
  }

  return /method not found|method-not-found/i.test(String(error?.message || ''))
}

/** The live thumbnail: one JPEG every few seconds while the screen runs, kept
 *  up through a failed refresh but dimmed past the third miss, so a dead
 *  gateway cannot keep looking live. Frames stop arriving while a human holds
 *  the lease — a deliberate answer (`suppressed`), not a stale one. */
function ScreenHero({ profile }) {
  const t = usePluginI18n(ID)
  const status = useQuery({
    queryKey: [ID, 'screen', profile],
    queryFn: () => host.request('display.status', { profile }),
    refetchInterval: 15000,
    retry: false,
    staleTime: 5000
  })
  const tone = screenTone(status.data || null, displayMissing(status.error))
  const live = tone === 'live' || tone === 'other'
  const frame = useQuery({
    queryKey: [ID, 'screen-frame', profile],
    queryFn: () => host.request('display.thumbnail', { profile }),
    enabled: live,
    refetchInterval: 4000,
    retry: false,
    staleTime: 1500
  })

  // No screen to offer, or none this Hermes can address: the hero is absent
  // rather than an empty black box (Bot Mode makes the same call).
  if (tone === 'unsupported' || tone === 'unavailable') {
    return null
  }

  const suppressed = frame.data?.suppressed === 'human_has_control'
  const dataUrl = live && !suppressed ? frame.data?.data_url || null : null
  const stale = Boolean(dataUrl) && timestampStale(frame)
  // Withheld beats every tone caption: the screen IS running, but the frame is
  // deliberately not ours to show, and "Live" over a blank box would lie.
  const caption = suppressed ? t('screenHidden') : t(screenCaptionKey(tone))

  return jsx(
    'button',
    {
      'aria-label': `${t('screenTitle')}: ${t(screenCaptionKey(tone))}`,
      className:
        'group relative block w-full overflow-hidden rounded-lg border border-(--ui-stroke-secondary) bg-black text-left transition-colors hover:border-(--ui-stroke-primary, var(--ui-stroke-secondary))',
      onClick: () => openScreenPane(profile, t('screenTitle')),
      style: { aspectRatio: '16 / 10' },
      type: 'button',
      children: dataUrl
        ? jsx('img', {
            alt: '',
            className: stale
              ? 'absolute inset-0 size-full object-cover opacity-40 grayscale'
              : 'absolute inset-0 size-full object-cover',
            src: dataUrl
          })
        : jsxs('span', {
            className:
              'absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.08),transparent_70%)]',
            children: [
              jsx(Codicon, { className: 'text-[2.25rem] text-white/30', name: TONE_ICON[tone] }, 'glyph'),
              jsx('span', {
                className: 'absolute bottom-1.5 left-2 text-[0.75rem] text-white/70',
                children: caption
              }, 'caption')
            ]
          })
    }
  )
}

const TONE_ICON = {
  live: 'device-desktop',
  human: 'record-keys',
  other: 'eye',
  off: 'debug-stop',
  missing: 'cloud-download',
  unsupported: 'circle-slash',
  unavailable: 'circle-slash',
  unknown: 'loading'
}

const SCREEN_CAPTION = {
  live: 'screenLive',
  other: 'screenOther',
  off: 'screenOff',
  missing: 'screenMissing',
  unknown: 'screenConnecting',
  human: 'screenOther',
  unsupported: 'screenMissing',
  unavailable: 'screenOff'
}

function screenCaptionKey(tone) {
  return SCREEN_CAPTION[tone] || 'screenConnecting'
}

/** Is the frame on screen older than the poll? A failed refresh keeps the last
 *  good JPEG up, and the hero dims it rather than pretending it is current. */
function timestampStale(frame) {
  return Boolean(frame.error && !frame.isPending)
}

/** The Screen viewer this plugin offers: the same profile's Bot Desktop, live
 *  and drivable, in its own workspace tab. Each pane owns its own lease holder,
 *  so two tabs of this pane are two viewers — and taking over in one evicts the
 *  other, which is exactly what `display.lease` reports (The reviewer, 2026-10-15:
 *  "make Personae able to START/STOP/TAKE OVER the screen itself"). */
const screenTabs = new Map()

/** Where "back" goes, from the app's own focus atoms. The DURABLE id is the one
 *  `openSession` takes — `activeSessionId` is a runtime id, and a runtime id
 *  handed back to a reopen resolves to nothing. Pure, so the harness pins the
 *  precedence instead of leaving it to reading order. */
function screenBackTarget(state, fallbackProfile) {
  const id = String(state?.focusedStoredSessionId || state?.activeSessionId || '').trim()

  if (!id) {
    return null
  }

  return { id, profile: String(state?.focusedSessionProfile || fallbackProfile || '') }
}

/** Front the session the user was reading when they opened this tab. A tab that
 *  takes the chat area must not be a one-way door (The reviewer, 2026-10-16: "I didn't
 *  really have a way to come back to this chat"). */
function screenBackToSession(target) {
  if (!target?.id || typeof host.openSession !== 'function') {
    return false
  }

  host.openSession(target.id, target.profile ? { profile: target.profile } : {})

  return true
}

/** Close this profile's Screen tab from inside the pane — the same teardown the
 *  tab strip's ✕ and ⌘W run (the disposer `openWorkspace` returned). */
function closeScreenPane(profile) {
  const entry = screenTabs.get(profile)

  if (!entry) {
    return false
  }

  entry.close()

  return true
}

function openScreenPane(profile, label) {
  if (typeof host.openWorkspace !== 'function') {
    return
  }

  if (screenTabs.has(profile)) {
    host.revealPane(`plugin-workspace:${ID}:screen:${profile}`)

    return
  }

  // Captured at the CLICK, before the tab fronts: whatever was focused then is
  // the surface the user is giving up, and it is the only honest answer to
  // "back to where?".
  const back = screenBackTarget(
    {
      activeSessionId: host.state?.activeSessionId?.get?.() || null,
      focusedSessionProfile: host.state?.focusedSessionProfile?.get?.() || '',
      focusedStoredSessionId: host.state?.focusedStoredSessionId?.get?.() || null
    },
    profile
  )

  // `surface: 'tool-panel'` is the 1.0 shell's right-hand panel, beside Overview,
  // Files, Terminal and Browser — where a "show me this profile's screen" pane
  // belongs. The classic shell ignores it and opens a main workspace tab, which
  // is the same thing it always did.
  const close = host.openWorkspace(`${ID}:screen:${profile}`, {
    surface: 'tool-panel',
    title: `${profile} · ${label}`,
    minWidth: '28rem',
    onClose: () => screenTabs.delete(profile),
    render: () => jsx(ScreenView, { back, onClose: () => closeScreenPane(profile), profile })
  })

  screenTabs.set(profile, { back, close })
}

/* ── SCREEN: the pane ──────────────────────────────────────────────────────── */

/** The install stream, as MODULE state. A package manager runs for minutes and
 *  the events arrive whatever the pane is doing, so the log lives outside React
 *  and the pane simply reads it — losing the log because the tab closed would be
 *  a lie about what happened on the host. */
const $screenInstall = atom({ lines: [], running: false })

function resetScreenInstall() {
  $screenInstall.set({ lines: [], running: false })
}

function noteScreenInstallLog(payload) {
  const state = $screenInstall.get()

  $screenInstall.set({ lines: [...state.lines, { text: String(payload?.line || '') }].slice(-80), running: true })
}

function noteScreenInstallDone(payload) {
  const state = $screenInstall.get()

  $screenInstall.set({
    lines: [...state.lines, { key: Number(payload?.code) ? 'screenInstallFailed' : 'screenInstallDone' }].slice(-80),
    running: false
  })
}

/** Stopping a screen a HUMAN holds is a QUESTION, not a verb: the gateway
 *  refuses the polite stop while any human holds the lease, so the pane has to
 *  ask and then `force` it. Returns the i18n key of the question, or '' when a
 *  plain Stop is enough — and which human holds only changes the WORDING, never
 *  whether the question is asked. (Asking only about somebody ELSE is how the
 *  pane offered the user a stop that the server could not honour: HE held the
 *  lease, so the polite stop was refused and no force path was offered.) */
function screenStopQuestion(status, hash) {
  const lease = status?.lease || null

  if (lease?.holder !== 'human') {
    return ''
  }

  return leaseHeldBy(lease, hash) ? 'screenStopForceSelf' : 'screenStopForce'
}

/** One mounted Screen pane's live state. Held in a ref, never in React state:
 *  the RFB pump and its socket must survive every re-render untouched. */
function createScreenSession() {
  return {
    attaching: false,
    closing: false,
    frames: 0,
    hash: '',
    held: new Set(),
    image: null,
    retries: 0,
    socket: null,
    stream: null,
    viewerId: ''
  }
}

function screenSend(session, bytes) {
  try {
    session?.socket?.send?.(bytes)
  } catch {
    // A dying socket drops the keystroke, never the pane: the close handler is
    // what repaints, and there is nobody to catch an exception for here.
    return false
  }

  return true
}

/** A new ImageData for a framebuffer size, and the array the decoder writes
 *  into. Returns null when there is no canvas yet — the caller treats that as
 *  "decode nothing, still keep the stream aligned". */
function allocateCanvas(canvas, session, size) {
  const context = canvas?.getContext?.('2d')

  if (!context || !size?.width || !size?.height) {
    session.image = null

    return null
  }

  canvas.width = size.width
  canvas.height = size.height
  session.image = context.createImageData(size.width, size.height)

  return session.image.data
}

/** Paint the rectangles of one update and ACK it — the ack is what asks for the
 *  next update, so a pane that paints slowly also receives slowly instead of
 *  queueing frames it will never draw. */
function paintScreenFrame(canvas, session, frame) {
  const context = canvas?.getContext?.('2d')

  if (context && session.image && frame?.rects?.length) {
    const left = Math.max(0, Math.min(...frame.rects.map(rect => rect.x)))
    const top = Math.max(0, Math.min(...frame.rects.map(rect => rect.y)))
    const right = Math.min(session.image.width, Math.max(...frame.rects.map(rect => rect.x + rect.width)))
    const bottom = Math.min(session.image.height, Math.max(...frame.rects.map(rect => rect.y + rect.height)))

    if (right > left && bottom > top) {
      context.putImageData(session.image, 0, 0, left, top, right - left, bottom - top)
    }
  }

  session.frames += 1
  session.stream?.ack()
}

/** Push every held key back up before losing the socket or the lease: a keydown
 *  we forwarded and never released holds that key down on the bot's keyboard
 *  until something else presses it. */
function releaseHeldKeys(session) {
  if (!session?.held?.size) {
    return 0
  }

  const count = session.held.size

  session.held.forEach(keysym => screenSend(session, rfbKeyMessage(false, keysym)))
  session.held.clear()

  return count
}

function detachScreen(session, onNote) {
  if (!session) {
    return
  }

  releaseHeldKeys(session)
  session.closing = true
  session.attaching = false

  try {
    session.socket?.close?.(1000, 'pane closed')
  } catch {
    session.socket = null
  }

  session.socket = null
  session.stream = null
  session.image = null
  onNote?.({ controlling: false, mode: 'idle', note: '', watching: false })
}

/** Mint a ticket, open the RFB socket and start the pump. Resolves with the
 *  session either way — a refused view is a NOTE, not a rejected promise the
 *  caller has to remember to catch. */
async function attachScreen(session, api) {
  if (session.attaching || session.socket) {
    return session
  }

  session.attaching = true
  api.patch({ mode: 'connecting', note: '' })

  try {
    const observed = await host.request('display.observe', { profile: api.profile })

    session.viewerId = String(observed?.viewer_id || '')
    session.hash = await viewerHashOf(session.viewerId)

    const socket = new WebSocket(await screenSocketUrl(api.profile, observed?.ticket))

    socket.binaryType = 'arraybuffer'
    session.socket = socket
    session.stream = createRfbStream({
      onFramebuffer: frame => paintScreenFrame(api.canvas(), session, frame),
      onNote: note => {
        // A protocol failure is a settled answer, not a blip: say it, and close
        // the socket WITHOUT letting the close handler repaint over the reason.
        session.attaching = false
        session.failed = true
        api.patch({ mode: 'error', note })

        try {
          session.socket?.close?.(1000, 'view failed')
        } catch {
          session.socket = null
        }
      },
      onSize: size => allocateCanvas(api.canvas(), session, size),
      send: bytes => screenSend(session, bytes)
    })

    socket.onmessage = event => session.stream?.feed(new Uint8Array(event.data))
    socket.onerror = () => session.attaching = false
    socket.onclose = event => {
      const verdict = screenCloseVerdict(event?.code, event?.reason)
      // A close WE caused — the pane unmounting, the profile switching, a view
      // that already reported its own failure — must not repaint the pane with
      // a verdict about a socket the user never saw.
      const deliberate = session.closing || session.failed

      session.attaching = false
      session.closing = false
      session.failed = false
      session.socket = null
      session.stream = null
      releaseHeldKeys(session)

      if (deliberate) {
        return
      }

      api.patch({
        controlling: false,
        mode: verdict.mode,
        note: verdict.note === 'control-taken' ? 'control-taken' : verdict.note,
        watching: false
      })

      // A single-use ticket expires in 30 s, so a reconnect that needs one has
      // to mint a new one; two attempts, then the pane stops retrying and says
      // what happened instead of looping in the dark.
      if (verdict.reobserve && session.retries < 2) {
        session.retries += 1
        setTimeout(() => attachScreen(session, api), 400)
      }
    }

    session.retries = 0
    api.patch({ mode: 'watching', note: '', watching: true })
  } catch (error) {
    session.attaching = false
    session.socket = null
    session.stream = null
    api.patch({ mode: 'error', note: String(error?.message || error || 'the view could not be opened') })
  }

  return session
}

async function screenLease(session, api, action) {
  // Each verb sends EXACTLY its own fields. Params models are `extra="forbid"`
  // and the dispatcher answers 4000 for an unknown key (`contracts/registry.py`
  // `validate_params`), and `reason` belongs to ACQUIRE only — release takes
  // `viewer_id`/`force`. One shared param object is how a working Take over sits
  // beside a Hand back that never leaves the client.
  const params =
    action === 'take'
      ? { profile: api.profile, reason: 'Perso', viewer_id: session.viewerId }
      : { profile: api.profile, viewer_id: session.viewerId }

  const result = await host.request(action === 'take' ? 'display.lease.acquire' : 'display.lease.release', params)

  if (action === 'take') {
    return leaseHeldBy(result?.lease, session.hash)
  }

  releaseHeldKeys(session)

  return false
}

/** The params `display.stop` takes: `force` and the profile, nothing else (the
 *  same `extra="forbid"` wire that turned a shared `reason` into a 4000 on
 *  release). Pure, so the harness pins the key set. */
function screenStopParams(profile, force) {
  return { force: Boolean(force), profile }
}

/** One key event from the canvas. Forwarded ONLY while this window holds the
 *  lease — the bridge drops input from everyone else anyway, so sending it
 *  would only lie to the user about who is typing. */
function forwardKey(session, event, down) {
  const keysyms = keysymsForEvent(event, down)

  if (!keysyms.length) {
    return false
  }

  event.preventDefault()
  keysyms.forEach(keysym => {
    if (down) {
      session.held.add(keysym)
    } else {
      session.held.delete(keysym)
    }

    screenSend(session, rfbKeyMessage(down, keysym))
  })

  return true
}

/** A pointer position in framebuffer coordinates, from a DOM event on a scaled
 *  canvas. The canvas is CSS-scaled to the pane's width, so the ratio is what
 *  maps a click to the pixel the bot sees. */
function screenPointer(session, canvas, event) {
  const rect = canvas?.getBoundingClientRect?.()

  if (!rect?.width || !session.image) {
    return null
  }

  return {
    mask: pointerMaskFor(event.buttons),
    x: Math.max(0, Math.min(session.image.width - 1, Math.round(((event.clientX - rect.left) / rect.width) * session.image.width))),
    y: Math.max(0, Math.min(session.image.height - 1, Math.round(((event.clientY - rect.top) / rect.height) * session.image.height)))
  }
}

/** The Screen tab, in full: what this profile's screen IS, the verbs that change
 *  it, and the live view you can drive. */
function ScreenView({ back, onClose, profile }) {
  const t = usePluginI18n(ID)
  const canvasRef = useRef(null)
  const sessionRef = useRef(null)
  const apiRef = useRef(null)
  const [view, setView] = useState({ controlling: false, mode: 'idle', note: '', watching: false })
  const [busy, setBusy] = useState('')
  const [confirmStop, setConfirmStop] = useState(false)
  const installState = useValue($screenInstall)

  apiRef.current = {
    canvas: () => canvasRef.current,
    patch: changes => setView(previous => ({ ...previous, ...changes })),
    profile
  }

  if (!sessionRef.current) {
    sessionRef.current = createScreenSession()
  }

  const session = sessionRef.current
  const statusKey = [ID, 'screen', profile]
  const status = useQuery({
    queryKey: statusKey,
    queryFn: () => host.request('display.status', { profile }),
    refetchInterval: 15000,
    retry: false,
    staleTime: 5000
  })
  const verbs = screenVerbState(status.data || null, displayMissing(status.error))
  const lease = status.data?.lease || null
  const stopQuestion = screenStopQuestion(status.data, session.hash)
  const report = (error, fallback) => {
    const note = String(error?.message || error || fallback || '')

    apiRef.current.patch({ mode: 'error', note: note || fallback })

    return note
  }
  const refresh = () => queryClient.invalidateQueries({ queryKey: statusKey })

  // The gateway is the authority on who holds the lease: the event only says
  // SOMETHING changed (its payload names a profile home key, not a profile), so
  // it triggers a refetch and `display.status` decides.
  useEffect(() => {
    const offLease = host.onEvent?.('display.lease', refresh)

    return () => offLease?.()
  }, [profile])

  useEffect(() => {
    if (!lease) {
      return
    }

    setView(previous => {
      if (!previous.controlling || leaseHeldBy(lease, session.hash)) {
        return previous
      }

      return {
        ...previous,
        controlling: false,
        mode: previous.mode === 'error' ? previous.mode : 'watch',
        note: lease.holder === 'human' ? 'control-taken' : ''
      }
    })
  }, [lease?.epoch, lease?.holder, lease?.viewer_hash])

  // Running ⇒ the pane watches by itself. That is the whole point of a Screen
  // tab: opening it should not still need a click before anything is visible.
  useEffect(() => {
    if (verbs.running) {
      attachScreen(session, apiRef.current)
    } else {
      detachScreen(session, apiRef.current.patch)
    }
  }, [verbs.running, profile])

  useEffect(() => () => detachScreen(session, () => undefined), [])

  useEffect(() => {
    const offLog = host.onEvent?.('display.install.log', noteScreenInstallLog)
    const offDone = host.onEvent?.('display.install.done', payload => {
      noteScreenInstallDone(payload)
      refresh()
    })

    return () => {
      offLog?.()
      offDone?.()
    }
  }, [profile])

  const run = async (verb, work) => {
    setBusy(verb)

    try {
      await work()
    } catch (error) {
      report(error, t('screenFailed'))
    } finally {
      setBusy('')
    }
  }

  const start = () => run('start', async () => {
    await host.request('display.start', { profile })
    refresh()
  })

  const stop = force => run('stop', async () => {
    setConfirmStop(false)
    await host.request('display.stop', screenStopParams(profile, force))
    refresh()
  })

  const install = () => run('install', async () => {
    resetScreenInstall()
    $screenInstall.set({ lines: [], running: true })
    await host.request('display.install', { profile })
  })

  const takeOver = () => run('take', async () => {
    await attachScreen(session, apiRef.current)
    const held = await screenLease(session, apiRef.current, 'take')

    apiRef.current.patch({ controlling: held, mode: 'watch', note: '' })
    canvasRef.current?.focus?.()
    refresh()
  })

  const handBack = () => run('hand', async () => {
    await screenLease(session, apiRef.current, 'release')
    apiRef.current.patch({ controlling: false, mode: 'watch', note: '' })
    refresh()
  })

  const button = (key, label, onClick, options = {}) => {
    const content = busy === key ? t('screenWorking') : label
    const props = {
      disabled: Boolean(busy) || Boolean(options.disabled),
      onClick,
      size: 'sm',
      variant: options.variant || 'ghost'
    }

    // An icon row is TWO static children, which is `jsxs` — `jsx` with an array
    // makes React warn about static children on every render of the pane.
    if (options.icon) {
      return jsxs(
        Button,
        { ...props, children: [jsx(Codicon, { name: options.icon }, 'icon'), jsx('span', { children: content }, 'label')] },
        key
      )
    }

    return jsx(Button, { ...props, children: content }, key)
  }

  const note =
    view.note === 'control-taken'
      ? t('screenTaken')
      : view.note === 'the screen stopped'
        ? t('screenOff')
        : view.note

  return jsxs('div', {
    className: 'grid min-w-0 grid-cols-1 gap-3 p-4',
    children: [
      jsxs('div', {
        className: 'flex min-w-0 flex-wrap items-center gap-2',
        children: [
          // Leaving is a control in the pane, not only the strip's ✕: this tab
          // takes the chat area, so it carries its own way out and its own way
          // back to the session it displaced.
          back ? button('back', t('screenBack'), () => screenBackToSession(back), { icon: 'arrow-left' }) : null,
          jsx('span', { className: 'text-sm font-semibold', children: profile }, 'name'),
          jsx('span', {
            className: 'min-w-0 flex-1 truncate text-xs text-(--ui-text-tertiary)',
            children: view.controlling ? t('screenDriving') : t(screenCaptionKey(verbs.tone)) + (verbs.running ? ` · ${status.data?.geometry || ''}` : '')
          }, 'caption'),
          button('take', t('screenTakeOver'), takeOver, { disabled: !verbs.running || view.controlling }),
          view.controlling ? button('hand', t('screenHandBack'), handBack) : null,
          onClose ? button('close-screen', t('close'), onClose, { icon: 'close' }) : null
        ]
      }),
      jsxs('div', {
        className: 'flex min-w-0 flex-wrap items-center gap-1.5',
        children: [
          verbs.canStart ? button('start', t('screenStart'), start, { disabled: Boolean(verbs.blocker), variant: 'default' }) : null,
          verbs.canStop ? button('stop', t('screenStop'), () => (stopQuestion ? setConfirmStop(true) : stop(false)), { variant: 'destructive' }) : null,
          verbs.canInstall ? button('install', t('screenInstall'), install, { variant: 'default' }) : null,
          view.mode === 'error' || view.mode === 'stopped'
            ? button('retry', t('screenReconnect'), () => run('retry', async () => attachScreen(session, apiRef.current)))
            : null
        ]
      }),
      confirmStop
        ? jsxs('div', {
            className:
              'flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-secondary) px-2 py-1.5',
            children: [
              jsx('span', {
                className: 'min-w-0 truncate text-[0.75rem] text-(--ui-text-tertiary)',
                children: t(stopQuestion || 'screenStopForce')
              }, 'ask'),
              jsxs('div', {
                className: 'flex items-center gap-0.5',
                children: [
                  jsx(Button, { onClick: () => setConfirmStop(false), size: 'sm', variant: 'ghost', children: t('cancel') }, 'cancel'),
                  jsx(Button, { onClick: () => stop(true), size: 'sm', variant: 'destructive', children: t('screenStop') }, 'force')
                ]
              }, 'verbs')
            ]
          }, 'confirm-stop')
        : null,
      verbs.blocker
        ? jsx('div', {
            className: 'rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.75rem] text-(--ui-text-tertiary)',
            children: verbs.blocker
          }, 'blocker')
        : null,
      jsxs('div', {
        className: 'relative min-w-0 overflow-hidden rounded-lg border border-(--ui-stroke-secondary) bg-black',
        children: [
          jsx('canvas', {
            'data-personae-screen': view.mode,
            onBlur: () => releaseHeldKeys(session),
            onKeyDown: event => view.controlling && forwardKey(session, event, true),
            onKeyUp: event => view.controlling && forwardKey(session, event, false),
            onPointerDown: event => {
              if (view.controlling) {
                const at = screenPointer(session, canvasRef.current, event)

                if (at) {
                  screenSend(session, rfbPointerMessage(at.mask, at.x, at.y))
                }
              }
            },
            onPointerMove: event => {
              if (view.controlling && event.buttons) {
                const at = screenPointer(session, canvasRef.current, event)

                if (at) {
                  screenSend(session, rfbPointerMessage(at.mask, at.x, at.y))
                }
              }
            },
            onPointerUp: event => {
              if (view.controlling) {
                const at = screenPointer(session, canvasRef.current, event)

                if (at) {
                  screenSend(session, rfbPointerMessage(at.mask, at.x, at.y))
                }
              }
            },
            onWheel: event => {
              const mask = wheelMaskFor(event.deltaY)

              if (!view.controlling || !mask) {
                return
              }

              event.preventDefault()
              const at = screenPointer(session, canvasRef.current, event)

              if (at) {
                screenSend(session, rfbPointerMessage(at.mask | mask, at.x, at.y))
                screenSend(session, rfbPointerMessage(at.mask, at.x, at.y))
              }
            },
            ref: canvasRef,
            style: { display: 'block', height: 'auto', width: '100%' },
            tabIndex: 0
          }, 'canvas'),
          view.watching
            ? null
            : jsx('span', {
                className:
                  'pointer-events-none absolute inset-0 grid place-items-center px-3 text-center text-xs text-white/70',
                children: t(verbs.running ? 'screenConnecting' : 'screenNotRunning')
              }, 'overlay')
        ]
      }, 'stage'),
      installState.running || installState.lines.length
        ? jsxs('div', {
            className: 'grid min-w-0 grid-cols-1 gap-1 rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5',
            children: [
              jsx('span', {
                className: 'text-[0.75rem] uppercase tracking-wider text-(--ui-text-quaternary)',
                children: t('screenInstallLog')
              }, 'label'),
              jsx('div', {
                className: 'max-h-40 overflow-y-auto font-mono text-[0.75rem] leading-relaxed text-(--ui-text-tertiary)',
                children: installState.lines.map((line, index) =>
                  jsx('div', { children: line.key ? t(line.key) : line.text || ' ' }, `line-${index}`)
                )
              }, 'lines')
            ]
          }, 'install')
        : null,
      jsxs('div', {
        className: 'text-xs text-(--ui-text-quaternary)',
        children: [
          note ? jsx('span', { children: note }, 'note') : null,
          note ? jsx('span', { children: ' · ' }, 'dot') : null,
          jsx('span', {
            children: view.controlling ? t('screenHintDriving') : t('screenHintWatch')
          }, 'hint')
        ]
      }, 'foot')
    ]
  })
}

/** The facts `cron.manage list` already sends, as label/value rows — and only
 *  the ones it actually sent, so the inspector can never render "undefined"
 *  (the same contract Bot Mode's `routineDetailRows` holds itself to). */
function routineRows(job, nowMs, t) {
  // The pane's tree is built by CALLING components, not by mounting them, so
  // `RoutineDetail({job: null})` runs this on the very first render — before any
  // card can be clicked. The real `nextRunOverdueMs` hands `job` to `jobState`,
  // which reads `job.state` with no optional chain: a null job is a CRASH there,
  // not an empty inspector. Guard at the boundary.
  if (!job) {
    return []
  }

  const paused = job.enabled === false || job.state === 'paused'
  const label = scheduleLabel(job.schedule)
  const raw = String(job.schedule || '').trim()
  const overdue = nextRunOverdueMs(job) !== null
  const next = job?.next_run_at ? Date.parse(String(job.next_run_at)) : NaN

  return [
    [t('status'), paused ? t('routinesPaused') : t('routinesActive')],
    [t('schedule'), label],
    [t('rawSchedule'), raw && raw !== label ? raw : null],
    [t('repeat'), job?.repeat ? String(job.repeat) : null],
    [
      overdue ? t('overdueSince') : t('nextRun'),
      paused || !Number.isFinite(next) ? null : relTime(next, nowMs)
    ],
    [t('lastRun'), stampAge(job?.last_run_at, nowMs)],
    [t('lastResult'), lastResult(job?.last_status, t)],
    [t('deliver'), job?.deliver],
    [t('model'), job?.model],
    [t('workdir'), job?.workdir]
  ]
    .filter(([, value]) => typeof value === 'string' && value.trim())
    .map(([name, value]) => [name, value.trim()])
}

/** The scheduler's closed set of run outcomes. `delivery_failed` means the run
 *  worked but never reached its target — it must never read as a success. */
function lastResult(status, t) {
  const raw = String(status || '').trim()

  if (!raw) {
    return null
  }

  const known = {
    blocked_config: t('resultBlocked'),
    delivery_failed: t('resultDeliveryFailed'),
    error: t('resultFailed'),
    ok: t('resultOk')
  }

  return known[raw] || raw
}

/** Why a job is not doing what the user expects — the scheduler's own reason,
 *  else the last fire/delivery failure. Bot Mode grew this because "paused"
 *  alone left the user guessing. */
function routineIssue(job) {
  const reasons = [job?.last_fire_error, job?.last_delivery_error, job?.paused_reason]

  return reasons.find(value => typeof value === 'string' && value.trim())?.trim() || null
}

/** The pane's only write: pause, resume or remove one job on its own profile.
 *  Split out of the card so the contract is testable without a renderer — the
 *  card adds the optimistic overlay, nothing else. */
async function routineAction(profile, jobId, action) {
  await host.request('cron.manage', { action, name: jobId, profile })
  bumpRoutines()
}

/** One scheduled job, as Bot Mode's card: status dot + title, pause/resume
 *  switch, delete, the schedule as a calendar pill, and the next run on the
 *  right (or why it is not coming). Opening a row asks the scheduler for
 *  nothing — the inspector renders the list payload the pane already holds. */
function RoutineCard({ job, nowMs, onOpen, profile }) {
  const t = usePluginI18n(ID)
  const [busy, setBusy] = useState(false)
  // Optimistic overlay: null follows the server. Set on toggle so the switch
  // answers before the refetch lands, cleared when the server agrees.
  const [pendingActive, setPendingActive] = useState(null)
  const serverActive = job.enabled !== false && job.state !== 'paused'
  const active = pendingActive === null ? serverActive : pendingActive

  if (pendingActive !== null && pendingActive === serverActive) {
    setPendingActive(null)
  }

  const act = async action => {
    if (busy) {
      return
    }

    setBusy(true)

    if (action === 'pause' || action === 'resume') {
      setPendingActive(action === 'resume')
    }

    try {
      await routineAction(profile, job.job_id, action)
    } catch (error) {
      setPendingActive(null)
      host.notifyError(error, t('routinesUpdateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const overdue = nextRunOverdueMs(job) !== null
  const next = job.next_run_at ? Date.parse(String(job.next_run_at)) : NaN

  return jsxs('div', {
    className:
      'group grid min-w-0 grid-cols-1 gap-1.5 rounded-lg border border-(--ui-stroke-secondary) p-2.5 transition-colors hover:border-(--ui-stroke-primary, var(--ui-stroke-secondary))',
    'data-job': String(job.job_id || job.name || ''),
    children: [
      jsxs('div', {
        className: 'flex min-w-0 items-center gap-2',
        children: [
          jsx(
            RowButton,
            {
              className: 'flex min-w-0 flex-1 items-center gap-2 text-left transition-colors hover:text-foreground',
              onClick: () => onOpen(job),
              children: [
                jsx('span', {
                  'aria-hidden': true,
                  className: cn(
                    'size-1.5 shrink-0 rounded-full',
                    active ? 'bg-(--ui-success)' : 'bg-(--ui-text-quaternary)'
                  )
                }, 'dot'),
                jsx('span', {
                  className: cn(
                    'min-w-0 flex-1 truncate text-xs font-medium',
                    !active && 'text-(--ui-text-tertiary)'
                  ),
                  children: String(job.name || job.job_id || '')
                }, 'title')
              ]
            },
            'open'
          ),
          jsx(Switch, {
            checked: active,
            disabled: busy,
            onCheckedChange: value => act(value ? 'resume' : 'pause')
          }, 'switch'),
          jsx(
            Tip,
            {
              label: t('deleteJob'),
              children: jsx(Button, {
                'aria-label': t('deleteJob'),
                className: 'opacity-0 transition-opacity group-hover:opacity-100',
                disabled: busy,
                onClick: () => act('remove'),
                size: 'icon-xs',
                variant: 'ghost',
                children: jsx(Codicon, { name: 'trash' })
              })
            },
            'trash'
          )
        ]
      }),
      jsxs('div', {
        className: 'flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-3.5',
        children: [
          jsxs('span', {
            className:
              'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-(--ui-stroke-secondary) px-1.5 py-0.5 text-[0.65rem] text-(--ui-text-tertiary)',
            children: [
              jsx(Codicon, { className: 'text-[0.7rem]', name: 'calendar' }, 'icon'),
              jsx('span', { children: scheduleLabel(job.schedule) }, 'label')
            ]
          }, 'pill'),
          jsx('span', {
            className: 'ml-auto shrink-0 whitespace-nowrap text-[0.65rem] text-(--ui-text-quaternary)',
            children: active && Number.isFinite(next)
              ? `${overdue ? t('overdueSince') : t('nextRun')} ${relTime(next, nowMs)}`
              : t('routinesPaused')
          }, 'next')
        ]
      })
    ]
  })
}

/** The read-only inspector: every field the list payload carried, plus why the
 *  job is misbehaving. No second RPC and no second mutation path beside the
 *  card's own switch and delete. */
function RoutineDetail({ job, nowMs, onClose, open }) {
  const t = usePluginI18n(ID)

  // No job, no inspector. Must sit AFTER the hook so hook order stays stable,
  // and must exist at all because the caller builds this element eagerly with
  // `job: null` whenever nothing is selected — which is the first render.
  if (!job) {
    return null
  }

  const issue = routineIssue(job)

  return jsxs(Dialog, {
    onOpenChange: value => {
      if (!value) {
        onClose()
      }
    },
    open,
    children: [
      jsx(DialogContent, {
        className: 'max-w-md',
        children: jsxs('div', {
          className: 'grid gap-3',
          children: [
            jsxs(DialogHeader, {
              children: [
                jsx(DialogTitle, { className: 'truncate text-sm', children: String(job?.name || job?.job_id || '') }),
                jsx(DialogDescription, {
                  className: 'text-xs',
                  children: String(job?.job_id || '')
                })
              ]
            }),
            issue
              ? jsx('div', {
                  className:
                    'rounded-md border border-(--ui-stroke-secondary) px-2 py-1.5 text-[0.75rem] leading-4 text-(--ui-accent)',
                  children: issue
                })
              : null,
            jsx('div', {
              className: 'grid gap-1.5',
              children: routineRows(job, nowMs, t).map(([label, value]) =>
                jsxs('div', {
                  className: 'flex min-w-0 items-baseline gap-3',
                  children: [
                    jsx('span', {
                      className: 'w-20 shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                      children: label
                    }),
                    jsx('span', {
                      className: 'min-w-0 flex-1 break-words text-xs text-(--ui-text-secondary)',
                      children: value
                    })
                  ]
                }, `row-${label}`)
              )
            })
          ]
        })
      })
    ]
  })
}

/** The "+" in the pane header: name, a Hermes-native schedule string and the
 *  instruction to run. Bot Mode's structured picker composes the same string
 *  into the same `cron.manage add`. */
function CreateJobDialog({ onClose, open, profile }) {
  const t = usePluginI18n(ID)
  const [name, setName] = useState('')
  const [schedule, setSchedule] = useState('')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy || !name.trim() || !schedule.trim()) {
      return
    }

    setBusy(true)

    try {
      await host.request('cron.manage', {
        action: 'add',
        name: name.trim(),
        profile,
        prompt: prompt.trim(),
        schedule: schedule.trim()
      })
      bumpRoutines()
      setName('')
      setSchedule('')
      setPrompt('')
      onClose()
    } catch (error) {
      host.notifyError(error, t('routinesCreateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const field = (label, value, setValue, placeholder, key) =>
    jsxs('label', {
      className: 'grid gap-1',
      children: [
        jsx('span', { className: 'text-[0.75rem] text-(--ui-text-quaternary)', children: label }),
        jsx(Input, {
          'aria-label': label,
          onChange: event => setValue(event.target.value),
          placeholder,
          value
        })
      ]
    }, key)

  return jsx(Dialog, {
    onOpenChange: value => {
      if (!value) {
        onClose()
      }
    },
    open,
    children: jsx(DialogContent, {
      className: 'max-w-md',
      children: jsxs('div', {
        className: 'grid gap-3',
        children: [
          jsxs(DialogHeader, {
            children: [
              jsx(DialogTitle, { className: 'text-sm', children: t('newJob') }),
              jsx(DialogDescription, { className: 'text-xs', children: profile })
            ]
          }),
          field(t('jobName'), name, setName, t('jobNameHint'), 'name'),
          field(t('jobSchedule'), schedule, setSchedule, 'daily / 15m / 0 6 * * *', 'schedule'),
          field(t('jobPrompt'), prompt, setPrompt, t('jobPromptHint'), 'prompt'),
          jsxs(DialogFooter, {
            children: [
              jsx(Button, { onClick: onClose, size: 'sm', variant: 'secondary', children: t('cancel') }, 'cancel'),
              jsx(Button, {
                disabled: busy || !name.trim() || !schedule.trim(),
                onClick: submit,
                size: 'sm',
                children: t('create')
              }, 'create')
            ]
          })
        ]
      })
    })
  })
}

/** One `cron.manage list` per roster profile: each profile keeps its OWN cron
 *  store (the `profile` param scopes HERMES_HOME per call), so the pane reads
 *  them the same way it reads sessions. A profile whose backend is down reports
 *  no jobs rather than failing the pane. */
async function fetchRoutines(names) {
  const pairs = await Promise.all(
    names.map(async name => {
      try {
        const data = await host.request('cron.manage', {
          action: 'list',
          include_disabled: true,
          profile: name
        })

        return [name, { jobs: Array.isArray(data?.jobs) ? data.jobs : [], running: data?.gateway_running }]
      } catch {
        return [name, { jobs: [], running: null }]
      }
    })
  )

  return Object.fromEntries(pairs)
}

/** The right-edge tile, in Bot Mode's shape: the live screen of the profile on
 *  show, that profile's header, then one rich card per job. There is no profile
 *  picker in here (The reviewer, 2026-10-09): the tile follows what the LEFT pane has
 *  selected, so which profile you are looking at is decided in exactly one of
 *  the two panes instead of two. Mutations go to the scheduler through
 *  `cron.manage`; nothing here invents a second write path. */
function RoutinesPane() {
  const t = usePluginI18n(ID)
  const epoch = useValue($routinesEpoch)
  const pinned = useValue($routineProfile)
  const roster = useQuery({ queryKey: ROSTER_KEY, queryFn: fetchRoster, refetchInterval: POLL_MS, staleTime: 2000 })
  const rows = roster.data || []
  const names = rows.map(row => row.name)
  const routines = useQuery({
    queryKey: [ID, 'routines', epoch, names.join('|')],
    queryFn: () => fetchRoutines(names),
    enabled: names.length > 0,
    refetchInterval: 20000,
    staleTime: 8000,
    retry: false
  })
  const byProfile = routines.data || {}
  const entries = Object.values(byProfile)
  // Every profile's answer carries the same gateway flag; one `false` is enough.
  const offline = entries.some(entry => entry?.running === false)
  const total = entries.reduce((sum, entry) => sum + (entry?.jobs?.length || 0), 0)
  // Default to the first profile that actually has jobs: a pane that opens on
  // an empty default while another profile has a schedule is lying by omission.
  const owner =
    (names.includes(pinned) && pinned) ||
    names.find(name => (byProfile[name]?.jobs || []).length) ||
    names[0] ||
    'default'
  const jobs = byProfile[owner]?.jobs || []
  const nowMs = Date.now()
  const [detailId, setDetailId] = useState(null)
  const [createOpen, setCreateOpen] = useState(false)
  const detail = detailId ? jobs.find(job => job.job_id === detailId) || null : null

  const header = jsxs('div', {
    className: 'flex min-w-0 items-center gap-2 px-3 pt-3 pb-2',
    children: [
      jsx('span', {
        className: 'grid size-6 shrink-0 place-items-center rounded text-[0.6875rem] font-semibold uppercase',
        style: { background: profileColorSoft(owner), color: profileColor(owner) },
        children: owner.slice(0, 2)
      }, 'face'),
      jsxs('div', {
        className: 'min-w-0 flex-1',
        children: [
          jsx('div', { className: 'truncate text-xs font-semibold', children: owner }, 'name'),
          jsx('div', {
            className: 'text-[0.65rem] uppercase tracking-wider text-(--ui-text-quaternary)',
            children: t('routines')
          }, 'label')
        ]
      }),
      jsx(
        Tip,
        {
          label: t('newJob'),
          children: jsx(Button, {
            'aria-label': t('newJob'),
            onClick: () => setCreateOpen(true),
            size: 'icon-xs',
            variant: 'ghost',
            children: jsx(Codicon, { name: 'add' })
          })
        },
        'add'
      )
    ]
  })

  return jsxs('div', {
    className: 'flex h-full min-w-0 flex-col',
    children: [
      jsx('div', { className: 'px-3 pt-3', children: jsx(ScreenHero, { profile: owner }) }, 'hero'),
      header,
      jsx('div', { className: 'mx-3 border-t border-(--ui-stroke-secondary)' }, 'rule'),
      offline
        ? jsx('div', {
            className: 'mx-3 mt-2 rounded-md px-2 py-1.5 text-[0.75rem] text-(--ui-text-tertiary)',
            children: t('routinesOffline')
          }, 'offline')
        : null,
      roster.isPending || routines.isPending
        ? jsx('div', { className: 'pt-2', children: jsx(LoadingRows, {}) }, 'loading')
        : !total
          ? jsx(EmptyState, { description: t('routinesEmpty'), title: t('routines') }, 'empty')
          : !jobs.length
            ? jsx(EmptyState, { description: t('routinesHere'), title: owner }, 'none')
            : jsx('div', {
                className: 'min-h-0 flex-1 overflow-y-auto overscroll-contain',
                children: jsx('div', {
                  className: 'grid gap-1.5 px-2.5 py-2',
                  children: jobs.map(job =>
                    jsx(
                      RoutineCard,
                      {
                        job,
                        nowMs,
                        onOpen: opened => setDetailId(opened.job_id),
                        profile: owner
                      },
                      `job-${owner}-${job.job_id || job.name}`
                    )
                  )
                })
              }, 'list'),
      jsx(RoutineDetail, {
        job: detail,
        nowMs,
        onClose: () => setDetailId(null),
        open: Boolean(detail)
      }, 'detail'),
      jsx(CreateJobDialog, {
        onClose: () => setCreateOpen(false),
        open: createOpen,
        profile: owner
      }, 'create')
    ]
  })
}

/** The drill-down's own filter: the fields the ROW shows, so typing what you
 *  can read finds the row you can see. */
function listMatch(session, needle) {
  return [sessionLabel(session), session?.preview, session?.id, session?.source].some(value =>
    String(value || '').toLowerCase().includes(needle)
  )
}

/** P7 drill-down (the reviewer’s D-A): the pane body IS replaced by one profile's
 *  session list — "View all" (every session it has), "View Archived", "View
 *  hidden" (the pane's own store) or "View matches" (one search's hits, opened
 *  from a row's `${extra} more`) — with a back button. Deliberately NOT a
 *  workspace tab: the roster stays one click away. "View all" needs no backend
 *  (`session.list` takes the limit); the other two come from the pane's own
 *  backend reads.
 *
 *  1.4.0: it is also a LIST the user can work on — multiselect with the same
 *  batch bar as the roster (The reviewer, 2026-10-16: "In 'View Archived', allow the
 *  user to multiselect"), and a filter of its own, because this is where the
 *  hundreds of old sessions actually live. */
function SessionListView({
  cut,
  cutBar,
  editingSession,
  kind,
  nowMs,
  onArchiveUpTo,
  onBack,
  onCreateAproposGroup,
  onMoveGroup,
  onRenameCancel,
  onRenameSession,
  onRenameSubmit,
  profile,
  t
}) {
  const archived = kind === 'archived'
  // "View hidden" is the pane's own list (The reviewer, 2026-10-10: "next to View All
  // and View Archives, include a View hidden option for the hidden sessions from
  // messenger, and allow the user to unhide them"). It reads the SAME
  // session.list, narrowed by the store — and the narrowing is a hook, so
  // unhiding a row takes it out of this list on the spot.
  const hiddenKind = kind === 'hidden'
  // `${extra} more` on a roster row opens THIS list on the same needle: the
  // profile's hit list in full, where the roster only ever drew the first few.
  // The query is PINNED into `$listView` by whoever opened it, so clearing the
  // search box afterwards cannot empty this screen.
  const searchKind = kind === 'search'
  const needle = String(useValue($listView)?.query || '').trim().toLowerCase()
  const hiddenState = useValue($hiddenSessions)
  const hiddenIds = new Set((hiddenState[String(profile)] || []).map(String))
  // Which group each drawn row belongs to. Without this the row cannot say what
  // it is filed under, and "Move to group" has nothing to list — the menu was
  // drawn on this screen before it could act on it.
  const groupState = useValue($sessionGroups)
  const groupSlice = profileSessionGroups(groupState, profile)
  // One filter box for every kind: these pages run to hundreds of rows, and the
  // drill-down is where a user looks for something they can already name.
  const [filter, setFilter] = useState('')
  // P11 select mode, the same shape and the same verbs the roster has. The
  // drill-down is where a list of OLD sessions actually gets cleaned up, so
  // acting on them one right-click at a time was the whole complaint (the user,
  // 2026-10-16: "In 'View Archived', allow the user to multiselect").
  const [selecting, setSelecting] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState([])

  // Right-click NEVER starts a batch (the user, 2026-12-01: "right-clicking on a
  // session should not activate multiselect, the user already has the option to
  // 'select'"). While a batch IS open it extends it — that is how the eleventh row
  // joins. "Select" in the row menu is the only door in.
  const rightClickSelect = key => {
    if (!selecting) {
      return
    }

    setSelectedKeys(keys => clickSelect(keys, key))
  }
  const [status, setStatus] = useState('')
  const [armedDelete, setArmedDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const listed = useQuery({
    // The search kind is keyed on the NEEDLE as well: two different keywords
    // are two different lists, and a cache key that ignored it would serve the
    // previous search's rows.
    queryKey: searchKind ? [ID, 'view', kind, profile, needle] : [ID, 'view', kind, profile],
    queryFn: () =>
      searchKind
        ? listSearchHits(profile, needle)
        : archived
          ? listArchivedSessions(profile)
          : hiddenKind
            ? listHiddenSessions(profile)
            : listAllSessions(profile),
    refetchInterval: archived || searchKind ? false : POLL_MS,
    retry: false,
    staleTime: 5000
  })
  const fetched = Array.isArray(listed.data) ? listed.data : []
  // `null` from the fetcher is the archive's "no backend" answer — distinct
  // from "[]" (a reachable archive with nothing in it).
  const unavailable = archived && !listed.isPending && listed.data === null
  const drawn = hiddenKind ? fetched.filter(session => hiddenIds.has(String(session?.id || ''))) : fetched
  const typed = filter.trim().toLowerCase()
  const sessions = typed ? drawn.filter(session => listMatch(session, typed)) : drawn
  // The batch resolves against what is ON SCREEN, local filter included: a tick
  // set resolved against a longer list is the one way a bulk verb reaches a row
  // the user cannot see (see menus-and-selection.md).
  const ticks = selectedSessions([{ name: profile, sessions }], selectedKeys)
  const batch = async (send, label) => {
    setBusy(true)

    const { done, failed } = await runOverSessions(ticks, send)

    setBusy(false)
    setArmedDelete(false)
    setStatus(failed ? `${done} ${label} · ${failed} ${t('failed')}` : `${done} ${label}`)
    setSelectedKeys([])
    await queryClient.invalidateQueries({ queryKey: ROSTER_KEY })
    await queryClient.invalidateQueries({ queryKey: [ID, 'view'] })
  }
  const runDelete = () => {
    if (!armedDelete) {
      setArmedDelete(true)
      setStatus(`${ticks.length} ${t('selected')} — ${t('delete')}?`)

      return undefined
    }

    return batch(deleteSessionEntry, t('deleted'))
  }
  const runApropos = async () => {
    setBusy(true)

    try {
      const made = await aproposSelection(ticks)

      setStatus(`${made} ${t('aproposMade')}`)
    } catch (error) {
      setStatus(t('failed'))
      host.notifyError?.(String(error?.message || error))
    }

    setBusy(false)
  }
  const leaveSelect = () => {
    setSelecting(false)
    setSelectedKeys([])
    setArmedDelete(false)
    setStatus('')
  }

  // A cut whose row this list no longer draws (the local filter hid it, the page
  // moved) still has to be answerable: it falls back to the top of ITS list
  // rather than disappearing along with the row it was opened on.
  const cutHere = Boolean(cut && String(cut.profile ?? '') === String(profile))
  const cutAnchored = cutHere && sessions.some(session => isCutAnchor(cut, profile, session))

  let body

  if (listed.isPending) {
    body = jsx(LoadingRows, {})
  } else if (unavailable) {
    body = jsx(EmptyState, { description: t('viewArchiveUnavailable'), title: t('viewArchived') })
  } else if (!sessions.length) {
    body = jsx(EmptyState, {
      description: typed
        ? t('viewFilterEmpty')
        : searchKind
          ? t('viewSearchEmpty')
          : archived
            ? t('viewArchivedEmpty')
            : hiddenKind
              ? t('viewHiddenEmpty')
              : t('viewAllEmpty'),
      title: searchKind ? t('viewSearch') : archived ? t('viewArchived') : hiddenKind ? t('viewHidden') : t('viewAll')
    })
  } else {
    body = jsx('div', {
      className: LIST_CLASS,
      children: sessions.map(session => {
        const drawn = jsx(
          SessionRow,
          {
            // Group facts, from the SAME store the roster reads. `group` is the
            // box the row sits in; `aproposGroup` is what draws the diamond.
            aproposGroup: groupSlice.groups.some(
              entry =>
                entry.apropos === true && entry.id === groupSlice.members[String(session.id)]
            ),
            group: groupSlice.members[String(session.id)] || null,
            groups: groupSlice.groups,
            onCreateGroup: ids => createGroupHere(profile, ids),
            onFileGroup: (groupId, ids) => fileIntoSessionGroup(profile, groupId, ids),
            tickedKeys: selectedKeys,
            editing: Boolean(
              editingSession &&
                editingSession.profile === profile &&
                String(editingSession.id) === String(session.id)
            ),
            nowMs,
            // The bulk-archive cut travels with the row in here too: this list
            // is where the old sessions the user wants gone actually live.
            onArchiveUpTo,
            // The Group menu's three verbs. The Apropos one takes the TICK SET
            // when there is one (the right-click rule has already made the row
            // real), exactly like the roster's.
            onCreateAproposGroup: () =>
              onCreateAproposGroup(
                ticks.length
                  ? ticks
                  : [
                      {
                        profile,
                        session_id: String(session.id),
                        title: String(session.title || session.preview || session.id)
                      }
                    ]
              ),
            // What the menu needs to know to offer the SELECTION verb instead of
            // the single-session one: the set it would act on.
            tickCount: ticks.length,
            batchTicks: ticks,
            onMoveGroup: payload => onMoveGroup(profile, payload, selectedKeys),
            onRename: onRenameSession,
            onRenameCancel,
            // The SESSION, not its id: renaming needs the live id too (see renameSession).
            onRenameSubmit: name => onRenameSubmit(profile, session, name),
            // Right-click makes the row the selection (never a mode change: the
            // menu is an explicit act, and entering a mode from it would put a
            // batch bar over a list the user only wanted one verb in).
            onRightClickSelect: key => {
              rightClickSelect(key)
            },
            onSelect: (name, storedId) => {
              setSelecting(true)
              setSelectedKeys([sessionKey(name, storedId)])
            },
            onToggleSelect: key => {
              const next = tickState(selectedKeys, key)

              setArmedDelete(false)
              setSelectedKeys(next.keys)
              setStatus('')

              // Unticking the LAST row is how select mode ends (the same rule
              // the roster follows — see tickState).
              if (next.empty) {
                setSelecting(false)
              }
            },
            profile,
            profileSessions: sessions,
            selected: (selectedKeys || []).includes(sessionKey(profile, session.id)),
            selecting,
            session
          },
          `view-${profile}-${session.id}`
        )

        // The confirmation sits UNDER the row it was opened on (the user,
        // 2026-11-03). The cut is what carries the anchor, so a bar cannot
        // attach itself to a neighbouring row.
        if (!isCutAnchor(cut, profile, session)) {
          return drawn
        }

        return jsxs(
          'div',
          { className: 'grid min-w-0 grid-cols-1', children: [drawn, cutBar] },
          `cut-${profile}-${session.id}`
        )
      })
    })
  }

  return jsxs('div', {
    className: 'grid min-w-0 grid-cols-1',
    'data-list-view': kind,
    children: [
      jsxs(
        'div',
        {
          className: 'flex min-w-0 items-center gap-1 px-2.5 pt-2.5 pb-1.5',
          children: [
            jsx(Button, {
              'aria-label': t('viewBack'),
              className: 'shrink-0 rounded-md text-(--ui-text-tertiary) hover:text-foreground',
              onClick: onBack,
              size: 'icon-xs',
              variant: 'ghost',
              children: jsx(Codicon, { name: 'chevron-left' })
            }),
            jsxs(
              'div',
              {
                className: 'flex min-w-0 items-baseline gap-1.5',
                children: [
                  jsx('span', {
                    className:
                      'shrink-0 text-[0.75rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
                    children: searchKind
                      ? t('viewSearch')
                      : archived
                        ? t('viewArchived')
                        : hiddenKind
                          ? t('viewHidden')
                          : t('viewAll')
                  }),
                  jsx('span', {
                    className: 'min-w-0 truncate text-[0.75rem] text-(--ui-text-quaternary)',
                    children: searchKind ? `“${needle}” · ${profile}` : profile
                  })
                ]
              },
              'view-heading'
            ),
            sessions.length
              ? jsx('span', {
                  className: 'shrink-0 text-[0.75rem] text-(--ui-text-quaternary)',
                  children: `${sessions.length} ${t('viewSessions')}`
                })
              : null,
            // One press puts every one of them back in the Messenger list. The
            // rows themselves also carry Unhide in their own menu (SessionRow
            // reads the same store), so the bulk verb is the shortcut, not the
            // only door.
            hiddenKind && sessions.length
              ? jsx(
                  Button,
                  {
                    className: 'ml-auto shrink-0',
                    onClick: () => unhideAll(profile),
                    size: 'sm',
                    variant: 'ghost',
                    children: t('unhideAll')
                  },
                  'unhide-all-view'
                )
              : null,
            // No select toggle here either: 2026-11-30 removed the multiselect
            // button from BOTH toolbars — a right-click is the door, and a
            // checkbox in a drill-down would only offer a second one.
          ]
        },
        'view-toolbar'
      ),
      jsxs(
        'div',
        {
          className: 'flex min-w-0 items-center gap-1 px-2.5 pb-1.5',
          children: [
            jsx(SearchField, {
              'aria-label': t('filterSessions'),
              containerClassName: cn('min-w-0 flex-1', filter ? 'opacity-100!' : 'opacity-50 focus-within:opacity-100'),
              inputClassName: 'w-full text-[0.75rem] placeholder:text-(--ui-text-tertiary)',
              onChange: setFilter,
              placeholder: t('filterSessions'),
              value: filter
            })
          ]
        },
        'view-filter'
      ),
      selecting
        ? jsx(
            SelectBar,
            {
              armed: armedDelete,
              busy,
              count: ticks.length,
              onApropos: runApropos,
              onArchive: () => batch(archiveSessionEntry, t('archived')),
              onClear: () => {
                setArmedDelete(false)
                setSelectedKeys([])
              },
              onClose: () => batch(closeSession, t('closed')),
              onDelete: runDelete,
              onDone: leaveSelect,
              onSelectAll: () => {
                setArmedDelete(false)
                setSelectedKeys(allSessionKeys([{ name: profile, sessions }]))
              },
              status,
              t
            },
            'view-select-bar'
          )
        : null,
      cutHere && !cutAnchored ? cutBar : null,
      body
    ]
  })
}

/** Where `${extra} more` goes: the drill-down for ONE profile's hits on ONE
 *  needle. Pure — the door is one line of wiring, the decision is testable. */
function moreHitsTarget(profile, query) {
  return { kind: 'search', profile: String(profile), query: String(query || '') }
}

/** The confirmation for a bulk archive cut. A component (not inline JSX) so the
 *  count it prints and the verbs it offers can be rendered and checked without
 *  a live click: this is the one verb in the pane that touches many sessions at
 *  once, and "how many, exactly?" is the question it exists to answer. */
function ArchiveCutBar({ count, onCancel, onRun, profile, busy, t }) {
  return jsxs(
    'div',
    {
      'data-archive-cut': `${profile}:${count}`,
      className:
        'mx-2.5 mb-1.5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-secondary) px-2 py-1.5',
      children: [
        jsx('span', {
          className: 'min-w-0 truncate text-[0.75rem] text-(--ui-text-tertiary)',
          children: t('archiveUpToAsk', count)
        }, 'ask'),
        jsxs('div', {
          className: 'flex shrink-0 items-center gap-0.5',
          children: [
            jsx(Button, { onClick: onCancel, size: 'sm', variant: 'ghost', children: t('cancel') }, 'cancel'),
            // Ghost, never destructive: archiving is reversible and the row's
            // own Archive wears the same dress. The count is the safety, not a
            // colour.
            jsx(Button, { disabled: Boolean(busy), onClick: onRun, size: 'sm', variant: 'ghost', children: t('archive') }, 'run')
          ]
        }, 'actions')
      ]
    },
    'archive-cut'
  )
}

/** Read a picked file as a data URL — the only shape `profiles.set_asset`
 *  takes (it sniffs the format from the bytes and caps at 2MB). */
function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('Could not read that file'))
    reader.readAsDataURL(file)
  })
}

/** The `ui_meta['hermes-bots']` document ONE profile save sends, built from the
 *  row's CURRENT document so nothing else it holds is lost.
 *
 *  `color: null` is the "No fill" case, and the mechanism matters: the key is
 *  DROPPED rather than blanked, because the gateway REPLACES the whole
 *  `hermes-bots` slice with what we send (see `_configure_ui_meta`) and a
 *  `undefined` never crosses the JSON-RPC wire — so the stored document ends up
 *  with no colour at all and `fillOf` (plus the avatar chip) fall back to the
 *  theme and the name hash. Writing `''` instead would leave a blank key in a
 *  document that rides every `profiles.list`.
 *
 *  The picture never enters here for the same reason it must not: this document
 *  is shipped on every roster paint and the gateway strips data URLs out of it,
 *  so a smuggled image silently disappears (the asset store is its home).
 *  Pure. */
function botMetaPatch(meta, { color, title } = {}) {
  const next = {
    ...(meta && typeof meta === 'object' ? meta : {}),
    color: color || undefined,
    custom: true,
    title: String(title == null ? '' : title).trim()
  }

  delete next.image

  return next
}

/** Edit ONE profile — the edit the Bots pane offers, written to the SAME two
 *  places it writes: `ui_meta['hermes-bots']` for the name and colour, and the
 *  profile's own `assets/avatar.*` for the picture. One document, two panes,
 *  which is what makes a change in either show up in the other (the user,
 *  2026-10-10: "the changes are synced, so if the user changes a profile
 *  picture in either Messenger or Bots, it reflects on the other").
 *
 *  The image stays OUT of ui_meta on purpose: that document rides every
 *  `profiles.list` and the gateway strips data URLs out of it, so a picture
 *  smuggled in there silently disappears — Bots keeps them in the asset store,
 *  and so does this. */
function EditProfileDialog({ onClose, open, queryClient, row }) {
  const name = String(row?.name || '')
  const meta = row?.botsMeta || {}
  const [title, setTitle] = useState('')
  const [color, setColor] = useState(null)
  const [image, setImage] = useState(null)
  const [picked, setPicked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const fileRef = useRef(null)
  // Seed local state from the row on every OPEN edge, DURING RENDER — the shape
  // Bots' own dialog uses (`seedKey`). An effect leaves the first paint holding
  // the previous row's state, and a harness that renders once therefore saw
  // nothing seeded at all: the grid drew an unselected colour for a profile
  // that HAS one. The `open` half of the key is what stops a cancelled edit
  // from leaking into the next time the same profile is opened.
  const seed = `${name}:${open ? 'open' : 'closed'}`
  const [seeded, setSeeded] = useState('')

  if (seed !== seeded) {
    setSeeded(seed)

    if (open && row) {
      setTitle(String(meta.title || ''))
      setColor(meta.color || null)
      setImage(null)
      setPicked(false)
      setBusy(false)
      setNote('')
    }
  }

  if (!row) {
    return null
  }

  const save = async () => {
    if (busy) {
      return
    }

    setBusy(true)
    setNote('')

    try {
      const next = botMetaPatch(meta, { color, title })

      await host.request('profiles.configure', { name, ui_meta: { [BOTS_META_KEY]: next } })

      // Only when the picture actually changed: a no-op push re-uploads the
      // whole data URL, and a no-op clear can race another machine's upload.
      if (picked) {
        await host.request(
          'profiles.set_asset',
          image ? { asset: 'avatar', data: image, name } : { asset: 'avatar', clear: true, name }
        )
      }

      queryClient.invalidateQueries({ queryKey: ROSTER_KEY })
      queryClient.invalidateQueries({ queryKey: [ID, 'avatar', name] })
      onClose()
    } catch (error) {
      setNote(String(error?.message || error || 'Could not save'))
    } finally {
      setBusy(false)
    }
  }

  const pickFile = async event => {
    const file = event?.target?.files?.[0]

    if (!file) {
      return
    }

    try {
      setImage(await readAsDataUrl(file))
      setPicked(true)
      setNote('')
    } catch (error) {
      setNote(String(error?.message || error || 'Could not read that file'))
    }
  }

  return jsx(Dialog, {
    onOpenChange: value => !value && !busy && onClose(),
    open,
    children: jsx(DialogContent, {
      className: 'max-w-sm',
      children: jsxs('div', {
        className: 'grid gap-3',
        children: [
          jsxs(DialogHeader, {
            children: [
              jsx(DialogTitle, { className: 'truncate text-sm', children: 'Edit profile' }),
              jsx(DialogDescription, { className: 'text-xs', children: name })
            ]
          }),
          jsxs('div', {
            className: 'flex items-center',
            children: [
              jsx('div', {
                style: {
                  background: image ? undefined : color || profileColor(name),
                  marginRight: 8,
                  backgroundImage: image ? `url(${image})` : undefined,
                  backgroundPosition: 'center',
                  backgroundSize: 'cover',
                  borderRadius: AVATAR_RADIUS,
                  height: 40,
                  width: 40
                }
              }),
              jsx(Input, {
                onChange: event => setTitle(event?.target?.value ?? ''),
                // The old name arrives SELECTED: typing replaces it.
                onFocus: event => event.target.select(),
                // ENTER SAVES (the user, 2026-12-04: "when renaming an item … the
                // enter key should confirm the entry"). Escape closes without
                // saving, which is the same pair every inline field here uses.
                onKeyDown: event => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void save()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    onClose?.()
                  }
                },
                placeholder: 'Folder name',
                value: title
              })
            ]
          }),
          // The app's OWN grid, clear row included — the same `ColorSwatches`
          // the session and group pickers use, so all three speak one language.
          // The clear row IS the "no fill" option (The reviewer, 2026-10-10: "allow
          // for a no fill option as well"): a picked colour paints the profile
          // row and its sessions, so the picker has to offer the way back to
          // nothing. Bots' editor gets its clear row from
          // `hermes-bots/avatar-picker.tsx`; the hand-rolled swatch map
          // transcribed from that dialog had lost it, which left a picked
          // colour with no way to be un-picked.
          jsx(ColorSwatches, {
            clearLabel: 'No fill',
            onChange: value => setColor(value || null),
            swatches: PROFILE_SWATCHES,
            value: color
          }),
          jsxs('div', {
            className: 'flex items-center',
            children: [
              jsx('input', {
                accept: 'image/png,image/jpeg,image/webp',
                onChange: pickFile,
                ref: fileRef,
                style: { display: 'none' },
                type: 'file'
              }),
              jsx(Button, {
                disabled: busy,
                onClick: () => fileRef.current?.click?.(),
                size: 'sm',
                type: 'button',
                variant: 'outline',
                children: 'Choose picture'
              }),
              picked
                ? jsx(Button, {
                    disabled: busy,
                    onClick: () => {
                      setImage(null)
                      setPicked(true)
                    },
                    size: 'sm',
                    type: 'button',
                    variant: 'ghost',
                    children: 'Remove picture'
                  })
                : null
            ]
          }),
          note
            ? jsx('p', {
                className: 'text-xs',
                style: { color: 'var(--destructive, #e5484d)' },
                children: note
              })
            : null,
          jsxs(DialogFooter, {
            children: [
              jsx(Button, {
                disabled: busy,
                onClick: onClose,
                size: 'sm',
                type: 'button',
                variant: 'ghost',
                children: 'Cancel'
              }),
              jsx(Button, {
                disabled: busy,
                onClick: save,
                size: 'sm',
                type: 'button',
                children: busy ? 'Saving\u2026' : 'Save'
              })
            ]
          })
        ]
      })
    })
  })
}

/** A folder's editor, in the profile editor's shape: a name, a picture, a grid of
 *  glyphs, and the app's own colour swatches with the clear row
 *  (the user, 2026-12-03: "copy the modal used for editing profile and apply it to
 *  folders, so that the user may pick an icon or upload an image and color for
 *  that folder").
 *
 *  A picture is DOWNSCALED here, before it is stored: a folder lives in this
 *  pane's own preferences document (`messenger-sections-v1`), not in a gateway
 *  asset store, so a phone photo would sit in the user's settings at 3MB a shot.
 *  128px webp is under ~15KB and is all a 34px rail face can show anyway. */
async function shrinkFolderPicture(source, size = 128) {
  // A File from the picker OR the data URL already in the document: every path
  // into the store goes through this canvas, which is what makes "all uploaded
  // images are resized every time" true for a re-picked file, a legacy photo and
  // a hand-edited document alike.
  const raw = typeof source === 'string' ? source : await readAsDataUrl(source)

  try {
    const image = await new Promise((resolve, reject) => {
      const node = new Image()

      node.onload = () => resolve(node)
      node.onerror = () => reject(new Error('Could not read that image'))
      node.src = raw
    })

    // FILL the square, never letterbox it: the picture is scaled until it covers
    // all four edges and the overhang is centre-cropped. A letterboxed image sat
    // in the middle of the face with transparent bands above and below, which is
    // exactly what "it's not resizing it to fit the icon" looked like (the user,
    // 2026-12-03). `Math.max`, so the SHORT side reaches the edge.
    const canvas = document.createElement('canvas')
    const side = Math.max(1, Math.min(256, Math.round(size)))

    canvas.width = side
    canvas.height = side

    const context = canvas.getContext('2d')
    const ratio = Math.max(side / image.width, side / image.height)
    const width = Math.max(1, Math.round(image.width * ratio))
    const height = Math.max(1, Math.round(image.height * ratio))

    context.drawImage(image, Math.round((side - width) / 2), Math.round((side - height) / 2), width, height)

    const shrunk = canvas.toDataURL('image/webp', 0.86)

    return /^data:image\//.test(shrunk) ? shrunk : raw
  } catch {
    // No canvas (a headless render), or an image the decoder refused: keep the
    // bytes the user chose rather than losing the picture.
    return raw
  }
}

function readFolderPicture(file, size = 128) {
  return shrinkFolderPicture(file, size)
}

function EditFolderDialog({ onClose, open, section }) {
  const target = section || null
  const [title, setTitle] = useState('')
  const [color, setColor] = useState(null)
  const [icon, setIcon] = useState('')
  const [image, setImage] = useState(null)
  // Which face the folder wears: 'image', 'icon' or 'collage'. ONE choice across
  // the picture and the glyph grid (the user, 2026-12-04: "only the image and icons
  // are on the same level"), which is also what lets an uploaded picture be
  // re-selected after a colour was picked instead of being silently replaced.
  const [face, setFace] = useState('collage')
  const [note, setNote] = useState('')
  const fileRef = useRef(null)
  // Seeded on every OPEN edge, during render — the same rule the profile editor
  // uses, so a cancelled edit never leaks into the next folder.
  const seed = `${target?.id || ''}:${open ? 'open' : 'closed'}`
  const [seeded, setSeeded] = useState('')

  if (seed !== seeded) {
    setSeeded(seed)

    if (open && target) {
      setTitle(String(target.name || ''))
      setColor(target.color || null)
      setIcon(String(target.icon || ''))
      setImage(target.image || null)
      setFace(folderFace(target))
      setNote('')
    }
  }

  if (!target) {
    return null
  }

  const save = async () => {
    if (!String(title).trim()) {
      setNote('A folder needs a name')

      return
    }

    // EVERY save re-shrinks the picture, not just the one that uploaded it: a
    // document written before this canvas existed (or by hand) must not outlive
    // one edit. A failure keeps the bytes the user already has.
    let stored = image

    if (face === 'image' && image) {
      try {
        stored = await shrinkFolderPicture(image)
      } catch {
        stored = image
      }
    }

    updateSection(target.id, { color, face, icon, image: stored, name: title })
    onClose?.()
  }

  const pickFile = async event => {
    const file = event?.target?.files?.[0]

    if (!file) {
      return
    }

    try {
      setImage(await readFolderPicture(file))
      // Picking the face is the point of choosing a file: the picture becomes
      // the folder's face without a second click.
      setFace('image')
      setNote('')
    } catch (error) {
      setNote(String(error?.message || error || 'Could not read that file'))
    } finally {
      // A file input does not fire `change` twice for the same file, so re-adding
      // the picture you already have (or the one you just cleared) did nothing.
      if (event?.target) {
        event.target.value = ''
      }
    }
  }

  return jsx(Dialog, {
    onOpenChange: value => !value && onClose?.(),
    open,
    children: jsx(DialogContent, {
      className: 'max-w-sm',
      children: jsxs('div', {
        className: 'grid gap-3',
        children: [
          jsxs(DialogHeader, {
            children: [
              jsx(DialogTitle, { className: 'truncate text-sm', children: 'Edit folder' }),
              jsx(DialogDescription, { className: 'text-xs', children: String(target.name || '') })
            ]
          }),
          jsxs('div', {
            className: 'flex items-center',
            children: [
              jsx('div', {
                style: {
                  // The SAME rule the rail draws, so what the dialog shows is
                  // what the folder will look like (filled, colour behind).
                  background: color || 'var(--chrome-action-hover)',
                  overflow: 'hidden',
                  borderRadius: AVATAR_RADIUS,
                  color: color && face !== 'image' ? '#fff' : 'var(--ui-text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  height: 40,
                  marginRight: 8,
                  width: 40
                },
                children:
                  face === 'image' && image
                    ? jsx(
                        'img',
                        {
                          alt: '',
                          src: image,
                          style: { display: 'block', height: 40, objectFit: 'cover', width: 40 }
                        },
                        'picture'
                      )
                    : face === 'icon' && icon
                      ? jsx(Codicon, { name: icon }, 'glyph')
                      : jsx(Codicon, { name: 'folder' }, 'glyph')
              }),
              jsx(Input, {
                onChange: event => setTitle(event?.target?.value ?? ''),
                placeholder: 'Folder name',
                value: title
              })
            ]
          }),
          // ── TIER 1: THE FACE ────────────────────────────────────────────
          // A picture, a glyph, or the members — ONE choice. The tiles make the
          // choice explicit, so a picture the user already uploaded stays
          // SELECTABLE after a colour was picked instead of being overwritten by
          // it (the user, 2026-12-04: "if I upload an image myself, and then choose a
          // color, I cannot choose the image again").
          jsxs('div', {
            className: 'grid gap-1.5',
            children: [
              jsx('span', {
                className: 'text-[0.6875rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
                children: 'Icon'
              }),
              jsxs('div', {
                className: 'flex items-center gap-1.5',
                children: [
                  // The picture tile IS the re-selection area.
                  jsx(
                    Button,
                    {
                      'aria-label': 'Use the picture',
                      'aria-pressed': face === 'image' && image ? 'true' : 'false',
                      className: cn(
                        'flex items-center justify-center overflow-hidden rounded-md',
                        face === 'image' && image
                          ? 'ring-2 ring-(--ui-accent)'
                          : 'ring-1 ring-(--chrome-action-hover)'
                      ),
                      onClick: () => (image ? setFace('image') : fileRef.current?.click?.()),
                      size: 'icon-sm',
                      type: 'button',
                      variant: 'ghost',
                      children: image
                        ? jsx('img', {
                            alt: '',
                            src: image,
                            style: {
                              borderRadius: AVATAR_RADIUS,
                              display: 'block',
                              height: 24,
                              objectFit: 'cover',
                              width: 24
                            }
                          })
                        : jsx(Codicon, { name: 'file-media' })
                    },
                    'face-image'
                  ),
                  // The members: the 2x2 the folder wears when it has no face of
                  // its own (the user, 2026-12-04: "add an option for 'no icon'").
                  jsx(
                    Button,
                    {
                      'aria-label': 'No icon — use the profiles inside',
                      'aria-pressed': face === 'collage' ? 'true' : 'false',
                      className: cn(
                        'flex items-center justify-center rounded-md',
                        face === 'collage' ? 'ring-2 ring-(--ui-accent)' : 'ring-1 ring-(--chrome-action-hover)'
                      ),
                      onClick: () => setFace('collage'),
                      size: 'icon-sm',
                      type: 'button',
                      variant: 'ghost',
                      children: jsx('span', {
                        'aria-hidden': 'true',
                        style: {
                          display: 'grid',
                          gap: 1,
                          gridTemplateColumns: 'repeat(2, 9px)',
                          placeContent: 'center'
                        },
                        children: [0, 1, 2, 3].map(slot =>
                          jsx(
                            'span',
                            {
                              style: {
                                background: 'var(--ui-text-quaternary)',
                                borderRadius: 2,
                                display: 'block',
                                height: 9,
                                opacity: 0.55,
                                width: 9
                              }
                            },
                            `tile-${slot}`
                          )
                        )
                      })
                    },
                    'face-collage'
                  ),
                  jsx('input', {
                    accept: 'image/png,image/jpeg,image/webp',
                    onChange: pickFile,
                    ref: fileRef,
                    style: { display: 'none' },
                    type: 'file'
                  }),
                  jsx(Button, {
                    onClick: () => fileRef.current?.click?.(),
                    size: 'sm',
                    type: 'button',
                    variant: 'outline',
                    children: image ? 'Replace picture' : 'Upload picture'
                  }),
                  image
                    ? jsx(Button, {
                        onClick: () => {
                          setImage(null)

                          if (face === 'image') {
                            setFace('collage')
                          }
                        },
                        size: 'sm',
                        type: 'button',
                        variant: 'ghost',
                        children: 'Remove'
                      })
                    : null
                ]
              }),
              // The GLYPH grid — the same tier as the picture: picking one makes
              // it the face, and the picture stays stored underneath.
              jsx('div', {
                // inline, not `grid-cols-10`: an arbitrary column count is not in
                // the app's compiled stylesheet (the class-token check says so).
                style: { display: 'grid', gap: 4, gridTemplateColumns: 'repeat(10, minmax(0, 1fr))' },
                children: FOLDER_ICONS.map(name =>
                  jsx(
                    Button,
                    {
                      'aria-label': name,
                      'aria-pressed': face === 'icon' && icon === name ? 'true' : 'false',
                      className: cn(
                        'flex items-center justify-center rounded-md p-1',
                        face === 'icon' && icon === name
                          ? 'bg-(--ui-accent) text-white'
                          : 'text-(--ui-text-secondary) hover:bg-(--chrome-action-hover)'
                      ),
                      onClick: () => {
                        setIcon(name)
                        setFace('icon')
                      },
                      size: 'icon-xs',
                      type: 'button',
                      variant: 'ghost',
                      children: jsx(Codicon, { name })
                    },
                    `icon-${name}`
                  )
                )
              })
            ]
          }),
          // ── TIER 2: THE BACKGROUND ──────────────────────────────────────
          // The colour is behind whichever face is picked — it is not a third
          // face, which is why it never changes what the folder shows.
          jsxs('div', {
            className: 'grid gap-1.5',
            children: [
              jsx('span', {
                className: 'text-[0.6875rem] font-semibold uppercase tracking-wider text-(--ui-text-quaternary)',
                children: 'Background'
              }),
              jsx(ColorSwatches, {
                clearLabel: 'No background',
                onChange: value => setColor(value || null),
                swatches: PROFILE_SWATCHES,
                value: color
              })
            ]
          }),
          note
            ? jsx('p', {
                className: 'text-xs',
                style: { color: 'var(--destructive, #e5484d)' },
                children: note
              })
            : null,
          jsxs(DialogFooter, {
            children: [
              jsx(Button, { onClick: onClose, size: 'sm', type: 'button', variant: 'ghost', children: 'Cancel' }),
              jsx(Button, { onClick: save, size: 'sm', type: 'button', children: 'Save' })
            ]
          })
        ]
      })
    })
  })
}

function MessengerPane() {
  // ONE pane, two bodies, switched IN PLACE by the toolbar's view button (see
  // `$paneView`): the roster (this plugin's own view since the beginning) and
  // the flat cross-profile list (Perso). They were two tabs until 2.3.0 —
  // the user, 2026-11-30: "include a button next to multi select to change the
  // view between personae and perso" — because a tab that redraws the same pane
  // with the same state is a second door to one room, and doors are not views.
  //
  // Everything above the body — the queries, the selection, the menus, the
  // dialogs — is shared, which is the whole reason the two live in one file.
  const mode = useValue($paneView)
  const isRoster = mode !== 'list'
  const t = usePluginI18n(ID)
  const currentProfile = useValue(host.state.profile)
  // The settings modal's own state: nothing in it yet but the build stamp.
  const settingsOpen = useValue($settingsOpen)
  const newSessionOpen = useValue($newSessionOpen)
  const model = useValue($sections)
  // The atom was written by every session drag and subscribed by nobody, so a
  // re-ordered list only appeared on the next poll. Subscribing is the fix.
  const sessionOrderState = useValue($sessionOrder)
  const view = useValue($listView)
  const toasts = useValue($activityToasts)
  // PINS are WRITE-ONLY in the plugin API (`host.sessions.pin`), and the shell's
  // own persisted preferences are private to the shell — a catalog review refuses
  // a plugin that reads them. So `readPinnedIds` answers from this pane's own
  // record, refreshed on mount, on a storage event and on a slow tick.
  useEffect(() => {
    const refresh = () => $pinnedIds.set(readPinnedIds())

    refresh()
    const timer = setInterval(refresh, 5000)
    window.addEventListener('storage', refresh)

    return () => {
      clearInterval(timer)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  // Which profiles' last load threw — drawn as a note on their own row.
  const loadFailures = useValue($loadFailures) || []
  const failedProfiles = new Set(loadFailures.map(entry => String(entry?.name ?? entry)))
  const failedByName = new Map(
    loadFailures.map(entry => [String(entry?.name ?? entry), String(entry?.message || '')])
  )
  // The search box and the needle it drives are TWO atoms (see scheduleSearch):
  // the box follows every keystroke, the sweep waits for a pause. `query` is
  // therefore the SETTLED needle, which is what `visibleRows`, the query keys
  // and `searching` all key off.
  const queryInput = useValue($searchInput)
  const query = useValue($searchQuery)
  const health = useValue($searchHealth)
  // "Archive all up to this point" — the pending cut. It is confirmed UNDER the
  // session row it was opened on (The reviewer, 2026-11-03: "the confirmation box
  // should be under the selected session, not at the top of the list"), and
  // never in a modal: this pane asks in place, like the row's own delete strip.
  const archiveCut = useValue($archiveCut)
  const setArchiveCut = next => $archiveCut.set(next)
  const [kind, setKind] = useState('all')
  const [activity, setActivity] = useState('all')
  const [editing, setEditing] = useState(null)
  // The roster's inline "new section" field. Its only reader is the roster body;
  // the flat list has no sections of its own to create.
  const [creating, setCreating] = useState(false)
  // The row whose Edit profile dialog is open (the ROW, not its name: the
  // dialog needs the document it is editing).
  const [editingProfileRow, setEditingProfileRow] = useState(null)
  // The folder being edited — the same `$sections` object the rail and the roster
  // headings draw, so one dialog serves both surfaces.
  const [editingFolderId, setEditingFolderId] = useState('')
  const editingFolder = ($sections.get().sections || []).find(section => section.id === editingFolderId) || null
  // The group whose "Add profiles…" picker is open, or null.
  const [adding, setAdding] = useState(null)
  // P11 select mode — transient by design (see the note above sessionKey).
  const [selecting, setSelecting] = useState(false)
  const [selectedKeys, setSelectedKeys] = useState([])

  // Right-click NEVER starts a batch (the user, 2026-12-01: "right-clicking on a
  // session should not activate multiselect, the user already has the option to
  // 'select'"). While a batch IS open it extends it — that is how the eleventh row
  // joins. "Select" in the row menu is the only door in.
  const rightClickSelect = key => {
    if (!selecting) {
      return
    }

    setSelectedKeys(keys => clickSelect(keys, key))
  }
  const [selectStatus, setSelectStatus] = useState('')
  const [batching, setBatching] = useState(false)
  // Delete fires on the second press (see SelectBar). Reset on every batch and
  // whenever the tick set moves, so "armed" never survives into another choice.
  const [armedDelete, setArmedDelete] = useState(false)
  // P10 drag state: which grip is held, and what is under the pointer. Both are
  // transient — a drag that never lands leaves nothing behind.
  const [drag, setDrag] = useState(null)
  // Where the held row IS (the ghost's anchor). Set on the press and on every move
  // of the pane's own drag listener.
  const [dragPoint, setDragPoint] = useState(null)
  const [dropAt, setDropAt] = useState(null)
  const [trace, setTrace] = useState('')
  // Session rename is its own slot: the group field and a session field can be
  // on screen at once, and only one of them is ever armed.
  const [editingSession, setEditingSession] = useState(null)
  // ONE slot: a group is created first and only ever RENAMED afterwards (see
  // createGroupNow), so there is no "new group being named" state to keep in
  // step with anything. The reviewer, 2026-10-10: "Don't give them a text box to fill
  // in before the group is created."
  // Which profiles are revealing their hidden sessions. A view preference, so
  // it lives in this window only (the hiding itself is persisted).
  const [showHidden, setShowHidden] = useState({})
  // The section whose "Add profiles…" picker is open, or null — the pane's OWN
  // slot; `editing` below is the section being renamed.

  const roster = useQuery({ queryKey: ROSTER_KEY, queryFn: fetchRoster, refetchInterval: POLL_MS, staleTime: 2000 })
  const rows = roster.data || []
  const needle = query.trim().toLowerCase()
  const searching = needle.length >= SEARCH_MIN_CHARS
  const names = rows.map(row => row.name).join('|')

  // ONE query for the whole pane (a hook per profile would be a hook in a
  // loop). Keyed by the roster and the needle, so it re-arms when either
  // moves and otherwise hits cache.
  const deep = useQuery({
    queryKey: [...SEARCH_KEY, needle, names],
    queryFn: () => searchInSessions(rows.map(row => row.name), needle),
    enabled: searching && rows.length > 0,
    staleTime: 30000,
    retry: false
  })
  // What the STORES answered. Merged with the drawn rows once those are known —
  // the deep search reads `state.db` (and the archive), which is a different
  // answer from the one the list was drawn from, and a session whose stored title
  // is null while its row shows a title used to be invisible to search (the user,
  // 2026-12-04: "I tried to search for the name of a session, but it never showed
  // up").
  const deepHits = deep.data || {}

  // Perso has no collapsed profile: the FLAT list IS every profile's session
  // list, so every profile is fetched — one query, keyed by the roster, polling
  // at the pane's usual cadence so titles and ages stay live.
  //
  // The page asked for is FLAT_FETCH, not the roster's ten: a global activity
  // sort can only be right if each profile hands over enough rows to sort, and
  // the drawn page is capped once, below.
  const expanded = useValue($expanded)
  // The rail's filter and the aggregate lights it paints — the same atoms the
  // roster rows read, so a disc and a row can never disagree.
  const persoProfile = useValue($persoProfile)
  const profileDots = useValue($profileDots)
  const profileLights = useValue($profileLights)
  const railSectionOrder = useValue($railSectionOrder)
  const openNames = rows.map(row => row.name).sort()
  const sessions = useQuery({
    queryKey: [ID, 'sessions', openNames.join('|'), FLAT_FETCH],
    queryFn: () => refreshSessions(openNames, FLAT_FETCH),
    enabled: openNames.length > 0,
    refetchInterval: POLL_MS,
    staleTime: 2000,
    retry: false
  })
  const byProfile = sessions.data || {}
  // What is on screen is always findable (see mergeSearchHits).
  const hits = searching ? mergeSearchHits(byProfile, deepHits, needle) : {}
  // Which profile the RAIL is narrowing the flat list to, resolved against the
  // profiles that exist RIGHT NOW: a filter parked on a profile that has been
  // deleted or hidden draws the whole list rather than an empty one nobody can
  // explain, and the stored name is left alone so the profile coming back
  // brings its filter back with it.
  //
  // Function scope, not the list's branch: the toolbar above reports this
  // slice's session count in both bodies, and a value declared inside the
  // branch is one ReferenceError away from a pane that draws nothing.
  const profileOrder = useValue($profileOrder)
  const railProfile = rows.some(row => row.name === persoProfile) ? persoProfile : ''
  // The rail narrows whichever map feeds the list — the hits while a search is
  // live, the recent page otherwise — so a needle and a profile compound
  // instead of one silently winning (see ProfileRail).
  // Which profile section (bot group) each profile is filed in — read once, so the
  // rail's blocks and the new-session picker can never disagree about a group.
  const filedByProfile = Object.fromEntries(
    rows
      .map(row => {
        const fromBots = row?.botsMeta && row.botsMeta.sectionId ? String(row.botsMeta.sectionId) : ''
        const id = fromBots || String((model.members || {})[row.name] || '')

        return id ? [row.name, id] : null
      })
      .filter(Boolean)
  )

  const flatSource = restrictByProfile(searching ? hits : byProfile, railProfile)
/** What an empty filtered list should SAY. Three different truths wear the same
 *  face: the read failed, the listing answered nothing over a session the app can
 *  otherwise see, or the profile really holds nothing. */
  const emptyProfileNote = name => {
    const key = String(name)
    const failure = failedByName.get(key)

    if (failure) {
      return `${key}: ${failure}`
    }

    // The backend's own refusal is a better answer than "no sessions": a plugin
    // route is scoped per profile, and a profile that has not enabled Personae
    // can never show this pane's data.
    const refusal = doorRefusals.get(key)

    if (refusal) {
      return /plugin not found/i.test(refusal)
        ? `${key}: Personae is not enabled for this profile (hermes -p ${key} config: plugins.enabled)`
        : `${key}: ${refusal}`
    }

    const newest = Number((rows.find(row => String(row.name) === key) || {}).messages) || 0

    if (newest > 0) {
      return `${key}: the listing came back empty, but its newest session has ${newest} messages`
    }

    return t('viewAllEmpty')
  }
  const nothingInProfile =
    Boolean(railProfile) && !searching && Object.keys(flatSource).length === 0
  // 2.4.0: the boxes are the desktop's PROJECTS. The tree is read on the same
  // poll as the session load, and the document is recomputed from it in the
  // effect below — the pane WRITES `messenger-session-groups-v1`, it does not
  // author membership any more.
  const projectTrees = useQuery({
    queryKey: [ID, 'projects-tree', openNames.join('|')],
    queryFn: () => loadProjectTrees(openNames),
    enabled: openNames.length > 0,
    refetchInterval: POLL_MS,
    staleTime: 2000,
    retry: false
  })

  // NO PROJECT-DERIVED GROUPS ANY MORE (the user, 2026-12-03: "New session groups
  // keep appearing, now 'hermes-webui', 'workspace' '.hermes' … A session group is
  // just a way for the user to group multiple sessions regarding a particular
  // topic"). The desktop's project tree was being mirrored into the group document
  // on every poll, so every cwd (a workspace path, ~/.hermes) arrived as a box the
  // user never made. A group now exists only because someone filed a session into
  // it — the session menu's Group verbs are the only door.
  useNoProjectGroups()
  // The flat list's own view state: how many top-level items are drawn
  // ("Show more"), whether the archived section is open, and whether hidden
  // rows are revealed (a GLOBAL door here — there is no profile row to carry a
  // per-profile one).
  // The flat list draws EVERY row it fetched: "All" is a statement about the
  // whole set, not about the first page of it.
  const [flatCap, setFlatCap] = useState(Number.POSITIVE_INFINITY)
  const [archOpen, setArchOpen] = useState(() => readStored(ARCHIVE_OPEN_KEY, false) === true)
  const [revealHidden, setRevealHidden] = useState(() => readStored(REVEAL_HIDDEN_KEY, false) === true)

  const toggleArchOpen = () =>
    setArchOpen(open => {
      const next = !open

      persist(ARCHIVE_OPEN_KEY, next)

      return next
    })

  const toggleRevealHidden = () =>
    setRevealHidden(revealed => {
      const next = !revealed

      persist(REVEAL_HIDDEN_KEY, next)

      return next
    })

  /** Commit an inline session rename, then drop the field. The list picks the
   *  new title up on its next poll (the query key does not change). */
  const submitSessionRename = async (profile, session, name) => {
    try {
      await renameSession(session, profile, name)
    } catch (error) {
      host.notifyError?.(String(error?.message || error))
    }

    setEditingSession(null)
  }
  const nowMs = Date.now()
  const shown = visibleRows(rows, { activity, kind, matchesByProfile: hits, nowMs, query })
  const blocks = groupRows(shown, model)
  // A search that found NOTHING anywhere is its own answer, and a silent one is
  // what makes a working search look broken: the pane says so instead of
  // drawing an unchanged roster.
  const noHits = searching && shown.length === 0
  // "Archive all up to this point" (The reviewer, 2026-10-16). Two steps on purpose:
  // READ the profile's whole history (`session.list`) to work out the cut, then
  // confirm the count before anything moves. The rows on screen are a capped,
  // sorted, possibly filtered page — a bulk verb that computed its set from them
  // would report one number and act on another.
  const openArchiveUpTo = async (session, profile) => {
    let entries = []

    try {
      entries = sessionsUpTo(await listAllSessions(profile), sessionIdOf(session) || session?.id)
    } catch (error) {
      host.notifyError?.(String(error?.message || error))

      return
    }

    if (!entries.length) {
      setSelectStatus(t('nothingOlder'))

      return
    }

    setSelectStatus('')
    setArmedDelete(false)
    // The ANCHOR is the row the verb was picked on: the bar is drawn under it.
    // Every id that row answers to is kept, so a refetch that renames the tip
    // still finds it (see cutAnchorIds).
    setArchiveCut({ anchorIds: [...cutAnchorIds(session)], entries, profile })
  }
  const runArchiveCut = async () => {
    const cut = archiveCut

    if (!cut) {
      return undefined
    }

    setBatching(true)

    const { done, failed } = await runOverSessions(cut.entries, archiveSessionEntry)

    setBatching(false)
    setArchiveCut(null)
    setSelectStatus(failed ? `${done} ${t('archived')} · ${failed} ${t('failed')}` : `${done} ${t('archived')}`)
    await queryClient.invalidateQueries({ queryKey: ROSTER_KEY })
    await queryClient.invalidateQueries({ queryKey: [ID, 'view'] })

    return undefined
  }
  // Resolved against the WHOLE roster, not the visible slice: filtering a row
  // out of view must not quietly drop it from the batch.
  // Resolved against the rows AS DRAWN (see rowsWithSessions): one list per
  // profile, keyed by what the pane fetched, never the roster's session-less
  // row — that bug left the whole batch bar dead.
  const tickRows = rowsWithSessions(rows, byProfile)
  const ticks = selectedSessions(tickRows, selectedKeys)
  const batch = async (send, label) => {
    setBatching(true)

    const { done, failed } = await runOverSessions(ticks, send)

    setBatching(false)
    setArmedDelete(false)
    setSelectStatus(failed ? `${done} ${label} · ${failed} ${t('failed')}` : `${done} ${label}`)
    setSelectedKeys([])
    await queryClient.invalidateQueries({ queryKey: ROSTER_KEY })
  }
  const runDelete = () => {
    if (!armedDelete) {
      setArmedDelete(true)
      setSelectStatus(`${ticks.length} ${t('selected')} — ${t('delete')}?`)

      return undefined
    }

    return batch(deleteSessionEntry, t('deleted'))
  }
  /** Apropos over the tick set: one group child per profile the ticks came from
   *  (a digest is scoped to one profile). The created child is opened by
   *  aproposGroupSession itself, so this only reports the receipt. */
  const runApropos = async () => {
    setBatching(true)

    try {
      const made = await aproposSelection(ticks)

      setSelectStatus(`${made} ${t('aproposMade')}`)
    } catch (error) {
      setSelectStatus(t('failed'))
      host.notifyError?.(String(error?.message || error))
    }

    setBatching(false)
    setArmedDelete(false)
    setSelectedKeys([])
    await queryClient.invalidateQueries({ queryKey: ROSTER_KEY })
  }
  const leaveSelect = () => {
    setSelecting(false)
    setSelectedKeys([])
    setArmedDelete(false)
    setSelectStatus('')
  }
  /** A grip was grabbed. `preventDefault` on the pointerdown already stopped the
   *  browser's own text-selection drag; this only records WHAT is moving. */
  const startDrag = (event, next) => {
    event?.preventDefault?.()
    setDrag(next)
    setDragPoint({ x: event?.clientX || 0, y: event?.clientY || 0 })
    setTrace(DND_TRACE ? `grip down: ${JSON.stringify(next)}` : '')
  }

  // ── P10: dragging ─────────────────────────────────────────────────────────
  // window-level listeners, attached only while a drag is live: a grip's own
  // pointer stream ends the moment the pointer leaves the grip — which is
  // exactly where the user is heading (another row, another group).
  useEffect(() => {
    if (!drag || typeof window === 'undefined') {
      return undefined
    }

    const move = event => {
      setDragPoint({ x: event.clientX, y: event.clientY })

      const pane = document
        .elementFromPoint?.(event.clientX, event.clientY)
        ?.closest?.('[data-pane-scroll]')

      if (pane) {
        const rect = pane.getBoundingClientRect()
        const edge = 28

        if (event.clientY < rect.top + edge) {
          pane.scrollTop -= 14
        } else if (event.clientY > rect.bottom - edge) {
          pane.scrollTop += 14
        }
      }

      setDropAt(elementAt(event.clientX, event.clientY))
    }
    /** Abandon a gesture without committing. Without this a pointercancel (OS
     *  drag, touch pan, window switch) left `drag` set, so the NEXT stray
     *  pointerup committed a drop the user never made. */
    const abort = () => {
      setDropAt(null)
      setDrag(null)
      setDragPoint(null)
    }
    const up = event => {
      const target = elementAt(event.clientX, event.clientY)
      const action = dropAction(drag, target)

      setDropAt(null)
      setDrag(null)
      setDragPoint(null)
      setTrace(
        DND_TRACE
          ? `drag ${drag.kind} → target ${JSON.stringify(target)} → action ${JSON.stringify(action)}`
          : ''
      )
      commitDrop(drag, target)
    }
    const onKey = event => {
      if (event.key === 'Escape') {
        abort()
      }
    }

    if (typeof document !== 'undefined' && document.body) {
      document.body.style.cursor = 'grabbing'
      // An item-first drag starts ON the row's own text, so the browser would
      // otherwise paint a text selection across the list while the pointer
      // moves. Restored in the cleanup below.
      document.body.style.userSelect = 'none'
    }

    itemDrag.busy = true

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', abort)
    window.addEventListener('blur', abort)
    window.addEventListener('keydown', onKey)

    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', abort)
      window.removeEventListener('blur', abort)
      window.removeEventListener('keydown', onKey)

      if (typeof document !== 'undefined' && document.body) {
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }

      itemDrag.busy = false
    }
  }, [drag])

  /** "Move to project": one `session.workspace.move` per session in the tick
   *  set, with the failures reported in the batch status exactly like the other
   *  batch verbs (brief, 2.4.0). Home is refused and says so — a session's
   *  project follows its cwd, so there is nothing to move it TO. */
  async function moveToProject(profile, ids, projectId) {
    const list = (ids || []).map(String).filter(Boolean)

    if (!list.length) {
      return
    }

    setBatching(true)

    const send = async id => {
      const res = await moveSessionsToProject(profile, [id], projectId)

      if (res.refused) {
        throw new Error('refused')
      }

      if (res.failed) {
        throw new Error('failed')
      }
    }
    const { done, failed } = await runOverSessions(list, send)
    // `moveSessionsToProject` answers a refusal as `refused`; asking it per id
    // keeps the tally honest without a second code path for the batch.
    const refused = !projectCwdFor(profile, projectId) || String(projectId || '') === NO_PROJECT_ID

    setBatching(false)
    setSelectStatus(
      refused
        ? t('moveToHome')
        : failed
          ? `${done} ${t('moved')} · ${failed} ${t('failed')}`
          : `${done} ${t('moved')}`
    )
    await queryClient.invalidateQueries({ queryKey: [ID, 'sessions'] })
  }

  /** Apply whatever the drop meant. Every branch is a call the menu items can
   *  already make, so dragging is a second way to reach the same writes — never
   *  a parallel path with its own rules. */
  const commitDrop = (dragged, target) => {
    const action = dropAction(dragged, target)

    if (!action) {
      return
    }

    if (action.kind === 'section') {
      reorderSections(action.id, action.onto)

      return
    }

    if (action.kind === 'file') {
      moveToSection([action.name], action.section)

      return
    }

    if (action.kind === 'sessionFile') {
      // WHICH KIND OF BOX IS IT? A project box is a workspace, so the drop moves
      // the session's cwd (`session.workspace.move`). A box the plugin made
      // (`sg-…`) has no cwd at all, and routing it through the workspace verb
      // made "drag a session into another group" a silent no-op — the refusal
      // path only had a label for Home. Membership is a document write
      // (the user, 2026-12-06: "allow the user to drag and drop sessions from one
      // group to another").
      if (projectCwdFor(action.profile, action.group)) {
        void moveToProject(action.profile, action.ids, action.group)

        return
      }

      fileIntoSessionGroup(action.profile, action.group, action.ids)

      return
    }

    if (action.kind === 'sessionUnfile') {
      // …and the other direction: out of a plugin group, onto the plain list.
      fileIntoSessionGroup(action.profile, null, action.ids)

      return
    }

    if (action.kind === 'projectRefused') {
      setSelectStatus(t('moveToHome'))

      return
    }

    if (action.kind === 'sessionGroupOrder') {
      reorderSessionGroups(action.profile, action.id, action.onto)

      return
    }

    if (action.kind === 'order') {
      const block = blocks.find(candidate => candidate.scope === action.scope)
      const current =
        model.order?.[action.scope] || (block?.rows || []).map(entry => entry.name)

      setOrder(action.scope, placeNames(current, action.name, action.onto, action.side))

      return
    }

    if (action.kind === 'sessionOrder') {
      // `byProfile` IS the list on screen (`sessions: byProfile[row.name]`), so
      // the order written here is the order the user was looking at.
      setSessionOrder(
        action.profile,
        nextSessionIds(
          byProfile[action.profile] || [],
          sessionOrder[action.profile],
          action.id,
          action.onto,
          action.side
        )
      )
    }
  }
  const filters = { activity, kind }
  // ONE element, rendered wherever it belongs: under the row it was opened on.
  // Both screens that offer the verb take this as a prop and place it (see
  // isCutAnchor), so the bar cannot drift back to the top of the list — and a
  // cut whose row is no longer drawn still surfaces, at the top of ITS profile.
  const cutBar = archiveCut
    ? jsx(
        ArchiveCutBar,
        {
          busy: batching,
          count: archiveCut.entries.length,
          onCancel: () => setArchiveCut(null),
          onRun: runArchiveCut,
          profile: archiveCut.profile,
          t
        },
        'archive-cut'
      )
    : null

  // P7 drill-down. Every hook above has already run unconditionally, so this
  // early return is safe: the pane body becomes one profile's session list
  // until the back button clears the view.
  if (view) {
    return jsx(SessionListView, {
      cut: archiveCut,
      cutBar,
      editingSession,
      kind: view.kind,
      nowMs,
      onArchiveUpTo: openArchiveUpTo,
      // The drill-down draws real SessionRows, and a SessionRow's Group menu
      // calls three handlers. None of them were passed here, so the verbs threw
      // on `undefined` and the menu item did nothing — one screen's menu must be
      // the same menu, not the same labels.
      onCreateAproposGroup: entries => {
        const list = entries?.length ? entries : []

        return aproposCreateGroup(list).then(made => {
          if (made.length) {
            // The drill-down closes on a created child: the session it seeds is
            // filed by its own cwd, so there is no group to open for renaming —
            // 2.4.0 has no group of ours to rename at all.
            $listView.set(null)
          }

          return made
        })
      },
      // 2.4.0: filing a session into a box IS moving it to that desktop
      // project — one real `session.workspace.move`, not a private membership
      // write. The target carries `projectId`; a Home target is refused inside
      // `moveSessionsToProject` (there is nothing to move TO).
      onMoveGroup: (name, payload, keys) =>
        moveSessionsToProject(
          name,
          sessionGroupMoveTargets({ profile: name, selectedKeys: keys, sessionId: payload?.sessionId }),
          payload?.projectId ?? null
        ),
      onBack: () => $listView.set(null),
      onRenameCancel: () => setEditingSession(null),
      onRenameSession: (session, name) => setEditingSession({ id: session.id, profile: name }),
      onRenameSubmit: submitSessionRename,
      profile: view.profile,
      t
    })
  }

  // The roster's own composition (filter → group into sections). The flat list
  // below ignores both: it sorts everything itself.
  const shownRows = isRoster
    ? visibleRows(rows, { activity, kind, matchesByProfile: hits, nowMs, query })
    : rows
  const rosterBlocks = isRoster ? groupRows(shownRows, model) : []

  let body

  if (isRoster) {
  
    if (roster.isPending) {
      body = jsx(LoadingRows, {})
    } else if (roster.isError) {
      body = jsx(ErrorState, {
        className: 'px-2 py-4',
        description: String(roster.error?.message || roster.error || ''),
        title: t('loadFailed')
      })
    } else if (!shownRows.length && !model.sections.length) {
      body = jsxs('div', {
        className: 'flex min-h-0 flex-1 flex-col',
        children: [
          jsx('img', {
            alt: '',
            'data-personae-mark': '',
            src: MARK_SRC,
            style: {
              borderRadius: '22%',
              display: 'block',
              height: 56,
              margin: '28px auto 0',
              opacity: 0.9,
              width: 56
            }
          }),
          jsx(EmptyState, {
            description: rows.length ? t('filteredHint') : t('emptyHint'),
            title: rows.length ? t('filtered') : t('empty')
          })
        ]
      })
    } else {
      body = jsx('div', {
        className: LIST_CLASS,
        children: rosterBlocks.map((block, index) =>
          jsxs(
            'div',
            {
              className: 'grid min-w-0 grid-cols-1',
              children: [
                block.id
                  ? jsx(SectionHeading, {
                      block,
                      index,
                      onAddProfiles: target => setAdding(target),
                      dropTarget: dropAt?.group === block.id,
                      onDelete: target => deleteSection(target.id),
                      onDragStart: startDrag,
                      // The folder's face: one dialog, shared with the rail's
                      // right-click on the same folder.
                      onEditGroup: target => setEditingFolderId(String(target.id)),
                      onMove: delta => moveSection(block.id, delta),
                      onRename: target => {
                        setCreating(false)
                        setEditing({ id: target.id, name: target.name })
                      },
                      onSort: mode => setSort(block.scope, mode),
                      scopeCount: rosterBlocks.filter(candidate => candidate.id).length,
                      sort: model.sort?.[block.scope] || 'activity'
                    })
                  : null,
                editing && editing.id === block.id
                  ? jsx(NameField, {
                      initial: editing.name,
                      label: t('groupName'),
                      onCancel: () => setEditing(null),
                      onSubmit: name => {
                        renameSection(editing.id, name)
                        setEditing(null)
                      }
                    })
                  : null,
                block.collapsed
                  ? null
                  : jsx(
                      'div',
                      {
                        'data-folder-bubble': block.id ? String(block.id) : undefined,
                        className: 'grid min-w-0 gap-0.5',
                        style: {
                          // An open folder is ONE object, drawn in the folder's OWN
                          // colour — the same fill the session-group box uses
                          // (22%), with the colour as its edge, because a 14% wash
                          // was invisible under the rows' hover fills (the user,
                          // 2026-12-04: "I don't see the profiles surrounded by the
                          // rounded bubble. Use the color chosen in the modal").
                          // The unfiled bucket gets no bubble — it is the absence
                          // of a folder.
                          background: block.color
                            ? profileColorSoft(block.color, 22)
                            : block.id
                              ? 'var(--chrome-action-hover)'
                              : undefined,
                          border: block.color ? `1px solid ${block.color}` : undefined,
                          borderRadius: block.id ? 10 : undefined,
                          padding: block.id ? '2px 3px 3px' : undefined
                        },
                        children: block.rows.map(row =>
                      jsx(
                        ProfileRow,
                        {
                          cut: archiveCut,
                          cutBar,
                          editingSession,
                          expanded: Boolean(expanded[row.name]),
                          hits: hits[row.name],
                          isCurrent: row.name === currentProfile,
                          nowMs,
                          onView: (name, kind) => {
                            $listView.set({ kind, profile: name })
                            setRoutineProfile(name)
                          },
                          onArchiveUpTo: openArchiveUpTo,
                          searching,
                          drag,
                          dropAt,
                          onDragStart: startDrag,
                          scope: block.scope,
                          onSelect: (name, storedId) => {
                            setSelecting(true)
                            setSelectedKeys([sessionKey(name, storedId)])
                          },
                          onRightClickSelect: key => {
              rightClickSelect(key)
            },
                          loadFailed: failedProfiles.has(row.name),
                          onEditProfile: setEditingProfileRow,
                          // Unticking the LAST row is how the user leaves select
                          // mode, which is what tickState reports (see it).
                          onToggleSelect: key => {
                            const next = tickState(selectedKeys, key)
  
                            setArmedDelete(false)
                            setSelectedKeys(next.keys)
                            setSelectStatus('')
  
                            if (next.empty) {
                              setSelecting(false)
                            }
                          },
                          selectedKeys,
                          selecting,
                          t,
                          onRenameCancel: () => setEditingSession(null),
                          onRenameSession: (session, profile) => {
                            setEditing(false)
                            setEditingSession({
                              id: String(session.id),
                              profile,
                              title: String(session.title || '')
                            })
                          },
                          onRenameSubmit: submitSessionRename,
                          showHidden,
                          onToggleHidden: name =>
                            setShowHidden(previous => ({ ...previous, [name]: !previous[name] })),
                          onMoveGroup: payload =>
                            moveSessionsToProject(
                              row.name,
                              sessionGroupMoveTargets({
                                profile: row.name,
                                selectedKeys,
                                sessionId: payload?.sessionId
                              }),
                              payload?.projectId ?? null
                            ),
                          // "Apropos (On that topic)": the child is seeded from the
                          // TICK SET (the right-click rule has already made the row
                          // real) and filed by its own cwd — 2.4.0 has no group to
                          // create or rename, because a box IS a desktop project.
                          onCreateAproposGroup: entry => {
                            const entries = ticks.length ? ticks : [entry]

                            return aproposCreateGroup(entries)
                          },
                          onToggleGroup: id => toggleSessionGroupCollapsed(row.name, id),
                          onMoveGroupOrder: (id, delta) => moveSessionGroup(row.name, id, delta),
                          // Selecting a profile IS clicking it: the right-hand
                          // tile follows the left pane (the user, 2026-10-09), so one
                          // click decides both halves of the window.
                          onToggle: name => {
                            toggleExpanded(name)
                            setRoutineProfile(name)
                          },
                          row,
                          sessionOrder: sessionOrderState,
                          sessions: byProfile[row.name]
                        },
                        row.name
                      )
                        )
                      },
                      `bubble-${block.id || 'all'}`
                    ),
                !block.collapsed && !block.rows.length
                  ? jsx('div', {
                      className: 'px-2 py-1 pl-4 text-[0.75rem] text-(--ui-text-quaternary)',
                      children: t('groupEmpty')
                    })
                  : null
              ]
            },
            block.id || 'all'
          )
        )
      })
    }
  } else if (roster.isPending) {
    body = jsx(LoadingRows, {})
  } else if (roster.isError) {
    body = jsx(ErrorState, {
      className: 'px-2 py-4',
      description: String(roster.error?.message || roster.error || ''),
      title: t('loadFailed')
    })
  } else if (!shown.length) {
    body = jsxs('div', {
      className: 'flex min-h-0 flex-1 flex-col',
      children: [
        jsx('img', {
          alt: '',
          'data-personae-mark': '',
          src: MARK_SRC,
          style: {
            borderRadius: '22%',
            display: 'block',
            height: 56,
            margin: '28px auto 0',
            opacity: 0.9,
            width: 56
          }
        }),
        jsx(EmptyState, {
          description: rows.length ? t('filteredHint') : t('emptyHint'),
          title: rows.length ? t('filtered') : t('empty')
        })
      ]
    })
  } else {
    // ── the flat list ─────────────────────────────────────────────────────
    // ONE handler bundle for both screens that draw a session row (the live
    // list and the archived section): the two must offer the SAME menu, not the
    // same labels on different verbs.
    // "Hide all up to this point": the cut is a MOMENT read across EVERY
    // profile's whole history — not just this row's profile, and not just the
    // page on screen (The reviewer, 2026-11-11: "it refers to all sessions from all
    // profiles"). A capped page would hide a dozen rows and report the job done.
    const hideUpTo = async (session, profile) => {
      const anchorId = sessionIdOf(session) || String(session?.id || '')
      const at = (Number(session?.started_at) || 0) * 1000

      // A row that cannot be placed in time hides ONLY itself: an unknown
      // moment must never sweep the fleet.
      if (!at) {
        return anchorId ? hideSessions(profile, [anchorId]).length : 0
      }

      let lists = []

      try {
        lists = await Promise.all(
          rows.map(async row => {
            try {
              return [row.name, await listAllSessions(row.name)]
            } catch {
              return [row.name, []]
            }
          })
        )
      } catch {
        lists = Object.entries(byProfile)
      }

      let hidden = 0

      for (const [name, list] of lists) {
        const ids = cutRowsByMoment(list, name, at, { field: 'started', inclusive: true }).map(
          entry => entry.id
        )

        if (ids.length) {
          hideSessions(name, ids)
          hidden += ids.length
        }
      }

      // The anchor is named explicitly: a listing row without `started_at`
      // would be dropped by the cut and the click would look like a no-op.
      if (anchorId) {
        hideSessions(profile, [anchorId])
      }

      return hidden
    }
    // Opening a row: read it, remember that, and let the app's own unread store
    // hear it too — the dot is core's component and paints what that store says.
    const openRow = (profile, session, sessions) => {
      const id = sessionIdOf(session) || String(session?.id || '')

      noteSeen(id, sessionActivityMs(session))
      noteOpened(id)
      ackStoredSessionId?.(id, profile)

      return openSessionInProfile(profile, sessions, id)
    }
    const persoHandlers = {
      editingSession,
      onHideUpTo: hideUpTo,
      onOpenRow: openRow,
      onArchiveUpTo: openArchiveUpTo,
      onCreateAproposGroup: entry => {
        const entries = ticks.length ? ticks : [entry]

        return aproposCreateGroup(entries)
      },
      // Filing = a real workspace move (2.4.0). No delete/rename/create: a box is
      // a desktop project and only its chrome (colour, order, collapse, Apropos)
      // belongs to this pane.
      onMoveGroup: (profile, payload) =>
        moveSessionsToProject(
          profile,
          sessionGroupMoveTargets({ profile, selectedKeys, sessionId: payload?.sessionId }),
          payload?.projectId ?? null
        ),
      onMoveGroupOrder: (profile, id, delta) => moveSessionGroup(profile, id, delta),
      onRenameCancel: () => setEditingSession(null),
      onRenameSession: (session, profile) => {
        setEditing(false)
        setEditingSession({
          id: String(session.id),
          profile,
          title: String(session.title || '')
        })
      },
      onRenameSubmit: submitSessionRename,
      onRightClickSelect: key => {
              rightClickSelect(key)
            },
      onSelect: (profile, storedId) => {
        setSelecting(true)
        setSelectedKeys([sessionKey(profile, storedId)])
      },
      // Unticking the LAST row is how the user leaves select mode (tickState).
      onToggleSelect: key => {
        const next = tickState(selectedKeys, key)

        setArmedDelete(false)
        setSelectedKeys(next.keys)
        setSelectStatus('')

        if (next.empty) {
          setSelecting(false)
        }
      },
      onToggleGroup: (profile, id) => toggleSessionGroupCollapsed(profile, id),
      selectedKeys,
      selecting,
      ticks
    }
    // While a query is live the MATCHES are the list (the roster's own
    // precedence rule), so the flat view is fed the hits instead of the recent
    // page — and a profile that answers the needle is never hidden because it
    // had nothing recent. `flatSource` (function scope, above) is that map
    // narrowed again by the rail.

    // Bot Mode groups profiles too (Group A, Group B, Group C…), and a
    // profile filed THERE should stand here in the same place (the user, 2026-12-03:
    // "in bot mode you can see profiles are grouped … that grouping should be shown
    // in the vertical profile rail"). Those sections are read from the profile's own
    // `ui_meta['hermes-bots']` — the document Bot Mode writes — and this pane's own
    // sections still win where they exist, so nothing the user made here moves.
    const botFiled = {}
    const botSections = []

    for (const row of rows) {
      const meta = row?.botsMeta && typeof row.botsMeta === 'object' ? row.botsMeta : {}
      const id = String(meta.sectionId || '').trim()

      if (!id) {
        continue
      }

      botFiled[row.name] = id

      if (!botSections.some(section => section.id === id)) {
        botSections.push({ id, name: String(meta.sectionName || '').trim() || t('groupFallback') })
      }
    }

    const railSections = orderSections(
      withSectionFace(
        [...botSections, ...(model.sections || []).filter(section => !botSections.some(mine => mine.id === section.id))],
        model.sections
      ),
      railSectionOrder
    )
    const railSectionIds = railSections.map(section => String(section.id))
    const railFiled = { ...botFiled, ...filedByProfile }

    const railBlocksList = railBlocks({
      collapsed: model.collapsed || [],
      filed: railFiled,
      order: profileOrder,
      rows,
      sections: railSections
    })

    if (DEBUG_RAIL_DOTS) {
      const probe = (railBlocksList || [])
        .filter(block => block.kind === 'group')
        .map(block => {
          const light = folderRollup(block.rows, profileDots)

          const paint = aggregatePaint(
            block.rows.map(member => member.name),
            profileLights
          )

          return {
            count: light.count,
            folder: block.name,
            members: block.rows.map(
              member =>
                `${member.name}:${profileDots?.[member.name]?.state || 'none'}:${aggregatePaint([member.name], profileLights)?.witness || '-'}`
            ),
            pulse: light.pulse,
            state: light.state,
            witness: paint?.witness || paint?.state || '-'
          }
        })
      // Per-profile: what the row's light names, and what the pane decided about
      // it. This is the line that answers "why is THIS row dark".
      const detail = {}

      for (const row of rows || []) {
        const light = profileLights?.[row.name]
        const paint = aggregatePaint([row.name], profileLights)

        detail[row.name] = [
          light?.newest || '-',
          light?.newestLive || '-',
          paint?.mode || 'none',
          paint?.witness || '-',
          profileDots?.[row.name]?.state || '-'
        ].join('|')
      }

      const line = JSON.stringify({
        folders: probe,
        profiles: detail,
        rows: (rows || []).length
      })

      // No console line here any more: it wrote a 400-character JSON blob into
      // the app's log on every dot change, which is a diagnostic, not a feature.
      railDotProbeLast = line
    }

    body = jsxs('div', {
      // The rail sits BESIDE the list, not above it: the pane is a 280px
      // column, and a horizontal strip of twenty-six faces would eat a row of
      // the list it is filtering. `min-h-0 flex-1` is what makes both columns
      // scrollable on their own inside a pane that no longer scrolls.
      className: 'flex min-h-0 min-w-0 flex-1 items-stretch',
      children: [
        jsx(ProfileRail, {
          // The Discord layout: groups in the SECTIONS' order, members under an
          // open group, unfiled profiles after — the same section store the
          // roster's group boxes fold with, so a fold lands in BOTH views
          // (the user, 2026-12-01: "these options should apply to both views").
          blocks: railBlocksList,
          dots: profileDots,
          lights: profileLights,
          onEditProfile: setEditingProfileRow,
          onEditGroup: block => setEditingFolderId(String(block.id)),
          onFileInto: (name, sectionId) => moveToSection([name], sectionId),
          onToggleGroup: id => toggleCollapsed(id),
          // The rail's own order: the store first, then everything the store has
          // never seen, in the backend's order (orderProfiles). The menu verbs step
          // one disc; the drag drops a disc onto another.
          onMove: (name, delta) => {
            const names = orderProfiles(rows, profileOrder).map(row => row.name)
            const from = names.indexOf(name)

            if (from >= 0 && names[from + delta]) {
              setProfileOrder(moveProfileOrder(profileOrder, rows, name, names[from + delta], delta < 0))
            }
          },
          onNewGroup: row => {
            const id = createSection(nextSectionName())

            // Create, then file the profile you aimed at — make-first, fill-second.
            if (id) {
              moveToSection([row.name], id)
            }
          },
          onNewest: row => openProfileSessions(row, byProfile[row.name] || []),
          onNewSession: name => newSession(name),
          onPick: setPersoProfile,
          onReorder: (name, targetName, before) =>
            setProfileOrder(moveProfileOrder(profileOrder, rows, name, targetName, before)),
          // A folder dropped on another folder re-orders the RAIL's column (see
          // $railSectionOrder). A folder dropped on a PROFILE disc lands beside
          // that profile's own folder, which is the only anchor the column has.
          onReorderSection: (id, onto, before) =>
            setRailSectionOrder(reorderSectionIds(railSectionIds, id, onto, before)),
          onReorderSectionOnProfile: (id, profileName, before) => {
            const onto = String(railFiled[profileName] || '')

            if (onto && onto !== String(id)) {
              setRailSectionOrder(reorderSectionIds(railSectionIds, id, onto, before))
            }
          },
          profiles: orderProfiles(rows, profileOrder),
          selected: railProfile,
          t
        }, 'profile-rail'),
        jsxs('div', {
          // The list column is its own scroller, and the box a drag auto-scrolls.
          'data-pane-scroll': '',
          className: 'grid min-h-0 min-w-0 flex-1 grid-cols-1 content-start overflow-y-auto overflow-x-hidden',
          children: [
            // A profile with nothing in the page is an ANSWER, not a blank
            // body: without this the filtered list reads as "loading" forever.
            nothingInProfile
              ? jsx('div', {
                  className: 'min-w-0 px-2.5 py-1 text-[0.75rem] text-(--ui-text-quaternary)',
                  'data-profile-filter-empty': railProfile,
                  // An empty list is an ANSWER, and it must say WHICH one: "read
                  // zero" and "the read failed" look identical on screen and send
                  // the user to the wrong place.
                  children: emptyProfileNote(railProfile)
                }, 'rail-empty')
              : null,
            jsx(PersoList, {
              byProfile: flatSource,
              cap: flatCap,
              cut: archiveCut,
              cutBar,
              // Group drag lives in the pane (its window-level listeners own the
              // gesture); the list only reports what is held and what is under it.
              drag,
              dropAt,
              handlers: persoHandlers,
              nowMs,
              onDragStart: startDrag,
              onMore: () => setFlatCap(count => count + FLAT_PAGE),
              onToggleHidden: toggleRevealHidden,
              profileRows: Object.fromEntries(rows.map(row => [row.name, row])),
              revealHidden,
              searching,
              t
            }, 'flat-list'),
            // The archive is a SECTION of this one list, not a drill-down: it is
            // the same pane, one scroll further, and it is the only listing that
            // needs the pane's own backend (see loadArchivedRows). It follows
            // the rail too — a filter that left nineteen other profiles' archived
            // rows underneath would be half a filter.
            jsx(ArchivedSection, {
              handlers: persoHandlers,
              names: railProfile ? [railProfile] : rows.map(row => row.name),
              nowMs,
              onToggle: toggleArchOpen,
              open: archOpen,
              profileRows: Object.fromEntries(rows.map(row => [row.name, row])),
              t
            }, 'archived-section')
          ]
        }, 'flat-body')
      ]
    })
  }

  // Layout contract for this pane: NOTHING here may scroll sideways. The list is
  // a grid, whose implicit `auto` track takes its minimum from the widest child's
  // MIN-CONTENT — so a single unshrinkable band (or one long unbreakable token)
  // widens the track past the pane, and `overflow: auto` then scrolls the row's
  // right edge — where the caret and the drag grip live — out of view. the user,
  // 2026-10-10: "The arrow and the grip icon should always be visible regardless
  // of the pane width." So: clip x, let every band shrink, and keep the chrome
  // that must never leave (leading caret, trailing grip) shrink-0.
  return jsxs('div', {
    // `data-pane-scroll` marks the box a drag auto-scrolls (see the move
    // handler): a ten-row list is taller than the pane, so without it the rows
    // past the fold cannot be reached while a grip is held.
    // TWO scroll regions in the Perso view: the rail and the list, each its own
    // (the user, 2026-12-01: "rail scrolling is not separate yet, only one scroll for
    // both lists"). That needs the PANE to stop scrolling and the BODY to be the
    // bounded box — a `min-h-0 flex-1` row inside `overflow-hidden` — otherwise the
    // rail's `overflow-y-auto` has no height to overflow and grows with the list.
    // The roster is untouched: it has no rail, so it keeps the pane's own scroll.
    ...(isRoster ? { 'data-pane-scroll': '' } : {}),
    className: cn(
      'flex h-full min-h-0 flex-col overflow-x-hidden text-sm',
      isRoster ? 'overflow-y-auto' : 'overflow-hidden'
    ),
    children: [
      jsx(Toolbar, {
        // The toolbar's unit here is the SESSION: this list is every profile's
        // sessions at once, and "3/22 profiles" said nothing about it. No
        // `onNewGroup`: sections belong to the roster (see Toolbar).
        //
        // It counts the RAIL's slice, because the number has to describe what
        // the list below it is drawing — a "42 sessions" over a filtered list of
        // three is the pane lying about itself.
        // No count line: the heading is gone (see Toolbar). The live sweep
        // numbers it carried are still on `liveInfo` for the status check.
        // Profile groups are a ROSTER verb: filing a SESSION into a project is a
        // different thing (a box, derived from the desktop's own tree) and keeps
        // its own menu. This was dropped when the flat list took over the
        // toolbar, which is why the roster lost the only way to make a group of
        // profiles (the user, 2026-11-13).
        // THREE nouns on the + (the user, 2026-12-01). A SESSION group is this
        // pane's own document, so it is created here and named "Group #N" — the
        // same made-then-rename shape the session groups have always had.
        onNewGroup: () => {
          const profile = currentProfile || 'default'

          createSessionGroup(profile, nextGroupName(profile, false), [])
        },
        // "New session → which profile?" is a dialog ONLY while the rail is on All
        // profiles; with a profile chosen the rail has already answered the question
        // (the user, 2026-12-03: "if a particular profile is selected on the rail, the +
        // button opens a new session with the selected profile").
        // …and with a profile selected the + is that press, not a menu: the rail
        // already answered which profile (the user, 2026-12-06).
        directProfile: railProfile,
        onNewSessionDialog: () => (railProfile ? newSession(railProfile) : $newSessionOpen.set(true)),
        onFiles: openCoreFiles,
        onSettings: () => $settingsOpen.set(true),
        // The right-hand surfaces, grouped behind one button (see Toolbar).
        onJobs: () => host.revealPane?.(`${ID}:routines`),
        onScreen: currentProfile ? () => openScreenPane(currentProfile, currentProfile) : null,
        // The view button: one press, the other body. `setPaneView` writes the
        // atom and the pref together, so a hot reload and a relaunch agree.
        onView: () => setPaneView(isRoster ? 'list' : 'roster'),
        rows,
        t,
        toasts,
        view: isRoster ? 'roster' : 'list'
      }),
      jsx(SettingsDialog, {
        activity,
        onActivity: setActivity,
        onClose: () => $settingsOpen.set(false),
        onToggleToasts: toggleToasts,
        open: settingsOpen,
        t,
        toasts
      }),
      jsx(NewSessionDialog, {
        // The picker is grouped by the same BOT GROUPS the rail and the roster use
        // (the user, 2026-12-01: "session picker modal, use the bot groups to group
        // them in the modal as well").
        groups: pickerGroups({
          filed: filedByProfile,
          rows,
          sections: model.sections || [],
          t
        }),
        onClose: () => $newSessionOpen.set(false),
        onPick: name => newSession(name),
        open: newSessionOpen,
        rows,
        t
      }),
      DND_TRACE
        ? jsx('div', {
            // Temporary instrument: `break-all` + inline overflow-wrap because a
            // JSON payload has no break opportunities and would otherwise widen
            // the list's grid track — the pane's own width, moved by the thing
            // measuring it.
            className: 'min-w-0 break-all px-2 py-1 text-[0.75rem] text-(--ui-text-quaternary)',
            style: { overflowWrap: 'anywhere' },
            children: trace || 'dnd trace armed (v2) — grab a grip'
          })
        : null,
      selecting
        ? jsx(
            SelectBar,
            {
              armed: armedDelete,
              busy: batching,
              count: ticks.length,
              onApropos: runApropos,
              onArchive: () => batch(archiveSessionEntry, t('archived')),
              onClear: () => {
                setArmedDelete(false)
                setSelectedKeys([])
              },
              onClose: () => batch(closeSession, t('closed')),
              onDelete: runDelete,
              onDone: leaveSelect,
              onSelectAll: () => {
                setArmedDelete(false)
                setSelectedKeys(allSessionKeys(tickRows))
              },
              status: selectStatus,
              t
            },
            'select-bar'
          )
        : null,
      jsx(
        AddProfilesDialog,
        {
          onClose: () => setAdding(null),
          onToggle: name => {
            if (!adding) {
              return
            }

            // Already in this group? Then this click files it OUT — membership is
            // a map, so "out" is simply the absence of the key.
            moveToSection([name], model.members[name] === adding.id ? UNASSIGNED : adding.id)
          },
          open: Boolean(adding),
          profiles: rows.map(row => ({
            inside: Boolean(adding) && model.members[row.name] === adding.id,
            label: row.label,
            name: row.name
          })),
          section: adding
        },
        'add-profiles'
      ),
      jsx(
        EditFolderDialog,
  EditProfileDialog,
        {
          onClose: () => setEditingProfileRow(null),
          open: Boolean(editingProfileRow),
          queryClient,
          row: editingProfileRow
        },
        'edit-profile-dialog'
      ),
      jsx(
        EditFolderDialog,
        {
          onClose: () => setEditingFolderId(''),
          open: Boolean(editingFolder),
          section: editingFolder
        },
        'edit-folder-dialog'
      ),
      jsxs('div', {
        className: 'flex min-w-0 items-center gap-1 px-2.5 pb-1.5',
        children: [
          jsx(SearchField, {
            'aria-label': t('search'),
            containerClassName: cn('min-w-0 flex-1', query ? 'opacity-100!' : 'opacity-50 focus-within:opacity-100'),
            inputClassName: 'w-full text-[0.75rem] placeholder:text-(--ui-text-tertiary)',
            onChange: scheduleSearch,
            placeholder: t('searchPlaceholder'),
            value: queryInput
          }),
          jsx(FilterMenu, { kind, onKind: setKind, rows, t })
        ]
      }),
      searching && deep.isFetching
        ? jsx('div', {
            className: 'px-2.5 pb-1 text-[0.75rem] text-(--ui-text-quaternary)',
            children: t('searching')
          })
        : null,
      // The search's own receipt, and the one thing that must never be quiet:
      // if the pane's backend is not reachable the sweep is TITLES ONLY, and
      // "no match" plus "could not read the bodies" used to draw the same
      // screen — which is why "search is not working" was undiagnosable.
      searching && (health?.unavailable || health?.failed?.length)
        ? jsx('div', {
            className: 'min-w-0 truncate px-2.5 pb-1 text-[0.75rem] text-(--ui-text-quaternary)',
            'data-search-health': health?.unavailable ? 'unavailable' : 'failed',
            title: (health?.failed || []).join(', '),
            children: health?.unavailable
              ? t('searchUnavailable')
              : `${t('searchTitlesOnly')}: ${(health?.failed || []).join(', ')}`
          })
        : null,
      noHits
        ? jsx('div', {
            className: 'min-w-0 truncate px-2.5 pb-1 text-[0.75rem] text-(--ui-text-quaternary)',
            'data-search-empty': needle,
            children: `${t('searchNothing')} “${needle}”`
          })
        : null,
      // The held row follows the pointer: the same ghost the rail draws, for a
      // session or a group (the user, 2026-12-01: "drag and drop should be live").
      drag && dragPoint
        ? jsx(
            'div',
            {
              'aria-hidden': 'true',
              'data-drag-ghost': String(drag.kind || ''),
              className:
                'pointer-events-none fixed z-50 max-w-56 truncate rounded-md bg-(--ui-bg-primary) px-2 py-1 text-[0.75rem] opacity-90 shadow-lg ring-1 ring-(--ui-stroke-tertiary)',
              style: { left: dragPoint.x + 12, top: dragPoint.y + 8 },
              children: drag.title || drag.name || drag.profile || 'Moving…'
            },
            'drag-ghost'
          )
        : null,
      // The cut used to be confirmed HERE (top of the list), which put the
      // question a screenful away from the row it was about (the user,
      // 2026-11-03). It is now placed by the row itself — see ProfileRow's
      // `cut`/`cutBar` and SessionListView's.
      body
    ]
  })
}

/** One-time prefs carry-over for Perso: `personae` -> `perso`.
 *
 *  `ctx.storage` is namespaced by the plugin's CURRENT id, so it cannot see the
 *  namespace the roster has been writing — this reads the renderer's own
 *  `localStorage` instead, copies every `hermes.plugin.personae.*` value into
 *  `hermes.plugin.perso.*`, and
 *  leaves the old entries in place: a COPY, never a move, so someone who rolls
 *  back to an older build finds their groups, colours and sort orders exactly
 *  where they left them. A key the new id has already written is never
 *  overwritten, which is what makes this idempotent.
 *
 *  Key names INSIDE the namespace are untouched: they are the wire contract with
 *  the pane's backend and with Personae Mobile (see `SYNC_LOCAL_PREFIX`).
 *
 *  Returns how many values it copied — the harness asserts on it. Storage that
 *  isn't there (the headless harness, an older shell) is a no-op, never a throw.
 */
function migrateLegacyStorage() {
  const store = typeof localStorage === 'undefined' ? null : localStorage

  if (!store || typeof store.length !== 'number') return 0

  // Perso inherits what the roster he has been using already wrote, so the
  // hidden set, the sort orders and the sections do not start from nothing on
  // the day he opens this pane. A COPY, never a move: rolling back to Personae
  // must find everything exactly where it was.
  const from = 'hermes.plugin.personae.'
  const to = 'hermes.plugin.perso.'
  let copied = 0

  try {
    // Snapshot the keys first: writing inside the loop would move `length`.
    const stale = []

    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i)

      if (key && key.startsWith(from)) stale.push(key)
    }

    for (const key of stale) {
      const next = to + key.slice(from.length)

      if (store.getItem(next) !== null) continue

      const value = store.getItem(key)

      if (value === null) continue

      store.setItem(next, value)
      copied += 1
    }
  } catch {
    // A full quota or a locked-down shell: prefs simply start fresh.
    return copied
  }

  return copied
}

/** Put the roster back beside the chat. ONE door, three launchers (keybind,
 *  palette row, and whichever of the titlebar/status-bar items survives).
 *
 *  A page cannot be this door: a 1.0 `routes` page is painted OVER the chat and
 *  the SDK exports no transcript and no composer, so the only surface that shares
 *  a window with a conversation is a pane — and this plugin already contributes
 *  one. `revealPane` is the sanctioned verb for an explicit user action
 *  (sdk/index.ts:1273) on the contribution-scoped id `<plugin>:<pane>`.
 *
 *  An older desktop has no reveal verb: the pane is registered and adopted on its
 *  own there, so the fallback says where it is instead of pretending it opened. */
function revealRosterPane(t) {
  if (typeof host.revealPane === 'function') {
    host.revealPane(PANE_ID)

    return true
  }

  host.notify?.({ kind: 'info', message: t('paneHint') })

  return false
}

/** THE PERSONAE ROW'S DOOR — reveal the column, then step back.
 *
 *  `sidebar.nav` can only navigate (payload `{ codicon, label, path }`, routes.ts:143),
 *  so "Personae" in the sidebar exercises a route. That route exists for exactly one
 *  frame: it reveals the roster column and returns to whatever the user was reading.
 *
 *  Why not a toggle (the user, 2026-12-13: "clicking the Personae plug-in button should
 *  reveal/hide the Personae Pane"): the plugin SDK exposes `revealPane` and
 *  `undismissPane` — a way in, not a way out. There is no `hidePane`, so a contributed
 *  button cannot put the column away again. The pane's own ✕ is that door (`hideOnly`),
 *  and core remembers it.
 *
 *  Why not a page (2.19.0): a page renders INSIDE the workspace pane, so it stood where
 *  the conversation goes and, being a navigation, it carried the user off the chat they
 *  were reading. The column is the surface; the row summons it.
 */
function RosterReveal() {
  const stepped = useRef(false)

  useLayoutEffect(() => {
    if (stepped.current) {
      return
    }

    stepped.current = true

    // A TOGGLE when the host has one (2.23.0's `togglePane`): the row puts the
    // column away and brings it back. Older desktops only reveal, and the row
    // then behaves as it did before — one door, no lie about a second one.
    if (typeof host.togglePane === 'function') {
      host.togglePane(PANE_ID)
    } else if (typeof host.revealPane === 'function') {
      host.revealPane(PANE_ID)
    }

    try {
      if (window.history.length > 1) {
        window.history.back()
      } else {
        host.navigate?.('/')
      }
    } catch {
      // a shell with no history still revealed the column, which is the point
    }
  }, [])

  return null
}

/** The launchers' glyph: the roster's icon, and how many sessions are waiting.
 *
 *  A COMPONENT, not the tool's own `badge` field: a tool's `data` is registered
 *  once, so a `badge: 3` frozen at register time is a lie by lunchtime. Passed as
 *  `jsx(PersonaeToolGlyph, {})` inside `icon`, it re-reads the atom on every
 *  change the launcher is on screen for. */
function PersonaeToolGlyph() {
  const waiting = useValue($awaitingCount)

  return jsxs('span', {
    className: 'inline-flex items-center gap-1',
    children: [
      jsx(Codicon, { name: 'organization' }),
      waiting > 0 ? jsx('span', { className: 'tabular-nums', children: String(waiting) }, 'waiting') : null
    ]
  })
}

/** The same launcher as a status-bar item. The classes are Kanban's own status
 *  pill, which the app already ships — a plugin loads at runtime, so a class the
 *  app never used is simply absent from its CSS (`tests/classes.mjs` proves it). */
function PersonaeStatusButton() {
  const waiting = useValue($awaitingCount)
  const t = usePluginI18n(ID)

  return jsxs('button', {
    className:
      'inline-flex h-full items-center gap-1 rounded-none px-1.5 text-[0.75rem] tabular-nums transition-colors text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground',
    onClick: () => revealRosterPane(t),
    title: t('rosterBesideChat'),
    type: 'button',
    children: [
      jsx(Codicon, { name: 'organization', size: '0.7rem' }),
      jsx('span', { children: t('paneTitle') }),
      waiting > 0 ? jsx('span', { children: String(waiting) }) : null
    ]
  })
}

export default {
  id: ID, // must match the folder name
  // The plugin's display name. It was 'Perso' while the flat list was a plugin
  // of its own; since 2.3.0 that list is a view of THIS pane, so the name is
  // the one on the tab and in the catalog.
  name: 'Personae',
  register(ctx) {
    ctxRef = ctx
    migrateLegacyStorage()
    loadPrefs()
    startSync(ctx)

    ctx.i18n.register({
      en: {
        activeNow: 'Active now',
        allProfiles: 'All profiles',
        // A Bot Mode section with no name of its own still needs a heading.
        groupFallback: 'Group',
        anyActivity: 'Any activity',
        anySessions: 'Any profile',
        bodyMatch: 'Message text match',
        cancelGroup: 'Cancel new group',
        empty: 'No profiles',
        emptyHint: 'Nothing came back from profiles.list.',
        files: 'Files',
        filesOpen: 'File browser (⌘J)',
        settings: 'Settings',
        settingsEmpty: 'Nothing to configure yet — this modal is where the pane’s own settings will live.',
        build: 'Build',
        panels: 'Panels',
        panelFiles: 'File browser',
        panelScreen: 'Profile screen',
        panelJobs: 'Scheduled jobs',
        newSessionGroup: 'New session group',
        newSessionPick: 'Which profile should the new session belong to?',
        activityLabel: 'Activity',
        filtered: 'Nothing matches',
        filteredHint: 'Loosen the search or the filters.',
        filters: 'Filter profiles',
        filtersActive: count => `Filters (${count} active)`,
        groupEmpty: 'Empty — right-click a profile → Move to section…',
        groupName: 'Group name',
        loadFailed: 'Could not load profiles',
        // The routines pane asked for these two keys and the bundle never had
        // them, so the dialog read `newJob` / `workdir` to the user.
        newJob: 'New job',
        workdir: 'Working directory',
        newGroup: 'New group',
        newSession: 'New session with…',
        noSessions: 'Without sessions',
        older: 'Older',
        paneTitle: 'Personae',
        rosterBesideChat: 'Personae: roster beside chat',
        paneHint: 'Personae sits in the left column beside the chat — open it from the tab strip.',
        // The flat list's profile rail (the avatar column that narrows the list
        // to one profile, with "All" on top).
        profileRail: 'Filter by profile',
        profilesLabel: 'profiles',
        // ── Perso's flat list ──
        archivedEmpty: 'Nothing archived.',
        archivedSection: 'Archived',
        archivedUnreadable: count =>
          count === 1
            ? '1 profile could not be read — the Perso backend is not mounted yet.'
            : `${count} profiles could not be read — the Perso backend is not mounted yet.`,
        hideHiddenRows: 'Hide hidden rows',
        loading: 'Loading…',
        readSection: 'Read',
        runningSection: 'Running',
        pinnedSection: 'Pinned',
        sessionsLabel: 'sessions',
        unreadSection: 'Unread',
        showHiddenRows: count => `Show hidden (${count})`,
        showMore: 'Show more',
        recentlyActive: 'Recently active',
        cancel: 'Cancel',
        create: 'Create',
        deliver: 'Deliver',
        dotIdle: 'Nothing unread',
        dotNeedsInput: 'Waiting for your answer',
        dotSummary: (needsInput, working, unread) =>
          [
            needsInput ? `${needsInput} waiting` : '',
            working ? `${working} working` : '',
            unread ? `${unread} unread` : ''
          ]
            .filter(Boolean)
            .join(' · '),
        dotUnread: 'Finished, unread',
        dotWorking: 'Working now',
        deleteJob: 'Delete job',
        jobName: 'Name',
        jobNameHint: 'Morning briefing',
        jobPrompt: 'Instruction',
        jobPromptHint: 'What should the job do when it fires?',
        jobSchedule: 'Schedule',
        lastResult: 'Last result',
        lastRun: 'Last run',
        model: 'Model',
        nextRun: 'next',
        overdueSince: 'overdue',
        rawSchedule: 'Raw schedule',
        repeat: 'Repeat',
        resultBlocked: 'Blocked by config',
        resultDeliveryFailed: 'Delivery failed',
        resultFailed: 'Failed',
        resultOk: 'Succeeded',
        routines: 'Scheduled jobs',
        routinesActive: 'active',
        routinesCreateFailed: 'The job was not created.',
        routinesEmpty: 'Nothing scheduled for any profile.',
        routinesHere: 'Nothing scheduled for this profile.',
        routinesOff: 'off',
        routinesOffline: 'Scheduler offline — jobs will not fire.',
        routinesPaused: 'paused',
        routinesUpdateFailed: 'The job was not updated.',
        schedule: 'Schedule',
        screenBack: 'Back to session',
        screenConnecting: 'Connecting…',
        screenHidden: 'Hidden — someone else is driving',
        screenLive: 'Live',
        screenMissing: 'No screen installed',
        screenOff: 'Screen stopped',
        screenOther: 'Someone else is on it',
        screenDriving: 'You are driving',
        screenFailed: 'The screen did not answer.',
        screenHandBack: 'Hand back',
        screenHintDriving: 'Click the view to type. Hand back to give the bot its screen.',
        screenHintWatch: 'Watching live. Take over to drive.',
        screenInstall: 'Install',
        screenInstallDone: 'Install finished.',
        screenInstallFailed: 'Install failed.',
        screenInstallLog: 'Install log',
        screenNotRunning: 'The screen is not running — Start it to watch or drive it.',
        screenReconnect: 'Reconnect',
        screenStart: 'Start',
        screenStop: 'Stop',
        screenStopForce: 'Someone else is driving. Stop the screen anyway?',
        screenStopForceSelf: 'You are driving this screen. Stop it anyway?',
        screenTaken: 'Someone else took control.',
        screenTakeOver: 'Take over',
        screenWorking: 'Working…',
        screenTitle: 'Screen',
        status: 'Status',
        search: 'Search profiles',
        searchPlaceholder: 'Search profiles and their sessions',
        searching: 'Searching sessions…',
        apropos: 'Apropos (beta)',
        aproposMade: 'Apropos groups created',
        archive: 'Archive',
        unarchive: 'Unarchive',
        archived: 'archived',
        delete: 'Delete',
        deleted: 'deleted',
        clear: 'Clear',
        close: 'Close',
        closed: 'closed',
        done: 'Done',
        failed: 'failed',
        // 2.4.0: the batch receipt for "Move to project". A move is a real
        // workspace change now, so the count is the thing the user reads back.
        moved: 'moved',
        moveToHome: 'Home holds sessions with no project — pick a real project.',
        select: 'Select sessions',
        selectAll: 'Select all',
        selected: 'selected',
        toasts: 'Activity toasts',
        toastsOff: 'Activity toasts off — click to enable',
        toastsOn: 'Activity toasts on — click to silence',
        viewAll: 'View all',
        viewAllEmpty: 'No sessions for this profile.',
        // The toolbar's view button is labelled by the view it SWITCHES TO, so
        // a press is never ambiguous about which body it produces.
        viewToRoster: 'Personae view — profiles, each with its sessions',
        viewToList: 'Perso view — every profile’s sessions in one list',
        viewArchiveUnavailable: 'Archive unavailable — the Perso backend is not mounted in this build.',
        viewArchived: 'View Archived',
        viewArchivedEmpty: 'Nothing archived for this profile.',
        viewHidden: 'View hidden',
        viewHiddenEmpty: 'Nothing hidden in Perso for this profile.',
        unhideAll: 'Unhide all',
        viewBack: 'Back',
        viewSessions: 'sessions',
        viewSearch: 'View matches',
        viewSearchEmpty: 'No sessions matched this keyword.',
        viewFilterEmpty: 'Nothing in this list matches the filter.',
        filterSessions: 'Filter this list',
        searchNothing: 'Nothing matched',
        searchTitlesOnly: 'Titles only (message search refused)',
        searchUnavailable: 'Titles only — message search is unavailable in this build.',
        archiveUpToAsk: count => `Archive the ${count} sessions older than this one?`,
        nothingOlder: 'Nothing older to archive',
        withSessions: 'With sessions'
      }
    })

    // `placement: 'left'` is the semantic role — the pane stacks (tabs) with
    // the existing panes of that role, which is the "tab beside Sessions |
    // Bots" behaviour. No `dock` gesture: a dock would move it to a specific
    // edge instead of joining the strip.
    // `hideOnly` is the sessions/Bots chrome (hermes-bots/plugin.tsx sets the
    // same flag): the tab carries NO ✕ — too easy to hit by accident — and the
    // zone menu / ⌘K show-or-hide it instead; deactivating the plug-in in
    // Capabilities → Plug-ins is how it goes away for good. NOT `uncloseable`:
    // that flag ALSO disables the ZONE's minimize (tree-group.tsx:428) and this
    // pane shares its zone with Sessions | Bots, so collapsing the left zone
    // would stop working.
    // The pane, and its title. ONE tab since 2.3.0: the flat cross-profile list
    // (Perso) is the same pane one press over — the toolbar's view button — so
    // it needs no tab of its own. the user, 2026-11-30: "change the view between
    // personae and perso"; a second tab could only ever redraw this one.
    // ── The way in: the roster BESIDE the chat ──────────────────────────────
    // Not a page. A 1.0 `routes` page is painted OVER the chat (SDK doc, "Two
    // shells") and the SDK exports no transcript and no composer — `openSession`
    // only navigates, `PluginOpenSessionOptions` has no split/tile option — so a
    // page can never show the conversation. The only surface that shares the
    // window with a chat is a PANE, which this plugin already contributes, and
    // `host.revealPane` is the sanctioned verb for an explicit user action
    // (sdk/index.ts:1273) on the contribution-scoped id `<plugin>:<pane>`
    // (the user, 2026-12-10: "C").
    const revealRoster = () => revealRosterPane(ctx.i18n.t)

    // The roster's number, kept fresh while the plugin is loaded: the launchers
    // are visible when the pane is not, so the pane's own poll cannot be their
    // source. Scoped timer when the host has one, and a disposed plain one when
    // it does not — an interval that outlives its plugin is the author's leak.
    void refreshAwaitingCount()

    if (typeof ctx.setInterval === 'function') {
      ctx.setInterval(refreshAwaitingCount, AWAITING_POLL_MS)
    } else {
      const awaitingTimer = setInterval(refreshAwaitingCount, AWAITING_POLL_MS)

      ctx.onDispose?.(() => clearInterval(awaitingTimer))
    }

    // Two launchers, same action: the titlebar tool (always visible, one click)
    // and the status-bar item (the bar the user already scans). They pick which one
    // to keep — both are live, both show the same number, both reveal the same
    // pane, so removing one later is a one-line delete.
    ctx.register({
      id: 'launcher',
      area: STATUSBAR_AREAS.right,
      order: 60,
      render: () => jsx(PersonaeStatusButton, {})
    })

    ctx.register({
      id: 'launcher',
      area: TITLEBAR_AREAS.right,
      order: 60,
      data: {
        id: `${ID}.roster`,
        // The tooltip then shows the label AND the keybind hint, so the tool is
        // also the discovery surface for ⌘⌥P / Ctrl+Alt+P.
        actionId: 'personae.revealRoster',
        icon: jsx(PersonaeToolGlyph, {}),
        label: ctx.i18n.t('rosterBesideChat'),
        onSelect: () => revealRoster()
      }
    })

    // ONE action id in two areas — the palette row points back at it, so ⌘K
    // shows the live combo. ⌘⌥P / Ctrl+Alt+P: core uses ⌥ only for its
    // `mod+alt+1…9` profile slots and Kanban has taken ⌘⌥N, so mod+alt+<letter>
    // is the free namespace a plugin command can own.
    const revealRows = [
      {
        id: 'reveal',
        area: PALETTE_AREA,
        data: {
          id: 'personae.revealRoster',
          action: 'personae.revealRoster',
          keywords: ['personae', 'perso', 'roster', 'profiles', 'sessions', 'beside chat'],
          label: ctx.i18n.t('rosterBesideChat'),
          run: revealRoster
        }
      },
      {
        id: 'reveal',
        area: KEYBINDS_AREA,
        data: {
          id: 'personae.revealRoster',
          category: 'view',
          defaults: ['mod+alt+p'],
          label: ctx.i18n.t('rosterBesideChat'),
          run: revealRoster
        }
      }
    ]

    // `registerMany` when the host has it, two calls when it does not: a plugin
    // that feature-detects one door and silently loses a register to the other
    // is a plugin with no keybind on an older desktop.
    if (typeof ctx.registerMany === 'function') {
      ctx.registerMany(revealRows)
    } else {
      revealRows.forEach(row => ctx.register(row))
    }

    // The pane itself. `hideOnly` chrome: no ✕ on the tab, and the zone menu /
    // ⌘K show-or-hide it; deactivating the plug-in is how it goes for good.
    //
    // `dock: { pane: 'workspace', pos: 'left' }` is what makes it a COLUMN that the
    // sidebar toggle cannot take down. Two failures led here (the user, 2026-12-10):
    //
    //   * as a `placement: 'left'` pane it became a TAB in the sessions group —
    //     `allowsGroup()` answers true for that placement, and adoption tries the
    //     declared dock anchor first; a tab in that zone disappears whenever the
    //     chat list is the active pane;
    //   * docked to the right of `sessions` it was a column at last, but still
    //     inside the LEFT ZONE, so the rail's Chats button (`toggleSidebarOpen`,
    //     the whole sidebar) took it down with the chat list.
    //
    // Anchored to `workspace`, the roster's group is a sibling of the sidebar
    // rather than a tenant of it: collapsing Chats hides Chats only. `placement:
    // 'left'` stays as the fallback for a layout with no `workspace` pane.
    ctx.register({
      id: 'column',
      area: 'panes',
      title: 'Personae',
      data: {
        dock: { pane: 'workspace', pos: 'left' },
        hideOnly: true,
        minWidth: MIN_PANE_WIDTH,
        //  No tab strip: a column has no siblings to switch between, and core's
        //  zone chrome is drawn for panes that do. Old desktops ignore the key.
        strip: false,
        //  'main', NOT 'left'. `placement: 'left'` is the LEFT ZONE — the one the
        //  Chats column lives in — so the roster was adopted INTO that group as a
        //  tab beside Chats: clicking a session fronted the group and what came up
        //  was Chats (the user, 2026-12-13: "now it's opening the Chats column when
        //  clicking on a session"). The workspace zone is the chat's own zone, and
        //  a `left` dock there is a sibling column, which is what a column means.
        placement: 'main',
        width: '280px'
      },
      render: () => jsx(MessengerPane, {})
    })

    // The sidebar row, next to Cahiers / AI Usage / Cron. It is a HOP (see
    // `RosterHop`): the row navigates, the route reveals the pane and steps
    // back. Registered after the panes so this plugin's own surface stays first
    // in the registry, and with an explicit `order` so it sits with the core
    // rows rather than under them.
    ctx.register({
      id: 'roster-route',
      area: ROUTES_AREA,
      title: 'Personae',
      data: { path: '/personae' },
      render: () => jsx(RosterReveal, {})
    })

    ctx.register({
      id: 'roster-nav',
      area: SIDEBAR_NAV_AREA,
      //  The nav list is sorted by each contribution's `order` (lowest first), so
      //  this one number is where the row sits: -2000 puts Personae above every
      //  plugin row this machine ships (home-dashboard registers -1000). Core
      //  rows (New session, Capabilities, Messaging…) are not part of that sort.
      //  Raise it — e.g. 10 — to let the other plugins sit above Personae.
      order: -2000,
      data: { codicon: 'organization', label: 'Personae', path: '/personae' }
    })

    // The right edge's Scheduled jobs tile — the same one Bots puts beside the
    // chat: `placement: 'main'` with a `right` dock (NOT the collapsible right
    // sidebar, which is what placement 'right' means), and `defaultCollapsed`
    // so it arrives as a thin vertical tab and takes no width off the chat
    // until the user opens it.
    //
    // Registered ONLY while the Messenger pane is on screen: a Scheduled jobs
    // tile must not squat beside the chat from an unrelated view, which is why
    // Bots gates its own this way. Feature-detected — a desktop without
    // `host.paneVisibility` keeps the always-registered behavior.
    const registerRoutines = () =>
      ctx.register({
        id: 'routines',
        area: 'panes',
        title: 'Scheduled jobs',
        data: {
          defaultCollapsed: true,
          dock: { pane: 'workspace', pos: 'right', enforce: true },
          placement: 'main',
          width: '250px'
        },
        render: () => jsx(RoutinesPane, {})
      })

    // The empty transcript of a session THIS pane opened: the profile's face and
    // name, the way Bot Mode introduces a bot chat. Registered LAST on purpose —
    // the panes are this plugin's own surface and come first in the registry.
    ctx.register({
      id: 'chat-empty',
      area: CHAT_EMPTY_AREA,
      data: { render: ({ sessionId }) => jsx(ProfileChatEmpty, { sessionId }) }
    })

    if (typeof host.paneVisibility === 'function') {
      const $visible = host.paneVisibility(PANE_ID)
      let disposeRoutines = null

      const syncRoutines = visible => {
        if (visible && !disposeRoutines) {
          disposeRoutines = registerRoutines()
        } else if (!visible && disposeRoutines) {
          disposeRoutines()
          disposeRoutines = null
        }
      }

      if (typeof $visible?.listen === 'function') {
        $visible.listen(syncRoutines)
      }

      syncRoutines(typeof $visible?.get === 'function' ? Boolean($visible.get()) : false)
    } else {
      registerRoutines()
    }
  }
}

/** Test seam — the pure decision layer, so the headless harness can exercise
 *  filtering and grouping without a DOM to type into. Not part of the plugin
 *  API: the app reads `default` and nothing else. */
export const __internals = {
  // ── Perso: the flat list's decision layer ──
  FOLDER_FACES,
  folderFace,
  FOLDER_COLLAGE_MAX,
  folderCollageMembers,
  $sections,
  toggleCollapsed,
  moveToSection,
  ArchivedSection,
  FLAT_FETCH,
  FLAT_PAGE,
  PersoList,
  PersoRow,
  flatProfileItems,
  flatSessionItems,
  hideSessions,
  loadArchivedRows,
  $opened,
  $seen,
  seedSeen,
  $lastActive,
  $sessionStates,
  activityMsFor,
  claimsChatEmpty,
  noteOpened,
  ProfileChatEmpty,
  bucketSessions,
  noteSeen,
  sessionActivityMs,
  sessionBucket,
  cutRowsByMoment,
  openCoreFiles,
  migrateLegacyStorage,
  applyPref,
  createSync,
  isEmptyPref,
  syncServerKey,
  syncStatus,
  SYNC_DEBOUNCE_MS,
  SYNC_META_KEY,
  SYNC_SERVER_KEYS,
  getPrefSync: () => prefSync,
  createGroupNow,
  dropAction,
  elementAt,
  $expanded,
  $listView,
  // ── the pane's view switch (Personae ⇄ Perso) ──
  $paneView,
  isBotChatSession,
  listConversations,
  listedSessionRows,
  NON_CONVERSATION_SOURCES,
  railGapBefore,
  railSlots,
  railToken,
  railTokenId,
  railTokenKind,
  folderRollup,
  aggregatePaint,
  $profileLights,
  orderSections,
  reorderSectionIds,
  bucketFolded,
  bucketFoldKey,
  toggleBucketFold,
  $bucketFolds,
  pickerGroups,
  railDragTarget,
  $newSessionOpen,
  $profileOrder,
  $settingsOpen,
  loadPrefs,
  PROFILE_ORDER_KEY,
  normalizeProfileOrder,
  railBlocks,
  railMenuEntries,
  orderProfiles,
  moveProfileOrder,
  setProfileOrder,
  DEFAULT_VIEW,
  VIEW_KEY,
  VIEW_MODES,
  normalizeView,
  setPaneView,
  // ── the flat list's profile rail (the avatar filter) ──
  $persoProfile,
  PROFILE_FILTER_KEY,
  ProfileRail,
  normalizePersoProfile,
  railAllDot,
  railTitle,
  restrictByProfile,
  setPersoProfile,
  Toolbar,
  $archiveCut,
  allSessionKeys,
  archiveSession,
  unarchiveSession,
  archiveSessionEntry,
  aproposChildren,
  aproposCreateGroup,
  childrenOfRow,
  linkForRow,
  memberGroupFor,
  rowIdentities,
  rowIdSet,
  storedKeyFor,
  aproposEntry,
  aproposSession,
  aproposSourceName,
  APROPOS_KEY,
  $apropos,
  buildAproposDigest,
  buildAproposGroupDigest,
  APROPOS_GROUP_MAX,
  ProfileRow,
  $profileDots,
  DOT_TITLE_KEY,
  dotStateFor,
  liveStatusForRow,
  liveStatusMap,
  stateForRow,
  LIVE_WORKING,
  ROLLUP_DOT,
  ROLLUP_INK,
  ROLLUP_LIST_LIMIT,
  rollupsFromLights,
  orphanHeads,
  dragArmed,
  guardClick,
  ITEM_DRAG_THRESHOLD,
  itemDrag,
  itemDragStart,
  aproposSelection,
  setSessionOrder,
  setSessionSort,
  deleteSessionEntry,
  normalizeSessionSort,
  sessionSortMode,
  SESSION_SORT_KEY,
  SESSION_SORT_LABELS,
  SESSION_SORT_MODES,
  $sessionSort,
  sortProfileSessions,
  withAproposChildren,
  aproposGroupCount,
  aproposChildTitle,
  aproposRetitlePlan,
  renameAproposGroup,
  aproposGroupSession,
  rememberAproposGroup,
  copySessionId,
  copyText,
  clip,
  messageText,
  normalizeApropos,
  rememberApropos,
  branchSession,
  closeSession,
  runOverSessions,
  selectedSessions,
  aproposEntriesFor,
  buildAproposGroupDigest,
  menuTargets,
  setHiddenForTargets,
  copySessionIds,
  sessionKey,
  SelectBar,
  toggleSelected,
  tickState,
  forgetApropos,
  forgetDeletedSession,
  unfileSession,
  isNotFound,
  aproposVerbKind,
  markSessionGroupApropos,
  noteReleased,
  releasedFor,
  aproposSources,
  $released,
  exportPayload,
  $routineProfile,
  $routinesEpoch,
  bumpRoutines,
  fetchRoutines,
  groupRows,
  moveSection,
  nextRunOverdueMs,
  FOLDER_ICONS,
  withSectionFace,
  PROFILE_SWATCHES,
  normalizeSections,
  setSections,
  updateSection,
  applySessionOrder,
  nextSessionIds,
  placeNames,
  setOrder,
  setSort,
  sortRows,
  RoutineDetail,
  SESSIONS_PER_PROFILE,
  SESSIONS_FILL_CAP,
  wantedSessionIds,
  nextSessionLimit,
  $loadFailures,
  botLabel,
  botsMetaOf,
  fillOf,
  sessionColorBox,
  deleteSessionChain,
  EditProfileDialog,
  botMetaPatch,
  CREATED_OPEN,
  CHILDLESS_OPEN,
  BRANCH_OPEN,
  INTENT_OPEN,
  EXPANDED_KEY,
  normalizeExpanded,
  humanPreview,
  listAllSessions,
  sessionLabel,
  sweepCandidates,
  listArchivedSessions,
  listProfileSessions,
  dockSessions,
  moveSessionToProject,
  newSession,
  normalizeColors,
  openProfileSessions,
  openSession,
  openSessionInProfile,
  projectCwd,
  refreshSessions,
  relTime,
  renameSession,
  RoutineCard,
  routineAction,
  routineRows,
  SectionHeading,
  SessionGroupHeading,
  SessionRow,
  createGroupHere,
  createSessionGroup,
  deleteSessionGroup,
  GroupColorRow,
  groupMenuNodes,
  hiddenFor,
  listHiddenSessions,
  moveSessionGroup,
  NameField,
  nextGroupName,
  nextSectionName,
  numberedName,
  sessionGroupMenuEntries,
  bucketSessions,
  dropAction,
  sessionGroupBlocks,
  $sessionGroups,
  $sessionOrder,
  flatSessionItems,
  BUCKETS,
  BUCKET_RANK,
  $unreadHold,
  railBubbleStyle,
  readPinnedIds,
  setPinned,
  $pinnedIds,
  mergeSearchHits,
  sessionMatches,
  $renamingGroup,
  clickSelect,
  rememberAproposGroup,
  rowsWithSessions,
  normalizeHidden,
  sessionCloseCandidates,
  setSessionHidden,
  unhideAll,
  moveSessionsToGroup,
  normalizeSessionGroups,
  profileSessionGroups,
  renameSessionGroup,
  reorderSessionGroups,
  sessionGroupBlocks,

  // ── 2.4.0: boxes ARE the desktop's projects ──
  NO_PROJECT_ID,
  NO_PROJECT_LABEL,
  PROJECT_GROUPS_MIGRATED_KEY,
  carryLegacyChrome,
  deriveProjectGroups,
  adoptBotSections,
  shouldResetGroups,
  syncProjectGroups,
  useNoProjectGroups,
  loadProjectTrees,
  markProjectGroupsMigrated,
  moveSessionsToProject,
  projectClaims,
  projectCwdFor,
  projectGroupsMigratedFor,
  projectTreeNodes,
  rememberProjectCwds,
  sameProjectGroups,
  syncProjectGroups,
  sessionGroupMoveTargets,
  sessionGroupShell,
  sessionMoveTarget,
  setSessionGroupColor,
  toggleSessionGroupCollapsed,
  $hiddenSessions,
  $sessionGroups,
  sessionColor,
  setSessionColor,
  toggleExpanded,
  bodyHit,
  bodySearch,
  matchesActivity,
  mergeBodyHits,
  searchInSessions,
  sessionMatches,
  listSearchHits,
  listMatch,
  moreHitsTarget,
  ArchiveCutBar,
  sessionsUpTo,
  cutAnchorIds,
  isCutAnchor,
  anySessionId,
  scheduleSearch,
  $searchHealth,
  $searchInput,
  $searchQuery,
  SEARCH_BODY_LIMIT,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MIN_CHARS,
  SessionListView,
  scheduleLabel,
  screenTone,
  screenVerbState,
  screenCloseVerdict,
  screenSocketUrl,
  createRfbStream,
  rfbSetPixelFormat,
  rfbSetEncodings,
  rfbUpdateRequest,
  rfbKeyMessage,
  rfbPointerMessage,
  parseServerInit,
  looksLikeServerInit,
  decodeRawRect,
  copyRectRegion,
  keysymFor,
  keysymsForEvent,
  pointerMaskFor,
  wheelMaskFor,
  leaseHeldBy,
  viewerHashOf,
  createScreenSession,
  releaseHeldKeys,
  attachScreen,
  detachScreen,
  screenLease,
  forwardKey,
  screenPointer,
  paintScreenFrame,
  allocateCanvas,
  screenStopQuestion,
  screenStopParams,
  noteScreenInstallLog,
  noteScreenInstallDone,
  resetScreenInstall,
  $screenInstall,
  openScreenPane,
  closeScreenPane,
  screenBackTarget,
  screenBackToSession,
  ScreenView,
  ScreenHero,
  rfbRequestedFormat,
  parseRfbFormat,
  rfbFormatBytes,
  visibleRows
}
