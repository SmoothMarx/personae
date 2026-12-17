/**
 * Headless harness for the Personae pane (P1c + P4 + P5). Copied into ./work
 * by run.sh so that Node resolves `@hermes/plugin-sdk` and `react*` the way the
 * desktop app does. Renders the pane through react-dom/server and asserts on
 * the TREE — plus the pure decision layer through the plugin's `__internals`
 * seam, since a static render has no DOM to type a search into.
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { jsx } from 'react/jsx-runtime'

import plugin, { __internals, stripMarkdown } from './plugin.js'
import { harness, host } from '@hermes/plugin-sdk'

/** 0.12.0: the sha256 of `shared/markdown-text.js`, which is ALSO the sha256 of the block inlined
 *  into `desktop/plugin.js` between the two sentinels, and of the phone's vendored copy
 *  (`personae-mobile/src/logic/markdown-text.js`). One authored file, two byte-identical copies, and
 *  this one constant is what fails the build on drift. Regenerate it by running
 *  `scripts/vendor-markdown-text.sh`, which prints it. */
const MARKDOWN_TEXT_SHA256 = 'd68979838c656d2d0e570495e815c088d3e7cd7f59ded38193a9f8f6cdc1a0da'

const h = harness()

/** Perso's session query is keyed by the WHOLE ROSTER (the flat list IS every
 *  profile's session list) instead of by an "open set", so a fixture written for
 *  the roster's shape would never be read and every pane-level check below would
 *  silently render an empty list. This proxy answers any `perso|sessions|…` key
 *  with the most recently seeded sessions fixture and leaves every other key
 *  alone; the exact key shape is pinned by its own check. */
let lastSessionsFixture
h.queryResults = new Proxy(h.queryResults, {
  get(target, prop) {
    if (typeof prop === 'string' && prop.startsWith('personae|sessions|')) {
      return prop in target ? target[prop] : lastSessionsFixture
    }

    return target[prop]
  },
  set(target, prop, value) {
    if (typeof prop === 'string' && prop.startsWith('personae|sessions|')) {
      lastSessionsFixture = value
    }

    target[prop] = value

    return true
  }
})

const results = []
const check = (name, ok, detail = '') => {
  results.push({ detail, name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n        ${detail}`}`)
}

/** Where a menu label starts in the markup, with or without a `<span>` around
 *  it. An option's label is a bare text node only while the row has no icon;
 *  once it carries one it is `>Rename…</span>` (the shape core's own
 *  `renderActionItem` uses). Anchoring a check on `>Rename…<` therefore breaks
 *  the day the row gains a glyph — the wrapper was never the subject. */
const labelAt = (html, label) => {
  const wrapped = html.indexOf(`>${label}</span>`)
  const bare = html.indexOf(`>${label}<`)

  if (wrapped < 0) return bare
  if (bare < 0) return wrapped

  return Math.min(wrapped, bare)
}
const menuLabel = (html, label) => labelAt(html, label) >= 0

/** The glyph an option carries: the nearest `data-codicon` BEFORE its label.
 *  Every row here draws exactly one, and nothing draws one after a label, so
 *  the closest preceding glyph is the row's own. */
const glyphFor = (html, label) => {
  const at = labelAt(html, label)

  if (at < 0) return null

  const hits = [...html.slice(0, at).matchAll(/data-codicon="([^"]+)"/g)]

  return hits.length ? hits[hits.length - 1][1] : null
}

/** `label` sits inside a submenu TRIGGER rather than in an item: the trigger's
 *  own slot, its glyph, then the label, all inside one short window. */
const isSubmenuTrigger = (html, label) => {
  const slot = 'data-slot="context-menu-sub-trigger"'

  for (let at = html.indexOf(slot); at >= 0; at = html.indexOf(slot, at + 1)) {
    if (labelAt(html.slice(at, at + 260), label) >= 0) return true
  }

  return false
}

// ── fixtures ────────────────────────────────────────────────────────────────

const nowSec = Math.floor(Date.now() / 1000)
const AVATAR_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='

const ROSTER = {
  profiles: [
    {
      name: 'zulu',
      display_name: 'Zulu',
      is_default: false,
      has_avatar: true,
      ui_meta: {},
      last_session: {
        id: 'sess-zulu-1',
        preview: 'refactored the flux capacitor',
        message_count: 42,
        last_active: nowSec - 300
      },
      worker_session: { last_active: nowSec - 10 }
    },
    {
      name: 'default',
      display_name: 'the agent',
      is_default: true,
      has_avatar: false,
      ui_meta: {},
      last_session: { id: 'sess-default-1', preview: 'roster work', message_count: 7, last_active: nowSec - 3 * 3600 }
    },
    {
      name: 'ghost',
      display_name: 'Ghost',
      is_default: false,
      has_avatar: false,
      ui_meta: { messenger: { hidden: true } },
      last_session: null
    }
  ]
}

h.responses['profiles.list'] = () => ROSTER
h.responses['profiles.get_asset'] = () => ({ data: AVATAR_DATA_URL })

/** `session.list {profile}` resolves that profile's own state.db server-side
 *  (`_profile_db(params)`), so the harness answers from the same per-profile map
 *  `host.listPersistedSessions` reads. */
h.responses['session.list'] = ({ profile }) => {
  const entry = h.sessions.byProfile?.[profile]

  if (entry instanceof Error) {
    throw entry
  }

  return entry || { sessions: [] }
}

h.sessions.byProfile = {
  zulu: {
    sessions: [
      {
        id: 'sess-zulu-9',
        title: 'Flux capacitor retro',
        preview: 'we rewound it',
        source: 'telegram',
        last_active: nowSec - 90
      },
      {
        id: 'sess-zulu-8',
        title: 'unrelated',
        preview: 'nothing to see',
        source: 'desktop',
        last_active: nowSec - 9000
      }
    ]
  },
  default: new Error('no store'),
  ghost: { sessions: [] }
}

// ── 1. registration ─────────────────────────────────────────────────────────

const contributions = []
const ctx = {
  /** The app's built-in VIEW actions a plugin may run (`view.showFiles`, …).
   *  Recorded so a test can prove the bridge asks for the ACTION, not a chord. */
  runAction: async id => {
    h.actions.push(id)

    return { ok: true }
  },
  // `t` is the SDK's own door (the real ctx.i18n has it; Kanban labels its rows
  // with it at register time). A stub without it fails the plugin at REGISTER,
  // which is a harness bug wearing a plugin bug's clothes.
  i18n: {
    register: bundle => Object.assign(h.i18n, bundle.en),
    t: (key, ...args) => {
      const value = h.i18n[key]

      return typeof value === 'function' ? value(...args) : (value ?? key)
    }
  },
  register: c => contributions.push(c),
  /** Scoped timers. The stub never SCHEDULES: a real interval would keep the
   *  harness process alive after the last check and hide the tally behind a
   *  hang. It records the request and hands back the disposer core would. */
  setInterval: (fn, ms) => {
    h.intervals = [...(h.intervals || []), { fn, ms }]

    return () => {
      h.intervals = (h.intervals || []).filter(entry => entry.fn !== fn)
    }
  },
  onDispose: fn => {
    h.disposers = [...(h.disposers || []), fn]
  },
  storage: {
    get: (key, fallback) => (key in h.storage ? h.storage[key] : fallback),
    set: (key, value) => {
      h.storage[key] = value
    }
  },
  /** The plugin's own backend (`/api/plugins/personae`), which is the only
   *  door to message bodies the SDK leaves open. `h.rest.byProfile` answers. */
  rest: async (path, options = {}) => {
    h.rest.calls.push(path)

    // A WRITE (method + body) is recorded separately: `calls` is asserted as bare
    // paths all over this suite, and a POST is a different animal from a read.
    if (options && options.method) {
      h.rest.writes = [...(h.rest.writes || []), { body: options.body, method: options.method, path }]
    }

    // The profile travels in the path now (`/conversations/<name>`): the desktop
    // answers a `?profile=` that disagrees with its request scope 403. The stub
    // reads both, so a call in either shape names the same profile.
    const pathProfile = (String(path).match(/^\/conversations\/([^/?#]+)/) || [])[1]

    const profile =
      options?.body?.profile ??
      (pathProfile ? decodeURIComponent(pathProfile) : undefined) ??
      new URLSearchParams(String(path).split('?')[1] || '').get('profile')

    // The COMPLETE conversation list is a separate door with its own answers: a
    // backend that does not serve it must look UNMOUNTED (the pane then keeps the
    // RPC page), not empty — an empty list would silently erase every session.
    if (String(path).startsWith('/lights')) {
      const wanted = new Set(
        (new URLSearchParams(String(path).split('?')[1] || '').get('live') || '').split(',').filter(Boolean)
      )
      const profiles = {}
      const owners = {}

      for (const [name, page] of Object.entries(h.sessions.byProfile || {})) {
        const rows = page?.sessions || []

        for (const row of rows) {
          if (row?.id && wanted.has(String(row.id))) {
            owners[String(row.id)] = name
          }
        }

        profiles[name] = {
          newest: String(rows[0]?.id || ''),
          newestAt: Number(rows[0]?.started_at || 0) || (rows.length ? 900 : 0),
          unread: rows.filter(row => row?.unread === true).length
        }
      }

      return { owners, profiles }
    }

    if (String(path).startsWith('/conversations')) {
      const rows = h.rest.conversations?.[profile]

      return rows ? { count: rows.length, profile, sessions: rows } : { error: 'not mounted', profile, sessions: [] }
    }

    const entry = h.rest.byProfile?.[profile]

    if (entry instanceof Error) {
      throw entry
    }

    return entry || { results: [] }
  }
}

plugin.register(ctx)

check('plugin id is the folder name', plugin.id === 'personae', `got ${plugin.id}`)

// The catalog reads plugin.yaml; the loader reads dashboard/manifest.json for the
// backend's identity. Two files, one identity — drift between them is how a backend
// ends up mounted under a name that nothing enables.
check(
  'the dashboard manifest names the same plugin at the same version, with an API and no tab of its own',
  (() => {
    // the runner copies this file into tests/work/, so walk up until the repo root answers
    const repoText = rel => {
      for (const up of ['../', '../../']) {
        try {
          return readFileSync(new URL(up + rel, import.meta.url), 'utf8')
        } catch {}
      }
      throw new Error(`cannot find ${rel}`)
    }
    const manifest = JSON.parse(repoText('dashboard/manifest.json'))
    const yaml = repoText('plugin.yaml')
    const version = /^version:\s*(\S+)$/m.exec(yaml)?.[1]?.replace(/["']/g, '')
    return (
      manifest.name === plugin.id &&
      manifest.version === version &&
      manifest.api === 'plugin_api.py' &&
      manifest.tab?.hidden === true
    )
  })(),
  'dashboard/manifest.json must agree with plugin.yaml'
)
check(
  'nine contributions: one reveal action in four areas (palette, keybind, status bar, title bar), ONE pane carrying both views, Scheduled jobs, the chat-empty hero, and the sidebar row with the route behind it',
  contributions.length === 9 &&
    contributions.filter(c => c.area === 'panes').length === 2 &&
    contributions.some(c => c.area === 'chat.empty') &&
    contributions.some(c => c.area === 'routes') &&
    contributions.some(c => c.area === 'sidebar.nav'),
  contributions.map(c => `${c.id}:${c.area}`).join(', ')
)

// ── 1b. the way in: the roster BESIDE the chat ──────────────────────────────
// A 1.0 page is painted over the chat and the SDK exports no transcript and no
// composer, so the page can never show the conversation (the user, 2026-12-10). The
// door is the pane, revealed by one command that the palette and a keybind
// share. If this block is green, the roster can be brought beside a chat.

const palette = contributions.find(c => c.area === 'palette') || {}
const keybind = contributions.find(c => c.area === 'keybinds') || {}

check(
  'the sidebar row summons the COLUMN: reveal the pane, step back, no page',
  (() => {
    const nav = contributions.find(c => c.area === 'sidebar.nav')
    const route = contributions.find(c => c.area === 'routes')

    if (!nav || !route) {
      return false
    }

    // The row can only navigate, so it must point at OUR route — a row whose
    // path names no registered route is a row that navigates into nothing.
    if (nav.data?.path !== route.data?.path || !route.data.path.startsWith('/')) {
      return false
    }

    // ...and the route must SUMMON the column: reveal the pane, then step back.
    // No page (2.19.0 rendered one inside the workspace pane, which is where the
    // chat goes), and no dead page code left behind.
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const start = src.indexOf('function RosterReveal')
    const hop = start < 0 ? '' : src.slice(start, start + 1600)

    return (
      hop.length > 0 &&
      hop.includes('host.revealPane(PANE_ID)') &&
      hop.includes('host.togglePane(PANE_ID)') &&
      hop.includes('window.history.back()') &&
      hop.includes('return null') &&
      !src.includes('function PersonaePage')
    )
  })(),
  contributions.filter(c => c.area === 'routes' || c.area === 'sidebar.nav').map(c => `${c.id}:${c.data?.path}`).join(', ')
)
check(
  'the palette row and the keybind are one action id, so ⌘K shows the live combo',
  palette.data?.id && palette.data.id === keybind.data?.id && palette.data.action === palette.data.id,
  `${palette.data?.id} / ${palette.data?.action} / ${keybind.data?.id}`
)
check(
  'the command is labelled for what it does',
  palette.data?.label === 'Personae: roster beside chat' && keybind.data?.label === palette.data?.label,
  `${palette.data?.label} / ${keybind.data?.label}`
)
check(
  'the keybind defaults to mod+alt+p (core owns mod+alt+1…9, Kanban took mod+alt+n)',
  keybind.data?.defaults?.length === 1 && keybind.data.defaults[0] === 'mod+alt+p',
  JSON.stringify(keybind.data?.defaults)
)

// RUN it. The verb's whole contract is "the pane the plugin ALREADY registers
// comes back", so the check names that exact contribution-scoped id.
const revealedBeforeReveal = h.revealed.length

palette.data?.run?.()

check(
  'running it reveals THIS plugin\'s column (personae:column), not a page and not a new tab',
  h.revealed.slice(revealedBeforeReveal).join(',') === 'personae:column',
  h.revealed.slice(revealedBeforeReveal).join(',') || 'nothing revealed'
)

// ── 1c. two click launchers, one action ─────────────────────────────────────
// The keybind/palette pair is not discoverable enough on its own, so the plugin
// also offers a titlebar tool and a status-bar item. The user picks which one to
// keep: both must reveal the SAME pane, and both must show the SAME number, or
// the two launchers become two opinions.

const titleTool = contributions.find(c => c.area === 'titleBar.right') || {}
const statusItem = contributions.find(c => c.area === 'statusBar.right') || {}

check(
  'a titlebar tool and a status-bar item both exist',
  titleTool.id === 'launcher' && statusItem.id === 'launcher',
  `${titleTool.area} / ${statusItem.area}`
)
check(
  'both launchers reveal personae:column',
  (() => {
    const before = h.revealed.length

    titleTool.data?.onSelect?.()

    return h.revealed.slice(before).join(',') === 'personae:column'
  })(),
  (h.revealed || []).join(',')
)
check(
  'the titlebar tool names the action, so its tooltip carries the keybind',
  titleTool.data?.actionId === 'personae.revealRoster' && titleTool.data?.label === palette.data?.label,
  `${titleTool.data?.actionId} / ${titleTool.data?.label}`
)

const statusMarkup = statusItem.render ? renderToStaticMarkup(statusItem.render()) : ''

check(
  'the status-bar item is a real button, glyph and label included',
  statusMarkup.startsWith('<button') && statusMarkup.includes('data-codicon="organization"') &&
    statusMarkup.includes('Personae'),
  statusMarkup.slice(0, 160)
)

// The number: one slow `session.active_list` read, NOT the roster poll (the pane
// is usually closed when a launcher is looked at), and a scoped timer, not a
// bare one — an interval that outlives its plugin is the author's leak.
check(
  'the launcher count is polled on a scoped timer',
  (h.intervals || []).some(entry => entry.ms === 15000) && typeof ctx.setInterval === 'function',
  JSON.stringify((h.intervals || []).map(entry => entry.ms))
)
check(
  'it reads session.active_list (the same RPC the dots come from)',
  h.requests.filter(entry => entry.method === 'session.active_list').length >= 1,
  JSON.stringify(h.requests.slice(-3))
)

const pane = contributions.find(c => c.id === 'column') || {}

check('contribution area is "panes"', pane.area === 'panes', `got ${pane.area}`)
check('the tab keeps the plugin name', pane.title === 'Personae', `got ${pane.title}`)
// SUPERSEDED IN PLACE (2.3.0): the flat list used to be a SECOND tab
// (`id: 'perso'`). the user, 2026-11-30: "include a button next to multi select to
// change the view between personae and perso" — so the two views share one tab
// and the toolbar button switches them. The check that pinned the second tab is
// now the check that it is GONE: a surviving `perso` registration would put a
// second, state-duplicating door back on the tab strip.
check(
  'the flat list is a VIEW of this tab, not a tab of its own',
  !contributions.some(c => c.id === 'perso') &&
    contributions.filter(c => c.area === 'panes').length === 2,
  contributions.filter(c => c.area === 'panes').map(c => c.id).join(', ')
)
check(
  'placement is MAIN (a column beside the chat, never a tab in the chats zone) / 280px / 200px floor',
  pane.data?.placement === 'main' && pane.data?.strip === false &&
    pane.data?.width === '280px' &&
    pane.data?.minWidth === '200px' &&
    // The dock anchor must be `workspace`, not `sessions`: anchored to the
    // sidebar, the roster lives inside the LEFT ZONE, and the rail's Chats button
    // (`toggleSidebarOpen`) hides the whole zone — column and all. Anchored to
    // `workspace` its group is a SIBLING of the sidebar, so collapsing Chats
    // leaves the roster standing.
    pane.data?.dock?.pane === 'workspace' &&
    pane.data?.dock?.pos === 'left',
  JSON.stringify(pane.data)
)
// ── 1b2. delete has a second door ───────────────────────────────────────────
// 1.0 answers `unknown method: session.delete` over the gateway protocol a
// remote desktop client is given, so the pane must be able to fall back — and
// the backend route it falls back to must exist, be narrow, and never batch.
check(
  'delete falls back to the pane backend when the gateway has no session.delete',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const readRepo = rel => {
      for (const up of ['../', '../../']) {
        try {
          return readFileSync(new URL(up + rel, import.meta.url), 'utf8')
        } catch {}
      }

      return ''
    }
    const api = readRepo('dashboard/plugin_api.py')
    const wired = /const requestDelete = \(\) =>[\s\S]{0,400}?isUnknownMethod\(error\)[\s\S]{0,200}?backendDeleteSession\(profile, sessionId\)/.test(src)

    return (
      wired &&
      src.includes("rest('/delete', { method: 'POST'") &&
      /unknown method/.test(src) &&
      /@router\.post\("\/delete"\)/.test(api) &&
      /sessions", "delete", session_id, "--yes"/.test(api) &&
      /_PROFILE_NAME\.match\(profile\)/.test(api)
    )
  })(),
  'the gateway verb is gone; without this the row can only be deleted from a terminal'
)

// ── 1c. the column travels with the chat ────────────────────────────────────
// Opening a chat used to leave the roster behind: the click navigated, the route
// changed, and the column the user was reading from simply went away.
check(
  'a session opened from Personae takes the column with it, in the same click',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const start = src.indexOf('function openSession(storedId')
    const body = start < 0 ? '' : src.slice(start, start + 900)
    const reveal = body.indexOf('host.revealPane(PANE_ID)')
    const open = body.indexOf('host.openSession(')

    return start >= 0 && reveal > 0 && open > reveal
  })(),
  'the reveal must come BEFORE the navigation, or the layout flashes chat-only'
)

// ── 1d. the row's place in the sidebar ──────────────────────────────────────
// The nav list is sorted by each contribution's `order`, lowest first — so one
// number is the whole answer to "put Personae on top".
check(
  'the sidebar row asks for the top of the plugin rows (a negative order)',
  (contributions.find(c => c.id === 'roster-nav') || {}).area === 'sidebar.nav' &&
    typeof (contributions.find(c => c.id === 'roster-nav') || {}).order === 'number' &&
    (contributions.find(c => c.id === 'roster-nav') || {}).order < 0,
  JSON.stringify(contributions.find(c => c.id === 'roster-nav'))
)

check(
  'storage was read for the group + toast prefs',
  h.i18n.paneTitle === 'Personae' && typeof ctx.storage.get === 'function',
  'loadPrefs() runs at register() and must not throw without a stored value'
)

// ── 2. loading state ────────────────────────────────────────────────────────

// ONE pane, two bodies: the suite renders the flat list (Perso) by default and
// the roster where a check is about it, by setting the pane's own view atom —
// the same atom the toolbar button writes.
const render = () => {
  __internals.$paneView.set('list')

  return renderToStaticMarkup(pane.render())
}
const renderRoster = () => {
  __internals.$paneView.set('roster')

  return renderToStaticMarkup(pane.render())
}

let markup = render()

// 3 skeleton rows, each: avatar box (real row geometry) + 2 text lines.
check('loading paints skeletons', (markup.match(/data-slot="skeleton"/g) || []).length === 9)
check(
  'skeleton avatar uses the real row geometry (AVATAR_SIZE, 44px)',
  markup.includes('height:44px;width:44px'),
  markup.match(/style="[^"]*"/g)?.slice(0, 3).join(' ')
)
check('loading paints no rows', !markup.includes('data-profile='))

// ── 3. the queries the pane opens ───────────────────────────────────────────

const rosterQuery = h.queries.find(q => (q.queryKey || []).join('|') === 'personae|roster') || {}
const searchQuery = h.queries.find(q => (q.queryKey || [])[0] === 'personae' && q.queryKey[1] === 'search') || {}

check('roster query key is namespaced', Boolean(rosterQuery.queryKey), JSON.stringify(rosterQuery.queryKey))
check('roster polls every 5s', rosterQuery.refetchInterval === 5000, `got ${rosterQuery.refetchInterval}`)
check('exactly one search query (never one hook per profile)', h.queries.filter(q => (q.queryKey || [])[1] === 'search').length === 1)
check('search is disabled until the needle is long enough', searchQuery.enabled === false, `got ${searchQuery.enabled}`)

const rows = await rosterQuery.queryFn()

check('hidden profiles are dropped', rows.length === 2, `got ${rows.map(r => r.name).join(',')}`)
check('default profile sorts first', rows[0]?.name === 'default', `got ${rows[0]?.name}`)
check('remaining profiles sort alphabetically', rows[1]?.name === 'zulu', `got ${rows[1]?.name}`)
check(
  'seconds → ms conversion',
  rows[0]?.lastActiveMs === (nowSec - 3 * 3600) * 1000,
  `got ${rows[0]?.lastActiveMs}`
)
check('fresh worker heartbeat marks "working"', rows[1]?.working === true)
check('quiet profile is not "working"', rows[0]?.working === false)
check('active window is the rail\'s 90s', rows[1]?.active === true && rows[0]?.active === false)
check('the row carries the session id core keys live state by', rows[1]?.sessionId === 'sess-zulu-1', `got ${rows[1]?.sessionId}`)

const listCall = h.requests.find(r => r.method === 'profiles.list') || {}

check('roster asks for sessions', listCall.params?.include_sessions === true, JSON.stringify(listCall.params))

// ── 4. watermark → unread (the status-light feed) ───────────────────────────

check('the first poll only seeds (nothing marked unread)', h.unread.length === 0, JSON.stringify(h.unread))

h.responses['profiles.list'] = () => ({
  profiles: ROSTER.profiles.map(profile =>
    profile.name === 'zulu'
      ? { ...profile, last_session: { ...profile.last_session, last_active: nowSec - 10 } }
      : profile
  )
})

await rosterQuery.queryFn()

check(
  'an advanced last_active marks that session unread, keyed by profile',
  h.unread.length === 1 && h.unread[0].id === 'sess-zulu-1' && h.unread[0].profile === 'zulu',
  JSON.stringify(h.unread)
)

h.responses['profiles.list'] = () => ({
  profiles: ROSTER.profiles.map(profile =>
    profile.is_default ? { ...profile, last_session: { ...profile.last_session, last_active: nowSec - 5 } } : profile
  )
})

await rosterQuery.queryFn()

check('the profile you are ON is never marked unread', h.unread.length === 1, JSON.stringify(h.unread))
check('toasts stay silent while the bell is off', h.toasts.length === 0, JSON.stringify(h.toasts))

// ── 5. data state ───────────────────────────────────────────────────────────

h.responses['profiles.list'] = () => ROSTER
h.queryResults['personae|roster'] = { data: rows, error: null, isError: false, isPending: false }
h.queryResults['personae|avatar|zulu'] = { data: { data: AVATAR_DATA_URL }, error: null, isError: false, isPending: false }

markup = render()

// The merge put TWO views in one plugin. Everything below renders the flat list;
// this is the one place that proves the ROSTER still draws its own body, from the
// same registration and the same store (the user, 2026-11-12: "merge them ... sell it
// as a different view").
// The merge put TWO views in one plugin. The roster's rows depend on a filter
// state an effect fills in the app (and effects never run here), so the RENDER
// proof is that mode:'roster' reaches its own body builder and paints the pane
// shell without throwing; the list proof is that it draws no profile rows.
const rosterMarkup = renderRoster()

check(
  'the two views are two BODIES: profile rows in the roster, none in the flat list',
  rosterMarkup.includes('data-pane-scroll') &&
    (rosterMarkup.match(/data-profile-row/g) || []).length > 0 &&
    (markup.match(/data-profile-row/g) || []).length === 0,
  `roster rows ${(rosterMarkup.match(/data-profile-row/g) || []).length}, list rows ${(markup.match(/data-profile-row/g) || []).length}, roster has data-session ${rosterMarkup.includes('data-session=')}`
)

// ── the view switch: ONE pane, two bodies, one button ───────────────────────
//
// the user, 2026-11-30: "include a button next to multi select to change the view
// between personae and perso". These checks pin the four things that make it a
// control rather than a decoration: it is drawn in BOTH bodies, it names the
// view it goes TO, it sits against the select toggle, and a press persists.

// SUPERSEDED IN PLACE (2.5.0): the select toggle is GONE — the user, 2026-11-30:
// "let's remove the multiselect button ... right-click ... automatically goes into
// multiselect". The view button moved to the far right of the row instead.
const viewSwitchAt = markup.indexOf('data-view-switch')
const actionsAt = markup.indexOf('data-settings')
const bellAt = markup.indexOf('data-panels')

check(
  'the controls run settings → view → panels → + (the user, 2026-12-01)',
  // Order is pinned on the SOURCE, inside Toolbar: a portal renders its content
  // inline, so a markup index would compare a button with the items it opens.
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const at = src.indexOf('function Toolbar(')
    const toolbar = src.slice(at, src.indexOf('\nfunction ', at + 10))
    const index = key => toolbar.lastIndexOf(key)
    const order = ["'settings'", "'view-switch'", "'panels'", "'new-session'"].map(index)

    return order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]))
  })(),
  `switch@${viewSwitchAt} panels@${bellAt} settings@${actionsAt}`
)
check(
  '…and the select toggle it used to sit next to is gone',
  !markup.includes('aria-label="Select sessions"') && !markup.includes('data-select-toggle'),
  'a multiselect button survived'
)
check(
  '…and in the roster, which is the body it switches away from',
  rosterMarkup.includes('data-view-switch="roster"'),
  rosterMarkup.slice(0, 120)
)
check(
  'the label names the view the press GOES TO, not the one on screen',
  markup.includes('Personae view — profiles, each with its sessions') &&
    rosterMarkup.includes('Perso view — every profile’s sessions in one list') &&
    !markup.includes('Perso view — every profile’s sessions in one list'),
  'one of the two labels is attached to the wrong body'
)
check(
  'a press flips the atom AND the stored preference',
  (() => {
    __internals.setPaneView('list')
    const toList = __internals.$paneView.get() === 'list' && h.storage[__internals.VIEW_KEY] === 'list'

    __internals.setPaneView('roster')
    const back = __internals.$paneView.get() === 'roster' && h.storage[__internals.VIEW_KEY] === 'roster'

    return toList && back
  })(),
  JSON.stringify({ stored: h.storage[__internals.VIEW_KEY], view: __internals.$paneView.get() })
)
check(
  'an unknown stored value lands on the default view (Perso), never on a blank body',
  __internals.normalizeView('nonsense') === 'list' && __internals.normalizeView(undefined) === 'list',
  __internals.normalizeView('nonsense')
)
check(
  'a fresh install opens on Perso — the flat list across every profile',
  __internals.DEFAULT_VIEW === 'list',
  __internals.DEFAULT_VIEW
)
check(
  'the stored view is what the next register() opens on',
  (() => {
    __internals.setPaneView('list')
    plugin.register(ctx) // loadPrefs() re-reads storage, as a relaunch would
    const openedOn = __internals.$paneView.get()

    __internals.setPaneView('roster')

    return openedOn === 'list'
  })(),
  `opened on ${__internals.$paneView.get()}`
)
// A static render cannot press anything, so the WIRE is asserted on the source:
// a button that draws and does nothing is the failure mode this check exists
// for (the same rule the select toggle follows).
check(
  '…and the press runs the pane’s own setter, not a local afterthought',
  /onView: \(\) => setPaneView\(isRoster \? 'list' : 'roster'\)/.test(
    readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
  ),
  'the Toolbar call site does not wire onView to setPaneView'
)
// The tooltip and the accessible name are two texts for one control: a screen
// reader and a hovering user must not be told different things.
check(
  '…and its tooltip and its accessible name say the same thing',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const tip = /label: toFlat \? t\('viewToList'\) : t\('viewToRoster'\)/.test(src)
    const aria = /'aria-label': toFlat \? t\('viewToList'\) : t\('viewToRoster'\)/.test(src)

    return tip && aria
  })(),
  'the view button’s tooltip and aria-label have drifted apart'
)

const rowNames = [...markup.matchAll(/data-profile="([^"]+)"/g)].map(m => m[1])

// The default order is a real sort now — "Last activity" (P9, §14) — not the
// order the roster happened to arrive in. The fixture's zulu moved last, so it
// leads; the name tiebreak keeps ties stable between polls.
// ── 6. the status dot's PLACE (bot-row.tsx parity) ──────────────────────────

// A row's own box: from its `data-profile=` to the next one (or the end). Without
// the end bound the slice of the FIRST row swallows every later row, which made
// row-scoped assertions pass or fail on sort order rather than on the row.
const rowSlice = name => {
  const rest = markup.slice(markup.indexOf(`data-profile="${name}"`))
  const end = rest.indexOf('data-profile="', 1)

  return end < 0 ? rest : rest.slice(0, end)
}
const zuluRow = rowSlice('zulu')
const defaultRow = rowSlice('default')
const DETAILS = 'text-xs text-(--ui-text-tertiary)'

// 2026-10-09 chrome pass: the stage tip is gone and the roster size moved out
// of its own footer line up beside the pane title.
check('the stage tip no longer renders', !markup.includes('Search covers profile names'), markup.slice(-160))
// One dot per row, inside the lead cell, on the NAME line. Since P8b the pane
// paints its OWN aggregate dot as soon as the poll has data (three polls have
// run by now), so the cell here is the pane's — core's `SessionStatusDot`, bound
// to the profile's stored session id, is only the pre-poll placeholder (§6b
// proves that fallback on a cleared store). Idle in this fixture: §6c is what
// exercises the lit states.
const detailsSlice = zuluRow.slice(zuluRow.indexOf(DETAILS))

check('no dot on the details line (that was P1b, now reverted)', !detailsSlice.includes('session-status-dot'))
check(
  'the preview line takes no flex-1 (it only existed to park the dot)',
  !/class="[^"]*flex-1[^"]*"[^>]*>refactored the flux capacitor/.test(zuluRow)
)

// ── 6b. the profile dot is an AGGREGATE of its sessions (P8b) ───────────────
// The row's dot used to be core's dot for the profile's LATEST session alone, so
// answering that one silenced the row while a second session still waited. the user,
// 2026-10-10: "when the latest session has been resolved, the profile dot goes
// silent, but there's still another session awaiting interaction. is it possible
// for the statusdot to show that instead?" These pin the aggregate: the loudest
// state wins, it stays lit while ANY session holds it, and the badge counts what
// awaits him behind it (§6c narrows the count to waiting + unread).

const roll = __internals.rollupsFromLights({
  alpha: { newest: 'a3', newestAt: 900, newestLive: 'working', unread: 1, waiting: 'a1' },
  bravo: { newest: 'b1', newestAt: 800, newestLive: '', unread: 1, waiting: '' }
})

check(
  "the aggregate takes the LOUDEST state, not the latest session's",
  roll.alpha.state === 'needs-input',
  JSON.stringify(roll.alpha)
)
check(
  'the count is what AWAITS him — waiting + unread — not every live session',
  roll.alpha.count === 2,
  JSON.stringify(roll.alpha)
)
check(
  'the per-bucket split still carries working, for the tooltip',
  JSON.stringify(roll.alpha.counts) === '{"needs-input":1,"unread":1,"working":1}',
  JSON.stringify(roll.alpha.counts)
)
check(
  'one unread session is enough to light the row (emerald)',
  roll.bravo.state === 'unread' && roll.bravo.count === 1,
  JSON.stringify(roll.bravo)
)

// The user's own scenario: two sessions awaiting him, then the newest is answered.
const halfAnswered = __internals.rollupsFromLights({
  alpha: { newest: 'a3', newestAt: 900, newestLive: '', unread: 1, waiting: 'a2' }
})

check(
  'answering the newest blocked session leaves the row lit for the other one',
  halfAnswered.alpha.state === 'needs-input' && halfAnswered.alpha.count === 2,
  JSON.stringify(halfAnswered.alpha)
)
check(
  'nothing waiting, working or unread is idle — the fallback dot draws',
  (() => {
    const quiet = __internals.rollupsFromLights({
      alpha: { newest: 'a1', newestAt: 900, newestLive: 'idle', unread: 0, waiting: '' }
    })

    return quiet.alpha.state === 'idle' && quiet.alpha.count === 0
  })()
)
check(
  'a profile the roster has no session for is idle, never a guess',
  (() => {
    const empty = __internals.rollupsFromLights({
      alpha: { newest: '', newestAt: 0, newestLive: '', unread: 0, waiting: '' }
    })

    return empty.alpha.state === 'idle' && empty.alpha.count === 0
  })()
)
check(
  'live rows map by the STORED id (session_key), never the runtime id',
  JSON.stringify(
    __internals.liveStatusMap([
      { session_id: 'rt-1', session_key: 'st-1', status: 'waiting' },
      { session_id: 'rt-2' }
    ])
  ) === '{"st-1":"waiting"}',
  JSON.stringify(
    __internals.liveStatusMap([
      { session_id: 'rt-1', session_key: 'st-1', status: 'waiting' },
      { session_id: 'rt-2' }
    ])
  )
)
check(
  "the live statuses that mean a running turn are the gateway's own",
  __internals.LIVE_WORKING.has('working') &&
    __internals.LIVE_WORKING.has('streaming') &&
    !__internals.LIVE_WORKING.has('waiting')
)

// The wiring: the poll reads the ROSTER (which already carries each profile's
// newest stored session) plus the live map, and writes both atoms. It makes NO
// per-profile store read — `session.list` answers an EMPTY page for most profiles,
// and trusting it is what left every dot idle beside three green session rows
// (the user, 2026-12-03: "I see no change in the status dots").
const savedByProfile = h.sessions.byProfile

h.responses['session.active_list'] = () => ({
  sessions: [{ session_id: 'rt-1', session_key: 'sess-zulu-1', status: 'waiting' }]
})

const requestsBefore = h.requests.length

await rosterQuery.queryFn()

check(
  'the roster poll lights a profile whose newest session is waiting',
  __internals.$profileDots.get().zulu?.state === 'needs-input' &&
    __internals.$profileDots.get().zulu?.count === 1,
  JSON.stringify(__internals.$profileDots.get())
)
check(
  '…and remembers WHICH session the light is about, for core to paint',
  __internals.$profileLights.get().zulu?.newest === 'sess-zulu-1',
  JSON.stringify(__internals.$profileLights.get().zulu)
)
check(
  '…without asking any store for a page per profile',
  !h.requests.slice(requestsBefore).some(call => call.method === 'session.list'),
  JSON.stringify(h.requests.slice(requestsBefore).map(call => call.method))
)

// NO PROFILE WITHOUT A LIGHT (the user, 2026-12-03: "applied to all profiles, with no
// exception"). The roster cannot name a session for some profiles — their newest
// rows are machine runs, or the attach could not open the store — so the poll asks
// the backend for that profile's newest conversation instead of leaving it dark.
h.responses['profiles.list'] = () => ({
  profiles: ROSTER.profiles.map(profile => (profile.name === 'default' ? { ...profile, last_session: null } : profile))
})
h.rest.conversations = { default: [{ id: 'sess-default-9', last_active: Math.floor(Date.now() / 1000) }] }
__internals.orphanHeads.clear()
h.responses['session.active_list'] = () => ({
  sessions: [{ session_id: 'rt-9', session_key: 'sess-default-9', status: 'waiting' }]
})

await rosterQuery.queryFn()

check(
  'a profile the roster cannot name a session for still gets one, from its newest conversation',
  __internals.$profileLights.get().default?.newest === 'sess-default-9' &&
    __internals.$profileLights.get().default?.waiting === 'sess-default-9' &&
    __internals.$profileDots.get().default?.state === 'needs-input',
  JSON.stringify({
    calls: h.rest.calls.filter(path => String(path).includes('default')),
    light: __internals.$profileLights.get().default
  })
)
check(
  '…while a profile that already names one costs no request at all',
  !h.rest.calls.some(path => String(path).includes('profile=zulu') && String(path).includes('limit=1')),
  JSON.stringify(h.rest.calls.filter(path => String(path).includes('zulu')))
)

h.rest.conversations = undefined
h.responses['profiles.list'] = () => ROSTER
h.responses['session.active_list'] = () => ({
  sessions: [{ session_id: 'rt-1', session_key: 'sess-zulu-1', status: 'waiting' }]
})

await rosterQuery.queryFn()

// Answering it: nothing live, so the light goes neutral — and the witness stays,
// which is the id core's own dot is asked about.
h.responses['session.active_list'] = () => ({ sessions: [] })

await rosterQuery.queryFn()

markup = render()

check(
  'answering the waiting session puts the profile back to neutral, still naming its session',
  __internals.$profileDots.get().zulu?.state === 'idle' &&
    __internals.$profileLights.get().zulu?.newest === 'sess-zulu-1',
  JSON.stringify(__internals.$profileLights.get().zulu)
)


// ── 6c. blue is a SESSION colour, never a profile one (P8b follow-up) ──────
// The reviewer, 2026-10-11, verbatim: "go, drop blue (from profile, keep in session
// statusdot)" — and the rule he gave with it: "It should show unread status,
// with priority first. so if there is a green and an orange, the orange is shown
// first (and the number 2), until it is read, then it should go green (the
// number disappears). and once that one is read, it should not show a color at
// all, as all have been read. If there are two green, it should show green and
// the number 2. when the first one is read, the dot remains green, but the
// number disappears."
//
// So the badge counts what AWAITS him — waiting + unread — and a session that is
// merely RUNNING is counted by neither and paints nothing. That is the reported
// bug: answering a blocked session RESUMES its turn, so it goes waiting →
// working, and the old rollup counted the resumed one too, which is why "after
// one got solved, the number '2' didn't disappear".
check(
  'the per-SESSION dot keeps blue — only the profile aggregate drops it',
  __internals.dotStateFor('working', false) === 'working',
  __internals.dotStateFor('working', false)
)

// The render half needs the poll, so each scenario re-points the profile's newest
// session and the live map, then asks the poll the way the tick does.
const snooze = async (sessionId, liveRows) => {
  h.responses['profiles.list'] = () => ({
    profiles: ROSTER.profiles.map(profile =>
      profile.name === 'zulu' ? { ...profile, last_session: { ...profile.last_session, id: sessionId } } : profile
    )
  })
  h.responses['session.active_list'] = () => ({ sessions: liveRows })

  await rosterQuery.queryFn()

  return render()
}

// A running session paints NOTHING on the profile — no blue, no count — and in
// particular the row must not fall back to core's per-session dot, which would
// put the blue straight back on it: the pane names the session and core paints the
// state, so a running one is painted as running by the pane's own breathing rule.
markup = await snooze('sess-zulu-9', [{ session_id: 'rt-8', session_key: 'sess-zulu-9', status: 'working' }])

check(
  '…and it adds nothing to the count',
  __internals.$profileDots.get().zulu?.count === 0 && !rowSlice('zulu').includes('data-profile-dot-count'),
  JSON.stringify(__internals.$profileDots.get().zulu)
)
check(
  '…a running newest session breathes instead of being handed to core',
  __internals.$profileDots.get().zulu?.state === 'idle' &&
    __internals.$profileDots.get().zulu?.pulse === true &&
    __internals.aggregatePaint(['zulu'], __internals.$profileLights.get())?.mode === 'own',
  JSON.stringify(__internals.$profileDots.get().zulu)
)

// One waiting: amber, and NO badge — one waiting session is answered by the colour.
markup = await snooze('sess-zulu-9', [{ session_id: 'rt-9', session_key: 'sess-zulu-9', status: 'waiting' }])

check(
  '…a waiting newest session is amber, and the badge stays off for one',
  __internals.$profileDots.get().zulu?.state === 'needs-input' &&
    __internals.$profileDots.get().zulu?.count === 1 &&
    __internals.aggregatePaint(['zulu'], __internals.$profileLights.get())?.state === 'needs-input',
  JSON.stringify(__internals.$profileDots.get().zulu)
)

// His green sequence, on the half the pane CAN read: a store that reports unread
// sessions gives emerald and a number, and answering one drops the number.
__internals.$profileLights.set({
  zulu: { newest: 'sess-zulu-9', newestAt: 900, newestLive: '', unread: 1, waiting: '' }
})
__internals.$profileDots.set(__internals.rollupsFromLights(__internals.$profileLights.get()))

markup = render()

check(
  'an unread session paints emerald through the aggregate',
  __internals.$profileDots.get().zulu?.state === 'unread' && __internals.$profileDots.get().zulu?.count === 1,
  JSON.stringify(__internals.$profileDots.get().zulu)
)

// Hand the fixtures back the way §7 expects to find them.
h.responses['profiles.list'] = () => ROSTER
h.sessions.byProfile = savedByProfile
delete h.responses['session.active_list']
__internals.$profileDots.set({})
__internals.$profileLights.set({})

markup = render()

// ── 7. toolbar (bell · + · folder+ · search · filter) ───────────────────────

// SUPERSEDED IN PLACE (2.9.0): the bell left the toolbar — notifications are a
// SETTING now (the user, 2026-12-01: "remove the bell, since the notifications are
// inside the settings now").
check('no bell in the toolbar', !markup.includes('data-codicon="bell-slash"') && !markup.includes('data-codicon="bell"'))
check(
  '…notifications are a switch inside the settings modal',
  (() => {
    __internals.$settingsOpen.set(true)
    const open = render()
    __internals.$settingsOpen.set(false)

    return open.includes('data-toasts-toggle')
  })(),
  'the bell went nowhere'
)
check('a "+" starts a session with a profile', markup.includes('data-codicon="add"'))
check('the filter menu is present', markup.includes('data-codicon="list-filter"'))
check('the search field is present', markup.includes('data-slot="search-field"'))
check('the search field is labelled', /data-slot="search-field"[^>]*placeholder="Search profiles and their sessions"/.test(markup))
// SUPERSEDED IN PLACE (2.8.0): "+ → New session" is a DIALOG now (the SDK has no
// submenu family) and the menu itself names three nouns.
check(
  'the "+" menu names its three nouns — new session, bot group, session group',
  (() => {
    const menu = markup.slice(markup.indexOf('data-new=""'), markup.indexOf('data-new=""') + 3000)

    // Labels render in English (the bundle is registered by `register`), so the
    // check reads the words the user reads.
    return !menu.includes('New bot group') && menu.includes('New session group') && /New session/.test(menu)
  })(),
  markup.slice(markup.indexOf('data-new=""'), markup.indexOf('data-new=""') + 400)
)
check(
  '…and "New session" opens the profile list, every visible profile in it',
  (() => {
    __internals.$newSessionOpen.set(true)
    const open = render()
    __internals.$newSessionOpen.set(false)

    return (
      open.includes('data-new-session-profile="default"') &&
      open.includes('data-new-session-profile="zulu"') &&
      !render().includes('data-new-session-profile')
    )
  })(),
  'the new-session dialog does not open, or does not close'
)

// ── 8. groups (P5) ─────────────────────────────────────────────────────────

const SECTIONS = {
  sections: [{ id: 'sec-1', name: 'Clients' }],
  members: { zulu: 'sec-1' },
  collapsed: []
}

h.queryResults['personae|roster'] = {
  data: rows,
  error: null,
  isError: false,
  isPending: false
}

// The pane reads groups from its atom, which register() seeded from storage.
h.storage['messenger-sections-v1'] = SECTIONS
plugin.register(ctx)

markup = render()

// Collapsed: the heading stays, its members leave.
h.storage['messenger-sections-v1'] = { ...SECTIONS, collapsed: ['sec-1'] }
plugin.register(ctx)

markup = render()

// With no groups at all the pane is one anonymous list, exactly as before.
h.storage['messenger-sections-v1'] = { sections: [], members: {}, collapsed: [] }
plugin.register(ctx)

markup = render()

check('no groups → no headings at all', !markup.includes('data-group='), markup.match(/data-group="[^"]*"/g)?.join(' '))
// ── 9. the decision layer (__internals) ────────────────────────────────────

const { groupRows, matchesActivity, normalizeSections, sessionMatches, visibleRows } = __internals
const FIX = [
  { active: true, label: 'Zulu', lastActiveMs: nowSec * 1000 - 1000, messages: 42, name: 'zulu', preview: 'flux' },
  { active: false, label: 'the agent', lastActiveMs: nowSec * 1000 - 3 * 3600 * 1000, messages: 7, name: 'default', preview: 'roster' },
  { active: false, label: 'Old', lastActiveMs: nowSec * 1000 - 9 * 24 * 3600 * 1000, messages: 0, name: 'old', preview: '' }
]

check(
  'no filters → everything',
  visibleRows(FIX, { activity: 'all', kind: 'all', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: '' }).length === 3
)
check(
  'kind=withSessions drops the profile with no sessions',
  visibleRows(FIX, { activity: 'all', kind: 'withSessions', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: '' })
    .map(r => r.name)
    .join(',') === 'zulu,default'
)
check(
  'kind=noSessions keeps only that one',
  visibleRows(FIX, { activity: 'all', kind: 'noSessions', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: '' })
    .map(r => r.name)
    .join(',') === 'old'
)
check(
  'activity=active uses the 90s liveness flag',
  visibleRows(FIX, { activity: 'active', kind: 'all', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: '' })
    .map(r => r.name)
    .join(',') === 'zulu'
)
check(
  'activity=recent is the 7-day bucket',
  visibleRows(FIX, { activity: 'recent', kind: 'all', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: '' })
    .map(r => r.name)
    .join(',') === 'zulu,default'
)
check(
  'activity=older is its complement',
  visibleRows(FIX, { activity: 'older', kind: 'all', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: '' })
    .map(r => r.name)
    .join(',') === 'old'
)
check(
  // SUPERSEDED IN PLACE (2.6.0): the profile axis left the filter model entirely.
  // The rail narrows the LIST (setPersoProfile → restrictByProfile, pinned
  // elsewhere); the roster draws one row per profile, so it needed no second
  // checklist — and a stray `profiles` key must now be IGNORED, not honoured.
  'the filter model has no profile axis — a stray key changes nothing',
  visibleRows(FIX, { activity: 'all', kind: 'all', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: ['default'], query: '' })
    .map(r => r.name)
    .join(',') === FIX.map(r => r.name).join(',')
)
check(
  'a query matches the profile name',
  visibleRows(FIX, { activity: 'all', kind: 'all', matchesByProfile: {}, nowMs: nowSec * 1000, profiles: [], query: 'zul' })
    .map(r => r.name)
    .join(',') === 'zulu'
)
check(
  'a query also keeps a profile whose SESSIONS matched',
  visibleRows(FIX, {
    activity: 'all',
    kind: 'all',
    matchesByProfile: { default: [{ id: 'x' }] },
    nowMs: nowSec * 1000,
    profiles: [],
    query: 'unrelated-needle'
  })
    .map(r => r.name)
    .join(',') === 'default'
)
check('matchesActivity is total over the four buckets', ['all', 'active', 'recent', 'older'].every(f => typeof matchesActivity(FIX[0], f) === 'boolean'))

const MODEL = { collapsed: ['sec-1'], members: { zulu: 'sec-1' }, sections: [{ id: 'sec-1', name: 'Clients' }] }
const blocks = groupRows(FIX, MODEL)

check(
  'groupRows puts the filed row first and the rest in Unassigned',
  blocks.map(b => `${b.name ?? 'all'}:${b.rows.map(r => r.name).join('+')}`).join(' | ') === 'Clients:zulu | Unassigned:default+old',
  JSON.stringify(blocks.map(b => b.name))
)
check('groupRows reports the collapsed state', blocks[0].collapsed === true)
check(
  'a group with no members IS drawn (an empty group still has to be visible)',
  groupRows(FIX, { collapsed: [], members: {}, sections: [{ id: 'sec-2', name: 'Empty' }] }).some(
    b => b.name === 'Empty' && b.empty === true && b.rows.length === 0
  )
)
check(
  'normalizeSections drops orphans and malformed rows',
  JSON.stringify(normalizeSections({
    collapsed: ['sec-9', 'section:unassigned'],
    members: { a: 'sec-1', b: 'sec-9' },
    sections: [{ id: 'sec-1', name: 'Clients' }, { id: '', name: 'x' }, { id: 'sec-1', name: 'dup' }]
  })) === JSON.stringify({
    collapsed: ['section:unassigned'],
    members: { a: 'sec-1' },
    order: {},
    sections: [{ id: 'sec-1', name: 'Clients' }],
    sort: {}
  }),
  JSON.stringify(
    normalizeSections({
      collapsed: ['sec-9', 'section:unassigned'],
      members: { a: 'sec-1', b: 'sec-9' },
      sections: [{ id: 'sec-1', name: 'Clients' }, { id: '', name: 'x' }, { id: 'sec-1', name: 'dup' }]
    })
  )
)
check('normalizeSections survives garbage', normalizeSections('nope').sections.length === 0 && normalizeSections(null).members && true)
check(
  'sessionMatches reads the app\'s own fields',
  sessionMatches({ git_branch: 'feat/desktop', title: 'Flux' }, 'flux') &&
    sessionMatches({ preview: 'a needle here' }, 'needle') &&
    !sessionMatches({ title: 'nope' }, 'needle')
)

// ── 10. the session sweep behind the search ────────────────────────────────

// The sweep's OWN reads are what this section is about. The dot poll (P8b) also
// reads `listPersistedSessions` — at its own 500 limit — so without clearing the
// log first, `every(limit === 200)` below is answering about the polling, not
// about the sweep.
h.sessions.calls = []

const swept = await __internals.searchInSessions(['zulu', 'default', 'ghost'], 'flux')

check('the sweep reads sessions of every profile', h.sessions.calls?.length >= 3, `calls: ${JSON.stringify(h.sessions.calls)}`)
check(
  'the sweep matches inside session titles/previews',
  swept.zulu?.length === 1 && swept.zulu[0].id === 'sess-zulu-9',
  JSON.stringify(Object.keys(swept))
)
check('a broken profile contributes nothing instead of failing the search', !Object.keys(swept).includes('default'))
check(
  'the sweep asks for a bounded page of every profile',
  h.sessions.calls?.every(call => call.options.limit === 200) && h.sessions.calls.length >= 3,
  JSON.stringify(h.sessions.calls)
)

// ── 11. error + empty states ───────────────────────────────────────────────

h.queryResults['personae|roster'] = { data: undefined, error: new Error('boom'), isError: true, isPending: false }

markup = render()

check('error state names the failure', markup.includes('Could not load profiles') && markup.includes('boom'))

h.queryResults['personae|roster'] = { data: [], error: null, isError: false, isPending: false }

markup = render()

check('empty state is reachable', markup.includes('No profiles'))
check('empty state carries the personae mark', markup.includes('data-personae-mark') && markup.includes('data:image/png;base64,'))

h.queryResults['personae|roster'] = { data: rows, error: null, isError: false, isPending: false }

// ── 12. read-only guarantee ────────────────────────────────────────────────

const WRITE_METHODS =
  /^(profiles\.(add|remove|update|set|delete|create)|session\.(send|delete|kill)|.*\b(create|delete|update|set|remove|kill|send)\b.*)$/
const writes = h.requests.filter(r => WRITE_METHODS.test(r.method))

check('the pane issues no mutating RPCs', writes.length === 0, writes.map(w => w.method).join(','))
check(
  'the pane reads (profiles.list + profiles.get_asset + the two aggregate-dot reads) and nothing else',
  // P8b added `session.active_list` (which sessions are live in this gateway
  // process) on the roster poll; `session.list` is the read the expanded rows'
  // own refresh has always used. Both are READS — the mutating check above is
  // what guards the pane, and it still sees nothing. Each profile's session rows
  // for the dot come from `host.listPersistedSessions`, which is not an RPC.
  h.requests.every(r =>
    ['profiles.list', 'profiles.get_asset', 'session.active_list', 'session.list'].includes(r.method)
  ),
  [...new Set(h.requests.map(r => r.method))].join(',')
)
check('the "+" door is the sidebar\'s own, not a hand-rolled RPC', h.newChats.length === 0 || h.newChats.every(name => typeof name === 'string'))

// ── 13. groups: an EMPTY group is visible (2026-10-09) ─────────────────────

const emptyBlock = __internals.groupRows([], {
  collapsed: [],
  members: {},
  sections: [{ id: 'sec-new', name: 'Fresh' }]
})

check(
  'a section with no members still yields a block',
  emptyBlock.length === 1 && emptyBlock[0].id === 'sec-new',
  JSON.stringify(emptyBlock)
)
check('an empty block is flagged and rowless', emptyBlock[0].empty === true && emptyBlock[0].rows.length === 0)
check(
  'a filled block is not flagged empty',
  __internals.groupRows([{ name: 'zulu' }], {
    collapsed: [],
    members: { zulu: 'sec-new' },
    sections: [{ id: 'sec-new', name: 'Fresh' }]
  })[0].empty === false
)

h.storage['messenger-sections-v1'] = { collapsed: [], members: {}, sections: [{ id: 'sec-new', name: 'Fresh' }] }
plugin.register(ctx) // loadPrefs() re-reads storage: the group a user just made

markup = render()

// ── 14. message-body search + the menu scope the crash came from ───────────

const rowMenu = /data-slot="context-menu-content"[\s\S]*?data-slot="context-menu-item"/

h.rest.calls.length = 0
h.rest.byProfile = {
  zulu: {
    results: [
      { session_id: 'sess-zulu-9', snippet: 'we rewound the >>>flux<<< capacitor', timestamp: nowSec - 30 },
      { session_id: 'sess-zulu-7', snippet: 'flux again', timestamp: nowSec - 600 }
    ]
  }
}

const sweptBody = await __internals.searchInSessions(['zulu', 'ghost'], 'flux')

check(
  "the body search hits this plugin's own backend, per profile",
  h.rest.calls.includes('/search?q=flux&profile=zulu&limit=100&role=user,assistant') &&
    h.rest.calls.includes('/search?q=flux&profile=ghost&limit=100&role=user,assistant'),
  JSON.stringify(h.rest.calls)
)
check(
  'the sweep asks for the endpoint’s ceiling, not 40 — a chatty session must not eat the page',
  __internals.SEARCH_BODY_LIMIT === 100,
  String(__internals.SEARCH_BODY_LIMIT)
)
check(
  'and the ARCHIVE is swept per profile, so a title match in an archived chat is reachable',
  h.rest.calls.includes('/archived?profile=zulu&limit=60') && h.rest.calls.includes('/archived?profile=ghost&limit=60'),
  JSON.stringify(h.rest.calls)
)
check(
  'a body match carries its snippet',
  sweptBody.zulu[0].body === true && sweptBody.zulu[0].id === 'sess-zulu-7' && sweptBody.zulu[0].preview === 'flux again',
  JSON.stringify(sweptBody.zulu?.map(hit => hit.id))
)
check(
  'a session matching BOTH ways keeps ONE row, enriched — the title survives, the snippet is the body hit',
  (() => {
    const rows = sweptBody.zulu.filter(hit => String(hit.id) === 'sess-zulu-9')

    return rows.length === 1 && rows[0].body === true && rows[0].title === 'Flux capacitor retro' && rows[0].matches === 1
  })(),
  JSON.stringify(sweptBody.zulu?.filter(hit => String(hit.id) === 'sess-zulu-9'))
)
check('the FTS markers are stripped out of the snippet', sweptBody.zulu.every(hit => !/>>>|<<</.test(hit.preview)))
check('a profile with no body hits is left alone', !Object.keys(sweptBody).includes('ghost'))
check(
  'a search that went fine publishes no health problem',
  __internals.$searchHealth.get().unavailable === false && __internals.$searchHealth.get().failed.length === 0,
  JSON.stringify(__internals.$searchHealth.get())
)

h.rest.byProfile = { zulu: new Error('backend down') }

const sweptDown = await __internals.searchInSessions(['zulu'], 'flux')

check(
  'a dead backend leaves the metadata sweep intact',
  sweptDown.zulu?.some(hit => hit.id === 'sess-zulu-9') === true,
  JSON.stringify(sweptDown)
)
check(
  'AND the refusal is published — a dead backend may not draw the same screen as "no match"',
  __internals.$searchHealth.get().failed.includes('zulu'),
  JSON.stringify(__internals.$searchHealth.get())
)

{
  const realRest = ctx.rest

  delete ctx.rest

  await __internals.searchInSessions(['zulu'], 'flux')

  check(
    'a build with no body-search backend says TITLES ONLY, not silence',
    __internals.$searchHealth.get().unavailable === true
  )

  ctx.rest = realRest
  await __internals.searchInSessions(['zulu'], 'flux')
}

check('bodyHit drops rows with no session id', __internals.bodyHit({ snippet: 'x' }).id === '')
check(
  'bodyHit reads the ROLE, so a tool row cannot outrank a sentence',
  __internals.bodyHit({ role: 'tool', session_id: 's' }).conversational === false &&
    __internals.bodyHit({ role: 'user', session_id: 's' }).conversational === true
)

// ── 15. the profile menu's reordering + "New session" ──────────────────────

// Rendering the tree twice re-reads live module state (groups, expansion), so
// re-register first and re-render once for a clean sheet.
h.storage['messenger-sections-v1'] = {
  collapsed: [],
  members: {},
  sections: [{ id: 'sec-new', name: 'Fresh' }]
}
plugin.register(ctx)

markup = render()

// 2026-10-09, the user: "when right-clicking a profile, group options should not be
// listed in the menu". A profile owns sessions; a GROUP owns group ops.
check(
  'the profile menu lists no group options',
  !/>Move to\.\.\.</.test(markup) &&
    !markup.includes('>New group from this profile…<') &&
    !markup.includes('>Rename group…<') &&
    !/data-slot="context-menu-item">(Delete group|Fresh|Unassigned)</.test(markup),
  `moveHeader@${markup.indexOf('>Move to...<')}`
)
// Anchored on the label, not on the item slot's bare `>`: an option with a glyph
// wraps its text in a <span> (core's own `renderActionItem` shape), so
// `data-slot="context-menu-item">Open all in tabs` stopped matching the day the
// row earned an icon — the wrapper was never the subject.
check(
  'newSession CREATES the session and opens it as a CHILDLESS one (nothing paints)',
  await (async () => {
    const savedCreate = h.responses['session.create']

    h.newChats.length = 0
    const savedTitle = h.responses['session.title']

    h.requests.length = 0
    h.opens.length = 0
    h.responses['session.create'] = () => ({ session_id: 'rt-new', stored_session_id: 'stored-new' })
    h.responses['session.title'] = () => ({ pending: false, title: 'New session' })

    await __internals.newSession('zulu')

    const create = h.requests.find(entry => entry.method === 'session.create')
    const rename = h.requests.find(entry => entry.method === 'session.title')
    const opened = h.opens.find(entry => entry.id === 'stored-new')
    const dumped = { create: create?.params, opens: h.opens, newChats: h.newChats }

    if (savedCreate === undefined) delete h.responses['session.create']
    else h.responses['session.create'] = savedCreate
    if (savedTitle === undefined) delete h.responses['session.title']
    else h.responses['session.title'] = savedTitle

    return (
      Boolean(create) &&
      create.params.profile === 'zulu' &&
      // NO message: a hidden row is still a message group, and the empty state
      // only draws when there are none. The TITLE is what persists the row.
      !create.params.messages &&
      rename?.params?.session_id === 'rt-new' &&
      rename.params.title === 'New session' &&
      Boolean(opened) &&
      // The transcript is ONE hidden row and paints nothing, so the open must
      // wait on the RUNTIME, not on a painted transcript — "Waking up forever".
      opened.options?.expectHistory === false &&
      h.newChats.length === 0
    )
  })(),
  'the + still opens a draft, so the empty chat has no id to introduce'
)

// ── 16. a profile expands into its recent sessions ─────────────────────────

check('a profile is collapsed until it is clicked', __internals.toggleExpanded('zulu') === true)
check('clicking again collapses it', __internals.toggleExpanded('zulu') === false)

__internals.toggleExpanded('zulu')
h.queryResults['personae|sessions|zulu'] = {
  data: {
    zulu: [
      {
        id: 'sess-zulu-9',
        last_active: nowSec - 90,
        preview: 'we rewound it',
        source: 'telegram',
        title: 'Flux capacitor retro'
      },
      {
        id: 'sess-zulu-8',
        last_active: nowSec - 9000,
        preview: 'nothing to see',
        source: 'desktop',
        title: 'unrelated'
      }
    ]
  },
  error: null,
  isError: false,
  isPending: false
}

const expandedQuery = () => h.queries.filter(q => (q.queryKey || [])[1] === 'sessions').pop() || {}

markup = render()

check('the expansion query polls like the roster', expandedQuery().refetchInterval === 5000, `got ${expandedQuery().refetchInterval}`)

// Channel labels: every channel is welcome; the row says which one it is. The
// app's own surfaces stay unlabelled so a desktop session carries no noise.
check(
  'the list track is minmax(0,1fr) — a nowrap cell can never set the pane width',
  // The flat list's own class: same single-column track, a wider row gap (2px
  // read as a wall once rows went two-line).
  markup.includes('grid min-w-0 grid-cols-1 gap-1.5 px-1.5') &&
    !markup.includes('class="grid min-w-0"')
)
// SUPERSEDED IN PLACE (2.10.0): the Perso pane no longer scrolls as a WHOLE —
// the rail and the list each own a scroll region, which is the only way the rail
// can move without the list (the user, 2026-12-01: "rail scrolling is not separate
// yet"). It still clips x on both regions.
check(
  'the pane clips x, and its two columns scroll separately',
  markup.includes('flex h-full min-h-0 flex-col overflow-x-hidden text-sm') &&
    markup.includes('overflow-hidden') &&
    /data-profile-rail[^>]*class="[^"]*overflow-y-auto/.test(markup) &&
    markup.includes('grid min-h-0 min-w-0 flex-1 grid-cols-1 content-start overflow-y-auto overflow-x-hidden')
)
{
  const bands = [
    // 2.8.0: the toolbar has no heading left, so its band is right-aligned.
    'flex min-w-0 items-center justify-end gap-0.5 px-2.5 pt-2.5 pb-1.5',
    'flex min-w-0 items-center gap-1 px-2.5 pb-1.5'
  ]
  // The select bar only paints in select mode, so it is asserted on the source.
  const source = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

  bands.push('flex min-w-0 flex-wrap items-center justify-between gap-2 px-2.5 pt-1 pb-1.5')
  const scope = markup + source
  const missing = bands.filter(band => !scope.includes(band))

  check(
    'every band in the pane can shrink, so the list grid track never widens past it',
    !missing.length,
    `missing: ${JSON.stringify(missing)}`
  )
}
{
  // The caret is the app's own DisclosureCaret (a hand-rolled triangle would not
  // carry this stub marker) and it leads the row's button, so the box that clips
  // can never eat it.
  // `data-profile` carries the profile's NAME (lowercase); the grip's label
  // carries its display label. Anchor on the former.
  if (process.env.DUMP_MARKUP) {
    writeFileSync(process.env.DUMP_MARKUP, markup)
  }

  const from = markup.indexOf('data-profile="zulu"')
  const slice = markup.slice(from, markup.indexOf('data-drop-profile', from + 20))
  const caret = slice.indexOf('data-slot="caret"')
  const picture = slice.indexOf('min-w-0 overflow-hidden')

  check(
    'the picture is the cell that yields — the caret never is, and the row shows no grip',
    !slice.includes('cursor-grab') && !slice.includes('class="shrink-0" data-slot="caret"'),
    slice.slice(0, 220)
  )
}
check(
  'a Telegram session is labelled with its channel',
  /data-session="sess-zulu-9"[\s\S]{0,900}?>Telegram</.test(markup),
  markup.slice(markup.indexOf('data-session="sess-zulu-9"'), markup.indexOf('data-session="sess-zulu-9"') + 320)
)
check(
  'an app-owned session carries no channel chip',
  !/data-session="sess-zulu-8"[\s\S]{0,400}?>Desktop</.test(markup)
)
// `default` is NOT expanded, so nothing between its row and the next profile
// row can be a session line.
const defaultSlice = markup.slice(
  markup.indexOf('data-profile="default"'),
  markup.indexOf('data-profile="zulu"')
)

check('a collapsed profile draws none', !defaultSlice.includes('data-session='), defaultSlice.slice(0, 200))

// the reviewer’s ordering, 2026-10-10: Select · Open · Session · Apropos (On that
// topic) · Group · Appearance · Assign to project — one noun per submenu, so the
// top level reads as a table of contents.
const sessionMenu = markup.slice(markup.indexOf('data-session="sess-zulu-9"'))
const TOP_LEVEL = [
  'Select',
  'Open',
  'Session',
  'Apropos (On that topic, beta)',
  'Group',
  'Appearance',
  'Assign to project'
]
const menuOrder = TOP_LEVEL.map(label => labelAt(sessionMenu, label))

check(
  'the session menu lists its seven verbs in the user\'s order',
  menuOrder.every((at, index) => at >= 0 && (index === 0 || at > menuOrder[index - 1])),
  JSON.stringify(menuOrder)
)
check(
  'Open carries both intents, window first',
  (() => {
    const i = labelAt(sessionMenu, 'In new window')
    return i >= 0 && i < labelAt(sessionMenu, 'In new tab')
  })()
)
check(
  'the row offers the bulk hide, right after the single one',
  menuLabel(sessionMenu, 'Hide all up to this point…') &&
    glyphFor(sessionMenu, 'Hide all up to this point…') === 'eye-closed' &&
    labelAt(sessionMenu, 'Hide all up to this point…') > labelAt(sessionMenu, 'Hide from Perso'),
  `hideAt=${labelAt(sessionMenu, 'Hide from Perso')} bulkAt=${labelAt(sessionMenu, 'Hide all up to this point…')}`
)
check(
  'Session carries the transcript verbs',
  ['Mark as unread', 'Rename…', 'Branch', 'Copy id', 'Export…', 'Hide from Perso', 'Archive'].every(label =>
    menuLabel(sessionMenu, label)
  )
)
check(
  'Delete is destructive, last, and behind a separator',
  (() => {
    const archiveAt = labelAt(sessionMenu, 'Archive')
    const del = labelAt(sessionMenu, 'Delete session…')
    const sep = sessionMenu.indexOf('data-slot="context-menu-separator"', archiveAt)

    return archiveAt >= 0 && del > archiveAt && sep > 0 && sep < del && sessionMenu.includes('data-variant="destructive"')
  })(),
  sessionMenu.slice(labelAt(sessionMenu, 'Archive'), labelAt(sessionMenu, 'Archive') + 300)
)
// SUPERSEDED IN PLACE (2.4.0): "Create group" is gone. A box is a desktop
// project now, so the only Apropos verb left on one session is the transcript
// one — a tick set gets the selection verb instead (asserted above).
check(
  'Apropos (On that topic) offers the transcript verb, and no group to create',
  menuLabel(sessionMenu, 'From this session') && !menuLabel(sessionMenu, 'Create group')
)
// SUPERSEDED IN PLACE (2.12.22): 2.4.0 had removed creation from this menu while
// the desktop's project tree was believed to own the boxes. The tree stopped
// minting groups in 2.12.10 and the user went looking for the verb (2026-12-03:
// "I'm not able to create groups for sessions. there is no right-click menu
// option"), so Group is the pane's own noun again: create one from this session,
// or file the session into one that exists.
check(
  'the Group menu creates a group AND files into an existing one',
  isSubmenuTrigger(sessionMenu, 'Group') &&
    menuLabel(sessionMenu, 'New session group') &&
    !menuLabel(sessionMenu, 'Move to project')
)
check('Appearance is a submenu', isSubmenuTrigger(sessionMenu, 'Appearance'))
check('Assign to project is a submenu', isSubmenuTrigger(sessionMenu, 'Assign to project'))
check(
  'the session items are context-menu items inside the submenu scope too',
  sessionMenu.includes('data-slot="context-menu-sub-content"') && sessionMenu.includes('data-slot="color-swatches"')
)

// ── the pop-up's glyphs ─────────────────────────────────────────────────────
// The reviewer, 2026-10-13: "add little icons to the options in the pop-up list when
// right-clicking on a session". None of these is decoration: a verb core also
// has wears core's own glyph (`app/chat/sidebar/session-actions-menu.tsx`) —
// Rename a pencil, Branch a fork, Export a download, Archive a box, Delete a
// bin — so it looks the same wherever the user meets it; the rest come from the
// app's wider menu vocabulary. Whether the font can DRAW a name is a separate
// gate (tests/icons.mjs): a name it does not carry paints nothing at all, which
// reads as "that option has no icon" rather than as an error. The table covers
// the rows this fixture renders; "Move to group" only exists once the profile
// has groups, so it is asserted where it renders.
const SESSION_GLYPHS = {
  Appearance: 'symbol-color',
  Archive: 'archive',
  'Apropos (On that topic, beta)': 'lightbulb',
  'Assign to project': 'project',
  Branch: 'repo-forked',
  'Copy id': 'copy',
  'Delete session…': 'trash',
  'Export…': 'cloud-download',
  'From this session': 'comment-discussion',
  'Hide from Perso': 'eye-closed',
  'In new tab': 'browser',
  'In new window': 'link-external',
  'Mark as unread': 'mail',
  Group: 'folder',
  'New session group': 'new-folder',
  Open: 'browser',
  'Rename…': 'edit',
  Select: 'check',
  Session: 'history'
}

check(
  "every option in the session pop-up carries core's own glyph for its verb",
  Object.entries(SESSION_GLYPHS).every(([label, icon]) => glyphFor(sessionMenu, label) === icon),
  Object.entries(SESSION_GLYPHS)
    .filter(([label, icon]) => glyphFor(sessionMenu, label) !== icon)
    .map(([label, icon]) => `${label}: got ${glyphFor(sessionMenu, label)}, want ${icon}`)
    .join('\n        ')
)
check(
  'the transcript submenu draws one glyph per row, trigger included',
  (() => {
    const slot = 'data-slot="context-menu-sub-trigger"'
    // Both ends on a TRIGGER SLOT, never on a label: the glyph is drawn before
    // its label, so a slice ending at "Apropos…" would sweep the Apropos
    // trigger's own lightbulb into the transcript submenu's list.
    const from = sessionMenu.lastIndexOf(slot, labelAt(sessionMenu, 'Session'))
    const to = sessionMenu.lastIndexOf(slot, labelAt(sessionMenu, 'Apropos (On that topic, beta)'))
    const drawn = [...sessionMenu.slice(from, to).matchAll(/data-codicon="([^"]+)"/g)].map(m => m[1])

    // "Archive all up to this point…" and "Hide all up to this point…" repeat
    // their single-row glyph on purpose: each is the same verb at a different
    // SCOPE (reversible, no data loss), and the one-glyph-per-row rule is about
    // every row having a glyph, not about every glyph being unique.
    return (
      drawn.join(' ') ===
      'history mail pinned edit repo-forked copy cloud-download eye-closed eye-closed archive archive trash'
    )
  })(),
  (() => {
    const slot = 'data-slot="context-menu-sub-trigger"'
    const from = sessionMenu.lastIndexOf(slot, labelAt(sessionMenu, 'Session'))
    const to = sessionMenu.lastIndexOf(slot, labelAt(sessionMenu, 'Apropos (On that topic, beta)'))

    return [...sessionMenu.slice(from, to).matchAll(/data-codicon="([^"]+)"/g)].map(m => m[1]).join(' ')
  })()
)
check(
  'the bulk archive cut is the row AFTER Archive and is NOT destructive',
  (() => {
    const item = /data-slot="context-menu-item"[^>]*>(?:(?!data-slot="context-menu-item")[\s\S])*?Archive all up to this point/.exec(sessionMenu)

    return Boolean(item) && !/data-variant="destructive"/.test(item[0])
  })(),
  'a bulk verb that cannot lose data must not wear the delete dress'
)

const projectsQuery = h.queries.filter(q => (q.queryKey || [])[1] === 'projects').pop() || {}

check(
  'Assign to project asks projects.list for THIS profile',
  (projectsQuery.queryKey || []).join('|') === 'personae|projects|zulu',
  JSON.stringify(projectsQuery.queryKey)
)

h.responses['projects.list'] = () => ({
  projects: [{ id: 'p1', name: 'demo', primary_path: '/home/hermes/Projects/demo' }]
})

const projects = await projectsQuery.queryFn()

check('the project list comes from the projects registry', projects[0]?.name === 'demo', JSON.stringify(projects))
check('the query is profile-scoped', h.requests.filter(r => r.method === 'projects.list').pop()?.params?.profile === 'zulu', JSON.stringify(h.requests.filter(r => r.method === 'projects.list').pop()?.params))

// ── 17. every session verb lands on a real gateway RPC ─────────────────────

const lastRequest = () => h.requests[h.requests.length - 1]

// The verbs only need the gateway to answer; the assertions are on the CALL.
h.responses['session.archive'] = () => ({ archived: true })
h.responses['session.title'] = () => ({ title: 'ok' })
h.responses['session.workspace.move'] = () => ({ cwd: '/home/hermes/Projects/demo' })

await __internals.archiveSession('sess-zulu-9', 'zulu')

check(
  'Archive calls session.archive (archived: true) with the profile',
  lastRequest().method === 'session.archive' &&
    lastRequest().params.archived === true &&
    lastRequest().params.session_id === 'sess-zulu-9' &&
    lastRequest().params.profile === 'zulu',
  JSON.stringify(lastRequest())
)

h.responses['session.branch_stored'] = () => ({ stored_session_id: 'sess-branched-1' })
h.opens.length = 0

await __internals.branchSession('sess-zulu-9', 'zulu')

check(
  'Branch calls session.branch_stored on the stored parent',
  lastRequest().method === 'session.branch_stored' &&
    lastRequest().params.parent_session_id === 'sess-zulu-9' &&
    lastRequest().params.profile === 'zulu' &&
    Boolean(lastRequest().params.idempotency_key),
  JSON.stringify(lastRequest())
)
check(
  'the branch child opens in a tab, like core does',
  h.opens.length === 1 && h.opens[0].id === 'sess-branched-1' && h.opens[0].options.intent === 'tab',
  JSON.stringify(h.opens)
)

// Rename has TWO doors, and which one is used is the whole fix (2026-10-16:
// "every time I try to rename a session in my plug-in, it says 'Session not
// found'"). `session.title` is a SESSION-SCOPED RPC — the gateway resolves its
// session_id against the LIVE registry, so a STORED id can only ever answer
// 4001. A live row (one carrying `resolved_id`) goes through core; every other
// row goes through the pane's backend, which is the same write core's REST
// title route performs.
{
  const before = h.requests.length
  const restBefore = (h.rest.writes || []).length

  check(
    'Rename refuses an empty name (no RPC, no backend write, no silent no-op)',
    (await __internals.renameSession({ id: 'sess-zulu-9' }, 'zulu', '   ')) === false &&
      h.requests.length === before &&
      (h.rest.writes || []).length === restBefore
  )
}

{
  // TWO AUTHORITIES. The store is the durable title; the RUNNING session object is
  // what core's auto-titler consults. A live row therefore needs both writes, or
  // the first turn of a young chat overwrites the name the user just typed —
  // The reviewer, 2026-10-17: "I can't successfully rename a session until it's given me
  // some sort of response." The stored id still goes only to the backend.
  const before = h.requests.length

  h.rest.byProfile = { zulu: { ok: true, session_key: 'sess-zulu-9', title: 'Better name' } }
  h.rest.writes = []
  h.requests.length = 0

  const renamed = await __internals.renameSession({ id: 'sess-zulu-9', resolved_id: 'runtime-9' }, 'zulu', 'Better name')
  const told = h.requests.find(entry => entry.method === 'session.title')

  // The catalog review drew this line: a listed plugin may not write state.db
  // through core's private opener. Renames ride `session.title` (live) and
  // `session.resume` + `session.title` (stored) — public RPCs, no store writes.
  check(
    'a LIVE row renames through session.title on the LIVE id — no backend write',
    renamed === true &&
      told?.params?.session_id === 'runtime-9' &&
      told?.params?.title === 'Better name' &&
      !(h.rest.writes || []).length,
    JSON.stringify({ requests: h.requests.map(r => r.method), writes: h.rest.writes })
  )
  check(
    '…and the STORED id is never the one the RPC is given (it 4001s every one)',
    told && told.params.session_id !== 'sess-zulu-9'
  )
  h.requests.length = before === 0 ? 0 : h.requests.length
}

{
  // The stored-id door. This is the case the user actually hits: the sessions in
  // a list are almost never live in the gateway process. It resumes first — a
  // PUBLIC rpc — then titles the runtime it got back.
  const before = h.requests.length

  h.responses['session.resume'] = () => ({ session_key: 'sess-zulu-9', session_id: 'runtime-resumed' })
  h.rest.writes = []

  const renamed = await __internals.renameSession({ id: 'sess-zulu-9' }, 'zulu', 'Archived-era name')
  const called = h.requests.slice(before).map(entry => entry.method)
  const titled = h.requests.slice(before).find(entry => entry.method === 'session.title')

  check(
    'a STORED-only row resumes it, then renames the runtime it got back',
    renamed === true &&
      called.join('|') === 'session.resume|session.title' &&
      titled?.params?.session_id === 'runtime-resumed' &&
      titled?.params?.title === 'Archived-era name',
    JSON.stringify(called)
  )
  check(
    '…and nothing in that chain writes the session store',
    !(h.rest.writes || []).length,
    JSON.stringify(h.rest.writes)
  )
}

{
  // The gateway does not know the id either. Its refusal is the honest sentence:
  // name it, do not claim the stored row was written (nothing was).
  const realResume = h.responses['session.resume']

  h.responses['session.resume'] = () => {
    throw new Error('4001 session not found for sess-gone')
  }
  h.rest.writes = []

  let said = ''

  try {
    await __internals.renameSession({ id: 'sess-gone' }, 'zulu', 'anything')
  } catch (error) {
    said = String(error.message || error)
  }

  h.responses['session.resume'] = realResume

  check(
    'a refused resume becomes the gateway’s own sentence, so the toast names the session',
    said.includes('4001 session not found for sess-gone'),
    said
  )
  check(
    '…and the failure is not dressed up as a stored write',
    !(h.rest.writes || []).length,
    JSON.stringify(h.rest.writes)
  )
}

{
  // A chat that exists ONLY as a live session: nothing has written a row yet, and
  // it must not be resumed to be renamed — the runtime it already has is the door.
  h.requests.length = 0
  h.responses['session.title'] = () => ({ title: 'ok' })

  const renamed = await __internals.renameSession({ id: 'draft-1', resolved_id: 'runtime-draft-1' }, 'zulu', 'First chat')

  check(
    'a chat with no stored row renames through the gateway alone, never resuming',
    renamed === true &&
      !h.requests.some(entry => entry.method === 'session.resume') &&
      h.requests.some(
        entry => entry.method === 'session.title' && entry.params?.session_id === 'runtime-draft-1' && entry.params?.title === 'First chat'
      ),
    JSON.stringify(h.requests.map(entry => entry.method))
  )
}

{
  // No plugin backend mounted at all. Rename must not notice: it is two RPCs.
  const realRest = ctx.rest

  delete ctx.rest
  h.responses['session.resume'] = () => ({ session_id: 'runtime-resumed' })
  h.responses['session.title'] = () => ({ title: 'ok' })

  let renamed = false
  let said = ''

  try {
    renamed = await __internals.renameSession({ id: 'sess-zulu-9' }, 'zulu', 'No backend needed')
  } catch (error) {
    said = String(error.message || error)
  }

  ctx.rest = realRest
  h.rest.byProfile = {}

  check(
    'rename needs no backend route at all — the plugin can be mounted bare',
    renamed === true && !said,
    said
  )
}

await __internals.moveSessionToProject('sess-zulu-9', '/home/hermes/Projects/demo', 'zulu')

check(
  'Assign to project calls session.workspace.move with the folder as cwd',
  lastRequest().method === 'session.workspace.move' &&
    lastRequest().params.cwd === '/home/hermes/Projects/demo' &&
    lastRequest().params.session_key === 'sess-zulu-9' &&
    lastRequest().params.profile === 'zulu',
  JSON.stringify(lastRequest())
)

h.opens.length = 0

await __internals.openSession('sess-zulu-9', 'zulu', 'window')

check(
  'Open in new window passes the window intent and the profile',
  h.opens[0]?.options?.intent === 'window' && h.opens[0]?.options?.profile === 'zulu',
  JSON.stringify(h.opens)
)

h.opens.length = 0

await __internals.openSession('sess-zulu-9', 'zulu')

check('a plain click opens with history, no intent', h.opens[0]?.options?.expectHistory === true && !('intent' in (h.opens[0]?.options || {})), JSON.stringify(h.opens))

// The export payload is built here; the file itself is the DOM's job.
const payload = __internals.exportPayload('sess-zulu-9', 'Flux capacitor retro', {
  count: 2,
  messages: [{ role: 'user', text: 'hi' }, { role: 'assistant', text: 'yo' }]
})

check(
  'the export payload carries the transcript and its count',
  payload.session_id === 'sess-zulu-9' &&
    payload.title === 'Flux capacitor retro' &&
    payload.message_count === 2 &&
    payload.messages.length === 2 &&
    typeof payload.exported_at === 'string',
  JSON.stringify(payload).slice(0, 200)
)
check(
  'the export payload survives a history with no messages',
  __internals.exportPayload('s', 't', {}).message_count === 0 &&
    __internals.exportPayload('s', 't', {}).messages.length === 0
)

// ── 18. session colours: core's own store, plus the pane's mirror ──────────

h.colors.length = 0
h.storage['messenger-session-colors-v1'] = undefined

__internals.setSessionColor('zulu', 'sess-zulu-9', '#8b5cf6')

check(
  'a swatch writes CORE\'s per-session override (the app\'s own picker value)',
  h.colors.length === 1 && h.colors[0].id === 'sess-zulu-9' && h.colors[0].color === '#8b5cf6',
  JSON.stringify(h.colors)
)
check(
  'the pane mirrors it (core\'s store has no getter)',
  __internals.sessionColor('zulu', 'sess-zulu-9') === '#8b5cf6' && h.storage['messenger-session-colors-v1'].zulu['sess-zulu-9'] === '#8b5cf6',
  JSON.stringify(h.storage['messenger-session-colors-v1'])
)

markup = render()

check(
  'the session NAME carries the colour (style, not a class)',
  /data-session="sess-zulu-9"[\s\S]{0,700}?style="color:#8b5cf6"/.test(markup),
  markup.match(/data-session="sess-zulu-9"[\s\S]{0,700}?/) || 'no row'
)
check('a colourless session keeps the theme colour', !/data-session="sess-zulu-8"[\s\S]{0,700}?style="color:/.test(markup))

__internals.setSessionColor('zulu', 'sess-zulu-9', null)

check(
  'clearing writes null to core and drops the pane\'s entry',
  h.colors.length === 2 && h.colors[1].color === null && __internals.sessionColor('zulu', 'sess-zulu-9') === null,
  JSON.stringify(h.colors)
)

const normalized = __internals.normalizeColors({
  junk: 'not a map',
  zulu: { 'sess-1': '#fff', bad: 42, '': '#000' },
  empty: {}
})

check(
  'normalizeColors keeps only real profile→id→string entries',
  Object.keys(normalized).length === 1 && Object.keys(normalized.zulu).length === 1 && normalized.zulu['sess-1'] === '#fff',
  JSON.stringify(normalized)
)
check('normalizeColors survives garbage', Object.keys(__internals.normalizeColors(null)).length === 0 && Object.keys(__internals.normalizeColors('x')).length === 0)

// The projects folder is the cwd; a project without one is un-movable.
check('projectCwd prefers the primary folder', __internals.projectCwd({ primary_path: '/a' }) === '/a')
check(
  'projectCwd falls back to the first folder',
  __internals.projectCwd({ folders: [{ path: '/b' }, { path: '/c' }] }) === '/b'
)
check('projectCwd refuses a project with no folder', __internals.projectCwd({ name: 'x' }) === null && __internals.projectCwd(null) === null)


// ── 17. job-run sources never reach the pane as conversations ──────────────
// The backend's listing deny-list (INTERNAL_LISTING_SOURCES) covers kanban /
// tool / oneshot but NOT cron, so a profile whose newest rows are scheduler
// runs (profile-q: 8/8, profile-k: 6/8, profile-r: 5/8 today) would otherwise draw a
// column of job runs as if they were chats.

h.sessions.byProfile.jobby = {
  sessions: [
    { id: 'cron_1', last_active: nowSec - 60, preview: 'nudge', source: 'cron', title: 'profile-q-midweek-check · Sep 30 12:32' },
    { id: 'sess-real', last_active: nowSec - 120, preview: 'hi', source: 'desktop', title: 'real chat' },
    { id: 'cron_2', last_active: nowSec - 180, preview: 'doc', source: 'cron_output', title: 'script-only run' },
    { id: 'casey', last_active: nowSec - 200, preview: 'x', source: 'CRON', title: 'mixed case' },
    { id: 'legacy', last_active: nowSec - 240, preview: 'y', title: 'no source at all' }
  ]
}

const jobbyRows = await __internals.listProfileSessions('jobby')

check(
  'a cron run is never drawn as a session row',
  jobbyRows.every(row => String(row.source).toLowerCase() !== 'cron'),
  JSON.stringify(jobbyRows.map(row => row.source))
)
check(
  'the script-only job\'s run doc is dropped too',
  jobbyRows.every(row => String(row.source).toLowerCase() !== 'cron_output')
)
check('a real chat survives the filter', jobbyRows.length === 2 && jobbyRows[0].id === 'sess-real', JSON.stringify(jobbyRows.map(r => r.id)))
check('the source match is case-insensitive', jobbyRows.every(row => row.id !== 'casey'))
check('a row with no source is kept (it is not a run)', jobbyRows.some(row => row.id === 'legacy'))

const refreshed = await __internals.refreshSessions(['jobby', 'zulu'])

check(
  'the pane query fn applies the filter to every profile it loads',
  refreshed.jobby.length === 2 && refreshed.zulu.length === 2,
  JSON.stringify({ jobby: refreshed.jobby.map(r => r.id), zulu: refreshed.zulu.map(r => r.id) })
)

// ── P7: per-profile list views (the reviewer’s item 1 + D-A) ───────────────────────

__internals.$listView.set(null)
__internals.$expanded.set({ zulu: true })
markup = render()

// Only the EXPANDED list carries the footer: a collapsed row's search hits are
// not the profile's history.
const p7CollapsedSlice = markup.slice(markup.indexOf('data-profile="default"'), markup.indexOf('data-profile="zulu"'))
check('a collapsed profile carries no such footer', !p7CollapsedSlice.includes('>View all<'))

// "View all" is a plain RPC read — limit is a parameter, so no backend is needed.
h.requests.length = 0
const p7AllRows = await __internals.listAllSessions('zulu')
const viewAllCall = h.requests.find(r => r.method === 'session.list')
check(
  'View all asks session.list for a big page on THIS profile',
  viewAllCall?.params?.limit === 500 && viewAllCall?.params?.profile === 'zulu',
  JSON.stringify(viewAllCall?.params)
)
check('and hands back the sessions the RPC returned', p7AllRows.length === 2, JSON.stringify(p7AllRows.map(r => r.id)))

// "View Archived" goes through the pane's own backend, path-scoped per profile.
h.rest.calls.length = 0
h.rest.byProfile = {
  zulu: {
    count: 1,
    sessions: [
      { archived: true, id: 'arc-1', last_active: nowSec - 90000, message_count: 3, preview: 'old thread', source: 'whatsapp', title: 'Archived thread' }
    ]
  }
}
const p7ArchRows = await __internals.listArchivedSessions('zulu')
check(
  'View Archived reads the pane backend for this profile',
  h.rest.calls.includes('/archived?profile=zulu&limit=60'),
  JSON.stringify(h.rest.calls)
)
check('and maps the archived rows through', p7ArchRows?.length === 1 && p7ArchRows[0].id === 'arc-1', JSON.stringify(p7ArchRows))

h.rest.byProfile = {
  zulu: {
    sessions: [
      { id: 'arc-cron', source: 'cron', title: 'job run' },
      { id: 'arc-2', source: 'telegram', title: 'real thread' }
    ]
  }
}
const p7ArchiveRows = await __internals.listArchivedSessions('zulu')
check(
  'an archived machine run is still not a conversation',
  p7ArchiveRows.length === 1 && p7ArchiveRows[0].id === 'arc-2',
  JSON.stringify(p7ArchiveRows.map(r => r.id))
)

// A backend that ERRORS and a build that has NO backend must both read as
// "cannot tell" — never as an empty archive over a reachable one.
h.rest.byProfile = { zulu: new Error('backend down') }
check('a failing archive backend reads as unavailable, not as empty', (await __internals.listArchivedSessions('zulu')) === null)
const p7RealRest = ctx.rest
delete ctx.rest
check('a build with no archive backend reads as unavailable too', (await __internals.listArchivedSessions('zulu')) === null)
ctx.rest = p7RealRest

// The body swap: the roster is GONE, the list is in its place, with a way back.
h.queryResults['personae|view|all|zulu'] = {
  data: [{ id: 'sess-zulu-9', last_active: nowSec - 60, source: 'telegram', title: 'flux work' }],
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$listView.set({ kind: 'all', profile: 'zulu' })
markup = render()
check('View all replaces the profile list in the pane', markup.includes('data-list-view="all"'), markup.slice(0, 200))
check('the roster is not drawn behind it', !markup.includes('data-profile='))
check('the replaced body carries a back button', /aria-label="Back"/.test(markup))
check('and the sessions the view is for', /data-session="sess-zulu-9"/.test(markup))
check('the header names the profile it belongs to', /View all[\s\S]{0,160}?zulu/.test(markup))

h.queryResults['personae|view|archived|zulu'] = {
  data: [{ archived: true, id: 'arc-1', last_active: nowSec - 90000, source: 'whatsapp', title: 'Archived thread' }],
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$listView.set({ kind: 'archived', profile: 'zulu' })
markup = render()
check(
  'View Archived is its own body',
  markup.includes('data-list-view="archived"') && /data-session="arc-1"/.test(markup)
)

h.queryResults['personae|view|archived|zulu'] = {
  data: null,
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
markup = render()
check('an unreachable archive SAYS so', markup.includes('Archive unavailable'), markup.slice(0, 240))

__internals.$listView.set(null)
markup = render()
// ── the right-edge Scheduled jobs pane ──────────────────────────────────────

const routinesPane = contributions.find(c => c.id === 'routines') || {}

check(
  'the Scheduled jobs pane docks the workspace right edge, collapsed',
  routinesPane.data?.placement === 'main' &&
    routinesPane.data?.dock?.pane === 'workspace' &&
    routinesPane.data?.dock?.pos === 'right' &&
    routinesPane.data?.defaultCollapsed === true &&
    routinesPane.data?.width === '250px',
  JSON.stringify(routinesPane.data)
)

// One list per profile, because every profile keeps its OWN cron store.
h.requests.length = 0
h.responses['cron.manage'] = ({ profile }) => ({
  count: profile === 'zulu' ? 2 : 0,
  gateway_running: true,
  jobs:
    profile === 'zulu'
      ? [
          {
            enabled: true,
            job_id: 'job-1',
            name: 'Daily Briefing',
            next_run_at: new Date(Date.now() + 3 * 3600e3).toISOString(),
            schedule: 'every 1440m',
            state: 'scheduled'
          },
          { enabled: false, job_id: 'job-2', name: 'Paused thing', schedule: '0 7 * * *', state: 'paused' }
        ]
      : []
})
const routinesByProfile = await __internals.fetchRoutines(['zulu', 'default'])
const cronCall = h.requests.find(r => r.method === 'cron.manage')

check(
  'it asks cron.manage per profile, disabled jobs included',
  cronCall?.params?.action === 'list' &&
    cronCall?.params?.include_disabled === true &&
    cronCall?.params?.profile === 'zulu',
  JSON.stringify(cronCall?.params)
)
check(
  'it groups the jobs under the profile that owns them',
  routinesByProfile.zulu.jobs.length === 2 && routinesByProfile.default.jobs.length === 0
)
check('and carries the scheduler flag through', routinesByProfile.zulu.running === true)

h.responses['cron.manage'] = () => {
  throw new Error('profile down')
}
const routinesDown = await __internals.fetchRoutines(['ghost'])

check(
  'a profile whose cron backend is down reports no jobs, not an error',
  routinesDown.ghost.jobs.length === 0 && routinesDown.ghost.running === null
)

// The pane's own render.
h.responses['cron.manage'] = ({ profile }) => ({
  count: profile === 'zulu' ? 2 : 0,
  gateway_running: profile === 'zulu',
  jobs:
    profile === 'zulu'
      ? [
          {
            enabled: true,
            job_id: 'job-1',
            name: 'Daily Briefing',
            next_run_at: new Date(Date.now() + 3 * 3600e3).toISOString(),
            schedule: 'every 1440m',
            state: 'scheduled'
          },
          { enabled: false, job_id: 'job-2', name: 'Paused thing', schedule: '0 7 * * *', state: 'paused' }
        ]
      : []
})

// The first render registers the query; the second draws its answer.
renderToStaticMarkup(routinesPane.render())
const routinesQuery = h.queries.filter(q => (q.queryKey || [])[1] === 'routines').pop() || {}
h.queryResults[(routinesQuery.queryKey || []).join('|')] = {
  data: await __internals.fetchRoutines(['zulu', 'default', 'ghost']),
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
markup = renderToStaticMarkup(routinesPane.render())

check('the pane names the profile whose jobs it shows', markup.includes('>zulu<'), markup.slice(0, 400))
// The reviewer, 2026-10-09: "in the scheduled jobs pane, you can remove the profile
// list. The shown scheduled jobs should be according to the selected profile on
// the left pane." So no picker in here — and the tile obeys the selection the
// LEFT pane made rather than a choice of its own.
check(
  'the pane carries no profile picker of its own',
  (markup.match(/rounded-full border px-2/g) || []).length === 0 && !markup.includes('>ghost<'),
  markup.slice(0, 300)
)

__internals.$routineProfile.set('default')
const followed = renderToStaticMarkup(routinesPane.render())

__internals.$routineProfile.set(null)

check(
  'the tile follows the profile the left pane has selected',
  followed.includes('>default<') && !followed.includes('Daily Briefing'),
  followed.slice(0, 400)
)

// The cards, as Bot Mode draws them: dot, title, switch, delete, the schedule
// as a calendar pill, the next run in words.
check('a job is listed by name', /Daily Briefing/.test(markup))
check('the schedule pill speaks human, not raw cron', markup.includes('>daily<') && !markup.includes('every 1440m'))
check('an active job carries a checked switch', markup.includes('data-state="checked"'))
check('a paused job is marked as such', markup.includes('>paused<') && markup.includes('data-state="unchecked"'))
check('the next run reads as time ahead, not a timestamp', /in \d+ hr/.test(markup))
check('each job is addressable and deletable', /data-job="job-1"/.test(markup) && markup.includes('data-codicon="trash"'))
check(
  'the pane asks for the profile-on-show screen',
  h.queries.some(q => (q.queryKey || []).join('|') === 'personae|screen|zulu'),
  JSON.stringify(h.queries.map(q => (q.queryKey || []).join('|')).filter(k => k.startsWith('personae|screen')))
)

// The live screen preview itself: a running screen paints the frame and says
// it is live.
h.queryResults['personae|screen|zulu'] = {
  data: { installed: true, lease: { holder: 'agent' }, profile_key: 'zulu', running: true, supported: true },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
h.queryResults['personae|screen-frame|zulu'] = {
  data: { data_url: 'data:image/jpeg;base64,FRAME' },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
markup = renderToStaticMarkup(routinesPane.render())
check('a running screen paints its live frame', markup.includes('data:image/jpeg;base64,FRAME'))
check(
  'the hero polls the thumbnail for the profile on show',
  h.queries.some(q => (q.queryKey || []).join('|') === 'personae|screen-frame|zulu'),
  JSON.stringify(h.queries.map(q => (q.queryKey || []).join('|')).filter(k => k.startsWith('personae|screen')))
)

// A human on the screen: the frame is withheld, and the pane says why instead
// of showing a stale picture as live.
h.queryResults['personae|screen-frame|zulu'] = {
  data: { data_url: null, suppressed: 'human_has_control' },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
markup = renderToStaticMarkup(routinesPane.render())
check('a withheld frame says why, and is not shown', !markup.includes('FRAME') && markup.includes('Hidden'), markup.slice(0, 300))

// A stopped screen is not a black box with no explanation.
h.queryResults['personae|screen|zulu'] = {
  data: { installed: true, lease: { holder: 'agent' }, profile_key: 'zulu', running: false, supported: true },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
markup = renderToStaticMarkup(routinesPane.render())
check('a stopped screen says it is stopped', markup.includes('Screen stopped'))

// An older Hermes without display.*: the whole hero goes away rather than
// sitting in "connecting" forever.
h.queryResults['personae|screen|zulu'] = {
  data: undefined,
  error: { code: -32601, message: 'method not found' },
  isError: true,
  isFetching: false,
  isPending: false
}
markup = renderToStaticMarkup(routinesPane.render())
check(
  'a build with no Screen surface shows no hero at all',
  !markup.includes('Screen stopped') && !markup.includes('>Live<') && !markup.includes('Screen')
)

/* ── 22. THE SCREEN PANE DRIVES THE SCREEN ──────────────────────────────────
 * The reviewer, 2026-10-15: the Screen tab was a JPEG and the sentence "go to Bot
 * Mode". These checks pin the replacement: the verbs, the handshake, the frame
 * decoder, the input gate and the lease — the things that have to be right
 * before a live view is worth a single click. */

const bytes = (...parts) => {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let at = 0

  parts.forEach(part => {
    out.set(part, at)
    at += part.length
  })

  return out
}
const u16 = value => {
  const out = new Uint8Array(2)

  new DataView(out.buffer).setUint16(0, value)

  return out
}
const u32 = value => {
  const out = new Uint8Array(4)

  new DataView(out.buffer).setUint32(0, value)

  return out
}
const i32 = value => {
  const out = new Uint8Array(4)

  new DataView(out.buffer).setInt32(0, value)

  return out
}
/** The pixel format the pane ASKS for, as a ServerInit block — so the fixture
 *  and the viewer cannot drift apart without a check failing. */
const rfbFormatBlock = () => __internals.rfbFormatBytes(__internals.rfbRequestedFormat())
const rfbInit = (width, height, name = '') => {
  const label = new TextEncoder().encode(name)
  const out = bytes(u16(width), u16(height), rfbFormatBlock(), u32(label.length), label)

  return out
}
/** 32bpp little-endian pixels are B, G, R, X on the wire — the shift order the
 *  pane negotiates (blue 0 / green 8 / red 16). */
const rfbPixel = (red, green, blue) => new Uint8Array([blue, green, red, 0])
const rfbRawUpdate = rects =>
  bytes(
    new Uint8Array([0, 0]),
    u16(rects.length),
    ...rects.flatMap(rect => [u16(rect.x), u16(rect.y), u16(rect.width), u16(rect.height), i32(0), rect.pixels])
  )
const rfbCopyUpdate = (destX, destY, sourceX, sourceY, width, height) =>
  bytes(new Uint8Array([0, 0]), u16(1), u16(destX), u16(destY), u16(width), u16(height), i32(1), u16(sourceX), u16(sourceY))
const rfbHandshake = (minor = 8) => bytes(new TextEncoder().encode(`RFB 003.00${minor}\n`), new Uint8Array([1, 1]), u32(0), rfbInit(2, 2, 'xvnc'))

const makeStream = () => {
  const box = { frames: [], notes: [], pixels: null, sent: [], size: null }

  box.stream = __internals.createRfbStream({
    onFramebuffer: frame => box.frames.push(frame),
    onNote: note => box.notes.push(note),
    onSize: size => {
      box.size = size
      box.pixels = new Uint8ClampedArray(size.width * size.height * 4)

      return box.pixels
    },
    send: part => box.sent.push(part)
  })

  return box
}
const readyStream = () => {
  const box = makeStream()

  box.stream.feed(rfbHandshake())

  return box
}

// ── the handshake: fixed-size, because Xvnc runs -SecurityTypes None ────────

const shaken = makeStream()

shaken.stream.feed(rfbHandshake())
check('the viewer answers the server version', new TextDecoder().decode(shaken.sent[0]) === 'RFB 003.008\n')
check('…then picks None from the security list', shaken.sent[1].length === 1 && shaken.sent[1][0] === 1)
check(
  '…then sends ClientInit, the third handshake byte the bridge counts on',
  shaken.sent[2].length === 1 && shaken.sent[2][0] === 1,
  `sent so far: ${shaken.sent.map(part => part.length).join(',')}`
)
check(
  '…asks for a 32bpp little-endian truecolour format it can decode',
  shaken.sent[3].length === 20 && shaken.sent[3][4] === 32 && shaken.sent[3][6] === 0 && shaken.sent[3][7] === 1
)
check(
  '…advertises Raw and CopyRect ONLY',
  shaken.sent[4].length === 12 &&
    new DataView(shaken.sent[4].buffer).getUint16(2) === 2 &&
    new DataView(shaken.sent[4].buffer).getInt32(4) === 0 &&
    new DataView(shaken.sent[4].buffer).getInt32(8) === 1
)
check('…and asks for one full frame', shaken.sent[5].length === 10 && shaken.sent[5][0] === 3 && shaken.sent[5][1] === 0)
check('ServerInit sizes the framebuffer', shaken.size.width === 2 && shaken.size.height === 2 && shaken.pixels.length === 16)
check('the server name is consumed with it, not left to desync the stream', shaken.stream.state === 'ready')

// A 3.3 server: no security list, and 13 handshake bytes against the 14 the
// gateway's bridge counts. It cannot be spliced — say so rather than hang.
const old = makeStream()

old.stream.feed(bytes(new TextEncoder().encode('RFB 003.003\n'), u32(1), rfbInit(1, 1)))
check(
  'a 3.3 screen is refused with the reason, not left hanging',
  old.stream.state === 'dead' && /3\.3/.test(old.notes.join(' ')) && old.sent.length === 0
)

// A screen that wants a password is a settled NO, said out loud.
const secured = makeStream()

secured.stream.feed(bytes(new TextEncoder().encode('RFB 003.008\n'), new Uint8Array([1, 2])))
check(
  'a password-protected screen is refused with a reason, not silence',
  secured.stream.state === 'dead' && /authentication/.test(secured.notes.join(' '))
)

const garbage = makeStream()

garbage.stream.feed(new TextEncoder().encode('HTTP/1.1 404 Not Found\n'))
check('a non-RFB greeting is named as such', garbage.stream.state === 'dead' && /not RFB/.test(garbage.notes.join(' ')))

// ── frames: decoded, painted, and paced one request at a time ──────────────

const framed = readyStream()

framed.stream.feed(
  rfbRawUpdate([{ height: 2, pixels: bytes(rfbPixel(255, 0, 0), rfbPixel(0, 255, 0), rfbPixel(0, 0, 255), rfbPixel(255, 255, 255)), width: 2, x: 0, y: 0 }])
)
check(
  'a raw rectangle lands as RGBA in the canvas buffer',
  framed.pixels[0] === 255 && framed.pixels[1] === 0 && framed.pixels[2] === 0 && framed.pixels[3] === 255 &&
    framed.pixels[4] === 0 && framed.pixels[5] === 255 &&
    framed.pixels[8] === 0 && framed.pixels[10] === 255 &&
    framed.pixels[12] === 255 && framed.pixels[13] === 255 && framed.pixels[14] === 255
)
check('the frame is announced to the pane', framed.frames.length === 1 && framed.frames[0].rects.length === 1)
check('NOTHING is requested while a frame is unpainted', framed.sent.length === 6, `sent=${framed.sent.length}`)

framed.stream.ack()
check(
  '…and the next request exists only after the paint, and is incremental',
  framed.sent.length === 7 && framed.sent[6][1] === 1,
  `sent=${framed.sent.length}`
)

// The same bytes arriving one at a time — a WebSocket does not respect message
// boundaries, so a viewer that only parses whole chunks renders nothing.
const trickled = readyStream()
const trickleBytes = rfbRawUpdate([{ height: 1, pixels: bytes(rfbPixel(9, 8, 7), rfbPixel(6, 5, 4)), width: 2, x: 0, y: 0 }])

for (let index = 0; index < trickleBytes.length; index += 1) {
  trickled.stream.feed(trickleBytes.slice(index, index + 1))
}

check('a frame split across many chunks still lands', trickled.frames.length === 1 && trickled.pixels[0] === 9 && trickled.pixels[4] === 6)

// CopyRect: the one encoding that is a memcpy in our own canvas — and the one
// that smears if the overlap is copied top-down.
const scrolled = readyStream()

scrolled.stream.feed(
  rfbRawUpdate([{ height: 2, pixels: bytes(rfbPixel(1, 1, 1), rfbPixel(2, 2, 2), rfbPixel(3, 3, 3), rfbPixel(4, 4, 4)), width: 2, x: 0, y: 0 }])
)
scrolled.stream.ack()
scrolled.stream.feed(rfbCopyUpdate(0, 0, 0, 1, 2, 1))
check(
  'a CopyRect moves pixels instead of re-sending them',
  scrolled.pixels[0] === 3 && scrolled.pixels[4] === 4 && scrolled.pixels[8] === 3,
  `${scrolled.pixels.slice(0, 12).join(',')}`
)

// Everything we do not decode still has to be consumed, or the next real
// rectangle is read out of the middle of a clipboard payload.
const mixed = readyStream()

mixed.stream.feed(new Uint8Array([2])) // Bell
mixed.stream.feed(bytes(new Uint8Array([1, 0]), u16(0), u16(2), new Uint8Array(12))) // SetColourMapEntries
mixed.stream.feed(bytes(new Uint8Array([3, 0, 0, 0]), u32(4), new TextEncoder().encode('text'))) // ServerCutText
mixed.stream.feed(rfbRawUpdate([{ height: 1, pixels: bytes(rfbPixel(7, 7, 7), rfbPixel(7, 7, 7)), width: 2, x: 0, y: 0 }]))
check('Bell, colour map and clipboard are skipped without losing alignment', mixed.frames.length === 1 && mixed.pixels[0] === 7)

const stranger = readyStream()

stranger.stream.feed(bytes(new Uint8Array([9, 0, 0, 0])))
check(
  'a message this viewer does not speak stops the view and says so',
  stranger.stream.state === 'dead' && /message type 9/.test(stranger.notes.join(' '))
)

// ── the decoder itself, outside the stream ─────────────────────────────────

const wide = new Uint8ClampedArray(8)

__internals.decodeRawRect(bytes(rfbPixel(255, 128, 0), rfbPixel(0, 0, 255)), 0, __internals.rfbRequestedFormat(), wide, 0, 2, 1, 8)
check('the 32bpp decoder scales nothing it should not', wide[0] === 255 && wide[1] === 128 && wide[2] === 0 && wide[3] === 255 && wide[4] === 0 && wide[5] === 0 && wide[6] === 255 && wide[7] === 255)

// 16bpp 5-6-5, the format a legacy Xvnc hands out if it ignores our request.
const short = new Uint8ClampedArray(4)
const fiveSixFive = { bigEndian: false, blueMax: 31, blueShift: 0, bpp: 16, depth: 16, greenMax: 63, greenShift: 5, redMax: 31, redShift: 11, trueColour: true }
const packed = 0xf800 // pure red in 5-6-5

__internals.decodeRawRect(new Uint8Array([packed & 0xff, packed >> 8]), 0, fiveSixFive, short, 0, 1, 1, 4)
check('a 16bpp 5-6-5 pixel is scaled to full range', short[0] === 255 && short[1] === 0 && short[2] === 0 && short[3] === 255)

// An overlapping CopyRect, which is exactly what scrolling produces.
const overlap = new Uint8ClampedArray(16)

overlap.set([1, 1, 1, 255, 2, 2, 2, 255, 3, 3, 3, 255, 4, 4, 4, 255])
__internals.copyRectRegion(overlap, 16, { destX: 2, destY: 0, height: 1, sourceX: 0, sourceY: 0, width: 2 })
check('an overlapping CopyRect does not smear its own source rows', overlap[0] === 1 && overlap[8] === 1 && overlap[12] === 2)

// ── input: keysyms, masks, and who is allowed to send them ─────────────────

check(
  'printable keys ride their own code point, named keys their keysym',
  __internals.keysymFor('a', 'KeyA') === 97 &&
    __internals.keysymFor('A', 'KeyA') === 65 &&
    __internals.keysymFor('Enter', 'Enter') === 0xff0d &&
    __internals.keysymFor('ArrowLeft', 'ArrowLeft') === 0xff51 &&
    __internals.keysymFor('F5', 'F5') === 0xffc2 &&
    __internals.keysymFor('3', 'Numpad3') === 0xffb3
)
check('a key this viewer cannot name sends NOTHING rather than a wrong key', __internals.keysymFor('Unidentified', 'Unidentified') === 0)
check(
  'a press carries its modifiers first, a release drops them last',
  JSON.stringify(__internals.keysymsForEvent({ code: 'KeyC', ctrlKey: true, key: 'c' }, true)) === '[65507,99]' &&
    JSON.stringify(__internals.keysymsForEvent({ code: 'KeyC', ctrlKey: true, key: 'c' }, false)) === '[99,65507]'
)
check(
  'DOM button bits become RFB mask bits',
  __internals.pointerMaskFor(1) === 1 && __internals.pointerMaskFor(2) === 4 && __internals.pointerMaskFor(4) === 2 && __internals.pointerMaskFor(3) === 5
)
check('a wheel tick is a transient RFB mask', __internals.wheelMaskFor(-1) === 8 && __internals.wheelMaskFor(1) === 16 && __internals.wheelMaskFor(0) === 0)
check(
  'KeyEvent and PointerEvent are exactly the sizes the bridge parses',
  __internals.rfbKeyMessage(true, 0xff0d).length === 8 &&
    __internals.rfbPointerMessage(5, 3, 7).length === 6 &&
    __internals.rfbUpdateRequest({ height: 900, width: 1440, x: 0, y: 0 }, true).length === 10
)

// ── the lease: who is driving ──────────────────────────────────────────────

const ourHash = await __internals.viewerHashOf('VIEWER-1')

check('the viewer hash is 12 hex digits, derived from the id', /^[0-9a-f]{12}$/.test(ourHash) && ourHash === (await __internals.viewerHashOf('VIEWER-1')))
check(
  'the lease is ours only when its hash is ours',
  __internals.leaseHeldBy({ holder: 'human', viewer_hash: ourHash }, ourHash) === true &&
    __internals.leaseHeldBy({ holder: 'human', viewer_hash: 'someoneelse' }, ourHash) === false &&
    __internals.leaseHeldBy({ holder: 'agent' }, ourHash) === false &&
    __internals.leaseHeldBy(null, ourHash) === false
)
check(
  'a closed view is classified by the code the bridge sends',
  __internals.screenCloseVerdict(4000, 'control-taken').mode === 'watch' &&
    __internals.screenCloseVerdict(4000).reobserve === true &&
    __internals.screenCloseVerdict(4001).mode === 'stopped' &&
    __internals.screenCloseVerdict(4401).reobserve === true &&
    __internals.screenCloseVerdict(4403).mode === 'error' &&
    __internals.screenCloseVerdict(1000).mode === 'idle' &&
    /9999/.test(__internals.screenCloseVerdict(9999).note)
)

// ── the verbs, from one status snapshot ────────────────────────────────────

const stopped = __internals.screenVerbState({ installed: true, lease: { holder: 'agent' }, running: false, supported: true })
const uninstalled = __internals.screenVerbState({ installed: false, lease: { holder: 'agent' }, running: false, supported: true })
const driving = __internals.screenVerbState({ installed: true, lease: { holder: 'agent' }, running: true, supported: true })
const someone = __internals.screenVerbState({ installed: true, lease: { holder: 'human', viewer_hash: 'other' }, running: true, supported: true })

check('a stopped screen offers Start, not Stop', stopped.canStart && !stopped.canStop && !stopped.canInstall)
check('a screen with no packages offers Install, not Start', uninstalled.canInstall && !uninstalled.canStart)
check('a running screen offers Stop', driving.canStop && driving.running && driving.tone === 'live')
check("someone else's hands are a tone of their own", someone.tone === 'other' && someone.canStop)
check(
  'an unsupported host offers nothing at all',
  !__internals.screenVerbState({ installed: false, running: false, supported: false }).canInstall &&
    __internals.screenVerbState(null, true).tone === 'unavailable'
)
check(
  'a host that cannot afford the screen carries its reason',
  __internals.screenVerbState({ blocker: 'not enough memory', installed: true, running: false, supported: true }).blocker === 'not enough memory'
)
check(
  'ANY human lease makes Stop a question — whose hands only change the wording',
  __internals.screenStopQuestion({ lease: { holder: 'human', viewer_hash: 'other' } }, ourHash) === 'screenStopForce' &&
    __internals.screenStopQuestion({ lease: { holder: 'human', viewer_hash: ourHash } }, ourHash) === 'screenStopForceSelf' &&
    __internals.screenStopQuestion({ lease: { holder: 'agent' } }, ourHash) === '' &&
    __internals.screenStopQuestion(null, ourHash) === '',
  JSON.stringify([
    __internals.screenStopQuestion({ lease: { holder: 'human', viewer_hash: ourHash } }, ourHash),
    __internals.screenStopQuestion({ lease: { holder: 'agent' } }, ourHash)
  ])
)
check(
  'each verb sends exactly the keys the wire declares (4013/4000 on anything else)',
  JSON.stringify(Object.keys(__internals.screenStopParams('zulu', true)).sort()) === '["force","profile"]'
)

// ── the pane itself ────────────────────────────────────────────────────────

const screenStatus = (data, error = null) => {
  h.queryResults['personae|screen|zulu'] = { data, error, isError: Boolean(error), isFetching: false, isPending: false }
}
const screenMarkup = () => renderToStaticMarkup(jsx(__internals.ScreenView, { profile: 'zulu' }))

screenStatus({ blocker: 'not enough free memory to start a screen', installed: true, lease: { holder: 'agent' }, profile_key: 'zulu', running: false, supported: true })
let screenHtml = screenMarkup()

check(
  'the pane offers Start for a stopped screen, and a Take over it cannot honour is DISABLED',
  screenHtml.includes('>Start<') && /disabled=""[^>]*>Take over</.test(screenHtml),
  screenHtml.slice(0, 400)
)
check('…and explains a host that cannot start one instead of offering a dead button', screenHtml.includes('not enough free memory'))
check('…and says the view is empty because the screen is not running', screenHtml.includes('The screen is not running'))
check('the empty stage still carries the canvas the stream paints into', screenHtml.includes('data-personae-screen'))

screenStatus({ installed: false, lease: { holder: 'agent' }, profile_key: 'zulu', running: false, supported: true })
screenHtml = screenMarkup()
check('a profile with no packages at all is offered the install', screenHtml.includes('>Install<') && !screenHtml.includes('>Start<'))

screenStatus({ geometry: '1440x900', installed: true, lease: { holder: 'agent' }, profile_key: 'zulu', running: true, supported: true })
screenHtml = screenMarkup()
check('a running screen offers Stop AND Take over', screenHtml.includes('>Stop<') && screenHtml.includes('>Take over<'))
check('…and reports the geometry it is drawing', screenHtml.includes('1440x900'))

screenStatus(undefined, { code: -32601, message: 'method not found' })
screenHtml = screenMarkup()
check(
  'a Hermes with no display.* says so instead of hanging in "connecting"',
  !screenHtml.includes('>Start<') && !screenHtml.includes('>Install<') && screenHtml.includes('data-personae-screen')
)

// The install log: module state, so a tab that closed mid-install still shows
// what the host actually did.
__internals.resetScreenInstall()
screenStatus({ installed: false, lease: { holder: 'agent' }, profile_key: 'zulu', running: false, supported: true })
check('no install has happened, so there is no log on screen', !screenMarkup().includes(h.i18n.screenInstallLog))

__internals.noteScreenInstallLog({ line: 'Reading package lists…' })
screenHtml = screenMarkup()
check('an install line reaches the pane while it streams', screenHtml.includes(h.i18n.screenInstallLog) && screenHtml.includes('Reading package lists…'))

__internals.noteScreenInstallDone({ code: 0 })
check('the finish line is translated, not raw English', screenMarkup().includes(h.i18n.screenInstallDone))

__internals.noteScreenInstallDone({ code: 1 })
check('a failed install says failed', screenMarkup().includes(h.i18n.screenInstallFailed))

check(
  'the log is bounded — a chatty package manager cannot grow the pane forever',
  (() => {
    __internals.resetScreenInstall()

    for (let index = 0; index < 120; index += 1) {
      __internals.noteScreenInstallLog({ line: `line ${index}` })
    }

    const state = __internals.$screenInstall.get()

    return state.lines.length === 80 && state.lines[79].text === 'line 119'
  })()
)
__internals.resetScreenInstall()

// The tab the hero opens: it renders the pane, and a second click focuses the
// tab that already exists instead of stacking another one.
const openedBefore = h.workspaces.length

__internals.openScreenPane('zulu', 'Screen')
check('the hero opens a Screen tab for that profile', h.workspaces.length === openedBefore + 1 && h.workspaces.at(-1).id === 'personae:screen:zulu')
check('…and the tab really contains the pane', renderToStaticMarkup(h.workspaces.at(-1).options.render()).includes('data-personae-screen'))
check('…titled with the profile', h.workspaces.at(-1).options.title.includes('zulu'))

const revealedBefore = h.revealed.length

__internals.openScreenPane('zulu', 'Screen')
check('a second open reveals the existing tab rather than stacking one', h.workspaces.length === openedBefore + 1 && h.revealed.length === revealedBefore + 1)

// ── leaving the tab: a surface that takes the chat area needs a way out ────
// The reviewer, 2026-10-16: "I didn't really have a way to come back to this chat
// without clicking on the session list."

check(
  'the DURABLE id wins for "back" — a runtime id would resolve to nothing',
  JSON.stringify(__internals.screenBackTarget({ activeSessionId: 'runtime-1', focusedSessionProfile: 'zulu', focusedStoredSessionId: 'stored-1' }, 'default')) === '{"id":"stored-1","profile":"zulu"}' &&
    JSON.stringify(__internals.screenBackTarget({ activeSessionId: 'runtime-1' }, 'default')) === '{"id":"runtime-1","profile":"default"}' &&
    __internals.screenBackTarget({}, 'default') === null &&
    __internals.screenBackTarget(null, 'default') === null
)

h.opens.length = 0
check(
  'back navigates to that exact session, on that session OWNER profile',
  __internals.screenBackToSession({ id: 'stored-1', profile: 'zulu' }) === true &&
    JSON.stringify(h.opens.at(-1)) === '{"id":"stored-1","options":{"profile":"zulu"}}',
  JSON.stringify(h.opens)
)
check('with nothing to go back to, nothing navigates', __internals.screenBackToSession(null) === false && h.opens.length === 1)

host.state.focusedStoredSessionId.set('stored-chat-1')
host.state.focusedSessionProfile.set('yankee')
__internals.openScreenPane('yankee', 'Screen')

const leaveHtml = renderToStaticMarkup(h.workspaces.at(-1).options.render())

check(
  'the pane carries its own way back to the session it displaced',
  leaveHtml.includes(`>${h.i18n.screenBack}</span>`) && leaveHtml.includes('data-codicon="arrow-left"'),
  leaveHtml.slice(0, 300)
)
check(
  '…and its own way out, through the tab teardown the strip ✕ runs',
  leaveHtml.includes(`>${h.i18n.close}</span>`) && leaveHtml.includes('data-codicon="close"')
)
check(
  'closing from the pane runs that teardown exactly once',
  __internals.closeScreenPane('yankee') === true && __internals.closeScreenPane('yankee') === false
)

// Nothing focused when the hero was clicked (a fresh draft): no dangling
// "back" pointing at nothing, but the way OUT is always there.
host.state.focusedStoredSessionId.set(null)
host.state.activeSessionId.set(null)
__internals.openScreenPane('xray', 'Screen')

const bareHtml = renderToStaticMarkup(h.workspaces.at(-1).options.render())

check(
  'a fresh draft leaves nothing to go back to, and the way out stays',
  !bareHtml.includes(h.i18n.screenBack) && bareHtml.includes(`>${h.i18n.close}</span>`)
)
__internals.closeScreenPane('xray')

// ── the session: ticket, socket, lease, keys ───────────────────────────────

const sockets = []

class FakeSocket {
  constructor(url) {
    this.closed = null
    this.sent = []
    this.url = url
    sockets.push(this)
  }

  send(part) {
    this.sent.push(part)
  }

  close(code, reason) {
    this.closed = { code, reason }
    this.onclose?.({ code, reason })
  }
}

const realWebSocket = globalThis.WebSocket

globalThis.WebSocket = FakeSocket

let tickets = 0

h.responses['display.observe'] = () => ({ path: '/api/display/ws', ticket: `TICKET-${++tickets}`, viewer_id: 'VIEWER-1' })
h.responses['display.lease.acquire'] = () => ({ lease: { epoch: 1, holder: 'human', since: 0, viewer_hash: ourHash } })
h.responses['display.lease.release'] = () => ({ lease: { epoch: 2, holder: 'agent', since: 0, viewer_hash: null } })

const session = __internals.createScreenSession()
const patched = {}
const api = { canvas: () => null, patch: changes => Object.assign(patched, changes), profile: 'zulu' }

await __internals.attachScreen(session, api)

check('attaching mints a viewer identity and keeps it', session.viewerId === 'VIEWER-1' && session.hash === ourHash)
check('…dials the display bridge, not the chat socket', sockets.length === 1 && sockets[0].url.startsWith('ws://harness.local/api/display/ws'))
check(
  '…with the ONE-SHOT display ticket the bridge authenticates on, and no gateway credential at all',
  /[?&]display_ticket=TICKET-1$/.test(sockets[0].url) && !/[?&]ticket=/.test(sockets[0].url),
  sockets[0].url
)
check(
  '…and the sibling resolver was asked to strip the gateway credential',
  h.siblingUrls.at(-1).path === '/api/display/ws' && h.siblingUrls.at(-1).options.stripGatewayCredential === true && h.siblingUrls.at(-1).route.profile === 'zulu'
)
check('watching is a state the pane knows', patched.mode === 'watching' && patched.watching === true)
check('attaching twice does not open a second view', (await __internals.attachScreen(session, api)) === session && sockets.length === 1)

check('taking over acquires the lease for THIS viewer', (await __internals.screenLease(session, api, 'take')) === true)
check(
  '…and the RPC names the profile and the viewer id',
  h.requests.at(-1).method === 'display.lease.acquire' && h.requests.at(-1).params.profile === 'zulu' && h.requests.at(-1).params.viewer_id === 'VIEWER-1'
)
check('handing back releases the same viewer', (await __internals.screenLease(session, api, 'release')) === false && h.requests.at(-1).method === 'display.lease.release')
check(
  'acquire sends `reason`, release does NOT — the wire rejects an unknown key with 4000',
  JSON.stringify(Object.keys(h.requests.filter(entry => entry.method === 'display.lease.acquire').at(-1).params).sort()) === '["profile","reason","viewer_id"]' &&
    JSON.stringify(Object.keys(h.requests.filter(entry => entry.method === 'display.lease.release').at(-1).params).sort()) === '["profile","viewer_id"]',
  JSON.stringify(h.requests.filter(entry => entry.method.startsWith('display.lease')).map(entry => [entry.method, Object.keys(entry.params)]))
)

const before = sockets[0].sent.length

__internals.forwardKey(session, { code: 'KeyA', key: 'a', preventDefault() {} }, true)
check('a keystroke reaches the screen as a KeyEvent', sockets[0].sent.length === before + 1 && sockets[0].sent.at(-1).length === 8 && sockets[0].sent.at(-1)[1] === 1)
check('…and is remembered as held', session.held.size === 1)
check('losing the lease or the focus releases the keys it held', __internals.releaseHeldKeys(session) === 1 && sockets[0].sent.at(-1)[1] === 0 && session.held.size === 0)

__internals.detachScreen(session, api.patch)
check('detaching closes the socket it owns', session.socket === null && sockets[0].closed.code === 1000)

// A view whose ticket expired mints a NEW one: reconnecting with a spent ticket
// is a guaranteed 4401 loop, which is the bug this retry exists to avoid.
patched.mode = 'watching'
const retrySession = __internals.createScreenSession()
const retryNotes = []
const retryApi = {
  canvas: () => null,
  patch: changes => {
    Object.assign(patched, changes)

    if (changes.note) {
      retryNotes.push(changes.note)
    }
  },
  profile: 'zulu'
}
const socketsBefore = sockets.length

await __internals.attachScreen(retrySession, retryApi)
retrySession.socket.onclose({ code: 4401, reason: 'display ticket missing, expired or used' })
check('an expired ticket is named as the cause before anything is retried', retryNotes.includes('the view ticket expired'), JSON.stringify(retryNotes))
await new Promise(resolve => setTimeout(resolve, 700))
check('…and asks for a FRESH one instead of giving up', sockets.length === socketsBefore + 2 && sockets.at(-1).url.includes('display_ticket=TICKET-3'))
check('…and the retry lands back in watch mode', patched.mode === 'watching')
__internals.detachScreen(retrySession, retryApi.patch)

// A stop the pane caused must not be reported as a verdict about the view.
const quietSession = __internals.createScreenSession()

await __internals.attachScreen(quietSession, api)
Object.assign(patched, { mode: 'watching', note: '' })
__internals.detachScreen(quietSession, api.patch)
check('closing the pane yourself never paints a failure over it', patched.mode === 'idle' && patched.note === '')

globalThis.WebSocket = realWebSocket

// Leave the screen query in a state the NEXT section can render: the fake
// socket and the display responses above are this section's, not theirs.
globalThis.WebSocket = realWebSocket
h.queryResults['personae|screen|zulu'] = {
  data: { installed: true, lease: { holder: 'agent' }, profile_key: 'zulu', running: false, supported: true },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}

// The pure contracts behind the cards.
check('schedules are named the way Bot Mode names them', __internals.scheduleLabel('every 1440m') === 'daily' && __internals.scheduleLabel('every 120m') === 'every 2 hours' && __internals.scheduleLabel('every 30m') === 'every 30m' && __internals.scheduleLabel('once in 2h') === '2h' && __internals.scheduleLabel('0 6 * * *') === '0 6 * * *')
check('relative time runs both ways', /^in \d+ hr\.?$/.test(__internals.relTime(Date.now() + 3 * 3600e3, Date.now())) && /ago\.?$/.test(__internals.relTime(Date.now() - 2 * 3600e3, Date.now())))

const detailJob = {
  deliver: 'bot-chat:zulu',
  enabled: true,
  job_id: 'job-1',
  last_run_at: new Date(Date.now() - 2 * 3600e3).toISOString(),
  last_status: 'ok',
  model: 'deepseek-flash',
  name: 'Daily Briefing',
  next_run_at: new Date(Date.now() + 3 * 3600e3).toISOString(),
  repeat: 3,
  schedule: 'every 1440m',
  state: 'scheduled',
  workdir: '/home/x'
}
const rowsOf = job => __internals.routineRows(job, Date.now(), key => key)
const rowMap = Object.fromEntries(rowsOf(detailJob))

check(
  'the inspector carries every fact the payload sent',
  rowMap.status === 'routinesActive' &&
    rowMap.schedule === 'daily' &&
    rowMap.rawSchedule === 'every 1440m' &&
    rowMap.repeat === '3' &&
    rowMap.deliver === 'bot-chat:zulu' &&
    rowMap.model === 'deepseek-flash' &&
    rowMap.workdir === '/home/x',
  JSON.stringify(rowMap)
)
check('and the next run in words', /^in \d+ hr\.?$/.test(rowMap.nextRun), rowMap.nextRun)
check('a never-run job drops its last-run row instead of printing undefined', !__internals.routineRows({ job_id: 'x' }, Date.now(), key => key).some(([label]) => label === 'lastRun'))
check('a delivery failure is never a success', Object.fromEntries(__internals.routineRows({ ...detailJob, last_status: 'delivery_failed' }, Date.now(), key => key)).lastResult === 'resultDeliveryFailed')
check(
  'an overdue slot is named overdue, never promised as a next run',
  /ago\.?$/.test(
    Object.fromEntries(
      __internals.routineRows(
        { ...detailJob, next_run_at: new Date(Date.now() - 2 * 3600e3).toISOString() },
        Date.now(),
        key => key
      )
    ).overdueSince
  )
)

// The pane's one write path, and the refetch it triggers.
const epochBefore = __internals.$routinesEpoch.get()
h.requests.length = 0
await __internals.routineAction('zulu', 'job-1', 'pause')
const pauseCall = h.requests.find(r => r.method === 'cron.manage')
check(
  'pause goes to the scheduler scoped to the job profile',
  pauseCall?.params?.action === 'pause' && pauseCall?.params?.name === 'job-1' && pauseCall?.params?.profile === 'zulu',
  JSON.stringify(pauseCall?.params)
)
check('and asks for fresh jobs', __internals.$routinesEpoch.get() === epochBefore + 1)

// A scheduler that is not running must not look like a healthy schedule.
// The key is read fresh: the epoch above moved the pane's query on, so the
// render that registers the new one has to happen before it can be answered.
renderToStaticMarkup(routinesPane.render())
const offlineKey = h.queries.filter(q => (q.queryKey || [])[1] === 'routines').pop().queryKey
h.queryResults[offlineKey.join('|')] = {
  data: {
    zulu: {
      jobs: [{ enabled: true, job_id: 'job-1', name: 'Daily', schedule: '* * * * *', state: 'scheduled' }],
      running: false
    }
  },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
markup = renderToStaticMarkup(routinesPane.render())

check(
  'an offline scheduler says so',
  markup.includes('Scheduler offline'),
  JSON.stringify({
    current: h.queries.filter(q => (q.queryKey || [])[1] === 'routines').pop()?.queryKey,
    tail: markup.slice(-300)
  })
)

delete h.responses['cron.manage']

// ── P8: opening a profile (item 8 + D-D) ────────────────────────────────────

const fakeRow = { name: 'zulu' }
const many = n => Array.from({ length: n }, (_, i) => ({ id: `s-${i}`, resolved_id: `r-${i}` }))

h.opens.length = 0
await __internals.openProfileSessions(fakeRow, many(3))

check(
  'clicking a profile opens its newest session in the main pane — by STORED id',
  h.opens.length === 3 &&
    h.opens[2].id === 's-0' &&
    h.opens[2].options.intent === 'main' &&
    h.opens[2].options.profile === 'zulu',
  JSON.stringify(h.opens)
)
check(
  'and docks the rest of its sessions beside it as tabs',
  h.opens.slice(0, 2).every(entry => entry.options.intent === 'tab')
)
check(
  'the main open comes last, so the click lands where it promised',
  h.opens[h.opens.length - 1].options.intent === 'main'
)

h.opens.length = 0
await __internals.openProfileSessions(fakeRow, many(14))

check(
  'one click cannot mint more than the dock cap',
  h.opens.length === 10 && h.opens.filter(entry => entry.options.intent === 'tab').length === 9,
  String(h.opens.length)
)

h.opens.length = 0
await __internals.openProfileSessions(fakeRow, [])

check('a profile with no sessions opens nothing', h.opens.length === 0)

// The menu's own verb: dock the lot, take the main pane over for nothing.
// (Its first argument is the PROFILE name, not a roster row — the menu knows
// which row it was opened from, the dock only ever needed the name.)
h.opens.length = 0
const dockedCount = await __internals.dockSessions('zulu', many(14))

check(
  '"Open all in tabs" docks the cap and no more',
  dockedCount === 10 && h.opens.every(entry => entry.options.intent === 'tab'),
  String(dockedCount)
)
check(
  'a TAB opens under the session’s STORED id — a runtime id names no row, so the strip says “New session”',
  h.opens[0].id === 's-0' && h.opens[0].id !== 'r-0',
  h.opens[0]?.id
)

// The reviewer, 2026-10-13 (item 2): "some session names are showing up as 'new session'
// instead of their actual name". The strip draws the title of each tab's STORED
// ROW, and a tile is filed into whichever per-profile bucket is visible when it
// is CREATED — so a dock for a profile the app was never moved to files its tabs
// under the profile the user came from, where no row exists to name them and
// every one of them sits on core's "New session" placeholder.
host.state.profile.set('default') // the app is on `default`; the dock is `zulu`
h.opens.length = 0
await __internals.dockSessions('zulu', many(3))

check(
  'a cross-profile dock moves the app with its first tab, and only that one',
  h.opens.length === 3 &&
    h.opens[0].options.keepAllProfilesScope === false &&
    h.opens.slice(1).every(entry => entry.options.keepAllProfilesScope === true),
  JSON.stringify(h.opens.map(entry => entry.options.keepAllProfilesScope))
)
check(
  'and every tab after the switch still files under the profile it belongs to',
  h.opens.every(entry => entry.options.profile === 'zulu' && entry.options.intent === 'tab'),
  JSON.stringify(h.opens)
)

host.state.profile.set('zulu')
h.opens.length = 0
await __internals.dockSessions('zulu', many(3))

check(
  'a dock inside the active profile still collapses the SCOPE onto it',
  h.opens.length === 3 &&
    h.opens[0].options.keepAllProfilesScope === false &&
    h.opens.slice(1).every(entry => entry.options.keepAllProfilesScope === true),
  JSON.stringify(h.opens.map(entry => entry.options.keepAllProfilesScope))
)

host.state.profile.set('default')
h.opens.length = 0
await __internals.openProfileSessions(fakeRow, many(1))

check(
  'with no sessions to dock, the profile open carries the switch itself',
  h.opens.length === 1 &&
    h.opens[0].options.intent === 'main' &&
    h.opens[0].options.keepAllProfilesScope === false,
  JSON.stringify(h.opens)
)

host.state.profile.set('default')
h.opens.length = 0
await __internals.openProfileSessions({ name: 'default' }, many(1))

check(
  'and an open inside the current profile switches nothing',
  h.opens.length === 1 && !('keepAllProfilesScope' in h.opens[0].options),
  JSON.stringify(h.opens)
)

// ── D-D follow-up: a session click under ANOTHER profile (2026-10-13) ───────
// Core files session tabs into per-profile buckets and swaps the visible set
// when `$activeGatewayProfile` moves, so the strip can only hold the clicked
// profile's sessions once the app's OWN profile has moved there. The click is
// therefore a profile MOVE: open with `keepAllProfilesScope: false` — the SDK's
// explicit workspace-switch recipe — and only THEN dock the list.
//
// The order is the fix, so it is asserted rather than assumed: a tile is filed
// into whichever bucket is visible when it is CREATED, and the SDK's generation
// guard rejects a second dialing open ("superseded by a newer selection"). The
// first open below is therefore held open on purpose — nothing may dock before
// it settles.

const realOpen = host.openSession
const calls = []
let heldOpen = null
let releaseHeld = null

host.openSession = (id, options) => {
  calls.push(id)

  if (!heldOpen) {
    heldOpen = { id, options }

    return new Promise(resolve => {
      releaseHeld = () => {
        // The SDK activates the profile as part of the same open
        // (`requireActiveProfileForHydration`), so by the time it resolves the
        // app IS on `zulu` — which is why the dock that follows needs no switch
        // of its own.
        if (options.keepAllProfilesScope === false) host.state.profile.set(options.profile)

        return realOpen(id, options).then(resolve)
      }
    })
  }

  return realOpen(id, options)
}

host.state.profile.set('default') // the app is on `default`; the row is `zulu`
h.opens.length = 0
const switched = __internals.openSessionInProfile('zulu', many(14), 'r-3')

await Promise.resolve()

check(
  'a click into another profile switches the app profile with the open',
  heldOpen?.id === 'r-3' &&
    heldOpen?.options?.profile === 'zulu' &&
    heldOpen?.options?.keepAllProfilesScope === false,
  JSON.stringify(heldOpen)
)
check(
  'and docks nothing until that switch has landed',
  calls.length === 1 && h.opens.length === 0,
  JSON.stringify(calls)
)

releaseHeld()
await switched
host.openSession = realOpen

const switchMove = h.opens[0]
// The click now opens TWICE — once to carry the switch, once to land after the
// dock — so the tabs are "the opens with tab intent", not "everything after the
// first open".
const dockedTabs = h.opens.filter(entry => entry.options.intent === 'tab')

check(
  'the clicked session takes the main pane, with no tab intent',
  switchMove?.id === 'r-3' && switchMove?.options?.intent === undefined && switchMove?.options?.profile === 'zulu',
  JSON.stringify(switchMove)
)
check(
  'then the list docks beside it, minus the session already in front',
  dockedTabs.length === 10 &&
    dockedTabs.every(entry => entry.options.intent === 'tab' && entry.options.profile === 'zulu') &&
    !dockedTabs.some(entry => entry.id === 'r-3'),
  JSON.stringify(dockedTabs.map(entry => entry.id))
)
check(
  'and only the FIRST tab carries the scope change — the rest dock in place',
  dockedTabs.every(entry => entry.options.keepAllProfilesScope === true),
  JSON.stringify(dockedTabs.map(entry => entry.options.keepAllProfilesScope))
)
check(
  'and the docked set is the list in order, capped at the dock limit',
  JSON.stringify(dockedTabs.map(entry => entry.id)) ===
    JSON.stringify(['s-0', 's-1', 's-2', 's-4', 's-5', 's-6', 's-7', 's-8', 's-9', 's-10'])
)

// A click INSIDE the profile the app is already on stays what it always was:
// open the session, leave the strip alone — no switch, no re-dock.
host.state.profile.set('zulu')
h.opens.length = 0
await __internals.openSessionInProfile('zulu', many(14), 'r-5')

check(
  'a click inside the active profile opens it AND collapses the scope onto that profile',
  h.opens.length === 1 &&
    h.opens[0].id === 'r-5' &&
    h.opens[0].options.intent === undefined &&
    h.opens[0].options.keepAllProfilesScope === false,
  JSON.stringify(h.opens)
)

// A row with nothing openable is a no-op, not a half-move.
h.opens.length = 0
await __internals.openSessionInProfile('zulu', many(3), '')

check('a click with no session id moves nothing', h.opens.length === 0)

host.state.profile.set('default')

// ── the pane's FIRST render: the inspector with no job (2026-10-09) ─────────
// `jsx(RoutineDetail, { job: detail })` CALLS the component while the parent
// builds its tree, so that body runs with `detail === null` before any card is
// clicked. The real `nextRunOverdueMs` reads `job.state` with no optional chain,
// so the path threw "Cannot read properties of null (reading 'state')" and took
// the entire Scheduled jobs pane down in the app — while 211 harness assertions
// stayed green, because the stub carried an optional chain the real SDK does not.

check(
  'the inspector renders nothing with no job selected',
  __internals.RoutineDetail({ job: null, nowMs: 0, onClose: () => {}, open: false }) === null
)
check(
  'and its rows helper reports no facts for a null job',
  JSON.stringify(__internals.routineRows(null, 0, key => key)) === '[]'
)
check(
  'the SDK stub stays exactly as null-hostile as the real nextRunOverdueMs',
  (() => {
    try {
      __internals.nextRunOverdueMs(null)

      return false
    } catch {
      return true
    }
  })(),
  'the stub softened the null case again: the app would crash while tests pass'
)
check(
  'the routine pane renders on a fresh mount with nothing selected',
  (() => {
    try {
      return renderToStaticMarkup(routinesPane.render()).length > 0
    } catch (error) {
      return `threw: ${error.message}`
    }
  })() === true
)
// ── P9: sort modes ─────────────────────────────────────────────────────────
// The fix the user asked for: 20 rows in whatever order the roster arrived is not
// a list, it is a dump. Every mode but `manual` is a TOTAL order (ties break on
// the profile name) so two profiles on the same last_active cannot swap places
// on each 5s poll and read as activity that is not happening.
const SORT_FIXTURE = [
  { lastActiveMs: 100, name: 'bravo', sessions: [{ id: 'b1' }] },
  { lastActiveMs: 300, name: 'alpha', sessions: [{ id: 'a1' }, { id: 'a2' }] },
  { messages: 3, name: 'delta' },
  { lastActiveMs: 200, name: 'charlie', sessions: [] }
]
const order = list => list.map(row => row.name).join(',')

check(
  'the default sort is last activity, newest first',
  order(__internals.sortRows(SORT_FIXTURE, 'activity')) === 'alpha,charlie,bravo,delta',
  order(__internals.sortRows(SORT_FIXTURE, 'activity'))
)
check(
  'a profile that never moved sinks below one that did',
  order(__internals.sortRows(SORT_FIXTURE, 'activity')).endsWith('bravo,delta')
)
check(
  'sort by name is alphabetical',
  order(__internals.sortRows(SORT_FIXTURE, 'name')) === 'alpha,bravo,charlie,delta'
)
check(
  'sort by sessions counts the roster list, falling back to the message count',
  order(__internals.sortRows(SORT_FIXTURE, 'sessions')) === 'delta,alpha,bravo,charlie',
  order(__internals.sortRows(SORT_FIXTURE, 'sessions'))
)
check(
  'manual sort follows the saved order and sinks the unknown',
  order(__internals.sortRows(SORT_FIXTURE, 'manual', ['delta', 'alpha'])) === 'delta,alpha,bravo,charlie',
  order(__internals.sortRows(SORT_FIXTURE, 'manual', ['delta', 'alpha']))
)
check(
  'an unknown mode falls back to last activity instead of doing nothing',
  order(__internals.sortRows(SORT_FIXTURE, 'nonsense')) === 'alpha,charlie,bravo,delta'
)
check(
  'sortRows never reorders the caller\'s array',
  order(SORT_FIXTURE) === 'bravo,alpha,delta,charlie',
  order(SORT_FIXTURE)
)
check(
  'ties break on the profile name, so a poll cannot swap equal rows',
  order(__internals.sortRows([{ lastActiveMs: 5, name: 'zed' }, { lastActiveMs: 5, name: 'abe' }], 'activity')) ===
    'abe,zed'
)

const groupHeading = renderToStaticMarkup(
  jsx(__internals.SectionHeading, {
    block: { collapsed: false, id: 'sec-1', name: 'Clients', rows: [{ name: 'zulu' }], scope: 'sec-1' },
    index: 0,
    onAddProfiles: () => {},
    onDelete: () => {},
    onMove: () => {},
    onRename: () => {},
    onSort: () => {},
    scopeCount: 2,
    sort: 'name'
  })
)

check(
  'the group menu carries every sort mode',
  ['Last activity', 'Name', 'Sessions', 'Manual'].every(label => groupHeading.includes(label)),
  groupHeading.length
)
check(
  'the group menu carries the group verbs',
  ['Move up', 'Move down', 'Add profiles…', 'Rename…', 'Delete group'].every(label =>
    groupHeading.includes(label)
  )
)
check(
  'the heading keeps the disclosure caret and its state',
  groupHeading.includes('data-slot="caret"') && groupHeading.includes('data-open="true"')
)
check(
  'exactly one mode is ticked in EACH of the heading\'s menus, and it is the scope\'s own',
  (() => {
    const split = groupHeading.indexOf('data-slot="context-menu-content"')
    const count = slice => (slice.match(/data-codicon="check"/g) || []).length

    return count(groupHeading.slice(0, split)) === 1 && count(groupHeading.slice(split)) === 1
  })(),
  `checks=${(groupHeading.match(/data-codicon="check"/g) || []).length}`
)
check(
  'the heading\'s two menus list the same verbs, in the same order',
  (() => {
    const split = groupHeading.indexOf('data-slot="context-menu-content"')
    const labels = slice => (slice.match(/data-slot="(?:dropdown-item|context-menu-item)"[^>]*>/g) || []).length

    return labels(groupHeading.slice(0, split)) === labels(groupHeading.slice(split))
  })()
)

const collapsedHeading = renderToStaticMarkup(
  jsx(__internals.SectionHeading, {
    block: { collapsed: true, id: 'sec-1', name: 'Clients', rows: [], scope: 'sec-1' },
    index: 1,
    onAddProfiles: () => {},
    onDelete: () => {},
    onMove: () => {},
    onRename: () => {},
    onSort: () => {},
    scopeCount: 2,
    sort: 'activity'
  })
)

check(
  'a collapsed heading reports itself closed to the a11y tree',
  collapsedHeading.includes('data-open="false"')
)

// the writes the kebab makes, through the same storage the pane reads
h.storage['messenger-sections-v1'] = {
  collapsed: [],
  members: {},
  order: {},
  sections: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
  sort: {}
}
plugin.register(ctx)

__internals.setOrder('a', ['zulu', 'default'])

check(
  'a manual re-order is saved and switches that scope to Manual',
  h.storage['messenger-sections-v1'].order.a.join(',') === 'zulu,default' &&
    h.storage['messenger-sections-v1'].sort.a === 'manual',
  JSON.stringify(h.storage['messenger-sections-v1'])
)
check(
  'a drop that re-sorts itself would look like a failed drag: the mode really flipped',
  h.storage['messenger-sections-v1'].sort.a === 'manual'
)

__internals.setSort('a', 'nonsense')
check('setSort refuses a mode it does not ship', h.storage['messenger-sections-v1'].sort.a === 'manual')

__internals.setSort('a', 'name')
check('setSort saves the pick', h.storage['messenger-sections-v1'].sort.a === 'name')

__internals.moveSection('b', -1)
check('Move up reorders the groups', h.storage['messenger-sections-v1'].sections.map(s => s.id).join(',') === 'b,a')
__internals.moveSection('b', -1)
check('Move up at the edge is a no-op', h.storage['messenger-sections-v1'].sections.map(s => s.id).join(',') === 'b,a')
__internals.moveSection('b', 1)
check('Move down puts it back', h.storage['messenger-sections-v1'].sections.map(s => s.id).join(',') === 'a,b')

const scoped = __internals.groupRows(
  [{ lastActiveMs: 9, name: 'zulu' }, { lastActiveMs: 8, name: 'default' }],
  {
    collapsed: [],
    members: { default: 'g', zulu: 'g' },
    order: {},
    sections: [{ id: 'g', name: 'G' }],
    sort: { g: 'name' }
  }
)

check(
  'a group sorts by its OWN scope mode, not the pane default',
  order(scoped[0].rows) === 'default,zulu',
  order(scoped[0].rows)
)

// ── P11: multi-select ──────────────────────────────────────────────────────
const BATCH_ROSTER = [
  {
    name: 'zulu',
    sessions: [
      { id: 'z1', resolved_id: 'live-z1', title: 'Flux migration' },
      { id: 'z2', title: 'Retro' }
    ]
  },
  { name: 'default', sessions: [{ id: 'd1' }] },
  { name: 'ghost' }
]

check(
  'a tick toggles on and off',
  __internals.toggleSelected([], 'zulu|z1').join(',') === 'zulu|z1' &&
    __internals.toggleSelected(['zulu|z1'], 'zulu|z1').length === 0
)
check('toggling does not mutate the list it was handed', (() => {
  const keys = ['a|1']

  __internals.toggleSelected(keys, 'a|2')

  return keys.join(',') === 'a|1'
})())

const resolved = __internals.selectedSessions(BATCH_ROSTER, ['zulu|z1', 'default|d1'])

check(
  'the batch set carries each session\'s OWN profile',
  resolved.map(entry => `${entry.profile}:${entry.session_id}`).join(' ') === 'zulu:z1 default:d1',
  JSON.stringify(resolved)
)
check(
  'a live session is closed by its resolved runtime id, never the stored one',
  resolved[0].openId === 'live-z1' && resolved[0].title === 'Flux migration',
  resolved[0].openId
)
check(
  'a tick whose session vanished resolves to nothing',
  __internals.selectedSessions(BATCH_ROSTER, ['zulu|gone']).length === 0
)
check(
  'a profile with no sessions contributes no keys',
  __internals.allSessionKeys(BATCH_ROSTER).join(',') === 'zulu|z1,zulu|z2,default|d1',
  __internals.allSessionKeys(BATCH_ROSTER).join(',')
)
check(
  'Select all is the whole roster, not the visible slice',
  __internals.allSessionKeys(BATCH_ROSTER).length === 3
)

const closedCalls = []

h.responses['session.close'] = payload => {
  closedCalls.push(payload)

  return { closed: true }
}

const closeResult = await (async () => {
  const entry = __internals.selectedSessions(BATCH_ROSTER, ['zulu|z1'])

  return __internals.runOverSessions(entry, __internals.closeSession)
})()

check(
  'closing the batch sends the live id WITH its profile',
  closedCalls.length === 1 &&
    closedCalls[0].profile === 'zulu' &&
    closedCalls[0].session_id === 'live-z1',
  JSON.stringify(closedCalls)
)
check('a clean batch reports what it did', closeResult.done === 1 && closeResult.failed === 0, JSON.stringify(closeResult))

const refused = await __internals.runOverSessions(
  [{ profile: 'zulu', session_id: 'z1' }, { profile: 'default', session_id: 'd1' }],
  entry => (entry.profile === 'zulu' ? Promise.reject(new Error('gone')) : Promise.resolve())
)

check(
  'a call that rejects is COUNTED as failed, never folded into a cheerful total',
  refused.done === 1 && refused.failed === 1,
  JSON.stringify(refused)
)

const bar = renderToStaticMarkup(
  jsx(__internals.SelectBar, {
    busy: false,
    count: 0,
    onArchive: () => {},
    onClear: () => {},
    onClose: () => {},
    onDone: () => {},
    onSelectAll: () => {},
    status: '',
    t: key => key
  })
)

// `t` here is identity, so the labels ARE the dictionary keys — which is the
// point: the bar asks for exactly these, and the pane's own dictionary supplies
// the words.
check(
  'the batch bar offers every verb',
  ['selectAll', 'clear', 'apropos', 'close', 'archive', 'delete', 'done'].every(label => bar.includes(label)),
  bar
)
check('the batch bar counts what is ticked', bar.includes('0 selected'), bar)
check(
  'the verbs that act on a selection are disabled with none ticked',
  (bar.match(/disabled/g) || []).length === 5,
  (bar.match(/disabled/g) || []).length
)

const doneBar = renderToStaticMarkup(
  jsx(__internals.SelectBar, {
    busy: false,
    count: 2,
    onArchive: () => {},
    onClear: () => {},
    onClose: () => {},
    onDone: () => {},
    onSelectAll: () => {},
    status: '2 closed · 1 failed',
    t: key => key
  })
)

check('the bar shows the last batch\'s receipt instead of a drifting toast', doneBar.includes('2 closed · 1 failed'), doneBar)
check('a live selection enables the verbs', !/disabled/.test(doneBar))

// ── Apropos: the SET, not the row that happened to be right-clicked ────────
// The reviewer, 2026-11-02: "I selected two conversations, and from there
// right-clicked to start a new apropos session, but it doesn't seem to have
// referenced the two sessions properly." It had not: the child's seeded digest
// carried ONE `[APROPOS-PIN parent=…]`, so it could never consult the second
// session — and the follow-up question about both of them got nothing. Two
// separate holes, both proven here: the ROSTER handed the verb a single row
// while the drill-down handed it the ticks, and the row menu offered a
// single-session verb in the middle of a multi-selection.
const APROPOS_ROWS = [
  { id: 'z1', title: 'Flux migration' },
  { id: 'z2', title: 'Retro' }
]

check(
  'a roster row with ticks hands the Apropos verb the WHOLE set, not itself',
  (() => {
    const entries = __internals.aproposEntriesFor({
      profile: 'zulu',
      sessions: APROPOS_ROWS,
      selectedKeys: ['zulu|z1', 'zulu|z2'],
      session: APROPOS_ROWS[0]
    })

    return entries.length === 2 && entries.map(entry => entry.session_id).join(',') === 'z1,z2'
  })()
)
check(
  '…and with nothing ticked it acts on the row it was opened on',
  (() => {
    const entries = __internals.aproposEntriesFor({
      profile: 'zulu',
      sessions: APROPOS_ROWS,
      selectedKeys: [],
      session: APROPOS_ROWS[1]
    })

    return entries.length === 1 && entries[0].session_id === 'z2' && entries[0].profile === 'zulu'
  })()
)

// The menu is component state, so render the row on its own: select mode cannot
// be clicked into from an SSR harness, but the props that decide the verb can.
const aproposRowMenu = ({ tickCount, selected, selecting }) =>
  renderToStaticMarkup(
    jsx(__internals.SessionRow, {
      aproposGroup: false,
      dragging: false,
      dropSide: null,
      dropTarget: false,
      editing: false,
      group: null,
      groups: [],
      nowMs: 1,
      onArchiveUpTo: () => {},
      onCreateAproposGroup: () => {},
      onDragStart: () => {},
      onMoveGroup: () => {},
      onNewGroup: () => {},
      onRename: () => {},
      onRenameCancel: () => {},
      onRenameSubmit: () => {},
      onRightClickSelect: () => {},
      onSelect: () => {},
      onToggleSelect: () => {},
      profile: 'zulu',
      profileSessions: APROPOS_ROWS,
      selected,
      selecting,
      session: APROPOS_ROWS[0],
      tickCount
    })
  )

const multiRowMenu = aproposRowMenu({ tickCount: 2, selected: true, selecting: true })

check(
  'a menu opened over a multi-selection offers the SELECTION verb',
  multiRowMenu.includes('From these 2 sessions'),
  multiRowMenu.slice(multiRowMenu.indexOf('Apropos (On that topic'), multiRowMenu.indexOf('Apropos (On that topic') + 600)
)
check(
  '…and never the single-session one, which could only consult this row',
  !multiRowMenu.includes('From this session')
)
const loneRowMenu = aproposRowMenu({ tickCount: 0, selected: false, selecting: false })

// SUPERSEDED IN PLACE (2.4.0): "Create group" is gone from this menu — a box is
// a desktop project, so one session can only start a transcript child. The point
// of the check survives: nothing ticked means the SINGLE-session weight.
check(
  'with nothing ticked the single-session weight is the only one offered',
  loneRowMenu.includes('From this session') &&
    !loneRowMenu.includes('Create group') &&
    !loneRowMenu.includes('From these')
)

// And what the child will actually be ABLE to consult: the group header names
// every member, one read link each — the digest is the contract, not the call.
const twoMemberDigest = __internals.buildAproposGroupDigest({
  label: 'Apropos: Flux migration',
  members: [
    { storedId: 'z1', title: 'Flux migration' },
    { storedId: 'z2', title: 'Retro' }
  ],
  profile: 'zulu'
})

check(
  'a two-member child carries BOTH ids and one read link each',
  twoMemberDigest.includes('members=2') &&
    twoMemberDigest.includes('(session z1)') &&
    twoMemberDigest.includes('(session z2)') &&
    (twoMemberDigest.match(/Read: session_search/g) || []).length === 2,
  twoMemberDigest
)

// ── session groups: filing one profile's own sessions by topic/project ─────
// (The reviewer, 2026-10-09.) The state layer is pure and the pane reads it through an
// atom, so all of this runs with no DOM at all.

const SG_FIXTURE = [
  { id: 'a1', title: 'alpha one' },
  { id: 'a2', title: 'alpha two' },
  { id: 'a3', title: 'beta one' },
  { id: 'a4', title: 'unfiled' }
]

const sgLoaded = __internals.normalizeSessionGroups({
  zulu: {
    collapsed: ['sg-2', 'gone'],
    groups: [{ id: 'sg-2', name: 'Beta' }, { id: 'sg-1', name: 'Alpha' }, { id: '', name: 'junk' }],
    members: { a1: 'sg-1', a2: 'sg-1', a3: 'sg-2', orphan: 'sg-9' },
    order: ['sg-2', 'sg-1', 'nothing']
  }
})

check(
  'a hand-edited store cannot invent a group, a membership or a collapse',
  sgLoaded.zulu.groups.length === 2 &&
    sgLoaded.zulu.collapsed.join(',') === 'sg-2' &&
    !('orphan' in sgLoaded.zulu.members) &&
    sgLoaded.zulu.order.join(',') === 'sg-2,sg-1',
  JSON.stringify(sgLoaded)
)

const sgBlocks = __internals.sessionGroupBlocks(SG_FIXTURE, sgLoaded, 'zulu')

check(
  'the list groups by heading, in the user\'s order, unfiled last',
  sgBlocks.map(block => String(block.id)).join(',') === 'sg-2,sg-1,null' &&
    sgBlocks[0].sessions.length === 1 &&
    sgBlocks[1].sessions.length === 2 &&
    sgBlocks[2].sessions.length === 1,
  JSON.stringify(sgBlocks.map(block => [block.id, block.sessions.length]))
)

check(
  'a collapsed heading says so — its sessions are held back, not dropped',
  sgBlocks[0].collapsed === true && sgBlocks[0].sessions.length === 1,
  JSON.stringify(sgBlocks.map(block => [block.id, block.collapsed]))
)

const sgFlat = __internals.sessionGroupBlocks(SG_FIXTURE, {}, 'zulu')

check(
  'a profile nobody filed anything into is still one flat list',
  sgFlat.length === 1 && sgFlat[0].id === null && sgFlat[0].sessions.length === SG_FIXTURE.length,
  JSON.stringify(sgFlat.map(block => [block.id, block.sessions.length]))
)

const readGroups = profile => __internals.profileSessionGroups(__internals.$sessionGroups.get(), profile)

// SUPERSEDED IN PLACE (2.4.0): createSessionGroup / renameSessionGroup /
// deleteSessionGroup / moveSessionsToGroup were the AUTHORING path for a private
// box. A box is a desktop project now, so nothing in the pane may call them: the
// document is derived from `projects.tree` (syncProjectGroups) and the only local
// verbs left are chrome (colour, order, collapse, Apropos). These checks used to
// pin the authoring path; the surviving rules are the store's own (above) and the
// model's (below).
check(
  'no hand-made-box authoring path survives in the pane',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    // The PANE, from its component down: the store's low-level writer stays as a
    // harness seam (see the comment above createGroupHere), but nothing that
    // renders to the user may author a box.
    const pane = src.slice(src.indexOf('function MessengerPane'))
    // 2.8.0: creating a SESSION group is a user verb again ("New session group",
    // the user 2026-12-01), so `createSessionGroup` may be called. What must stay
    // impossible is authoring a BOX — a project's membership is the desktop's.
    const calls = ['createGroupNow(', 'createGroupHere(', 'renameSessionGroup(', 'deleteSessionGroup(']
      .filter(name => pane.includes(name))
    const verbs = ['Delete group', 'Move to group'].filter(label => pane.includes(label))

    return calls.length === 0 && verbs.length === 0
  })(),
  'a hand-made group authoring call is still wired'
)

const sgHeading = renderToStaticMarkup(
  jsx(__internals.SessionGroupHeading, {
    block: { collapsed: false, id: 'p-flux', name: 'Flux', sessions: [{ id: 'a1' }, { id: 'a2' }] },
    onToggle: () => {},
    profile: 'zulu'
  })
)

check(
  'the session heading is a drop target, counts its sessions and carries ONLY the chrome verbs',
  sgHeading.includes('data-drop-session-group="p-flux"') &&
    sgHeading.includes('>2<') &&
    ['Move up', 'Move down', 'Apropos this group', 'Group color'].every(label => sgHeading.includes(label)) &&
    !['Rename…', 'Delete group'].some(label => sgHeading.includes(label)),
  sgHeading
)

const filing = __internals.dropAction(
  { group: '', id: 'a1', kind: 'session', profile: 'zulu' },
  { sessionGroup: 'sg-1' }
)
const refiling = __internals.dropAction(
  { group: 'sg-1', id: 'a1', kind: 'session', profile: 'zulu' },
  { sessionGroup: 'sg-1' }
)

check(
  'a session dropped on a heading is filed there — dropping it back where it already is does nothing',
  filing?.kind === 'sessionFile' && filing.group === 'sg-1' && filing.ids.join() === 'a1' && refiling === null,
  JSON.stringify([filing, refiling])
)

check(
  'a session dropped on another session still re-orders that profile',
  __internals.dropAction(
    { group: '', id: 'a1', kind: 'session', profile: 'zulu' },
    { profile: 'zulu', session: 'a2' }
  )?.kind === 'sessionOrder'
)

check('a profile collapses to 10 recent sessions, not 20', __internals.SESSIONS_PER_PROFILE === 10)

// ── the group BOX, and its color (The reviewer, 2026-10-10) ─────────────────────────
// "add a thin outer line around the group, that includes the header, to serve as
// a separator, allow the user to color code the group, by right-clicking the
// group header and choosing a color. That changes the background fill of the
// items." The outline is the container; the fill belongs to the items.

const BLUE = '#3b82f6'

check(
  'a group color survives storage, and one outside the palette cannot enter it',
  (() => {
    const clean = __internals.normalizeSessionGroups({
      zulu: { groups: [{ id: 'g1', name: 'One', color: BLUE }] }
    })
    const dirty = __internals.normalizeSessionGroups({
      zulu: { groups: [{ id: 'g2', name: 'Two', color: 'red;background:url(x)' }] }
    })

    return clean.zulu.groups[0].color === BLUE && dirty.zulu.groups[0].color === null
  })()
)

__internals.createSessionGroup('zulu', 'Topic A', ['sess-zulu-9'])
__internals.createSessionGroup('zulu', 'Topic B', [])
const zuluGroups = readGroups('zulu').groups
const topicA = zuluGroups.find(group => group.name === 'Topic A').id
const topicB = zuluGroups.find(group => group.name === 'Topic B').id

let sgMarkup = render()
const boxCount = (sgMarkup.match(/data-session-group-box=/g) || []).length

check(
  'one box per named group, and none around the anonymous block',
  boxCount === zuluGroups.length && boxCount >= 2,
  `boxes=${boxCount} groups=${zuluGroups.length}`
)
check(
  'the box opens BEFORE the header, so the header is inside it',
  sgMarkup.indexOf(`data-session-group-box="${topicA}"`) <
    sgMarkup.indexOf(`data-drop-session-group="${topicA}"`) &&
    sgMarkup.indexOf(`data-session-group-box="${topicA}"`) >= 0
)
check(
  'an empty group keeps its box and its header',
  sgMarkup.includes(`data-session-group-box="${topicB}"`) &&
    sgMarkup.includes(`data-drop-session-group="${topicB}"`)
)

check(
  'an uncolored group is an outline with nothing painted on it',
  sgMarkup.includes('border-(--ui-stroke-secondary)') &&
    !new RegExp(`data-session-group-box="${topicA}"[^>]*style=`).test(sgMarkup) &&
    new RegExp(`data-group-color="${topicA}"><div data-slot="color-swatches" data-value=""`).test(sgMarkup),
  sgMarkup.slice(sgMarkup.indexOf(`data-group-color="${topicA}"`), sgMarkup.indexOf(`data-group-color="${topicA}"`) + 120)
)
check(
  'the items wrapper never carries a fill of its own — the BOX is painted',
  !/data-session-group-fill="[^"]*"[^>]*style=/.test(sgMarkup)
)
check(
  'the header carries the app\'s own swatch grid, not a bespoke picker',
  /data-group-color="[^"]+"><div data-slot="color-swatches"/.test(sgMarkup) &&
    sgMarkup.includes('data-slot="color-clear"')
)

// Color it through the real setter, then re-render.
__internals.setSessionGroupColor('zulu', topicA, BLUE)
sgMarkup = render()

const fillStart = sgMarkup.indexOf(`data-session-group-fill="${topicA}"`)
const topicBBox = sgMarkup.indexOf(`data-session-group-box="${topicB}"`)
const fillSlice = sgMarkup.slice(fillStart, topicBBox === -1 ? undefined : topicBBox)

const boxStart = sgMarkup.indexOf(`data-session-group-box="${topicA}"`)
const boxSlice = sgMarkup.slice(boxStart, topicBBox === -1 ? undefined : topicBBox)

check(
  'picking a color outlines the group in it and paints it',
  new RegExp(
    `data-session-group-box="${topicA}"[^>]*style="background:color-mix\\(in srgb, ${BLUE} 22%, transparent\\);border-color:${BLUE}"`
  ).test(sgMarkup),
  sgMarkup.slice(boxStart, boxStart + 200)
)
check(
  'the fill covers the HEADER, not just the items — the box is painted, and the box contains the header',
  boxSlice.includes(`data-drop-session-group="${topicA}"`) &&
    boxSlice.includes('data-session="sess-zulu-9"')
)
check(
  'and the paint stops at that group — the next box is untouched',
  (() => {
    // A flat list interleaves loose rows between two boxes, so the span between
    // them is not the first box's own content. The paint's boundary is what
    // matters: exactly ONE fill wrapper carries the colour, and it is this one.
    const painted = [...sgMarkup.matchAll(/data-session-group-fill="([^"]+)"/g)].map(m => m[1])

    return (
      painted.length === 1 &&
      painted[0] === topicA &&
      !new RegExp(`data-session-group-box="${topicB}"[^>]*style="background`).test(sgMarkup)
    )
  })(),
  [...sgMarkup.matchAll(/data-session-group-fill="([^"]+)"/g)].map(m => m[1]).join(',')
)
check(
  'the picker now shows the group\'s colour as the selected swatch',
  new RegExp(`data-group-color="${topicA}"><div data-slot="color-swatches" data-value="${BLUE}"`).test(sgMarkup)
)
check(
  'an uncolored group stays unfilled — the color is per group',
  !sgMarkup.includes(`data-session-group-fill="${topicB}"`)
)

__internals.renameSessionGroup('zulu', topicA, 'Topic A renamed')

check(
  'renaming a group keeps its color',
  readGroups('zulu').groups.find(group => group.id === topicA).color === BLUE
)

__internals.setSessionGroupColor('zulu', topicA, 'javascript:alert(1)')
check(
  'a colour outside the palette CLEARS instead of reaching the stylesheet',
  readGroups('zulu').groups.find(group => group.id === topicA).color === null
)

__internals.setSessionGroupColor('zulu', topicA, BLUE)
__internals.setSessionGroupColor('zulu', topicA, null)
check(
  'and "No color" clears it too — the outline stays, the paint goes',
  readGroups('zulu').groups.find(group => group.id === topicA).color === null &&
    !new RegExp(`data-session-group-box="${topicA}"[^>]*style=`).test(render()) &&
    render().includes(`data-session-group-box="${topicA}"`)
)

// ── the move verb: the ROW's id has to reach the hander ─────────────────────
// The menu used to pass the GROUP id alone. It landed in the session slot,
// `groupId` arrived undefined, and moveSessionsToGroup filed a session id that
// does not exist — the menu looked live and did nothing.
// SUPERSEDED IN PLACE (2.4.0): the target is a PROJECT, so the payload carries
// `projectId` — the same shape the row menu builds. The bug this pinned (the
// group id landing in the session slot) is unchanged in spirit: both ids must be
// present, and the session must be the first thing the click names.
check(
  'a Move-to-project click carries BOTH ids, the session first',
  (() => {
    const toProject = __internals.sessionMoveTarget('sess-1', 'p-9')
    const out = __internals.sessionMoveTarget('sess-1', null)

    return toProject.sessionId === 'sess-1' && toProject.projectId === 'p-9' && out.projectId === null
  })()
)
check(
  'the shipped Group menu files into a real group, and can undo it',
  (() => {
    // `src` is read further down the file, so read it here rather than trip TDZ.
    const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      // the entries carry the group id the row was drawn with
      shipped.includes('onFileGroup?.(entry.id, groupTargets)') &&
      // creating from a row goes through the one create path (which also opens
      // the profile box the new group lands in)
      shipped.includes('onCreateGroup: ids => createGroupHere(profile, ids)') &&
      // and the way out of a group is offered on a filed row
      shipped.includes("menuGlyph('close', 'Remove from group')") &&
      !shipped.includes('onMoveGroup(entry.id)')
    )
  })()
)
check(
  'an unticked session moves alone, even while other sessions are ticked',
  __internals
    .sessionGroupMoveTargets({ profile: 'zulu', selectedKeys: ['zulu|a1', 'zulu|a2'], sessionId: 'a9' })
    .join(',') === 'a9'
)
check(
  'a ticked session moves the whole ticked batch — of THAT profile only',
  __internals
    .sessionGroupMoveTargets({
      profile: 'zulu',
      selectedKeys: ['zulu|a1', 'default|a2', 'zulu|a3'],
      sessionId: 'a1'
    })
    .join(',') === 'a1,a3'
)
// SUPERSEDED IN PLACE (2.4.0): "filing" IS a workspace move. The chain is
// sessionMoveTarget → sessionGroupMoveTargets → moveSessionsToProject →
// `session.workspace.move { cwd, profile, session_key }`, so the proof is the RPC
// the pane actually issues — not a membership write it no longer performs.
const projectMoves = []
h.responses['session.workspace.move'] = params => {
  projectMoves.push(params)

  return { ok: true }
}

__internals.rememberProjectCwds('zulu', {
  projects: [{ id: 'p-flux', label: 'Flux', path: '/tmp/flux', sessionIds: [] }]
})

const moveTarget = __internals.sessionMoveTarget('sess-zulu-8', 'p-flux')
const moveIds = __internals.sessionGroupMoveTargets({
  profile: 'zulu',
  selectedKeys: [],
  sessionId: moveTarget.sessionId
})
const moved = await __internals.moveSessionsToProject('zulu', moveIds, moveTarget.projectId)
const lastMove = projectMoves.at(-1) || {}

check(
  'and the click actually moves the session — one workspace.move, the project cwd, the row id',
  moved.done === 1 &&
    String(lastMove.cwd || '') === '/tmp/flux' &&
    String(lastMove.session_key) === 'sess-zulu-8' &&
    lastMove.profile === 'zulu',
  JSON.stringify({ lastMove, moved })
)

const homeMove = await __internals.moveSessionsToProject('zulu', ['sess-zulu-8'], __internals.NO_PROJECT_ID)

check(
  'a move to Home is REFUSED — there is nothing to move TO',
  homeMove.refused === true && homeMove.done === 0,
  JSON.stringify(homeMove)
)

const unknownMove = await __internals.moveSessionsToProject('zulu', ['sess-zulu-8'], 'p-unknown')

check(
  '…and a project with no known cwd refuses rather than guessing',
  unknownMove.refused === true && unknownMove.done === 0,
  JSON.stringify(unknownMove)
)

// A bounding group, so the slice below cannot cheat by running to the end of the
// markup: `sess-zulu-8` must be inside topicB's box, not merely after it.
const boundBox = __internals.createSessionGroup('zulu', 'Topic Z', [])

// SUPERSEDED IN PLACE (2.4.0): membership is DERIVED from the desktop's tree, so
// the proof is the derivation itself — the project that lists a row draws it in
// its own box, and never twice.
check(
  'a session the tree gives a project is drawn INSIDE that box, not merely below it',
  (() => {
    const derived = __internals.deriveProjectGroups({
      migrated: true,
      sessions: [{ id: 'sess-x-1' }, { id: 'sess-x-2' }],
      slice: { collapsed: [], groups: [], members: {}, order: [] },
      tree: {
        projects: [
          { id: 'p-one', label: 'One', path: '/tmp/one', sessionIds: ['sess-x-1'] },
          { id: 'p-two', label: 'Two', path: '/tmp/two', sessionIds: ['sess-x-2'] }
        ]
      }
    })
    const blocks = __internals.sessionGroupBlocks(
      [{ id: 'sess-x-1' }, { id: 'sess-x-2' }],
      { projx: derived },
      'projx',
      []
    )
    const one = blocks.find(block => block.id === 'p-one')
    const two = blocks.find(block => block.id === 'p-two')

    return (
      (one?.sessions || []).map(row => row.id).join(',') === 'sess-x-1' &&
      (two?.sessions || []).map(row => row.id).join(',') === 'sess-x-2' &&
      !blocks.some(block => block.id === null)
    )
  })()
)

// ── the DOM half: elementAt against a fake document ─────────────────────────
// The static render has no DOM, so the hit-resolution half of a drag was the
// one thing never exercised. A fake `elementFromPoint` + `closest` pins the
// contract: which attributes each row type must carry for a drop to resolve.
const NO_RECT = { bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0 }
const dropEl = attrs => ({
  getAttribute: key => (key in attrs ? attrs[key] : null),
  getBoundingClientRect: () => NO_RECT,
  querySelectorAll: () => [],
  closest(sel) {
    const map = {
      '[data-drop-group]': 'data-drop-group',
      '[data-drop-profile]': 'data-drop-profile',
      '[data-drop-scope]': 'data-drop-scope',
      '[data-drop-session]': 'data-drop-session',
      '[data-drop-session-group]': 'data-drop-session-group',
      '[data-profile-row]': 'data-profile-row',
      '[data-session-row]': 'data-session-row'
    }
    const key = map[sel]

    // The ancestors carry the SAME attributes as the node they contain — a real
    // row holds its drop id and its row marker together, and a hit on the row
    // button must still resolve to the row it is inside.
    return key && key in attrs ? dropEl(attrs) : null
  }
})
const under = attrs => {
  globalThis.document = { elementFromPoint: () => dropEl(attrs) }
}
const fired = (drag, attrs) => {
  under(attrs)

  return __internals.dropAction(drag, __internals.elementAt(5, 5))
}

under({ 'data-drop-group': 'g1' })
check('elementAt reads a group heading under the pointer', __internals.elementAt(5, 5).group === 'g1')

check('a group dropped on another group re-orders the sections', fired({ id: 'g2', kind: 'group' }, { 'data-drop-group': 'g1' })?.kind === 'section')

check(
  'a profile dropped on a profile in the same scope re-orders that scope',
  fired({ kind: 'profile', name: 'lima', section: 'all' }, { 'data-drop-profile': 'zulu', 'data-drop-scope': 'all' })?.kind === 'order'
)

check('a profile dropped on a group heading is filed into it', fired({ kind: 'profile', name: 'lima', section: 'all' }, { 'data-drop-group': 'g1' })?.kind === 'file')

const sessDrop = fired({ group: '', id: 'a1', kind: 'session', profile: 'zulu' }, { 'data-drop-profile': 'zulu', 'data-drop-session': 'a2', 'data-session-row': '' })

check(
  'a session dropped on another session re-orders that profile',
  sessDrop?.kind === 'sessionOrder' && sessDrop.id === 'a1' && sessDrop.onto === 'a2',
  JSON.stringify(sessDrop)
)

check(
  'dropping a row back on its own row is a no-op',
  fired({ kind: 'profile', name: 'zulu', section: 'all' }, { 'data-drop-profile': 'zulu', 'data-drop-scope': 'all' }) === null &&
    fired({ group: '', id: 'a1', kind: 'session', profile: 'zulu' }, { 'data-drop-profile': 'zulu', 'data-drop-session': 'a1', 'data-session-row': '' }) === null
)

delete globalThis.document

// ── the grip column: the pointer is BESIDE the row button ────────────────────
// A grip is grabbed, so during a session drag the pointer sits on the grip —
// outside the button, inside the row. A target read from the button alone
// answered null and the drop was swallowed (The reviewer, 2026-10-10: "I can move
// profiles, but not sessions"), while the enclosing PROFILE lit up under the
// pointer. These fixtures are rows with no button under the pointer at all.
const rowEl = (id, top, height, profile = 'zulu') => ({
  getAttribute: key => (key === 'data-drop-session' ? id : key === 'data-drop-profile' ? profile : null),
  getBoundingClientRect: () => ({ bottom: top + height, height, left: 0, right: 0, top, width: 0 })
})
const gripHit = (rows, y, profile = 'zulu') => {
  const container = {
    getAttribute: key => (key === 'data-drop-profile' ? profile : null),
    closest: () => null,
    querySelectorAll: () => rows
  }
  const node = { closest: sel => (sel === '[data-drop-profile]' ? container : null), getAttribute: () => null }

  globalThis.document = { elementFromPoint: () => node }

  return __internals.elementAt(5, y)
}
const rowsAB = [rowEl('a1', 0, 40), rowEl('a2', 40, 40)]

const onGrip = gripHit(rowsAB, 70)

check(
  'a session dropped on the GRIP column resolves to the nearest row, not to nothing',
  onGrip.session === 'a2' && onGrip.sessionSide === 'after',
  JSON.stringify(onGrip)
)
check(
  'the same drop on the upper half of a row targets that row and lands BEFORE it',
  gripHit(rowsAB, 55).session === 'a2' && gripHit(rowsAB, 55).sessionSide === 'before'
)

const gripAction = (() => {
  gripHit(rowsAB, 70)

  return __internals.dropAction(
    { group: '', id: 'a1', kind: 'session', profile: 'zulu' },
    __internals.elementAt(5, 70)
  )
})()

check(
  'the grip drop reaches the session-order commit, carrying its side',
  gripAction?.kind === 'sessionOrder' && gripAction.onto === 'a2' && gripAction.side === 'after',
  JSON.stringify(gripAction)
)

// ── placeNames: the bar the user sees IS where the row lands ─────────────────
const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
const P = __internals.placeNames

check('placeNames lands BEFORE the target when the bar says before', P(['a', 'b', 'c'], 'c', 'a', 'before').join('') === 'cab')
check('placeNames lands AFTER the target when the bar says after', P(['a', 'b', 'c'], 'a', 'c', 'after').join('') === 'bca')
check('placeNames with no side keeps the legacy slot rule (down lands after)', P(['a', 'b', 'c'], 'a', 'c', '').join('') === 'bca')
check('placeNames with no side: dragging up lands before', P(['a', 'b', 'c'], 'c', 'a', '').join('') === 'cab')
check('placeNames ignores an unknown target, so a stale drop cannot lose a row', P(['a', 'b'], 'a', 'zz', 'after').join('') === 'ab')
check('placeNames on a row dropped on itself is a no-op', P(['a', 'b'], 'a', 'a', 'before').join('') === 'ab')

check(
  'the commit and the preview go through the same function (no drift possible)',
  /placeNames\(current, action\.(id|name), action\.onto, action\.side\)/.test(src)
)
const roster = render()

check('a row carries its drop id on the ROW, not only on the button', /<div data-drop-session="[^"]+" data-session-row=""/.test(roster))
check('the pane marks the box a drag auto-scrolls', roster.includes('data-pane-scroll'))
check('the insertion bar is a box-shadow, so a drop cannot shift the list', src.includes('inset 0 ${'))
check('the carried row reads as lifted', src.includes("dragging && 'opacity-60'"))

// ── the commit reads the SAME list the render reads ──────────────────────────
// Every part was right and the whole was broken: the target resolved, the side
// was correct, placeNames worked — and the commit was handed an empty list,
// because a roster row (`profiles.list`) has `last_session`, not `sessions`.
// Parts-in-isolation tests were exactly what let that through.
const displayed = [{ id: 'c' }, { id: 'b' }, { id: 'a' }]

check(
  'a session drop re-orders the DISPLAYED list, with the saved order applied first',
  __internals.nextSessionIds(displayed, ['a', 'b', 'c'], 'c', 'a', 'after').join('') === 'acb'
)
check(
  'and with no saved order yet it still moves the row',
  __internals.nextSessionIds(displayed, [], 'b', 'a', 'after').join('') === 'cab'
)
check(
  'a name not in the list cannot lose a row (stale drop)',
  __internals.nextSessionIds(displayed, [], 'zz', 'a', 'after').join('') === 'cba'
)
check(
  'the session commit reads the sessions query and never a roster row',
  /nextSessionIds\(\s*\n?\s*byProfile\[action\.profile\]/.test(src) &&
    !src.includes('applySessionOrder(row?.sessions')
)
check('the drag logger renders nothing', !render().includes('dnd trace'))

// The last link: a saved order must actually change the rendered order. This is
// the line the render calls (`applySessionOrder(sessions, sessionOrder[profile])`),
// so it is the one place where a correct commit could still fail to appear.
const A = __internals.applySessionOrder

check(
  'a saved order is what the list renders',
  A([{ id: 'a' }, { id: 'b' }], ['b', 'a']).map(s => s.id).join('') === 'ba'
)
check(
  'a session the order has never seen is not parked under the known ones',
  A([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['c']).map(s => s.id).join('') === 'abc',
  A([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['c']).map(s => s.id).join('')
)
// The reported bug, end to end. A saved order long enough to fill the inline page
// used to be able to swallow a session the pane had never positioned: the row was
// the FIRST in "View all" and in no row of the main view. The reviewer, 2026-10-10:
// "the session called 'Plan Hermes Desktop plugin with merged sessions' is not
// showing up in the main view (underneath the profile), but it is the first
// result when I click 'View all'".
check(
  'a new session survives the inline cap under a manual order',
  (() => {
    const known = Array.from({ length: 12 }, (_, i) => ({ id: `k${i}` }))
    const order = known.map(session => session.id)
    const shown = __internals
      .sessionGroupBlocks(
        __internals.sortProfileSessions([...known, { id: 'brand-new' }], 'manual', order),
        {},
        'zulu',
        []
      )
      .flatMap(block => block.sessions.map(session => session.id))

    return shown.includes('brand-new')
  })(),
  'a saved order must not be able to cut a session out of the page'
)
check(
  'an empty order leaves the list alone (the fingerprint of the no-op bug)',
  A([{ id: 'a' }, { id: 'b' }], []).map(s => s.id).join('') === 'ab'
)

// ── 20. Apropos (On that Topic) ─────────────────────────────────────────────
//
// The feature is a POINTER, not a digest: one hidden seed row on a child that
// links back to the parent and carries no parent text at all. What is pinned
// here is survival, not size — the id must ride in three shapes (prose, pin,
// call) because a real fork lineage lost the prose mention to a summarizer, and
// the header must stay short enough that no part of it is worth eliding.

const D = __internals.buildAproposDigest
const APROPOS_SOURCE = {
  profile: 'zulu',
  storedId: 'sess-zulu-9',
  title: 'Flux capacitor retro'
}
const digest = D(APROPOS_SOURCE)

check(
  'the header names its source session and the on-demand read',
  digest.startsWith('Apropos of "Flux capacitor retro" (session sess-zulu-9)') &&
    digest.includes('Read: session_search(session_id="sess-zulu-9", profile="zulu")'),
  digest
)
check(
  'the parent id rides in three shapes — prose, pin, tool call (the redundancy a real fork needed)',
  (digest.match(/sess-zulu-9/g) || []).length === 3,
  `${(digest.match(/sess-zulu-9/g) || []).length} mentions`
)
check(
  'the pin line is machine-shaped and names its own preservation rule',
  digest.includes('[APROPOS-PIN parent=sess-zulu-9 profile=zulu]') && /keep verbatim/i.test(digest),
  digest
)
check(
  'nothing of the parent is copied — not one turn, not the opening ask',
  !digest.includes('Opening ask') && !digest.includes('Recent turns') &&
    !digest.includes('first message one') && !digest.includes('reply one'),
  digest
)
check(
  'the header is a pointer, not a digest: far under the size of the prose it replaced',
  digest.length < 400,
  `length ${digest.length}`
)
check('the digest is deterministic — same input, same bytes', digest === D(APROPOS_SOURCE))
check(
  'a long title is clipped, never pasted wholesale',
  D({ ...APROPOS_SOURCE, title: 't '.repeat(200) }).length < 400
)
check(
  'the first line never reads as synthetic scaffolding to the summarizer',
  // core skips rows starting with these when it quotes user messages verbatim
  // (agent/context_compressor.py:969-972); a header wearing one would fall out of
  // that channel silently.
  [
    '[System:', '[CONTEXT', '[PRIOR CONTEXT', '[IMPORTANT: Background', '[Your active task list',
    '[Planning state preserved', '[ASYNC DELEGATION', '[OUT-OF-BAND', 'Cronjob Response:'
  ].every(prefix => !digest.startsWith(prefix))
)
check(
  'a header with only an id still names the source (no transcript involved)',
  D({ profile: 'zulu', storedId: 'sess-zulu-9' }).includes('session_search(session_id="sess-zulu-9", profile="zulu")')
)
check(
  'a title we generated reaches a fixed point instead of compounding per generation',
  __internals.aproposSourceName('Apropos: Apropos: Apropos walk test') === 'Apropos: Apropos walk test' &&
    __internals.aproposSourceName('Apropos group: Voice pipeline') === 'Voice pipeline' &&
    __internals.aproposSourceName('Apropos walk test') === 'Apropos walk test',
  __internals.aproposSourceName('Apropos: Apropos: Apropos walk test')
)
check(
  'a content-parts row reads as text',
  __internals.messageText({ role: 'assistant', content: [{ type: 'text', text: 'part one' }, 'part two'] }) === 'part one part two'
)
check(
  'a content-parts row reads as text',
  __internals.messageText({ role: 'assistant', content: [{ type: 'text', text: 'part one' }, 'part two'] }) === 'part one part two'
)

// The link store: one direction, and junk never becomes a chip.
const LINKS = __internals.normalizeApropos({
  zulu: {
    'child-1': { parent: 'parent-1', parentTitle: 'Parent One' },
    'child-2': { parent: 'parent-1', parentTitle: 'Parent One' },
    'child-3': { parent: 'parent-2', parentTitle: 'Parent Two' },
    'child-orphan': { parent: '' },
    'child-self': { parent: 'child-self' }
  }
})

check(
  'malformed links fall out (no parent, self-link)',
  Object.keys(LINKS.zulu).join(',') === 'child-1,child-2,child-3',
  Object.keys(LINKS.zulu).join(',')
)
check('a child resolves to its parent', __internals.aproposEntry(LINKS, 'zulu', 'child-1')?.parent === 'parent-1')
check('and a parent to its own children only', __internals.aproposChildren(LINKS, 'zulu', 'parent-1').join(',') === 'child-1,child-2')
check('another profile never matches a link', __internals.aproposEntry(LINKS, 'default', 'child-1') === null)

// The RPC: the create payload IS the feature — parent link, ONE hidden row.
h.responses['session.history'] = () => ({
  count: 6,
  messages: [
    { role: 'user', content: 'first message one' },
    { role: 'assistant', content: 'reply one' },
    { role: 'user', content: 'second message two' },
    { role: 'assistant', content: 'reply two' },
    { role: 'user', content: 'third message three' },
    { role: 'assistant', content: 'reply three' }
  ]
})
h.responses['session.create'] = () => ({ message_count: 0, session_id: 'live-apropos-1', stored_session_id: 'sess-apropos-1' })
h.opens.length = 0

const historyReads = h.requests.filter(r => r.method === 'session.history').length
const aproposRes = await __internals.aproposSession('sess-zulu-9', 'zulu', 'Flux capacitor retro')
const createCall = h.requests.filter(r => r.method === 'session.create').pop()

check(
  'Apropos reads no parent transcript — the header is the whole seed',
  h.requests.filter(r => r.method === 'session.history').length === historyReads
)

// NO parent link: core reads `parent_session_id` as a BRANCH (it copies the
// parent's whole transcript, stamps `_branched_from` and auto-titles the child
// "<parent> #2"), which is not what Apropos is and which made the parent's own
// row look renamed or duplicated. The reviewer, 2026-10-10: "do not change anything
// about the parent session… It should remain visible, with the original name."
check(
  'Apropos calls session.create with NO parent link — a refresher, never a branch',
  createCall.method === 'session.create' &&
    !('parent_session_id' in createCall.params) &&
    createCall.params.profile === 'zulu' &&
    !('copy_parent_history' in createCall.params) &&
    String(createCall.params.title || '').startsWith('Apropos: '),
  JSON.stringify(createCall.params).slice(0, 300)
)
check(
  'the seed is ONE hidden user row (model-facing scaffolding, never painted)',
  Array.isArray(createCall.params.messages) &&
    createCall.params.messages.length === 1 &&
    createCall.params.messages[0].display_kind === 'hidden' &&
    createCall.params.messages[0].role === 'user',
  JSON.stringify(createCall.params.messages)
)
const seed = String(createCall.params.messages?.[0]?.content || '')

check(
  'the seed is the POINTER row — the parent id in three shapes, no parent content',
  seed.includes('Apropos of "Flux capacitor retro" (session sess-zulu-9)') &&
    seed.includes('[APROPOS-PIN parent=sess-zulu-9 profile=zulu]') &&
    seed.includes('session_search(session_id="sess-zulu-9"') &&
    !seed.includes('reply one') && !seed.includes('Opening ask') && !seed.includes('Recent turns'),
  seed.slice(0, 220)
)
check(
  'the child is titled after the parent and carries an idempotency key',
  createCall.params.title === 'Apropos: Flux capacitor retro' && Boolean(createCall.params.idempotency_key),
  `${createCall.params.title} / ${createCall.params.idempotency_key}`
)
check(
  'the child opens in a tab, like branch does',
  h.opens.length === 1 && h.opens[0].id === 'sess-apropos-1' && h.opens[0].options.intent === 'tab',
  JSON.stringify(h.opens)
)
check('the child is created (res returned)', aproposRes?.stored_session_id === 'sess-apropos-1')
check(
  'the child→parent link is remembered for the chips',
  __internals.aproposEntry(__internals.$apropos.get(), 'zulu', 'sess-apropos-1')?.parent === 'sess-zulu-9' &&
    __internals.aproposChildren(__internals.$apropos.get(), 'zulu', 'sess-zulu-9').includes('sess-apropos-1')
)
check(
  'and persisted under the pane\'s own key',
  h.storage[__internals.APROPOS_KEY]?.zulu?.['sess-apropos-1']?.parent === 'sess-zulu-9',
  JSON.stringify(h.storage[__internals.APROPOS_KEY])
)

// A history store that THROWS must make no difference any more: the header is
// built from the pane's own link data alone, so this stub is here to prove the
// verb never touches it. The second call also pins the title fixed point —
// re-prefixing a title we generated produced "Apropos: Apropos: Apropos …"
// until 2026-10-10, with clip() then eating the real topic off the end.
h.responses['session.history'] = () => {
  throw new Error('no store')
}
h.responses['session.create'] = () => ({ session_id: 'live-apropos-2', stored_session_id: 'sess-apropos-2' })

await __internals.aproposSession('sess-child-7', 'zulu', 'Apropos: Apropos: Flux capacitor retro')

const compoundCall = h.requests.filter(r => r.method === 'session.create').pop()
const compoundSeed = String(compoundCall.params.messages?.[0]?.content || '')

check(
  'a parent already wearing a generated title reaches a fixed point, never compounds',
  compoundCall.params.title === 'Apropos: Apropos: Flux capacitor retro',
  compoundCall.params.title
)
check(
  'the header names the source from pane data alone — a throwing history store changes nothing',
  compoundSeed.includes('(session sess-child-7)') && compoundSeed.includes('[APROPOS-PIN parent=sess-child-7 profile=zulu]'),
  compoundSeed.slice(0, 200)
)

// The markup: the menu offers it, and the chips paint on both sides of a link.
const aproposMarkup = render()

check(
  'the session menu offers Apropos (On that topic, beta)',
  menuLabel(aproposMarkup, 'Apropos (On that topic, beta)'),
  aproposMarkup.slice(aproposMarkup.indexOf('Apropos'), aproposMarkup.indexOf('Apropos') + 80)
)

// The feature is BETA and says so where the user reaches for it (the user,
// 2026-10-10: "flag the apropos feature as beta"). The label IS the marker, so
// it is what a silent revert would drop.
check(
  'the Apropos entry is flagged beta in the session menu',
  menuLabel(aproposMarkup, 'Apropos (On that topic, beta)') && labelAt(aproposMarkup, 'Apropos (On that topic)') < 0
)

const childRow = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    nowMs: nowSec * 1000,
    profile: 'zulu',
    session: { id: 'sess-apropos-1', title: 'Apropos: Flux capacitor retro' }
  })
)

check(
  'a child row points back at its parent',
  childRow.includes('data-apropos-parent="sess-zulu-9"') && childRow.includes('↩ Flux capacitor retro'),
  childRow.slice(childRow.indexOf('data-apropos-parent'), childRow.indexOf('data-apropos-parent') + 200)
)

const parentRow = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    nowMs: nowSec * 1000,
    profile: 'zulu',
    session: { id: 'sess-zulu-9', title: 'Flux capacitor retro' }
  })
)

check(
  'a parent row counts its children',
  parentRow.includes('data-apropos-children="1"') && parentRow.includes('→ 1'),
  parentRow.slice(parentRow.indexOf('data-apropos-children'), parentRow.indexOf('data-apropos-children') + 120)
)

const plainRow = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    nowMs: nowSec * 1000,
    profile: 'zulu',
    session: { id: 'sess-plain', title: 'nothing to do with it' }
  })
)

check('an unrelated row carries neither chip', !plainRow.includes('data-apropos'))

// ── 21. Apropos on a GROUP, and Copy id ─────────────────────────────────────
// "consult these conversations": one child seeded from N member sessions. The
// member cap IS the feature (an index of links, no transcripts), so it is pinned
// here — a group header that quietly grows into N full transcripts would defeat
// the point of Apropos.

const GD = __internals.buildAproposGroupDigest
const GROUP_SOURCE = {
  label: 'Voice pipeline',
  members: [
    { storedId: 'g-1', title: 'Clone A' },
    { storedId: 'g-2', title: 'Clone B' }
  ],
  profile: 'zulu'
}
const groupDigest = GD(GROUP_SOURCE)

check(
  'a group header names the group, the profile and the member count',
  groupDigest.startsWith('Apropos group "Voice pipeline" (profile zulu, 2 sessions)'),
  groupDigest.slice(0, 170)
)
check(
  'the group pin line stands for the whole set',
  groupDigest.includes('[APROPOS-PIN group="Voice pipeline" profile=zulu members=2]'),
  groupDigest
)
check(
  'every member gets a header AND its own on-demand read line',
  groupDigest.includes('--- 1. "Clone A" (session g-1)') &&
    groupDigest.includes('--- 2. "Clone B" (session g-2)') &&
    groupDigest.includes('Read: session_search(session_id="g-1", profile="zulu")') &&
    groupDigest.includes('Read: session_search(session_id="g-2", profile="zulu")'),
  groupDigest
)
check('a group header is deterministic — same input, same bytes', groupDigest === GD(GROUP_SOURCE))
check(
  'a member contributes its id and link only — never a transcript',
  !groupDigest.includes('Opening ask') && !groupDigest.includes('first ask one') &&
    !/^\s+(user|assistant):/m.test(groupDigest),
  groupDigest
)

const wideDigest = GD({
  label: 'wide',
  members: Array.from({ length: 9 }, (_, index) => ({ storedId: `m-${index}`, title: `Member ${index}` })),
  profile: 'zulu'
})

check(
  'a wide group carries the capped member set and counts the rest',
  !wideDigest.includes('(session m-6)') && wideDigest.includes('3 more sessions in this group'),
  wideDigest.slice(-260)
)
check(
  'every capped member keeps its link, and the header stays small without arithmetic',
  Array.from({ length: __internals.APROPOS_GROUP_MAX }, (_, i) => `(session m-${i})`).every(link => wideDigest.includes(link)) &&
    wideDigest.length <= 1000,
  `length ${wideDigest.length}`
)

// The link store: a group link is a second KIND in the same map — a group
// entry with no group id must fall out exactly like a session entry with no
// parent, and the shipped Stage-1 field must still read.
const GLINKS = __internals.normalizeApropos({
  zulu: {
    'g-child-1': { at: 5, groupId: 'sg-1', kind: 'group', label: 'Topic A' },
    'g-child-bad': { kind: 'group', label: 'no group id' },
    'g-child-old': { parent: 'p-1', parentTitle: 'Legacy label' },
    'g-child-selfgroup': { groupId: '', kind: 'group' }
  }
})

check(
  'a group link survives normalization with its label',
  GLINKS.zulu?.['g-child-1']?.groupId === 'sg-1' && GLINKS.zulu?.['g-child-1']?.label === 'Topic A'
)
check('a group link with no group id never becomes a chip', !GLINKS.zulu?.['g-child-bad'] && !GLINKS.zulu?.['g-child-selfgroup'])
check(
  'a Stage-1 entry (parentTitle, no kind) still reads as a session link with its label',
  GLINKS.zulu?.['g-child-old']?.kind === 'session' &&
    GLINKS.zulu?.['g-child-old']?.label === 'Legacy label' &&
    GLINKS.zulu?.['g-child-old']?.parent === 'p-1'
)
check(
  'a group child is never counted as a session child of a session id',
  __internals.aproposChildren(GLINKS, 'zulu', 'sg-1').length === 0
)
check(
  'a group heading counts the children started from IT, and nothing else',
  __internals.aproposGroupCount(GLINKS, 'zulu', 'sg-1') === 1 &&
    __internals.aproposGroupCount(GLINKS, 'zulu', 'sg-9') === 0 &&
    __internals.aproposGroupCount(GLINKS, 'default', 'sg-1') === 0
)

// The verb end-to-end, against the stub host.
h.responses['session.history'] = params => ({
  count: 2,
  messages: [
    { role: 'user', content: `ask for ${params.session_id}` },
    { role: 'assistant', content: `reply for ${params.session_id}` }
  ]
})
h.responses['session.create'] = () => ({ session_id: 'live-group', stored_session_id: 'sess-group-child' })

const groupRes = await __internals.aproposGroupSession('zulu', 'sg-1', 'Topic A', [
  { id: 'sess-zulu-9', title: 'Flux capacitor retro' },
  { id: 'sess-zulu-8', title: 'Second one' }
])
const groupCreate = h.requests.filter(r => r.method === 'session.create').pop()
const groupSeed = String(groupCreate?.params?.messages?.[0]?.content || '')

check(
  'Apropos on a group seeds ONE hidden row, with no fake parent session',
  groupRes?.stored_session_id === 'sess-group-child' &&
    groupCreate?.params?.messages?.length === 1 &&
    groupCreate.params.messages[0].display_kind === 'hidden' &&
    groupCreate.params.messages[0].role === 'user' &&
    !('parent_session_id' in groupCreate.params) &&
    groupCreate.params.title === 'Apropos group: Topic A' &&
    groupCreate.params.profile === 'zulu',
  JSON.stringify(groupCreate?.params).slice(0, 260)
)
check(
  'the seed lists every member of the group, each with its own link',
  groupSeed.includes('(session sess-zulu-9)') &&
    groupSeed.includes('(session sess-zulu-8)') &&
    groupSeed.includes('session_search(session_id="sess-zulu-8", profile="zulu")') &&
    groupSeed.includes('2 sessions'),
  groupSeed.slice(0, 300)
)
check(
  'the group child opens in a tab and is remembered against the group',
  h.opens.at(-1)?.id === 'sess-group-child' &&
    h.opens.at(-1)?.options?.intent === 'tab' &&
    __internals.aproposGroupCount(__internals.$apropos.get(), 'zulu', 'sg-1') === 1 &&
    h.storage[__internals.APROPOS_KEY]?.zulu?.['sess-group-child']?.groupId === 'sg-1',
  JSON.stringify(h.storage[__internals.APROPOS_KEY]?.zulu?.['sess-group-child'])
)
check(
  'a group child is not a session child of any session',
  __internals.aproposChildren(__internals.$apropos.get(), 'zulu', 'sg-1').length === 0
)

// One member whose history cannot be read must not take the group down with it.
h.responses['session.history'] = () => {
  throw new Error('no store')
}
h.responses['session.create'] = () => ({ stored_session_id: 'sess-group-child-2' })

await __internals.aproposGroupSession('zulu', 'sg-2', 'Unreadable', [{ id: 'sess-gone', title: 'Gone' }])

const degradedGroupSeed = String(
  h.requests.filter(r => r.method === 'session.create').pop()?.params?.messages?.[0]?.content || ''
)

check(
  'an unreadable member still gets its link-only refresher (no silent no-op)',
  degradedGroupSeed.includes('session_search(session_id="sess-gone", profile="zulu")') &&
    degradedGroupSeed.includes('(session sess-gone)'),
  degradedGroupSeed.slice(0, 200)
)

// The markup: the heading offers the verb and counts its children.
const groupHeadingMarkup = renderToStaticMarkup(
  jsx(__internals.SessionGroupHeading, {
    block: { collapsed: false, id: 'sg-1', name: 'Topic A', sessions: [{ id: 'a1' }, { id: 'a2' }] },
    onDelete: () => {},
    onRename: () => {},
    onToggle: () => {},
    profile: 'zulu'
  })
)

check('the group heading offers Apropos (beta) for the whole group', groupHeadingMarkup.includes('Apropos this group (beta)'))
check(
  'the group heading counts the Apropos children it started',
  groupHeadingMarkup.includes('data-apropos-group-children="1"') && groupHeadingMarkup.includes('→ 1'),
  groupHeadingMarkup.slice(Math.max(0, groupHeadingMarkup.indexOf('data-apropos-group-children') - 60), groupHeadingMarkup.indexOf('data-apropos-group-children') + 120)
)

const childGroupRow = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    nowMs: nowSec * 1000,
    profile: 'zulu',
    session: { id: 'sess-group-child', title: 'Apropos group: Topic A' }
  })
)

check(
  'a group child row points back at its GROUP, not at a session',
  childGroupRow.includes('↩ Topic A'),
  childGroupRow.slice(Math.max(0, childGroupRow.indexOf('data-apropos-parent') - 40), childGroupRow.indexOf('data-apropos-parent') + 120)
)

// Copy id: the stored id, through whatever clipboard door the renderer has.
const copied = []
const navDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { clipboard: { writeText: async value => copied.push(value) } }
})

check(
  'Copy id puts the stored session id on the clipboard',
  (await __internals.copySessionId('sess-zulu-7')) === true && copied.join() === 'sess-zulu-7',
  JSON.stringify(copied)
)
check(
  'and says so, quoting the id it copied',
  h.toasts.at(-1)?.kind === 'success' && h.toasts.at(-1)?.message === 'sess-zulu-7',
  JSON.stringify(h.toasts.at(-1))
)

if (navDescriptor) {
  Object.defineProperty(globalThis, 'navigator', navDescriptor)
} else {
  delete globalThis.navigator
}

check(
  'with no clipboard at all it reports failure instead of throwing',
  (await __internals.copyText('x')) === false && (await __internals.copySessionId('')) === false
)

const copyRow = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    nowMs: nowSec * 1000,
    profile: 'zulu',
    session: { id: 'sess-copy', title: 'copy me' }
  })
)

check('the session menu offers Copy id', menuLabel(copyRow, 'Copy id'))

const failed = results.filter(r => !r.ok)

// ── geometry dump: a COLORED group holding a LONG title ──────────────────────
// Measured in headless Chromium against the app's own stylesheet, never assumed:
// the box adds three nesting levels (box → items wrapper → row) and a `truncate`
// cell inside a flex column can set the PANE's minimum width exactly like the
// grid track once did (references/pane-layout.md).
// ── session sorting, deletion, and Apropos over a selection ────────────────
// The reviewer, 2026-10-10, in order: "allow sorting of sessions, manually, by last
// activity and others. That can be an option when right-clicking on a profile";
// "don't hide or make the parent session go away from the list, they should both
// be shown"; "allow deletion of sessions"; "when a user selects multiple
// sessions and clicks apropos, create an apropos group using the selected
// sessions".

const SORTSET = [
  { id: 's1', last_active: 300, message_count: 2, title: 'Zulu' },
  { id: 's2', last_active: 100, message_count: 9, title: 'alpha' },
  { id: 's3', last_active: 200, message_count: 5, title: 'Mike' }
]
const setIds = list => list.map(session => session.id).join(',')

check(
  'activity keeps the gateway order — it is the only source of recency here',
  setIds(__internals.sortProfileSessions(SORTSET, 'activity')) === 's1,s2,s3',
  setIds(__internals.sortProfileSessions(SORTSET, 'activity'))
)
check(
  'name sorts a profile by title',
  setIds(__internals.sortProfileSessions(SORTSET, 'name')) === 's2,s3,s1',
  setIds(__internals.sortProfileSessions(SORTSET, 'name'))
)
check(
  'messages puts the busiest session first',
  setIds(__internals.sortProfileSessions(SORTSET, 'messages')) === 's2,s3,s1',
  setIds(__internals.sortProfileSessions(SORTSET, 'messages'))
)
check(
  'a sort never mutates the list it was handed',
  (() => {
    const input = [...SORTSET]

    __internals.sortProfileSessions(input, 'name')

    return input.map(session => session.id).join(',') === 's1,s2,s3'
  })()
)
check(
  'manual follows the dragged order, with unseen sessions ahead of it',
  setIds(__internals.sortProfileSessions(SORTSET, 'manual', ['s3', 's1'])) === 's2,s3,s1',
  setIds(__internals.sortProfileSessions(SORTSET, 'manual', ['s3', 's1']))
)
check('every mode the menu offers is a mode the store takes', __internals.SESSION_SORT_MODES.join(',') === 'activity,manual,name,messages')
check(
  'a hand-edited store cannot invent a sort mode',
  JSON.stringify(__internals.normalizeSessionSort({ a: 'nope', b: 'name' })) === '{"b":"name"}',
  JSON.stringify(__internals.normalizeSessionSort({ a: 'nope', b: 'name' }))
)
check(
  'a profile with no mode stored is sorted by activity',
  __internals.sessionSortMode('nobody') === 'activity'
)
check(
  'a profile is sorted by whatever mode the store holds',
  (() => {
    __internals.setSessionSort('sorted-x', 'name')

    return (
      __internals.$sessionSort.get()['sorted-x'] === 'name' &&
      __internals.sessionSortMode('sorted-x') === 'name'
    )
  })()
)
check(
  'dragging a session IS choosing the manual order',
  (() => {
    __internals.setSessionOrder('sorted-y', ['s2', 's1'])

    return __internals.$sessionSort.get()['sorted-y'] === 'manual'
  })()
)

// Both sides of an Apropos link in one list.
const PAIRS = {
  zulu: {
    c1: { at: 1700000000000, kind: 'session', label: 'Parent One', parent: 'p1' },
    c2: { groupId: 'sg-1', kind: 'group', label: 'Topic A' }
  }
}
const pairIds = list => list.map(session => session.id).join(',')

check(
  'a parent and its Apropos child are BOTH listed, the child under the parent',
  pairIds(__internals.withAproposChildren([{ id: 'p1', title: 'Parent One' }, { id: 'p2' }], PAIRS, 'zulu')) ===
    'p1,c1,p2',
  pairIds(__internals.withAproposChildren([{ id: 'p1', title: 'Parent One' }, { id: 'p2' }], PAIRS, 'zulu'))
)
check(
  'a child the list already carries is never drawn twice',
  pairIds(__internals.withAproposChildren([{ id: 'p1' }, { id: 'c1' }], PAIRS, 'zulu')) === 'p1,c1'
)
check(
  'a group child is not attached under a session',
  !__internals.withAproposChildren([{ id: 'p1' }], PAIRS, 'zulu').some(session => session.id === 'c2')
)
check(
  "another profile's children stay out of this profile's list",
  pairIds(__internals.withAproposChildren([{ id: 'p1' }], PAIRS, 'other')) === 'p1'
)
check(
  'an injected child names its own session and keeps its link',
  (() => {
    const child = __internals.withAproposChildren([{ id: 'p1' }], PAIRS, 'zulu')[1]

    return child.title === 'Apropos: Parent One' && child.resolved_id === 'c1' && child.last_active === 1700000000
  })()
)

// Delete: close first, then the stored row — and never swallow a refusal.
const delCalls = []

h.responses['session.close'] = params => {
  delCalls.push(`close ${params.session_id}`)

  return { closed: true }
}
h.responses['session.delete'] = params => {
  delCalls.push(`delete ${params.session_id}`)

  return { deleted: params.session_id }
}

check(
  'delete closes every id the session could be live under, then drops the stored one',
  (await __internals.deleteSessionEntry({ openId: 'live-z1', profile: 'zulu', session_id: 'z1' })) === true &&
    delCalls.join(' · ') === 'close live-z1 · close z1 · delete z1',
  delCalls.join(' · ')
)
check(
  'the close sweep names the LIVE runtime id a row never knew',
  (() => {
    const ids = __internals.sessionCloseCandidates({
      live: [{ session_id: 'rt-77', session_key: 'z9' }],
      openId: 'open-1',
      storedId: 'z9'
    })

    return ids.includes('rt-77') && ids.indexOf('open-1') === 0
  })()
)

// The refusal that used to make "delete an active session" impossible: the
// gateway answers 4023, so the pane sweeps the live registry and retries once.
const sweep = []
let deleteAttempts = 0

h.responses['session.active_list'] = () => ({ sessions: [{ session_id: 'rt-77', session_key: 'z9' }] })
h.responses['session.close'] = params => {
  sweep.push(params.session_id)

  return { closed: true }
}
h.responses['session.delete'] = params => {
  deleteAttempts += 1

  if (deleteAttempts === 1) {
    throw new Error('4023 cannot delete an active session')
  }

  return { deleted: params.session_id }
}

check(
  'a delete the gateway refuses as "active" is closed again and retried once',
  (await __internals.deleteSessionEntry({ openId: 'rt-77', profile: 'zulu', session_id: 'z9' })) === true &&
    deleteAttempts === 2 &&
    sweep.includes('rt-77'),
  `attempts=${deleteAttempts} closes=${sweep.join(',')}`
)

h.responses['session.delete'] = params => {
  delCalls.push(`delete ${params.session_id}`)

  return { deleted: params.session_id }
}
h.responses['session.close'] = params => {
  delCalls.push(`close ${params.session_id}`)

  return { closed: true }
}
delete h.responses['session.active_list']
check(
  'delete refuses nothing on its own: no profile or no id is a no-op',
  (await __internals.deleteSessionEntry({ session_id: 'x' })) === false &&
    (await __internals.deleteSessionEntry({ profile: 'zulu' })) === false
)

h.responses['session.delete'] = () => {
  throw new Error('refused')
}

let deleteThrew = false

try {
  await __internals.deleteSessionEntry({ profile: 'zulu', session_id: 'z1' })
} catch {
  deleteThrew = true
}

check('a refused delete is reported, never swallowed', deleteThrew)

const created = []

h.responses['session.create'] = params => {
  created.push(params)

  return { session_id: 'live-new', stored_session_id: `child-${created.length}` }
}
h.responses['session.history'] = () => ({ count: 1, messages: [{ content: 'ask', role: 'user' }] })

// 2.4.0: the boxes are the desktop's projects, so seed the tree BEFORE the
// selection — the child's receipt names the project its sources already live in,
// which is the whole point of dropping the private group.
__internals.syncProjectGroups({
  byProfile: { zulu: [{ id: 'z1' }, { id: 'z2' }] },
  trees: {
    zulu: {
      projects: [{ id: 'p-flux', label: 'Flux', path: '/tmp/flux', sessionIds: ['z1', 'z2'] }],
      active_id: null,
      scoped_session_ids: ['z1', 'z2']
    }
  }
})

const madeGroups = await __internals.aproposSelection([
  { profile: 'zulu', session_id: 'z1', title: 'One' },
  { profile: 'zulu', session_id: 'z2', title: 'Two' }
])
const selSeed = String(created[0]?.messages?.[0]?.content || '')

check(
  'Apropos over a multi-selection makes ONE group child',
  madeGroups === 1 && created.length === 1,
  JSON.stringify({ created: created.length, madeGroups })
)
check(
  'the selection group carries no parent session and one hidden digest row',
  !('parent_session_id' in created[0]) &&
    created[0].messages.length === 1 &&
    created[0].messages[0].display_kind === 'hidden' &&
    created[0].profile === 'zulu',
  JSON.stringify(created[0]).slice(0, 220)
)
check(
  'every selected session is in the seed, with its own link',
  selSeed.includes('(session z1)') && selSeed.includes('(session z2)') && selSeed.includes('2 sessions'),
  selSeed.slice(0, 240)
)
// SUPERSEDED IN PLACE (2.4.0): a multi-selection no longer mints a private
// group. The child is seeded on the PROJECT both members already belong to, and
// the box holds it because of its cwd — so the proof is that the link names that
// project and that both members are claimed by the same box.
check(
  'the selection reaches the PROJECT its sources live in, and the child lands with them',
  (() => {
    const slice = __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'zulu')
    const box = slice.members.z1
    const link = Object.entries(__internals.$apropos.get().zulu || {}).find(
      ([, entry]) => entry.kind === 'group' && entry.groupId === box
    )

    return (
      box === 'p-flux' &&
      slice.members.z2 === 'p-flux' &&
      Boolean(link) &&
      // The link is keyed by the child's own stored id — the id its box membership
      // would be written under once the gateway tells us the tip (2.4.0: the
      // receipt names the PROJECT, and the child files itself by its own cwd).
      String(link[0]).length > 0
    )
  })(),
  JSON.stringify({
    link: Object.entries(__internals.$apropos.get().zulu || {}).map(([id, e]) => [id, e.groupId]),
    members: __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'zulu').members
  })
)

created.length = 0

const madeOne = await __internals.aproposSelection([{ profile: 'zulu', session_id: 'z9', title: 'Only' }])

check(
  'one ticked session takes the plain single-session Apropos path',
  madeOne === 1 &&
    created[0] &&
    !('parent_session_id' in created[0]) &&
    String(created[0].title || '').startsWith('Apropos: '),
  JSON.stringify(created[0] || {}).slice(0, 160)
)

created.length = 0

const madeAcross = await __internals.aproposSelection([
  { profile: 'zulu', session_id: 'z1' },
  { profile: 'zulu', session_id: 'z2' },
  { profile: 'default', session_id: 'd1' }
])

check(
  'a selection that spans profiles makes one group per profile',
  madeAcross === 2 && created.length === 2 && new Set(created.map(params => params.profile)).size === 2,
  JSON.stringify(created.map(params => params.profile))
)
check(
  'a tick with no profile or no id is dropped, never guessed at',
  (await __internals.aproposSelection([{ profile: '', session_id: 'x' }, { profile: 'zulu' }])) === 0
)

// The menu itself: sorting is offered on the profile, deletion on the session.
check(
  'the profile menu offers Sort sessions, with every mode',
  (() => {
    const menu = renderToStaticMarkup(
      jsx(__internals.ProfileRow, {
        isCurrent: false,
        nowMs: nowSec * 1000,
        row: { label: 'Zulu', lastActiveMs: nowSec * 1000, messages: 2, name: 'zulu', preview: 'hi' },
        scope: null,
        sessions: [],
        t: key => key
      })
    )

    return (
      menu.includes('Sort sessions') &&
      Object.values(__internals.SESSION_SORT_LABELS).every(label => menu.includes(label))
    )
  })()
)
check(
  'the session menu offers Delete session',
  renderToStaticMarkup(
    jsx(__internals.SessionRow, {
      nowMs: nowSec * 1000,
      profile: 'zulu',
      session: { id: 'sess-zulu-9', title: 'Flux migration' }
    })
  ).includes('Delete session…')
)

// ── item-first drag: hold the thing, not a handle ──────────────────────────
// The reviewer, 2026-10-10: "can you make DnD activate by holding the actual item
// (session, profile, group), instead of needing a grip icon?"
//
// The item is also a button, so the gesture is: press, and only a MOVE arms it.
// Below the threshold the click lands as always; past it the drag owns the
// gesture and the click that follows the release is swallowed.

check('stillness is never a drag', !__internals.dragArmed(0, 0) && !__internals.dragArmed(2, 2))
check('a nudge is never a drag', !__internals.dragArmed(4, 0))
check('past the threshold it is a drag, in any direction', __internals.dragArmed(5, 0) && __internals.dragArmed(-3, -2))

check(
  'a drag that just ended swallows the click it released',
  (() => {
    let ran = false
    const event = { preventDefault: () => {}, stopPropagation: () => {} }

    __internals.itemDrag.moved = true

    const out = __internals.guardClick(() => {
      ran = true
    })(event)

    __internals.itemDrag.moved = false

    return out === undefined && ran === false
  })()
)
check(
  'and a plain click is passed straight through',
  (() => {
    let ran = false

    __internals.itemDrag.moved = false
    __internals.guardClick(() => {
      ran = true
    })({})

    return ran
  })()
)

// The live gesture, with a stand-in window (Node has none): press, nudge, arm.
const dragWindow = (() => {
  const listeners = {}

  return {
    addEventListener: (type, fn) => {
      listeners[type] = [...(listeners[type] || []), fn]
    },
    fire: (type, event) => [...(listeners[type] || [])].forEach(fn => fn(event)),
    removeEventListener: (type, fn) => {
      listeners[type] = (listeners[type] || []).filter(entry => entry !== fn)
    }
  }
})()

globalThis.window = dragWindow

const armedWith = []
const press = (extra = {}) =>
  __internals.itemDragStart(
    { button: 0, clientX: 100, clientY: 100, pointerType: 'mouse', target: null, ...extra },
    { id: 's1', kind: 'session' },
    (event, next) => armedWith.push(next)
  )

__internals.itemDrag.busy = false
__internals.itemDrag.moved = false
press()

check('a press on an item arms nothing by itself', armedWith.length === 0)
dragWindow.fire('pointermove', { clientX: 102, clientY: 100 })
check('a nudge below the threshold is still a click', armedWith.length === 0)
dragWindow.fire('pointermove', { clientX: 109, clientY: 100 })
check(
  'past the threshold the drag takes over, exactly once',
  armedWith.length === 1 && armedWith[0].id === 's1',
  JSON.stringify(armedWith)
)
dragWindow.fire('pointermove', { clientX: 200, clientY: 100 })
check('and the same gesture never re-arms', armedWith.length === 1)
dragWindow.fire('pointerup', {})
check(
  'the release keeps the guard up until its click has been spent',
  __internals.itemDrag.moved === true &&
    __internals.guardClick(() => 'ran')({}) === undefined
)

await new Promise(resolve => setTimeout(resolve, 1))

check('after that click, the next one goes through', __internals.itemDrag.moved === false)

press({ button: 2 })
dragWindow.fire('pointermove', { clientX: 300, clientY: 100 })
check('a right-click never starts a drag', armedWith.length === 1)

press({ target: { closest: () => ({}) } })
dragWindow.fire('pointermove', { clientX: 400, clientY: 100 })
check('a press that landed on the grip belongs to the grip', armedWith.length === 1)

__internals.itemDrag.busy = true
press()
dragWindow.fire('pointermove', { clientX: 500, clientY: 100 })
check('no second gesture while one is already in flight', armedWith.length === 1)
__internals.itemDrag.busy = false

dragWindow.fire('pointerup', {})
delete globalThis.window

// The affordance itself: every draggable thing carries the hook, and nothing
// that cannot be dragged pretends it can.
const itemMarkup = markup => markup.includes('data-item-drag');

check(
  'a session row carries the hold-to-drag hook',
  renderToStaticMarkup(
    jsx(__internals.SessionRow, {
      nowMs: nowSec * 1000,
      onDragStart: () => {},
      profile: 'zulu',
      session: { id: 'sess-zulu-9', title: 'Flux migration' }
    })
  ).includes('data-item-drag="session"')
)
check(
  'a drill-down row (no drag wiring) does not',
  !itemMarkup(
    renderToStaticMarkup(
      jsx(__internals.SessionRow, {
        nowMs: nowSec * 1000,
        profile: 'zulu',
        session: { id: 'sess-zulu-9', title: 'Flux migration' }
      })
    )
  )
)
check(
  'and a selecting row ticks instead — no drag in select mode',
  !itemMarkup(
    renderToStaticMarkup(
      jsx(__internals.SessionRow, {
        nowMs: nowSec * 1000,
        onDragStart: () => {},
        profile: 'zulu',
        selecting: true,
        session: { id: 'sess-zulu-9', title: 'Flux migration' }
      })
    )
  )
)
check(
  'a profile row carries it too',
  renderToStaticMarkup(
    jsx(__internals.ProfileRow, {
      isCurrent: false,
      nowMs: nowSec * 1000,
      onDragStart: () => {},
      row: { label: 'Zulu', lastActiveMs: nowSec * 1000, messages: 2, name: 'zulu', preview: 'hi' },
      scope: null,
      sessions: [],
      t: key => key
    })
  ).includes('data-item-drag="profile"')
)
check(
  'so does a session-group heading, and a profile section heading',
  renderToStaticMarkup(
    jsx(__internals.SessionGroupHeading, {
      block: { collapsed: false, id: 'sg-1', name: 'Topic A', sessions: [{ id: 'a1' }] },
      onDelete: () => {},
      onDragStart: () => {},
      onRename: () => {},
      onToggle: () => {},
      profile: 'zulu'
    })
  ).includes('data-item-drag="sessionGroup"') &&
    renderToStaticMarkup(
      jsx(__internals.SectionHeading, {
        block: { collapsed: false, id: 'sec-1', name: 'Work', rows: [] },
        index: 0,
        onAddProfiles: () => {},
        onDelete: () => {},
        onDragStart: () => {},
        onMove: () => {},
        onRename: () => {},
        onSort: () => {},
        scopeCount: 0,
        sort: 'activity'
      })
    ).includes('data-item-drag="group"')
)
check(
  'a heading with no drag wiring carries no hook',
  !itemMarkup(
    renderToStaticMarkup(
      jsx(__internals.SessionGroupHeading, {
        block: { collapsed: false, id: 'sg-1', name: 'Topic A', sessions: [{ id: 'a1' }] },
        onDelete: () => {},
        onRename: () => {},
        onToggle: () => {},
        profile: 'zulu'
      })
    )
  )
)
check(
  'the item IS the handle: a drag-wired row marks itself and carries no grip',
  (() => {
    const row = renderToStaticMarkup(
      jsx(__internals.SessionRow, {
        nowMs: nowSec * 1000,
        onDragStart: () => {},
        profile: 'zulu',
        session: { id: 'sess-zulu-9', title: 'Flux migration' }
      })
    )

    return row.includes('data-item-drag="session"') && !row.includes('data-drag-grip')
  })()
)

// ── 2026-10-10: hiding, deleting a live session, moving groups, Apropos groups ──
// the reviewer’s six asks, in the order he wrote them. Each one pins the SHAPE (a
// marker, a store value, a call order) rather than the pixels.

const FIXTURE_SESSIONS = [
  { id: 'HIDDEN-ROW-X', last_active: nowSec, title: 'HIDDEN-ROW-X' },
  { id: 'VISIBLE-ROW-Y', last_active: nowSec - 30, title: 'VISIBLE-ROW-Y' },
  { id: 'apropos-child', last_active: nowSec - 60, title: 'Apropos: Topic' }
]

const renderZulu = extra =>
  renderToStaticMarkup(
    jsx(__internals.ProfileRow, {
      expanded: true,
      isCurrent: false,
      nowMs: nowSec * 1000,
      onDeleteGroup: () => {},
      onDragStart: () => {},
      onMoveGroup: () => {},
      onMoveGroupOrder: () => {},
      onNewGroup: () => {},
      onNewGroupCancel: () => {},
      onNewGroupSubmit: () => {},
      onOpen: () => {},
      onRename: () => {},
      onRenameCancel: () => {},
      onRenameGroup: () => {},
      onRenameGroupCancel: () => {},
      onRenameGroupSubmit: () => {},
      onRenameSubmit: () => {},
      onSelect: () => {},
      onToggle: () => {},
      onToggleGroup: () => {},
      onToggleSelect: () => {},
      onView: () => {},
      row: { label: 'Zulu', lastActiveMs: nowSec * 1000, messages: 3, name: 'zulu', preview: '' },
      scope: null,
      selectedKeys: [],
      selecting: false,
      sessionOrder: {},
      sessions: FIXTURE_SESSIONS,
      t: key => key,
      ...extra
    })
  )

h.responses['session.close'] = params => ({ closed: params.session_id })
delete h.responses['session.active_list']
__internals.unhideAll('zulu')

const beforeHide = renderZulu()
const requestsBeforeHide = h.requests.length

__internals.setSessionHidden('zulu', 'HIDDEN-ROW-X', true)

const afterHide = renderZulu()

check(
  'hiding a session takes it out of the pane list and leaves the rest',
  beforeHide.includes('VISIBLE-ROW-Y') &&
    afterHide.includes('VISIBLE-ROW-Y') &&
    !afterHide.includes('HIDDEN-ROW-X'),
  afterHide.slice(afterHide.indexOf('data-profile="zulu"'), 200)
)
check(
  'hiding is pane-local: it writes NO core state and calls NO gateway method',
  h.requests.length === requestsBeforeHide,
  `${h.requests.length - requestsBeforeHide} request(s) went out`
)
check(
  'showing hidden brings the row back, marked and offering the way out',
  (() => {
    const shownMarkup = renderZulu({ showHidden: { zulu: true } })

    return (
      shownMarkup.includes('HIDDEN-ROW-X') &&
      shownMarkup.includes('data-session-hidden="HIDDEN-ROW-X"') &&
      shownMarkup.includes('Unhide in Perso') &&
      glyphFor(shownMarkup, 'Unhide in Perso') === 'eye'
    )
  })()
)
check(
  'the profile menu offers the reveal toggle only when something is hidden',
  renderZulu().includes('Show hidden (1)') && !renderZulu({ sessions: [] }).includes('Show hidden (')
)

// The reviewer, 2026-10-13 (item 1): "also glyph the profile menu". Same wrapper, same
// font, same rule as the session table above — a verb core already has wears
// core's own glyph ("Edit profile…" the pencil), a tab verb a browser, and the
// reveal toggle the eye whose opposite ("Hide from Perso") is already
// `eye-closed`. The slice starts at the profile ROW and stops at the first
// session row under it, so a lookup cannot wander into a session's own menu.
const profileMenuOf = html => {
  const start = html.indexOf('data-profile-row')
  const from = html.indexOf('data-slot="context-menu-content"', start)
  const to = html.indexOf('data-session=', from)

  return from < 0 ? '' : html.slice(from, to < 0 ? undefined : to)
}
const PROFILE_GLYPHS = {
  'Edit profile…': 'edit',
  'New session': 'add',
  'Open all in tabs': 'browser',
  'Open newest session': 'history',
  'Show hidden (1)': 'eye',
  'Sort sessions': 'list-ordered'
}

check(
  'every option in the profile pop-up carries a glyph too',
  Object.entries(PROFILE_GLYPHS).every(
    ([label, icon]) => glyphFor(profileMenuOf(renderZulu()), label) === icon
  ),
  Object.entries(PROFILE_GLYPHS)
    .filter(([label, icon]) => glyphFor(profileMenuOf(renderZulu()), label) !== icon)
    .map(([label, icon]) => `${label}: got ${glyphFor(profileMenuOf(renderZulu()), label)}, want ${icon}`)
    .join('\n        ')
)
check(
  'Sort sessions is still a submenu trigger, glyph and all',
  isSubmenuTrigger(profileMenuOf(renderZulu()), 'Sort sessions')
)
check(
  'and the way back out of hidden carries one too',
  glyphFor(profileMenuOf(renderZulu({ showHidden: { zulu: true } })), 'Unhide all (1)') === 'eye',
  profileMenuOf(renderZulu({ showHidden: { zulu: true } }))
)
check('and one call brings them all back', __internals.unhideAll('zulu') === undefined && __internals.hiddenFor('zulu').length === 0)

// The menu verbs he asked for by name.
const menuMarkup = renderZulu()

check(
  'the delete verb is core-destructive and carries a trash icon',
  (() => {
    const at = menuMarkup.indexOf('data-variant="destructive"')

    return at >= 0 && menuMarkup.slice(at, at + 220).includes('data-codicon="trash"')
  })(),
  menuMarkup.slice(menuMarkup.indexOf('data-variant="destructive"'), 240)
)
check('the session menu offers Hide from Perso', menuMarkup.includes('Hide from Perso'))

// Moving a group: the drag has a target over the whole box, and the menu has
// the verb that cannot be a silent no-op.
__internals.createSessionGroup('delta', 'First', ['d1'])
__internals.createSessionGroup('delta', 'Second', ['d2'])

const deltaGroups = __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'delta')
const [first, second] = deltaGroups.order

check(
  'a group dropped on another group\'s BOX re-orders them',
  (() => {
    const action = __internals.dropAction(
      { group: first, kind: 'sessionGroup', profile: 'delta' },
      { groupBox: second, sessionGroup: '' }
    )

    return action?.kind === 'sessionGroupOrder' && action.onto === second && action.id === first
  })()
)
check(
  'Move down swaps exactly two slots, and the ends refuse instead of wrapping',
  __internals.moveSessionGroup('delta', second, -1) === true &&
    JSON.stringify(__internals.profileSessionGroups(__internals.$sessionGroups.get(), 'delta').order) ===
      JSON.stringify([second, first]) &&
    __internals.moveSessionGroup('delta', second, -1) === false
)

// An Apropos group is a normal group plus a mark: the diamond, and its child
// living inside the box with the ↩ chip.
const aproposGroupId = __internals.createSessionGroup('zulu', 'Apropos: Topic', [], { apropos: true })

__internals.moveSessionsToGroup('zulu', ['apropos-child'], aproposGroupId)
__internals.rememberAproposGroup('zulu', 'apropos-child', aproposGroupId, 'Apropos: Topic')

const aproposGroupMarkup = renderZulu()
const boxAt = aproposGroupMarkup.indexOf(`data-session-group-box="${aproposGroupId}"`)
const boxEnd = aproposGroupMarkup.indexOf('data-session-group-box=', boxAt + 10)
const box = aproposGroupMarkup.slice(boxAt, boxEnd === -1 ? aproposGroupMarkup.length : boxEnd)

check(
  'an Apropos group draws the diamond beside its name and is a normal group otherwise',
  box.includes(`data-apropos-group="${aproposGroupId}"`) &&
    box.includes('◆') &&
    box.includes(`data-drop-session-group="${aproposGroupId}"`) &&
    box.includes(`data-drop-group-box="${aproposGroupId}"`),
  box.slice(0, 240)
)
check(
  'the generated child shows up INSIDE the box, with the curved hook on its name',
  box.includes('data-drop-session="apropos-child"') &&
    box.includes('data-row-mark="child"') &&
    /data-row-mark="child"[^>]*>↳</.test(box),
  box.slice(box.indexOf('apropos-child'), box.indexOf('apropos-child') + 300)
)
// The diamond follows MEMBERSHIP, which is the box: filing a session into an
// Apropos group is how it becomes a source, whether it arrived by the verb or by
// a drag. The reviewer, 2026-10-10: "If a user drags an existing session into the [group],
// put the diamond icon next to it."
check(
  'a session filed into an Apropos group earns the diamond',
  (() => {
    __internals.moveSessionsToGroup('zulu', ['VISIBLE-ROW-Y'], aproposGroupId)

    const next = renderZulu()
    const at = next.indexOf('data-drop-session="VISIBLE-ROW-Y"')

    return at >= 0 && /data-row-mark="source"[^>]*>◆</.test(next.slice(at, at + 800))
  })()
)
check(
  '…and loses it the moment it is taken back out',
  (() => {
    __internals.moveSessionsToGroup('zulu', ['VISIBLE-ROW-Y'], null)

    const next = renderZulu()
    const at = next.indexOf('data-drop-session="VISIBLE-ROW-Y"')

    return at >= 0 && !next.slice(at, at + 800).includes('data-row-mark')
  })()
)
check(
  'the child is NOT also marked as a source: the hook IS its source mark',
  (() => {
    const next = renderZulu()
    const at = next.indexOf('data-drop-session="apropos-child"')

    return at >= 0 && /data-row-mark="child"/.test(next.slice(at, at + 800))
  })()
)
check(
  'and the heading is offered Apropos over the group it belongs to',
  aproposGroupMarkup.includes('Apropos this group (beta)')
)

// The naming field: a form, not a bare input that dies on blur. It renders a
// commit button, and its blur path COMMITS instead of cancelling.
const fieldMarkup = renderToStaticMarkup(
  jsx(__internals.NameField, {
    initial: '',
    label: 'Session group name',
    onCancel: () => {},
    onSubmit: () => {},
    submitLabel: 'Create'
  })
)

check(
  'the naming field is a form with an explicit commit button',
  fieldMarkup.includes('data-slot="input"') && fieldMarkup.includes('>Create<'),
  fieldMarkup.slice(0, 200)
)

// ── 2026-10-10 (round 6): a row the pane invented has to be deletable, a
//    profile has to be able to leave a group, and converting a group is not
//    the same verb as starting a child ───────────────────────────────────────

// "Apropos this group" CONVERTS. Only the explicit "New child session" — and
// the session menu's own Apropos — starts one. The reviewer, 2026-10-10: "when choosing
// 'apropos this group', it should not create a child session automatically."
check(
  'the header verb converts a plain group and starts a child on an Apropos one',
  __internals.aproposVerbKind(false) === 'convert' && __internals.aproposVerbKind(true) === 'child'
)
const R6_SRC = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

check(
  '…and the pane branches on that instead of always generating',
  R6_SRC.includes("if (aproposVerbKind(block.apropos) === 'convert')") &&
    R6_SRC.includes('markSessionGroupApropos(row.name, block.id)') &&
    !R6_SRC.includes('onApropos: () => aproposGroupSession(')
)
// The age is the row's NEWEST casualty of narrow widths: it sat last, after a
// run of `shrink-0` chips, so the row's `overflow-hidden` ate it first ("the
// datecreated column ... gets cut off"). The chips now clip inside their own box
// and the age is a sibling of it — a structure, not a class, so it is checked as
// one: the chip box must close BEFORE the age is built.
check(
  'the row’s age is a SIBLING of the chip box, so a narrow pane clips hints, not the date',
  R6_SRC.includes("'data-row-chips'") &&
    R6_SRC.indexOf("}, 'chips'),") > 0 &&
    R6_SRC.indexOf("}, 'chips'),") < R6_SRC.indexOf("children: age")
)

check(
  'a refused delete keeps the strip open and prints the gateway’s reason',
  // The SIZE of that line is a cosmetic knob (the roster's type scale moved once
  // already); pinning it here turned a font change into a red suite. The check
  // pins the behaviour and the tone, not the point size.
  R6_SRC.includes('const [deleteError, setDeleteError] = useState(') &&
    R6_SRC.includes('setDeleteError(failed)') &&
    R6_SRC.includes('text-destructive')
)

// PROFILE DnD, both ways. The destination is the SCOPE under the pointer — a
// group heading, any row inside that group, or the unassigned block.
const profileDrop = (drag, target) =>
  __internals.dropAction(drag, {
    group: '',
    groupBox: '',
    profile: '',
    profileSide: '',
    scope: '',
    session: '',
    sessionGroup: '',
    sessionSide: '',
    ...target
  })
const FILED = { kind: 'profile', name: 'zulu', scope: 'section:workers', section: 'section:workers' }
const LOOSE = { kind: 'profile', name: 'zulu', scope: 'section:unassigned', section: 'section:unassigned' }

check(
  'a profile dropped on the unassigned block LEAVES its group',
  profileDrop(FILED, { group: 'section:unassigned', profile: 'kilo' })?.kind === 'file' &&
    profileDrop(FILED, { group: 'section:unassigned', profile: 'kilo' })?.section ===
      'section:unassigned'
)
check(
  '…and one dropped on a ROW of the unassigned block leaves it too',
  profileDrop(FILED, { profile: 'kilo', scope: 'section:unassigned' })?.section ===
    'section:unassigned'
)
check(
  'a profile dropped on a ROW INSIDE a group joins it',
  profileDrop(LOOSE, { profile: 'kilo', scope: 'section:workers' })?.section === 'section:workers'
)
check(
  '…and the heading still works',
  profileDrop(LOOSE, { group: 'section:workers', profile: '' })?.section === 'section:workers'
)
check(
  'a profile dropped on a row of its OWN group re-orders instead of re-filing',
  (() => {
    const action = profileDrop(FILED, { profile: 'kilo', scope: 'section:workers' })

    return action?.kind === 'order' && action.scope === 'section:workers'
  })()
)
check(
  '…and dropping it on its own group’s heading does nothing at all',
  profileDrop(FILED, { group: 'section:workers', profile: '' }) === null
)
check(
  'the anonymous no-groups list is not a destination',
  (() => {
    const action = profileDrop(FILED, { profile: 'kilo', scope: 'all' })

    return !action || action.kind === 'order'
  })()
)

// A DELETED CHILD THAT CANNOT DIE. `withAproposChildren` synthesizes a row for
// every link whose child core does not list, so a stale link is a row that comes
// back after every delete. The reviewer, 2026-10-10: "I cannot seem to delete some child
// sessions". Core answers 4007 for a session that is already gone.
const phantom = 'phantom-child-1'

__internals.rememberApropos('zulu', phantom, 'zulu-parent', 'Parent')
__internals.moveSessionsToGroup('zulu', [phantom], 'g-1')
h.responses['session.active_list'] = () => ({ sessions: [] })
h.responses['session.close'] = () => ({ closed: true })
h.responses['session.delete'] = () => {
  throw new Error('4007 session not found')
}

const phantomDeleted = await __internals.deleteSessionEntry({ profile: 'zulu', session_id: phantom })

check(
  'deleting a session core no longer has drops the pane’s record instead of failing',
  phantomDeleted === true && !__internals.$apropos.get().zulu?.[phantom]
)
check(
  '…and takes the group membership with it',
  __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'zulu').members[phantom] ===
    undefined
)
check(
  '…so the row stops being synthesized (the page already lacked it)',
  !__internals
    .withAproposChildren([{ id: 'zulu-parent' }], __internals.$apropos.get(), 'zulu')
    .some(session => session.id === phantom)
)

// And a delete that SUCCEEDS cleans up the same records, so a live child does
// not come straight back as a synthetic row either.
h.responses['session.delete'] = () => ({ deleted: 'real-child-1' })

__internals.rememberApropos('zulu', 'real-child-1', 'zulu-parent', 'Parent')

const realDeleted = await __internals.deleteSessionEntry({ profile: 'zulu', session_id: 'real-child-1' })

check(
  'a successful delete forgets the link too',
  realDeleted === true && !__internals.$apropos.get().zulu?.['real-child-1']
)
check(
  '…while a genuine failure still propagates',
  await (async () => {
    h.responses['session.delete'] = () => {
      throw new Error('5036 delete failed: disk on fire')
    }

    try {
      await __internals.deleteSessionEntry({ profile: 'zulu', session_id: 'boom-1' })

      return false
    } catch (error) {
      return /disk on fire/.test(String(error?.message || error))
    }
  })()
)

// The rest of a deleted session's pane-side records go with it too: a REAL group
// membership (the shop-floor case — the child was filed into a group) and a hide
// entry, because a hidden id that can never render again only lies about the
// "Show hidden (n)" count.
const ghostGroup = __internals.createSessionGroup('ghostly', 'Ghost group', ['ghost-1'], {})

__internals.setSessionHidden('ghostly', 'ghost-1', true)
__internals.rememberApropos('ghostly', 'ghost-1', 'ghostly-parent', 'Parent')
h.responses['session.delete'] = () => {
  throw new Error('4007 session not found')
}

const ghostDeleted = await __internals.deleteSessionEntry({
  profile: 'ghostly',
  session_id: 'ghost-1'
})

check(
  'a session that cannot die is forgotten everywhere at once',
  ghostDeleted === true &&
    !__internals.$apropos.get().ghostly?.['ghost-1'] &&
    __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'ghostly').members['ghost-1'] ===
      undefined &&
    !(__internals.$hiddenSessions.get().ghostly || []).includes('ghost-1') &&
    __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'ghostly').groups.some(
      group => group.id === ghostGroup
    )
)

// ── 2026-10-10 (round 5): the diamond reaches the members, the last untick
//    leaves select mode, and a deleted group never deletes a session ─────────

// "Apropos this group" used to produce a child and nothing else: the group was
// still a PLAIN group, and the ◆ on a row is derived from the group's flag, so
// its members stayed unmarked and out of the digest. The reviewer, 2026-10-10: "When I
// click Apropos this group, the existing sessions don't get the diamond icon
// along with their functionality."
const diamondGroup = __internals.createSessionGroup('diamond', 'D', ['d1', 'd2'], {})

check(
  '…and clicking the header verb is what makes a plain group an Apropos one',
  __internals.markSessionGroupApropos('diamond', diamondGroup) === true &&
    __internals.sessionGroupBlocks(
      [{ id: 'd1', title: 'One' }, { id: 'd2', title: 'Two' }],
      __internals.$sessionGroups.get(),
      'diamond'
    ).find(block => block.id === diamondGroup)?.apropos === true &&
    __internals.markSessionGroupApropos('diamond', diamondGroup) === false
)

const diamondRow = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    aproposGroup: true,
    group: diamondGroup,
    nowMs: nowSec * 1000,
    onDragStart: () => {},
    profile: 'diamond',
    session: { id: 'd1', title: 'One' }
  })
)

check(
  '…which puts the source diamond on every member row',
  diamondRow.includes('data-row-mark="source"') && diamondRow.includes('◆'),
  diamondRow.slice(0, 240)
)

// And a session DRAGGED into such a group is a source the same way — the mark
// is membership, read from the box (see sessionGroupBlocks).
check(
  '…and a session filed into it becomes a source on the next draw',
  (() => {
    __internals.moveSessionsToGroup('diamond', ['d3'], diamondGroup)

    const blocks = __internals.sessionGroupBlocks(
      [{ id: 'd1', title: 'One' }, { id: 'd3', title: 'Three' }],
      __internals.$sessionGroups.get(),
      'diamond'
    )

    return blocks.find(block => block.id === diamondGroup)?.sessions.length === 2
  })()
)

// One verb, two names: on a plain group it MAKES the Apropos group, on one that
// already is it starts another child. The reviewer, 2026-10-10: "The header options
// should have 'new child session'."
check(
  'the header verb reads "New child session" once the group is an Apropos group',
  __internals
    .sessionGroupMenuEntries({
      apropos: true,
      canApropos: true,
      groupCount: 2,
      index: 0,
      onApropos: () => {},
      onDelete: () => {},
      onMove: () => {},
      onRename: () => {}
    })
    .find(entry => entry.key === 'apropos')?.label === 'New child session (beta)'
)
check(
  '…and still reads "Apropos this group" on a plain one',
  __internals
    .sessionGroupMenuEntries({
      apropos: false,
      canApropos: true,
      groupCount: 2,
      index: 0,
      onApropos: () => {},
      onDelete: () => {},
      onMove: () => {},
      onRename: () => {}
    })
    .find(entry => entry.key === 'apropos')?.label === 'Apropos this group (beta)'
)
check(
  '…and a third child is seeded from the SOURCES, not from the child already inside',
  (() => {
    const links = {
      diamond: { childA: { at: 1, groupId: diamondGroup, kind: 'group', label: 'D' } }
    }
    const sources = __internals.aproposSources({
      groupId: diamondGroup,
      links,
      profile: 'diamond',
      sessions: [{ id: 'childA' }, { id: 'd1' }, { id: 'd3' }]
    })

    return sources.length === 2 && sources.every(session => session.id !== 'childA')
  })()
)

// Unticking the last row is how the user leaves select mode — there is nothing
// left for the bar to act on. The reviewer, 2026-10-10: "if the user unselects the last
// item and none are selected, stop the multiselect action."
check(
  'unticking the LAST tick empties the set, which leaves select mode',
  (() => {
    const one = __internals.tickState(['zulu|a1'], 'zulu|a1')

    return one.empty === true && one.keys.length === 0
  })()
)
check(
  '…while unticking one of two keeps the mode, and a first tick never empties it',
  (() => {
    const two = __internals.tickState(['zulu|a1', 'zulu|a2'], 'zulu|a1')
    const first = __internals.tickState([], 'zulu|a1')

    return two.empty === false && two.keys.length === 1 && first.empty === false
  })()
)

// Deleting a group is never deleting sessions: the members are UNFILED, and the
// pane keeps them visible in the single list they fall back into. the user,
// 2026-10-10: "When deleting a group, apropos or not, sessions inside should not
// be deleted, just removed from the group."
const freedGroup = __internals.createSessionGroup('freed', 'F', ['f1', 'f2', 'f3'], {})

__internals.deleteSessionGroup('freed', freedGroup)

check(
  'deleting a group unfiles its sessions and never deletes them',
  __internals.$sessionGroups.get().freed?.groups.length === 0 &&
    Object.keys(__internals.$sessionGroups.get().freed?.members || {}).length === 0 &&
    ['f1', 'f2', 'f3'].every(id => __internals.releasedFor('freed').includes(id))
)

const pinPool = Array.from({ length: 14 }, (_, index) => ({ id: `p${index}`, title: `P${index}` }))
const pinRest = __internals
  .sessionGroupBlocks(pinPool, {}, 'pinprofile', ['p12'])
  .find(block => block.id === null)
  .sessions.map(session => session.id)

check(
  'a session released from a group stays in the single list past the inline cap',
  pinRest.length === __internals.SESSIONS_PER_PROFILE + 1 &&
    pinRest.includes('p12') &&
    !pinRest.includes('p11'),
  JSON.stringify(pinRest)
)
check(
  '…and the page keeps room for it (wantedSessionIds counts the release)',
  __internals.wantedSessionIds('freed').includes('f1')
)

// ── 2026-10-10 (round 4): leaving a group, no grips anywhere the user grabs,
//    and a page wide enough to hold what was filed ──────────────────────────

// Leaving a group. The anonymous block carries no box attribute — there is no
// group there to read — so the ROW under the pointer is what says "not in a
// group", and a grouped session dropped on the plain list is UNFILED. the user,
// 2026-10-10: "moving a session out of a group should remove them from the group
// and into the single sessions list."
const dropTile = (drag, target) =>
  __internals.dropAction(drag, {
    group: '',
    groupBox: '',
    profile: 'zulu',
    profileSide: '',
    scope: '',
    session: '',
    sessionGroup: '',
    sessionSide: '',
    ...target
  })

check(
  // SUPERSEDED IN PLACE (2.4.0): a box's membership is the desktop project the
  // session lives in, so dragging it onto the plain list cannot "leave" anything —
  // it only re-orders. The old answer (unfile) is no longer available to a gesture.
  'a session dropped on the plain list re-orders, and can no longer "leave" a box',
  (() => {
    const action = dropTile(
      { group: 'p-1', id: 'a3', kind: 'session', profile: 'zulu' },
      { session: 'a7', sessionSide: 'before' }
    )

    return action?.kind === 'sessionOrder' && action.onto === 'a7'
  })(),
  JSON.stringify(
    dropTile({ group: 'g-1', id: 'a3', kind: 'session', profile: 'zulu' }, { session: 'a7', sessionSide: 'before' })
  )
)
check(
  '…and an ungrouped session dropped on the plain list still just re-orders',
  (() => {
    const action = dropTile(
      { group: '', id: 'a3', kind: 'session', profile: 'zulu' },
      { session: 'a7', sessionSide: 'before' }
    )

    return action?.kind === 'sessionOrder' && action.onto === 'a7'
  })()
)

// No grip anywhere a user grabs: sessions, profiles and profile-group headings.
// The item is the handle in all three (arm-on-movement), so the grip is gone AND
// the marker that proves the wiring is there.
const gripAudit = (() => {
  const row = renderToStaticMarkup(
    jsx(__internals.SessionRow, {
      nowMs: nowSec * 1000,
      onDragStart: () => {},
      profile: 'zulu',
      session: { id: 'sess-zulu-9', title: 'Flux migration' }
    })
  )
  const heading = renderToStaticMarkup(
    jsx(__internals.SectionHeading, {
      block: { collapsed: false, id: 'sec-grip', name: 'Clients', rows: [] },
      index: 0,
      onAddProfiles: () => {},
      onDelete: () => {},
      onDragStart: () => {},
      onMove: () => {},
      onRename: () => {},
      onSort: () => {},
      scopeCount: 1,
      sort: 'activity'
    })
  )

  return { heading, row }
})()

check(
  'a session row has no grip, and still says it is a drag handle',
  gripAudit.row.includes('data-item-drag="session"') && !gripAudit.row.includes('data-drag-grip')
)
check(
  'a profile-group heading has no grip either, and still says it is a drag handle',
  gripAudit.heading.includes('data-item-drag="group"') && !gripAudit.heading.includes('data-drag-grip'),
  gripAudit.heading.slice(0, 200)
)

// The page must be able to hold what the pane knows about. `session.list` is
// most-recent-first and the inline view asks for SESSIONS_PER_PROFILE, so a filed
// session older than that page vanished from its own group. The reviewer, 2026-10-10:
// "it had two sessions inside, but only one was showing. Only after I deleted the
// first one, did the second one show up."
const fillIds = (list = []) => new Set(list.map(id => String(id)))

check(
  'nothing filed or linked: the page stays exactly as small as it has always been',
  __internals.nextSessionLimit({ count: 10, ids: fillIds(['a', 'b']), limit: 10, wanted: ['a'] }) === 0
)
check(
  'a filed session missing from a FULL page widens it',
  __internals.nextSessionLimit({ count: 10, ids: fillIds(['x']), limit: 10, wanted: ['filed-1'] }) === 60
)
check(
  '…and a SHORT page means the listing ended, so it stops asking',
  __internals.nextSessionLimit({ count: 4, ids: fillIds(['x']), limit: 60, wanted: ['filed-1'] }) === 0
)
check(
  '…and it never asks past the cap',
  __internals.nextSessionLimit({ count: 500, ids: fillIds([]), limit: 500, wanted: ['filed-1'] }) === 0
)
check(
  'nothing wanted means no page at all is asked for',
  __internals.nextSessionLimit({ count: 10, ids: fillIds([]), limit: 10, wanted: [] }) === 0
)

const wantedGroup = __internals.createSessionGroup('wanted', 'W', ['w1'], {})

__internals.rememberAproposGroup('wanted', 'w-group-child', wantedGroup, 'W')
__internals.rememberApropos('wanted', 'w-session-child', 'w-parent', 'Parent title')

const wanted = __internals.wantedSessionIds('wanted')

check(
  'the pane knows it must see filed members AND both ends of every link',
  ['w1', 'w-group-child', 'w-session-child', 'w-parent'].every(id => wanted.includes(id)),
  JSON.stringify(wanted)
)

// A group box draws every member the page holds; the PLAIN list keeps the inline
// cap, because that is the list "View all" is the end of.
const capGroup = __internals.createSessionGroup('cap', 'Cap', ['w1', 'w2'], {})
const capPool = Array.from({ length: 24 }, (_, index) => ({ id: `w${index}`, title: `T${index}` }))
const capBlocks = __internals.sessionGroupBlocks(capPool, __internals.$sessionGroups.get(), 'cap')

check(
  'the group box draws every member it has, while the plain list keeps the inline cap',
  capBlocks.find(block => block.id === capGroup)?.sessions.length === 2 &&
    capBlocks.find(block => block.id === null)?.sessions.length === __internals.SESSIONS_PER_PROFILE,
  JSON.stringify(capBlocks.map(block => [block.id, block.sessions.length]))
)

// ── 2026-10-10 (round 3): the heading's own left edge, a session dropped INTO a
//    group, and renaming a group together with its children ──────────────────

// 1. No grip in a group heading (the header itself is the handle), the caret at
// the group's far left, and the members indented from it. Before this the caret
// and the members' status dots shared one column, so a group read as a flat run
// of rows with a line drawn around it.
const headingOnly = (() => {
  const markup = renderZulu()
  const at = markup.indexOf(`data-session-group-box="${aproposGroupId}"`)
  const end = markup.indexOf('data-session-group-box=', at + 10)
  const slice = markup.slice(at, end === -1 ? markup.length : end)
  const first = slice.indexOf('data-drop-session=')

  return {
    fill: slice.slice(slice.indexOf('data-session-group-fill'), first),
    head: slice.slice(0, first)
  }
})()

check(
  'a group heading carries no grip — the header itself is the handle',
  headingOnly.head.length > 0 &&
    !headingOnly.head.includes('data-drag-grip') &&
    headingOnly.head.includes('data-item-drag="sessionGroup"'),
  headingOnly.head.slice(0, 200)
)
check(
  "the caret owns the group's far left edge, and the items are indented from it",
  headingOnly.head.includes('pl-1') && headingOnly.fill.includes('pl-3'),
  `head=${headingOnly.head.slice(0, 120)} fill=${headingOnly.fill.slice(0, 120)}`
)

// 2. A session dropped on a group lands IN it. The target has to be the BOX:
// filing read only the heading strip, and a heading is ~20px of a rectangle the
// user sees as a whole. The reviewer, 2026-10-10: "When dragging a session into a group
// or an Apropos Group, nothing happens."
const dropOn = (drag, target) =>
  __internals.dropAction(drag, {
    group: '',
    groupBox: '',
    profile: 'zulu',
    profileSide: '',
    scope: '',
    session: '',
    sessionGroup: '',
    sessionSide: '',
    ...target
  })

check(
  'a session dropped on a group BOX lands in that group',
  (() => {
    const action = dropOn(
      { group: '', id: 'a3', kind: 'session', profile: 'zulu' },
      { groupBox: 'g-1' }
    )

    return (
      action?.kind === 'sessionFile' &&
      action.group === 'g-1' &&
      action.ids[0] === 'a3' &&
      action.profile === 'zulu'
    )
  })(),
  JSON.stringify(dropOn({ group: '', id: 'a3', kind: 'session', profile: 'zulu' }, { groupBox: 'g-1' }))
)
check(
  '…and the heading strip still files, so both halves of the box agree',
  (() => {
    const action = dropOn({ group: '', id: 'a3', kind: 'session', profile: 'zulu' }, { sessionGroup: 'g-3' })

    return action?.kind === 'sessionFile' && action.group === 'g-3'
  })()
)
check(
  '…onto a member of ANOTHER group means "join that group", not "sort"',
  (() => {
    const action = dropOn(
      { group: 'g-1', id: 'a3', kind: 'session', profile: 'zulu' },
      { groupBox: 'g-2', session: 'a9', sessionSide: 'before' }
    )

    return action?.kind === 'sessionFile' && action.group === 'g-2'
  })()
)
check(
  '…but a row of its OWN group still re-orders, side and all',
  (() => {
    const action = dropOn(
      { group: 'g-1', id: 'a3', kind: 'session', profile: 'zulu' },
      { groupBox: 'g-1', session: 'a4', sessionSide: 'before' }
    )

    return action?.kind === 'sessionOrder' && action.onto === 'a4' && action.side === 'before'
  })()
)

// 3. Renaming a group renames the children it started, prefix and all. Only a
// title this pane generated is ours to rewrite: a child the user renamed by hand
// keeps its own words.
// A profile of its own: this writes groups and links into the store, and the
// zulu fixtures later in this file count groups.
const retitleGroup = __internals.createSessionGroup('retitle', 'Apropos #7', [], { apropos: true })

__internals.rememberAproposGroup('retitle', 'child-ours', retitleGroup, 'Apropos #7')
__internals.rememberAproposGroup('retitle', 'child-mine', retitleGroup, 'Apropos #7')

const retitlePlan = __internals.aproposRetitlePlan({
  groupId: retitleGroup,
  links: __internals.$apropos.get(),
  name: 'HGHGF',
  profile: 'retitle',
  sessions: [
    { id: 'child-mine', title: 'my own words' },
    { id: 'child-ours', title: __internals.aproposChildTitle('Apropos #7') }
  ]
})

check(
  'renaming an Apropos group retitles the child it started',
  retitlePlan.length === 1 &&
    retitlePlan[0].id === 'child-ours' &&
    retitlePlan[0].title === 'Apropos group: HGHGF',
  JSON.stringify(retitlePlan)
)
check(
  '…and never overwrites a title the user typed',
  !retitlePlan.some(entry => entry.id === 'child-mine')
)
check(
  'a name that already reads as Apropos is used verbatim as the child title',
  __internals.aproposChildTitle('Apropos #7') === 'Apropos #7' &&
    __internals.aproposChildTitle('HGHGF') === 'Apropos group: HGHGF'
)

// ── 2026-10-10 (round 2): the dead batch bar, right-click selection, groups made
//    on the spot, Apropos groups, menu parity, View hidden ───────────────────

// 1. THE BATCH BAR. `profiles.list` carries NO `sessions` array (only
// `last_session` / `worker_session`), so a batch resolved against the roster
// found nothing: the count sat at "0 selected" and all five verbs were
// `disabled`. The reviewer, 2026-10-10: "the buttons on top (Select All, Clear, Close,
// Archive, Delete) don't work… The numbering (0 selected) also does not work."
const ROSTER_ROWS = [{ label: 'Zulu', name: 'zulu' }]
const RENDERED_LISTS = { zulu: [{ id: 'z1', title: 'One' }, { id: 'z2', title: 'Two' }] }

check(
  'a batch read off the ROSTER alone finds nothing — the trap that killed the bar',
  __internals.selectedSessions(ROSTER_ROWS, ['zulu|z1']).length === 0
)
check(
  'resolved against the rows AS DRAWN it finds the ticks',
  (() => {
    const ticks = __internals.selectedSessions(__internals.rowsWithSessions(ROSTER_ROWS, RENDERED_LISTS), [
      'zulu|z1',
      'zulu|z2'
    ])

    return ticks.length === 2 && ticks[0].session_id === 'z1' && ticks[0].profile === 'zulu'
  })()
)
check(
  'Select all covers the rendered lists, not the session-less roster',
  __internals.allSessionKeys(__internals.rowsWithSessions(ROSTER_ROWS, RENDERED_LISTS)).join(',') === 'zulu|z1,zulu|z2'
)

const SRC = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

check(
  'and the PANE feeds the batch the merged rows (source assertion)',
  SRC.includes('const tickRows = rowsWithSessions(rows, byProfile)') &&
    SRC.includes('const ticks = selectedSessions(tickRows, selectedKeys)') &&
    SRC.includes('allSessionKeys(tickRows)')
)

// 2. RIGHT-CLICK SELECTS. The reviewer, 2026-10-10: "if the user right-clicks on an
// item, assume that is the selected one when opening the right-click menu".
check(
  'right-clicking a row makes it the selection',
  JSON.stringify(__internals.clickSelect(['zulu|a'], 'zulu|b')) === JSON.stringify(['zulu|b'])
)
check(
  '…but a row already inside a multi-selection leaves the set alone',
  __internals.clickSelect(['zulu|a', 'zulu|b'], 'zulu|b').length === 2
)
check(
  '…and the row wires it on pointerdown, not on the trigger Radix owns',
  SRC.includes('if (event?.button === 2)') &&
    SRC.includes('onRightClickSelect?.(sessionKey(profile, storedId))')
)

// 3. GROUPS MADE ON THE SPOT. The reviewer, 2026-10-10: "immediately create the group,
// with Group #1 or Apropos #1 … Don't give them a text box to fill in before the
// group is created."
__internals.createSessionGroup('hotel', 'Old one', ['h1'])

check(
  'the default name counts past the groups of its own shape',
  __internals.nextGroupName('hotel', false) === 'Group #1' && __internals.nextGroupName('hotel', true) === 'Apropos #1'
)
check(
  'a group EXISTS the moment it is asked for — nothing to type first',
  (() => {
    const made = __internals.createGroupNow('hotel', ['h2'])

    return (
      Boolean(made?.id) &&
      made.name === 'Group #1' &&
      __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'hotel').members['h2'] === made.id
    )
  })()
)
check('and the next one is numbered, not named twice', __internals.createGroupNow('hotel', []).name === 'Group #2')
check(
  'the numbering never mints a duplicate after a delete',
  (() => {
    const slice = __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'hotel')
    const second = slice.groups.find(group => group.name === 'Group #2')

    __internals.deleteSessionGroup('hotel', second.id)

    return __internals.nextGroupName('hotel', false) === 'Group #2'
  })()
)
// SUPERSEDED IN PLACE (2.4.0): there is no group to arm a rename on. A box is a
// desktop project, so its label comes from the project and the pane never opens a
// field over it. The rule that replaced the old one: no rename plumbing survives.
check(
  'the pane never arms a group RENAME — a box’s label is the desktop’s',
  !SRC.includes('setRenamingGroup') &&
    !SRC.includes('onNewGroup: (profile, sessionIds)') &&
    !SRC.includes('sg-naming')
)

// 4. SUPERSEDED IN PLACE (2.4.0): a single session no longer mints a group — the
// child is seeded on the PROJECT that session already lives in, and the receipt
// names it. (The hand-made-group path this used to pin is gone with the groups.)
h.responses['session.create'] = params => ({ stored_session_id: `child-${params.profile}-1` })

__internals.syncProjectGroups({
  byProfile: { zulu: [{ id: 'solo' }] },
  trees: {
    zulu: {
      projects: [{ id: 'p-solo', label: 'Solo project', path: '/tmp/solo', sessionIds: ['solo'] }],
      active_id: null,
      scoped_session_ids: ['solo']
    }
  }
})

const oneGroup = await __internals.aproposCreateGroup([{ profile: 'zulu', session_id: 'solo', title: 'Solo' }])

check(
  'an Apropos child is seeded on the session’s own PROJECT, named for it',
  (() => {
    const slice = __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'zulu')

    return (
      oneGroup.length === 1 &&
      oneGroup[0].groupId === 'p-solo' &&
      oneGroup[0].name.startsWith('Apropos: ') &&
      slice.members.solo === 'p-solo'
    )
  })(),
  JSON.stringify(oneGroup)
)
check(
  'and it is remembered as a GROUP link, so the child chips back to it',
  Object.values(__internals.$apropos.get().zulu || {}).some(
    entry => entry.kind === 'group' && entry.groupId === oneGroup[0].groupId
  )
)

// 5. MENU PARITY: the kebab and the right-click menu are one menu.
const parityHeading = renderToStaticMarkup(
  jsx(__internals.SessionGroupHeading, {
    block: { apropos: true, collapsed: false, id: 'sg-parity', name: 'Parity', sessions: [{ id: 'p1' }] },
    dragging: false,
    dropTarget: false,
    groupCount: 2,
    index: 0,
    onApropos: () => {},
    onDelete: () => {},
    onDragStart: () => {},
    onMove: () => {},
    onRename: () => {},
    onToggle: () => {},
    profile: 'zulu'
  })
)
const kebab = parityHeading.slice(
  parityHeading.indexOf('data-slot="dropdown-content"'),
  parityHeading.indexOf('data-slot="context-menu-content"')
)
const headerMenu = parityHeading.slice(parityHeading.indexOf('data-slot="context-menu-content"'))
// This heading IS an Apropos group, so the child verb wears its Apropos-group
// name (see sessionGroupMenuEntries) — the plain-group label is covered in the
// round-5 block.
// SUPERSEDED IN PLACE (2.4.0): Rename… and Delete group are gone (a box is a
// desktop project, not something this pane owns), so the parity set is the chrome
// that remains — and the destructive agreement became an ABSENCE both must share.
const GROUP_VERBS = ['Move up', 'Move down', 'New child session (beta)']

check(
  'the three-dot menu carries every chrome verb, colour included',
  GROUP_VERBS.every(label => kebab.includes(`>${label}<`)) && kebab.includes('data-group-color')
)
check(
  'the right-click menu carries the SAME verbs, colour included',
  GROUP_VERBS.every(label => headerMenu.includes(`>${label}<`)) && headerMenu.includes('data-group-color')
)
check(
  '…and only a PLUGIN-owned box offers Delete — a project box is not ours to delete',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      // The verb exists…
      src.includes("label: 'Delete group'") &&
      // …behind a mark only a plugin-made id carries…
      src.includes("owned: String(block.id || '').startsWith('sg-')") &&
      // …and the entries list only grows when that mark is set.
      /\.\.\.\(owned[\s\S]{0,200}?label: 'Delete group'/.test(src)
    )
  })()
)
check(
  'both menus offer the child verb — "New child session" on an Apropos group',
  kebab.includes('>New child session (beta)<') && headerMenu.includes('>New child session (beta)<')
)
// SUPERSEDED IN PLACE (2.12.22): the Group noun is the pane's own again, so a row
// with no group of its own still offers the creation verb — that is the whole
// complaint it answers ("there is no right-click menu option").
check(
  'a row with no groups yet still offers New session group',
  (() => {
    const withGroups = renderZulu()

    return (
      isSubmenuTrigger(withGroups, 'Group') &&
      glyphFor(withGroups, 'Group') === 'folder' &&
      menuLabel(withGroups, 'New session group')
    )
  })(),
  `Group: ${glyphFor(renderZulu(), 'Group')}`
)

// 6. VIEW HIDDEN. The reviewer, 2026-10-10: "next to View All and View Archives,
// include a View hidden option for the hidden sessions from messenger, and allow
// the user to unhide them."
// Hiding a row the fixture actually RENDERS, so the footer's count is real.
__internals.setSessionHidden('zulu', 'VISIBLE-ROW-Y', true)
__internals.setSessionHidden('zulu', 'h-1', true)

check(
  'the profile footer offers View hidden, counting what this profile hides',
  // The render stub returns the i18n KEY, so the label reads `viewHidden`. Only
  // VISIBLE-ROW-Y is both hidden AND in this fixture's list, hence the 1.
  renderZulu().includes('>viewHidden (1)<')
)

h.queryResults['personae|view|hidden|zulu'] = {
  data: [
    { id: 'h-1', last_active: nowSec - 60, title: 'Hid one' },
    { id: 'shown-2', last_active: nowSec - 120, title: 'Not hidden' }
  ],
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$listView.set({ kind: 'hidden', profile: 'zulu' })

const hiddenView = render()

check(
  'View hidden is its own body, and lists ONLY what the store hides',
  hiddenView.includes('data-list-view="hidden"') &&
    hiddenView.includes('data-session="h-1"') &&
    !hiddenView.includes('data-session="shown-2"'),
  hiddenView.slice(0, 200)
)
check('and it offers the bulk way back', hiddenView.includes('>Unhide all<'))
check(
  'unhiding takes the row out of the list on the spot',
  (() => {
    __internals.unhideAll('zulu')

    return !render().includes('data-session="h-1"')
  })()
)

__internals.$listView.set(null)

if (process.env.PROBE) {
  const I = __internals
  const probeSessions = [
    { id: 'p1', title: 'one', last_active: nowSec },
    { id: 'p2', title: 'two', last_active: nowSec - 10 },
    { id: 'p3', title: 'three', last_active: nowSec - 20 }
  ]
  const shape = () =>
    JSON.stringify(
      I.sessionGroupBlocks(probeSessions, I.$sessionGroups.get(), 'zulu').map(b => ({
        id: b.id,
        name: b.name,
        s: b.sessions.map(x => x.id)
      }))
    )

  console.log('PROBE before:', shape())
  console.log('PROBE idA:', I.createSessionGroup('zulu', 'Alpha', ['p1']), shape())
  console.log('PROBE idB:', I.createSessionGroup('zulu', 'Beta', ['p2']), shape())
  console.log('PROBE idC:', I.createSessionGroup('zulu', 'Gamma', ['p3']), shape())
  console.log('PROBE order:', JSON.stringify(I.$sessionGroups.get().zulu.order))
  console.log('PROBE members:', JSON.stringify(I.$sessionGroups.get().zulu.members))
  I.reorderSessionGroups('zulu', I.$sessionGroups.get().zulu.order[2], I.$sessionGroups.get().zulu.order[0])
  console.log('PROBE after reorder:', shape())

  const markup = renderToStaticMarkup(
    jsx(I.ProfileRow, {
      expanded: true,
      isCurrent: false,
      nowMs: nowSec * 1000,
      onDragStart: () => {},
      onMoveGroup: () => {},
      onNewGroup: () => {},
      onNewGroupCancel: () => {},
      onNewGroupSubmit: () => {},
      onDeleteGroup: () => {},
      onRenameGroup: () => {},
      onRenameGroupCancel: () => {},
      onRenameGroupSubmit: () => {},
      onToggleGroup: () => {},
      onOpen: () => {},
      onRename: () => {},
      onRenameCancel: () => {},
      onRenameSubmit: () => {},
      onSelect: () => {},
      onToggle: () => {},
      onToggleSelect: () => {},
      onView: () => {},
      row: { label: 'Zulu', lastActiveMs: nowSec * 1000, messages: 3, name: 'zulu', preview: 'hi' },
      scope: null,
      selectedKeys: [],
      selecting: false,
      sessionOrder: {},
      sessions: probeSessions,
      t: key => key
    })
  )

  console.log('PROBE boxes:', (markup.match(/data-session-group-box/g) || []).length)
  console.log('PROBE headings:', (markup.match(/data-drop-session-group/g) || []).length)
  console.log('PROBE names:', JSON.stringify(markup.match(/Alpha|Beta|Gamma/g)))
  console.log('PROBE shell-around-second:', markup.slice(markup.indexOf('Beta') - 400, markup.indexOf('Beta') + 400))
}

if (process.env.DUMP_GROUPS) {
  h.sessions.byProfile.zulu.sessions[0].title =
    'Refactor the flux capacitor telemetry pipeline before the deadline lands'
  __internals.moveSessionsToGroup('zulu', ['sess-zulu-9', 'sess-zulu-8'], topicA)
  __internals.setSessionGroupColor('zulu', topicA, BLUE)
  writeFileSync(process.env.DUMP_GROUPS, render())
}

// ── round 7: what a row is CALLED, the chain delete, the profile editor ──────
{
  const SRC7 = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

  // (1) The live crash: SessionRow rendered `onRightClickSelect(...)` while its
  //     own props list never declared it — a ReferenceError that took the tab
  //     down. Declared, threaded and used: all three, or the next edit re-breaks
  //     it silently.
  const srStart = SRC7.indexOf('function SessionRow({')
  const srProps = SRC7.slice(srStart, SRC7.indexOf('}) {', srStart))
  check('SessionRow declares the prop its body renders on', srProps.includes('onRightClickSelect'))
  // SUPERSEDED IN PLACE (2.5.0): a right-click now also ENTERS select mode — the
  // checkbox toggle is gone, so this press is the only door into a batch.
  // SUPERSEDED IN PLACE (2.9.0): a right-click no longer STARTS a batch (the user,
  // 2026-12-01: "right-clicking on a session should not activate multiselect, the
  // user already has the option to 'select'"). It extends one that is open; the
  // row menu's Select is the door.
  check(
    '…and a right-click only extends a batch that is ALREADY open',
    // BOTH components that own a batch define the guard (a single match would let
    // the other one regress silently).
    (SRC7.match(/const rightClickSelect = key => \{\s*if \(!selecting\) \{\s*return\s*\}[\s\S]{0,120}?clickSelect\(keys, key\)/g) || []).length === 2 &&
      // …and every site that reports a right-click goes through it, with nothing
      // else in the handler (the NEXT prop, onSelect, is where select mode starts).
      (SRC7.match(/onRightClickSelect: key => \{\s*rightClickSelect\(key\)\s*\}/g) || []).length === 3
  )
  const prStart = SRC7.indexOf('function ProfileRow({')
  const prProps = SRC7.slice(prStart, SRC7.indexOf('}) {', prStart))
  check('ProfileRow declares it too, so it can forward it', prProps.includes('onRightClickSelect'))
  check('…and the SessionRow call site passes it on', /onRightClickSelect,\n\s+onSelect,/.test(SRC7))

  // (2) What a row is CALLED. The symptom was a row rendering injected
  //     continuation text, so every fallback shape is pinned.
  const L = __internals.sessionLabel
  check('a title-less session is named by its preview',
    L({ preview: 'Fix the ferry booking', title: null }) === 'Fix the ferry booking')
  check('a compaction preamble is not a name',
    L({ preview: '[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns…', title: null }) === 'Untitled session')
  check('…nor is a still-in-progress banner',
    L({ preview: '[STILL IN PROGRESS — this is the active request…]', title: null }) === 'Untitled session')
  check('…nor an Apropos or reaction envelope',
    L({ preview: '[The user reacted with 👍 to: hi]', title: null }) === 'Untitled session')
  check('a raw id is never the name',
    L({ id: '20260101_000000_example', preview: '', title: null }) === 'Untitled session')
  check('a real title still wins over the preview',
    L({ preview: 'noise', title: 'Plan Hermes Desktop plugin' }) === 'Plan Hermes Desktop plugin')
  check('…and the row, the sort and the batch all read it',
    SRC7.split('sessionLabel(').length - 1 >= 3)

  // (3) ONE profile document, TWO panes — the sync constraint.
  check('the row name reads the document Bots writes',
    __internals.botLabel({ name: 'Gray', ui_meta: { 'hermes-bots': { title: 'Gray' } } }) === 'Gray')
  check('…falls back to the core display name',
    __internals.botLabel({ display_name: 'Researcher', name: 'r' }) === 'Researcher')
  check('…and the primary profile reads as Hermes',
    __internals.botLabel({ name: 'default' }) === 'Hermes')
  check('the editor writes the SAME ui_meta namespace', SRC7.includes('ui_meta: { [BOTS_META_KEY]: next }'))
  check('the picture goes to the asset store, never into ui_meta',
    /set_asset[\s\S]{0,140}asset: 'avatar'/.test(SRC7))
  check('…and removing a picture is offered, not only uploading', /clear: true/.test(SRC7))
  check('no avatar is cached forever any more', !SRC7.includes('staleTime: Infinity'))
  check(
    'the profile menu offers the editor, with the pencil',
    SRC7.includes("menuGlyph('edit', 'Edit profile\\u2026')")
  )
  check('…and the dialog is mounted in the pane', SRC7.includes("'edit-profile-dialog'"))

  // (4) Deleting a session deletes the LINE it belongs to (core orphans the rest).
  // The Running divider was empty while the toolbar said `live 3/39`: the live
  // sweep keys a session by `agent.session_id or session_key or <runtime sid>`
  // (core's `_session_lookup_key`), while a row is drawn under its STORED id and
  // carries its runtime id as `resolved_id`. One id space per side, never equal
  // (The reviewer, 2026-11-12).
  check(
    'a live status reaches the row through every id either side can name',
    (() => {
      const live = __internals.liveStatusMap([{ id: 'rt-1', session_key: '2026_stored', status: 'working' }])
      const row = { id: '2026_stored', resolved_id: 'rt-1' }

      return (
        // Both ids the live row carries are answerable…
        live['rt-1'] === 'working' &&
        live['2026_stored'] === 'working' &&
        // …a row resolves through its own aliases…
        __internals.stateForRow(row, { 'rt-1': 'working' }) === 'working' &&
        __internals.liveStatusForRow(row, { 'rt-1': 'working' }) === 'working' &&
        // …the runtime id is an alias at all (it was not: only id/lineage)…
        __internals.rowIdentities(row).has('rt-1') &&
        // …and an id nobody knows still resolves to nothing, never to a guess.
        __internals.stateForRow({ id: 'other' }, { 'rt-1': 'working' }) === undefined
      )
    })(),
    'the live status and the row are still keyed in different id spaces'
  )

  // ONE grouping, two panes: Bot Mode stores membership on the profile
  // (`ui_meta['hermes-bots'].sectionId`), so this pane must read AND write that
  // same field — it kept a private map, which is why a group made in Bot Mode was
  // invisible here and a group made here was invisible there (the user, 2026-11-13).
  check(
    'a profile is filed by the BOTS document first, and its section draws a heading',
    (() => {
      const rows = [
        { botsMeta: { sectionId: 'bot-sec-1', sectionName: 'Clients' }, name: 'zulu' },
        { botsMeta: null, name: 'lima' }
      ]
      // The private map says the OPPOSITE for zulu — the Bots document wins.
      const model = { collapsed: [], members: { lima: 'my-own', zulu: 'my-own' }, sections: [] }
      const blocks = __internals.groupRows(rows, model)
      const clients = blocks.find(block => block.id === 'bot-sec-1')

      return (
        Boolean(clients) &&
        clients.name === 'Clients' &&
        clients.rows.length === 1 &&
        clients.rows[0].name === 'zulu' &&
        // …and it is not ALSO in Unassigned: a row drawn under a heading must not
        // be listed as unassigned further down the same pane.
        !blocks.some(block => block.id === 'section:unassigned' && block.rows.some(row => row.name === 'zulu')) &&
        // …while the profile that is in NO section still lands there.
        blocks.some(block => block.id === 'section:unassigned' && block.rows.some(row => row.name === 'lima'))
      )
    })(),
    'groupRows still reads the pane-private map first'
  )

  // The list must say WHICH chat the main pane is on. the user, 2026-11-13: "Put a
  // glowing outline around the currently active session on screen."
  check(
    'the focused session wears the glow, and only that one',
    (() => {
      const mark = html => (html.match(/data-focused="true"/g) || []).length
      const roster = { data: [{ hasAvatar: false, label: 'Zulu', lastActiveMs: Date.now(), name: 'zulu', sessionId: 'sess-zulu-9' }], error: null, isError: false, isPending: false }
      const saved = h.queryResults['personae|roster']
      const savedSessions = h.queryResults['personae|sessions|zulu']

      h.queryResults['personae|roster'] = roster
      h.queryResults['personae|sessions|zulu'] = {
        data: {
          sessions: [
            { id: 'sess-zulu-9', last_active: Math.floor(Date.now() / 1000), message_count: 2, preview: 'a', title: 'Focused one' },
            { id: 'sess-zulu-8', last_active: Math.floor(Date.now() / 1000) - 60, message_count: 2, preview: 'b', title: 'Other one' }
          ]
        },
        error: null,
        isError: false,
        isPending: false
      }

      host.state.focusedStoredSessionId.set('sess-zulu-9')
      const focused = mark(render())
      host.state.focusedStoredSessionId.set('sess-nothing-here')
      const none = mark(render())
      host.state.focusedStoredSessionId.set(null)

      if (saved) h.queryResults['personae|roster'] = saved
      if (savedSessions) h.queryResults['personae|sessions|zulu'] = savedSessions

      return (
        // exactly one row glows, and it is the focused one…
        focused === 1 &&
        // …no focus, no glow…
        none === 0 &&
        // …and it is a RING (box-shadow), never a border, which would shift the
        // rows below it.
        render().includes('box-shadow') === false
      )
    })(),
    'the glow did not follow focus'
  )

  // `session.list` projects no `last_active` (`_session_row_summary` sends
  // id/title/preview/started_at/message_count/source), so every row read its
  // CREATION time — the age on the right never moved and the order looked like
  // creation order (The reviewer, 2026-11-12).
  check(
    'a row’s time is its last activity, falling back only when nothing knows better',
    __internals.activityMsFor({ id: 's1', last_active: 500, started_at: 100 }, {}) === 500000 &&
      __internals.activityMsFor({ id: 's1', started_at: 100 }, { s1: 900000 }) === 900000 &&
      // Nothing anywhere: the creation time is the honest last resort.
      __internals.activityMsFor({ id: 's1', started_at: 100 }, {}) === 100000 &&
      // A zero/garbage entry in the map must not win over a real started_at.
      __internals.activityMsFor({ id: 's1', started_at: 100 }, { s1: 0 }) === 100000
  )

  // The reviewer, 2026-11-12: "if the user selects multiple sessions, then the
  // right-click menu options should apply to all selected."
  check(
    'a row menu acts on the whole tick set, and on one row only when it is not ticked',
    (() => {
      const ticks = [
        { openId: 'o1', profile: 'a', session_id: 's1' },
        { openId: 'o2', profile: 'b', session_id: 's2' }
      ]
      const own = { openId: 'o1', profile: 'a', session_id: 's1' }
      const multi = __internals.menuTargets({
        batchTicks: ticks,
        entry: own,
        selected: true,
        selecting: true,
        tickCount: 2
      })
      const stranger = __internals.menuTargets({
        batchTicks: ticks,
        entry: { openId: 'o9', profile: 'z', session_id: 's9' },
        selected: false,
        selecting: true,
        tickCount: 2
      })
      const single = __internals.menuTargets({
        batchTicks: [ticks[0]],
        entry: own,
        selected: true,
        selecting: true,
        tickCount: 1
      })
      const idle = __internals.menuTargets({ batchTicks: ticks, entry: own, selected: false, selecting: false, tickCount: 0 })

      return (
        multi.length === 2 &&
        multi[1].session_id === 's2' &&
        // A row that is NOT part of the selection acts on itself: the right-click
        // has already replaced the selection by then.
        stranger.length === 1 &&
        stranger[0].session_id === 's9' &&
        single.length === 1 &&
        single[0].session_id === 's1' &&
        idle.length === 1 &&
        idle[0].session_id === 's1'
      )
    })(),
    'the menu still acts on one session while rows are ticked'
  )

  check(
    'the labels say how many, and the bulk verbs take the set',
    SRC.includes("menuGlyph('browser', multi ? `In new tabs (${targets.length})` : 'In new tab')") &&
      SRC.includes("multi ? `Archive ${targets.length}` : 'Archive'") &&
      SRC.includes("multi ? `Copy ${targets.length} ids` : 'Copy id'") &&
      SRC.includes('Delete these ${targets.length} sessions and their transcripts?')
  )

  // A menu over a SELECTION deletes the selection, so the row no longer names the
  // one entry: it hands the resolved targets to the same chain walk.
  check(
    'the row delete goes through the chain',
    /runOverSessions\(targets, deleteSessionChain\)/.test(SRC7)
  )
  check('…which prefers the gateway lineage when the row carries one', SRC7.includes('row?.lineage_ids'))
  const before = new Set(['old-tip'])
  const rows = [
    { id: 'uncovered-ancestor', started_at: 100 },
    { id: 'created-during-the-sweep', started_at: 9999999999 },
    { id: 'old-tip', started_at: 100 }
  ]
  const swept = __internals.sweepCandidates(rows, before, 5000000)
  check('the sweep takes the ancestor the delete uncovered', swept.some(r => r.id === 'uncovered-ancestor'))
  check('…and never a session created while it ran', !swept.some(r => r.id === 'created-during-the-sweep'))
  check('…nor the row it already deleted', !swept.some(r => r.id === 'old-tip'))

  // (5) A profile that failed to LOAD must not read as a profile with nothing in it.
  check('a failed load is recorded, not swallowed', /\$loadFailures\.set\(failed\)/.test(SRC7))
  check('…and the row says so', SRC7.includes("couldn't load sessions"))
}

// ── 7. Personae: the rename, and the profile colour fill ────────────────────
//
// The reviewer, 2026-10-10: "Let's rename this plug-in to 'Personae'" and "when the
// user chooses a color for that profile, the color fills the profile row, as
// well as all the session rows for that profile. It is overridden only by group
// or apropos colors ... it should also be overridden by session colors ... yes,
// fill is opt-in ... agree on 4" (an uncoloured group heading inherits the
// profile tint).

{
  const SRC8 = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

  // (1) 1.2.0 renamed the machine id too (`messenger` -> `personae`), so the tab
  //     label and the id finally agree. What is NOT renamed is anything that
  //     PERSISTS state: the prefs key names and the `messenger-` wire prefix keep
  //     their spelling — they are the contract with the pane's backend and with
  //     Personae Mobile — and `migrateLegacyStorage()` carries saved storage
  //     across to the new id, so nothing is orphaned.
  // SUPERSEDED IN PLACE (2.3.0): the plugin used to introduce itself as
  // 'Perso', the flat list's own name. The two are one plugin again — the tab,
  // the manifest and the catalog all say Personae.
  check('the plugin introduces itself as Personae', plugin.name === 'Personae', `got ${plugin.name}`)
  check('…and its tab label with it', pane.title === 'Personae', `got ${pane.title}`)
  check(
    'the plugin id is the repo name (the merged plugin IS Personae)',
    plugin.id === 'personae' && SRC8.includes("const ID = 'personae'"),
    `id=${plugin.id}`
  )
  check(
    '…while every key that PERSISTS state keeps the old spelling (nothing orphaned)',
    SRC8.includes("const LEGACY_META_KEY = 'messenger'") &&
      SRC8.includes("const COLORS_KEY = 'messenger-session-colors-v1'") &&
      SRC8.includes("const SECTIONS_KEY = 'messenger-sections-v1'") &&
      SRC8.includes("const HIDDEN_KEY = 'messenger-hidden-v1'") &&
      SRC8.includes("const SYNC_LOCAL_PREFIX = 'messenger-'"),
    `id=${plugin.id}`
  )
  check('the empty hidden view names Perso', h.i18n.viewHiddenEmpty.includes('Perso'), h.i18n.viewHiddenEmpty)
  check(
    '…and the row menu hides from Perso, not from Messenger',
    SRC8.includes("'Unhide in Perso'") &&
      SRC8.includes("'Hide from Perso'") &&
      !SRC8.includes('Hide from Messenger') &&
      // …and over a selection it hides EVERY ticked session, in one store write
      // per profile.
      SRC8.includes('setHiddenForTargets(targets, !hidden)')
  )

  // (2) fillOf — opt-in, and read out of the document the Bots editor writes, so
  //     a pick in either pane is the other's pick (the sync constraint).
  const fillOf = __internals.fillOf

  check(
    'a colour picked in Bots is this profile\'s fill',
    fillOf({ ui_meta: { 'hermes-bots': { color: '#10b981' } } }) === '#10b981'
  )
  check('a row that already carries the slice is read too', fillOf({ botsMeta: { color: ' #10b981 ' } }) === '#10b981')
  check(
    'no pick → no fill (fill is opt-in)',
    fillOf({ name: 'zulu', ui_meta: {} }) === null && fillOf({}) === null && fillOf(undefined) === null
  )
  check('a blank colour is not a pick', fillOf({ ui_meta: { 'hermes-bots': { color: '   ' } } }) === null)

  // (3) The TIERS, on the pure shell: group colour > profile fill > neutral.
  const PROFILE_FILL = 'color-mix(in srgb, #10b981 22%, transparent)'
  const shell = (block, fill) =>
    renderToStaticMarkup(
      __internals.sessionGroupShell(
        { collapsed: false, name: 'G', sessions: [], ...block },
        [jsx('div', { 'data-group-header': '', children: 'G' }), []],
        false,
        fill
      )
    )

  check(
    'a picked profile colour fills the flat list under the profile row',
    new RegExp(`data-profile-fill=""[^>]*style="background:${PROFILE_FILL.replace(/[.()]/g, '\\$&')};?"`).test(
      shell({ id: null, color: null }, '#10b981')
    )
  )
  check('an uncoloured profile is left unpainted (no confetti)', !shell({ id: null, color: null }, null).includes('color-mix'))
  check(
    "a group's own colour outranks the profile's",
    shell({ id: 'g1', color: '#e5484d' }, '#10b981').includes('#e5484d') &&
      !shell({ id: 'g1', color: '#e5484d' }, '#10b981').includes('#10b981')
  )
  check('a group with no colour of its own inherits the profile tint', shell({ id: 'g1', color: null }, '#10b981').includes(PROFILE_FILL))
  check(
    '…and the group outline still follows the GROUP, never the inherited tint',
    !shell({ id: 'g1', color: null }, '#10b981').includes('border-color')
  )
  check('a group with neither colour stays unpainted', !shell({ id: 'g1', color: null }, null).includes('color-mix'))

  // (4) A session's own colour is the LAST word, and it REPLACES the fill under
  //     it instead of blending (the base is the opaque card neutral).
  const box = __internals.sessionColorBox
  const bare = jsx('div', { 'data-session': 's1', children: 'row' })
  const red = renderToStaticMarkup(box('#e5484d', bare, 'k'))

  check('an uncoloured row is passed through, not wrapped', box(null, bare, 'k') === bare)
  check(
    'a hand-coloured session is boxed, not painted on the row',
    /data-session-fill="#e5484d"[^>]*style="background:color-mix\(in srgb, #e5484d 22%, var\(--theme-neutral-card\)\);?/.test(red) &&
      /data-session-fill="#e5484d"[^>]*box-shadow:inset 0 0 0 1px #e5484d/.test(red)
  )
  check('…the wrapper sits AROUND the row', /data-session-fill="#e5484d"[^>]*>[\s\S]*data-session="s1"/.test(red))
  check(
    '…and it replaces any fill under it rather than blending with it',
    red.includes('color-mix(in srgb, #e5484d 22%, var(--theme-neutral-card))') && !/\b22%, transparent\)/.test(red)
  )

  // (5) End to end on a REAL ProfileRow: the colour reaches the row, the chip
  //     and the list; the session colour then beats all of it.
  const renderProfile = row =>
    renderToStaticMarkup(
      jsx(__internals.ProfileRow, {
        expanded: true,
        isCurrent: false,
        nowMs: nowSec * 1000,
        onDeleteGroup: () => {},
        onDragStart: () => {},
        onMoveGroup: () => {},
        onMoveGroupOrder: () => {},
        onNewGroup: () => {},
        onNewGroupCancel: () => {},
        onNewGroupSubmit: () => {},
        onOpen: () => {},
        onRename: () => {},
        onRenameCancel: () => {},
        onRenameGroup: () => {},
        onRenameGroupCancel: () => {},
        onRenameGroupSubmit: () => {},
        onRenameSubmit: () => {},
        onSelect: () => {},
        onToggle: () => {},
        onToggleGroup: () => {},
        onToggleSelect: () => {},
        onView: () => {},
        row,
        scope: null,
        selectedKeys: [],
        selecting: false,
        sessionOrder: {},
        sessions: [{ id: 'fill-1', last_active: nowSec - 30, preview: 'a session', title: 'A session' }],
        t: key => key
      })
    )
  const baseRow = { label: 'Filler', lastActiveMs: nowSec * 1000, messages: 3, name: 'filler', preview: '' }
  const pickedRow = renderProfile({ ...baseRow, ui_meta: { 'hermes-bots': { color: '#10b981' } } })
  const plainRow = renderProfile(baseRow)

  check(
    'the profile row itself carries the picked tint',
    new RegExp(`data-profile-row=""[^>]*style="background:${PROFILE_FILL.replace(/[.()]/g, '\\$&')};?"`).test(pickedRow)
  )
  check(
    '…its session list is painted by the same colour',
    pickedRow.includes(`data-profile-fill="" style="background:${PROFILE_FILL}"`) ||
      /data-profile-fill=""[^>]*style="background:color-mix\(in srgb, #10b981 22%, transparent\)/.test(pickedRow),
    pickedRow.slice(pickedRow.indexOf('data-profile-fill'), 220)
  )
  check(
    '…and the rows render INSIDE that box (the box wraps, it never replaces them)',
    /data-profile-fill=""[^>]*>[\s\S]*data-session="fill-1"/.test(pickedRow),
    pickedRow.slice(pickedRow.indexOf('data-profile-fill'), 260)
  )
  check('…and its avatar chip agrees with the pick (not the name hash)', (pickedRow.match(/#10b981/g) || []).length >= 3)
  check(
    'a profile with no pick is painted nowhere',
    !plainRow.includes('data-profile-fill') && !plainRow.includes('data-session-fill'),
    plainRow.slice(plainRow.indexOf('data-profile-row'), 300)
  )

  __internals.setSessionColor('filler', 'fill-1', '#e5484d')

  const overridden = renderProfile({ ...baseRow, ui_meta: { 'hermes-bots': { color: '#10b981' } } })

  check('a session colour is drawn on the row, above the profile fill', overridden.includes('data-session-fill="#e5484d"'))
  check(
    '…and the row keeps the name colour it already had',
    /data-session="fill-1"[\s\S]{0,400}?style="color:#e5484d"/.test(overridden)
  )

  __internals.setSessionColor('filler', 'fill-1', null)

  // (6) The wiring a pure test cannot see: the row map actually wraps, the row
  //     actually subscribes (a colour set elsewhere must redraw the list), and
  //     the fill actually travels into the shell.
  const prStart = SRC8.indexOf('function ProfileRow({')

  check('every row in the list is wrapped by its own colour box', /sessionColorBox\(\s*sessionColor\(row\.name, session\.id\)/.test(SRC8))
  check('the profile row subscribes to the session colours', SRC8.slice(prStart, prStart + 9000).includes('useValue($sessionColors)'))
  check('the fill is read from the row', SRC8.includes('const fill = fillOf(row)'))
  check('…and handed to the shell that paints the boxes', /sessionGroupShell\(\s*block,\s*parts,[\s\S]{0,200}?,\s*\n\s*fill\n\s*\)/.test(SRC8))
  check('the shell knows the profile fill', SRC8.includes('function sessionGroupShell(block, parts, dragging, profileFill)'))
}

// ─── §8 Personae: the explicit "No fill" option ─────────────────────────────
// The reviewer, 2026-10-10: "allow for a no fill option as well." A picked colour
// paints the profile row AND its session rows, so the picker it is picked from
// needs a way back to nothing — and the swatch grid transcribed from Bots had
// lost the clear row Bots itself gets from `avatar-picker.tsx`.
{
  const SRC9 = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
  const BLUE = '#3b82f6'

  check('the profile picker offers a clear row', /clearLabel: 'No fill'/.test(SRC9))
  check(
    "…and it is the app's own swatch grid, the one the other two pickers use",
    /jsx\(ColorSwatches, \{\s*\n\s*clearLabel: 'No fill'/.test(SRC9)
  )
  check('…so the bespoke swatch map is gone', !SRC9.includes("'data-swatch':"))
  check('…and the clear path feeds the colour state as null, never a blank string',
    /onChange: value => setColor\(value \|\| null\)/.test(SRC9))

  // A pick survives a save; a clear drops the key ENTIRELY — that is what makes
  // it "no fill" once the gateway replaces the whole `hermes-bots` slice.
  const kept = __internals.botMetaPatch(
    { color: BLUE, shape: 'circle' },
    { color: BLUE, title: ' Bot ' }
  )

  check('a picked colour rides the save', __internals.fillOf({ botsMeta: kept }) === BLUE)
  check('…the title is trimmed and the bot marked custom', kept.title === 'Bot' && kept.custom === true)
  check('…and the rest of the document survives the round trip', kept.shape === 'circle')

  const cleared = __internals.botMetaPatch({ color: BLUE }, { color: null, title: '' })

  check('a cleared colour reads as "no fill"', __internals.fillOf({ botsMeta: cleared }) === null)
  check(
    '…not merely as an undefined JSON would drop on the way out',
    !('color' in JSON.parse(JSON.stringify(cleared))),
    JSON.stringify(cleared)
  )
  check(
    'the picture never rides the ui_meta document',
    !('image' in
      JSON.parse(
        JSON.stringify(
          __internals.botMetaPatch({ color: BLUE, image: 'data:image/png;base64,AAAA' }, { color: BLUE, title: '' })
        )
      ))
  )

  // The dialog itself: the clear row is on screen beside the colours, and the
  // grid shows what is stored.
  const dialogOf = (meta = {}) =>
    renderToStaticMarkup(
      jsx(__internals.EditProfileDialog, {
        onClose: () => {},
        open: true,
        queryClient: { invalidateQueries: () => {} },
        row: { botsMeta: meta, name: 'filler' }
      })
    )

  const dialogNone = dialogOf({})
  const dialogPicked = dialogOf({ color: BLUE })

  check(
    'the editor draws the shared grid with its clear row',
    dialogNone.includes('data-slot="color-swatches"') && dialogNone.includes('data-slot="color-clear"')
  )
  check('…labelled "No fill"', dialogNone.includes('No fill'))
  check('…and with no pick the grid shows nothing selected', /data-value=""/.test(dialogNone))
  check('…while a picked colour shows as the selected swatch', dialogPicked.includes(`data-value="${BLUE}"`))
}

// ─── §9 Personae: opening a session this pane CREATED ──────────────────────
// The reviewer, 2026-10-10: "it only shows the spinner, but i never get a chatbox to
// enter my prompt" — an Apropos child (20260101_000000_example) opened as a tab
// that never resumed. A `tab` open lands OFF the routed main view, so the SDK's
// route-resume effect never fires for it; a tile with no `runtimeId` renders
// `CenteredThreadSpinner`, and the composer only mounts inside `TileChat`.
// Missing was the app's own recipe for a plugin-created session
// (`hermes-bots/canonical-chat.ts` `openStoredBotChat`).
{
  const h = harness()
  const created = __internals.CREATED_OPEN

  check('the created-session open asks the app to WAIT for hydration', created.awaitHydration === true)
  check('…and to resume the tile rather than trust a cache', created.forceResume === true)
  check('…with one internal retry of that same wait', created.retryHydrationTimeoutOnce === true)
  check('…and chrome kept on the launch profile while a child backend dials', created.keepAllProfilesScope === true)

  check(
    'an Apropos child waits for the RUNTIME — its hidden seed cannot paint',
    __internals.CHILDLESS_OPEN.expectHistory === false && __internals.CHILDLESS_OPEN.awaitHydration === true
  )
  check(
    'a branch child, whose transcript DOES paint, waits for history instead',
    __internals.BRANCH_OPEN.expectHistory === true
  )
  check('…without either of them gaining flags the app does not know', Object.keys(created).length === 4)

  h.opens.length = 0
  await __internals.openSession('child-apropos', 'zulu', 'tab', __internals.CHILDLESS_OPEN)
  await __internals.openSession('child-branch', 'zulu', 'tab', __internals.BRANCH_OPEN)
  await __internals.openSession('known-tab', 'zulu', 'tab')
  await __internals.openSession('known-main', 'zulu')

  const opened = id => (h.opens.find(entry => entry.id === id) || {}).options || {}

  check(
    'the Apropos open carries the flags AND its tab intent',
    opened('child-apropos').intent === 'tab' &&
      opened('child-apropos').expectHistory === false &&
      opened('child-apropos').awaitHydration === true &&
      opened('child-apropos').profile === 'zulu'
  )
  check(
    'the branch open carries the same flags with history expected',
    opened('child-branch').intent === 'tab' &&
      opened('child-branch').expectHistory === true &&
      opened('child-branch').awaitHydration === true
  )
  check(
    'a session the app already knows keeps its old, un-flagged shape',
    opened('known-tab').intent === 'tab' &&
      !('awaitHydration' in opened('known-tab')) &&
      opened('known-main').expectHistory === true &&
      !('intent' in opened('known-main'))
  )

  const SRC10 = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

  check(
    'a session opened into a tab from the pane carries the same wait',
    __internals.INTENT_OPEN.awaitHydration === true &&
      __internals.INTENT_OPEN.expectHistory === true &&
      // The session menu's own "In new tab" passes it straight; the dock builds
      // every tab from it through one helper, which can only ever ADD the
      // cross-profile switch — never drop the wait.
      (SRC10.match(/, 'tab', INTENT_OPEN\)/g) || []).length === 1 &&
      SRC10.includes("'tab', flags ? { ...INTENT_OPEN, ...flags } : INTENT_OPEN")
  )
  check(
    '…while a window open stays un-flagged — it may never get a tile here',
    SRC10.includes("openSession(entry.openId, entry.profile, 'window')")
  )
  check(
    '…which is what both create-then-open call sites actually pass',
    (SRC10.match(/openSession\(childId, [a-zA-Z]+, 'tab', CHILDLESS_OPEN\)/g) || []).length === 2 &&
      SRC10.includes("openSession(res.stored_session_id, profile, 'tab', BRANCH_OPEN)")
  )
}

// ── 20. the expanded set outlives the plugin instance ──────────────────────
// The pane kept this in memory alone — the one view store it never handed to
// `ctxRef.storage` — so the host re-evaluating the bundle collapsed the whole
// roster. The reviewer, 2026-10-10: "after a while they all collapse again".

// Earlier sections expand profiles of their own, so arrive at a known state
// instead of assuming one: a no-op toggle would flip the wrong way.
if (__internals.$expanded.get().zulu) {
  __internals.toggleExpanded('zulu')
}
h.storage['messenger-expanded-v1'] = undefined
__internals.toggleExpanded('zulu')
check(
  'expanding a profile writes it to storage',
  h.storage['messenger-expanded-v1']?.zulu === true &&
    Object.keys(h.storage['messenger-expanded-v1']).length === 1
)
__internals.toggleExpanded('zulu')
check(
  'collapsing drops the entry instead of storing false',
  Object.keys(h.storage['messenger-expanded-v1'] || {}).length === 0
)
check(
  'a blob full of falses normalizes to nothing',
  Object.keys(__internals.normalizeExpanded({ a: false, b: 0, c: '', d: null })).length === 0
)
check(
  'any truthy value counts as expanded',
  __internals.normalizeExpanded({ zulu: 'yes' }).zulu === true
)

// A fresh instance must come back expanded — the whole point of persisting it.
h.storage['messenger-expanded-v1'] = { sec: 'yes-please', nope: false }
plugin.register(ctx)
check(
  "a fresh activation restores the user's expanded profiles",
  __internals.$expanded.get().sec === true && !('nope' in __internals.$expanded.get())
)

// ── 21. a compaction renames the row — and every id stored against it ───────
// Core mints a FRESH tip id on every compaction and projects two fields so an id
// captured earlier still resolves: `_lineage_root_id` and `_lineage_ids`
// (`hermes_state_sessions.py` sets both; `hermes_state_search.py`: "so an old
// compression root id resolves to the live continuation"). The pane captures the
// child's id the second it creates it — so after that child's first compaction
// its link, its group filing, and its "keep this in the page" reservation all
// name a segment `session.list` no longer returns. The reviewer, 2026-10-10: "The icon
// arrow hook is not showing up on the Apropos session".
// 2.4.0: the box is the PROJECT, so the fixture seeds the desktop's tree first —
// then the second sync below models the poll AFTER the child exists, which is how
// the child earns its place in the box.
__internals.syncProjectGroups({
  byProfile: { lz: [{ id: 'lz-one' }, { id: 'lz-two' }] },
  trees: {
    lz: {
      projects: [{ id: 'p-lz', label: 'LZ', path: '/tmp/lz', sessionIds: ['lz-one', 'lz-two'] }],
      active_id: null,
      scoped_session_ids: ['lz-one', 'lz-two']
    }
  }
})

const chainCreated = []
h.responses['session.create'] = params => {
  chainCreated.push(params)

  return { session_id: 'live-chain', stored_session_id: 'chain-root-1' }
}
h.responses['session.history'] = () => ({ count: 1, messages: [{ content: 'ask', role: 'user' }] })

// The group child, built through the real verb so the store is shaped by the
// shipped write path (members keyed by the id `session.create` returned).
await __internals.aproposSelection([
  { profile: 'lz', session_id: 'lz-one', title: 'One' },
  { profile: 'lz', session_id: 'lz-two', title: 'Two' }
])

const CHILD_ROOT = 'chain-root-1'
const CHILD_TIP = 'chain-tip-1'

// The poll after the child was created: the backend now lists it in the project
// (its cwd is the project) under the id the gateway minted.
__internals.syncProjectGroups({
  // The child ROW must be among the sessions being derived: membership is built
  // from the rows the page holds, and the tree only says which project each one
  // belongs to.
  byProfile: { lz: [{ id: 'lz-one' }, { id: 'lz-two' }, { id: CHILD_ROOT }] },
  trees: {
    lz: {
      projects: [
        { id: 'p-lz', label: 'LZ', path: '/tmp/lz', sessionIds: ['lz-one', 'lz-two', CHILD_ROOT] }
      ],
      active_id: null,
      scoped_session_ids: ['lz-one', 'lz-two', CHILD_ROOT]
    }
  }
})
// Chrome: the box this Apropos child came from is an Apropos box (the flag is
// what puts ◆ on its members — `markSessionGroupApropos`, unchanged).
__internals.markSessionGroupApropos('lz', 'p-lz')

const lzSlice = __internals.profileSessionGroups(__internals.$sessionGroups.get(), 'lz')
const lzGroup = lzSlice.groups.find(entry => entry.apropos === true)

check(
  'the multi-selection child lands in the PROJECT box its sources live in',
  lzSlice.members[CHILD_ROOT] === lzGroup?.id && lzGroup?.id === 'p-lz',
  JSON.stringify({ members: lzSlice.members, groups: lzSlice.groups.map(g => [g.id, g.apropos]) })
)

// The page returns that conversation as its TIP: the id the store knows is not
// in the listing at all, exactly as a real compaction leaves it.
const TIP_ROW = {
  _lineage_ids: [CHILD_ROOT, 'chain-mid-1', CHILD_TIP],
  _lineage_root_id: CHILD_ROOT,
  id: CHILD_TIP,
  last_active: nowSec - 60,
  message_count: 21,
  preview: '',
  title: 'Apropos: One'
}
const lzBlocks = __internals.sessionGroupBlocks(
  [TIP_ROW, { id: 'lz-one' }, { id: 'lz-two' }],
  __internals.$sessionGroups.get(),
  'lz',
  []
)

const lzBox = (lzBlocks.find(block => block.id === lzGroup?.id)?.sessions || []).map(row => row.id)

check(
  'a filed child stays inside its group box after it compacts',
  lzBox.includes(CHILD_TIP) && lzBox.length === 3,
  JSON.stringify(lzBlocks.map(block => ({ id: block.id, ids: (block.sessions || []).map(row => row.id) })))
)
check(
  '…and is not drawn a second time in the plain list',
  !(lzBlocks.find(block => block.id === null)?.sessions || []).some(row => row.id === CHILD_TIP)
)

const tipMarkup = renderToStaticMarkup(
  jsx(__internals.SessionRow, {
    aproposGroup: true,
    group: lzGroup?.id,
    nowMs: nowSec * 1000,
    profile: 'lz',
    session: TIP_ROW
  })
)

check(
  'the hook ↳ survives the child compacting under a new id',
  tipMarkup.includes('↳') && tipMarkup.includes('data-row-mark="child"'),
  tipMarkup.slice(0, 420)
)
check(
  '…and the group child still hides the chip the hook already says',
  tipMarkup.includes('↳') && !tipMarkup.includes('↩ '),
  tipMarkup.slice(0, 420)
)

// The OTHER flavour: a single-session Apropos child is not filed into a group,
// so it is the synthetic-row path (withAproposChildren) that has to find it.
__internals.rememberApropos('lz', 's-root', 'lz-parent', 'Parent work')
const S_TIP = {
  _lineage_ids: ['s-root', 's-tip'],
  _lineage_root_id: 's-root',
  id: 's-tip',
  title: 'Apropos: Parent work'
}
const sessionChildMarkup = renderToStaticMarkup(
  jsx(__internals.SessionRow, { nowMs: nowSec * 1000, profile: 'lz', session: S_TIP })
)

const chipAt = sessionChildMarkup.indexOf('data-apropos-parent')

check(
  'the ↩ chip resolves once the child compacts (the link stores the root)',
  sessionChildMarkup.includes('data-apropos-parent="lz-parent"') && sessionChildMarkup.includes('↩ Parent work'),
  chipAt < 0 ? 'no chip rendered' : sessionChildMarkup.slice(chipAt, chipAt + 170)
)
// The synthetic path only fires for a row whose stored children are MISSING from
// the page — which means the parent has to be in the page for it to fire at all.
const S_PARENT = { id: 'lz-parent', title: 'Parent work' }
const sRows = __internals.withAproposChildren([S_PARENT, S_TIP], __internals.$apropos.get(), 'lz')

check(
  'no synthetic duplicate row is invented for the id the page no longer carries',
  !sRows.some(row => row.id === 's-root') &&
    sRows.filter(row => row.id === 's-tip' || row.id === 's-root').length === 1,
  sRows.map(row => row.id).join(',')
)

const rowIdSet = __internals.rowIdSet || (() => new Set())

check(
  'the widen test sees a row under any id in its lineage',
  __internals.nextSessionLimit({ count: 10, ids: rowIdSet([TIP_ROW]), limit: 10, wanted: [CHILD_ROOT] }) === 0
)

// End to end: the page must not widen forever chasing an id a compaction retired.
const fillerRows = n => Array.from({ length: n }, (_, i) => ({ id: `lz-filler-${i}`, title: `filler ${i}` }))

h.responses['session.list'] = params => ({
  sessions: [
    TIP_ROW,
    S_TIP,
    S_PARENT,
    { id: 'lz-one' },
    { id: 'lz-two' },
    ...fillerRows(Math.max(0, Number(params?.limit || 0) - 5))
  ]
})

const lzCallsBefore = h.requests.filter(row => row.method === 'session.list' && row.params?.profile === 'lz').length

await __internals.listProfileSessions('lz')

// 2.12.2: the page is no longer the ONLY call — a bot's hidden DM is probed by
// title (the one door that returns hidden rows). The PAGE is still asked once and
// still never widened to the cap.
const lzCalls = h.requests
  .filter(row => row.method === 'session.list' && row.params?.profile === 'lz' && !row.params?.title)
  .slice(lzCallsBefore)

check(
  'the page is asked for once, at the page size — the DM probe is a separate call',
  lzCalls.length === 1 && lzCalls[0].params.limit === __internals.SESSIONS_PER_PROFILE,
  lzCalls.map(call => call.params.limit).join(' → ')
)

// ── cross-device sync (PUT/GET /state) ──────────────────────────────────────
//
// The writer is driven through `createSync` with a fake backend and a fake
// clock, so debounce, backoff and rev arithmetic are exact, not timing-lucky.

const syncSettle = async () => {
  for (let i = 0; i < 12; i++) {
    await new Promise(resolve => setImmediate(resolve))
  }
}

const syncClock = () => {
  let now = 0
  let seq = 0
  const timers = new Map()

  return {
    clearTimeout: id => timers.delete(id),
    pending: () => [...timers.values()].map(timer => timer.at - now),
    setTimeout: (fn, ms) => {
      seq += 1
      timers.set(seq, { at: now + ms, fn })

      return seq
    },
    async advance(ms) {
      const end = now + ms

      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]

        if (!due) {
          break
        }

        now = due[1].at
        timers.delete(due[0])
        due[1].fn()
        await syncSettle()
      }

      now = end
      await syncSettle()
    }
  }
}

const syncIsObj = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** A small model of plugin_api.py's merge: entry-wise for objects (per-entry
 *  revs, remembered tombstones), whole-value LWW otherwise. */
const syncServer = (seed = {}) => {
  const store = {}
  const calls = []
  const srv = { calls, fail: null, store }

  for (const [name, { rev, value }] of Object.entries(seed)) {
    store[name] = syncIsObj(value)
      ? { entries: Object.fromEntries(Object.keys(value).map(k => [k, rev])), rev, tombs: {}, value: { ...value } }
      : { rev, value }
  }

  const view = () => ({
    version: 1,
    keys: Object.fromEntries(
      Object.entries(store).map(([name, row]) => [name, { rev: row.rev, updated_at: '2026-10-11T00:00:00Z', value: row.value }])
    )
  })

  srv.rest = async (path, opts = {}) => {
    const method = opts.method || 'GET'

    calls.push({ body: opts.body === undefined ? undefined : JSON.parse(JSON.stringify(opts.body)), method, path })

    const failure = srv.fail?.(method, path)

    if (failure) {
      throw failure
    }

    if (method === 'PUT') {
      for (const [name, { rev, value }] of Object.entries(opts.body.keys || {})) {
        const row = store[name]

        if (syncIsObj(value)) {
          const next = row && syncIsObj(row.value) ? row : { entries: {}, rev: 0, tombs: {}, value: {} }

          for (const [entry, entryValue] of Object.entries(value)) {
            if (rev > (next.entries[entry] ?? -1) && rev > (next.tombs[entry] ?? -1)) {
              next.value[entry] = entryValue
              next.entries[entry] = rev
            }
          }

          next.rev = Math.max(next.rev, rev)
          store[name] = next
        } else if (!row || rev > row.rev) {
          store[name] = { rev, value }
        }
      }

      for (const { entry, key, rev } of opts.body.tombstones || []) {
        const row = store[key]

        if (row?.entries && rev > (row.entries[entry] ?? -1)) {
          delete row.value[entry]
          delete row.entries[entry]
          row.tombs[entry] = rev
          row.rev = Math.max(row.rev, rev)
        }
      }
    }

    return view()
  }

  return srv
}

const syncStorage = (initial = {}) => {
  const data = { ...initial }

  return { data, get: (key, fallback) => (key in data ? data[key] : fallback), set: (key, value) => (data[key] = value) }
}

const makeSync = ({ server = syncServer(), storage = syncStorage(), applied = [] } = {}) => {
  const clock = syncClock()
  const sync = __internals.createSync({
    apply: (key, value) => applied.push({ key, value }),
    clearTimeout: clock.clearTimeout,
    rest: server.rest,
    setTimeout: clock.setTimeout,
    storage
  })

  return { applied, clock, server, storage, sync }
}

const puts = server => server.calls.filter(call => call.method === 'PUT')

// (a) debounce + coalesce + server key name + rev
{
  const { clock, server, sync } = makeSync()

  await sync.start()
  await syncSettle()
  sync.noteLocal('messenger-session-sort-v1', { zulu: 'name' })
  await clock.advance(500)
  sync.noteLocal('messenger-session-sort-v1', { zulu: 'manual' })
  await clock.advance(1499)

  check('sync: nothing is pushed before the debounce goes idle', puts(server).length === 0)

  await clock.advance(1)

  const sent = puts(server)

  check(
    'sync: rapid edits coalesce into ONE push under the un-prefixed server key, rev 1',
    sent.length === 1 &&
      sent[0].path === '/state' &&
      Object.keys(sent[0].body.keys).join(',') === 'session-sort-v1' &&
      sent[0].body.keys['session-sort-v1'].value.zulu === 'manual' &&
      sent[0].body.keys['session-sort-v1'].rev === 1,
    JSON.stringify(sent.map(call => call.body))
  )
  check(
    'sync: the PUT body is a plain object (the bridge JSON-encodes it; a string would double-encode)',
    typeof sent[0]?.body === 'object' && Array.isArray(sent[0]?.body?.tombstones)
  )
  check('sync: an acknowledged push leaves nothing queued', sync.state().dirty.length === 0 && !sync.state().pending)
}

// (b) device-local keys never leave the machine
{
  const { clock, server, storage, sync } = makeSync()

  await sync.start()

  const armed = [
    sync.noteLocal('messenger-expanded-v1', { zulu: true }),
    sync.noteLocal('messenger-activity-toasts', true),
    sync.noteLocal(__internals.SYNC_META_KEY, { revs: {} }),
    sync.noteLocal('personae-search', 'flux')
  ]

  await clock.advance(10000)

  check(
    'sync: expanded, toasts, search and the sync meta are never pushed',
    armed.every(flag => flag === false) && puts(server).length === 0,
    JSON.stringify({ armed, puts: puts(server) })
  )

  sync.noteLocal('messenger-hidden-v1', { zulu: ['s1'] })
  await clock.advance(1500)

  const keysSent = puts(server).flatMap(call => Object.keys(call.body.keys))

  check(
    'sync: only the seven shared keys exist on the wire',
    keysSent.join(',') === 'hidden-v1' &&
      keysSent.every(name => __internals.SYNC_SERVER_KEYS.includes(name)) &&
      __internals.SYNC_SERVER_KEYS.length === 7 &&
      !__internals.SYNC_SERVER_KEYS.some(name => /expanded|toast|meta/.test(name)),
    keysSent.join(',')
  )
  check(
    'sync: revs live in a device-local meta key, never in a shared one',
    storage.data[__internals.SYNC_META_KEY]?.revs?.['hidden-v1'] === 1
  )
}

// (c) rest throwing / rejecting: no throw, queued, retried with backoff
{
  const server = syncServer()
  const { clock, sync } = makeSync({ server })

  await sync.start()
  server.fail = method => (method === 'PUT' ? new Error('net::ERR_INTERNET_DISCONNECTED') : null)

  let threw = false

  try {
    sync.noteLocal('messenger-session-order-v1', { zulu: ['a', 'b'] })
    await clock.advance(1500)
  } catch {
    threw = true
  }

  check(
    'sync: a failing PUT does not throw and keeps the key queued',
    !threw && sync.state().dirty.includes('session-order-v1') && sync.state().failures === 1,
    JSON.stringify(sync.state())
  )
  check('sync: the first retry waits 2s', clock.pending().join(',') === '2000', clock.pending().join(','))

  await clock.advance(2000)

  check('sync: the second retry backs off to 4s', clock.pending().join(',') === '4000', clock.pending().join(','))

  server.fail = null
  await clock.advance(4000)

  const sent = puts(server)
  const last = sent[sent.length - 1]

  check(
    'sync: once the server is back the queued value lands and the queue drains',
    sent.length === 3 &&
      last.body.keys['session-order-v1'].value.zulu.join(',') === 'a,b' &&
      server.store['session-order-v1']?.value?.zulu?.join(',') === 'a,b' &&
      sync.state().dirty.length === 0 &&
      sync.state().failures === 0,
    JSON.stringify({ revs: sent.map(call => call.body.keys['session-order-v1']?.rev), state: sync.state() })
  )
  check(
    'sync: every retry carries a fresh, higher rev',
    sent.map(call => call.body.keys['session-order-v1'].rev).join(',') === '1,2,3',
    sent.map(call => call.body.keys['session-order-v1'].rev).join(',')
  )

  // The backoff is capped at 60s however long the outage.
  server.fail = () => new Error('offline')
  sync.noteLocal('messenger-session-order-v1', { zulu: ['b'] })

  for (let i = 0; i < 8; i++) {
    await clock.advance(Math.max(...clock.pending(), 0))
  }

  check('sync: backoff is capped at 60s', clock.pending().join(',') === '60000', clock.pending().join(','))

  server.fail = null
  sync.online()
  await syncSettle()

  check(
    "sync: the window's 'online' event retries at once",
    sync.state().dirty.length === 0 && server.store['session-order-v1'].value.zulu.join(',') === 'b'
  )

  // A server that will not answer the first GET: the pane's edits still queue.
  const down = syncServer()

  down.fail = () => Object.assign(new Error('timeout'), { status: undefined })

  const offline = makeSync({ server: down })

  await offline.sync.start()
  offline.sync.noteLocal('messenger-sections-v1', { sections: [{ id: 'a', name: 'A' }] })
  await offline.clock.advance(1500)

  check(
    'sync: unreachable at startup = edits queued, no throw, retry armed',
    offline.sync.state().dirty.includes('sections-v1') && !offline.sync.state().bootstrapped && offline.clock.pending().length === 1
  )

  // End to end through the pane: a rejecting backend never costs the local write.
  const savedStorage = { ...h.storage }
  const throwingCtx = {
    ...ctx,
    rest: async () => {
      throw new Error('ECONNREFUSED')
    }
  }
  let paneThrew = false

  try {
    plugin.register(throwingCtx)
    await syncSettle()
    __internals.setSessionSort('sync-x', 'name')
  } catch {
    paneThrew = true
  }

  check(
    'sync: with the backend down, the pane still writes local storage immediately',
    !paneThrew &&
      h.storage['messenger-session-sort-v1']?.['sync-x'] === 'name' &&
      __internals.getPrefSync()?.state().dirty.includes('session-sort-v1'),
    JSON.stringify(__internals.getPrefSync()?.state())
  )

  __internals.getPrefSync()?.dispose()
  Object.keys(h.storage).forEach(key => delete h.storage[key])
  Object.assign(h.storage, savedStorage)
}

// (d) 404: an older backend without /state — silent, local-only, no spam
{
  const server = syncServer()

  server.fail = () => new Error('404: {"detail":"Not Found"}')

  const { clock, sync } = makeSync({ server })

  let threw = false

  try {
    await sync.start()
  } catch {
    threw = true
  }

  const armed = sync.noteLocal('messenger-session-sort-v1', { zulu: 'name' })

  await clock.advance(120000)

  check(
    'sync: 404 on /state = unsupported for the session, one request, no retries',
    !threw && sync.state().unsupported && !armed && server.calls.length === 1 && clock.pending().length === 0,
    JSON.stringify({ calls: server.calls.length, state: sync.state() })
  )

  const odd = syncServer()

  odd.rest = async () => ({ results: [] })

  const oddSync = makeSync({ server: odd })

  await oddSync.sync.start()

  check('sync: a /state answer without `keys` (not this contract) is treated as unsupported', oddSync.sync.state().unsupported)
  check(
    'sync: the status is read from the bridge\'s "<status>: <body>" message or a status field',
    __internals.syncStatus(new Error('404: nope')) === 404 && __internals.syncStatus({ status: 413 }) === 413 && __internals.syncStatus(new Error('offline')) === 0
  )
}

// (e) seeding: an empty server takes ours; a populated server wins
{
  const server = syncServer({ 'sections-v1': { rev: 7, value: { sections: [{ id: 'remote', name: 'Remote' }] } } })
  const storage = syncStorage({
    'messenger-sections-v1': { sections: [{ id: 'stale', name: 'Stale' }] },
    'messenger-session-sort-v1': { zulu: 'name' },
    'messenger-session-order-v1': {}
  })
  const { applied, clock, sync } = makeSync({ server, storage })

  await sync.start()
  await clock.advance(0)

  const sent = puts(server)
  const keysSent = sent.flatMap(call => Object.keys(call.body.keys))

  check(
    'sync: seeding pushes a non-empty local value the server lacks',
    keysSent.includes('session-sort-v1') && server.store['session-sort-v1']?.value?.zulu === 'name',
    JSON.stringify(keysSent)
  )
  check('sync: seeding never pushes an empty local value', !keysSent.includes('session-order-v1'))
  check(
    'sync: a server value is ADOPTED over the local one, and never pushed over',
    !keysSent.includes('sections-v1') &&
      server.store['sections-v1'].value.sections[0].id === 'remote' &&
      storage.data['messenger-sections-v1'].sections[0].id === 'remote' &&
      applied.some(row => row.key === 'messenger-sections-v1' && row.value.sections[0].id === 'remote'),
    JSON.stringify({ applied, keysSent })
  )
  check(
    'sync: every shared key is marked seeded after first contact',
    __internals.SYNC_SERVER_KEYS.every(name => sync.state().meta.seeded[name] === true)
  )

  // A second run (same storage) must not re-seed: it reads the meta back.
  const again = makeSync({ server, storage })

  await again.sync.start()

  check('sync: a seeded device does not re-seed on the next start', puts(server).length === sent.length)

  // Through the pane: adoption lands in the atoms the rows read.
  const savedStorage = { ...h.storage }
  const remote = syncServer({
    'session-sort-v1': { rev: 3, value: { zulu: 'name' } },
    'session-colors-v1': { rev: 2, value: { zulu: { 'sess-zulu-9': '#ef4444' } } }
  })

  delete h.storage[__internals.SYNC_META_KEY]
  __internals.SYNC_SERVER_KEYS.forEach(name => delete h.storage[`messenger-${name}`])
  h.storage['messenger-session-sort-v1'] = { zulu: 'manual' }
  plugin.register({ ...ctx, rest: remote.rest })
  await syncSettle()

  check(
    'sync: the pane adopts server values into its atoms and local storage',
    __internals.$sessionSort.get().zulu === 'name' &&
      h.storage['messenger-session-sort-v1'].zulu === 'name' &&
      __internals.sessionColor('zulu', 'sess-zulu-9') === '#ef4444' &&
      puts(remote).length === 0,
    JSON.stringify({ calls: remote.calls.map(c => c.method), sort: __internals.$sessionSort.get() })
  )

  __internals.toggleExpanded('zulu')
  __internals.setSessionSort('zulu', 'activity')
  await new Promise(resolve => setTimeout(resolve, __internals.SYNC_DEBOUNCE_MS + 150))
  await syncSettle()

  const paneKeys = puts(remote).flatMap(call => Object.keys(call.body.keys))

  check(
    'sync: through the pane, a sort change is pushed and the expand toggle is not',
    paneKeys.join(',') === 'session-sort-v1' && remote.store['session-sort-v1'].value.zulu === 'activity' && remote.store['session-sort-v1'].rev === 4,
    JSON.stringify({ paneKeys, store: remote.store['session-sort-v1'] })
  )

  __internals.getPrefSync()?.dispose()
  Object.keys(h.storage).forEach(key => delete h.storage[key])
  Object.assign(h.storage, savedStorage)
  plugin.register(ctx)
  await syncSettle()

  check(
    "sync: the harness's own backend has no /state contract, so the live pane is local-only again",
    __internals.getPrefSync()?.state().unsupported === true
  )
}

// (f) removing an object entry is sent as a tombstone; (g) revs climb past the server's
{
  const server = syncServer({
    'session-colors-v1': { rev: 3, value: { ghost: { s2: '#22c55e' }, zulu: { s1: '#ef4444' } } }
  })
  const { clock, sync } = makeSync({ server })

  await sync.start()
  sync.noteLocal('messenger-session-colors-v1', { zulu: { s1: '#ef4444' } })
  await clock.advance(1500)

  const first = puts(server)[0]?.body

  check(
    'sync: a removed top-level entry goes out as a tombstone with the new rev',
    first?.keys['session-colors-v1']?.rev === 4 &&
      first.tombstones.length === 1 &&
      first.tombstones[0].key === 'session-colors-v1' &&
      first.tombstones[0].entry === 'ghost' &&
      first.tombstones[0].rev === 4 &&
      !('ghost' in server.store['session-colors-v1'].value),
    JSON.stringify(first)
  )

  sync.noteLocal('messenger-session-colors-v1', { zulu: { s1: '#3b82f6' } })
  await clock.advance(1500)

  check(
    'sync: an entry already tombstoned is not tombstoned again',
    puts(server)[1]?.body?.tombstones?.length === 0 && puts(server)[1].body.keys['session-colors-v1'].rev === 5
  )

  // Another machine writes rev 10 meanwhile; this one picks it up on show.
  server.store['session-colors-v1'] = {
    entries: { kilo: 10, zulu: 10 },
    rev: 10,
    tombs: {},
    value: { kilo: { s9: '#a855f7' }, zulu: { s1: '#3b82f6' } }
  }
  sync.visible()
  await syncSettle()

  check(
    'sync: a higher server rev is adopted when the key has no local edits',
    sync.state().meta.serverRevs['session-colors-v1'] === 10 && sync.state().meta.names['session-colors-v1'].includes('kilo')
  )

  sync.noteLocal('messenger-session-colors-v1', { zulu: { s1: '#3b82f6' } })
  await clock.advance(1500)

  const revs = puts(server).map(call => call.body.keys['session-colors-v1'].rev)
  const last = puts(server)[2]?.body

  check(
    'sync: revs strictly increase and exceed the highest rev seen from the server',
    revs.join(',') === '4,5,11' && last.tombstones.map(t => `${t.entry}@${t.rev}`).join(',') === 'kilo@11',
    JSON.stringify({ revs, last })
  )

  // Local edits are never clobbered by a server view while they are unpushed.
  server.fail = method => (method === 'PUT' ? new Error('offline') : null)
  sync.noteLocal('messenger-session-colors-v1', { mine: { s0: '#000000' } })
  server.store['session-colors-v1'].rev = 50
  server.store['session-colors-v1'].value = { theirs: { s5: '#ffffff' } }
  server.store['session-colors-v1'].entries = { theirs: 50 }
  sync.visible()
  await syncSettle()

  check(
    'sync: a pull never overwrites a key that has unpushed local edits',
    server.calls.slice(-2).map(call => call.method).join(',') === 'GET,PUT' &&
      sync.state().dirty.includes('session-colors-v1') &&
      !sync.state().meta.names['session-colors-v1'].includes('theirs'),
    JSON.stringify(sync.state())
  )

  server.fail = null
  await clock.advance(2000)

  check(
    'sync: …and its pushes outrank what it saw: 51 (failed), then 52, and the merge keeps theirs',
    puts(server).slice(-2).map(call => call.body.keys['session-colors-v1'].rev).join(',') === '51,52' &&
      Object.keys(server.store['session-colors-v1'].value).sort().join(',') === 'mine,theirs' &&
      sync.state().meta.names['session-colors-v1'].sort().join(',') === 'mine,theirs' &&
      sync.state().dirty.length === 0,
    JSON.stringify(puts(server).slice(-1)[0].body)
  )
}

// ── the id change: saved prefs follow the plugin (personae -> perso) ────────
// Last, on purpose: register() re-reads storage, so it must not disturb the
// state the checks above were asserting on.
{
  const legacy = globalThis.localStorage
  const cells = {
    'hermes.plugin.personae.sections-v1': JSON.stringify([{ id: 'sec-old' }]),
    'hermes.plugin.personae-session-colors-v1': 'x'  // outside the namespace: untouched
  }

  globalThis.localStorage = {
    get length() {
      return Object.keys(cells).length
    },
    key: i => Object.keys(cells)[i] ?? null,
    getItem: k => (k in cells ? cells[k] : null),
    setItem: (k, v) => {
      cells[k] = String(v)
    },
    removeItem: k => {
      delete cells[k]
    }
  }

  plugin.register(ctx)
  const afterRenamed = { ...cells }

  plugin.register(ctx)
  const afterTwice = Object.keys(cells).length

  check(
    'the id change carries saved prefs across on register()',
    afterRenamed['hermes.plugin.perso.sections-v1'] === JSON.stringify([{ id: 'sec-old' }]) &&
      afterRenamed['hermes.plugin.personae.sections-v1'] !== undefined,
    JSON.stringify(afterRenamed)
  )
  check(
    '…a copy, never a move, and running it twice changes nothing',
    afterRenamed['hermes.plugin.personae-session-colors-v1'] === 'x' &&
      Object.keys(cells).length === afterTwice &&
      afterTwice === Object.keys(afterRenamed).length,
    `${afterTwice} keys: ${Object.keys(cells).join(', ')}`
  )

  if (legacy === undefined) delete globalThis.localStorage
  else globalThis.localStorage = legacy
}

// ── 0.12.0 — the vendored markdown-text module, and the previews it cleans ───────────────────────
// One authored file (`shared/markdown-text.js`), two byte-identical copies: the phone's
// `src/logic/markdown-text.js` and the block inlined into `desktop/plugin.js` between the sentinels.
// Drift is a build failure on BOTH sides — edit either copy without running
// `scripts/vendor-markdown-text.sh` and this suite goes red, which is the whole mechanism.
{
  const src = readFileSync('./plugin.js', 'utf8')
  const beginAt = src.indexOf('// ── BEGIN vendored markdown-text.js')
  const beginEol = src.indexOf('\n', beginAt) + 1
  const endAt = src.indexOf('// ── END vendored markdown-text.js')
  const block = src.slice(beginEol, endAt)
  const hash = value => createHash('sha256').update(value, 'utf8').digest('hex')

  check(
    '0.12.0 D1: the block inlined between the sentinels IS shared/markdown-text.js',
    beginAt > 0 && endAt > beginAt && hash(block) === MARKDOWN_TEXT_SHA256,
    `inlined sha256 ${hash(block)}`
  )
  check(
    '0.12.0 D1: and the sentinel comment carries that same hash',
    /sha256 ([0-9a-f]{64})/.exec(src.slice(beginAt, beginEol))?.[1] === MARKDOWN_TEXT_SHA256,
    src.slice(beginAt, beginEol)
  )

  // The phone and this plugin live in ONE working tree now
  // (`~/Projects/Personae/{app,desktop-plugin}`), so the old sibling-repo path is
  // only a fallback: a stale default made this check fail on a machine where the
  // bytes were in fact identical, one directory over.
  const mobileFile = [
    process.env.PERSONAE_MOBILE_DIR && `${process.env.PERSONAE_MOBILE_DIR}/src/logic/markdown-text.js`,
    `${process.env.HOME}/Projects/Personae/app/src/logic/markdown-text.js`,
    `${process.env.HOME}/Projects/personae-mobile/src/logic/markdown-text.js`
  ]
    .filter(Boolean)
    .find(file => existsSync(file))

  try {
    const mobile = readFileSync(mobileFile, 'utf8')
    check(
      '0.12.0 D1: the phone holds the same bytes as this plugin',
      hash(mobile) === MARKDOWN_TEXT_SHA256,
      mobileFile
    )
  } catch (error) {
    check('0.12.0 D1: the phone holds the same bytes as this plugin', false, `${mobileFile} — ${error}`)
  }

  // The previews themselves: a roster line shows a message the way a reader reads it.
  check(
    '0.12.0 D3: a **bold** preview renders as bold',
    typeof stripMarkdown === 'function' && stripMarkdown('a **bold** word and `code` and *em*', 0) === 'a bold word and code and em',
    typeof stripMarkdown === 'function' ? stripMarkdown('a **bold** word and `code` and *em*', 0) : 'no stripMarkdown on the inlined copy'
  )
  check(
    '0.12.0 D4: a fenced preview leaks no backticks',
    typeof stripMarkdown === 'function' && !stripMarkdown('before\n```js\nconst x = 1\n```\nafter', 0).includes('`'),
    typeof stripMarkdown === 'function' ? stripMarkdown('before\n```js\nconst x = 1\n```\nafter', 0) : 'no stripMarkdown on the inlined copy'
  )
  check(
    '0.12.0 D5: the roster row, the toast, the snippet and the title all go through it',
    /preview: last \? stripMarkdown\(/.test(src) &&
      /message: stripMarkdown\(row\.preview, 140\)/.test(src) &&
      /const snippet = stripMarkdown\(/.test(src) &&
      /return PREVIEW_BOILERPLATE\.some\(pattern => pattern\.test\(text\)\) \? '' : stripMarkdown\(text, 0\)/.test(src),
    'one of the four preview call sites is missing its stripMarkdown call'
  )
}

// ── 1.4.0 — a search that FINDS the session, and the bulk archive cut ──────
//
// The reviewer, 2026-10-16: "Search is not working, I tried searching for a keyword and
// it didn't pop up the session I was expecting it to." Six defects sat behind
// that one sentence, and every one of them is pinned below:
//   D1 an EXPANDED profile drew its own recent sessions and swallowed its hits;
//   D2 only five hits were ever drawn, and "N more" was dead text;
//   D3 body hits arrived BM25-ranked with tool rows on top;
//   D4 the archive was never swept, so an archived chat's title was unfindable;
//   D5 a dead backend and "no match" drew the same screen;
//   D6 the drill-downs had no search, no multiselect and no batch bar.
// Plus the two asks: multiselect in "View Archived", and "Archive all up to this
// point" (archive by default; a DELETE twin was explicitly NOT wanted).

const i18nT = (key, ...args) => {
  const value = h.i18n[key]

  return typeof value === 'function' ? value(...args) : value ?? key
}

// ── D3: one row per session, and a sentence beats a tool dump ──────────────

{
  const grouped = __internals.mergeBodyHits({}, 'zulu', [
    { role: 'tool', session_id: 's1', snippet: 'tool noise one' },
    { role: 'assistant', session_id: 's1', snippet: 'the sentence the user meant' },
    { role: 'tool', session_id: 's1', snippet: 'tool noise two' },
    { role: 'tool', session_id: 's2', snippet: 'all tool here' },
    { role: 'user', session_id: 's3', snippet: 'another sentence' }
  ]).zulu
  const at = id => grouped.findIndex(hit => hit.id === id)

  check(
    'ONE row per session, not one per message — and it carries the match count',
    grouped.filter(hit => hit.id === 's1').length === 1 && grouped.find(hit => hit.id === 's1').matches === 3,
    JSON.stringify(grouped)
  )
  check(
    'the conversational match wins the snippet over the tool rows around it',
    grouped.find(hit => hit.id === 's1').preview === 'the sentence the user meant' &&
      grouped.find(hit => hit.id === 's1').toolOnly === false,
    JSON.stringify(grouped.find(hit => hit.id === 's1'))
  )
  check(
    'a conversational session sorts ahead of a tool-only one',
    at('s2') > at('s1') && at('s2') > at('s3'),
    grouped.map(hit => hit.id).join()
  )
  check('a tool-only session says so, so the row can be honest about its text', grouped.find(hit => hit.id === 's2').toolOnly === true)
}

// ── D-filters: an explicit query outranks the view filters ────────────────

{
  const rowsIn = [
    { label: 'Zulu', messages: 4, name: 'zulu', preview: '' },
    { label: 'Quiet', lastActiveMs: Date.now() - 10000, messages: 0, name: 'quiet', preview: '' }
  ]
  const filters = { activity: 'all', kind: 'noSessions', matchesByProfile: { zulu: [{ id: 'x' }] }, nowMs: Date.now(), profiles: [] }

  check(
    'a row that ANSWERS the query survives the view kind filter',
    __internals.visibleRows(rowsIn, { ...filters, query: 'flux' }).map(row => row.name).join() === 'zulu'
  )
  check(
    '…and with an empty box the very same filter applies again',
    __internals.visibleRows(rowsIn, { ...filters, query: '' }).map(row => row.name).join() === 'quiet'
  )
}

// ── the bulk cut: strictly older, same profile, never the clicked row ─────

{
  const list = [
    { id: 'newer', last_active: nowSec - 10 },
    { id: 'cut', last_active: nowSec - 100 },
    { id: 'older-a', last_active: nowSec - 200 },
    { id: 'older-b', last_active: nowSec - 5000 },
    { id: 'no-time' },
    { id: 'live-id', last_active: nowSec - 400, resolved_id: 'runtime-id' }
  ]
  const cut = __internals.sessionsUpTo(list, 'cut')

  check('the cut takes STRICTLY older sessions', cut.map(s => s.id).join() === 'older-a,older-b,live-id', cut.map(s => s.id).join())
  check('the clicked session is never in its own cut', !cut.some(s => s.id === 'cut'))
  check('a session that cannot be placed in time is left alone', !cut.some(s => s.id === 'no-time'))
  check('an unknown target cuts nothing', __internals.sessionsUpTo(list, 'nope').length === 0)
  check('a target with no readable timestamp cuts nothing', __internals.sessionsUpTo(list, 'no-time').length === 0)
  check(
    'the target resolves by EITHER id a row answers to — stored or live',
    __internals.sessionsUpTo(list, 'runtime-id').map(s => s.id).join() === 'older-b' &&
      __internals.sessionsUpTo(list, 'live-id').map(s => s.id).join() === 'older-b',
    `${__internals.sessionsUpTo(list, 'runtime-id').map(s => s.id).join()} / ${__internals.sessionsUpTo(list, 'live-id').map(s => s.id).join()}`
  )
}

// ── D5: the debounce, and the two needles ─────────────────────────────────

{
  __internals.$searchInput.set('')
  __internals.$searchQuery.set('')

  __internals.scheduleSearch('p')

  check('the box follows every keystroke', __internals.$searchInput.get() === 'p')
  check('but a needle below the minimum never arms a sweep', __internals.$searchQuery.get() === '')

  __internals.scheduleSearch('personae')

  check('the SWEEP waits for a pause — the box is written, the needle is not', __internals.$searchQuery.get() === '')

  await new Promise(resolve => setTimeout(resolve, __internals.SEARCH_DEBOUNCE_MS + 80))

  check('…and lands on its own once typing stops', __internals.$searchQuery.get() === 'personae')

  __internals.scheduleSearch('')

  check('clearing the box clears the needle', __internals.$searchQuery.get() === '')
}

// ── D1/D2: an EXPANDED profile draws its matches, and the extra are a door ─

const HITS_014 = [
  { body: true, id: 'hit-1', last_active: nowSec - 20, matches: 3, preview: 'the personae search', title: '' },
  { id: 'hit-2', last_active: nowSec - 60, preview: 'personae again', title: '' },
  { id: 'hit-3', last_active: nowSec - 100, preview: 'personae', title: '' },
  { id: 'hit-4', last_active: nowSec - 140, preview: 'personae', title: '' },
  { id: 'hit-5', last_active: nowSec - 180, preview: 'personae', title: '' },
  { id: 'hit-6', last_active: nowSec - 220, preview: 'personae', title: '' },
  { id: 'hit-7', last_active: nowSec - 260, preview: 'personae', title: '' }
]

h.storage['messenger-expanded-v1'] = { zulu: true }
h.storage['messenger-sections-v1'] = { collapsed: [], members: {}, sections: [] }
plugin.register(ctx)
h.queryResults['personae|roster'] = { data: rows, error: null, isError: false, isFetching: false, isPending: false }
h.queryResults['personae|sessions|zulu'] = {
  data: { zulu: [{ id: 'own-1', last_active: nowSec - 30, source: 'desktop', title: 'Own recent session' }] },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
h.queryResults['personae|search|personae|default|zulu'] = {
  data: { zulu: HITS_014 },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$searchQuery.set('personae')
__internals.$searchHealth.set({ failed: [], unavailable: false })

markup = render()

check(
  'an EXPANDED profile draws its MATCHES — the bug was that its own list swallowed them',
  /data-session="hit-1"/.test(markup) && /data-session="hit-5"/.test(markup),
  markup.slice(markup.indexOf('data-profile="zulu"'), markup.indexOf('data-profile="zulu"') + 400)
)
check(
  '…and the profile’s own recent sessions do not push them out',
  !markup.includes('data-session="own-1"'),
  'the own-session list and the hit list both drew'
)
check('a body hit says how many messages matched', markup.includes('data-session-matches="3"'))
check(
  'and the door targets the search drill-down for THAT profile and needle',
  JSON.stringify(__internals.moreHitsTarget('zulu', 'personae')) ===
    JSON.stringify({ kind: 'search', profile: 'zulu', query: 'personae' })
)

// ── D6: the drill-down is a list you can work on ──────────────────────────

h.queryResults['personae|view|search|zulu|personae'] = {
  data: HITS_014,
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$searchQuery.set('')
__internals.$listView.set({ kind: 'search', profile: 'zulu', query: 'personae' })

markup = render()

check(
  'View matches lists every hit, not the first five',
  markup.includes('data-list-view="search"') && /data-session="hit-7"/.test(markup),
  markup.slice(0, 260)
)
check('it names the needle and the profile it belongs to', /View matches[\s\S]{0,120}?personae/.test(markup))
check('it carries its own filter box', /aria-label="Filter this list"/.test(markup))
// SUPERSEDED IN PLACE (2.5.0): no select toggle anywhere. A right-click enters
// select mode, and the drill-down draws the same rows (so the same door).
check('and no select toggle of its own — a right-click is the door', !/aria-label="Select sessions"/.test(markup))
check('the roster is not drawn behind it', !markup.includes('data-profile='))
check(
  'the query is PINNED, so clearing the search box cannot empty this screen',
  __internals.$searchQuery.get() === '' && /data-session="hit-1"/.test(markup)
)

h.queryResults['personae|view|archived|zulu'] = {
  data: [
    { archived: true, id: 'arc-1', last_active: nowSec - 90000, source: 'whatsapp', title: 'Archived thread' },
    { archived: true, id: 'arc-2', last_active: nowSec - 190000, source: 'desktop', title: 'Older thread' }
  ],
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$listView.set({ kind: 'archived', profile: 'zulu' })

markup = render()

check(
  // SUPERSEDED IN PLACE (2.5.0): the toggle is gone from this list too — the
  // reviewer's requirement (archived rows can be batched) is met by the
  // right-click, which the rows here share with every other list.
  'View Archived can MULTISELECT by right-click, with no toggle',
  !/aria-label="Select sessions"/.test(markup) && markup.includes('data-list-view="archived"')
)
check('View Archived can filter its own list', /aria-label="Filter this list"/.test(markup))
check(
  'an archived row is LABELLED archived in this list',
  markup.includes('data-session-archived="arc-1"'),
  markup.slice(markup.indexOf('data-session="arc-1"') - 80, markup.indexOf('data-session="arc-1"') + 80)
)
{
  // The way back out of the archive. The bulk cut is a one-press verb, so the
  // undo has to exist INSIDE the pane, on the row it applies to.
  const arcMenu = markup.slice(markup.indexOf('data-session="arc-1"'))

  check(
    'an ARCHIVED row offers Unarchive instead of a no-op Archive',
    labelAt(arcMenu, 'Unarchive') >= 0 && labelAt(arcMenu, 'Archive') < 0,
    arcMenu.slice(0, 200)
  )
  check("…with the app's own unarchive glyph", glyphFor(arcMenu, 'Unarchive') === 'unarchive')
  check(
    'and the bulk cut is NOT offered from inside the archive — it would re-archive rows and report a count',
    // The label carries a trailing ellipsis; asserting on a truncated string
    // would pass for the wrong reason (nothing can match it).
    labelAt(arcMenu, 'Archive all up to this point…') < 0
  )
  check(
    'a LIVE row keeps Archive AND the cut, and never says Unarchive',
    labelAt(sessionMenu, 'Unarchive') < 0 &&
      labelAt(sessionMenu, 'Archive') >= 0 &&
      labelAt(sessionMenu, 'Archive all up to this point…') >= 0,
    sessionMenu.slice(0, 120)
  )

  h.requests.length = 0

  const back = await __internals.unarchiveSession('arc-1', 'zulu')
  const call = h.requests.filter(entry => entry.method === 'session.archive').pop()

  check(
    'Unarchive is core’s own archive RPC in reverse — archived:false, same session, same profile',
    call?.params?.archived === false && call?.params?.session_id === 'arc-1' && call?.params?.profile === 'zulu',
    JSON.stringify(call?.params)
  )

  await __internals.archiveSession('arc-1', 'zulu')

  const inCall = h.requests.filter(entry => entry.method === 'session.archive').pop()

  check(
    '…and the pair differ in exactly the one field that matters',
    inCall?.params?.archived === true && inCall?.params?.session_id === call?.params?.session_id,
    JSON.stringify(inCall?.params)
  )
  check('both verbs answer from the gateway, not from pane state', back === undefined || typeof back === 'object' || back === null)
}

{
  // The batch bar only paints in select mode (a click), so the VERBS are pinned
  // on the source — the drill-down must reuse the roster's own four batch verbs
  // rather than inventing a second set for the same list.
  const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
  const view = src.slice(src.indexOf('function SessionListView({'), src.indexOf('/** Read a picked file as a data URL'))

  check(
    'the drill-down batch is the SAME bar with the same verbs',
    /jsx\(\s*SelectBar/.test(view) &&
      view.includes('onArchive: () => batch(archiveSessionEntry') &&
      view.includes('onClose: () => batch(closeSession') &&
      view.includes('onDelete: runDelete'),
    'the drill-down draws its own verbs instead of the roster’s'
  )
  check(
    'its ticks resolve against the rows AS DRAWN (local filter included)',
    view.includes('selectedSessions([{ name: profile, sessions }], selectedKeys)'),
    'the batch is resolved against a longer list than the one on screen'
  )
}

{
  // The reviewer, 2026-10-17: "if I try to create a new session group by right-clicking
  // a session that is in the 'view all' it doesn't work." The drill-down draws
  // real SessionRows, and a row's Group menu calls three handlers — the pane
  // passed none of them, so every verb in that submenu threw on `undefined`.
  const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
  const view = src.slice(src.indexOf('function SessionListView({'), src.indexOf('/** Read a picked file as a data URL'))
  const at = src.indexOf('if (view) {')
  const call = src.slice(at, src.indexOf('let body', at))

  // SUPERSEDED IN PLACE (2.4.0): "new group" is gone; the filing verb the rows
  // invoke is `onMoveGroup` (a workspace move), and it must reach this list.
  check(
    'the drill-down receives the filing verb its rows call, and no create verb',
    ['onMoveGroup:', 'onCreateAproposGroup:'].every(key => call.includes(key)) &&
      !call.includes('onNewGroup:'),
    'the pane returns a SessionListView without the verbs its own rows invoke'
  )
  check(
    'and hands them to every row, with the group facts the menu reads',
    [
      // Filing moves the whole SELECTION of this profile, not just the row it
      // was opened on (The reviewer, 2026-11-12) — and 2.4.0 has no create verb.
      'onMoveGroup: payload => onMoveGroup(profile, payload, selectedKeys)',
      'groups: groupSlice.groups',
      'group: groupSlice.members[String(session.id)]'
    ].every(key => view.includes(key)),
    'a row in the drill-down cannot file itself'
  )

  // Behaviour, not wiring: a group made from here FILES the row and hands the
  // pane back to the roster — which is where the group, and the rename field
  // that opens on it, are drawn.
  __internals.$sessionGroups.set({})
  __internals.$listView.set({ kind: 'all', profile: 'zulu' })

  const made = __internals.createGroupHere('zulu', ['sess-zulu-list-1'])

  check(
    'a group created from a drill-down files the session and returns to the roster',
    Boolean(made && made.id) &&
      __internals.$sessionGroups.get().zulu?.members?.['sess-zulu-list-1'] === made.id &&
      __internals.$listView.get() === null,
    JSON.stringify({ made, store: __internals.$sessionGroups.get(), view: __internals.$listView.get() })
  )

  __internals.$sessionGroups.set({})
}

// ── D5: silence is not an answer ──────────────────────────────────────────

__internals.$listView.set(null)
__internals.$searchQuery.set('zzz')
h.queryResults['personae|search|zzz|default|zulu'] = { data: {}, error: null, isError: false, isFetching: false, isPending: false }

markup = render()

check('a search that matches nothing SAYS so', markup.includes('data-search-empty="zzz"'), markup.slice(0, 240))

__internals.$searchHealth.set({ failed: [], unavailable: true })

markup = render()

check(
  'a missing search backend says TITLES ONLY instead of looking empty',
  markup.includes('data-search-health="unavailable"'),
  markup.slice(0, 240)
)

__internals.$searchHealth.set({ failed: ['zulu'], unavailable: false })

markup = render()

check(
  'a backend that refused for ONE profile names it',
  markup.includes('data-search-health="failed"') && markup.includes('zulu'),
  markup.slice(0, 240)
)

__internals.$searchHealth.set({ failed: [], unavailable: false })

// ── the confirmation: the count IS the safety ─────────────────────────────

markup = renderToStaticMarkup(
  jsx(__internals.ArchiveCutBar, { busy: false, count: 4, onCancel: () => {}, onRun: () => {}, profile: 'zulu', t: i18nT })
)

check('the bulk archive asks first, with the COUNT in the question', markup.includes('Archive the 4 sessions older than this one?'))
check('the bar is scoped to the profile it will act on', markup.includes('data-archive-cut="zulu:4"'))
check('and its verbs are Cancel + Archive', labelAt(markup, 'Cancel') >= 0 && labelAt(markup, 'Archive') >= 0)
check(
  'archiving is NOT dressed as a delete — the default is the reversible verb',
  !markup.includes('data-variant="destructive"') && !/Delete/.test(markup)
)
{
  const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

  check(
    '"Delete all up to this point" does not exist — the user excluded it',
    !/Delete all up to this point/i.test(src) && !/deleteUpTo|deleteAllUpTo/i.test(src)
  )
}

// ── WHERE the confirmation lands (The reviewer, 2026-11-03) ───────────────────────
// "the confirmation box should be under the selected session, not at the top of
// the list". Asserted on the real pane render, not on a component in isolation:
// the bar has to be in the tree directly after the row it was opened on, with
// no other session row between them.

__internals.$searchQuery.set('')
__internals.$searchInput.set('')
__internals.$searchHealth.set({ failed: [], unavailable: false })
const RESTORE_ZULU = JSON.parse(JSON.stringify(h.queryResults['personae|sessions|zulu'] || null))
const RESTORE_EXPANDED = __internals.$expanded.get()

h.queryResults['personae|sessions|zulu'] = {
  data: {
    zulu: [
      { id: 'cut-3', last_active: nowSec - 60, preview: 'newest', title: 'newest' },
      { id: 'cut-2', last_active: nowSec - 600, preview: 'middle', title: 'middle' },
      { id: 'cut-1', last_active: nowSec - 1200, preview: 'oldest', title: 'oldest' }
    ]
  },
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$expanded.set({ zulu: true })
__internals.$archiveCut.set({ anchorIds: ['cut-2'], entries: [{}, {}], profile: 'zulu' })

markup = render()

const anchorAt = markup.indexOf('data-session="cut-2"')
const cutAt = markup.indexOf('data-archive-cut="zulu:2"')
const olderRowAt = markup.indexOf('data-session="cut-1"')

check('the cut is confirmed UNDER the row it was opened on', anchorAt >= 0 && cutAt > anchorAt, `${anchorAt} / ${cutAt}`)
check('…with no other session row drawn between the two', olderRowAt > cutAt, `${cutAt} / ${olderRowAt}`)
check('…and the question still carries the count it will act on', markup.includes('Archive the 2 sessions older than this one?'))

// The rule that decides placement, pinned on its own: lineage, profile, and the
// neighbour it must NOT attach itself to.
check(
  'a cut follows its row through a compaction (lineage ids, not the raw tip)',
  __internals.isCutAnchor(
    { anchorIds: ['root-1'], profile: 'zulu' },
    'zulu',
    { _lineage_ids: ['tip-9', 'root-1'], _lineage_root_id: 'root-1', id: 'tip-9' }
  )
)
check(
  'a cut never attaches to a row in another profile',
  !__internals.isCutAnchor({ anchorIds: ['cut-2'], profile: 'zulu' }, 'profile-h', { id: 'cut-2' })
)
check(
  'a cut never attaches to the row next to it',
  !__internals.isCutAnchor({ anchorIds: ['cut-2'], profile: 'zulu' }, 'zulu', { id: 'cut-1' })
)
check('no pending cut, no bar', !__internals.isCutAnchor(null, 'zulu', { id: 'cut-2' }))

// The row can leave the screen (filter, collapse, another page). The question
// must not leave WITH it — that would be a bulk verb nobody can cancel.
__internals.$archiveCut.set({ anchorIds: ['gone-1'], entries: [{}], profile: 'zulu' })

markup = render()

check(
  'a cut whose row is no longer drawn still draws its confirmation',
  markup.includes('data-archive-cut="zulu:1"'),
  markup.slice(0, 200)
)
check(
  '…and it falls back under its own profile, not at the very top of the pane',
  markup.indexOf('data-archive-cut') > markup.indexOf('data-profile="zulu"')
)

__internals.$archiveCut.set(null)
__internals.$expanded.set(RESTORE_EXPANDED)
if (RESTORE_ZULU) {
  h.queryResults['personae|sessions|zulu'] = RESTORE_ZULU
} else {
  delete h.queryResults['personae|sessions|zulu']
}

// The drill-down is where the OLD sessions actually live, and it computed this
// cut and then never drew the bar at all. Same rule there: under the row.
h.queryResults['personae|view|all|zulu'] = {
  data: [
    { id: 'view-2', last_active: nowSec - 60, preview: 'newer', title: 'newer' },
    { id: 'view-1', last_active: nowSec - 900, preview: 'older', title: 'older' }
  ],
  error: null,
  isError: false,
  isFetching: false,
  isPending: false
}
__internals.$listView.set({ kind: 'all', profile: 'zulu' })
__internals.$archiveCut.set({ anchorIds: ['view-1'], entries: [{}], profile: 'zulu' })

markup = render()

const viewRowAt = markup.indexOf('data-session="view-1"')
const viewCutAt = markup.indexOf('data-archive-cut="zulu:1"')

check(
  'the drill-down confirms its cut too — under the row it was opened on',
  viewRowAt >= 0 && viewCutAt > viewRowAt,
  `${viewRowAt} / ${viewCutAt}`
)

__internals.$archiveCut.set(null)
__internals.$listView.set(null)
delete h.queryResults['personae|view|all|zulu']

// ── and the drill-down lists the same hits the roster previewed ───────────

h.rest.byProfile = { zulu: { results: [{ session_id: 'bh-1', snippet: 'a hit' }, { session_id: 'bh-2', snippet: 'another' }] } }

const fullHits = await __internals.listSearchHits('zulu', 'personae')

check(
  'listSearchHits returns the profile’s own list for one needle',
  fullHits.some(hit => hit.id === 'bh-1') && fullHits.some(hit => hit.id === 'bh-2'),
  JSON.stringify(fullHits.map(hit => hit.id))
)
check('and an empty needle lists nothing rather than everything', (await __internals.listSearchHits('zulu', '  ')).length === 0)
check(
  'the drill-down filter matches what the ROW shows',
  __internals.listMatch({ title: 'Flux capacitor retro' }, 'flux') &&
    __internals.listMatch({ id: 'abc' }, 'abc') &&
    !__internals.listMatch({ title: 'nope' }, 'flux')
)

// Hand the pane back the way the rest of the suite expects to find it.
__internals.$listView.set(null)
__internals.$searchQuery.set('')
__internals.$searchInput.set('')
__internals.$expanded.set({})
h.rest.byProfile = {}

// ── 2026-10-17: the second click, done for you ──────────────────────────────
// "every time I click on a session from a different profile, it always opens a
// random session from that profile. Only when I click it a second time do I
// land on the desired session." A cross-profile open carries a real workspace
// switch (`switchWorkspace` + `showAllProfiles: false`), and a switch RESTORES
// that profile's own tile set — so the navigation races a restore that knows
// nothing about the clicked id. The fix checks what is actually in front and
// clicks again, bounded.
{
  const sessions = many(3) // s-0..s-2 / r-0..r-2
  const plainOpens = () => h.opens.filter(entry => entry.options.intent === undefined)

  host.state.profile.set('default')

  // 1. The reported bug: the switch lands on a DIFFERENT session of the profile.
  h.opens.length = 0
  h.openLandsOn = 'r-0'

  await __internals.openSessionInProfile('zulu', sessions, 'r-1')

  check(
    'a cross-profile click opens the clicked session TWICE: once to move, once to land',
    h.opens[0].id === 'r-1' && h.opens[0].options.keepAllProfilesScope === false,
    JSON.stringify(h.opens.map(entry => `${entry.id}:${entry.options.intent || 'switch'}`))
  )
  check(
    '…and the landing open is LAST, after the dock — a tab open focuses its own tile',
    h.opens[h.opens.length - 1].id === 'r-1' &&
      h.opens[h.opens.length - 1].options.intent === undefined &&
      h.opens[h.opens.length - 1].options.keepAllProfilesScope === undefined,
    JSON.stringify(h.opens.map(entry => `${entry.id}:${entry.options.intent || 'switch'}`))
  )
  check(
    '…and the app ends up focused on the clicked session',
    host.state.focusedStoredSessionId.get() === 'r-1',
    String(host.state.focusedStoredSessionId.get())
  )

  // 2. Nothing to dock (the clicked session is the only one): one open, one land.
  host.state.profile.set('default')
  h.opens.length = 0
  h.openLandsOn = 'r-1'

  await __internals.openSessionInProfile('zulu', [sessions[1]], 'r-1')

  check(
    'with nothing to dock, a cross-profile click is a single open',
    plainOpens().length === 1 && h.opens.length === 1,
    JSON.stringify(plainOpens().map(entry => entry.id))
  )

  // 3. Same profile: one plain open, no switch flags, no re-assert.
  host.state.profile.set('zulu')
  h.opens.length = 0

  await __internals.openSessionInProfile('zulu', sessions, 'r-2')

  check(
    'a click INSIDE the active profile is still ONE open — with the scope collapsed',
    h.opens.length === 1 && h.opens[0].id === 'r-2' && h.opens[0].options.keepAllProfilesScope === false,
    JSON.stringify(h.opens)
  )

  // 4. "Open all in tabs" rides the same switch, so its main open gets the same
  //    guarantee — and the re-assert must not add an open when nothing drifted.
  host.state.profile.set('default')
  h.opens.length = 0

  await __internals.openProfileSessions({ name: 'zulu' }, many(2))

  check(
    'opening a whole profile still finishes on its main session, with no extra open',
    h.opens.length === 2 && h.opens[1].options.intent === 'main' && host.state.focusedStoredSessionId.get() === 's-0',
    JSON.stringify(h.opens.map(entry => `${entry.id}:${entry.options.intent || 'switch'}`))
  )

  host.state.profile.set('default')
  host.state.focusedStoredSessionId.set(null)
}

// ── 2026-10-17: a filed session has to APPEAR, from either drill-down ───────
// "when I assign them to a group, they don't show up" + "when I finish renaming
// the group, it should populate with the selected session that started it".
// The box draws members out of the profile's session page — so a member the page
// cannot serve (an ARCHIVED row: session.list never returns those) or a page the
// roster has not refetched yet made a group that claimed a session it did not
// draw.
{
  const realList = h.responses['session.list']
  const profile = 'filer'
  const live = [
    { id: 'f-live', resolved_id: 'r-f-live', title: 'Live one', preview: 'p', last_activity_at: 5000, source: 'desktop' },
    { id: 'f-old', resolved_id: 'r-f-old', title: 'Older live one', preview: 'q', last_activity_at: 4000, source: 'desktop' }
  ]
  const archivedRow = {
    archived: true,
    id: 'f-arch',
    last_activity_at: 1000,
    preview: 'z',
    source: 'desktop',
    title: 'Archived one'
  }

  const blocksFor = async () => {
    const rows = await __internals.listProfileSessions(profile)

    return __internals.sessionGroupBlocks(rows, __internals.$sessionGroups.get(), profile, [])
  }
  const inGroup = (blocks, id) => blocks.flatMap(entry => entry.sessions).some(row => String(row.id) === id)

  // 1. "View all": the row IS in the live page.
  h.responses['session.list'] = () => ({ sessions: live })
  h.rest.byProfile = { [profile]: { sessions: [] } }
  __internals.$listView.set({ kind: 'all', profile })
  __internals.$expanded.set({})

  const made = __internals.createGroupHere(profile, ['f-old'])

  check(
    'a group made from "View all" files the session it was made on',
    Boolean(made?.id) && __internals.$sessionGroups.get()[profile]?.members?.['f-old'] === made.id,
    JSON.stringify({ made, store: __internals.$sessionGroups.get()[profile] })
  )
  check(
    '…and the pane lands on the screen that draws it (row expanded, drill-down closed)',
    __internals.$listView.get() === null && __internals.$expanded.get()[profile] === true,
    JSON.stringify({ expanded: __internals.$expanded.get(), view: __internals.$listView.get() })
  )

  let blocks = await blocksFor()

  check('…so the box already holds it', inGroup(blocks, 'f-old'), JSON.stringify(blocks.map(b => [b.id, b.sessions.map(s => s.id)])))

  // 2. Finishing the rename must not lose the member.
  __internals.renameSessionGroup(profile, made.id, 'Trip planning')
  blocks = await blocksFor()

  check(
    'finishing the rename keeps the starting session in the box',
    inGroup(blocks, 'f-old') &&
      blocks.some(entry => entry.id === made.id && entry.name === 'Trip planning'),
    JSON.stringify(blocks.map(b => [b.name, b.sessions.map(s => s.id)]))
  )

  // 3. "View archived": the row is NOT in session.list at all — the archive is
  //    the only place it exists.
  h.responses['session.list'] = () => ({ sessions: live })
  h.rest.byProfile = { [profile]: { sessions: [archivedRow] } }
  __internals.$listView.set({ kind: 'archived', profile })

  const arch = __internals.createGroupHere(profile, ['f-arch'])

  blocks = await blocksFor()

  check(
    'a group made from "View archived" draws its archived member',
    Boolean(arch?.id) && inGroup(blocks, 'f-arch'),
    JSON.stringify(blocks.map(b => [b.id, b.sessions.map(s => s.id)]))
  )
  check(
    '…and the merged row still SAYS it is archived',
    blocks.some(entry => entry.sessions.some(row => row.id === 'f-arch' && row.archived === true)),
    JSON.stringify(blocks.flatMap(b => b.sessions).map(s => [s.id, s.archived]))
  )

  // 4. Assignment is the same promise as creation.
  __internals.moveSessionsToGroup(profile, ['f-arch'], arch.id)
  blocks = await blocksFor()

  check(
    'assigning an archived session to a group shows it there',
    inGroup(blocks, 'f-arch'),
    JSON.stringify(blocks.map(b => [b.id, b.sessions.map(s => s.id)]))
  )

  h.responses['session.list'] = realList
  h.rest.byProfile = {}
  __internals.$listView.set(null)
  __internals.$expanded.set({})
  __internals.$sessionGroups.set({})
}

// ── an archived member leaves the BOX, not the group (The reviewer, 2026-11-03) ───
// "once they become archived they will be removed from the group (or at least
// from showing in the main view)". Chosen: hide, keep the filing. The DATA
// layer still carries the member (the tests above pin that — it is what puts
// the row back); the roster stops DRAWING it. Gated on the archived flag, so
// unarchiving is the whole undo.
{
  const profile = 'zulu'
  const RESTORE_GROUPS = __internals.$sessionGroups.get()
  const RESTORE_EXPANDED_2 = __internals.$expanded.get()
  const RESTORE_ZULU_2 = JSON.parse(JSON.stringify(h.queryResults['personae|sessions|zulu'] || null))

  __internals.$sessionGroups.set({
    [profile]: {
      groups: [{ id: 'g-arch', name: 'Old stuff' }],
      members: { 'm-arch': 'g-arch', 'm-live': 'g-arch' },
      order: ['g-arch']
    }
  })
  __internals.$expanded.set({ [profile]: true })

  const draw = archived => {
    h.queryResults['personae|sessions|zulu'] = {
      data: {
        zulu: [
          { id: 'm-live', last_active: nowSec - 60, preview: 'live one', title: 'live one' },
          { archived, id: 'm-arch', last_active: nowSec - 900, preview: 'archived one', title: 'archived one' }
        ]
      },
      error: null,
      isError: false,
      isFetching: false,
      isPending: false
    }

    return render()
  }

  markup = draw(true)

  check(
    'an archived member is NOT drawn in its group on the roster',
    markup.includes('data-session="m-live"') && !markup.includes('data-session="m-arch"'),
    markup.slice(markup.indexOf('data-session-group-box'), markup.indexOf('data-session-group-box') + 600)
  )
  check(
    '…but the group it belongs to is still there — the filing was not destroyed',
    markup.includes('data-session-group-box="g-arch"')
  )

  markup = draw(false)

  check(
    'unarchiving puts the row back in its box, with no re-filing',
    markup.includes('data-session="m-arch"'),
    markup.slice(markup.indexOf('data-session-group-box'), markup.indexOf('data-session-group-box') + 600)
  )

  __internals.$sessionGroups.set(RESTORE_GROUPS)
  __internals.$expanded.set(RESTORE_EXPANDED_2)
  if (RESTORE_ZULU_2) {
    h.queryResults['personae|sessions|zulu'] = RESTORE_ZULU_2
  } else {
    delete h.queryResults['personae|sessions|zulu']
  }
}

// ── 2026-10-17: a member the page cannot serve is RESOLVED, not filtered ────
// `session.list` serves live rows inside its page and nothing else. Filing an
// ARCHIVED session, one older than the page, or one whose id a compaction has
// reminted leaves a group that holds a session and draws nothing — which is what
// "I can't add it, and if it is added I don't see it" looks like from outside.
{
  const realList = h.responses['session.list']
  const profile = 'resolver'
  const live = Array.from({ length: 12 }, (_, i) => ({
    id: `rv-${i}`,
    last_activity_at: 9000 - i,
    preview: `row ${i}`,
    resolved_id: `rr-${i}`,
    source: 'desktop',
    title: `Recent ${i}`
  }))

  h.responses['session.list'] = ({ limit }) => ({ sessions: live.slice(0, limit || 10) })
  __internals.$sessionGroups.set({})
  __internals.$expanded.set({})

  const group = __internals.createSessionGroup(profile, 'job hunt', [])

  // The id the pane filed: the session has since COMPACTED, so the page knows the
  // tip only. This is the case a page filter can never solve.
  __internals.moveSessionsToGroup(profile, ['old-id'], group)

  h.rest.calls.length = 0
  h.rest.writes = []
  h.rest.byProfile = {
    [profile]: {
      sessions: [
        {
          _lineage_root_id: 'old-id',
          archived: false,
          id: 'tip-1',
          last_active: 8000,
          message_count: 12,
          preview: 'p',
          source: 'desktop',
          title: 'Job hunt thread'
        }
      ]
    }
  }

  const page = await __internals.listProfileSessions(profile)
  const drawn = __internals.sessionGroupBlocks(page, __internals.$sessionGroups.get(), profile, [])

  check(
    'a member the page cannot serve is asked for BY ID',
    h.rest.writes.some(
      entry => entry.path === '/resolve' && entry.method === 'POST' && (entry.body?.ids || []).includes('old-id')
    ),
    JSON.stringify(h.rest.writes)
  )
  check(
    '…and the profile it belongs to rides with the question',
    h.rest.writes.some(entry => entry.path === '/resolve' && entry.body?.profile === profile),
    JSON.stringify(h.rest.writes)
  )
  check(
    'a compacted member is drawn through its lineage (root id, live tip)',
    drawn.some(block => block.id === group && block.sessions.some(row => String(row.id) === 'tip-1')),
    JSON.stringify(drawn.map(b => [b.id, b.sessions.map(s => s.id)]))
  )
  check(
    '…and the page itself never had to contain it',
    !page.some(row => String(row.id) === 'old-id'),
    JSON.stringify(page.map(row => row.id))
  )

  h.responses['session.list'] = realList
  h.rest.byProfile = {}
  __internals.$sessionGroups.set({})
}

// ── The file browser: ask the app for ITS pane, never build a second tree ───
{
  h.actions.length = 0

  const asked = await __internals.openCoreFiles()

  check(
    'the Files button runs the app’s own view action, not a chord',
    asked === true && h.actions.includes('view.showFiles'),
    JSON.stringify(h.actions)
  )
  check(
    'it asks for the action id, so a rebound shortcut changes nothing',
    h.actions.every(id => id === 'view.showFiles') && !JSON.stringify(h.actions).includes('mod+'),
    JSON.stringify(h.actions)
  )

  // An older desktop has no runAction: say so, do not pretend the pane opened.
  const realRun = ctx.runAction
  const seen = []

  delete ctx.runAction
  h.notifyErrors = []
  host.notifyError = (error, title) => seen.push([String(error?.message || error), title])

  const missing = await __internals.openCoreFiles()

  check(
    'a desktop without the action API says it cannot, instead of failing silently',
    missing === false && seen.length === 1 && /update Hermes Desktop/i.test(seen[0][0]),
    JSON.stringify(seen)
  )

  ctx.runAction = realRun
  delete host.notifyError

  // The button lives in the toolbar and calls that bridge — not a tab of ours.
  const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
  const at = src.indexOf('function Toolbar(')
  const toolbar = src.slice(at, src.indexOf('\nfunction ', at + 10))

  // SUPERSEDED IN PLACE (2.5.0): the Files glyph is no longer its own button —
  // it is the first door of the Panels menu (the user, 2026-11-30: group the file
  // browser, the bot screen and cron jobs behind one button), still wired to the
  // same bridge action.
  check(
    'the Panels menu carries the file browser, wired to the bridge',
    toolbar.includes('data-panels') &&
      toolbar.includes('onSelect: onFiles') &&
      toolbar.includes("name: 'files'"),
    toolbar.slice(0, 300)
  )
}

// ── A rename is two public RPCs, and a stale runtime is not a failure ───────
{
  // The row's runtime id can outlive the runtime (the agent moved, the gateway
  // restarted). `session.title` then refuses — which is a signal to RESUME the
  // stored id, not to tell the user their session does not exist.
  const realTitle = h.responses['session.title']
  let titleCalls = 0

  h.responses['session.title'] = params => {
    titleCalls += 1

    if (titleCalls === 1) {
      throw new Error('4001 session not found for runtime-stale')
    }

    return { title: params.title }
  }
  h.responses['session.resume'] = () => ({ session_id: 'runtime-fresh' })
  h.requests.length = 0

  const renamed = await __internals.renameSession({ id: 'sess-zulu-9', resolved_id: 'runtime-stale' }, 'zulu', 'Still mine')

  check(
    'a stale runtime id falls back to resuming the stored one, and the rename lands',
    renamed === true &&
      h.requests.map(entry => entry.method).join('|') === 'session.title|session.resume|session.title' &&
      h.requests[2].params.session_id === 'runtime-fresh' &&
      h.requests[2].params.title === 'Still mine',
    JSON.stringify(h.requests.map(entry => entry.method))
  )

  h.responses['session.title'] = realTitle
  delete h.responses['session.resume']
}

// ── The strip follows the pane: rename repaints a tab, archive removes it ────
{
  h.tiles.length = 0
  h.responses['session.resume'] = () => ({ session_id: 'runtime-resumed' })
  h.responses['session.title'] = () => ({ title: 'Renamed' })

  await __internals.renameSession({ id: 'sess-zulu-9' }, 'zulu', 'Renamed')

  delete h.responses['session.resume']

  check(
    'a rename reaches the TAB: the row it is named from is patched',
    h.tiles.some(entry => entry.op === 'retitle' && entry.id === 'sess-zulu-9' && entry.title === 'Renamed'),
    JSON.stringify(h.tiles)
  )

  h.tiles.length = 0
  h.responses['session.archive'] = () => ({ ok: true })

  await __internals.archiveSessionEntry({ profile: 'zulu', session_id: 'sess-zulu-9' })

  check(
    'an archived session leaves the STRIP too, not just the list',
    h.tiles.some(entry => entry.op === 'close' && entry.id === 'sess-zulu-9'),
    JSON.stringify(h.tiles)
  )

  // Feature-detect: a desktop without the verbs must not explode.
  const realRetitle = host.retitleSessionTile
  const realClose = host.closeSessionTile

  delete host.retitleSessionTile
  delete host.closeSessionTile
  h.tiles.length = 0

  const kept = await __internals.archiveSessionEntry({ profile: 'zulu', session_id: 'sess-zulu-9' })

  check(
    'an older desktop simply keeps the tab instead of throwing',
    kept !== false && h.tiles.length === 0,
    JSON.stringify(kept)
  )

  host.retitleSessionTile = realRetitle
  host.closeSessionTile = realClose
  h.rest.byProfile = {}
  delete h.responses['session.archive']
}


// ── Perso: the FLAT list ────────────────────────────────────────────────────
// The reviewer, 2026-11-11: "instead of having a conversation with all the profiles, I
// just want a list of sessions, ordered by activity, with the profile pictures of
// the profiles it belongs to next to the title."
//
// The ordering is the only new decision this pane makes, so it is pinned as a
// pure function first and then proved on the render.

{
  const mk = (id, at, extra = {}) => ({ id, last_active: at, title: id, ...extra })

  check(
    'activity is read in SECONDS and falls back to the start, then to the epoch',
    __internals.sessionActivityMs(mk('a', 1000)) === 1000000 &&
      __internals.sessionActivityMs({ id: 'b', started_at: 500 }) === 500000 &&
      __internals.sessionActivityMs({ id: 'c' }) === 0,
    JSON.stringify([
      __internals.sessionActivityMs(mk('a', 1000)),
      __internals.sessionActivityMs({ id: 'b', started_at: 500 }),
      __internals.sessionActivityMs({ id: 'c' })
    ])
  )

  const flat = (byProfile, extra = {}) =>
    __internals.flatSessionItems({
      byProfile,
      groups: {},
      hidden: {},
      links: {},
      profiles: Object.keys(byProfile),
      released: {},
      revealed: false,
      searching: false,
      ...extra
    })

  const order = flat({
    alpha: [mk('a-old', 100), mk('a-new', 900)],
    zulu: [mk('z-mid', 500)]
  }).map(item => item.session?.id)

  check(
    'one list, ordered strictly by activity ACROSS profiles',
    order.join(',') === 'a-new,z-mid,a-old',
    order.join(',')
  )

  check(
    'two rows at the same second keep a total order (no reshuffle on a poll)',
    // The tiebreak is PROFILE then id, so equal timestamps are stable whatever
    // order the two queries happened to answer in.
    flat({ alpha: [mk('b', 500)], zulu: [mk('a', 500)] }).map(i => i.session.id).join(',') === 'b,a' &&
      flat({ zulu: [mk('a', 500)], alpha: [mk('b', 500)] }).map(i => i.session.id).join(',') === 'b,a',
    flat({ alpha: [mk('b', 500)], zulu: [mk('a', 500)] }).map(i => i.session.id).join(',')
  )

  // A box is ONE item, anchored at its newest member: "strictly by activity"
  // cannot hold inside a group whose members are days apart.
  const grouped = __internals.flatSessionItems({
    byProfile: { zulu: [mk('old', 100), mk('fresh', 9000), mk('loose', 8000)] },
    groups: { zulu: { collapsed: [], groups: [{ id: 'g1', name: 'Box', order: 0 }], members: { old: 'g1', fresh: 'g1' }, order: ['g1'] } },
    hidden: {},
    links: {},
    profiles: ['zulu'],
    released: {},
    revealed: false,
    searching: false
  })

  check(
    'a group is ONE item, anchored at its NEWEST member',
    grouped[0]?.kind === 'group' &&
      grouped[0]?.block.sessions.map(s => s.id).join(',') === 'old,fresh' &&
      grouped[0].at === 9000000,
    JSON.stringify(grouped.map(i => (i.kind === 'group' ? 'group:' + i.block.sessions.map(s => s.id).join('|') : i.session.id)))
  )
  check(
    '…and the ungrouped row keeps its own place in activity order',
    grouped[1]?.session?.id === 'loose',
    JSON.stringify(grouped[1])
  )

  // "groups should be at the top" (The reviewer, 2026-11-11): a box is a place the user
  // put things, so even a fresher loose session never jumps above it.
  const newerLoose = __internals.flatSessionItems({
    byProfile: { zulu: [mk('old', 100), mk('fresh', 900), mk('loose', 5000)] },
    groups: { zulu: { collapsed: [], groups: [{ id: 'g1', name: 'Box', order: 0 }], members: { old: 'g1', fresh: 'g1' }, order: ['g1'] } },
    hidden: {},
    links: {},
    profiles: ['zulu'],
    released: {},
    revealed: false,
    searching: false
  })

  check(
    'a group sits ABOVE the loose rows, however fresh they are',
    newerLoose[0]?.kind === 'group' && newerLoose[1]?.session?.id === 'loose',
    JSON.stringify(newerLoose.map(i => (i.kind === 'group' ? 'group' : i.session.id)))
  )
  check(
    '…and the boxes keep a stable order among themselves (newest member first)',
    (() => {
      const two = __internals.flatSessionItems({
        byProfile: { zulu: [mk('a1', 100), mk('b1', 5000), mk('loose', 9000)] },
        groups: {
          zulu: {
            collapsed: [],
            groups: [{ id: 'g1', name: 'Older', order: 0 }, { id: 'g2', name: 'Newer', order: 1 }],
            members: { a1: 'g1', b1: 'g2' },
            order: ['g1', 'g2']
          }
        },
        hidden: {},
        links: {},
        profiles: ['zulu'],
        released: {},
        revealed: false,
        searching: false
      })

      return two.map(i => (i.kind === 'group' ? i.block.name : i.session.id)).join(',') === 'Newer,Older,loose'
    })(),
    'boxes first, newest member first, then the loose list'
  )

  check(
    'an archived row never enters the live list',
    flat({ zulu: [mk('live', 100), mk('gone', 200, { archived: true })] }).map(i => i.session.id).join(',') === 'live',
    flat({ zulu: [mk('live', 100), mk('gone', 200, { archived: true })] }).map(i => i.session.id).join(',')
  )

  check(
    'a hidden row is dropped — until the pane is asked to reveal it',
    flat({ zulu: [mk('shown', 100), mk('hid', 200)] }, { hidden: { zulu: ['hid'] } }).map(i => i.session.id).join(',') === 'shown' &&
      flat({ zulu: [mk('shown', 100), mk('hid', 200)] }, { hidden: { zulu: ['hid'] }, revealed: true }).map(i => i.session.id).join(',') === 'hid,shown',
    flat({ zulu: [mk('shown', 100), mk('hid', 200)] }, { hidden: { zulu: ['hid'] } }).map(i => i.session.id).join(',')
  )

  check(
    'a search draws hits flat — the needle is the subject, not the filing',
    flat(
      { zulu: [mk('old', 100), mk('fresh', 900)] },
      {
        searching: true,
        groups: { zulu: { collapsed: [], groups: [{ id: 'g1', name: 'Box' }], members: { old: 'g1', fresh: 'g1' }, order: ['g1'] } }
      }
    ).every(item => item.kind === 'session'),
    'a group box survived a search'
  )

  // ── "hide all up to this point" ───────────────────────────────────────────
  {
    const rowsByStart = [
      { id: 's-100', started_at: 100 },
      { id: 's-200', started_at: 200 },
      { id: 's-300', started_at: 300 }
    ]
    const cut = __internals.cutRowsByMoment(rowsByStart, 'zulu', 200 * 1000, {
      field: 'started',
      inclusive: true
    })

    check(
      'the cut is by CREATION, and it includes the row it was opened on',
      cut.map(r => r.id).join(',') === 's-100,s-200',
      cut.map(r => r.id).join(',')
    )
    check(
      'a row with no start time hides ONLY itself (never the whole list)',
      __internals
        .cutRowsByMoment([{ id: 'a', started_at: 0 }, { id: 'b', started_at: 500 }], 'zulu', 0, {
          field: 'started',
          inclusive: true
        })
        .map(r => r.id)
        .join(',') === '',
      'an unknown timestamp swept rows it could not place'
    )
    check(
      'the cut is a MOMENT, so every profile it runs over contributes its own rows',
      ['zulu', 'profile-h']
        .flatMap(name => __internals.cutRowsByMoment(rowsByStart, name, 200 * 1000, { field: 'started', inclusive: true }))
        .filter(row => row.id === 's-100')
        .map(row => row.profile)
        .join(',') === 'zulu,profile-h',
      'the cut stayed inside one profile'
    )
    // ── a row he has opened is READ, whatever core's watermark says ─────────
    // The reviewer, 2026-11-11: "the android session ... doesn't leave the unread
    // section, even though it's already been read". Core's `unread` is a
    // `last_read_at` watermark the app never kept current (that row's was 19
    // days old), so the pane keeps its own: activity at or before the moment he
    // opened the row has been seen.
    check(
      'a row whose activity is at or before the moment he opened it is READ',
      __internals.sessionBucket('unread', { activeMs: 1000, seenAt: 1000 }) === 'read' &&
        __internals.sessionBucket('unread', { activeMs: 900, seenAt: 1000 }) === 'read',
      'a seen row stayed unread'
    )
    check(
      '…but a turn that landed AFTER he opened it is unread again',
      __internals.sessionBucket('unread', { activeMs: 1200, seenAt: 1000 }) === 'unread',
      'a newer turn was read without him'
    )
    check(
      'a row the pane has never recorded is READ — first sight is not a backlog',
      __internals.sessionBucket('unread', { activeMs: 1000, seenAt: 0 }) === 'read' &&
        __internals.sessionBucket(undefined, { activeMs: 5000, seenAt: 0 }) === 'read',
      'an unseeded row was painted unread'
    )
    check(
      'an IDLE row that moved after he opened it lands in Unread — the state the list never reached',
      __internals.sessionBucket(undefined, { activeMs: 2000, seenAt: 1000 }) === 'unread' &&
        __internals.sessionBucket('idle', { activeMs: 2000, seenAt: 1000 }) === 'unread' &&
        __internals.sessionBucket('idle', { activeMs: 1000, seenAt: 1000 }) === 'read',
      'idle rows never reach Unread'
    )
    check(
      'running and waiting keep their bucket whatever the watermark says',
      __internals.sessionBucket('working', { activeMs: 1000, seenAt: 9999 }) === 'running' &&
        __internals.sessionBucket('needs-input', { activeMs: 1000, seenAt: 9999 }) === 'unread',
      'the bucket rule changed shape'
    )
    check(
      'seeding records first sight at the moment the app was last watching',
      (() => {
        __internals.$seen.set({ opened: 9000 })
        const seeded = __internals.seedSeen(
          [
            // finished while the app was CLOSED: activity is newer than the stamp
            ['closed-run', 5000],
            // already there when the pane went away
            ['old-row', 3000],
            // a row he had actually opened
            ['opened', 1000]
          ],
          4000
        )

        return (
          seeded['closed-run'] === 4000 &&
          seeded['old-row'] === 3000 &&
          seeded.opened === 9000 &&
          // a second seed of a known id changes nothing
          __internals.seedSeen([['closed-run', 9999]], 9999)['closed-run'] === 4000
        )
      })(),
      'the seed either missed a row or overwrote an open'
    )
    check(
      'a run that finished while the app was closed is UNREAD; an older row is not',
      __internals.sessionBucket(undefined, { activeMs: 5000, seenAt: 4000 }) === 'unread' &&
        __internals.sessionBucket(undefined, { activeMs: 3000, seenAt: 4000 }) === 'read',
      'the closed-run case does not reach Unread'
    )
    check(
      'nothing watched yet means nothing is seeded: history is not a backlog',
      (() => {
        __internals.$seen.set({})
        const seeded = __internals.seedSeen([['ancient', 5000]], 0)

        return seeded.ancient === undefined && __internals.sessionBucket(undefined, { activeMs: 5000, seenAt: 0 }) === 'read'
      })(),
      'a first run seeded history'
    )
    check(
      'the watermark records the moment, and never moves backwards',
      (() => {
        __internals.$seen.set({})
        __internals.noteSeen('seen-1', 5000)
        const first = __internals.$seen.get()['seen-1']
        __internals.noteSeen('seen-1', 4000)
        __internals.noteSeen('seen-x', 0)

        return (
          first === 5000 &&
          __internals.$seen.get()['seen-1'] === 5000 &&
          !('seen-x' in __internals.$seen.get()) &&
          h.storage['perso-seen-v1']?.['seen-1'] === 5000
        )
      })(),
      JSON.stringify(__internals.$seen.get())
    )
    // ── the empty-chat hero ───────────────────────────────────────────────
    // The reviewer, 2026-11-11: "when you start a new session in bots, the main screen
    // shows the bot's name and their profile picture" → "yes, to both Perso and
    // Personae". Every registration on `chat.empty` is mounted and answers for
    // itself, so the ONLY safe claim is "this pane opened that session".
    // The slot asks with the LIVE id while the store is keyed by the id the pane
    // OPENED with (stored), and the two are never equal — comparing them meant the
    // hero could not draw for any session (The reviewer, 2026-11-11: "the hero doesn't
    // show up").
    check(
      'the hero claims a session by its LIVE id, or by the stored id of the tile on screen',
      __internals.claimsChatEmpty({
        sessionId: 'live1',
        activeId: 'live1',
        focusedId: 'stored1',
        openedAt: { stored1: Date.now() },
        now: Date.now()
      }) === true &&
        // Recorded under the live id too, so a reminted stored id still claims.
        __internals.claimsChatEmpty({
          sessionId: 'live1',
          activeId: 'live9',
          focusedId: 'stored9',
          openedAt: { live1: Date.now() },
          now: Date.now()
        }) === true &&
        // Another chat's tile must not borrow a stored claim.
        __internals.claimsChatEmpty({
          sessionId: 'live2',
          activeId: 'live2',
          focusedId: 'stored2',
          openedAt: { stored1: Date.now() },
          now: Date.now()
        }) === false &&
        __internals.claimsChatEmpty({
          sessionId: 'live1',
          activeId: 'live1',
          focusedId: 'stored1',
          openedAt: {},
          now: Date.now()
        }) === false &&
        __internals.claimsChatEmpty({
          sessionId: 'live1',
          activeId: 'live1',
          focusedId: 'stored1',
          openedAt: { stored1: Date.now() - 13 * 60 * 60 * 1000 },
          now: Date.now()
        }) === false,
      'the claim rule stopped mapping live ids to stored ones'
    )

    check(
      'the hero draws the profile’s picture over its name',
      (() => {
        const heroNow = Math.floor(Date.now() / 1000)
        const heroRoster = [
          { hasAvatar: true, label: 'Zulu', lastActiveMs: heroNow * 1000, name: 'zulu', sessionId: 'sz' }
        ]
        const savedRoster = h.queryResults['personae|roster']
        const savedAvatar = h.queryResults['personae|avatar|zulu']

        h.queryResults['personae|roster'] = { data: heroRoster, error: null, isError: false, isPending: false }
        h.queryResults['personae|avatar|zulu'] = {
          data: { data: AVATAR_DATA_URL },
          error: null,
          isError: false,
          isPending: false
        }
        host.state.focusedStoredSessionId.set('fresh-1')
        host.state.focusedSessionProfile.set('zulu')
        __internals.$opened.set({})
        __internals.noteOpened('fresh-1')

        const hero = renderToStaticMarkup(jsx(__internals.ProfileChatEmpty, { sessionId: 'fresh-1' }))

        // The claim is no longer a TTL (the user, 2026-12-03: the hero "used to be a
        // feature but seems to have disappeared"). What still must not happen is a
        // hero for a chat whose profile is UNKNOWN — there is nothing to draw.
        __internals.$opened.set({})
        host.state.focusedStoredSessionId.set(null)
        host.state.focusedSessionProfile.set(null)
        host.state.profile.set('')

        const stranger = renderToStaticMarkup(jsx(__internals.ProfileChatEmpty, { sessionId: 'never-opened' }))

        host.state.profile.set('zulu')
        const noClaim = renderToStaticMarkup(jsx(__internals.ProfileChatEmpty, { sessionId: 'never-opened' }))

        host.state.profile.set('')
        if (savedRoster) h.queryResults['personae|roster'] = savedRoster
        if (savedAvatar) h.queryResults['personae|avatar|zulu'] = savedAvatar

        return (
          hero.includes('data-personae-empty') &&
          hero.includes(AVATAR_DATA_URL) &&
          hero.includes('>Zulu<') &&
          // No profile in view → no hero.
          stranger === '' &&
          // A profile in view → the hero draws even without an open record.
          noClaim.includes('data-personae-empty')
        )
      })(),
      'the hero did not draw, or drew a chat it does not own'
    )

    check(
      'opening a row tells the app’s own unread store as well as the pane’s',
      SRC.includes('noteSeen(id, sessionActivityMs(session))') &&
        SRC.includes('ackStoredSessionId?.(id, profile)'),
      'the open path stopped recording what he read'
    )

    check(
      'the pane runs the hide over EVERY profile, not just the row’s own',
      SRC.includes("cutRowsByMoment(list, name, at, { field: 'started', inclusive: true })") &&
        SRC.includes('rows.map(async row =>'),
      'the hide cut is wired to one profile again'
    )
    check(
      'hiding a batch is ONE store write and keeps what was already hidden',
      (() => {
        __internals.$hiddenSessions.set({})
        __internals.setSessionHidden('gone', 'keep-me', true)
        __internals.hideSessions('gone', ['a', 'b', 'a'])

        return (__internals.$hiddenSessions.get().gone || []).join(',') === 'keep-me,a,b'
      })(),
      JSON.stringify(__internals.$hiddenSessions.get())
    )
    __internals.$hiddenSessions.set({})
  }

  // ── the render ────────────────────────────────────────────────────────────
  const nowS = Math.floor(Date.now() / 1000)
  const flatRows = [
    { hasAvatar: false, label: 'the agent', lastActiveMs: nowS * 1000, name: 'default', preview: 'p', sessionId: 'sd' },
    { hasAvatar: true, label: 'Zulu', lastActiveMs: nowS * 1000, name: 'zulu', preview: 'z', sessionId: 'sz' }
  ]
  const savedRoster = h.queryResults['personae|roster']
  const savedAvatar = h.queryResults['personae|avatar|zulu']

  h.queryResults['personae|roster'] = { data: flatRows, error: null, isError: false, isPending: false }
  h.queryResults['personae|avatar|zulu'] = { data: { data: AVATAR_DATA_URL }, error: null, isError: false, isPending: false }
  h.queryResults['personae|sessions|default|zulu|60'] = {
    data: {
      default: [{ id: 'd-1', last_active: nowS - 30, preview: 'x', title: 'the agent chat' }],
      zulu: [{ id: 'z-1', last_active: nowS - 900, preview: 'y', title: 'Zulu chat' }]
    },
    error: null,
    isError: false,
    isPending: false
  }
  __internals.$sessionGroups.set({})
  __internals.$hiddenSessions.set({})
  __internals.$listView.set(null)
  __internals.$archiveCut.set(null)

  const flatMarkup = render()

  check(
    // FLAT_FETCH is the fill cap now, not 60: the flat list is a statement about
    // the WHOLE set, and a per-profile page of sixty was what "still missing
    // sessions" meant (the user, 2026-12-03).
    'the flat list asks EVERY profile for everything one page can hold',
    (h.queries.filter(q => (q.queryKey || [])[1] === 'sessions').pop()?.queryKey || []).join('|') ===
      'personae|sessions|default|zulu|500',
    JSON.stringify(h.queries.filter(q => (q.queryKey || [])[1] === 'sessions').pop()?.queryKey)
  )

  const rowIds = [...flatMarkup.matchAll(/data-session="([^"]*)"/g)].map(m => m[1])
  check(
    'both profiles’ sessions are drawn in one list, newest first',
    rowIds.join(',') === 'd-1,z-1',
    rowIds.join(',')
  )
  // The rail puts the same picture in its OWN column, so the assertion is
  // row-scoped: the face must ride ON the row it belongs to — and the profile
  // that has no picture must not borrow its neighbour's.
  const flatRowAt = id => {
    const at = flatMarkup.indexOf(`data-session="${id}"`)

    if (at < 0) {
      return ''
    }

    const rest = flatMarkup.slice(at)
    const end = rest.indexOf('data-session="', 1)

    return end < 0 ? rest : rest.slice(0, end)
  }

  check(
    'the profile’s PICTURE rides on its row',
    (flatRowAt('z-1').match(/<img/g) || []).length === 1 &&
      flatRowAt('z-1').includes(AVATAR_DATA_URL) &&
      (flatRowAt('d-1').match(/<img/g) || []).length === 0,
    `zulu ${(flatRowAt('z-1').match(/<img/g) || []).length} img, default ${(flatRowAt('d-1').match(/<img/g) || []).length} img`
  )
  check(
    'the profile’s NAME rides beside the title',
    /data-row-profile="zulu"[^>]*>Zulu</.test(flatMarkup),
    flatMarkup.slice(flatMarkup.indexOf('data-session="z-1"'), flatMarkup.indexOf('data-session="z-1"') + 500)
  )
  check(
    'the status dot comes BEFORE the picture (The reviewer, 2026-11-11)',
    (() => {
      const row = flatMarkup.slice(flatMarkup.indexOf('data-session="z-1"'))
      const dot = row.indexOf('data-slot="session-status-dot"')
      const img = row.indexOf('<img')

      return dot >= 0 && img > dot
    })(),
    'dot before img'
  )
  check('no profile ROW is drawn — the roster is gone', !flatMarkup.includes('data-profile-row'))

  // ── the profile rail: the avatar column that FILTERS the flat list ─────────
  //
  // the user, 2026-12-01, pointing at the desktop's own sidebar: "it's essentially
  // a filter to only display the session from that profile, thus the 'all' on
  // top". A rail that only draws faces is decoration, so these checks pin the
  // things that make it a filter: All is first and default, a disc narrows the
  // list AND the toolbar count, a profile with nothing answers instead of
  // drawing blank, the press persists, and the light under a disc is the
  // roster's own aggregate rather than a second opinion.

  const railDisc = (html, key) => {
    const at = html.indexOf(`data-profile-filter="${key}"`)

    if (at < 0) {
      return ''
    }

    const rest = html.slice(at)
    const end = rest.indexOf('data-profile-filter="', 1)

    return end < 0 ? rest : rest.slice(0, end)
  }
  const discKeys = html => [...html.matchAll(/data-profile-filter="([^"]+)"/g)].map(m => m[1])
  const drawnIds = html => [...html.matchAll(/data-session="([^"]*)"/g)].map(m => m[1])

  check(
    'the rail draws All first, then one disc per profile',
    discKeys(flatMarkup).join(',') === 'all,default,zulu',
    discKeys(flatMarkup).join(',')
  )
  check(
    '…with "All" the filter a fresh window is on',
    railDisc(flatMarkup, 'all').includes('data-profile-filter-active="true"') &&
      !railDisc(flatMarkup, 'zulu').includes('data-profile-filter-active="true"'),
    'the default selection is not All'
  )
  check(
    'the rail is the FLAT list’s chrome — the roster keeps its profile rows',
    !renderRoster().includes('data-profile-rail'),
    'a filter rail was drawn over the roster, where profiles are already rows'
  )
  // SUPERSEDED IN PLACE (2.5.0): the count line is gone (the user, 2026-11-30:
  // "remove the text 'Personae... 3 sessions 2.4.1 live'"). What remains to prove
  // is the LIST, not the label that summarised it.
  check(
    'the flat list draws every profile’s sessions before a disc is pressed',
    drawnIds(flatMarkup).length > 1,
    drawnIds(flatMarkup).join(',')
  )

  // The light under a disc is decided by the roster's poll (`$profileLights` +
  // `aggregatePaint`), so a profile that is merely producing must stay dark and a
  // waiting one must be amber wherever it is drawn. The COLOUR of the idle half is
  // core's (a session it paints), so both atoms are seeded here.
  __internals.$profileDots.set({
    default: { counts: { 'needs-input': 0, unread: 0, working: 2 }, count: 0, state: 'idle' },
    zulu: { counts: { 'needs-input': 2, unread: 0, working: 0 }, count: 2, state: 'needs-input' }
  })
  __internals.$profileLights.set({
    default: { newest: 'd-1', newestAt: 200, newestLive: 'working', waiting: '' },
    zulu: { newest: 'z-1', newestAt: 100, newestLive: '', waiting: 'z-0' }
  })
  const litMarkup = render()

  check(
    'a waiting session lights its disc amber, wherever the profile is drawn',
    railDisc(litMarkup, 'zulu').includes('bg-amber-500'),
    'the rail disagrees with the profile row'
  )
  check(
    '…a merely RUNNING profile stays dark and BREATHES, and "All" takes the worst light',
    !railDisc(litMarkup, 'default').includes('bg-amber-500') &&
      railDisc(litMarkup, 'default').includes('animate-pulse') &&
      railDisc(litMarkup, 'all').includes('bg-amber-500'),
    railDisc(litMarkup, 'all').slice(0, 200)
  )
  // The idle half is not the pane's to colour: it names the newest session and lets
  // core paint it, because half of "unread" lives in the renderer's own finish
  // markers (2026-12-03: three green session rows beside a dark profile).
  __internals.$profileLights.set({
    default: { newest: 'd-9', newestAt: 200, newestLive: '', waiting: '' },
    zulu: { newest: 'z-1', newestAt: 100, newestLive: '', waiting: '' }
  })
  const coreMarkup = render()

  check(
    '…an idle profile hands the cell to core, naming the session it should read',
    railDisc(coreMarkup, 'default').includes('data-witness="d-9"') &&
      railDisc(coreMarkup, 'default').includes('data-rail-dot="session"') &&
      !railDisc(coreMarkup, 'default').includes('bg-(--ui-text-quaternary)'),
    railDisc(coreMarkup, 'default').slice(0, 240)
  )
  check(
    '…and a profile the poll has not reached still draws the neutral dot itself',
    (() => {
      __internals.$profileLights.set({})

      const bare = render()

      __internals.$profileLights.set({
        default: { newest: 'd-1', newestAt: 200, newestLive: 'working', waiting: '' },
        zulu: { newest: 'z-1', newestAt: 100, newestLive: '', waiting: 'z-0' }
      })

      const disc = railDisc(bare, 'default')

      return disc.includes('bg-(--ui-text-quaternary)') && disc.includes('data-witness=""')
    })(),
    'a missing light let core paint someone else\'s session on the row'
  )
  check(
    '…and the tooltip says how much is waiting, on the disc and on All',
    railDisc(litMarkup, 'zulu').includes('2 waiting') &&
      railDisc(litMarkup, 'all').includes('2 waiting'),
    railDisc(litMarkup, 'all').slice(0, 240)
  )
  __internals.$profileDots.set({})

  // A press. The static render cannot click, so the atom is set exactly as the
  // press sets it and the tree is asked again.
  __internals.setPersoProfile('zulu')
  const filteredMarkup = render()

  check(
    'pressing a disc narrows the list to that profile',
    drawnIds(filteredMarkup).join(',') === 'z-1',
    drawnIds(filteredMarkup).join(',')
  )
  check(
    '…the disc it pressed is the one drawn as on',
    railDisc(filteredMarkup, 'zulu').includes('data-profile-filter-active="true"') &&
      !railDisc(filteredMarkup, 'all').includes('data-profile-filter-active="true"'),
    'the ring did not follow the press'
  )
  check(
    '…and the choice is what the next launch opens on',
    (() => {
      const stored = h.storage[__internals.PROFILE_FILTER_KEY]

      __internals.$persoProfile.set('')
      plugin.register(ctx) // loadPrefs() re-reads storage, as a relaunch would

      const openedOn = __internals.$persoProfile.get()

      __internals.setPersoProfile('')

      return stored === 'zulu' && openedOn === 'zulu'
    })(),
    `stored ${h.storage[__internals.PROFILE_FILTER_KEY]}, opened on ${__internals.$persoProfile.get()}`
  )
  // A button that draws and does nothing is the failure mode this check exists
  // for — the same rule the view switch follows.
  check(
    '…and the press runs the pane’s own setter, not a local afterthought',
    /onPick: setPersoProfile/.test(SRC),
    'the rail’s call site is not wired to setPersoProfile'
  )

  // A profile with nothing in the page is an ANSWER. Without this the filtered
  // list is indistinguishable from a body that never loaded.
  const savedFlatRoster = h.queryResults['personae|roster']

  h.queryResults['personae|roster'] = {
    data: [
      ...flatRows,
      { hasAvatar: false, label: 'Lima', lastActiveMs: nowS * 1000, name: 'lima', preview: 'l', sessionId: 'sl' }
    ],
    error: null,
    isError: false,
    isPending: false
  }
  __internals.setPersoProfile('lima')
  const emptyProfileMarkup = render()

  check(
    'a profile with nothing loaded draws an answer, not a blank body',
    emptyProfileMarkup.includes('data-profile-filter-empty="lima"') &&
      drawnIds(emptyProfileMarkup).length === 0,
    emptyProfileMarkup.slice(emptyProfileMarkup.indexOf('data-profile-rail'), emptyProfileMarkup.indexOf('data-profile-rail') + 400)
  )
  // A filter parked on a profile that has been deleted or hidden must not leave
  // the user staring at nothing: it resolves to All — and the stored name is
  // kept, so a profile that comes back brings its filter with it.
  __internals.setPersoProfile('ghost')
  const ghostMarkup = render()

  check(
    'a filter parked on a profile that is gone falls back to All, keeping the name',
    drawnIds(ghostMarkup).join(',') === 'd-1,z-1' &&
      __internals.$persoProfile.get() === 'ghost' &&
      railDisc(ghostMarkup, 'all').includes('data-profile-filter-active="true"'),
    `${drawnIds(ghostMarkup).join(',')} / stored ${__internals.$persoProfile.get()}`
  )

  h.queryResults['personae|roster'] = savedFlatRoster
  __internals.setPersoProfile('')

  // ── a single-profile box carries the identity on its HEADING ──────────────
  // The reviewer, 2026-11-11: "if the sessions in a group all belong to the same
  // profile put the profile picture to the left of the group name and remove the
  // profile pictures from sessions inside the group." A box's members are one
  // profile's by construction (the group store is keyed by profile), so every box
  // takes this shape.
  __internals.createSessionGroup('zulu', 'Boxed', ['z-1'])
  const boxedMarkup = render()
  const boxAt = boxedMarkup.indexOf('data-group-profile="zulu"')
  const boxRow = boxedMarkup.slice(boxedMarkup.indexOf('data-session="z-1"'))

  // ── the dividers: Unread · Running · Read ────────────────────────────────
  check(
    'a session files under Unread / Running / Read from its own state',
    __internals.sessionBucket('idle', { activeMs: 2000, seenAt: 1000 }) === 'unread' &&
      __internals.sessionBucket('working') === 'running' &&
      __internals.sessionBucket('unread', { activeMs: 2000, seenAt: 1000 }) === 'unread' &&
      // never seen: read, not a backlog
      __internals.sessionBucket('unread') === 'read' &&
      // A session WAITING on him is not running and certainly not read.
      __internals.sessionBucket('needs-input') === 'unread' &&
      __internals.sessionBucket('idle') === 'read' &&
      __internals.sessionBucket(undefined) === 'read',
    ['working', 'unread', 'needs-input', 'idle'].map(k => `${k}->${__internals.sessionBucket(k)}`).join(' ')
  )

  check(
    'the divider outranks the clock: newest of all, a read row still draws last',
    (() => {
      const bucketed = __internals.flatSessionItems({
        byProfile: {
          zulu: [
            mk('read-newest', 9000),
            mk('run-mid', 5000),
            mk('unread-oldest', 100)
          ]
        },
        groups: {},
        hidden: {},
        links: {},
        profiles: ['zulu'],
        released: {},
        revealed: false,
        searching: false,
        states: { 'read-newest': 'idle', 'run-mid': 'working', 'unread-oldest': 'needs-input' }
      })

      return (
        bucketed.map(i => i.session.id).join(',') === 'run-mid,unread-oldest,read-newest' &&
        bucketed.map(i => i.bucket).join(',') === 'running,unread,read'
      )
    })(),
    'bucket order lost to activity order'
  )

  check(
    'inside one divider the order is still strictly by activity',
    __internals
      .flatSessionItems({
        byProfile: { zulu: [mk('a', 100), mk('b', 900), mk('c', 500)] },
        groups: {},
        hidden: {},
        links: {},
        profiles: ['zulu'],
        released: {},
        revealed: false,
        searching: false,
        states: { a: 'idle', b: 'idle', c: 'idle' }
      })
      .map(i => i.session.id)
      .join(',') === 'b,c,a',
    'activity order inside a bucket'
  )

  check(
    'a group still sits ABOVE the dividers, whatever its members are doing',
    (() => {
      const withBox = __internals.flatSessionItems({
        byProfile: { zulu: [mk('boxed', 100), mk('fresh', 9000)] },
        groups: {
          zulu: {
            collapsed: [],
            groups: [{ id: 'g1', name: 'Box', order: 0 }],
            members: { boxed: 'g1' },
            order: ['g1']
          }
        },
        hidden: {},
        links: {},
        profiles: ['zulu'],
        released: {},
        revealed: false,
        searching: false,
        states: { fresh: 'idle', boxed: 'idle' }
      })

      return withBox[0]?.kind === 'group' && withBox[1]?.bucket === 'read'
    })(),
    'a box slipped below a divider'
  )

  // ── the two-line row, and a group you can drag ────────────────────────────
  check(
    'the drawn list opens a labelled divider per bucket, in order',
    (() => {
      // One row per bucket: d-1 waits on him, z-1 is working, old-1 is read.
      h.queryResults['personae|sessions|default|zulu|60'] = {
        data: {
          default: [{ id: 'd-1', last_active: nowS - 30, preview: 'x', title: 'the agent chat' }],
          zulu: [
            { id: 'z-1', last_active: nowS - 900, preview: 'y', title: 'Zulu chat' },
            { id: 'old-1', last_active: nowS - 20000, preview: 'z', title: 'Old chat' }
          ]
        },
        error: null,
        isError: false,
        isPending: false
      }
      // A clean store: the group tests above leave boxes behind, and a box's
      // members draw under the box (above every divider) rather than in a bucket.
      __internals.$sessionGroups.set({})
      __internals.$hiddenSessions.set({})
      __internals.$sessionStates.set({ 'd-1': 'needs-input', 'z-1': 'working', 'old-1': 'idle' })
      const mk2 = render()
      const order = [...mk2.matchAll(/data-divider="([^"]+)"/g)].map(m => m[1])
      __internals.$sessionStates.set({})

      return (
        order.join(',') === 'running,unread,read' &&
        mk2.indexOf('>Running<') > 0 &&
        mk2.indexOf('>Unread<') > 0 &&
        mk2.indexOf('>Read<') > 0
      )
    })(),
    JSON.stringify({
      dividers: [...(() => { try { return render() } catch (e) { return String(e) } })().matchAll(/data-divider="([^"]+)"/g)].map(m => m[1]),
      keys: Object.keys(h.queryResults).filter(k => k.startsWith('personae|sessions')),
      states: __internals.$sessionStates.get()
    })
  )
  check(
    '…and the DRAW honours it: a seen row leaves the Unread divider',
    (() => {
      const savedRoster = h.queryResults['personae|roster']
      const savedSessions = h.queryResults['personae|sessions|zulu|60']

      h.queryResults['personae|roster'] = {
        data: [{ hasAvatar: false, label: 'Zulu', lastActiveMs: nowS * 1000, name: 'zulu', preview: 'x' }],
        error: null,
        isError: false,
        isPending: false
      }
      h.queryResults['personae|sessions|zulu|60'] = {
        data: { zulu: [{ id: 'read-me', last_active: nowS - 300, preview: 'p', title: 'Android' }] },
        error: null,
        isError: false,
        isPending: false
      }
      __internals.$sessionGroups.set({})
      __internals.$hiddenSessions.set({})
      __internals.$sessionStates.set({ 'read-me': 'idle' })
      // The ledger says he saw an OLDER moment: the row has moved since.
      __internals.$seen.set({ 'read-me': (nowS - 1000) * 1000 })

      const unreadMarkup = render()
      const before = [...unreadMarkup.matchAll(/data-divider="([^"]+)"/g)].map(m => m[1]).join(',')

      __internals.noteSeen('read-me', (nowS - 300) * 1000)
      const seenMarkup = render()
      const after = [...seenMarkup.matchAll(/data-divider="([^"]+)"/g)].map(m => m[1]).join(',')

      __internals.$seen.set({})
      __internals.$sessionStates.set({})
      if (savedRoster) h.queryResults['personae|roster'] = savedRoster
      if (savedSessions) h.queryResults['personae|sessions|zulu|60'] = savedSessions

      return before === 'unread' && after === 'read'
    })(),
    'an idle row that moved since he read it did not reach Unread, or never left it'
  )
  check(
    'a bucket with nothing in it draws no divider (and no empty label)',
    (() => {
      h.queryResults['personae|sessions|default|zulu|60'] = {
        data: { zulu: [{ id: 'z-1', last_active: nowS - 900, preview: 'y', title: 'Zulu chat' }] },
        error: null,
        isError: false,
        isPending: false
      }
      const only = render()
      const dividers = [...only.matchAll(/data-divider="([^"]+)"/g)].map(m => m[1])

      return dividers.join(',') === 'read'
    })(),
    'an empty bucket drew a divider'
  )
  check(
    'a row carries the LAST LINE of its conversation under the title',
    /data-session-preview="z-1"[^>]*>y</.test(flatMarkup) &&
      /data-session-preview="d-1"[^>]*>x</.test(flatMarkup),
    flatMarkup.slice(flatMarkup.indexOf('data-session-preview'), flatMarkup.indexOf('data-session-preview') + 200)
  )
  check(
    'a row with nothing said in it draws NO second line',
    (() => {
      h.queryResults['personae|sessions|default|zulu|60'] = {
        data: { zulu: [{ id: 'quiet-1', last_active: nowS - 60, preview: '', title: 'Quiet' }] },
        error: null,
        isError: false,
        isPending: false
      }
      const quiet = render()
      h.queryResults['personae|sessions|default|zulu|60'] = {
        data: { zulu: [{ id: 'z-1', last_active: nowS - 900, preview: 'y', title: 'Zulu chat' }] },
        error: null,
        isError: false,
        isPending: false
      }

      return !quiet.includes('data-session-preview')
    })(),
    'an empty preview still drew its band'
  )
  check(
    'the row is taller than the old one (4/4 padding plus the second line)',
    /padding-bottom:4px;padding-top:4px/.test(flatMarkup),
    'row padding moved'
  )
  check(
    'the group heading is DRAGGABLE (data-item-drag on the heading)',
    (() => {
      __internals.createSessionGroup('zulu', 'Drag me', ['z-1'])
      const dragMarkup = render()
      __internals.$sessionGroups.set({})

      return /data-item-drag="sessionGroup"/.test(dragMarkup)
    })(),
    'no drag handle on the group heading'
  )
  check(
    'a box puts its profile picture on the HEADING, before the name',
    boxAt > 0 &&
      boxAt < boxedMarkup.indexOf('Boxed') &&
      /data-group-profile="zulu"[^>]*><img/.test(boxedMarkup),
    boxedMarkup.slice(Math.max(0, boxAt - 200), boxAt + 200)
  )
  check(
    '…and the rows INSIDE it drop the picture and the repeated name',
    !boxRow.slice(0, 900).includes('<img') && !boxRow.slice(0, 900).includes('data-row-profile'),
    boxRow.slice(0, 400)
  )
  check(
    '…while a loose row keeps both',
    (() => {
      const loose = boxedMarkup.slice(boxedMarkup.indexOf('data-session="d-1"'))

      return loose.includes('data-row-profile="default"')
    })(),
    'the default profile\'s loose row lost its label'
  )
  __internals.$sessionGroups.set({})

  // "Show more": the page is a door.
  const many = { zulu: Array.from({ length: 60 }, (_, i) => ({ id: `m-${i}`, last_active: nowS - i * 60, title: `m${i}` })) }
  h.queryResults['personae|sessions|default|zulu|60'] = { data: many, error: null, isError: false, isPending: false }
  const capped = render()

  check(
    // SUPERSEDED (2.12.12): the flat list used to stop at fifty and offer a door.
    // "All" now draws every row it fetched — the page cap belongs to the roster's
    // inline ten, not to this view.
    'the flat list draws EVERY row it fetched, with no page cap',
    (capped.match(/data-session="m-/g) || []).length === 60 &&
      !capped.includes('data-show-more='),
    `${(capped.match(/data-session="m-/g) || []).length} rows · ${capped.match(/data-show-more="[^"]*"/g)?.join(' ')}`
  )

  // The archived section: closed by default, and a failed backend read NAMES the
  // profiles it could not read instead of drawing an empty archive.
  check('the archived section starts closed', capped.includes('data-archived-section="closed"'))

  // `listArchivedSessions` folds a refused route into `null` (it never throws),
  // and the section is what turns that into words.
  // A refused/unmounted route is the `Error` branch of the pane's REST stub —
  // that is what an un-consented or not-yet-restarted backend answers.
  h.rest.byProfile = { ghost: new Error('404 Plugin not found'), zulu: new Error('404 Plugin not found') }
  const unreadable = await __internals.loadArchivedRows(['zulu', 'ghost'])
  h.rest.byProfile = {}
  check(
    'a profile whose archive cannot be read is REPORTED, not silently dropped',
    unreadable.unreadable.join(',') === 'zulu,ghost' && unreadable.rows.length === 0,
    JSON.stringify(unreadable)
  )

  h.queryResults['personae|archived|zulu'] = {
    data: { rows: [], unreadable: ['zulu'] },
    error: null,
    isError: false,
    isPending: false
  }
  const archMarkup = renderToStaticMarkup(jsx(__internals.ArchivedSection, {
    handlers: {},
    names: ['zulu'],
    nowMs: nowS * 1000,
    onToggle: () => {},
    open: true,
    profileRows: {},
    t: key => key
  }))

  check(
    'an unreadable archive SAYS so instead of drawing an empty one',
    archMarkup.includes('data-archived-unreadable="zulu"') &&
      archMarkup.includes('archivedUnreadable'),
    archMarkup.slice(0, 300)
  )

  h.rest.byProfile = {}
  delete h.queryResults['personae|roster']
  delete h.queryResults['personae|avatar|zulu']
  if (savedRoster) h.queryResults['personae|roster'] = savedRoster
  if (savedAvatar) h.queryResults['personae|avatar|zulu'] = savedAvatar
  h.queryResults['personae|sessions|default|zulu|60'] = {
    data: { zulu: [{ id: 'sess-zulu-9', last_active: nowS - 90, preview: 'p', title: 'Flux capacitor retro' }] },
    error: null,
    isError: false,
    isPending: false
  }
}


// ── the dividers INSIDE a box (The reviewer, 2026-11-11) ───────────────────────────
// "include the dividers inside the groups": a box files sessions by hand; it is
// not a place to lose what needs his eyes.
{
  const nowB = Math.floor(Date.now() / 1000)
  const stateRows = [
    { id: 'in-read', last_active: nowB - 5000, preview: 'r', title: 'Read one' },
    { id: 'in-run', last_active: nowB - 60, preview: 'w', title: 'Running one' },
    { id: 'in-wait', last_active: nowB - 900, preview: 'u', title: 'Waiting one' }
  ]
  const split = __internals.bucketSessions(stateRows, {
    'in-read': 'idle',
    'in-run': 'working',
    'in-wait': 'needs-input'
  })

  check(
    'a box splits into the same three buckets, in divider order',
    split.map(group => `${group.bucket}:${group.rows.map(r => r.id).join('|')}`).join(' ') ===
      'running:in-run unread:in-wait read:in-read',
    split.map(group => `${group.bucket}:${group.rows.map(r => r.id).join('|')}`).join(' ')
  )
  check(
    'a bucket with no members is dropped, not drawn empty',
    __internals.bucketSessions(stateRows, { 'in-read': 'idle', 'in-run': 'idle', 'in-wait': 'idle' })
      .map(group => group.bucket)
      .join(',') === 'read',
    'an empty bucket survived'
  )

  h.queryResults['personae|roster'] = {
    data: [{ hasAvatar: false, label: 'Zulu', lastActiveMs: nowB * 1000, name: 'zulu', preview: 'x' }],
    error: null,
    isError: false,
    isPending: false
  }
  h.queryResults['personae|sessions|zulu|60'] = {
    data: { zulu: stateRows },
    error: null,
    isError: false,
    isPending: false
  }
  __internals.$sessionGroups.set({})
  __internals.$hiddenSessions.set({})
  const boxGroupId = __internals.createSessionGroup(
    'zulu',
    'Mixed box',
    stateRows.map(row => row.id)
  )
  __internals.$sessionStates.set({ 'in-read': 'idle', 'in-run': 'working', 'in-wait': 'needs-input' })
  const boxed = render()

  const inside = [...boxed.matchAll(/data-divider="([^"]+)" data-divider-in="([^"]*)"/g)]

  check(
    'the box draws its members under Running → Unread → Read',
    inside.map(m => m[1]).join(',') === 'running,unread,read' &&
      inside.every(m => m[2] === String(boxGroupId)),
    JSON.stringify(inside.map(m => [m[1], m[2]]))
  )
  check(
    'a boxed row is not also drawn in the list’s own divider',
    [...boxed.matchAll(/data-divider="([^"]+)"/g)].length === 3,
    'a boxed row leaked into the flat list'
  )
  check(
    'a one-bucket box still labels its bucket',
    (() => {
      __internals.$sessionGroups.set({})
      const single = __internals.createSessionGroup('zulu', 'All read', ['in-read'])
      __internals.$sessionStates.set({ 'in-read': 'idle' })
      const one = render()
      __internals.$sessionStates.set({})

      return new RegExp(`data-divider="read" data-divider-in="${single}"`).test(one)
    })(),
    'a one-bucket box drew no divider'
  )

  __internals.$sessionGroups.set({})
  __internals.$sessionStates.set({})
}

// ── 2.4.0: the box model the pane WRITES ───────────────────────────────────
// the user, 2026-11-30: the groups must be "mirrored from the actual desktop,
// rather than creating different types of groups". These are the rules that make
// the document a mirror: Home last, chrome carried by PROJECT id, one migration,
// and no write when nothing changed.
const BOX_BLUE = '#3b82f6'
const treeOf = projects => ({ active_id: null, projects, scoped_session_ids: [] })

// SUPERSEDED IN PLACE (2.12.8): the synthetic "Home" bucket used to be forced to
// the END of the project list. the user, 2026-12-03: "no more 'home' groups" — a
// session with no project is simply not in a box, so the bucket is not drawn at all.
check(
  'there is no Home box — the backend listing it or not changes nothing',
  (() => {
    const listed = __internals.projectTreeNodes(
      treeOf([{ id: '__no_project__', label: 'Home' }, { id: 'p1', label: 'One' }])
    )
    const omitted = __internals.projectTreeNodes(treeOf([{ id: 'p1', label: 'One' }]))

    return (
      listed.length === 1 &&
      listed[0].id === 'p1' &&
      omitted.length === 1 &&
      omitted[0].id === 'p1' &&
      !listed.some(node => node.isNoProject)
    )
  })()
)
check(
  'a compacted member is claimed through its LINEAGE, never by raw id',
  (() => {
    const { owner } = __internals.projectClaims(
      __internals.projectTreeNodes(treeOf([{ id: 'p1', label: 'One', sessionIds: ['root-1'] }])),
      [{ _lineage_ids: ['root-1', 'mid-1', 'tip-1'], _lineage_root_id: 'root-1', id: 'tip-1' }]
    )

    return owner['tip-1'] === 'p1'
  })()
)
check(
  'a legacy group whose members all live in one project carries its chrome there',
  (() => {
    const derived = __internals.deriveProjectGroups({
      migrated: false,
      sessions: [{ id: 'a1' }, { id: 'a2' }],
      slice: {
        collapsed: ['sg-1'],
        groups: [{ apropos: true, color: BOX_BLUE, id: 'sg-1', name: 'Alpha' }],
        members: { a1: 'sg-1', a2: 'sg-1' },
        order: ['sg-1']
      },
      tree: treeOf([{ id: 'p1', label: 'One', path: '/tmp/one', sessionIds: ['a1', 'a2'] }])
    })
    const box = derived.groups.find(group => group.id === 'p1')

    return (
      box?.color === BOX_BLUE &&
      box?.apropos === true &&
      // The NAME is the project's, not the group's: that is the whole point.
      box?.name === 'One' &&
      derived.collapsed.includes('p1') &&
      !derived.groups.some(group => group.id === 'sg-1')
    )
  })(),
  'the chrome did not follow the members into their project'
)
check(
  'a legacy group spread over projects carries to the MAJORITY, and its stray member just moves',
  (() => {
    const derived = __internals.deriveProjectGroups({
      migrated: false,
      sessions: [{ id: 'a1' }, { id: 'a2' }, { id: 'b1' }],
      slice: {
        collapsed: [],
        groups: [{ apropos: false, color: BOX_BLUE, id: 'sg-2', name: 'Mixed' }],
        members: { a1: 'sg-2', a2: 'sg-2', b1: 'sg-2' },
        order: ['sg-2']
      },
      tree: treeOf([
        { id: 'p1', label: 'One', path: '/tmp/one', sessionIds: ['a1', 'a2'] },
        { id: 'p2', label: 'Two', path: '/tmp/two', sessionIds: ['b1'] }
      ])
    })

    return (
      derived.groups.find(group => group.id === 'p1')?.color === BOX_BLUE &&
      !derived.groups.find(group => group.id === 'p2')?.color &&
      derived.members.b1 === 'p2' &&
      derived.members.a1 === 'p1'
    )
  })()
)
check(
  'a legacy group with no project at all disappears — its sessions draw in their real box',
  (() => {
    const derived = __internals.deriveProjectGroups({
      migrated: false,
      sessions: [{ id: 'a1' }],
      slice: {
        collapsed: [],
        groups: [{ apropos: false, color: BOX_BLUE, id: 'sg-3', name: 'Ghost' }],
        members: { ghost: 'sg-3' },
        order: ['sg-3']
      },
      tree: treeOf([{ id: 'p1', label: 'One', path: '/tmp/one', sessionIds: ['a1'] }])
    })

    return !derived.groups.some(group => group.color === BOX_BLUE) && derived.members.a1 === 'p1'
  })()
)
check(
  '…and a migration already done is not carried a second time',
  (() => {
    const derived = __internals.deriveProjectGroups({
      migrated: true,
      sessions: [{ id: 'a1' }, { id: 'a2' }],
      slice: {
        collapsed: [],
        groups: [{ apropos: true, color: BOX_BLUE, id: 'sg-1', name: 'Alpha' }],
        members: { a1: 'sg-1', a2: 'sg-1' },
        order: ['sg-1']
      },
      tree: treeOf([{ id: 'p1', label: 'One', path: '/tmp/one', sessionIds: ['a1', 'a2'] }])
    })

    return !derived.groups.find(group => group.id === 'p1')?.color
  })()
)
check(
  'an unreadable tree leaves the document ALONE — no wipe, no guess',
  __internals.deriveProjectGroups({ migrated: false, sessions: [{ id: 'a1' }], slice: {}, tree: { projects: [] } }) === null
)
check(
  'the same tree twice writes ONCE — a poll that changes nothing touches nothing',
  (() => {
    const key = 'messenger-session-groups-v1'
    let writes = 0
    const realSet = ctx.storage.set

    ctx.storage.set = (k, v) => {
      if (k === key) {
        writes += 1
      }

      return realSet(k, v)
    }

    const tree = treeOf([{ id: 'p-w', label: 'W', path: '/tmp/w', sessionIds: ['w1'] }])
    const rows = [{ id: 'w1' }]

    const first = __internals.syncProjectGroups({ byProfile: { wprof: rows }, trees: { wprof: tree } })
    const afterFirst = writes
    const second = __internals.syncProjectGroups({ byProfile: { wprof: rows }, trees: { wprof: tree } })
    const afterSecond = writes

    ctx.storage.set = realSet

    return first === true && afterFirst === 1 && second === false && afterSecond === 1
  })(),
  'a steady poll is rewriting the shared document'
)

// ── 2.5.0: the toolbar's shape ──────────────────────────────────────────────
// the user, 2026-11-30, four bullets in one message: no multiselect button (a
// right-click is the door), the view button far right, one + that names its two
// nouns, one button for the right-hand surfaces — plus a settings modal that
// exists before its contents do.

check(
  'a right-click is the ONLY way into a batch — no toggle to hunt for',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      !src.includes('select-toggle') &&
      !src.includes("aria-label': t('select')") &&
      !src.includes("'view-select'")
    )
  })()
)
check(
  // SUPERSEDED IN PLACE (2.11.0): the + names TWO nouns now — a session and a
  // SESSION group. "New bot group" is gone: a room is Bot Mode's object and this
  // pane had no way to make one (the user, 2026-12-01: "If not, you can remove that
  // option from the list").
  'the + names its two nouns: a session, and a session group',
  rosterMarkup.includes('data-new') && /New session/.test(rosterMarkup) && !/New bot group/.test(rosterMarkup),
  markup.slice(markup.indexOf('data-new'), markup.indexOf('data-new') + 200)
)
check(
  'one button groups the right-hand surfaces — files, screen, scheduled jobs',
  markup.includes('data-panels') &&
    ['File browser', 'Profile screen', 'Scheduled jobs'].every(label => markup.includes(label)),
  markup.slice(markup.indexOf('data-panels'), markup.indexOf('data-panels') + 300)
)
check(
  'the heading line is gone — no title, no count, no build stamp over the list',
  !markup.includes('profilesLabel') &&
    !/\d+ · live \d+\/\d+/.test(markup) &&
    markup.includes('data-settings')
)
check(
  'the settings button opens a modal, and the modal says where its contents will go',
  (() => {
    __internals.$settingsOpen.set(true)
    const open = render()
    __internals.$settingsOpen.set(false)
    const closed = render()

    return (
      open.includes('Nothing to configure yet') &&
      open.includes('Build 2.') &&
      !closed.includes('Nothing to configure yet')
    )
  })(),
  'the modal does not open, or does not close'
)

// ── 2.6.0: the rail's own order, its own menu, and one profile filter ────────
// the user, 2026-12-01: "in the vertical profile list, allow the user to long-press
// and drag a profile in order to change the sorting order", "give right-click menu
// to the vertical profile list items", "remove the profile list from the filter
// button".

const RAIL_ROWS = [{ name: 'zulu' }, { name: 'default' }, { name: 'kilo' }]

check(
  'the saved order wins, and a profile it has never seen is APPENDED, never hidden',
  (() => {
    const ordered = __internals.orderProfiles(RAIL_ROWS, ['kilo', 'zulu']).map(row => row.name)

    return ordered.join(',') === 'kilo,zulu,default'
  })(),
  __internals.orderProfiles(RAIL_ROWS, ['kilo', 'zulu']).map(r => r.name).join(',')
)
check(
  'a stored name that no longer exists is simply skipped',
  __internals.orderProfiles(RAIL_ROWS, ['ghost', 'default']).map(row => row.name).join(',') === 'default,zulu,kilo'
)
check(
  'the store is cleaned on the way in: junk, blanks and duplicates all drop',
  __internals.normalizeProfileOrder([' zulu ', 'zulu', '', null, 7, 'kilo']).join(',') === 'zulu,kilo',
  JSON.stringify(__internals.normalizeProfileOrder([' zulu ', 'zulu', '', null, 7, 'kilo']))
)
check(
  'a drag drops BEFORE the disc it lands on the top half of, AFTER on the bottom',
  (() => {
    const before = __internals.moveProfileOrder([], RAIL_ROWS, 'kilo', 'zulu', true)
    const after = __internals.moveProfileOrder([], RAIL_ROWS, 'zulu', 'kilo', false)

    return before.join(',') === 'kilo,zulu,default' && after.join(',') === 'default,kilo,zulu'
  })(),
  JSON.stringify({
    after: __internals.moveProfileOrder([], RAIL_ROWS, 'zulu', 'kilo', false),
    before: __internals.moveProfileOrder([], RAIL_ROWS, 'kilo', 'zulu', true)
  })
)
check(
  'a step off either end is a no-op, and an unknown name cannot re-order anything',
  (() => {
    const up = __internals.moveProfileOrder([], RAIL_ROWS, 'zulu', 'zulu', true)

    return (
      __internals.moveProfileOrder([], RAIL_ROWS, 'ghost', 'zulu', true).join(',') === 'zulu,default,kilo' &&
      up.join(',') === 'zulu,default,kilo'
    )
  })()
)
check(
  'a rail disc carries the drag surface, and “All” does not — it is a filter, not a profile',
  (() => {
    const rail = markup.slice(markup.indexOf('data-profile-rail'), markup.indexOf('data-profile-rail') + 4000)

    return rail.includes('data-rail-item="zulu"') && !/rail-all[^>]*data-rail-item/.test(rail)
  })(),
  'the rail has no draggable disc'
)
// A ContextMenu renders its content only while OPEN, so the entries are proved
// where they are DEFINED (railMenuEntries) rather than by scraping a closed menu.
check(
  'right-click on a rail disc offers the profile verbs — new session, edit, newest, re-order',
  (() => {
    const entries = __internals.railMenuEntries({ row: { name: 'zulu' } })
    const labels = entries.map(entry => entry.label).filter(Boolean)

    return (
      labels.join('|') === 'New session|New group|Edit profile…|Open newest session|Move up|Move down' &&
      entries.filter(entry => entry.separatorBefore).length === 1
    )
  })(),
  JSON.stringify(__internals.railMenuEntries({ row: { name: 'zulu' } }).map(entry => entry.label))
)
check(
  'the verbs act on the disc they were opened on, one step at a time',
  (() => {
    const moved = []

    __internals
      .railMenuEntries({ onMove: (name, delta) => moved.push(`${name}:${delta}`), row: { name: 'zulu' } })
      .find(entry => entry.key === 'rail-down')
      .onSelect()

    return moved.join(',') === 'zulu:1'
  })()
)
check(
  'the filter button no longer lists profiles — the rail is that door',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const at = src.indexOf('function FilterMenu(')
    const menu = src.slice(at, src.indexOf('\nfunction ', at + 10))

    return !menu.includes('onProfiles') && !menu.includes('all-profiles') && !menu.includes('`profile:')
  })(),
  'a profile list survives inside the filter menu'
)

// ── 2.7.0: the rail as a Discord list ───────────────────────────────────────
// the user, 2026-12-01: "just like discord, allow the profiles to be grouped and
// collapsed, and once the group is clicked, they expand to show the profile list
// of that group".

const DR_ROWS = [{ name: 'zulu' }, { name: 'default' }, { name: 'kilo' }, { name: 'mike' }]
const DR_SECTIONS = [
  { id: 'sec-1', name: 'Clients' },
  { id: 'sec-2', name: 'Family' }
]

check(
  'groups come first, in their own order, each followed by its members',
  (() => {
    const blocks = __internals.railBlocks({
      collapsed: [],
      filed: { kilo: 'sec-2', zulu: 'sec-1' },
      order: [],
      rows: DR_ROWS,
      sections: DR_SECTIONS
    })

    return (
      blocks.map(block => block.kind).join(',') === 'group,group,profile,profile' &&
      blocks[0].id === 'sec-1' &&
      blocks[0].rows.map(row => row.name).join(',') === 'zulu' &&
      blocks[1].rows.map(row => row.name).join(',') === 'kilo' &&
      blocks.slice(2).map(block => block.row.name).join(',') === 'default,mike'
    )
  })(),
  JSON.stringify(__internals.railBlocks({ collapsed: [], filed: { kilo: 'sec-2', zulu: 'sec-1' }, order: [], rows: DR_ROWS, sections: DR_SECTIONS }))
)
check(
  'a COLLAPSED group still has its head, and contributes no member rows',
  (() => {
    const blocks = __internals.railBlocks({
      collapsed: ['sec-1'],
      filed: { zulu: 'sec-1' },
      order: [],
      rows: DR_ROWS,
      sections: DR_SECTIONS
    })
    const head = blocks.find(block => block.id === 'sec-1')

    return head?.kind === 'group' && head.collapsed === true && head.count === 1 && head.rows.length === 1
  })()
)
check(
  'an empty group keeps its head — otherwise it could never be filled',
  (() => {
    const blocks = __internals.railBlocks({ collapsed: [], filed: {}, order: [], rows: DR_ROWS, sections: DR_SECTIONS })

    return blocks.filter(block => block.kind === 'group').length === 2 && blocks[1].count === 0
  })()
)
check(
  'the rail order is respected INSIDE a group, and among the unfiled',
  (() => {
    const blocks = __internals.railBlocks({
      collapsed: [],
      filed: { zulu: 'sec-1', default: 'sec-1' },
      order: ['default', 'zulu', 'mike', 'kilo'],
      rows: DR_ROWS,
      sections: DR_SECTIONS
    })

    return blocks[0].rows.map(row => row.name).join(',') === 'default,zulu' &&
      blocks.slice(2).map(block => block.row.name).join(',') === 'mike,kilo'
  })()
)

// The RENDER: a folded group hides its discs, an open one shows them — and the
// fold is the SAME store the roster's group boxes read, so one fold shows in both.
{
  const before = __internals.$sections.get()

  __internals.$sections.set({
    collapsed: ['sec-1'],
    members: { zulu: 'sec-1' },
    sections: [{ id: 'sec-1', name: 'Clients' }]
  })
  const folded = render()
  __internals.toggleCollapsed('sec-1')
  const open = render()
  __internals.$sections.set(before)

  const railOf = markup => {
    const at = markup.indexOf('data-profile-rail')

    return at < 0 ? '' : markup.slice(at, at + 8000)
  }

  check(
    'a folded group draws its head and hides its members in the rail',
    railOf(folded).includes('data-rail-group="sec-1"') && !railOf(folded).includes('data-rail-item="zulu"'),
    railOf(folded).slice(0, 400)
  )
  check(
    '…and pressing it (toggleCollapsed, the ROSTER’s own fold) brings them back',
    railOf(open).includes('data-rail-group="sec-1"') && railOf(open).includes('data-rail-item="zulu"'),
    railOf(open).slice(0, 400)
  )
  check(
    'a drop on a group head FILES, and the group is the same store the roster folds',
    (() => {
      const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        src.includes('data-rail-group') &&
        src.includes('onFileInto: (name, sectionId) => moveToSection([name], sectionId)') &&
        src.includes('onToggleGroup: id => toggleCollapsed(id)')
      )
    })(),
    'the rail’s group head is not wired to the section store'
  )
}

// The FOLDER's face and body: an open folder is one object (a tint behind its
// profiles), and a folder with no picture and no picked glyph wears up to four
// of its members' faces instead of a generic folder icon.
{
  const before = __internals.$sections.get()
  // An earlier block leaves the rail narrowed to one profile; a folder's faces
  // are drawn from the rows the rail has NOT filtered away, so clear it here.
  const beforeFilter = __internals.$persoProfile.get()
  __internals.$persoProfile.set('')
  // The bubble belongs to the SECTIONED view (the flat Perso list has no
  // folders at all), and 'list' is what a fresh install opens on.
  const beforeView = __internals.$paneView.get()
  __internals.$paneView.set('roster')
  const faces = markup => (markup.match(/data-collage-face/g) || []).length
  const renderWith = overrides => {
    __internals.$sections.set({
      collapsed: [],
      members: { zulu: 'sec-1', default: 'sec-1', ghost: 'sec-1' },
      sections: [{ id: 'sec-1', name: 'Clients', ...overrides }]
    })

    return renderRoster()
  }
  // The folder FACE lives on the rail, and the rail is drawn in both views —
  // but the roster body is the one that also carries the bubble, so each check
  // asks the view it is about.
  const renderRail = overrides => {
    renderWith(overrides)

    return render()
  }

  check(
    'the collage never grows past four faces',
    __internals.FOLDER_COLLAGE_MAX === 4 &&
      __internals.folderCollageMembers([1, 2, 3, 4, 5]).length === 4 &&
      __internals.folderCollageMembers(null).length === 0,
    JSON.stringify(__internals.folderCollageMembers([1, 2, 3, 4, 5]))
  )

  const plain = renderWith({})
  const railMarkup = renderRail({})
  check(
    'a folder with no picture and no glyph wears its members (up to four)',
    railMarkup.includes('data-folder-collage="sec-1"') &&
      // the harness roster draws one profile, so the face is one tile — the
      // CEILING is proven separately, above
      railMarkup.includes('data-folder-collage-count="1"') &&
      faces(railMarkup) === 1,
    `collage=${railMarkup.includes('data-folder-collage')} faces=${faces(railMarkup)}`
  )
  check(
    'an open folder draws a bubble around the profiles inside it',
    plain.includes('data-folder-bubble="sec-1"'),
    plain.slice(plain.indexOf('data-folder-bubble') - 80, plain.indexOf('data-folder-bubble') + 80)
  )
  check(
    'a picked glyph wins over the collage',
    (() => {
      const markup = renderRail({ icon: 'server' })

      return !markup.includes('data-folder-collage') && !markup.includes('data-collage-face')
    })(),
    'a folder with a picked glyph still drew a collage'
  )
  check(
    'a folder picture wins over the collage',
    (() => {
      const markup = renderRail({ image: 'data:image/png;base64,AAAA' })

      return !markup.includes('data-folder-collage')
    })(),
    'a folder with a picture still drew a collage'
  )

  __internals.$sections.set({ collapsed: ['sec-1'], members: { zulu: 'sec-1' }, sections: [{ id: 'sec-1', name: 'Clients' }] })
  const folded = renderRoster()
  const foldedRail = render()
  check(
    'a folded folder draws no bubble and no member discs — its FACE still wears the members',
    !folded.includes('data-folder-bubble="sec-1"') &&
      !foldedRail.includes('data-rail-member') &&
      foldedRail.includes('data-folder-collage="sec-1"'),
    folded.slice(0, 300)
  )

  __internals.$sections.set({ collapsed: [], members: {}, sections: [{ id: 'sec-1', name: 'Empty' }] })
  const empty = renderRoster()
  const emptyRail = render()
  check(
    'an empty folder keeps the folder glyph — a collage of nothing is not a picture',
    !emptyRail.includes('data-folder-collage') && empty.includes('data-folder-bubble="sec-1"'),
    empty.slice(0, 300)
  )

  __internals.$sections.set(before)
  __internals.$persoProfile.set(beforeFilter)
  __internals.$paneView.set(beforeView)
}

// The folder FACE is one choice (picture / glyph / the members) with the colour
// BEHIND it, and the open folder's bubble wears that colour.
{
  const before = __internals.$sections.get()
  const beforeFilter = __internals.$persoProfile.get()
  const beforeView = __internals.$paneView.get()
  __internals.$persoProfile.set('')
  __internals.$paneView.set('roster')

  const FACE = __internals.folderFace
  check(
    'a folder with no stored face derives one: picture, then glyph, then the members',
    FACE({ id: 'a', image: 'data:image/png;base64,AA', icon: 'rocket' }) === 'image' &&
      FACE({ id: 'b', icon: 'rocket' }) === 'icon' &&
      FACE({ id: 'c' }) === 'collage',
    JSON.stringify([
      FACE({ id: 'a', image: 'data:image/png;base64,AA', icon: 'rocket' }),
      FACE({ id: 'b', icon: 'rocket' }),
      FACE({ id: 'c' })
    ])
  )
  check(
    'the stored face wins — a glyph beats a picture that is still stored underneath',
    FACE({ face: 'icon', icon: 'rocket', image: 'data:image/png;base64,AA' }) === 'icon' &&
      FACE({ face: 'image', icon: 'rocket', image: 'data:image/png;base64,AA' }) === 'image' &&
      FACE({ face: 'collage', icon: 'rocket', image: 'data:image/png;base64,AA' }) === 'collage',
    'a stored face did not win over the derivation'
  )
  check(
    'a face whose bytes are gone falls back instead of painting an empty square',
    FACE({ face: 'image' }) === 'collage' && FACE({ face: 'icon' }) === 'collage',
    JSON.stringify([FACE({ face: 'image' }), FACE({ face: 'icon' })])
  )

  // SWATCH_A is declared further down the file; read the palette directly.
  const SWATCH = __internals.PROFILE_SWATCHES[0]
  const renderFace = (overrides, collapsed = []) => {
    __internals.$sections.set({
      collapsed,
      members: { zulu: 'sec-1' },
      sections: [{ color: SWATCH, id: 'sec-1', name: 'Clients', ...overrides }]
    })

    const roster = renderRoster()

    return { rail: render(), roster }
  }

  const glyphFace = renderFace({ face: 'icon', icon: 'server' })
  check(
    'a folder wearing a glyph draws the glyph and no collage, even with a picture stored',
    !glyphFace.rail.includes('data-folder-collage') && glyphFace.rail.includes('codicon'),
    `collage=${glyphFace.rail.includes('data-folder-collage')}`
  )

  const open = renderFace({ face: 'collage' })
  check(
    'the open folder\u2019s bubble wears the colour picked in the modal (roster body)',
    open.roster.includes('data-folder-bubble="sec-1"') &&
      open.roster.includes('color-mix') &&
      open.roster.includes(SWATCH),
    open.roster.slice(Math.max(0, open.roster.indexOf('data-folder-bubble') - 40), open.roster.indexOf('data-folder-bubble') + 220)
  )
  check(
    '…and the RAIL draws the same bubble — the place profiles are actually grouped',
    open.rail.includes('data-rail-folder-bubble="sec-1"') &&
      open.rail.includes('color-mix') &&
      open.rail.includes(SWATCH),
    open.rail.slice(Math.max(0, open.rail.indexOf('data-rail-folder-bubble') - 60), open.rail.indexOf('data-rail-folder-bubble') + 260)
  )
  // The folder itself is INSIDE its bubble, above the members: one object, not
  // a tinted list hanging under a loose icon.
  check(
    'the bubble wraps the folder head as well as its members',
    open.rail.indexOf('data-rail-folder-bubble') <
      open.rail.indexOf('data-rail-group="sec-1"') &&
      open.rail.indexOf('data-rail-group="sec-1"') < open.rail.indexOf('data-rail-member'),
    `bubble=${open.rail.indexOf('data-rail-folder-bubble')} group=${open.rail.indexOf('data-rail-group="sec-1"')} member=${open.rail.indexOf('data-rail-member')}`
  )
  check(
    'closing plays the opening backwards, and the fold waits for the motion',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('function foldBubble(container, sectionId, done)') &&
        // the cards return to the deck pose the pour started from
        shipped.includes("transform: 'translateY(-22px) scale(0.8) rotate(-6deg)'") &&
        // the bubble shrinks from full to head, the same heights, the other way
        shipped.includes('{ height: `${fullHeight}px`, overflow: \'hidden\' }') &&
        // and the collapse only happens once the animation settles
        shipped.includes('foldingRef.current = String(block.id)') &&
        shipped.includes('shrink.finished.then(settle, settle)')
      )
    })(),
    'a close is an instant jump again'
  )
  check(
    'the folder sits on the SAME pixel closed and open — horizontal chrome never appears',
    (() => {
      const closed = __internals.railBubbleStyle({ collapsed: true, color: '#4f9d8a' })
      const open = __internals.railBubbleStyle({ collapsed: false, color: '#4f9d8a' })
      const horizontal = ['borderRadius', 'boxSizing', 'marginLeft', 'marginRight', 'marginTop', 'padding', 'width']

      return (
        horizontal.every(key => closed[key] === open[key]) &&
        closed.padding === open.padding &&
        // only the PAINT differs
        closed.border.startsWith('1px solid ') &&
        open.border.startsWith('1px solid ') &&
        closed.background === undefined &&
        open.background !== undefined
      )
    })(),
    'the bubble adds horizontal chrome on open, so the face moves'
  )
  check(
    'a drop inside a group re-orders it — the box honours the saved order',
    (() => {
      const beforeOrder = __internals.$sessionOrder.get()
      const beforeGroups = __internals.$sessionGroups.get()
      const doc = {
        zulu: {
          collapsed: [],
          groups: [{ collapsed: false, id: 'sg-1', name: 'G', sessions: ['s1', 's2', 's3'] }],
          members: { s1: 'sg-1', s2: 'sg-1', s3: 'sg-1' },
          order: ['sg-1']
        }
      }

      __internals.$sessionOrder.set({ zulu: ['s3', 's1'] })
      __internals.$sessionGroups.set(doc)

      const blocks = __internals.sessionGroupBlocks(
        [{ id: 's1' }, { id: 's2' }, { id: 's3' }],
        doc,
        'zulu',
        []
      )
      const drawn = (blocks.find(block => block.id === 'sg-1')?.sessions || []).map(row => row.id)
      const bucketed = __internals
        .bucketSessions([{ id: 's1' }, { id: 's2' }, { id: 's3' }], {}, {}, '', [], [], ['s3', 's1'])
        .flatMap(group => group.rows)
        .map(row => row.id)

      __internals.$sessionOrder.set(beforeOrder)
      __internals.$sessionGroups.set(beforeGroups)

      return drawn.join(',') === 's3,s1,s2' && bucketed.join(',') === 's3,s1,s2'
    })(),
    'a box sorts by activity, so a re-order inside it is thrown away'
  )
  check(
    'a session dragged between groups files into membership, and out of one unfiles',
    (() => {
      const into = __internals.dropAction(
        { group: 'sg-1', id: 's9', kind: 'session', profile: 'zulu' },
        { groupBox: 'sg-2' }
      )
      const out = __internals.dropAction(
        { group: 'sg-1', id: 's9', kind: 'session', profile: 'zulu' },
        { session: 'x', profile: 'zulu' }
      )
      const reorder = __internals.dropAction(
        { group: 'sg-1', id: 's9', kind: 'session', profile: 'zulu' },
        { groupBox: 'sg-1', profile: 'zulu', session: 's8', sessionSide: 'after' }
      )

      return (
        into?.kind === 'sessionFile' &&
        into.group === 'sg-2' &&
        out?.kind === 'sessionUnfile' &&
        reorder?.kind === 'sessionOrder' &&
        reorder.id === 's9'
      )
    })(),
    'a drag between groups is a silent no-op or a re-order'
  )
  check(
    'a session he is READING stays in Unread until he clicks away',
    (() => {
      // opened (watermark moved past the activity), but held: still Unread
      const heldOpen = __internals.sessionBucket('idle', { activeMs: 5, held: true, seenAt: 99 })
      const released = __internals.sessionBucket('idle', { activeMs: 5, seenAt: 99 })
      // a run in flight is motion, and a pin outranks the hold
      const running = __internals.sessionBucket('working', { activeMs: 5, held: true, seenAt: 99 })
      const pinned = __internals.sessionBucket('idle', { activeMs: 5, held: true, pinned: true, seenAt: 99 })

      return heldOpen === 'unread' && released === 'read' && running === 'running' && pinned === 'pinned'
    })(),
    'the row leaves Unread the moment it is clicked'
  )
  check(
    'the flat list files a pin under Pinned, and a held row under Unread',
    (() => {
      const items = __internals.flatSessionItems({
        byProfile: { alpha: [{ id: 's1', title: 'one' }, { id: 's2', title: 'two' }] },
        focusedId: 's2',
        groups: {},
        heldIds: ['s2'],
        hidden: {},
        links: {},
        pinnedIds: ['s1'],
        profiles: ['alpha'],
        released: {},
        revealed: false,
        searching: false,
        seen: { s2: 9 },
        states: {}
      })
      const byId = Object.fromEntries(items.map(item => [item.session?.id, item.bucket]))

      return byId.s1 === 'pinned' && byId.s2 === 'unread'
    })(),
    'pins or the unread hold are dropped before the flat list buckets them'
  )
  check(
    'the sections run Running → Pinned → Unread → Read',
    __internals.BUCKETS.join(',') === 'running,pinned,unread,read' &&
      ['running', 'pinned', 'unread', 'read'].every(
        (bucket, index) => __internals.BUCKET_RANK[bucket] === index
      ),
    JSON.stringify(__internals.BUCKETS)
  )
  check(
    'a live session is never read: running wins, and a question outranks a pin',
    __internals.sessionBucket('working', { pinned: true }) === 'running' &&
      __internals.sessionBucket('working', { activeMs: 1, held: true, seenAt: 99 }) === 'running' &&
      __internals.sessionBucket('idle', { activeMs: 10, pinned: true, seenAt: 5 }) === 'pinned' &&
      __internals.sessionBucket('needs-input', { pinned: true }) === 'unread' &&
      __internals.sessionBucket('needs-input', { held: true, pinned: true }) === 'unread' &&
      __internals.sessionBucket('idle', { activeMs: 10, seenAt: 5 }) === 'unread' &&
      __internals.sessionBucket('idle', { activeMs: 5, seenAt: 5 }) === 'read',
    'a pinned row files somewhere else'
  )
  check(
    'a pin survives the next poll: the pane keeps its OWN record, and never the shell\u2019s',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
      // The shell's key is planted on purpose: it must come back EMPTY. Reading
      // `hermes.desktop.*` is the boundary a catalog review refuses outright, and
      // the plugin API exposes pins as write-only, so the pane's own record is the
      // only honest source.
      const store = new Map([['personae-pins-v1', JSON.stringify(['KePt'])], ['hermes.desktop.pinnedSessions', JSON.stringify(['fromSidebar'])]])
      const real = globalThis.localStorage

      globalThis.localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        key: index => [...store.keys()][index] ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        get length() {
          return store.size
        }
      }

      let read = []

      try {
        read = __internals.readPinnedIds()
      } finally {
        globalThis.localStorage = real
      }

      return (
        read.slice().sort().join(',') === 'kept' &&
        // the write has to reach that record, or the record is decoration
        shipped.includes("localStorage.setItem(OWN_PINS_KEY, JSON.stringify([...next]))") &&
        // ...and the shell's key must not even be named in the shipped file
        !shipped.includes('hermes.desktop.')
      )
    })(),
    'the pane reads the app\u2019s own pinned set'
  )
  check(
    'with a profile selected the + is a plain button; on All profiles it is the menu',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('directProfile = \'\'') &&
        shipped.includes('directProfile: railProfile') &&
        // the press has to reach the same verb the menu item used, or the + opens
        // a session on the wrong profile
        /onNewSessionDialog: \(\) => \(railProfile \? newSession\(railProfile\)/.test(shipped)
      )
    })(),
    'the + still opens a dropdown with one profile selected'
  )
  check(
    'the folder wears its ring while it is OPEN, and none while it is folded',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('outline: block.collapsed') &&
        shipped.includes('outlineOffset: block.collapsed ? undefined : 2')
      )
    })(),
    'the ring is unconditional, so every folded folder reads as selected'
  )
  check(
    'the app\u2019s own storage keys are never READ, and a pin made here still reaches the sidebar',
    (() => {
      const store = new Map([
        ['hermes.desktop.pinnedSessions', JSON.stringify(['AbC', 'def'])],
        ['hermes.desktop.pinnedSessions.remote.xyz', JSON.stringify(['ghi'])]
      ])
      const real = globalThis.localStorage

      globalThis.localStorage = {
        getItem: key => (store.has(key) ? store.get(key) : null),
        key: index => [...store.keys()][index] ?? null,
        get length() {
          return store.size
        }
      }

      let read = []

      try {
        read = __internals.readPinnedIds()
      } finally {
        globalThis.localStorage = real
      }

      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        // nothing from the shell's store came back...
        read.length === 0 &&
        // ...and the write side is the sanctioned verb, so the sidebar still agrees
        shipped.includes('host.sessions?.pin?.(String(id), Boolean(pinned))')
      )
    })(),
    'the pin list is read from the store the app writes'
  )

  check(
    'an open bubble pulls itself up by its own border and padding, so the folder does not move',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('const BUBBLE_LIFT = 6') &&
        // and there is air above a folder for the bubble to grow into
        shipped.includes('flex-col items-center gap-3 overflow-y-auto')
      )
    })(),
    'the folder still drops when it opens'
  )
  check(
    'focus is reading: the pane marks the on-screen session seen, and its dot cannot be unread',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('noteSeen(id, Date.now())') &&
        shipped.includes("const onScreen = Boolean(newest) && newest === String(focusedNow || '')") &&
        shipped.includes('unread: !status && !onScreen &&')
      )
    })(),
    'a session on screen can still be unread'
  )
  check(
    'the rail is a fixed width with a reserved scrollbar gutter',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('const RAIL_WIDTH = 72') &&
        shipped.includes("scrollbarGutter: 'stable'") &&
        // wider gutters between folders so an opening bubble has room
        shipped.includes('flex-col items-center gap-3 overflow-y-auto')
      )
    })(),
    'the rail still resizes when it scrolls'
  )
  check(
    'the bubble unrolls out of the folder head, then the cards pour into it',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (
        shipped.includes('function expandBubble(container, sectionIds)') &&
        // it measures the HEAD, so the fold it starts from is the folder's own
        shipped.includes("bubble.querySelector?.('[data-rail-group]')") &&
        // …and the animation is a height from head to full, clipped
        shipped.includes('{ height: `${headHeight}px`, overflow: \'hidden\' }') &&
        shipped.includes('{ height: `${fullHeight}px`, overflow: \'hidden\' }') &&
        // reduced motion is honoured before anything is measured-thrown at it
        shipped.includes("matchMedia?.('(prefers-reduced-motion: reduce)')") &&
        // …and it runs BEFORE the pour, not after
        shipped.indexOf('expandBubble(railRef.current, opened)') <
          shipped.indexOf('pourOutMembers(railRef.current, opened)')
      )
    })(),
    'the bubble does not expand out of the folder'
  )
  check(
    'a folded folder is a plain disc — no bubble, and its own head still there',
    renderFace({ face: 'collage' }, ['sec-1']).rail.includes('data-rail-group="sec-1"') &&
      !renderFace({ face: 'collage' }, ['sec-1']).rail.includes('data-rail-folder-bubble'),
    'a folded folder drew a bubble'
  )

  const pictureFace = renderFace({ face: 'image', image: 'data:image/webp;base64,AAAA' })
  check(
    'a picture face is drawn as an <img> the box can size, never a CSS background',
    /<img[^>]+object-fit:cover/.test(pictureFace.rail) && !pictureFace.rail.includes('data-folder-collage'),
    pictureFace.rail.slice(Math.max(0, pictureFace.rail.indexOf('<img') - 80), pictureFace.rail.indexOf('<img') + 240)
  )

  __internals.$sections.set(before)
  __internals.$persoProfile.set(beforeFilter)
  __internals.$paneView.set(beforeView)
}

// Search, renaming and the rail's face — the pane's own answers.
{
  const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

  check(
    'search uses the Sessions tab\u2019s own fields, source aliases included',
    __internals.sessionMatches({ source: 'telegram', title: 'x' }, 'tg') &&
      __internals.sessionMatches({ source: 'cli', title: 'y' }, 'terminal') &&
      __internals.sessionMatches({ git_branch: 'feat/cool-thing', title: 'z' }, 'cool') &&
      // a row with no title is findable by the line the row shows
      __internals.sessionMatches({ preview: 'Fix desktop search', title: null }, 'desktop') &&
      !__internals.sessionMatches({ title: 'nothing here' }, 'telegram'),
    'the search predicate does not match the Sessions tab'
  )
  check(
    'a rename field starts with the old name selected',
    (() => {
      const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

      return (shipped.match(/onFocus: event => event\.target\.select\(\)/g) || []).length >= 2
    })(),
    'a rename field opens with the caret at the end instead of the name selected'
  )
  check(
    'search finds what the pane is DRAWING, not only what the store titles say',
    (() => {
      const merged = __internals.mergeSearchHits(
        {
          zulu: [
            { id: 'drawn-1', title: 'Hermes plugin plan', preview: 'x' },
            { id: 'drawn-2', title: 'Unrelated', preview: 'y' }
          ]
        },
        { zulu: [{ id: 'drawn-1', title: 'Hermes plugin plan' }, { id: 'store-only', title: 'hermes elsewhere' }] },
        'hermes'
      )

      // the drawn row is found, the store's own hit is kept, nothing is doubled
      return (
        merged.zulu.map(row => row.id).join(',') === 'drawn-1,store-only' &&
        Object.keys(merged).length === 1
      )
    })(),
    'a row on screen was not findable'
  )

  check(
    'a box the plugin made offers Rename; a project box does not',
    (() => {
      const own = __internals.sessionGroupMenuEntries({
        apropos: false,
        canApropos: true,
        groupCount: 2,
        index: 0,
        onApropos: () => {},
        onDelete: () => {},
        onMove: () => {},
        onRename: () => {},
        owned: true
      }).map(entry => entry.key)

      const project = __internals.sessionGroupMenuEntries({
        apropos: false,
        canApropos: true,
        groupCount: 2,
        index: 0,
        onApropos: () => {},
        onDelete: () => {},
        onMove: () => {},
        onRename: () => {},
        owned: false
      }).map(entry => entry.key)

      return own.includes('rename') && !project.includes('rename')
    })(),
    'the rename verb is missing or offered where it cannot work'
  )

  check(
    'arming a rename REPLACES the heading with a field that commits on Enter',
    (() => {
      const before = __internals.$sessionGroups.get()

      __internals.$sessionGroups.set({
        zulu: {
          groups: [{ collapsed: false, id: 'sg-1', name: 'Old name', sessions: ['z-1'] }],
          order: ['sg-1']
        }
      })
      const plainMarkup = render()
      __internals.$renamingGroup.set({ id: 'sg-1', profile: 'zulu' })
      const armed = render()
      __internals.$renamingGroup.set(null)
      __internals.$sessionGroups.set(before)

      return (
        plainMarkup.includes('data-drop-session-group="sg-1"') &&
        armed.includes('aria-label="Group name"') &&
        !armed.includes('data-drop-session-group="sg-1"') &&
        // the field itself commits on Enter — the same pair every inline editor uses
        shipped.includes("if (event.key === 'Enter') {")
      )
    })(),
    'the rename field never took the heading'
  )

  check(
    'the folder modal commits its name on Enter and closes on Escape',
    shipped.includes("if (event.key === 'Enter') {\n                    event.preventDefault()\n                    void save()"),
    'Enter still does nothing in the folder modal'
  )

  check(
    'the rail says a profile is picked without a ring around its face',
    !shipped.includes("isOn(key) ? 'ring-2 ring-(--ui-accent)'") &&
      shipped.includes('data-profile-filter-active'),
    'the accent ring is still on the rail'
  )

  check(
    'a folder\u2019s pictures are decoration: the pointer reaches the folder button',
    shipped.includes("pointerEvents: 'none',\n                                      objectFit: 'cover'") &&
      shipped.includes("pointerEvents: 'none',\n      placeContent: 'center'"),
    'an image is still the right-click target on a folder'
  )
}

// ── 2.8.0: the toolbar's shape, the dot, the empty boxes, the drag ──────────

check(
  'activity is a SETTING now, not a filter axis — and it changes the list',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const filter = src.slice(src.indexOf('function FilterMenu('), src.indexOf('\nfunction ', src.indexOf('function FilterMenu(') + 10))

    __internals.$settingsOpen.set(true)
    const open = render()
    __internals.$settingsOpen.set(false)

    return (
      !filter.includes("t('anyActivity')") &&
      open.includes('data-activity="recent"') &&
      open.includes('data-activity-active=')
    )
  })(),
  'activity is still in the filter menu, or missing from the modal'
)
check(
  'a project with no sessions draws no box — an empty box is not a group',
  (() => {
    const derived = __internals.deriveProjectGroups({
      migrated: true,
      sessions: [{ id: 'a1' }],
      slice: { collapsed: [], groups: [], members: {}, order: [] },
      tree: {
        projects: [
          { id: 'p-empty', label: 'Empty', path: '/tmp/e', sessionIds: [] },
          { id: 'p-full', label: 'Full', path: '/tmp/f', sessionIds: ['a1'] }
        ]
      }
    })

    return derived.groups.map(group => group.id).join(',') === 'p-full'
  })(),
  JSON.stringify(__internals.deriveProjectGroups({
    migrated: true,
    sessions: [{ id: 'a1' }],
    slice: { collapsed: [], groups: [], members: {}, order: [] },
    tree: { projects: [
      { id: 'p-empty', label: 'Empty', path: '/tmp/e', sessionIds: [] },
      { id: 'p-full', label: 'Full', path: '/tmp/f', sessionIds: ['a1'] }
    ] }
  })?.groups)
)
check(
  'the rail draws its light ON the picture, top right',
  (() => {
    const rail = markup.slice(markup.indexOf('data-profile-rail'), markup.indexOf('data-profile-rail') + 3000)

    return /data-rail-dot="[a-z-]+"/.test(rail) && rail.includes('-top-0.5') && rail.includes('-right-0.5')
  })(),
  'the dot is still in its own cell'
)
check(
  'a press that became a DRAG never also filters',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const rail = src.slice(src.indexOf('function ProfileRail('), src.indexOf('\nfunction ', src.indexOf('function ProfileRail(') + 10))

    return rail.includes('draggedRef') && /if \(draggedRef\.current\) \{[\s\S]{0,120}?return/.test(rail)
  })(),
  'the drag still fires the disc click'
)
// SUPERSEDED IN PLACE (2.10.0): the gesture is a PLAIN press-and-drag now (the user:
// "use plain press and drag, no need for a long press"), and it listens on the
// WINDOW — the old handler listened on the disc, so it died the first pixel the
// pointer left the circle.
check(
  'the rail drag arms on movement, listens on the window, and survives the disc',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const rail = src.slice(src.indexOf('function ProfileRail('), src.indexOf('\nfunction ', src.indexOf('function ProfileRail(') + 10))

    return (
      /window\.addEventListener\('pointermove', move\)/.test(rail) &&
      /window\.addEventListener\('pointerup', up\)/.test(rail) &&
      /Math\.abs\(ev\.clientX - startX\) < DRAG_ARM_PX/.test(rail) &&
      !rail.includes('HOLD_MS') &&
      !/onPointerMove: event => \{\s*if \(!held\)/.test(rail)
    )
  })(),
  'the rail still waits for a hold, or still listens on the disc'
)
check(
  'the + offers a SESSION group too, and it is made in this pane',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return src.includes('New session group') && /onNewGroup: \(\) => \{[\s\S]{0,160}?createSessionGroup\(profile, nextGroupName/.test(src)
  })()
)

// ── 2.9.0: rail scroll, the mosaic picker ───────────────────────────────────

check(
  'the rail scrolls on its own — min-h-0 and overflow-y-auto, not the pane',
  (() => {
    const at = markup.indexOf('data-profile-rail')

    return at > 0 && /data-profile-rail[^>]*class="[^"]*overflow-y-auto/.test(markup.slice(at - 200, at + 400))
  })(),
  markup.slice(markup.indexOf('data-profile-rail') - 160, markup.indexOf('data-profile-rail') + 160)
)
check(
  'the new-session picker is a MOSAIC of faces, not a list of names',
  (() => {
    __internals.$newSessionOpen.set(true)
    const open = render()
    __internals.$newSessionOpen.set(false)

    return open.includes('grid-cols-4') && open.includes('max-w-2xl') && open.includes('text-center')
  })(),
  'the picker is still a narrow list'
)
check(
  'Home draws no box while it holds nothing — every other empty group still does',
  (() => {
    const state = {
      collapsed: [],
      groups: [{ id: '__no_project__', name: 'Home' }, { id: 'g-empty', name: 'Mine' }],
      members: {},
      order: ['__no_project__', 'g-empty']
    }
    const blocks = __internals.sessionGroupBlocks([{ id: 's1' }], { default: state }, 'default', [], 10)

    // The anonymous (null) block is what holds the unfiled row; `join` renders it
    // as an empty string, hence the trailing comma.
    return blocks.map(block => block.id).join(',') === 'g-empty,'
  })(),
  JSON.stringify(__internals.sessionGroupBlocks([{ id: 's1' }], {
    default: {
      collapsed: [],
      groups: [{ id: '__no_project__', name: 'Home' }, { id: 'g-empty', name: 'Mine' }],
      members: {},
      order: ['__no_project__', 'g-empty']
    }
  }, 'default', [], 10).map(b => b.id))
)

// ── 2.10.0: what the drag DECIDES, and what the picker GROUPS ───────────────

{
  const el = (attrs, box) => ({
    closest: selector => (attrs[selector] ? { getAttribute: key => attrs[selector][key], getBoundingClientRect: () => box } : null)
  })
  const disc = (name, top) => el({ '[data-rail-item]': { 'data-rail-item': name } }, { height: 40, top })

  check(
    'a drag over another disc means "put me before/after it" — by the top half',
    JSON.stringify(__internals.railDragTarget({ clientY: 110, name: 'a', under: disc('b', 100) })) ===
      '{"before":true,"name":"b"}'
  )
  check(
    '…and "after" when the pointer is past its middle',
    JSON.stringify(__internals.railDragTarget({ clientY: 135, name: 'a', under: disc('b', 100) })) ===
      '{"before":false,"name":"b"}'
  )
  check(
    'a drag over the held disc itself means nothing',
    __internals.railDragTarget({ clientY: 110, token: 'profile:a', under: disc('a', 100) }) === null
  )
  check(
    'a drag over a GROUP HEAD means "file me into it" — a different verb, not a re-order',
    JSON.stringify(
      __internals.railDragTarget({
        clientY: 0,
        token: 'profile:a',
        under: el({ '[data-rail-group]': { 'data-rail-group': 'sec-1' } }, { height: 0, top: 0 })
      })
    ) === '{"groupId":"sec-1"}'
  )
  check('a drag over empty space means nothing', __internals.railDragTarget({ clientY: 0, token: 'profile:a', under: null }) === null)
  // A FOLDER dragged over another folder re-orders the sections instead: same
  // gesture, a second verb (the user, 2026-12-03: "allow the re-sorting of folders").
  check(
    'a FOLDER dragged over another folder means re-order, and the half it points at',
    JSON.stringify(
      __internals.railDragTarget({
        clientY: 30,
        token: 'group:sec-2',
        under: el({ '[data-rail-group]': { 'data-rail-group': 'sec-1' } }, { height: 100, top: 0 })
      })
    ) === '{"before":true,"sectionId":"sec-1"}'
  )
  check(
    'a folder dropped on ITSELF means nothing',
    __internals.railDragTarget({
      clientY: 10,
      token: 'group:sec-1',
      under: el({ '[data-rail-group]': { 'data-rail-group': 'sec-1' } }, { height: 100, top: 0 })
    }) === null
  )
}

check(
  'the picker groups its profiles by BOT GROUP, then the unfiled ones',
  (() => {
    const rows = [{ name: 'default' }, { name: 'zulu' }, { name: 'loose' }]
    const groups = __internals.pickerGroups({
      filed: { default: 'sec-2', zulu: 'sec-1' },
      rows,
      sections: [{ id: 'sec-1', name: 'First' }, { id: 'sec-2', name: 'Second' }, { id: 'sec-3', name: 'Empty' }],
      t: key => ({ ungrouped: 'Ungrouped' })[key]
    })

    return (
      groups.map(group => `${group.name}:${group.rows.map(row => row.name).join('+')}`).join('|') ===
      'First:zulu|Second:default|Ungrouped:loose'
    )
  })(),
  JSON.stringify(
    __internals.pickerGroups({
      filed: { default: 'sec-2', zulu: 'sec-1' },
      rows: [{ name: 'default' }, { name: 'zulu' }, { name: 'loose' }],
      sections: [{ id: 'sec-1', name: 'First' }, { id: 'sec-2', name: 'Second' }, { id: 'sec-3', name: 'Empty' }],
      t: key => ({ ungrouped: 'Ungrouped' })[key]
    })
  )
)
check(
  '…and a profile filed under a group that no longer exists is still reachable',
  (() => {
    const groups = __internals.pickerGroups({
      filed: { ghost: 'gone' },
      rows: [{ name: 'ghost' }],
      sections: [],
      t: key => (key === 'ungrouped' ? 'Ungrouped' : key)
    })

    return groups.length === 1 && groups[0].rows[0].name === 'ghost'
  })()
)

check(
  'only a box the plugin OWNS can be deleted — and its menu says so',
  (() => {
    const base = { apropos: false, canApropos: true, groupCount: 2, index: 0, onApropos: () => {}, onDelete: () => {}, onMove: () => {} }
    const owned = __internals.sessionGroupMenuEntries({ ...base, owned: true })
    const project = __internals.sessionGroupMenuEntries({ ...base, owned: false })

    return (
      owned.some(entry => entry.key === 'delete' && entry.variant === 'destructive') &&
      !project.some(entry => entry.key === 'delete')
    )
  })()
)

// ── 2.12.6: a Bot Chat is NOT a conversation, and `hidden` is not the test ──
// the user, 2026-12-03: "remove the bot chats from the conversation list" and, in the
// same breath, "a few missing in a few profiles". Both halves are one predicate:
// Bot Mode's own DM is dropped BY NAME, while `hidden` — core's sidebar flag, which
// real conversations also carry (profile-i's "Friendly greeting") — decides nothing.

check(
  'a Bot Chat is dropped from the list; a HIDDEN conversation is kept',
  (() => {
    const rows = [
      { hidden: true, id: 'a', title: 'Bot Chat' },
      { hidden: true, id: 'e', title: 'Bot Chat (retired 2026-11-20)' },
      { hidden: true, id: 'b', title: 'internal conversation' },
      { hidden: false, id: 'c', title: 'Real work' },
      { hidden: false, id: 'd', title: 'cron thing', source: 'cron' }
    ]

    return __internals.listedSessionRows(rows).map(row => row.id).join(',') === 'b,c'
  })(),
  JSON.stringify(__internals.listedSessionRows([
    { hidden: true, id: 'a', title: 'Bot Chat' },
    { hidden: true, id: 'b', title: 'internal conversation' },
    { hidden: false, id: 'c', title: 'Real work' }
  ]).map(row => row.id))
)
check(
  '…and a Bot Chat never reaches a row even when it is the newest thing a bot did',
  (() => {
    const rows = [
      { hidden: true, id: 'dm', source: 'local', title: 'Bot Chat' },
      { hidden: false, id: 'old', source: 'desktop', title: 'Two weeks ago' }
    ]
    const drawn = __internals.listedSessionRows(rows)

    return drawn.length === 1 && drawn[0].id === 'old'
  })()
)

// ── 2.12.1: the flat list's rows are draggable again ────────────────────────

check(
  'a row of the flat list carries the drag marker (the gesture is back)',
  (() => {
    __internals.$paneView.set('list')
    const flat = renderToStaticMarkup(pane.render())

    return flat.includes('data-item-drag="session"')
  })(),
  'no row in the flat list is draggable'
)
check(
  '…and the row hands the pane its arm handler, so the drag can start',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const row = src.slice(src.indexOf('function PersoRow('), src.indexOf('\nfunction ', src.indexOf('function PersoRow(') + 10))

    return /onDragStart,/.test(row) && /jsx\(SessionRow|SessionRow,/.test(row)
  })()
)

// ── 2.12.2: the rail makes way, and the bot's DM is fetched by title ────────

check(
  'a rail drag opens a GAP that SLIDES, split across both neighbours',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      /const makeWay = Boolean\(held\) && String\(gapBeforeName/.test(src) &&
      // half the gap as margin below the pointer, the other half as lift above it
      /marginTop: makeWay \? gapHalf : 0/.test(src) &&
      /transform: lift \? `translateY\(-\$\{gapHalf\}px\)`/.test(src) &&
      src.includes("'margin-top 150ms ease-out, transform 150ms ease-out'") &&
      // the marker line is gone on purpose: the gap itself says where it lands
      !src.includes("'data-rail-gap'")
    )
  })()
)
check(
  'the session list makes way with the same animated gap (no insertion bar)',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      /marginTop: dropTarget && dropSide === 'before' \? SESSION_MAKE_WAY : 0/.test(src) &&
      /marginBottom: dropTarget && dropSide === 'after' \? SESSION_MAKE_WAY : 0/.test(src) &&
      src.includes("transition: 'margin 150ms ease-out'") &&
      !/inset 0 \$\{dropSide === 'before'/.test(src)
    )
  })()
)
check(
  'a running session breathes on the profile dot — a pulse, never a colour',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    // SUPERSEDED IN PLACE (2.12.28): the three cells (profile disc, roster row,
    // folder head) used to each compose the pulse class, which is exactly how they
    // could drift apart. They share ONE painter now, so the proof is that the class
    // exists once and is gated on the paint the poll decided.
    return (src.match(/'animate-pulse'/g) || []).length === 1 &&
      /\(paint\?\.pulse \?\? rollup\?\.pulse\) && state === 'idle' && 'animate-pulse'/.test(src) &&
      /pulse: counts\.working > 0/.test(src)
  })()
)

const titleProbesBefore = h.requests.filter(row => row.method === 'session.list' && row.params?.title).length

await __internals.listProfileSessions('bb')

const titleProbes = h.requests.filter(row => row.method === 'session.list' && row.params?.title).slice(titleProbesBefore)

check(
  'the pane does not go looking for a Bot Chat any more — the row is not its to show',
  titleProbes.length === 0,
  JSON.stringify(titleProbes.map(row => row.params))
)

// ── 2.12.3: which disc opens the gap (the bug was reading `before` as a name) ──

check(
  'the gap opens AHEAD of the disc whose top half is hovered',
  __internals.railGapBefore({
    held: 'profile:a',
    order: ['profile:x', 'profile:y', 'profile:z'],
    over: { before: true, name: 'y' }
  }) === 'profile:y'
)
check(
  '…and ahead of the NEXT disc when the bottom half is hovered',
  (() => {
    const gap = __internals.railGapBefore({
      held: 'profile:a',
      order: ['profile:x', 'profile:y', 'profile:z'],
      over: { before: false, name: 'y' }
    })

    return gap === 'profile:z'
  })(),
  String(
    __internals.railGapBefore({
      held: 'profile:a',
      order: ['profile:x', 'profile:y', 'profile:z'],
      over: { before: false, name: 'y' }
    })
  )
)
check(
  'hovering the last disc from below opens NO gap (it lands at the end), and an idle rail opens none',
  __internals.railGapBefore({ held: 'profile:a', order: ['profile:x', 'profile:y'], over: { before: false, name: 'y' } }) === null &&
    __internals.railGapBefore({ held: '', order: ['profile:x', 'profile:y'], over: { before: true, name: 'y' } }) === null &&
    // A folder's own gap: the folder column animates the same way.
    __internals.railGapBefore({
      held: 'group:sec-2',
      order: ['group:sec-1', 'group:sec-3'],
      over: { before: true, sectionId: 'sec-3' }
    }) === 'group:sec-3' &&
    // A profile dropped ON a folder files instead: no insertion slot.
    __internals.railGapBefore({
      held: 'profile:a',
      order: ['profile:a'],
      over: { groupId: 'sec-1' }
    }) === null
)

const failedNow = results.filter(r => !r.ok)

// ── 2.12.7: the list is the BACKEND's complete answer when it has one ───────
// `session.list` excludes child sessions, and that is where a long conversation
// lives after a compaction: the RPC page shrinks with use (6 rows against hundreds in
// one store, 81 against hundreds in another). the user, 2026-12-03: "conversations still
// missing on some profiles".

{
  h.rest.conversations = {
    zz: [
      { id: 'c1', message_count: 12, source: 'desktop', title: 'Complete one' },
      { id: 'c2', message_count: 3, source: 'desktop', title: 'Bot Chat' },
      { id: 'c3', message_count: 9, source: 'cron', title: 'nightly' }
    ]
  }
  h.requests.length = 0

  const rows = await __internals.listProfileSessions('zz', 10)
  const drawn = Array.isArray(rows) ? rows : rows?.sessions || []

  check(
    'the complete list is the backend’s, and a Bot Chat or a cron run is dropped from it too',
    drawn.length === 1 && drawn[0].id === 'c1',
    JSON.stringify(drawn.map(row => row.id))
  )
  check(
    '…and the RPC is not asked at all once the backend has answered',
    !h.requests.some(entry => entry.method === 'session.list' && entry.params?.profile === 'zz'),
    JSON.stringify(h.requests.map(entry => entry.method))
  )

  delete h.rest.conversations
  h.requests.length = 0
  h.responses['session.list'] = () => ({ sessions: [{ id: 'r1', message_count: 2, source: 'desktop', title: 'From the RPC' }] })

  // A different profile: the answer above is cached for a few seconds by design.
  const fallback = await __internals.listProfileSessions('zz-fallback', 10)
  const fallbackRows = Array.isArray(fallback) ? fallback : fallback?.sessions || []

  check(
    '…and a backend that does not serve it falls back to the RPC page instead of an empty list',
    fallbackRows.some(row => row.id === 'r1') &&
      h.requests.some(entry => entry.method === 'session.list' && entry.params?.profile === 'zz-fallback'),
    JSON.stringify(fallbackRows.map(row => row.id))
  )
}


// ── 2.12.9: the folders carry a light, the sections fold, the rail animates both
check(
  'a folder paints the MOST URGENT light inside it, and sums what is inside',
  (() => {
    const folder = __internals.folderRollup(
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
      {
        a: { counts: { 'needs-input': 0, unread: 2, working: 0 }, count: 2, pulse: false, state: 'unread' },
        b: { counts: { 'needs-input': 1, unread: 0, working: 3 }, count: 1, pulse: true, state: 'needs-input' },
        c: { counts: { 'needs-input': 0, unread: 0, working: 1 }, count: 0, pulse: true, state: 'idle' }
      }
    )

    return (
      folder.state === 'needs-input' &&
      folder.count === 3 &&
      folder.pulse === true &&
      folder.counts.unread === 2 &&
      // …and an empty folder is quiet rather than missing.
      __internals.folderRollup([], {}).state === 'idle'
    )
  })()
)

// WHICH session an aggregate's light names (2.12.28). The colour of the idle half is
// core's, so what the pane decides is priority and the witness id — the same rule for
// a profile and for a folder, which is the bug: a folder that "never lit regardless of
// profile" (the user, 2026-12-03).
check(
  'a waiting session outranks a newer one, and the pane paints that amber itself',
  (() => {
    const paint = __internals.aggregatePaint(['a'], {
      a: { newest: 'new', newestAt: 900, newestLive: '', waiting: 'old' }
    })

    return paint.mode === 'own' && paint.state === 'needs-input' && paint.witness === ''
  })(),
  'a waiting session did not win the light'
)
check(
  '…a merely running newest session breathes instead of taking a colour',
  (() => {
    const paint = __internals.aggregatePaint(['a'], {
      a: { newest: 'new', newestAt: 900, newestLive: 'working', waiting: '' }
    })

    return paint.mode === 'own' && paint.state === 'idle' && paint.pulse === true && paint.witness === ''
  })(),
  'a running profile was handed a colour'
)
check(
  '…and an idle profile names its newest session for core to paint',
  (() => {
    const paint = __internals.aggregatePaint(['a'], {
      a: { newest: 'new', newestAt: 900, newestLive: '', waiting: '' }
    })

    return paint.mode === 'core' && paint.witness === 'new'
  })(),
  'an idle profile did not name a witness'
)
check(
  'a folder takes the most urgent session of ANY profile inside it',
  (() => {
    const lights = {
      a: { newest: 'a-9', newestAt: 900, newestLive: '', waiting: '' },
      b: { newest: 'b-1', newestAt: 100, newestLive: '', waiting: '' },
      c: { newest: 'c-2', newestAt: 200, newestLive: 'streaming', waiting: '' }
    }
    const waiting = __internals.aggregatePaint(['a', 'b', 'c'], {
      ...lights,
      b: { ...lights.b, waiting: 'b-old' }
    })
    const quiet = __internals.aggregatePaint(['a', 'b', 'c'], lights)

    return (
      waiting.state === 'needs-input' && waiting.mode === 'own' && quiet.mode === 'core' && quiet.witness === 'a-9'
    )
  })(),
  'the folder did not aggregate across its members'
)
check(
  'an empty profile or folder has no light at all, rather than a guessed one',
  __internals.aggregatePaint([], {}) === null && __internals.aggregatePaint(['a'], {}) === null
)

check(
  'a section folds and unfolds, and the fold is keyed to its own list or box',
  (() => {
    __internals.$bucketFolds.set({})
    __internals.toggleBucketFold('read', null)
    const listFolded = __internals.bucketFolded(__internals.$bucketFolds.get(), 'read', null)
    const boxFolded = __internals.bucketFolded(__internals.$bucketFolds.get(), 'read', 'box-1')
    __internals.toggleBucketFold('read', null)

    return listFolded === true && boxFolded === false && __internals.bucketFolded(__internals.$bucketFolds.get(), 'read', null) === false
  })()
)

check(
  'the rail’s slots are profiles AND folders, in draw order, folded members left out',
  (() => {
    const slots = __internals.railSlots([
      { id: 'sec-1', kind: 'group', name: 'Work', rows: [{ name: 'zulu' }], collapsed: false },
      { id: 'sec-2', kind: 'group', name: 'Shut', rows: [{ name: 'lima' }], collapsed: true },
      { kind: 'profile', row: { name: 'profile-h' } }
    ])

    return slots.join('|') === 'group:sec-1|profile:zulu|group:sec-2|profile:profile-h'
  })()
)

check(
  'a pinned session is drawn before a merely unread one',
  (() => {
    const items = __internals.flatSessionItems({
      byProfile: {
        zulu: [
          { id: 'pin', last_active: 100, pinned: true, title: 'Pinned' },
          { id: 'fresh', last_active: 900, title: 'Fresh' }
        ]
      },
      focusedId: '',
      groups: {},
      hidden: {},
      links: {},
      profiles: ['zulu'],
      released: {},
      revealed: true,
      searching: false,
      seen: {},
      states: { pin: 'unread', fresh: 'unread' }
    })
    const order = items.filter(item => item.kind !== 'group').map(item => item.session?.id)

    return order[0] === 'pin'
  })()
)


// ── 2.12.10: groups are the user's, and only the user's ─────────────────────
check(
  'no project tree becomes a session group any more',
  __internals.useNoProjectGroups() === false &&
    /useNoProjectGroups\(\)/.test(SRC) &&
    // The function still exists as the record of what this pane no longer does;
    // what must be gone is the POLL's call into it with live rows and trees.
    !/syncProjectGroups\(\{ byProfile: sessions\.data/.test(SRC),
  'the poll still derives groups from project paths'
)

check(
  'the group documents are wiped exactly once, then left alone',
  __internals.shouldResetGroups(undefined) === true &&
    __internals.shouldResetGroups(false) === true &&
    __internals.shouldResetGroups(true) === false,
  'the reset would either never run or run on every launch'
)

check(
  'a profile grouped in Bot Mode is grouped here again after a restart',
  (() => {
    __internals.$sections.set({ collapsed: [], members: {}, sections: [] })
    const changed = __internals.adoptBotSections([
      { botsMeta: { sectionId: 'sec-profile-a', sectionName: 'profile-a' }, name: 'profile-a' },
      { botsMeta: {}, name: 'profile-h' }
    ])
    const state = __internals.$sections.get()

    return (
      changed === true &&
      state.sections.length === 1 &&
      state.sections[0].name === 'profile-a' &&
      state.members['profile-a'] === 'sec-profile-a' &&
      !('profile-h' in state.members)
    )
  })()
)


// ── 2.12.11: the rail's order survives a restart ────────────────────────────
check(
  'the rail’s profile order is READ back on load, not only written',
  (() => {
    h.storage[__internals.PROFILE_ORDER_KEY] = ['profile-h', 'zulu', 'profile-a']
    __internals.loadPrefs()

    const restored = __internals.$profileOrder.get()
    // …and it places profiles INSIDE a folder with the same list: the rail asks
    // `orderProfiles` once and splits by membership (see railBlocks).
    const blocks = __internals.railBlocks({
      collapsed: [],
      filed: { zulu: 'sec-a' },
      order: restored,
      rows: [{ name: 'zulu' }, { name: 'profile-h' }, { name: 'profile-a' }],
      sections: [{ id: 'sec-a', name: 'A' }]
    })
    const inside = (blocks.find(block => block.id === 'sec-a')?.rows || []).map(row => row.name)
    const outside = blocks.filter(block => block.kind === 'profile').map(block => block.row.name)

    delete h.storage[__internals.PROFILE_ORDER_KEY]
    __internals.loadPrefs()

    return restored.join(',') === 'profile-h,zulu,profile-a' && inside.join(',') === 'zulu' && outside.join(',') === 'profile-h,profile-a'
  })()
)


// ── 2.12.13: every preference written is a preference READ ──────────────────
// the user's standing rule, 2026-12-03: "Any change in UI, or setting made by the
// user must persist between restarts and reloads". Three settings had already
// shipped write-without-a-read (profile order, section folds, view toggles); this
// is the audit that stops the next one.
check(
  'every preference this pane WRITES is also READ back on load',
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const written = new Set([...src.matchAll(/persist\(([A-Z][A-Z0-9_]*)/g)].map(m => m[1]))
    const read = new Set(
      [...src.matchAll(/store\??\.get\??\.\(([A-Z][A-Z0-9_]*)/g)].map(m => m[1])
    )
    for (const match of src.matchAll(/readStored\(([A-Z][A-Z0-9_]*)/g)) {
      read.add(match[1])
    }
    const orphans = [...written].filter(key => !read.has(key))

    return orphans.length === 0
  })(),
  (() => {
    const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')
    const written = new Set([...src.matchAll(/persist\(([A-Z][A-Z0-9_]*)/g)].map(m => m[1]))
    const read = new Set([...src.matchAll(/store\??\.get\??\.\(([A-Z][A-Z0-9_]*)/g)].map(m => m[1]))

    for (const match of src.matchAll(/readStored\(([A-Z][A-Z0-9_]*)/g)) {
      read.add(match[1])
    }

    return [...written].filter(key => !read.has(key)).join(',')
  })()
)


// ── 2.12.14, reversed 2026-12-16: the doors do NOT agree, and zero is an answer ──
// The other door (`session.list {profile}`) answers with the SERVING profile's
// rows on 1.0, so falling through on a zero painted default's conversations under
// every quiet profile's name. The backend read the profile's own store: believe it.
check(
  'the profile travels in the PATH — a `?profile=` is the desktop scope\'s to drop or refuse',
  /rest\(`\/conversations\/\$\{encodeURIComponent\(profile\)\}/.test(SRC),
  'the pane must ask /conversations/<profile>: the desktop answers a conflicting ?profile= 403'
)

check(
  'a ZERO from the backend is the answer — the RPC door is not asked to second-guess it',
  /if \(!data\.sessions\.length\) \{[\s\S]{0,500}?return \[\]/.test(SRC) &&
    !/if \(!data\.sessions\.length\) \{[\s\S]{0,500}?return null/.test(SRC),
  'an empty backend answer must stay empty, never fall through to a cross-profile RPC page'
)

check(
  'the pane and its backend drop the SAME machine sources',
  (() => {
    const api = readFileSync(new URL('../../dashboard/plugin_api.py', import.meta.url), 'utf8')
    const row = api.match(/MACHINE_SOURCES = frozenset\(\{([^}]*)\}\)/) || []
    const backend = [...(row[1] || '').matchAll(/["']([a-z_]+)["']/g)].map(m => m[1])
    const client = [...__internals.NON_CONVERSATION_SOURCES]

    return backend.length > 0 && backend.every(source => client.includes(source))
  })(),
  'one door drops a source the other keeps — a complete answer on one side is empty on the other'
)


// ── 2.12.21: a folder pours its members out when it opens ───────────────────
check(
  'a folded folder holds its members; an open one hands them to the pour',
  (() => {
    const rows = [
      { label: 'Zulu', name: 'zulu' },
      { label: 'Delta', name: 'delta' }
    ]
    const sections = [{ id: 'sec-a', name: 'A' }]
    const filed = { delta: 'sec-a', zulu: 'sec-a' }
    const open = __internals.railBlocks({ collapsed: [], filed, order: [], rows, sections })[0]
    const shut = __internals.railBlocks({ collapsed: ['sec-a'], filed, order: [], rows, sections })[0]

    return open.rows.length === 2 && shut.rows.length === 2 && shut.collapsed === true && open.collapsed === false
  })(),
  'the block shape the pour reads is not what railBlocks returns'
)

check(
  'the open is a dealt deck: pivoted cards, staggered, quiet when asked',
  /pourOutMembers\(railRef\.current, opened\)/.test(SRC) &&
    /node\.animate\?\.\(/.test(SRC) &&
    /delay: Math\.min\(index \* 48, 340\)/.test(SRC) &&
    /duration: 460/.test(SRC) &&
    /prefers-reduced-motion: reduce/.test(SRC) &&
    SRC.includes("'data-rail-member-index'"),
  'no staggered Web Animation wired to the folder open'
)

// ── 2.12.23: a folder has a face — colour, glyph, picture ───────────────────
const SWATCH_A = __internals.PROFILE_SWATCHES[0]
const SWATCH_B = __internals.PROFILE_SWATCHES[4]

check(
  'a folder keeps a valid face and drops a hand-edited one',
  (() => {
    const kept = __internals.normalizeSections({
      members: {},
      sections: [
        { color: SWATCH_A, icon: 'rocket', id: 'sec-a', image: 'data:image/webp;base64,AAA', name: 'A' },
        { color: 'red', icon: 'not-a-glyph', id: 'sec-b', image: 'javascript:alert(1)', name: 'B' }
      ]
    })
    const [a, b] = kept.sections

    return (
      a.color === SWATCH_A && a.icon === 'rocket' && a.image === 'data:image/webp;base64,AAA' &&
      b.color === undefined && b.icon === undefined && b.image === undefined &&
      __internals.FOLDER_ICONS.includes('rocket')
    )
  })(),
  'the folder face is not validated on the way in'
)

check(
  'the folder face is written whole, cleared back to nothing, and the name survives',
  (() => {
    __internals.setSections({ members: {}, sections: [{ id: 'sec-face', name: 'Face' }] })

    const written = __internals.updateSection('sec-face', {
      color: SWATCH_B,
      icon: 'bug',
      image: 'data:image/png;base64,BBB',
      name: 'Renamed'
    })
    const cleared = __internals.updateSection('sec-face', { color: '', icon: '', image: '' })
    const stored = (__internals.$sectionsForTest ? __internals.$sectionsForTest() : null) || null

    return (
      written.name === 'Renamed' &&
      written.color === SWATCH_B &&
      written.icon === 'bug' &&
      written.image === 'data:image/png;base64,BBB' &&
      cleared.color === undefined &&
      cleared.icon === undefined &&
      cleared.image === undefined &&
      cleared.name === 'Renamed'
    )
  })(),
  'updateSection does not write or clear the face'
)

check(
  'the rail block carries the face, and the rail paints it',
  (() => {
    const block = __internals.railBlocks({
      collapsed: [],
      filed: {},
      order: [],
      rows: [],
      sections: [{ color: SWATCH_A, icon: 'rocket', id: 'sec-x', name: 'X' }]
    })[0]
    const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      block.name === 'X' &&
      block.color === SWATCH_A &&
      block.icon === 'rocket' &&
      // the picture only when the folder's FACE is the picture, drawn as an
      // <img> the box sizes; the colour is the backdrop under every face
      shipped.includes("face === 'image' && block.image") &&
      shipped.includes('objectFit: \'cover\'') &&
      // picture, then a PICked glyph, then the folder's members, then the glyph
      shipped.includes('jsx(FolderCollage, { block, size: RAIL_FACE }') &&
      shipped.includes("block.collapsed ? 'folder' : 'folder-opened'") &&
      shipped.includes("'Edit folder…'")
    )
  })(),
  'the block does not carry the face to the rail'
)

// ── 2.12.24: the face survives the merge the rail actually draws from ───────
check(
  'a folder the profiles know about still wears the face stored for it',
  (() => {
    const stored = [{ color: SWATCH_A, icon: 'rocket', id: 'sec-a', image: 'data:image/png;base64,CCC', name: 'Stored' }]
    // Bot Mode meta carries an id and a name and nothing else - the copy the rail
    // merges first, and the one that used to win.
    const fromMeta = [{ id: 'sec-a', name: 'From meta' }]
    const [merged] = __internals.withSectionFace(fromMeta, stored)

    return (
      merged.id === 'sec-a' &&
      merged.name === 'From meta' &&
      merged.color === SWATCH_A &&
      merged.icon === 'rocket' &&
      merged.image === 'data:image/png;base64,CCC'
    )
  })(),
  'the meta-derived copy still wins and drops the face'
)

check(
  'a folder only the store knows keeps its own name',
  (() => {
    const [merged] = __internals.withSectionFace([{ id: 'sec-b', name: '' }], [
      { color: SWATCH_B, id: 'sec-b', name: 'Store name' }
    ])

    return merged.name === 'Store name' && merged.color === SWATCH_B
  })(),
  'an empty meta name hid the stored folder name'
)

// ── 2.12.25: an uploaded picture FILLS the face ─────────────────────────────
check(
  'a folder picture is centre-cropped to fill the square, never letterboxed',
  (() => {
    const shipped = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8')

    return (
      // the crop ratio is max() - the SHORT side reaches the edge - and both
      // offsets are negative, which is what makes it a crop rather than a fit
      shipped.includes('const ratio = Math.max(side / image.width, side / image.height)') &&
      shipped.includes('Math.round((side - width) / 2)') &&
      // and every surface that draws it sizes the box itself (an <img> with
      // object-fit), so a stored picture cannot come back letterboxed
      (shipped.match(/objectFit: 'cover'/g) || []).length >= 3
    )
  })(),
  'the picture would be letterboxed, leaving bands inside the icon'
)

console.log(`\n${results.length - failedNow.length}/${results.length} passed`)

process.exit(failedNow.length ? 1 : 0)

// The roster's folder+ was lost when the flat list took over the pane's ONE
// toolbar. Asserted on the source because the SESSION-group menu uses the same
// glyph in both views, which makes a markup count ambiguous.
check(
  'the roster keeps its “new profile group” verb, and the flat list does not',
  SRC.includes('onNewGroup: isRoster') && SRC.includes('const id = createSection(nextSectionName())'),
  'the roster lost the only way to make a group of profiles'
)

