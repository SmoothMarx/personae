"""Personae — the agent-side stub of the plugin.

The surfaces that do the work are elsewhere in this package:

* ``desktop/plugin.js`` — the pane, the page and the launchers, loaded by Hermes
  Desktop;
* ``dashboard/plugin_api.py`` — the optional backend, mounted at
  ``/api/plugins/personae/`` (declared in ``dashboard/manifest.json``).

Nothing runs in the agent process: no tools, no hooks, no middleware, no
commands, no credentials — ``register`` is deliberately empty. This module
exists so the plugin is a well-formed directory plugin that ``hermes plugins
enable/disable``, ``hermes plugins doctor`` and the ``plugins.enabled`` trust
gate can address by name, and so the dashboard router has a package to mount
from.
"""

from __future__ import annotations


def register(ctx) -> None:  # noqa: ARG001 - the agent half of Personae is empty on purpose
    """Register nothing.

    Every feature lives in the desktop pane or in the backend router; asking for
    a tool, a hook or a command here would widen what an install can do without
    adding a feature. Present so the loader has an entry point to call.
    """
