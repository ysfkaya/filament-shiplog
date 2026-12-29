# Changelog

All notable changes to `filament-shiplog` are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## v1.0.0 - 2026-12-29

### Added

- Unread tracking: the floating button counts the releases shipped since the reader's last visit (capped at `9+`), and the timeline marks them as **New**, on the frontend and on the panel page alike.
- `window.ShipLog.unread()` and a `shiplog:unread` event, for custom triggers.
- Translatable `New`, `Yanked` and `Close` labels, with Turkish included.

### Changed

- The unread indicator follows releases instead of edits. A deploy, a reworded note or a release hidden from the current environment no longer lights it up.
- The markdown driver signs the changelog by its contents rather than its modification time.
- The database driver's signature also counts visible releases, so a scheduled release going live or a deleted release is picked up.

### Fixed

- "Yanked" and the close button label were hard coded in English.
- Reopening the timeline while a page was still loading could duplicate releases.
- The readme no longer documents a config file that does not exist.

### Upgrading

Run `php artisan filament:assets`, and publish the views again if you had published them. Every reader sees the indicator once after the upgrade. See [Upgrading from 0.x](https://github.com/ysfkaya/filament-shiplog#upgrading-from-0x).

**Full Changelog**: https://github.com/ysfkaya/filament-shiplog/compare/v0.2.0...v1.0.0

## v0.2.0 - 2026-09-23

### Added

- `theme="class"` on `<ship-log>`: follows only the `dark` class on `<html>`, for frontends that resolve the system preference into it themselves.

### Fixed

- The Filament changelog page no longer renders light text on a light page when the operating system prefers dark mode (#1).
- `<x-shiplog>` now forwards its attributes, so the documented `theme` override works.

**Full Changelog**: https://github.com/ysfkaya/filament-shiplog/compare/v0.1.1...v0.2.0

## v0.1.1 - 2026-08-26

### Added

- Laravel Boost guidelines, shipped with the package.

**Full Changelog**: https://github.com/ysfkaya/filament-shiplog/compare/v0.1.0...v0.1.1

## v0.1.0 - 2026-08-26

### Added

- Markdown and database changelog drivers behind a `ChangelogRepository` contract.
- `<ship-log>` custom element rendering the timeline in a shadow root, with a floating button and a right hand sheet.
- Filament page and release resource, both behind the `shiplog.view` and `shiplog.manage` gates.
- Per release environment targeting, via `<!-- shiplog: environments: staging -->` or the resource form.
- Markdown extensions for GitHub style callouts, `^[tooltips](hint)` and lazily loaded images.
- Cursor paginated feed with infinite scroll, and `content-visibility` on release cards.
- Inertia support: injection skips `X-Inertia` visit responses.

> [!NOTE]
> A richly formatted sample changelog, useful for previewing every renderer
> feature, ships at `stubs/CHANGELOG.example.md`.
