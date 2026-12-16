# Amazon Wishlist Tool

A Chrome extension (Manifest V3) for Amazon.com.tr wish lists: **bulk move**, **JSON backup**, **move log** and **undo**, plus list summaries, an "All my lists" view, local price history and list tags. No build step, no dependencies. The UI is in Turkish.

[Türkçe README](README.md)

> **Disclaimer:** This extension is not affiliated with or endorsed by Amazon. It clicks Amazon's own UI automatically and reads your lists in the background; this may conflict with Amazon's terms of use. Use it at your own risk. If Amazon changes its page structure, the extension may break.

## Safety principles
- **It never deletes anything.** It does not touch the "Remove" button and does not delete lists. It only clicks Amazon's own "Move" UI.
- With local backup enabled, data goes only to `native/wlt_host.py` on your own machine, which writes only to `~/Library/Application Support/wishlist-tools/yedek/` (no network).
- It does not read or store passwords, tokens or cookies, and sends no data to any external server. The log and settings live in `chrome.storage.local`.
- The UI runs only on `https://www.amazon.com.tr/hz/wishlist/*`. On other Amazon.com.tr pages only a silent, read-only list/price refresh runs. Permissions: `storage`, `activeTab`, `nativeMessaging` (for local backup).
- It waits a random 800–1500 ms between moves.

## Install
1. `git clone https://github.com/dogukannparlak/amazon-wishlist-tool.git`
2. Open `chrome://extensions` and turn on **Developer mode**.
3. **Load unpacked** → select the `amazon-wishlist-tool` folder.
4. Open a wish list on Amazon.com.tr (`https://www.amazon.com.tr/hz/wishlist/ls`). Checkboxes should appear next to the items.

After updating the code, press the extension's ↻ (reload) button in `chrome://extensions` and refresh the Amazon tab.

## Features
- **Bulk move:** open the **⋯** menu next to the list title → **Toplu düzenle** (bulk edit). Select all, search and select matches, pick a target list and press **Taşı →** (Move). **Dry-run** shows what would happen without moving anything. Interrupted jobs can be resumed or retried.
- **Undo:** the result panel and the popup's log can move successfully moved items back to the source list. Undo is logged too.
- **List summaries:** under each list in the sidebar, the last-added date and item count; ▸ opens a scrollable preview of the whole list. Lists older than 30 minutes are refreshed quietly in the background (low priority, 2–4 s between requests, one tab at a time).
- **All my lists:** an extra tab next to Amazon's list tabs showing every list as a card with cover images, search and sorting.
- **Price history (local only):** prices seen while reading lists are stored once a day. Items whose price changed get a badge (`⬇ 18% · lowest …`) with a small chart and min / average / max over 7 / 12 / 30 / 90 days or all time.
- **List tags:** optional emoji and/or colour per list, shown in the sidebar, target picker and cards.
- **Settings and data:** popup → **⚙️ Ayarlar ve veri** to toggle features and export / import the extension's local data (import merges, never deletes).
- **JSON backup:** **Tüm listeleri yedekle** reads every list to the end and downloads `wishlist-backup-YYYY-MM-DD-HHmm.json` (`schemaVersion: 1`).

## Local backup (optional, macOS)
The settings page shows the install command with your extension ID:
```bash
./native/install.sh <extension-id>
```
From then on `yedek/veri-son.json` and daily snapshots (last 30 days) are written automatically, and events are logged in readable form in `yedek/log.txt`. Because macOS blocks processes started by Chrome from accessing `~/Documents`, the writer and data live under `~/Library/Application Support/wishlist-tools/`; the `yedek` link in the repo points there. Writer errors: `~/Library/Logs/wishlist-tools-host.log`. Uninstall: `./native/install.sh --kaldir`.

## If Amazon changes its UI
1. Turn on debug mode and check `[WLT]` errors in the console.
2. Update `selectors.js` (the current structure is described in `docs/amazon-dom.md`).
3. Move-success signals are in `content/mover.js` → `WLT.mover.SUCCESS_CHECK`.

Version history: [CHANGELOG.md](CHANGELOG.md)

## License
[MIT](LICENSE)
