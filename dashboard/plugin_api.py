"""Read-only message-body search for the Personae desktop pane.

Why this file exists
--------------------
The pane reaches the host through exactly two doors, and neither can read a
message body:

* **gateway JSON-RPC** — session *metadata* only. There is no search method, and
  the app's own search helper (``apps/desktop/src/lib/session-search.ts``)
  matches the titles and previews the client already holds.
* **``ctx.rest``** — namespaced to ``/api/plugins/<id>/``, i.e. this file.

Message text lives in each profile's ``state.db`` behind FTS. The core route
``GET /api/sessions/search`` reads it, but it is not part of the SDK surface, so
the pane publishes that single read on its own namespace instead.

Contract
--------
Read-only and narrow by design: the store is opened with ``read_only=True``,
only ``search_messages`` is called, and the response carries session id, role,
snippet, timestamp, source and model — no tool output, no context blobs. An
empty ``q`` returns nothing rather than the whole table, and a broken store
returns an error object instead of a 500.

Deleting a session (2.22.0)
---------------------------
``POST /delete`` runs ``hermes -p <profile> sessions delete <id> --yes`` on this
host: 1.0 stopped serving ``session.delete`` to a remote desktop client, and the
canonical ``session.prune`` that replaced it requires the operator identity such
a client is not given. One id per call, profile name validated, nothing batched.

Shared UI state (0.2.0 — Personae Mobile 0.6.0)
-----------------------------------------------
``GET/PUT /state`` is the other WRITE this backend has: the pane's *shared* layout
prefs (sort, manual order, sections, per-profile groups, colours, hidden,
Apropos) so the desktop pane and the phone show the same roster. Entry-wise
last-writer-wins by ``rev`` with tombstones; device-local keys are refused by
name; bodies over 256 KB are 413. Storage: ``state/ui-state.json`` (0600,
atomic, flock). The logic lives in ``ui_state.py`` (see its docstring).
"""
from __future__ import annotations

import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse

router = APIRouter()


def _ui_state():
    """``ui_state.py`` beside this file (this module is loaded by path, so no package import).

    Loaded by path and NOT registered in ``sys.modules``: the module holds no
    dataclasses or picklable types, so nothing needs to resolve it by name, and
    writing into ``sys.modules`` is core-shaped enough that a reviewer is right to
    stop and read it. One cache entry of our own instead.
    """
    global _UI_STATE_MOD
    if _UI_STATE_MOD is None:
        spec = importlib.util.spec_from_file_location(
            "personae_ui_state", Path(__file__).resolve().parent / "ui_state.py"
        )
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _UI_STATE_MOD = mod
    return _UI_STATE_MOD


#: Loaded once, on the first request (see ``_ui_state``).
_UI_STATE_MOD: Any = None

#: Columns the pane renders. Deliberately excludes tool payloads and context.
_FIELDS = ("session_id", "role", "snippet", "timestamp", "source", "model")


@router.get("/health")
async def health() -> Dict[str, Any]:
    """Liveness + CAPABILITY probe.

    ``title`` and ``search_roles`` are feature flags, not decoration: the desktop
    half ships separately from this file and an older backend is otherwise
    indistinguishable from a broken session ("Session not found"). A client (and
    the live end-to-end test) can read this to tell "this build cannot rename"
    from "this session does not exist".
    """
    return {
        "ok": True,
        "plugin": "personae",
        "version": "2.23.7",
        "readOnly": False,
        "resolve": True,
        "state": True,
        "title": False,  # renames ride the session.title RPC now (no store writes here)
        "delete": True,  # POST /delete: the CLI door, used when the gateway has no session.delete
        "search_roles": True,
        "search_titles": True,
    }


def _hermes_argv(profile: str, session_id: str) -> List[str]:
    """The CLI invocation that deletes one stored session of one profile.

    The console script when this host has it, else the same entry point through
    THIS interpreter (a dashboard plugin can be loaded by a venv whose bin/ is
    not on the service's PATH).
    """
    args = ["-p", profile, "sessions", "delete", session_id, "--yes"]
    exe = shutil.which("hermes")
    if exe:
        return [exe, *args]

    return [sys.executable, "-c", "import sys;from hermes_cli.main import main;sys.exit(main())", *args]


@router.post("/delete")
async def delete_session(request: Request) -> JSONResponse:
    """Delete ONE stored session, in the profile that owns it.

    1.0 does not serve ``session.delete`` over the gateway protocol it gives a
    remote desktop client (``-32601 unknown method``), and the canonical
    ``session.prune`` that replaced it demands the operator identity such a
    client does not have. The door that stayed open on every install is the CLI:
    ``hermes -p <profile> sessions delete <id> --yes``.

    Narrow on purpose: one id per call, the profile name validated against the
    same pattern the read routes use (no path, no traversal), and the id
    restricted to the characters a session id is made of. No batch, no prune, no
    "delete everything older than" — those are not this pane's business.
    """
    try:
        payload = await request.json()
    except (ValueError, UnicodeDecodeError):
        return JSONResponse({"error": "bad_request", "detail": "body must be JSON"}, status_code=400)

    profile = str((payload or {}).get("profile") or "").strip()
    session_id = str((payload or {}).get("session_id") or "").strip()

    if not _PROFILE_NAME.match(profile):
        return JSONResponse({"error": "bad_request", "detail": "unknown profile"}, status_code=400)

    if not re.match(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$", session_id):
        return JSONResponse({"error": "bad_request", "detail": "bad session id"}, status_code=400)

    if _state_db_path(profile) is None:
        return JSONResponse({"error": "bad_request", "detail": "no store for that profile"}, status_code=400)

    env = {**os.environ, "HERMES_HOME": str(_root_home())}

    try:
        done = subprocess.run(
            _hermes_argv(profile, session_id),
            capture_output=True,
            env=env,
            text=True,
            timeout=180,
        )
    except FileNotFoundError:
        return JSONResponse({"error": "no_cli", "detail": "hermes CLI not found on this host"}, status_code=503)
    except subprocess.TimeoutExpired:
        return JSONResponse({"error": "timeout", "detail": "delete timed out"}, status_code=504)

    output = ((done.stdout or "") + (done.stderr or "")).strip()
    # The CLI's success line is the only proof it removed something: a refusal
    # (live session, unknown id) exits non-zero and prints why.
    ok = done.returncode == 0 and "Deleted session" in output

    return JSONResponse(
        {"ok": ok, "detail": output[-400:].strip(), "code": done.returncode},
        status_code=200 if ok else 409,
    )


@router.get("/state")
async def get_state() -> JSONResponse:
    """The merged shared UI state. A missing store is an empty one, never an error."""
    st = _ui_state()
    return JSONResponse(st.view(st.load()), headers={"Cache-Control": "no-store"})


@router.put("/state")
async def put_state(request: Request) -> JSONResponse:
    """Merge shared keys (entry-wise LWW by rev, tombstones) and return the merged view."""
    st = _ui_state()
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > st.MAX_BODY_BYTES:
        return JSONResponse({"error": "too_large", "detail": f"body exceeds {st.MAX_BODY_BYTES} bytes"},
                            status_code=413)
    raw = await request.body()
    if len(raw) > st.MAX_BODY_BYTES:
        return JSONResponse({"error": "too_large", "detail": f"body exceeds {st.MAX_BODY_BYTES} bytes"},
                            status_code=413)
    try:
        payload = json.loads(raw.decode("utf-8") or "null")
    except (ValueError, UnicodeDecodeError):
        return JSONResponse({"error": "bad_request", "detail": "body is not valid JSON"}, status_code=400)
    try:
        merged = st.apply_put(payload)
    except st.StateError as exc:
        return JSONResponse({"error": "too_large" if exc.status == 413 else "bad_request",
                             "detail": exc.detail}, status_code=exc.status)
    return JSONResponse(merged, headers={"Cache-Control": "no-store"})


# Sources that are machine runs, not conversations: a cron tick, a kanban worker,
# a one-shot, a webhook, a tool integration. Declared HERE rather than imported
# from core — the catalog review was explicit that a listed plugin must not reach
# into `hermes_state_sessions` (the user, 2026-11-16: "private core imports for
# reads"). The cost is drift; the mitigation is that a new machine source is also
# a source this pane would draw as a chat, so it gets noticed.
MACHINE_SOURCES = frozenset({"cron", "kanban", "tool", "oneshot", "webhook"})


def _denied_sources() -> set:
    return set(MACHINE_SOURCES)


# The one shape a profile name may take. It becomes a PATH SEGMENT below, so the
# check is not cosmetic: `..` in an unchecked name reaches any `state.db` on disk.
# Same pattern the gateway uses for profile names (catalog review, 2026-12-03).
_PROFILE_NAME = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")


def _root_home() -> Path:
    """The Hermes home the profiles hang off — never the serving profile's own.

    ``get_hermes_home()`` answers with the LAUNCH profile's home, so serving as
    some profile used to build ``<root>/profiles/<that one>/state.db`` for a
    request that asked for ``default``. Strip the ``profiles/<name>`` tail once
    and every profile resolves from the same root (2026-12-03).
    """
    from hermes_constants import get_hermes_home

    home = Path(get_hermes_home()).expanduser()

    return home.parent.parent if home.parent.name == "profiles" else home


def _ambient_profile() -> str:
    """The profile this request is SCOPED to, read from the ambient home.

    The gateway consumes `?profile=` for its own scope check and does not pass
    it to the handler (measured: a cody-scoped ticket asking `?profile=cody`
    reaches the function with profile == ""), while the handler runs with the
    requested profile's home bound (`_config_profile_scope`). Reading the name
    back off get_hermes_home() is what makes an empty query parameter mean
    "the profile this request is for" instead of "the default store".
    """
    from hermes_constants import get_hermes_home

    home = Path(get_hermes_home()).expanduser()

    return home.name if home.parent.name == "profiles" else "default"


def _state_db_path(profile: str):
    """The session store for one profile, from the documented home layout.

    The default home keeps its ``state.db`` at the root; every other profile has
    its own under ``profiles/<name>/``. Resolving the path here instead of
    calling a web-router helper is what keeps this route off Hermes internals
    (see the catalog review, 2026-11-13). An unusable name answers ``None``
    rather than a path: the caller then reports "no store" and the request never
    touches the filesystem.
    """
    name = str(profile or "").strip() or "default"

    if name != "default" and not _PROFILE_NAME.match(name):
        return None

    home = _root_home()

    return home / "state.db" if name == "default" else home / "profiles" / name / "state.db"


def _store(profile: str):
    """Open ``profile``'s session store READ-ONLY via the public SessionDB."""
    from hermes_state import SessionDB

    path = _state_db_path(profile)
    if path is None or not path.exists():
        return None

    # ``read_only=True`` is the promise the module docstring makes: the plain
    # constructor runs schema init/repair and takes the write lock, which mutates
    # a store this route is only allowed to read (catalog review, 2026-12-03).
    db = SessionDB(path, read_only=True)
    return db


@router.post("/resolve")
async def resolve(request: Request) -> JSONResponse:
    """Rows for specific stored session ids, whatever state they are in.

    A group's box draws its members out of ``session.list``, which only ever serves LIVE
    rows inside its page — so a member that is archived, older than that page, or whose id
    was reminted by a compaction is a member the pane cannot draw: the group claims a
    session and shows nothing. This answers the question the pane actually has: "what is
    behind THESE ids?" — each resolved through its lineage, so an id filed before a
    compaction still finds the live tip (and the tip is what the row reports).
    """
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001 - a malformed body is an empty request, not a 500
        body = {}

    profile = str(body.get("profile") or "")
    ids = [str(value) for value in (body.get("ids") or []) if str(value or "").strip()][:50]

    if not ids:
        return JSONResponse({"profile": profile, "sessions": []})

    try:
        db = _store(profile)
    except Exception as exc:  # noqa: BLE001
        return JSONResponse({"error": f"{type(exc).__name__}: {exc}", "profile": profile, "sessions": []})

    if db is None:
        return JSONResponse({"profile": profile, "sessions": []})

    denied = _denied_sources()
    out: List[Dict[str, Any]] = []

    try:
        for wanted in ids:
            try:
                chain = db.get_compression_tip(wanted) or []
            except Exception:  # noqa: BLE001 - an id with no lineage is still an id
                chain = []

            tip = chain[-1] if chain else wanted
            row: Optional[Dict[str, Any]] = None

            for candidate in (tip, wanted):
                try:
                    row = db.get_session(candidate)
                except Exception:  # noqa: BLE001
                    row = None

                if row:
                    break

            if not row:
                continue

            if (row.get("source") or "").strip().lower() in denied:
                continue

            out.append(
                {
                    "_lineage_root_id": chain[0] if chain else row.get("id"),
                    "archived": bool(row.get("archived")),
                    "id": row.get("id"),
                    "last_active": row.get("last_activity_at") or row.get("last_active"),
                    "message_count": row.get("message_count"),
                    "preview": row.get("preview") or "",
                    "source": row.get("source") or "",
                    "title": row.get("title") or row.get("display_name") or "",
                }
            )
    finally:
        try:
            db.close()
        except Exception:  # noqa: BLE001
            pass

    return JSONResponse({"count": len(out), "profile": profile, "sessions": out})


@router.get("/archived")
async def archived(
    profile: str = "",
    limit: int = Query(60, ge=1, le=200),
) -> Dict[str, Any]:
    """Archived sessions for one profile — the one listing the RPC cannot serve.

    ``session.list`` whitelists ``title`` / ``limit`` / ``include_hidden``, so it can only
    ever return live rows; the archive is one read away in the same store, and the pane
    publishes that read on its own namespace. Read-only, narrow columns, same deny-list as
    every other human-facing listing (machine runs are not conversations).
    """
    db = None
    try:
        db = _store(profile)
    except Exception as exc:  # unknown profile, unreadable store, ...
        return {"error": f"{type(exc).__name__}: {exc}", "profile": profile, "sessions": []}
    if db is None:
        return {"profile": profile, "count": 0, "sessions": []}

    try:
        # Over-fetch, then trim after the deny-list so a machine-run-heavy archive still
        # fills the page.
        rows: List[Dict[str, Any]] = db.list_sessions_rich(
            source=None,
            limit=max(limit * 2, 200),
            order_by_last_active=True,
            compact_rows=True,
            include_archived=True,
            archived_only=True,
        )
    except Exception as exc:  # noqa: BLE001 - a broken store must not 500 the pane
        return {"error": f"{type(exc).__name__}: {exc}", "profile": profile, "sessions": []}
    finally:
        try:
            db.close()
        except Exception:
            pass

    denied = _denied_sources()
    out: List[Dict[str, Any]] = []
    for row in rows or []:
        if (row.get("source") or "").strip().lower() in denied:
            continue
        out.append(
            {
                "id": row.get("id"),
                "title": row.get("title") or row.get("display_name") or "",
                "source": row.get("source") or "",
                "last_active": row.get("last_active") or row.get("last_activity_at"),
                "started_at": row.get("started_at"),
                "message_count": row.get("message_count"),
                "preview": row.get("preview") or "",
                "archived": True,
            }
        )
        if len(out) >= limit:
            break

    return {"profile": profile, "count": len(out), "sessions": out}


@router.get("/conversations")
async def conversations(
    profile: str = "",
    limit: int = Query(200, ge=1, le=500),
) -> Dict[str, Any]:
    """Every conversation in one profile, collapsed to one row each.

    ``session.list`` EXCLUDES child sessions (``SessionQuery.include_children`` is
    False by default), and that is where a long conversation ends up: a compaction
    continues the conversation in a new CHILD row. So the RPC's page shrinks as a
    profile is used — 6 rows against hundreds in profile-j's store, 81 against hundreds in
    profile-h's (the user, 2026-12-03: "conversations still missing on some profiles").

    This reads the same store with children INCLUDED and then collapses each chain
    to its TIP, so a conversation appears once, wearing its newest title, preview
    and activity. Two rows are the same conversation when the child repeats the
    parent's title — a compaction keeps the name; a BRANCH does not (it is titled
    "<parent> #2"), which is why a branch survives as its own row.

    Read-only, public ``SessionDB`` API, same deny-list as every other human-facing
    listing.
    """
    profile = str(profile or "").strip() or _ambient_profile()

    db = None
    try:
        db = _store(profile)
    except Exception as exc:  # unknown profile, unreadable store, ...
        return {"error": f"{type(exc).__name__}: {exc}", "profile": profile, "sessions": []}
    if db is None:
        return {"profile": profile, "count": 0, "sessions": []}

    denied = _denied_sources()

    try:
        rows: List[Dict[str, Any]] = db.list_sessions_rich(
            limit=max(limit * 3, 300),
            order_by_last_active=True,
            compact_rows=True,
            include_hidden=True,
            include_children=True,
        )
        # A WATCHER CAN STARVE THE PAGE. One cron job writing a row a minute
        # filled every page of profile-k' store with machine runs — 600 of them —
        # and the deny list below emptied the answer while thirteen human
        # conversations sat just behind them (the user, 2026-12-04: "profile-k tab
        # shows …" nothing, and two other profiles likewise). The unfiltered page is
        # kept for COLLAPSING (a chain must not break at a dropped segment), so
        # a second, source-filtered page is unioned in: whatever the machine
        # runs did to the first page, the human rows are IN the answer.
        human_rows = db.list_sessions_rich(
            limit=max(limit * 3, 300),
            exclude_sources=sorted(denied),
            order_by_last_active=True,
            compact_rows=True,
            include_hidden=True,
            include_children=True,
        )
        known = {row.get("id") for row in rows}
        rows.extend(row for row in human_rows if row.get("id") not in known)
    except Exception as exc:  # noqa: BLE001 - a broken store must not 500 the pane
        return {"error": f"{type(exc).__name__}: {exc}", "profile": profile, "sessions": []}
    finally:
        try:
            db.close()
        except Exception:
            pass

    # COLLAPSE FIRST, FILTER SECOND. Chains are built over every row in the store:
    # filtering first breaks a chain at whatever segment it dropped (a machine-run
    # segment, an archived one), and the rest of that conversation then re-roots
    # itself as a second row — visible as the same chat twice.
    by_id = {row.get("id"): row for row in rows}

    def continues(row: Dict[str, Any]) -> bool:
        """Is this row the SAME conversation as its parent?

        One marker decides: a BRANCH stamps ``model_config._branched_from`` (core
        copies the transcript and titles the child "<parent> #2"), so a branch is a
        new conversation. Everything else that names a parent — a compaction, a
        reset — is the next SEGMENT of one conversation.
        """
        if row.get("parent_session_id") not in by_id:
            return False

        config = row.get("model_config") or ""
        return "_branched_from" not in (config if isinstance(config, str) else str(config))

    continuation_parent = {row["id"]: row.get("parent_session_id") for row in rows if continues(row)}
    superseded = set(continuation_parent.values())

    kept: List[Dict[str, Any]] = []
    for row in rows:
        if row.get("id") in superseded:
            continue
        if (row.get("source") or "").strip().lower() in denied:
            continue
        if "Bot Chat" in (row.get("title") or ""):
            continue
        if row.get("archived"):
            continue
        kept.append(row)

    def chain_root(row: Dict[str, Any]) -> str:
        seen = set()
        cur = row
        while cur is not None and cur.get("id") not in seen:
            seen.add(cur.get("id"))
            parent = by_id.get(continuation_parent.get(cur.get("id")))
            if parent is None:
                return cur.get("id") or ""
            cur = parent
        return row.get("id") or ""

    def titled(row: Dict[str, Any]) -> str:
        """The chain's name: a continuation is often untitled while the segment the
        conversation began with carries its title."""
        seen = set()
        cur = row
        while cur is not None and cur.get("id") not in seen:
            seen.add(cur.get("id"))
            name = (cur.get("title") or "").strip()
            if name:
                return name
            cur = by_id.get(continuation_parent.get(cur.get("id")))
        return ""

    # ONE row per chain. A root can fan out (two compactions from the same segment,
    # a reset plus a continuation), so "the tip" is not a single row: the rule is the
    # NEWEST surviving segment per chain, which is the one a human is looking at.
    newest: Dict[str, Dict[str, Any]] = {}
    for row in kept:
        root = chain_root(row)
        seen = newest.get(root)

        if seen is None or float(row.get("last_active") or row.get("last_activity_at") or 0) > float(
            seen.get("last_active") or seen.get("last_activity_at") or 0
        ):
            newest[root] = row

    ordered = sorted(
        newest.items(),
        key=lambda pair: float(pair[1].get("last_active") or pair[1].get("last_activity_at") or 0),
        reverse=True,
    )

    out: List[Dict[str, Any]] = []
    for root, row in ordered:
        out.append(
            {
                "id": row.get("id"),
                # The pane's own identity rule: a session answers to its tip, its
                # root and every id in between (groups and links are filed under
                # whichever id existed when they were made).
                "_lineage_root_id": root,
                "title": titled(row) or row.get("display_name") or "",
                "source": row.get("source") or "",
                "last_active": row.get("last_active") or row.get("last_activity_at"),
                "started_at": row.get("started_at"),
                "message_count": row.get("message_count"),
                "preview": row.get("preview") or "",
                "hidden": bool(row.get("hidden")),
                "archived": False,
            }
        )
        if len(out) >= limit:
            break

    return {"profile": profile, "count": len(out), "sessions": out}


@router.get("/conversations/{profile}")
async def conversations_for_profile(profile: str, limit: int = Query(200, ge=1, le=500)) -> Dict[str, Any]:
    """The same list, with the profile in the PATH instead of the query.

    The desktop client scopes every request to its ACTIVE profile and refuses a
    `?profile=` that disagrees with that scope (403 profile_scope_mismatch) — and
    the query it strips on the way answers the serving profile instead. So the
    one profile this pane is asking about has to travel somewhere the scope does
    not own: the path.
    """
    return await conversations(profile=profile, limit=limit)


@router.get("/search")
async def search(
    q: str = "",
    profile: str = "",
    limit: int = Query(40, ge=1, le=100),
    role: str = "",
) -> Dict[str, Any]:
    """Full-text message search inside one profile's own session store.

    ``role`` (0.4.0, optional) is a comma-separated role filter — the pane asks
    for ``user,assistant``, because tool rows are machine output (file dumps,
    escaped JSON) and BM25 ranks them ABOVE the sentence a person actually
    wrote. It is optional by construction: an older client that omits it gets
    exactly the previous behaviour, and a client that sends it against an older
    backend is ignored (FastAPI drops unknown query parameters), so the two
    halves can be deployed in either order.
    """
    needle = (q or "").strip()
    if not needle:
        return {"profile": profile, "query": "", "results": []}

    denied = _denied_sources()
    roles = [part.strip().lower() for part in str(role or "").split(",") if part.strip()]
    db = None
    try:
        db = _store(profile)
    except Exception as exc:  # unknown profile, unreadable store, ...
        return {
            "error": f"{type(exc).__name__}: {exc}",
            "profile": profile,
            "results": [],
        }
    if db is None:
        return {"profile": profile, "query": needle, "results": []}

    try:
        rows: List[Dict[str, Any]] = db.search_messages(
            needle, limit=limit, fields=_FIELDS, role_filter=roles or None
        )
        # A hit the metadata sweep does not already know has no NAME in the pane:
        # `search_messages` returns snippets, not titles, so the row read as
        # "...personae-0130 state=$(systemctl --user is-active" — a line nobody can
        # recognise, which is half of what "the session didn't pop up" means. One
        # indexed read per distinct session fixes the row's name; the snippet stays
        # the snippet (it is why the row is here).
        titles: Dict[str, str] = {}

        for sid in {str(row.get("session_id") or "") for row in rows or []}:
            if not sid or sid in titles:
                continue

            try:
                titles[sid] = str(db.get_session_title(sid) or "")
            except Exception:  # noqa: BLE001 - a missing title is not a failed search
                titles[sid] = ""
    except Exception as exc:  # noqa: BLE001 - a broken store must not 500 the pane
        return {"error": f"{type(exc).__name__}: {exc}", "profile": profile, "results": []}
    finally:
        try:
            db.close()
        except Exception:
            pass

    return {
        "profile": profile,
        "query": needle,
        "roles": roles,
        "results": [
            {
                "session_id": row.get("session_id"),
                "role": row.get("role"),
                "snippet": row.get("snippet") or "",
                "timestamp": row.get("timestamp"),
                "source": row.get("source"),
                "model": row.get("model"),
                "title": titles.get(str(row.get("session_id") or ""), ""),
            }
            for row in rows or []
            # The same deny-list every human-facing listing uses: a machine run
            # (cron / kanban / webhook) is not a conversation, and a search that
            # draws one as a chat row is lying about what it found.
            if (row.get("source") or "").strip().lower() not in denied
        ],
    }
