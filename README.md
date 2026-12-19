# Session activity hub

Two answers to the same problem: a folded Workspace hides what its Sessions are
doing, and a finished Session is easy to miss once its group is collapsed.

## Where it shows

- **Workspace header badge** — each Workspace header row gains one small badge
  after its title: `2 进行中 · 1 新完成` (`2 running · 1 finished`). It is present
  whether the group is open or folded, so collapsing never hides progress. A
  Workspace with nothing active has no badge.
- **Floating button, bottom right** — both counts at once, each with its own
  dot and color: `⟳ 1 进行中 | ● 2 新完成`. The pill takes a faint brand tint
  and a soft focus ring while the list is open. It lives in the frame's overlay
  layer, so it is present with or without an open Session, floats above every
  column, and never disappears with the composer. **It can be dragged**: hold
  the button and move it anywhere in the window (a click without moving still
  opens the list). Its position is remembered per browser in `localStorage`
  (key `dsh.session-activity-hub.position`), is clamped into the window on
  resize, and the jump list opens beside wherever the button now sits.
- **The jump list** — pressing the button opens a panel directly above it,
  listing running Sessions first, then newly finished ones, then the newest
  updates. Each row is a title over one detail line whose Workspace name is the
  emphasized part, followed by state and relative time. The button stays put
  while the list is open, so it is both the anchor and the way to close the
  list. A running row carries a spinning arc, a finished row a green dot, and an
  idle one a quiet dot. Each row's meta line leads with its Workspace name in
  bold brand blue (`未归属工作区` / `no workspace` when it has none), then state
  and relative time. Picking an entry opens that Session through the page's own
  navigation, exactly as clicking its sidebar row does.
- **Hiding an entry** — every row carries a small `✕`. A hidden Session stays
  out of the list until it runs or finishes again; the footer offers
  `恢复已移除的 N 项` to bring them all back. Hiding is per browser and never
  changes the sidebar or the Workspace badge.

## Which entries exist

A row appears only while its Session is running or carries an unread
completion. It is dropped when any of these no longer hold:

- the Session still has a list summary (a deleted Session leaves no row, even if
  a status for it lingers),
- it is not blank and not migration-blocked,
- it is not archived,
- its Workspace is still in the registry (a Session whose Workspace left would
  open nowhere).

The badge half keeps counting every working Session, archived or not, because
the sidebar still shows that group.

### Child agents are not listed

The row set follows the sidebar exactly: `origin === 'subagent'` rows are
excluded, because the sidebar never shows them either. `parentId` alone is *not*
evidence — historical ordinary forks keep a parent id while remaining ordinary
Sessions, and treating it as a subagent mark mislabels most of the list. That is
the one rule the sidebar's own tree uses, and this list reuses it.

## Colors

The control uses the real blue — `--dsw-alias-state-business-primary`;
`--dsw-alias-brand-primary` resolves to near-black in the light theme — for its
accent, the running spinner, and the Workspace names. Green marks only the
finished dot in the list and in the group badge. Nothing is filled with a
saturated state color, and the panel uses the base layer with a real border
instead of the washed overlay fill, so it reads as a card in both themes.

## Turning it off

Disable **Session activity hub** in **Settings → Plugins**; the badges, the
button, and the list disappear together, and appended badges are removed.
