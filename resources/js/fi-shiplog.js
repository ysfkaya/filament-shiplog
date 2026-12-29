import styles from '../css/fi-shiplog.css'

const ICON = {
    megaphone: 'M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 1 1 0-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 0 1-1.44-4.282m3.102.069a18.03 18.03 0 0 1-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 0 1 8.835 2.535M10.34 6.66a23.847 23.847 0 0 0 8.835-2.535m0 0A23.74 23.74 0 0 0 18.795 3m.38 1.125a23.91 23.91 0 0 1 1.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 0 0 1.014-5.395m0-3.46c.495.413.811 1.035.811 1.73s-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 0 1 0 3.46',
    close: 'M6 18 18 6M6 6l12 12',
}

const SEEN_LIMIT = 500

const svg = (path, className) =>
    `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="${path}"/></svg>`

const escape = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character])

const key = (release) => String(release.id)

/**
 * The releases a reader has not seen yet. Only those above the last release
 * they do know count, so older pages that never reached this browser are not
 * mistaken for news.
 */
const unseen = (releases, seen) => {
    const known = new Set(seen)
    const ids = releases.map(key)
    const last = ids.map((id) => known.has(id)).lastIndexOf(true)

    return (last === -1 ? ids : ids.slice(0, last)).filter((id) => ! known.has(id))
}

/**
 * A self contained changelog timeline.
 *
 * Everything lives in a shadow root, so the host application can be Blade,
 * React, Vue or Svelte and neither side can reach into the other's styles.
 */
class ShipLogElement extends HTMLElement {
    static observedAttributes = ['position', 'label', 'signature']

    #shadow
    #open = false
    #state = 'idle'
    #releases = []
    #cursor = 0
    #sentinel = null
    #pager = null
    #returnFocus = null
    #themeObserver = null
    #media = null
    #badge = null
    #announced = null
    #fresh = new Set()
    #firstPage = null
    #checked = Promise.resolve()

    connectedCallback() {
        document.addEventListener('keydown', this.#onKeydown)

        if (this.#shadow) {
            return
        }

        this.#shadow = this.attachShadow({ mode: 'open' })
        this.#shadow.innerHTML = this.#template()

        this.#bind()
        this.#watchTheme()
        this.#paintFab()
        this.#watchUnread()

        if (this.mode === 'inline') {
            this.#load()
        }
    }

    disconnectedCallback() {
        this.#pager?.disconnect()
        this.#themeObserver?.disconnect()
        this.#media?.removeEventListener('change', this.#syncTheme)
        document.removeEventListener('keydown', this.#onKeydown)
        this.#unlockScroll()
    }

    attributeChangedCallback(name) {
        if (! this.#shadow) {
            return
        }

        if (name === 'signature') {
            this.#watchUnread()

            return
        }

        this.#paintFab()
    }

    get mode() {
        return this.getAttribute('mode') === 'inline' ? 'inline' : 'fab'
    }

    get src() {
        return this.getAttribute('src') || ''
    }

    get isOpen() {
        return this.#open
    }

    get hasUnread() {
        return this.#badge !== null
    }

    /**
     * How many releases shipped since the reader last looked. A first visit
     * reports zero: everything is unread then, so only `hasUnread` is true.
     */
    get unread() {
        return typeof this.#badge === 'number' ? this.#badge : 0
    }

    open() {
        if (this.#open || this.mode === 'inline') {
            return
        }

        this.#open = true
        this.#returnFocus = document.activeElement
        this.#overlay.setAttribute('data-open', '')
        this.#overlay.removeAttribute('aria-hidden')
        this.#lockScroll()
        this.#markSeen()
        this.#load()

        requestAnimationFrame(() => this.#shadow.querySelector('.sl-close')?.focus())
        this.dispatchEvent(new CustomEvent('shiplog:open', { bubbles: true, composed: true }))
    }

    close() {
        if (! this.#open) {
            return
        }

        this.#open = false
        this.#overlay.removeAttribute('data-open')
        this.#overlay.setAttribute('aria-hidden', 'true')
        this.#unlockScroll()

        if (this.#returnFocus instanceof HTMLElement) {
            this.#returnFocus.focus()
        }

        this.dispatchEvent(new CustomEvent('shiplog:close', { bubbles: true, composed: true }))
    }

    toggle() {
        this.#open ? this.close() : this.open()
    }

    /**
     * Forces the next open to fetch again, for apps that publish releases
     * without a full page reload.
     */
    refresh() {
        this.#state = 'idle'
        this.#cursor = 0
        this.#releases = []
        this.#firstPage = null

        return this.#load()
    }

    get #overlay() {
        return this.#shadow.querySelector('.sl-overlay')
    }

    get #scroll() {
        return this.#shadow.querySelector('.sl-scroll')
    }

    get #visible() {
        return this.#open || this.mode === 'inline'
    }

    #text(name, fallback) {
        return this.getAttribute(`${name}-text`) || fallback
    }

    #template() {
        const label = this.getAttribute('label') || 'What’s new'
        const title = this.getAttribute('heading') || label
        const subtitle = this.getAttribute('subheading') || ''

        return `<style>${styles}</style>
            ${this.mode === 'inline' ? '' : `
                <button class="sl-fab" type="button" part="fab" aria-haspopup="dialog">
                    ${svg(ICON.megaphone, 'sl-fab__icon')}
                    <span class="sl-fab__label">${escape(label)}</span>
                </button>`}
            <div class="sl-overlay" role="dialog" aria-modal="true" aria-label="${escape(title)}" aria-hidden="true">
                <div class="sl-backdrop"></div>
                <div class="sl-panel" part="panel">
                    <span class="sl-grip"></span>
                    <header class="sl-header">
                        <div class="sl-brand">
                            <strong>${escape(title)}</strong>
                            ${subtitle ? `<span>${escape(subtitle)}</span>` : ''}
                        </div>
                        <button class="sl-close" type="button" aria-label="${escape(this.#text('close', 'Close'))}">${svg(ICON.close, '')}</button>
                        <div class="sl-progress"><i></i></div>
                    </header>
                    <div class="sl-scroll">
                        <div class="sl-content"></div>
                    </div>
                </div>
            </div>`
    }

    #bind() {
        this.#shadow.querySelector('.sl-fab')?.addEventListener('click', () => this.toggle())
        this.#shadow.querySelector('.sl-close')?.addEventListener('click', () => this.close())
        this.#shadow.querySelector('.sl-backdrop')?.addEventListener('click', () => this.close())
        this.#scroll?.addEventListener('scroll', this.#onScroll, { passive: true })
    }

    #onKeydown = (event) => {
        if (event.key === 'Escape' && this.#open) {
            event.stopPropagation()
            this.close()
        }
    }

    #onScroll = () => {
        const element = this.#scroll
        const travelled = element.scrollHeight - element.clientHeight

        this.#shadow.host.style.setProperty(
            '--sl-scrolled',
            `${travelled > 0 ? Math.min(100, (element.scrollTop / travelled) * 100) : 0}%`,
        )
    }

    async #load() {
        if (this.#state !== 'idle' || ! this.src) {
            return
        }

        this.#state = 'loading'
        this.#paint(`<div class="sl-state"><span class="sl-spinner"></span></div>`)

        await this.#checked

        const page = this.#firstPage ?? await this.#fetchPage(0)

        this.#firstPage = null

        if (! page) {
            this.#state = 'idle'
            this.#paint(`<div class="sl-state">${escape(this.#text('error', 'The changelog could not be loaded.'))}</div>`)

            return
        }

        this.#state = 'loaded'
        this.#releases = page.releases
        this.#cursor = page.next
        this.#paintTimeline()
        this.#markSeen()
    }

    async #fetchPage(cursor) {
        const url = new URL(this.src, window.location.href)

        url.searchParams.set('cursor', cursor)

        try {
            const response = await fetch(url, {
                headers: { Accept: 'application/json' },
                credentials: 'same-origin',
            })

            if (! response.ok) {
                throw new Error(`HTTP ${response.status}`)
            }

            const payload = await response.json()

            return {
                releases: Array.isArray(payload.releases) ? payload.releases : [],
                next: payload.next ?? null,
            }
        } catch (error) {
            return null
        }
    }

    /**
     * Appends the next page as the reader approaches the end, so a changelog
     * with hundreds of releases costs the same to open as one with ten.
     */
    async #loadMore() {
        if (this.#cursor === null || this.#state !== 'loaded') {
            return
        }

        this.#state = 'paging'

        const page = await this.#fetchPage(this.#cursor)

        this.#state = 'loaded'

        if (! page) {
            return
        }

        const offset = this.#releases.length

        this.#releases.push(...page.releases)
        this.#cursor = page.next

        this.#shadow.querySelector('.sl-timeline')?.insertAdjacentHTML(
            'beforeend',
            page.releases.map((release, index) => this.#release(release, offset + index)).join(''),
        )

        this.#watchSentinel()
        this.#markSeen()
    }

    #watchSentinel() {
        this.#pager?.disconnect()

        if (this.#cursor === null) {
            this.#shadow.querySelector('.sl-sentinel')?.remove()

            return
        }

        this.#sentinel = this.#shadow.querySelector('.sl-sentinel')

        if (! this.#sentinel) {
            return
        }

        this.#pager = new IntersectionObserver(
            (entries) => entries.some((entry) => entry.isIntersecting) && this.#loadMore(),
            { root: this.#scroll, rootMargin: '600px' },
        )

        this.#pager.observe(this.#sentinel)
    }

    #paint(html) {
        this.#shadow.querySelector('.sl-content').innerHTML = html
    }

    #paintTimeline() {
        if (this.#releases.length === 0) {
            this.#paint(`<div class="sl-state">${escape(this.#text('empty', 'Nothing shipped yet.'))}</div>`)

            return
        }

        this.#paint(
            `<ol class="sl-timeline">${this.#releases.map(this.#release).join('')}</ol>`
            + '<div class="sl-sentinel" aria-hidden="true"><span class="sl-spinner"></span></div>',
        )

        this.#watchSentinel()
    }

    /**
     * Release bodies arrive as HTML that the server already rendered and
     * sanitised; everything else is escaped here.
     */
    #release = (release, index) => {
        const fresh = this.#fresh.has(key(release))

        const badges = (release.changes || [])
            .map((group) => `<span class="sl-badge" style="--accent:${escape(group.accent)}">${escape(group.label)} <b>${escape(group.count)}</b></span>`)
            .join('')

        return `<li class="sl-release" style="--i:${index}"${release.yanked ? ' data-yanked' : ''}${fresh ? ' data-new' : ''}>
            <span class="sl-node"></span>
            <div class="sl-meta">
                <span class="sl-version">${escape(release.version)}</span>
                ${fresh ? `<span class="sl-new">${escape(this.#text('new', 'New'))}</span>` : ''}
                ${release.released_at_label ? `<time class="sl-date" datetime="${escape(release.released_at)}">${escape(release.released_at_label)}</time>` : ''}
                ${release.yanked ? `<span class="sl-yanked">${escape(this.#text('yanked', 'Yanked'))}</span>` : ''}
            </div>
            ${release.title ? `<h3 class="sl-title">${escape(release.title)}</h3>` : ''}
            ${badges ? `<div class="sl-badges">${badges}</div>` : ''}
            <div class="sl-body">${release.body || ''}</div>
        </li>`
    }

    #paintFab() {
        const fab = this.#shadow.querySelector('.sl-fab')

        if (! fab) {
            return
        }

        const label = this.getAttribute('label') || 'What’s new'

        fab.dataset.position = this.getAttribute('position') || 'bottom-right'
        fab.querySelector('.sl-fab__label').textContent = label
        fab.querySelector('.sl-fab__dot, .sl-fab__count')?.remove()
        fab.removeAttribute('aria-label')

        if (this.#badge === null) {
            return
        }

        const count = this.unread

        fab.setAttribute('aria-label', `${label}, ${count ? `${count} ` : ''}${this.#text('new', 'New')}`)
        fab.insertAdjacentHTML('beforeend', count
            ? `<span class="sl-fab__count" aria-hidden="true">${count > 9 ? '9+' : count}</span>`
            : '<span class="sl-fab__dot" aria-hidden="true"></span>')
    }

    #setBadge(badge) {
        this.#badge = badge
        this.#paintFab()

        if (badge === this.#announced) {
            return
        }

        this.#announced = badge
        this.dispatchEvent(new CustomEvent('shiplog:unread', {
            bubbles: true,
            composed: true,
            detail: { unread: this.hasUnread, count: this.unread },
        }))
    }

    #watchUnread() {
        this.#checked = this.#checkUnread().catch(() => {})
    }

    /**
     * The signature only says that something changed. Whether a release is
     * actually new is settled against what this browser has already shown,
     * so a deploy or a reworded note never lights the button up by itself.
     */
    async #checkUnread() {
        const signature = this.getAttribute('signature')
        const seen = signature ? this.#readSeen() : null

        this.#fresh = new Set()

        if (! seen || seen.signature === signature) {
            return this.#setBadge(null)
        }

        if (! seen.ids) {
            return this.#setBadge('dot')
        }

        const fresh = seen.pending?.signature === signature
            ? seen.pending.ids
            : await this.#findUnread(signature, seen)

        if (this.getAttribute('signature') !== signature) {
            return
        }

        if (fresh === null) {
            return this.#setBadge('dot')
        }

        this.#fresh = new Set(fresh)
        this.#setBadge(fresh.length || null)
    }

    /**
     * Asks the feed once per signature, then keeps the answer, so the count
     * survives page loads without another request.
     */
    async #findUnread(signature, seen) {
        const page = this.src ? await this.#fetchPage(0) : null

        if (! page) {
            return null
        }

        this.#firstPage = page

        const fresh = unseen(page.releases, seen.ids)

        this.#writeSeen(fresh.length
            ? { ...seen, pending: { signature, ids: fresh } }
            : { signature, ids: seen.ids })

        return fresh
    }

    /**
     * Records every release that has been on screen, so the next visit can
     * tell new ones apart, and clears the indicator.
     */
    #markSeen() {
        if (! this.#visible || ! ['loaded', 'paging'].includes(this.#state)) {
            return
        }

        const signature = this.getAttribute('signature')
        const seen = signature ? this.#readSeen() : null

        if (seen) {
            const ids = new Set([...this.#releases.map(key), ...(seen.ids ?? [])])

            this.#writeSeen({ signature, ids: [...ids].slice(0, SEEN_LIMIT) })
        }

        this.#setBadge(null)
    }

    #storageKey() {
        return `shiplog:seen:${this.getAttribute('storage-key') || 'default'}`
    }

    /**
     * Before 1.0 the stored value was the bare signature; it is read as a
     * reader whose seen releases are not known yet.
     */
    #readSeen() {
        try {
            const raw = window.localStorage.getItem(this.#storageKey())
            const state = this.#parse(raw) ?? { signature: raw }

            return {
                signature: typeof state.signature === 'string' ? state.signature : null,
                ids: Array.isArray(state.ids) ? state.ids.map(String) : null,
                pending: Array.isArray(state.pending?.ids) ? state.pending : null,
            }
        } catch (error) {
            return null
        }
    }

    #parse(raw) {
        try {
            return raw?.startsWith('{') ? JSON.parse(raw) : null
        } catch (error) {
            return null
        }
    }

    #writeSeen(state) {
        try {
            window.localStorage.setItem(this.#storageKey(), JSON.stringify(state))
        } catch (error) {
            // Private browsing: the indicator simply comes back next time.
        }
    }

    /**
     * `theme="light"` or `theme="dark"` pins the look. `theme="class"` trusts
     * the `dark` class alone, for hosts like Filament that already resolve the
     * system preference into it, so a light page on a dark OS stays light.
     */
    #watchTheme() {
        const theme = this.getAttribute('theme')

        if (theme && theme !== 'class') {
            this.dataset.theme = theme

            return
        }

        if (theme !== 'class') {
            this.#media = window.matchMedia('(prefers-color-scheme: dark)')
            this.#media.addEventListener('change', this.#syncTheme)
        }

        this.#themeObserver = new MutationObserver(this.#syncTheme)
        this.#themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'data-theme'],
        })

        this.#syncTheme()
    }

    /**
     * Follows whatever the host page already decided: a `dark` class, a
     * `data-theme` attribute, or the operating system preference.
     */
    #syncTheme = () => {
        const root = document.documentElement
        const declared = root.getAttribute('data-theme')

        const dark = declared
            ? declared === 'dark'
            : root.classList.contains('dark') || Boolean(this.#media?.matches)

        this.dataset.theme = dark ? 'dark' : 'light'
    }

    #lockScroll() {
        this.dataset.previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
    }

    #unlockScroll() {
        if ('previousOverflow' in this.dataset) {
            document.body.style.overflow = this.dataset.previousOverflow
            delete this.dataset.previousOverflow
        }
    }
}

if (! customElements.get('ship-log')) {
    customElements.define('ship-log', ShipLogElement)
}

/**
 * Lets any framework open the timeline without reaching for the DOM:
 * `window.ShipLog.open()`.
 */
window.ShipLog = {
    element: () => document.querySelector('ship-log'),
    open: () => window.ShipLog.element()?.open(),
    close: () => window.ShipLog.element()?.close(),
    toggle: () => window.ShipLog.element()?.toggle(),
    refresh: () => window.ShipLog.element()?.refresh(),
    unread: () => window.ShipLog.element()?.unread ?? 0,
}
