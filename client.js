/**
 * Session activity hub.
 *
 * Two decorations over data the page already holds — the Session list, the
 * unified Session status map, and the Workspace registry:
 *
 * - **Workspace group badges.** A folded Workspace group hides its rows, so its
 *   running and newly-finished Sessions disappear from view. This half appends
 *   one small badge to each Workspace header row stating those counts, so a
 *   collapse never hides work in progress. The shipped browser exposes no seat
 *   on that header, so the badge is appended to the row element identified by
 *   its `data-row-key` attribute and re-applied whenever React re-renders it.
 * - **Recently active Sessions.** A floating button in the frame's overlay layer
 *   (bottom-right, always present — it does not depend on the open Session or on
 *   the composer) counts newly finished Sessions and opens a jump list of
 *   running, finished, and recently updated Sessions above itself. Opening an
 *   entry uses the page's own Workspace navigation, so it behaves like clicking
 *   the Session's row.
 *
 * Nothing is written to the Session log: the page keeps its own status map.
 */
window.__ModuleLoader__.load({
  id: '@local/session-activity-hub',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'session-activity-hub'

    /** react-dom is a baseline browser module; a portal keeps the popover out of the composer's box. */
    let createPortal = null
    try {
      const reactDom = require('react-dom')
      if (reactDom !== null && reactDom !== undefined && typeof reactDom.createPortal === 'function') {
        createPortal = reactDom.createPortal
      }
    } catch (error) {
      createPortal = null
    }

    /** Copy for the badges, the button, and the list. */
    const DICT = {
      zh: {
        'group.running': '{count} 进行中',
        'group.finished': '{count} 新完成',
        'group.aria': '{name}：{running} 个进行中，{finished} 个新完成',
        'button.word.running': '进行中',
        'button.word.finished': '新完成',
        'button.aria': '最近活跃会话：{running} 个进行中，{finished} 个新完成',
        'button.drag': '按住拖动可移动位置',
        'list.title': '最近活跃会话',
        'list.close': '关闭',
        'list.empty': '暂时没有进行中或新完成的会话。',
        'list.noWorkspace': '未归属工作区',
        'list.dismiss': '从列表移除「{title}」（它再次运行或完成时会重新出现）',
        'list.restore': '恢复已移除的 {count} 项',
        'list.running': '进行中',
        'list.finished': '已完成',
        'list.idle': '空闲',
        'time.now': '刚刚',
        'time.minutes': '{count} 分钟前',
        'time.hours': '{count} 小时前',
        'time.days': '{count} 天前',
      },
      en: {
        'group.running': '{count} running',
        'group.finished': '{count} finished',
        'group.aria': '{name}: {running} running, {finished} finished',
        'button.word.running': 'running',
        'button.word.finished': 'new',
        'button.aria': 'Recently active sessions: {running} running, {finished} new',
        'button.drag': 'Drag to move',
        'list.title': 'Recently active sessions',
        'list.close': 'Close',
        'list.empty': 'Nothing is running or newly finished right now.',
        'list.noWorkspace': 'no workspace',
        'list.dismiss': 'Remove "{title}" from this list (it returns when it runs or finishes again)',
        'list.restore': 'Restore {count} removed',
        'list.running': 'Running',
        'list.finished': 'Finished',
        'list.idle': 'Idle',
        'time.now': 'just now',
        'time.minutes': '{count} min ago',
        'time.hours': '{count} h ago',
        'time.days': '{count} d ago',
      },
    }

    /** Entries the popover lists at most. */
    const LIST_LIMIT = 14
    /** Floating placement: one fixed anchor, independent of the open Session. */
    const FLOAT = { edge: 16, gap: 8, buttonHeight: 28, buttonZ: 8800, panelZ: 8900 }

    /** Backstop re-sync interval for the header badges. */
    const RESYNC_MS = 2_000
    /** Attribute marking a Workspace header row's key prefix. */
    const ROW_KEY_PREFIX = 'workspace:'
    /** Attribute on every badge this plugin appends. */
    const BADGE_ATTR = 'data-session-activity-badge'
    /** Dismissals live in this browser only; a Session re-enters when it runs or finishes again. */
    const DISMISS_KEY = 'dsh.session-activity-hub.dismissed'
    /** Dragged position of the floating button, persisted per browser. */
    const POSITION_KEY = 'dsh.session-activity-hub.position'
    /** Keyframes tag; one stylesheet serves every row. */
    const SPIN_STYLE_ID = 'session-activity-hub-spin'
    /** Class of the running spinner, paired with the injected keyframes. */
    const SPINNER_CLASS = 'sah-spinner'

    /**
     * Theme tokens. One accent (the brand blue) carries the control; the two
     * state colors appear only as small dots, never as text or fills, so the
     * list reads as part of the sidebar instead of a rainbow.
     */
    const TOKEN = {
      labelPrimary: 'var(--dsw-alias-label-primary)',
      labelSecondary: 'var(--dsw-alias-label-secondary)',
      labelTertiary: 'var(--dsw-alias-label-tertiary)',
      border: 'var(--dsw-alias-border-l1)',
      borderStrong: 'var(--dsw-alias-border-l2)',
      layer: 'var(--dsw-alias-bg-layer-2)',
      // The overlay layer's own fill is a washed grey; the base layer plus a
      // real border reads as a card in both themes.
      card: 'var(--dsw-alias-bg-layer-1)',
      hover: 'var(--dsw-alias-interactive-bg-hover)',
      // `brand-primary` resolves to near-black in the light theme; the business
      // state color is the actual blue.
      brand: 'var(--dsw-alias-state-business-primary)',
      brandSoft: 'var(--dsw-alias-state-business-tertiary)',
      success: 'var(--dsw-alias-state-success-primary)',
      successSoft: 'var(--dsw-alias-state-success-tertiary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      warnSoft: 'var(--dsw-alias-state-warn-tertiary)',
      idle: 'var(--dsw-alias-state-idle-primary)',
    }

    /**
     * Relative time for one timestamp, in this plugin's copy.
     * @param {number} time - epoch milliseconds.
     * @param {Function} t - this plugin's translate.
     * @param {number} now - current epoch milliseconds.
     * @returns {string} the relative label.
     */
    function relativeTime(time, t, now) {
      const minutes = Math.max(0, Math.round((now - time) / 60_000))
      if (minutes < 1) return t('time.now')
      if (minutes < 60) return t('time.minutes', { count: minutes })
      const hours = Math.round(minutes / 60)
      if (hours < 24) return t('time.hours', { count: hours })
      return t('time.days', { count: Math.round(hours / 24) })
    }

    /**
     * A Workspace's display name: its title, else the last path segment.
     * @param {object} workspace - Workspace row.
     * @returns {string} the label.
     */
    function workspaceLabel(workspace) {
      const title = typeof workspace.title === 'string' ? workspace.title.trim() : ''
      if (title !== '') return title
      const path = typeof workspace.path === 'string' ? workspace.path.replace(/[/\\]+$/, '') : ''
      const segment = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
      return segment === '' ? path : segment
    }

    /** The activity index both halves read. */
    const EMPTY_INDEX = { sessions: [], byWorkspace: new Map(), running: 0, finished: 0 }

    /**
     * Read the dismissed Session ids for this browser. Only ids stay here, so a
     * Session edited or renamed elsewhere still matches.
     * @returns {Set<string>} the dismissed ids.
     */
    function readDismissed() {
      try {
        const raw = window.localStorage.getItem(DISMISS_KEY)
        if (raw === null) return new Set()
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? new Set(parsed.filter((id) => typeof id === 'string')) : new Set()
      } catch (error) {
        return new Set()
      }
    }

    /**
     * Persist the dismissed Session ids; failures leave the in-memory set alone.
     * @param {Set<string>} ids - dismissed ids.
     * @returns {void}
     */
    function writeDismissed(ids) {
      try {
        window.localStorage.setItem(DISMISS_KEY, JSON.stringify([...ids]))
      } catch (error) {
        /* A storage refusal only costs persistence, never the interaction. */
      }
    }

    /**
     * Clamp a coordinate into the viewport range.
     * @param {number} value - desired coordinate.
     * @param {number} min - smallest allowed value.
     * @param {number} max - largest allowed value.
     * @returns {number} clamped coordinate.
     */
    function clampValue(value, min, max) {
      const upper = Math.max(min, max)
      return Math.min(Math.max(value, min), upper)
    }

    /**
     * Read the floating button's saved position.
     * @returns {{ left: number, top: number } | null} saved position, or null for the default corner.
     */
    function readPosition() {
      try {
        const raw = window.localStorage.getItem(POSITION_KEY)
        if (raw === null) return null
        const parsed = JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object'
          && Number.isFinite(parsed.left) && Number.isFinite(parsed.top)) {
          return { left: parsed.left, top: parsed.top }
        }
      } catch (error) {
        /* Ignore a corrupt or unavailable stored position. */
      }
      return null
    }

    /**
     * Persist the floating button's dragged position.
     * @param {{ left: number, top: number }} position - position to save.
     * @returns {void}
     */
    function writePosition(position) {
      try {
        window.localStorage.setItem(POSITION_KEY, JSON.stringify(position))
      } catch (error) {
        /* A storage refusal only costs persistence, never the interaction. */
      }
    }

    /**
     * Build the activity index: per-Session status plus the Workspace each
     * Session belongs to. Only running and newly-finished Sessions enter it, and
     * the row set follows the sidebar exactly: subagent children are excluded,
     * ordinary forks are not. A Session whose Workspace left the registry is
     * dropped, because it would open nowhere.
     * @param {object} list - Session list snapshot.
     * @param {ReadonlyMap<string, object>} statuses - unified Session status map.
     * @param {readonly object[]} workspaces - Workspace rows.
     * @param {Set<string>} dismissed - Session ids hidden until they act again.
     * @param {ReadonlySet<string> | undefined} archived - registry-global archive set.
     * @returns {object} the index.
     */
    function buildIndex(list, statuses, workspaces, dismissed, archived) {
      if (list === undefined || list === null) return EMPTY_INDEX
      const archivedSet = archived === undefined || archived === null ? new Set() : archived
      const liveWorkspaces = new Set()
      const workspaceOf = new Map()
      for (const workspace of workspaces ?? []) {
        if (workspace === null || workspace === undefined) continue
        if (typeof workspace.workspaceId !== 'string' || workspace.workspaceId === '') continue
        liveWorkspaces.add(workspace.workspaceId)
        for (const id of workspace.sessionIds ?? []) {
          if (typeof id !== 'string' || id === '') continue
          workspaceOf.set(id, workspace)
        }
      }
      const sessions = []
      const byWorkspace = new Map()
      let running = 0
      let finished = 0
      for (const id of list.ids ?? []) {
        const row = list.byId?.[id]
        // The row must still be addressable: no summary means the Session is
        // gone even though a stale status may linger for it.
        if (id === undefined || id === null || row === undefined) continue
        if (row.blank === true || row.formatStatus === 'migration-required') continue
        // The sidebar's own rule: a subagent child is never a navigable row.
        // `parentId` alone is NOT evidence — historical ordinary forks keep it.
        if (row.origin === 'subagent') continue
        if (archivedSet.has(id)) continue
        if (dismissed !== undefined && dismissed.has(id)) continue
        const status = statuses === undefined || statuses === null ? undefined : statuses.get(id)
        const isRunning = row.running === true || status?.running === true
        const isFinished = status?.completionUnread === true
        if (!isRunning && !isFinished) continue
        // A Session whose Workspace left the registry would open nowhere.
        const workspace = workspaceOf.get(id)
        if (workspace !== undefined && !liveWorkspaces.has(workspace.workspaceId)) continue
        if (isRunning) running += 1
        if (isFinished) finished += 1
        const key = workspace === undefined ? '' : workspace.workspaceId
        const bucket = byWorkspace.get(key) ?? { running: 0, finished: 0 }
        if (isRunning) bucket.running += 1
        if (isFinished) bucket.finished += 1
        byWorkspace.set(key, bucket)
        sessions.push({
          id,
          title: typeof row.displayTitle === 'string' && row.displayTitle !== '' ? row.displayTitle : id,
          running: isRunning,
          finished: isFinished,
          updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : 0,
          workspace: workspace === undefined ? undefined : workspaceLabel(workspace),
          workspaceKey: workspace === undefined ? undefined : workspace.workspaceId,
        })
      }
      // Running first, then newly finished, then newest first inside each group.
      sessions.sort((left, right) => {
        if (left.running !== right.running) return left.running ? -1 : 1
        if (left.finished !== right.finished) return left.finished ? -1 : 1
        return right.updatedAt - left.updatedAt
      })
      return { sessions, byWorkspace, running, finished, live: new Set(list.ids ?? []) }
    }

    /**
     * Build one Workspace header badge.
     * @param {{ running: number, finished: number, key: string, t: Function }} input - counts and copy.
     * @returns {HTMLElement} the badge.
     */
    function badgeElement({ running, finished, key, t }) {
      const badge = document.createElement('span')
      badge.setAttribute(BADGE_ATTR, key)
      badge.setAttribute('role', 'img')
      badge.setAttribute('aria-label', t('group.aria', { name: '', running, finished }))
      // One quiet capsule: the sidebar's own label step and border, with the
      // state carried by two small dots instead of colored text.
      Object.assign(badge.style, {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        flex: 'none',
        marginLeft: '6px',
        height: '17px',
        padding: '0 6px',
        borderRadius: '999px',
        border: `0.5px solid ${TOKEN.borderStrong}`,
        background: TOKEN.layer,
        color: TOKEN.labelSecondary,
        fontSize: '10px',
        fontWeight: '500',
        lineHeight: '13px',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        userSelect: 'none',
        fontVariantNumeric: 'tabular-nums',
      })
      const dot = (color) => {
        const element = document.createElement('span')
        Object.assign(element.style, {
          display: 'inline-block', width: '5px', height: '5px', borderRadius: '50%', background: color,
        })
        return element
      }
      if (running > 0) {
        badge.append(dot(TOKEN.brand), document.createTextNode(t('group.running', { count: running })))
      }
      if (finished > 0) {
        if (running > 0) badge.append(document.createTextNode(' · '))
        badge.append(dot(TOKEN.success), document.createTextNode(t('group.finished', { count: finished })))
      }
      return badge
    }

    /**
     * Keep one badge per Workspace header row in sync with the shared index.
     * The shipped browser exposes no seat on that header, so the row element is
     * found by its `data-row-key` attribute; a row without one is left alone.
     * @param {Function} indexOf - reads the current activity index.
     * @param {Function} t - this plugin's translate.
     * @returns {{ start: Function, sync: Function, dispose: Function }} the decorator.
     */
    function createWorkspaceDecorations(indexOf, t) {
      let observer = null
      let timer = null
      let disposed = false
      let syncing = false

      /**
       * Apply every Workspace row's badge from the current index.
       * @returns {void}
       */
      function sync() {
        if (disposed || syncing || typeof document === 'undefined') return
        syncing = true
        // The badge writes are themselves mutations; stop observing during them.
        if (observer !== null) observer.disconnect()
        try {
          const index = indexOf() ?? EMPTY_INDEX
          const rows = document.querySelectorAll(`[data-row-key^="${ROW_KEY_PREFIX}"]`)
          for (const row of rows) {
            const key = String(row.getAttribute('data-row-key') ?? '').slice(ROW_KEY_PREFIX.length)
            const counts = index.byWorkspace.get(key)
            const existing = row.querySelector(`:scope > [${BADGE_ATTR}]`)
            const active = counts !== undefined && (counts.running > 0 || counts.finished > 0)
            const signature = active ? `${counts.running}:${counts.finished}` : ''
            if (!active) {
              if (existing !== null) existing.remove()
              continue
            }
            if (existing !== null) {
              if (existing.getAttribute('data-counts') === signature) continue
              existing.remove()
            }
            const badge = badgeElement({ running: counts.running, finished: counts.finished, key, t })
            badge.setAttribute('data-counts', signature)
            // Sit with the title, before the row's own hover actions.
            const actions = row.lastElementChild
            if (actions !== null && actions !== row.firstElementChild) row.insertBefore(badge, actions)
            else row.append(badge)
          }
        } finally {
          syncing = false
          if (observer !== null && !disposed) observer.observe(document.body, { childList: true, subtree: true })
        }
      }

      /**
       * Coalesce mutation bursts into one sync per microtask.
       * @returns {void}
       */
      let scheduled = false
      function schedule() {
        if (scheduled || disposed) return
        scheduled = true
        Promise.resolve().then(() => {
          scheduled = false
          sync()
        })
      }

      /**
       * Start observing the sidebar.
       * @returns {void}
       */
      function start() {
        if (disposed || typeof document === 'undefined') return
        if (observer === null) {
          observer = new MutationObserver(schedule)
          observer.observe(document.body, { childList: true, subtree: true })
        }
        if (timer === null) timer = setInterval(() => { sync() }, RESYNC_MS)
        sync()
      }

      /**
       * Stop observing and remove every badge this decorator added.
       * @returns {void}
       */
      function dispose() {
        disposed = true
        if (observer !== null) observer.disconnect()
        observer = null
        if (timer !== null) clearInterval(timer)
        timer = null
        if (typeof document === 'undefined') return
        for (const badge of document.querySelectorAll(`[${BADGE_ATTR}]`)) badge.remove()
      }

      return { start, sync, dispose }
    }

    /**
     * Install the spinner keyframes once per page; the cleanup is owned by the
     * plugin's effect, so disabling the plugin removes the rule too.
     * @returns {void}
     */
    function ensureSpinStyle() {
      if (typeof document === 'undefined') return
      if (document.getElementById(SPIN_STYLE_ID) !== null) return
      const style = document.createElement('style')
      style.id = SPIN_STYLE_ID
      style.textContent = `@keyframes sah-spin{to{transform:rotate(360deg)}}`
        + `.${SPINNER_CLASS}{animation:sah-spin .9s linear infinite}`
        + `@media (prefers-reduced-motion: reduce){.${SPINNER_CLASS}{animation-duration:2.4s}}`
      document.head.append(style)
    }

    /**
     * One row's state mark: a spinning arc while the Session works, a green dot
     * once it has finished, a quiet dot otherwise.
     * @param {{ running: boolean, finished: boolean, t: Function }} props - state.
     * @returns {object} the mark.
     */
    function StateMark({ running, finished, t }) {
      const size = 9
      if (running) {
        return h('span', {
          className: SPINNER_CLASS,
          role: 'img',
          'aria-label': t('list.running'),
          'data-session-activity-state': 'running',
          style: {
            flex: 'none',
            width: size, height: size, borderRadius: '50%',
            border: `1.5px solid color-mix(in srgb, ${TOKEN.brand} 26%, transparent)`,
            borderTopColor: TOKEN.brand,
            boxSizing: 'border-box',
          },
        })
      }
      return h('span', {
        role: 'img',
        'aria-label': finished ? t('list.finished') : t('list.idle'),
        'data-session-activity-state': finished ? 'finished' : 'idle',
        style: {
          flex: 'none',
          width: size, height: size, borderRadius: '50%',
          background: finished ? TOKEN.success : TOKEN.idle,
          boxSizing: 'border-box',
        },
      })
    }

    /** A small flag glyph for the button. */
    function FlagGlyph({ size, color }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
        style: color === undefined ? undefined : { color, flex: 'none' },
      },
      h('path', { d: 'M3.5 14V2.4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
      h('path', {
        d: 'M3.5 2.8h8.2l-1.9 2.6 1.9 2.6H3.5z',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round',
      }),
      )
    }

    /**
     * The composer's recent-activity button and its jump list.
     * @param {object} props - index, copy, and the page's Workspace navigation.
     * @returns {object | null} the button, or nothing while nothing is active.
     */
    function RecentButton({ index, t, openSession }) {
      const [open, setOpen] = React.useState(false)
      const [now, setNow] = React.useState(() => Date.now())
      const [dismissed, setDismissed] = React.useState(() => readDismissed())
      const [position, setPosition] = React.useState(() => readPosition())
      const [dragging, setDragging] = React.useState(false)
      const [panelStyle, setPanelStyle] = React.useState(null)
      const buttonRef = React.useRef(null)
      const panelRef = React.useRef(null)
      const dragRef = React.useRef(null)
      const suppressClickRef = React.useRef(false)

      React.useEffect(() => {
        if (!open) return undefined
        const id = setInterval(() => setNow(Date.now()), 30_000)
        return () => clearInterval(id)
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onPointer = (event) => {
          const panel = panelRef.current
          if (panel !== null && panel.contains(event.target)) return
          if (buttonRef.current !== null && buttonRef.current.contains(event.target)) return
          setOpen(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('pointerdown', onPointer, true)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('pointerdown', onPointer, true)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      // Keep a dragged button inside the window when the viewport changes.
      React.useEffect(() => {
        const clamp = () => {
          setPosition((current) => {
            if (current === null) return current
            const button = buttonRef.current
            const width = button === null ? 120 : button.offsetWidth
            const height = button === null ? 32 : button.offsetHeight
            const next = {
              left: clampValue(current.left, 4, window.innerWidth - width - 4),
              top: clampValue(current.top, 4, window.innerHeight - height - 4),
            }
            if (next.left === current.left && next.top === current.top) return current
            writePosition(next)
            return next
          })
        }
        clamp()
        window.addEventListener('resize', clamp)
        return () => window.removeEventListener('resize', clamp)
      }, [])

      // Place the jump list next to wherever the button currently sits.
      React.useLayoutEffect(() => {
        if (!open) {
          setPanelStyle(null)
          return undefined
        }
        const place = () => {
          const button = buttonRef.current
          if (button === null) return
          const rect = button.getBoundingClientRect()
          const width = Math.min(360, window.innerWidth - 16)
          const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8))
          const spaceAbove = rect.top - 8
          const spaceBelow = window.innerHeight - rect.bottom - 8
          const placeAbove = spaceAbove >= 220 || spaceAbove >= spaceBelow
          const next = {
            position: 'fixed',
            left,
            width,
            maxWidth: `calc(100vw - ${FLOAT.edge * 2}px)`,
            maxHeight: 'min(66vh, 520px)',
            overflow: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            padding: 10,
            borderRadius: 14,
            border: `1px solid ${TOKEN.borderStrong}`,
            background: TOKEN.card,
            boxShadow: '0 20px 56px rgba(0,0,0,.24)',
            pointerEvents: 'auto',
            zIndex: FLOAT.panelZ,
          }
          if (placeAbove) next.bottom = window.innerHeight - rect.top + 8
          else next.top = rect.bottom + 8
          setPanelStyle((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
        }
        place()
        window.addEventListener('resize', place)
        return () => window.removeEventListener('resize', place)
      }, [open, position])

      /**
       * Finish one pointer drag; persist only when the button actually moved.
       * @param {object} event - pointerup or pointercancel event.
       * @returns {void}
       */
      const endDrag = (event) => {
        const drag = dragRef.current
        if (drag === null || drag.pointerId !== event.pointerId) return
        dragRef.current = null
        setDragging(false)
        try {
          event.currentTarget.releasePointerCapture(event.pointerId)
        } catch (error) {
          /* Capture may already be gone. */
        }
        if (!drag.moved) return
        const width = event.currentTarget.offsetWidth
        const height = event.currentTarget.offsetHeight
        const next = {
          left: clampValue(drag.startLeft + (event.clientX - drag.startX), 4, window.innerWidth - width - 4),
          top: clampValue(drag.startTop + (event.clientY - drag.startY), 4, window.innerHeight - height - 4),
        }
        setPosition(next)
        writePosition(next)
        // The click that follows a drag must not toggle the list.
        window.setTimeout(() => { suppressClickRef.current = false }, 0)
      }

      /**
       * Hide one Session until it next runs or finishes.
       * @param {string} id - Session identity.
       * @returns {void}
       */
      const dismiss = (id) => {
        const next = new Set(dismissed)
        next.add(id)
        setDismissed(next)
        writeDismissed(next)
      }

      /**
       * Bring every hidden Session back and rewrite the store.
       * @returns {void}
       */
      const restore = () => {
        setDismissed(new Set())
        writeDismissed(new Set())
      }

      const visible = index.sessions.filter((entry) => !dismissed.has(entry.id))
      const hiddenCount = index.sessions.length - visible.length
      if (visible.length === 0 && !open) return null

      // The button counts what is on screen: a dismissed row is not "new".
      const entries = visible.slice(0, LIST_LIMIT)
      const finished = visible.filter((entry) => entry.finished && !entry.running).length
      const running = visible.filter((entry) => entry.running).length
      const description = t('button.aria', { running, finished })

      /**
       * One count in the button: a dot, the number, and its word. The running
       * count is blue, the newly finished count green, so the two never have to
       * be told apart by reading.
       * @param {{ tone: string, count: number, word: string, mark: object, first: boolean }} props - one segment.
       * @returns {object} the segment.
       */
      const segment = ({ tone, count, word, mark, first }) => h('span', {
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 5, flex: 'none',
          paddingLeft: first ? 0 : 8,
          marginLeft: first ? 0 : 2,
          borderLeft: first ? 'none' : `1px solid ${TOKEN.borderStrong}`,
        },
      },
      mark,
      h('span', {
        style: {
          color: tone, fontWeight: 700, fontSize: 12,
          fontVariantNumeric: 'tabular-nums', letterSpacing: '-.01em',
        },
      }, String(count)),
      h('span', { style: { color: TOKEN.labelSecondary, fontWeight: 500, fontSize: 11 } }, word),
      )

      const segments = []
      if (running > 0) {
        segments.push(segment({
          tone: TOKEN.brand,
          count: running,
          word: t('button.word.running'),
          mark: h(StateMark, { running: true, finished: false, t }),
          first: segments.length === 0,
        }))
      }
      if (finished > 0) {
        segments.push(segment({
          tone: TOKEN.success,
          count: finished,
          word: t('button.word.finished'),
          mark: h(StateMark, { running: false, finished: true, t }),
          first: segments.length === 0,
        }))
      }
      const lit = running > 0 || finished > 0

      const button = h('button', {
        ref: buttonRef,
        type: 'button',
        'data-session-activity-button': '',
        'aria-haspopup': 'dialog',
        'aria-expanded': open,
        'aria-label': description,
        title: `${description} · ${t('button.drag')}`,
        onClick: () => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false
            return
          }
          setOpen((value) => !value)
        },
        onPointerDown: (event) => {
          if (event.pointerType === 'mouse' && event.button !== 0) return
          const button = event.currentTarget
          const rect = button.getBoundingClientRect()
          dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startLeft: rect.left,
            startTop: rect.top,
            moved: false,
          }
          try {
            button.setPointerCapture(event.pointerId)
          } catch (error) {
            /* Group a missing capture under the click handler. */
          }
        },
        onPointerMove: (event) => {
          const drag = dragRef.current
          if (drag === null || drag.pointerId !== event.pointerId) return
          const dx = event.clientX - drag.startX
          const dy = event.clientY - drag.startY
          if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return
          if (!drag.moved) {
            drag.moved = true
            setDragging(true)
            suppressClickRef.current = true
            setOpen(false)
          }
          const button = event.currentTarget
          setPosition({
            left: clampValue(drag.startLeft + dx, 4, window.innerWidth - button.offsetWidth - 4),
            top: clampValue(drag.startTop + dy, 4, window.innerHeight - button.offsetHeight - 4),
          })
        },
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        style: {
          position: 'fixed',
          ...(position === null ? { right: FLOAT.edge, bottom: FLOAT.edge } : { left: position.left, top: position.top }),
          zIndex: FLOAT.buttonZ,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          height: 32,
          padding: '0 12px 0 11px',
          borderRadius: 999,
          border: `1px solid ${open ? TOKEN.brand : TOKEN.borderStrong}`,
          // A barely-there tint keeps the pill on the page instead of floating as
          // a grey box, and it carries both accents without turning into a blob.
          background: lit
            ? `linear-gradient(180deg, color-mix(in srgb, ${TOKEN.card} 92%, ${TOKEN.brand} 8%) 0%, ${TOKEN.card} 100%)`
            : TOKEN.card,
          fontSize: 11.5,
          fontWeight: 600,
          lineHeight: '14px',
          whiteSpace: 'nowrap',
          cursor: dragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          userSelect: 'none',
          fontVariantNumeric: 'tabular-nums',
          boxShadow: open
            ? `0 8px 26px rgba(0,0,0,.18), 0 0 0 3px color-mix(in srgb, ${TOKEN.brand} 14%, transparent)`
            : '0 6px 20px rgba(0,0,0,.14)',
          pointerEvents: 'auto',
          fontFamily: 'inherit',
          transition: dragging ? 'none' : 'box-shadow .16s ease, border-color .16s ease',
        },
      },
      h(FlagGlyph, { size: 13, color: TOKEN.labelTertiary }),
      segments,
      )

      if (!open || panelStyle === null) return button

      const panel = h('div', {
        ref: panelRef,
        role: 'dialog',
        'aria-label': t('list.title'),
        'data-session-activity-panel': '',
        style: panelStyle,
      },
      h('div', {
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '2px 6px 8px', color: TOKEN.labelSecondary,
          fontSize: 12, fontWeight: 600,
        },
      },
      h('span', null, t('list.title', { count: entries.length })),
      h('button', {
        type: 'button',
        'aria-label': t('list.close'),
        onClick: () => setOpen(false),
        style: {
          border: 'none', background: 'transparent', color: TOKEN.labelTertiary,
          cursor: 'pointer', fontSize: 13, lineHeight: '16px', padding: 2,
        },
      }, '\u2715'),
      ),
      entries.length === 0
        ? h('div', {
          style: { padding: '12px 8px', color: TOKEN.labelTertiary, fontSize: 11.5, lineHeight: '17px' },
        }, t('list.empty'))
        : entries.map((entry) => h('div', {
          key: entry.id,
          'data-session-activity-row': entry.id,
          style: {
            position: 'relative', display: 'flex', alignItems: 'center',
            borderRadius: 9, minHeight: 44,
          },
        },
        h('button', {
          type: 'button',
          'data-session-activity-entry': entry.id,
          onClick: () => {
            setOpen(false)
            openSession(entry.id, entry.workspaceKey)
          },
          style: {
            display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0,
            padding: '7px 32px 7px 9px', border: 'none', borderRadius: 9, background: 'transparent',
            color: TOKEN.labelPrimary, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
          },
          onMouseEnter: (event) => { event.currentTarget.style.background = TOKEN.hover },
          onMouseLeave: (event) => { event.currentTarget.style.background = 'transparent' },
        },
        h(StateMark, { running: entry.running, finished: entry.finished, t }),
        h('span', {
          style: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 },
        },
        h('span', {
          style: {
            fontSize: 13, lineHeight: '18px', fontWeight: 500,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          },
        }, entry.title),
        // One meta line where the Workspace owns the color and weight: it is the
        // only part a user scans to tell two same-titled Sessions apart.
        h('span', {
          style: {
            display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
            fontSize: 11, lineHeight: '15px',
          },
        },
        entry.workspace === undefined
          ? h('span', { style: { color: TOKEN.labelTertiary, fontStyle: 'italic' } }, t('list.noWorkspace'))
          : h('span', {
            style: {
              flex: '0 1 auto', minWidth: 0, maxWidth: '60%',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              color: TOKEN.brand, fontWeight: 600,
            },
          }, entry.workspace),
        h('span', { style: { flex: 'none', color: TOKEN.labelTertiary, opacity: 0.6 } }, '·'),
        h('span', {
          style: {
            flex: 'none',
            color: entry.running ? TOKEN.brand : entry.finished ? TOKEN.success : TOKEN.labelTertiary,
            fontWeight: entry.running || entry.finished ? 600 : 400,
          },
        }, entry.running ? t('list.running') : entry.finished ? t('list.finished') : t('list.idle')),
        h('span', { style: { flex: 'none', color: TOKEN.labelTertiary, opacity: 0.6 } }, '·'),
        h('span', {
          style: {
            flex: '0 1 auto', minWidth: 0, color: TOKEN.labelTertiary,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          },
        }, relativeTime(entry.updatedAt, t, now)),
        ),
        ),
        ),
        h('button', {
          type: 'button',
          'data-session-activity-dismiss': entry.id,
          'aria-label': t('list.dismiss', { title: entry.title }),
          title: t('list.dismiss', { title: entry.title }),
          onClick: (event) => {
            event.stopPropagation()
            dismiss(entry.id)
          },
          style: {
            position: 'absolute', top: '50%', right: 8, transform: 'translateY(-50%)',
            width: 22, height: 22, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            border: 'none', borderRadius: 6, background: 'transparent',
            color: TOKEN.labelTertiary, cursor: 'pointer', fontSize: 13, lineHeight: '13px',
            opacity: 0.8, fontFamily: 'inherit',
          },
          onMouseEnter: (event) => { event.currentTarget.style.background = TOKEN.hover },
          onMouseLeave: (event) => { event.currentTarget.style.background = 'transparent' },
        }, '\u2715'),
        )),
      hiddenCount > 0
        ? h('button', {
          type: 'button',
          onClick: restore,
          style: {
            marginTop: 6, padding: '7px 9px', border: 'none', borderRadius: 8,
            background: 'transparent', color: TOKEN.labelTertiary, cursor: 'pointer',
            fontSize: 11, lineHeight: '15px', textAlign: 'left', fontFamily: 'inherit',
          },
        }, t('list.restore', { count: hiddenCount }))
        : null,
      )

      return h(React.Fragment, null, button, panel)
    }

    /**
     * Unfold the Workspace holding one Session and scroll that Session's row into
     * view. The sidebar renders a collapsed group as a header row with no child
     * rows, so the missing row is the signal to click the header open; the click
     * runs the shipped handler, which persists the expansion the same way a click
     * by hand does.
     * @param {string} sessionId - target Session.
     * @returns {void}
     */
    function revealRow(sessionId, workspaceKey) {
      if (typeof document === 'undefined') return
      const rowSelector = `[data-row-key="session:${sessionId}"]`
      const folderSelector = workspaceKey === undefined || workspaceKey === ''
        ? null
        : `[data-row-key="workspace:${workspaceKey}"]`
      /**
       * Expand the owning header while the row is absent, then scroll to it.
       * @param {number} attempt - remaining attempts, one frame apart.
       * @param {boolean} clicked - whether this call already opened the group.
       * @returns {void}
       */
      const step = (attempt, clicked) => {
        const row = document.querySelector(rowSelector)
        if (row instanceof HTMLElement) {
          row.scrollIntoView({ block: 'nearest' })
          return
        }
        if (attempt <= 0 || clicked) return
        // A folded group renders its header but none of its rows, so an absent
        // row next to a collapsed header means the header has to be opened.
        const folder = folderSelector === null ? null : document.querySelector(folderSelector)
        if (!(folder instanceof HTMLElement)) return
        const expanded = folder.getAttribute('aria-expanded')
        if (expanded === 'false' || expanded === null) {
          folder.click()
          requestAnimationFrame(() => step(attempt - 1, true))
        }
      }
      requestAnimationFrame(() => step(6, false))
    }

    /** Keep one decoration failure from blanking the composer dock. */
    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }

      static getDerivedStateFromError() {
        return { failed: true }
      }

      componentDidCatch(error) {
        console.error('session-activity-hub: decoration failed', error)
      }

      render() {
        return this.state.failed ? null : this.props.children
      }
    }

    /**
     * Wrap one seat component in the guard.
     * @param {Function} Component - seat component.
     * @returns {Function} the guarded component.
     */
    function guarded(Component) {
      return function Guarded(props) {
        return h(Boundary, null, h(Component, props))
      }
    }

    /**
     * The registered seat: publishes the shared index for the group badges and
     * renders the recent-activity button.
     * @param {object} props - standard Session hooks, copy, and the publish hook.
     * @returns {object | null} the button.
     */
    function ActivitySeat({ useSessions, useSessionStatus, useWorkspaces, t, publish, openSession }) {
      const list = useSessions((state) => state)
      const statuses = useSessionStatus((state) => state)
      const workspaces = useWorkspaces((state) => state.items)
      const archived = useWorkspaces((state) => state.archivedSessionIds)
      // The badge half counts every working Session; the list applies this
      // browser's dismissals separately, so one rule never hides the sidebar.
      const index = React.useMemo(
        () => buildIndex(list, statuses, workspaces, undefined, new Set(archived ?? [])),
        [list, statuses, workspaces, archived],
      )
      React.useEffect(() => { publish(index) }, [index, publish])
      return h(RecentButton, { index, t, openSession })
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        for (const [locale, dict] of Object.entries(DICT)) ctx.effect(() => ctx.locale.register(NS, locale, dict))
        const t = ctx.locale.bind(NS)
        let latest = EMPTY_INDEX
        ensureSpinStyle()
        ctx.effect(() => () => {
          if (typeof document === 'undefined') return
          const style = document.getElementById(SPIN_STYLE_ID)
          if (style !== null) style.remove()
        }, 'session-activity-hub: spinner keyframes')
        const decorations = createWorkspaceDecorations(() => latest, t)
        ctx.effect(() => () => decorations.dispose(), 'session-activity-hub: group badges')
        ctx.effect(() => {
          if (typeof document === 'undefined') return undefined
          const start = () => { decorations.start() }
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', start, { once: true })
            return () => document.removeEventListener('DOMContentLoaded', start)
          }
          start()
          return undefined
        }, 'session-activity-hub: badge observer')
        /**
         * Open one Session through the page's own Workspace navigation, so the
         * jump behaves exactly like clicking the Session's sidebar row.
         * @param {string} sessionId - target Session.
         * @returns {void}
         */
        /**
         * Reveal one Session in the sidebar: select it, unfold its Workspace
         * group if it is collapsed, and scroll its row into view.
         *
         * `openSession` already selects and connects the Session; the shipped
         * browser's own reveal step (search navigation) additionally expands the
         * owning group and scrolls the row, but that path is not reachable from
         * a plugin. Both remaining steps are done here against the row elements
         * the list already renders, so the result matches picking the row by hand.
         * @param {string} sessionId - target Session.
         * @param {string | undefined} workspaceKey - the Session's Workspace, when it has one.
         * @returns {void}
         */
        const openSession = (sessionId, workspaceKey) => {
          const uiWorkspace = ctx.get('uiWorkspace')
          if (uiWorkspace !== undefined && uiWorkspace !== null && typeof uiWorkspace.openSession === 'function') {
            uiWorkspace.openSession(sessionId)
          } else if (typeof document !== 'undefined') {
            const row = document.querySelector(`[data-row-key="session:${sessionId}"]`)
            if (row instanceof HTMLElement) row.click()
          }
          revealRow(sessionId, workspaceKey)
        }

        // The frame's overlay layer is frame-wide, click-through, and exists
        // without a Session, so this control never lives or dies with a composer.
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'session-activity-hub.recent',
          order: 400,
          locale: NS,
          inject: () => ({
            t,
            openSession,
            publish: (index) => {
              latest = index
              decorations.sync()
            },
          }),
        }, guarded(ActivitySeat)))
      },
    }
  },
})