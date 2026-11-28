# Changelog

All notable changes to this project will be documented in this file.

## [1.4.0] - November 28, 2026

### Added

- Local MCP pairing for a single browser profile via a user-initiated native messaging helper. Settings → AI Integrations · MCP adds **Pair this profile**, **Allow writes** and **Revoke pairing** controls; pairing is read-only by default.
- Grouped organization and folder deletion with one preview, one apply, one verified pre-change backup and a side-panel refresh.
- CLI-side, hash-bound approval tickets for deletion and restore, with single use and a 60-second expiry.
- Backup download verification before mutations; restore refuses incompatible roots, locks, managed bookmarks and unsupported URLs.
- Organization preference elicitation (style, nesting, existing folders) and safe retry after stale-plan conflicts.

Pairs with `@keeporganizedai/mcp` 0.1.0 or newer. This release exposes the MCP integration pending the platform and client checks recorded in the MCP package's release notes.

---

## [1.2.0] - May 10, 2026

### Added

- Export bookmarks as HTML and JSON files
- Import bookmarks with merge/replace modes and preview modal
- Backup/restore with automatic safety backups before organization

### Fixed

- Drag-and-drop reordering for folders and bookmarks

---

## [1.0.1] - April 21, 2026

### Added

- Initial release of KeepOrganizedAI
- AI-powered bookmark categorization using Gemini, Claude, or OpenAI
- 3-step wizard workflow for organizing bookmarks
- Folder locking system:
  - Hard Lock: Protect folders entirely from changes
  - Smart Lock: Preserve folders as category containers
- Automatic backup before any changes
- Global search functionality
- Dark/Light theme support (follows system preference)
- Chrome Extension Manifest V3 implementation
- Comprehensive development tooling:
  - Vite for fast development and building
  - TypeScript with strict mode
  - ESLint (Airbnb config) + Prettier for code quality
  - Vitest + React Testing Library for testing
  - Husky for pre-commit hooks
- Contributing guidelines and issue templates

### Tech Stack

- React 19
- TypeScript
- Vite
- Tailwind CSS
- Zustand (state management)
- Radix UI (accessible components)
- dnd-kit (drag and drop)

---

[1.0.1]: https://github.com/abdelhadidevv/keeporganizedai-extension/releases/tag/v1.0.1
