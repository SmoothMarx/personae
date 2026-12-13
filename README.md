![Personae cover: a classical bust with a blue face mask, beside the headline Sorted by who, not when. and a roster of four profiles](assets/personae-cover-full.png)

# Personae — Agent Messenger

**Sorted by who, not when.**

Not a chat window. A contacts list. Your profiles sit where your friends sit — each with
its own threads, its own unread badge, its own place in the list.

**Personae** is my take on what "Bots" should be. A simple messenger app, with all your
profiles, along with their corresponding sessions. Nothing else.
Right now, it is a plugin for the **Hermes Desktop** app.

<h2><a href="https://github.com/SmoothMarx/personae-mobile">Personae is also available for Android!</a></h2>

![The Personae pane in Hermes Desktop: the profile rail on the left, the Perso list of every profile's sessions under its Read header with one session selected and its status light, and that session's conversation open beside it. Illustrative mockup — fictional profiles, no real data](assets/pane-mockup.png)

---

## ✨ What it does

| Capability | What it gives you |
| --- | --- |
| 🗂️ **Messenger-style** | Just like your favorite messenger app, a list of profiles (friends), where by clicking them shows all your conversations with that profile.|
| 🟡 **Status lights** | Amber: waiting on you. Emerald: unread. Neutral: nothing. Numbered at 2+ |
| 🕰️ **Cron Job Viewer** | A list of the cron jobs associated to that profile, with a toggle for easy on/off |
| 🖥️ **Screen Preview** | If your profile is working a browser, view it! |
| 🎨 **Colour that fills** | A profile's colour tints every session under it. Session → group → profile |
| 🔍 **Search & filter** | Profiles *and* sessions, server-side; filter by activity, kind, or a profile set |
| 🖱️ **Right-click menus** | Profile, session, group heading — the same verbs in each |
| 🖱️ **Profile-aware clicks** | A session under another profile moves the app there, and the tab strip follows |
| ✅ **Multi-select** | Right-click a row to start a batch, then archive, delete, or Apropos the set in one go |
| 🔀 **Two views, one button** | **Perso** — every profile's sessions in one activity-ordered list — or the roster, a row per profile with its sessions under it. A fresh install opens on Perso; the button beside multi-select flips between them, and the pane remembers which you chose |
| 🎚️ **Profile rail** | In Perso, the avatar column down the left edge is a filter: press a profile and the list narrows to its sessions, "All" on top gives every profile back. Each disc carries that profile's own status light |
| 🗂️ **Profile groups** | Named sections shared with the Bots pane; an empty one explains how to fill it |
| 🌱 **Apropos** *(beta)* | A fresh session that already knows the background of the ones you picked |
| 🗑️ **Honest deletes** | Deleting a group never deletes sessions; a chain goes only when you say so |
| 🧩 **Bots-compatible** | Name, avatar and colour are the Bots tab's own store — change one, both change |
| 🖼️ **Empty-chat hero** | A session you open or start here begins blank — the profile's picture and its name take the empty screen, the way Bot Mode introduces a bot chat. `+` creates the session up front (a draft has no id, so nothing could introduce it), which means a real "New session" row exists until you type in it or delete it |
| 🖥️ **Screen** | Your profile's own desktop, live in the pane: Start, Stop, Install, and **Take over** to drive it — with a way back to the session it displaced |

---

## 🚀 Quick Start

### Install from Git *(recommended)*
1. **Settings → Plugins → Install from Git**
2. Identifier: `SmoothMarx/personae` — a full `https://github.com/…` URL works too
3. Confirm. The app installs `plugin.js` into its own `<hermes home>/desktop-plugins/personae/`
4. The **Personae** pane appears beside **Sessions | Bots** in the left column

If it doesn't show: open the command palette (⌘K / Ctrl+K) and run **Reload desktop plugins**.

### Four ways in

A pane can share a window with a chat; a full page cannot — Hermes Desktop paints a page
*over* the conversation, and the plugin API hands a plugin no transcript and no composer.
So Personae is, and stays, a **pane beside the chat**, with four doors to it:

| Door | Where |
|---|---|
| **⌘⌥P / Ctrl+Alt+P** | anywhere — also listed in the command palette as *Personae: roster beside chat* |
| **Titlebar button** | the roster glyph in the titlebar; its tooltip carries the chord, and it shows how many sessions are waiting on you |
| **Status-bar item** | the bar's right cluster: glyph, name, and the same count |
| **The sidebar row** | *Personae*, in the sidebar's nav list beside Cahiers / AI Usage / Cron — it opens the **Personae page** |

A `sidebar.nav` row can only navigate, so the row opens a page: `/personae` shows the
roster's profile rail and session list in a column of their own, with an empty panel beside
them for the conversation you are about to open. It is a destination, not a workaround —
the pane still exists for roster-beside-chat, and the page is the other door, for "take me
to Personae". (The far-left icon rail has no plugin area at all, which is why the button
lives in the list rather than on the rail.)

The titlebar button and the status-bar item do the same thing; use whichever suits, and if
one of them is in the way it is a one-line removal rather than a setting.

### Manual
Copy `desktop/plugin.js` into `<hermes home>/desktop-plugins/personae/`, then reload the plugins.

### Requirements
- **Hermes Desktop.** Plugins are loaded by the app — not by the CLI or the gateway.
- Optional: the built-in **Bots** tab, whose profile store Personae shares.
- Optional: a backend of its own (`dashboard/plugin_api.py`, declared in
  `dashboard/manifest.json` — an API-only entry with no tab — on the machine that serves
  the app, at `/api/plugins/personae/*`). It carries cross-device sync and server-side
  message-body search, and opens each profile's `state.db` **read-only**. Without it the pane is fully usable and **local-only**: sync
  switches itself off on the first `404` and body search falls back to the session
  metadata the RPC surface already gives it — never an error, never a retry loop.

### The backend, for every profile at once

A Hermes profile is an island: `hermes plugins install` writes into **one** home and
enables it in **one** `config.yaml`. The pane reads every profile, so a backend installed
into one profile looks broken the moment you click another — the REST door it needs
(`/api/plugins/personae/…`) simply does not exist there.

```bash
./install-all-profiles.sh             # link + enable in every profile
./install-all-profiles.sh --copy      # copy instead of symlink
./install-all-profiles.sh --dry-run   # say what would change, touch nothing
```

Idempotent, and it never repoints an install that already works. Then restart the process
that mounts plugin routers — they mount **once at import**, so an edited `api.py` on disk
changes nothing until that process re-imports it.


### What the backend may touch
Only two kinds of door, both documented:

* **Reads** open the profile's session store through the public `SessionDB` class
  (`hermes_state`) and ask it public questions — `list-`/`get_`/`search_messages`/
  `get_compression_tip`. The path comes from `get_hermes_home()`, the documented home
  layout, not from a router helper.
* **Writes: none.** A rename rides the gateway's own RPCs — `session.title` for a
  running session, and `session.resume` first when the session has no runtime. The pane
  never writes `state.db`, and never imports `hermes_cli.web_server_sessions`,
  `INTERNAL_LISTING_SOURCES`, `_session_lineage_root_to_tip` or any other private core
  helper. The machine-run sources this pane hides (cron, kanban, tool, one-shot,
  webhook) are declared in the plugin, so no core policy list is imported.

There is nothing to build: the app executes `desktop/plugin.js` as it stands.

---

## 🔐 Disclosure — what it reads and writes

Every read and write below goes through the **desktop app's own request surface**; the pane
holds no API client of its own, stores no key, and never sends anything off your machine.

- **Reads, outside the plugin's own data.** Every local profile's record — its name, avatar,
  colour and the grouping metadata stored with it (`profiles.list`) — and that profile's
  sessions and project tree (so a session can be shown under the project it lives in); a
  profile's **cron jobs** while the routines tile is open (one `cron.manage list` per roster
  profile, re-read every 20 s); the **live screen** of the profile on show
  (`display.status`, `display.thumbnail`, `display.observe`, then the app's own
  `/api/display/ws` socket for the frames); and a profile's **newest conversation**, read as
  its stored history, only when the roster cannot name a session for it, at most once a minute.
- **Writes — on a click, never on a schedule.** Archive or delete a session (delete asks
  first), create one (`+`, Apropos), rename one, move one to a project, close or resume one;
  add, edit, enable, disable or delete a cron job; start, stop or install a profile's screen;
  and write a profile's grouping metadata (`profiles.configure` — the same field the Bots tab
  writes).
- **Shell and background processes:** none. No subprocess, no child process, no timer that
  outlives the window.
- **Credentials:** none read, none stored — not `auth.json`, not a `.env`, not a keychain.
- **Network:** no third-party calls and no telemetry. The only sockets go to the app it is
  mounted in: its request surface, and its display socket for the live-screen preview.
- **What it needs first:** Hermes Desktop. The Bots tab and the plugin's own optional backend
  are both optional — the pane is fully usable without either.

---

## 🧠 The story

One agent, a dozen faces. One drafts. One books. One remembers the birthdays. You
open the app to ask one of them something, and you're back to the same two questions —
*which profile was that?* and *what did it just do?* — with the answers living in two
different tabs.

Personae answers both at once. It's a messenger for your agents: each profile is a
person, each session is what that person has been doing. Faces down the left, their
conversations underneath, and a light that says who is waiting on you before you click
anything.

You keep the roster. You drop the tab-hopping.

## 🤔 Why "Personae"?

A *persona* is the mask an actor wears — one actor, many faces. Your profiles are
exactly that: one agent, many personae.

The machine id is `personae` — the same as the name, the folder and the plugin key,
because an id is a key and half-matching ones are how you get a plugin that works in
one install and not the next. Getting here meant a rename (`messenger` → `personae` in
**1.2.0**), and a rename is a key change:

- **What moved:** the app's storage namespace (`hermes.plugin.personae.*`) and the
  pane's own backend mount (`/api/plugins/personae/…`). On first load after the
  upgrade, `migrateLegacyStorage()` **copies** every value out of the old namespace
  into the new one — a copy, never a move, so a downgrade still finds your groups,
  colours and sort orders where you left them. A key the new id has already written is
  never overwritten, so running it twice does nothing.
- **What stayed:** every key name *inside* those namespaces (`messenger-sections-v1`,
  the `messenger-` sync prefix, the `ui_meta.messenger` flags on your profile rows).
  Those are the contract with the backend and with Personae Mobile — renaming them
  would need a migration on both ends for no visible gain. Profile flags written by an
  older build are still read.

---

## 🔀 The two views

One tab, two bodies, and the button beside multi-select flips between them.

- **Perso** — one flat list of *every* profile's sessions in activity order, each row
  carrying its profile's picture and name, split into Unread / Running / Read.
- **Personae** — the roster: a row per profile, expandable into that profile's sessions.

A fresh install opens on **Perso**. Both are the same pane over the same store, so
multi-select, groups, Apropos, hide and archive behave identically on either side,
because there is only one of each. The glyph shows where the press goes —
`list-flat` means "Perso is one click away", `list-tree` means "the roster is" — and
the choice is remembered per install, so anyone who moves to the roster keeps it on the
next launch.

---

## 🎭 The rail

**One row per profile:** face, name, a preview of the last session, and its age. The
face is Bots' own 34px × 1.3 — big enough to recognise at a glance, small enough that a
name, an age and a chip still fit on one line at the narrowest width the pane allows
(**200px**, which the pane declares rather than letting the sash go to the 80px floor).

A narrow pane folds the hint chips — profile label, channel, the Apropos marks,
hidden/archived — and always keeps the date. It was the other way round until 2.17.2: the
date sat last, behind a run of fixed-width chips, and took the loss.

**Expand a face** → its sessions, newest first: status dot, title, preview, age.
Parents stay where they are: a parent session and its Apropos child are both listed,
and nothing gets hidden or yanked around. Sort a profile's sessions by hand or by last
activity from its right-click menu.

---

## 🟡 Status lights

The app only knows the live state of the profile it's currently on — Personae feeds the
other rows itself, so a remote profile that just finished a turn lights up too.

The dot answers one question — *is anything here waiting for me?* — in priority order:

| Dot | Means |
| --- | --- |
| **amber** | a session is blocked on you: a question, a clarification |
| **emerald** | unread activity |
| **neutral** | nothing awaits you |

The **number** beside it counts what awaits you — `waiting + unread` — and appears only
at **2 or more**: one pending thing is already said by the colour. Read one of two and
the colour stays, the number disappears; read both and the colour goes with it. A
session that is merely **running** is never counted here, and never colours the profile:
blue belongs to the *session* dot, where "this conversation is working right now" is a
true statement about that conversation.

*Emerald leans on the read/unread watermark the app writes when you open a session. On
a profile that has never been read through, it can stay quiet — the dot is honest about
what it knows.*

---

## 📁 Files

Personae does not ship a file tree. The desktop already has one — a real tree with preview,
reveal, download (including from a remote), rename and delete — and a second one would only
ever be a worse copy that drifts. The toolbar's **Files** button (`files` glyph) asks the app
to open its own browser via the built-in view action (`view.showFiles`), which is why it keeps
working when you rebind the shortcut. The default chord is **⌘J** (*Toggle file browser*).

## 🎨 Colour

Give a profile a colour and it tints the profile row **and** every session under it.
Overrides, in order:

| Layer | Beats |
| --- | --- |
| Session colour | everything |
| Group colour | the profile's colour |
| Profile colour | the neutral default |

No colour is the default — and **no fill** is always an option: the status dot still
carries the identity if you'd rather keep the list quiet.

---

## 🗂️ Groups

"Group" means one thing in Personae, and it is yours: a group exists because you made
it, and it holds what you put in it.

**Profile folders.** Profiles are grouped into named folders, and the folder is the same
object in both panes — file a profile here and it is filed in Bot Mode too. A folder has a
**face of its own**: a name, a fill colour, a glyph from the codicon set, or a picture you
upload (downscaled to a 128 px square on the way in, not a photo parked in your settings).
Opening a folder unrolls its bubble downward out of the folder head and deals the
profiles in; closing plays the same motion backwards, and the fold only happens once
it has finished.

**Unread** means the session has moved since you last opened it. The pane keeps that
watermark itself (core's `last_read_at` is never written for a session opened from a
pane), seeding each session at its first sight so history never shows up as a backlog.

The editor keeps those as **one choice** — picture, glyph, or *No icon* — with the colour on
its own row as the **background** behind whichever face is picked. So a picture you uploaded
stays selectable after you have picked a colour, and *No icon* is how you ask for the folder
to wear **the profiles inside it**: up to four little pictures, a folder that looks like its
contents instead of a generic icon.
Right-click a folder in the rail, or use *Edit folder…* on a roster heading, and you get
the same editor. **Opening a folder draws a bubble around the profiles that belong to it**,
so membership is visible before you read a single name. An empty folder tells you how to
fill it instead of looking broken;
deleting one never deletes anything — its profiles fall back to Unassigned.

**Session groups.** Right-click any session → **Group ▸ New session group** and the session
is in it, or use the toolbar's `+` to start an empty one. Groups live in this pane: the
group holds the membership itself, so a session can sit in a group regardless of the
project it happens to run in. From the same menu, **Group ▸** lists the groups you have so
you can file the session into one (a ✓ marks the group it is already in), and
**Remove from group** unfiles it.

- **Groups are yours to name, colour, order, collapse and delete.** Rename, move up/down,
  a colour swatch row, and a destructive *Delete group* that unfiles its members and never
  deletes a session, all live on the group heading's menu.
- **The toolbar's `+` and a session's menu both make one**, so a group can be born from a
  session you are looking at or from nothing at all. A new group gets a numbered default
  name (`Group #1`) and you can rename it immediately.
- **Apropos groups** are ordinary groups with a mark: the heading's *Apropos this group*
  turns the group itself into one, and every member then carries a ◆.
- **The pane never mints groups on its own.** Earlier builds mirrored the desktop's project
  tree into groups, which minted boxes nobody asked for; that mirror is gone, and the only
  writer of a group is a person.

## 🖱️ The menus

Right-click a profile, a session, or a group heading. The verbs are shared; each menu
offers the ones that make sense on the thing you clicked.

| Verb | What it does |
| --- | --- |
| **Open** | Open the session in the app |
| **Rename…** | Set the display name (a profile's name is written to the Bots store) |
| **Colour** | Pick from the palette, or clear it |
| **File into a group** | Move it into a section |
| **Sort** | Manual, or by last activity |
| **Copy id** | The exact profile or session id |
| **Apropos (On that topic, beta)** | A new child session that knows this background |
| **Archive all up to this point…** | Archive everything **older** than the session you clicked — in **every profile**, not just that row's own. The count is shown first, and nothing moves until you confirm |
| **Unarchive** | Put an archived session back in the live list. It replaces **Archive** on an archived row (offering "archive" to something already archived is a no-op dressed as an action), and the bulk cut is not offered from inside the archive for the same reason |
| **Delete** | Delete the session or the group — see below |

Every option carries a small glyph. Where core has the same verb it is core's own —
**Rename…** a pencil, **Branch** a fork, **Export…** a download, **Delete** a bin — so a
verb looks the same wherever you meet it, and the rest come from the app's wider menu
vocabulary (**Appearance** is the same colour wheel core draws next to it).

---

## 🖱️ What a click does

Clicking a session opens it. If it belongs to a profile the app is **not** on, the app
moves to that profile first and the tab strip follows — that profile's visible sessions
(up to ten) dock beside the one you clicked, which stays in front.

| Where you click | What happens |
| --- | --- |
| A session under the profile the app is **already on** | The session opens; the strip is left alone |
| A session under **another** profile | The app moves to that profile, the strip swaps to it, and its list (≤10, minus the row you clicked) docks as tabs |

A group holds whatever you file into it, including a session the live list cannot serve: an
**archived** one, or one older than the page. Membership is kept — that is what puts the row
back in its box — but an archived member is **not drawn** on the roster: archiving removes it
from the main view, and unarchiving returns it to the group it never left. It stays in the
archive (and in search) while it is archived. Creating a group from a drill-down files the row
it was made on, renames it in place, and returns you to the roster with that profile expanded —
the surface where the group, and the session in it, are actually drawn.

The order is the point: the move lands *before* anything docks, because core files
session tabs into per-profile buckets and a tab is filed into the bucket that is visible
when it is created. **Open all in tabs** (right-click a profile) docks the same list
without moving anything.

And a cross-profile click opens the session **twice**: once to carry the move, and once
at the very end. Every tab open focuses its own tile, so without that landing open the
dock would leave you on the last tab — which reads as "it opened a random session, and
only the second click lands on the one I wanted". The landing open is a plain open (no
second switch), and it also covers a switch that restored a different conversation.

One consequence worth knowing: the move is the app's own *workspace* switch, so the
**Sessions** sidebar collapses onto the profile you moved to — widen it again with
**All profiles** there.

---

## 🔎 Search

One box, and it reads three things per profile: the live session list (titles, previews,
cwd), the **archive** — which no other listing can serve — and the **message bodies**
(full-text, through the plugin's own backend, because transcript text is the one thing the
app's RPC surface cannot read).

* **A match outranks the view.** While a query is live the hits *are* what the profile row
  draws — expanded or not — and no kind / activity / profile filter may hide a profile that
  answers it. The filters come straight back when the box is empty.
* **One row per session**, carrying how many messages matched and the conversational
  match's text rather than a tool row's payload. A profile's remaining hits sit behind
  `N more`, which opens a list you can filter, tick and batch.
* **Unreadable bodies are stated, never implied.** If the backend is missing or refuses,
  the line under the box says **Titles only** and names the profile. A search that cannot
  read message text never draws the same screen as a search that found nothing.

---

## 🎛️ The rail

The avatars down the left of **Perso** are the profile filter: **All** on top, then one
disc per profile, each with its own light. Click a disc to narrow the list to that
profile; click **All** to widen it again.

**Hold a disc and drag** to change the order the rail draws in (the order is remembered
for this window). A right-click on a disc opens the profile menu — new session, edit
profile, open newest session, and **Move up** / **Move down** for the same re-order
without a drag. The filter button no longer lists profiles: the rail is that door.

The toolbar's order is **settings, view, panels, +**, right-aligned; **activity** is a
setting inside the gear's modal, and the filter button keeps only the session axis. The
**+** offers three nouns: *New session* (opens the profile list), *New bot group* (a room
Bot Mode owns — see below) and *New session group*.

**Groups fold like Discord.** A profile group appears in the rail as a folder head with
its member count; click the head to fold it open or shut, and its profiles appear under
it. Dropping a held disc **on a group head files that profile into the group** — the same
groups the roster's boxes draw, so a fold is the same fold in both views.

---

## ✅ Multi-select

**A right-click is the door** — there is no selection button to hunt for. Right-click a
profile or a session and it is ticked, with the batch bar already under the toolbar; tick
more rows, then **archive**, **close**, **delete** or **Apropos** them once. Unticking the
last row leaves the mode.

It works in the drill-downs too — **View all**, **View Archived**, **View hidden** and
**View matches** — each of which carries its own filter box. A batch always resolves
against the rows **on screen**, local filter included, so a verb can never reach something
you cannot see.

---

## 🌱 Apropos (beta)

*Apropos* means "on that topic". It's how you start a **fresh session that already
knows the background** without copying anything into it.

Right-click a session → **Apropos (On that topic, beta)**:

| Verb | What you get |
| --- | --- |
| **From this session** | one child that can consult *this* transcript |
| **Create group** | an Apropos group whose members all join one digest |

Right-click a **group heading** → **Apropos this group (beta)** — or **New child
session (beta)** once it *is* an Apropos group — to start another child from the same
membership. Select several sessions and press **Apropos (beta)** in the selection bar
to make one from the whole tick set.

The mechanics are deliberately cheap: **the child copies nothing.** It gets a single
hidden header naming the source(s), and re-reads the transcript when it needs depth — so
an Apropos child is a focused question, not a bloated fork. A parent and its child are
both listed; the child wears a **↳** inside its group, and a **↩** chips back from the
parent.

It is labelled **beta** on every surface that offers it, and that label is the whole
marker: the machinery is finished, the edges are still being pinned down. Use it, enjoy
it, and don't build your morning on it yet.

---

## 🗑️ Delete, without the guilt trip

Deleting a session deletes it. Deleting a session *group* never deletes sessions — its
members fall back into the flat list.

A chain travels together: delete a parent and its Apropos children are **orphaned** by
default, or taken with it if you ask for that instead.

---

## 🛡️ Safety

- **Nothing in the app's core is modified.** Personae is a plugin: it reads the app's
  stores and writes only the ones you already own through the Bots tab. Remove it and
  the app is exactly what it was.
- **Your data stays put.** Groups, colours and Apropos links live in the app's own
  database; uninstalling the plugin doesn't move or delete them.
- **Nothing destructive happens as a side effect.** Grouping, colouring and sorting
  never delete. The only destructive verb is Delete, and you have to click it.
- **No third-party server, no telemetry.** It talks to the app it lives in, and (for
  cross-device sync) only to its own backend on your Hermes — see *Sync contract*.
- **Loads uncompiled.** The app executes `plugin.js` as it stands, so every line that
  runs is a line you can read.

---

## 🔄 Sync contract

Since 1.1.0 the roster arrangement follows you across machines through the pane's own
backend (`/api/plugins/personae/state`, `dashboard/plugin_api.py`). Local storage stays
the source the pane reads: every edit is written locally **first and immediately**, and
the server only hears about it afterwards.

- **What syncs.** Exactly seven keys, named on the server without the `messenger-`
  prefix: `session-sort-v1`, `session-order-v1`, `sections-v1`, `session-groups-v1`,
  `session-colors-v1`, `hidden-v1`, `apropos-v1` (local key = `messenger-` + name).
  Everything else is **device-local, never pushed and never read back**: expanded
  profiles (`expanded-v1`), activity toasts, search, scroll, pane width.
- **Wire.** `GET /state` → `{"version":1,"keys":{<key>:{"value","rev","updated_at"}}}`.
  `PUT /state` with `{"keys":{<key>:{"value","rev"}},"tombstones":[{"key","entry","rev"}]}`
  → `200` and the merged view of all keys. `400` = unknown/device-local key or bad shape,
  `413` = body over 256 KB (both: the batch is dropped, local is kept, no retry loop).
- **Debounce.** A shared-key change arms one push after **1500 ms** idle; a burst of
  edits goes out as a single `PUT` carrying only the changed keys.
- **LWW by rev.** Each key carries a Lamport rev: `newRev = max(last rev seen from the
  server, last rev this device wrote) + 1`, recomputed per attempt, so a device's revs
  only ever rise. Non-object values are whole-value last-writer-wins by rev. Object values
  are merged **entry-wise** on their top-level keys: an incoming entry replaces the stored
  one only if its rev is higher (equal keeps the server's); entries absent from a write
  are **kept**, so two devices adding different entries both survive.
- **Tombstones.** Because absence means "keep", removing a top-level entry is sent as a
  tombstone `{key, entry, rev}` — computed by diffing the last view both sides agreed on
  (last pushed or adopted) against the new value. The server removes the entry if the
  tombstone's rev is higher and remembers it, so a lower-or-equal-rev write cannot
  resurrect it; a higher-rev write re-creates it.
- **Seed-then-authoritative.** On first contact (per key, remembered device-locally):
  if the server has **no** value, a non-empty local value is pushed as the seed; if the
  server **has** a value, it is **adopted** — through the same `normalize*` functions
  `loadPrefs` uses, and written to local storage — and the local one is never pushed
  over it. Afterwards, any server value with a rev above the last one seen (on the `PUT`
  response, or the pull when the window becomes visible again) is adopted, **except**
  while that key has unpushed local edits.
- **Offline is a no-op.** A failing request never throws into the pane: the dirty keys
  stay queued (persisted), retried with exponential backoff (2 s, 4 s, … capped at 60 s),
  and flushed at once on the window's `online` event or when it becomes visible.
- **404 degrades.** An older backend without `/state` (a `404`, or an answer without
  `keys`) switches sync off for the session: local-only, silently, no retries.
- **Bookkeeping.** Revs, seeded flags, last-seen server revs and the queue live in the
  device-local `messenger-sync-meta-v1`, which is itself never pushed.

---

## 📦 Project layout

```
personae/
├── plugin.yaml       # the manifest: name, version, license, tags — no tools, no hooks
├── desktop/
│   └── plugin.js     # the plugin: the pane, the rail, groups, colours, Apropos, delete chains
├── tests/
│   ├── run.mjs       # headless harness — renders the pane with react-dom/server, asserts on the tree
│   ├── classes.mjs   # every utility class must already exist in the app's compiled stylesheet
│   ├── icons.mjs     # every codicon name must exist in the font the app pins
│   ├── codicon-names.txt  # that font's own name list, snapshotted
│   ├── run.sh        # runs all three
│   └── sdk/          # a stand-in for @hermes/plugin-sdk, so the harness runs without the app
├── assets/           # the cover banner, the icon, and the screenshot
├── deploy.sh         # copies desktop/plugin.js into the app's plugin folder, prints both hashes
├── package.json      # name, license, scripts — no dependencies
├── LICENSE           # GPL-3.0
└── README.md         # this file
```

The plugin lives under `desktop/` on purpose: **Install from Git** publishes that
folder — and only that folder — into the app's own `desktop-plugins/personae/`, so
what lands on a user's disk is one file, not this README and its test fixtures. The
manifest is what the catalog and `hermes plugins validate` read; the app itself needs
no agent-side code, so there is no `__init__.py` beside it.

---

## 🚚 Portability (what this repo guarantees)

Every file here has to run on someone else's machine. That is not politeness — it is the
only way the author's use of the code counts as a test of it. A deployed artefact that
only works on the box it was written on is tested by the first stranger who tries it.

So machine-specific values live in the **environment**, never in a tracked file:

| Variable | What it means | Default |
| --- | --- | --- |
| `HOST` | where the desktop app runs (`ssh` needs to reach it) | required — `deploy.sh` refuses without it |
| `WIN_DIR` | that app's plugin folder, as *it* sees it | required — same |
| `HERMES_HOME` | the Hermes home to read stores from | `~/.hermes` |
| `HERMES_AGENT_DIR` | the agent install (for the venv, React, the RPC layer) | `~/.hermes/hermes-agent` |
| `HERMES_DESKTOP_REPO` | the desktop repo the harness borrows React from | `~/.hermes/hermes-agent` |
| `PERSONAE_E2E_PROFILE` | the profile the live end-to-end spends its turns on | `personae-e2e` |

`tests/portability.sh` enforces it: it scans the tracked tree and fails on private
hostnames, real home directories, and LAN/tailnet addresses — while letting
placeholders (`/home/you/…`, `user@box`) through, because a README must stay copyable.
`tests/run.sh` runs it first, so a repo that cannot be shipped is not a green repo.

A guard nobody has seen fail is a guess, so this one is self-tested: plant a private ssh
alias and a LAN address in a tracked file, and it must go red. It took two fixes before
it could — `grep -P` and `grep -E` are *conflicting matchers*, and with stderr suppressed
the exit was swallowed as "no leaks". Even this paragraph had to avoid the literals, or
it tripped on itself.

## 🔧 Development

```bash
./tests/run.sh          # 690 render checks + 136 class tokens + 36 glyph names, no app
```

The harness needs **node ≥ 20.6** and a checkout of the desktop repo, for the same React
the app ships. It looks for it in `~/.hermes/hermes-agent` by default:

```bash
HERMES_DESKTOP_REPO=/path/to/hermes-agent ./tests/run.sh
```

Deploying to a running app (hot-reloads in seconds):

```bash
HOST=user@box WIN_DIR='C:/Users/you/AppData/Local/hermes/desktop-plugins/personae' ./deploy.sh
```

Three rules worth keeping if you fork this:

- **Every class token must already exist in the app's stylesheet.** A plugin loads at
  *runtime*; a utility the app never used isn't in the CSS and does nothing.
  `tests/classes.mjs` fails the build instead of letting you ship a silent no-op.
- **Every glyph name must exist in the font the app pins.** A codicon name the font
  doesn't carry paints *nothing* — an empty slot beside the label that reads as "that
  option has no icon", not as a bug. `tests/icons.mjs` checks every name this pane asks
  for against `@vscode/codicons` 0.0.45's own stylesheet; core has been bitten by exactly
  this (`git-fork` isn't in the font, `repo-forked` is).
- **Test the markup, not your intentions.** The harness asserts on rendered output —
  labels included — so a rename shows up as a failing check rather than as a surprise in
  the UI.
- **A wire client needs a real server, not just fixtures.** The Screen viewer speaks RFB,
  and the handshake is **12 + 1 + 1 bytes** — version, security choice, `ClientInit` —
  because Xvnc runs `-SecurityTypes None`. Skipping that last byte looked perfect against
  fixtures: the parser advanced, every check was green, and the only symptom was a socket
  that closed. `tests/smoke.mjs` drives the viewer against a real Xvnc over its Unix socket
  before this ships, and prints the bytes it sent. The same byte stream has to satisfy
  `tools/bot_desktop/rfb_filter.py` on the gateway side, which frames client messages by
  their exact lengths (`SetPixelFormat` 20, `FramebufferUpdateRequest` 10, `KeyEvent` 8,
  `PointerEvent` 6) and counts the 14 handshake bytes itself: one wrong length desyncs the
  bridge's parser, not just the pixels.

---

## 🙏 Acknowledgements

Personae is a thin layer standing on the shoulders of:

### Hermes Desktop
The app it lives in — its plugin SDK and its stores. The Sessions and Bots panes gave
the rail its whole vocabulary.

### The Bots tab
Profile identity — name, avatar, colour — is Bots' store. Personae reads and writes the
same one, so the two panes can never disagree about who someone is.

---

*© 2026 SmoothMarx · GPL-3.0-or-later — free to use, modify, and share. See [LICENSE](LICENSE).*

## Pinned

A row's Pin verb calls the app's own `host.sessions.pin`, so a pin set here is the
same pin the sidebar shows, and the pane draws a **Pinned** section between Running
and Unread. Running wins over a pin: a turn in flight must never be hidden by one.

Pinning is **write-only** in the plugin API — there is no read verb, and the shell's
own persisted preferences are private to the shell, so Personae keeps its own pin
record rather than reading yours. The one-way cost: a pin made from the Sessions tab
shows there and not here; a pin made here shows in both.

## The folder does not move

A folder's face sits on the same pixel closed and open. The bubble's horizontal
chrome — width, border, padding, margins — is identical in both states (the
border is transparent when folded); only the paint (background, border colour)
and the vertical gap change. `railBubbleStyle` is the single expression of that,
and the harness compares the two states key by key.
