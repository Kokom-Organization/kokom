# Kokom interface

The frontend keeps its existing React Router routes, TypeScript API adapters, authentication and M1/M2/M3 ownership. Production mode uses the real services. Demo fixtures are used only by the existing development mode and isolated browser tests.

## Shared layout and theme

- `workspace/sections.ts` maps routes to their feature and contextual group navigation.
- `workspace/Workspace.tsx` supplies the navigation rail, conversation list and main pane. `SectionSidebar.tsx` supplies the other sections' group navigation and account links.
- `workspace/workspace.css` owns product colours, shared surfaces, input states and responsive layout. Feature styles retain their structural rules. Obsolete pastel expense/card rules were removed from `theme.css`.
- `workspace/components.tsx` provides search, filters, page headings, empty states and dismissible success feedback. `ThemeButton.tsx` keeps the appearance selector and footer control synchronised; the HTML bootstrap restores the theme before rendering.

Desktop uses a rail, contextual list and main pane. At tablet widths, the conversation list and detail view become separate screens. Phones use a labelled bottom navigation bar and a pinned message composer. Existing per-group actions, administrative pages, location controls, invitations and reports remain available.

Inputs use shared text, background, placeholder, caret, selection, autofill, focus and disabled tokens in both themes, including modal and signed-out forms. Fields keep their original labels, validation and handlers.

## Feature improvements

- Chats retain unread/favourite filters, search, drafts, attachments, voice, encrypted chat and private conversations. Right-click a row on desktop, or hold it for 550 ms on touch screens, to pin/unpin, add/remove favourites, delete the local chat, or leave a group. The bin filter and persistent row action icons are removed.
- Calls show recent history across loaded groups, voice/video filters and durations when start/end timestamps exist. Per-group calling and attendance remain available.
- Groups use searchable rows and direct access to members and settings; invitations remain the existing way to join groups.
- Media links to photos, voice history and earlier albums. Encrypted conversations filter photos, videos, documents and audio on the device after decryption; protected files are not indexed as plaintext.
- Expenses retain all split modes, revisions, balances, repayment suggestions and settlement retries in consistently themed, compact panels.
- Events use searchable chronological lists, date markers, existing RSVP/edit/cancel/call controls and downloadable calendar files.
- Settings follows the supplied tabbed design: Chat, Appearance, Notifications, Privacy and Account. Chat provides a live preview, seven bubble colours, wallpaper presets, an optional HTTPS photo URL, Apply and Reset. Preferences are saved per account on this device and apply to standard and encrypted chats. Privacy can hide conversation-list message previews, and Notifications controls incoming-call alerts and the existing encrypted-message push setup. Account contains only email, editable name and optional phone, save and logout. Technical role/status badges, date of birth, scope, raw effective rules and the generic report form are removed. Administrative rules and reports remain in the admin section.

Cross-group overviews show recent items from loaded groups. Open a group for full paginated history. The call DTO does not identify the initiator, so incoming/outgoing history labels cannot be derived reliably. No new backend fields were fabricated for the redesign.

Pins, favourites and chat deletion are saved per account on this device. Deleting a chat requires confirmation, hides its earlier messages locally and removes the row until a new message arrives; shared records and group membership remain intact. Leaving a group uses the existing API and its permission checks. Owners are directed to member management to transfer ownership first. Touch movement and scrolling cancel a pending long press; keyboard users can use Shift+F10, arrows and Escape.

## Verification

`pnpm --filter @kokom/web test` covers adapters, sessions, rules, retries, route classification and calendar escaping/folding. `pnpm --filter @kokom/web test:workspace` covers desktop/mobile workflows plus route, input/placeholder contrast and overflow audits at 390, 820 and 1440 pixels in both themes, including administrative and signed-out forms. Visual previews are written under ignored `.local/redesign`.

`pnpm --filter @kokom/web test:e2e` exercises real services separately. It does not run demo-only redesign tests. The local production app is at `http://localhost:5173`; use `scripts/start-local.ps1 -Build` after source changes. See [the setup guide](REFERENCE-BUILD.md) for the Android APK and USB forwarding.
