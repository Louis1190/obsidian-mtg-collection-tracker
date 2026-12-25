# MTG Collection Tracker

An [Obsidian](https://obsidian.md) plugin to keep track of a **physical Magic: The Gathering collection**, plus your
decks and wantlists, with card data and prices from [Scryfall](https://scryfall.com) and a few price sources next to it.

Everything is stored in your own files, on your own devices. There is no account and no server run by this plugin.

## What you can do

- **Home**, a dashboard: what you own, recently added cards, your most valuable cards, how the value of your
  collection moves over time (one point a day, written when prices refresh, kept on your devices), which of your cards
  gained or lost the most over 7 days (*Your movers*), a colour and rarity breakdown, decks that still need cards, backup
  status, and market movers.
- **My Collection**: any number of lists (plus an *Inbox* for cards you have not sorted yet). Each card has a
  finish, a condition, a language, an optional grading (PSA / BGS / CGC / other) and an optional custom price.
  A list can be linked to a set (suggested for lists that already hold one set): *Add cards* from it then starts on
  that set's cards (a card scanned there is proposed in that set's edition first), and the list shows how much of the set it holds (*Set 187/286*;
  any finish or language counts, proxies do not). When you choose a set for a list, *Count the variants too* is ticked: showcase, extended art,
  borderless and the other cards numbered after the base set of a main set count too; unticked, its base set alone (which is also what lists linked
  in one go from the suggestions count). Any other set always counts every card. *Missing cards* shows the others in
  number order (or grouped and sorted by rarity, colour, price…), with what they cost, group by group, marks the ones another list already holds, and sends one or all of them to a
  wantlist.
- **My Decks**: mainboard, sideboard and maybeboard, a Commander slot, a *Stacks* view that fans the cards of each
  group, grouping by type or by function (ramp, removal, draw…), and deck statistics (mana curve, colours, card types).
- **Commander bracket**: a deck in the *Commander* format shows the lowest
  [bracket](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026) its
  mainboard allows, in the list of decks and once open (*Bracket 3+* means 3 or higher). *Deck stats* shows the cards
  behind it: Game Changers and their permanent fast mana, mass land denial, extra turns, and two-card and other combos
  (from [Commander Spellbook](https://commanderspellbook.com)). One extra turn card is fine below bracket 4 unless the
  deck is built to chain them: when it comes with many ways to copy or replay instants and sorceries, the stats say so as
  a question, without raising the minimum. A card list can't show what a deck is built to do, so it
  is a floor, never the final word. You can also set a deck's bracket yourself, from 1 to 5, in its settings: it is
  then shown as you chose it (*Bracket 3*, no plus), and *Deck stats* says when your cards reach more than that. The
  rules are those of December 14, 2026; the bracket system is still in beta.
- **Price trend**: next to the total of every list and deck, on its tile and inside it, how much its cards have risen or
  fallen over 7 days (green, red, or blue when they moved by less than half a percent). It compares the cards it holds now at
  both dates, so adding or removing a card is not counted as a rise or a fall. *Your movers*, on Home, uses the same prices:
  the five cards of your collection that gained the most over those 7 days and the five that lost the most, ranked by the
  amount (all your copies of a card count together), not by the percentage, so a card of a few cents never tops the list.
- **Price alerts**: the bell in a card's window sets a target price (*Alert me at*), on a card you own or on a card of a
  wantlist, and is filled while a target is set. When the price gets there (it rose for your card, it dropped for the
  wanted one) a notice tells you, on each device, and *Home* lists the card for as long as the price stays there. The same
  target tells you again only if the price has first moved back by 10 % from it and then returns. *Show all* in that
  *Price alerts* block lists every alert (reached, still waiting, or set on a card you no longer have), and each of them
  can be removed there.
  Change a card's printing or finish and its alert goes with it, unless another copy keeps the old one or the new one has
  its own alert already. Marking a wanted card as acquired removes its alert once no wantlist asks for it.
  One target for every copy of the same printing and finish. Prices are looked at after each price refresh and when Obsidian starts: with the automatic
  refresh set to *Off*, or while Obsidian is closed, nothing can reach you.
  A list or wantlist can have a target on its total too, in its settings: *worth at least* for a list, *costs at most* for
  a wantlist. That one tells you only after a price refresh in which prices took the total there, so adding or removing
  cards never does. Its line on *Home* is shown on the list's picture, the one of its tile, and so is its notice when it is
  the only target to tell.
- **My Wantlists**: the cards you are looking for, with a *Mark as acquired* action that moves a card into your collection.
- **Card details** for every card: its text, a price history chart, the formats it is legal in, prices from several
  stores, and the other lists and decks that hold a copy.
- **Search** that understands what you type (colours, rarities, types and subtypes such as `t:dragon`, sets, artists,
  `legal:modern`, `border:showcase`, `oracle:"draw a card"`, `#235`…). The *Add cards* window searches all of Scryfall, also by a
  commander's colour identity (`id:ug`: what a blue-green commander may play), and says how many different cards and printings it
  found; each list has the same search over what it holds, except the colour identity.
- **Cards in any language**: search a card by its name in any language Scryfall has ("Blâme de pierre", "闪电击"); the copy is
  added in that language and priced as the English printing. Two optional settings show the name and the picture printed on
  your copy; searching finds both names.
- **Copy, move, merge**: move or copy cards between lists, decks and wantlists, merge lists, merge duplicate cards.
- **Import and export**: CSV and plain-text decklists (Moxfield, Archidekt, MTGO, Arena), export to CSV or text, or to
  the clipboard, one ZIP for several lists at once.
- **Recognise a card from a photo** (beta): in *Add cards*, take or choose a photo of a card and the plugin
  proposes up to three cards to pick from. The photo is read on your device and is never uploaded; nothing is added by itself.
  See [Recognising a card from a photo](#recognising-a-card-from-a-photo-beta).
- **Backups** you can restore, taken automatically into a vault folder, and **sync between devices** (see below).
- **Phones and tablets**: the layout adapts to the width of the pane, with a bottom navigation bar on a phone.

## Installation

Requires **Obsidian 1.8.7 or later**, on desktop, iPhone/iPad or Android.

### From the community plugins

*Settings → Community plugins → Browse*, search for **MTG Collection Tracker**, install, enable.

### By hand

Download `main.js`, `manifest.json` and `styles.css` from the latest
[release](https://github.com/Louis1190/obsidian-mtg-collection-tracker/releases), put the three files in
`<your vault>/.obsidian/plugins/mtg-collection-tracker/`, then enable the plugin in *Settings → Community plugins*.
The files of every release since 1.0.524 carry a GitHub build attestation, which proves they were built from this
repository: `gh attestation verify <file> --repo Louis1190/obsidian-mtg-collection-tracker`.

## Getting started

1. Click the **layers** icon in the ribbon, or run the command **Open MTG collection view**.
2. In *My Collection*, create a list and use **+ Add cards**: search, then add. Or import a CSV / decklist from the `…` menu of a list. To fill new lists from a CSV file, use **+ New list → Import a CSV file…**: type a name first to put every card in one list, or leave it empty to create the lists the file names. It never changes a list you have, and numbers a name you already use, as in “Burn (2)”.
3. Open any card to set its finish, condition, language, grading, and to see its prices.

CSV import reads a header row; it recognises `Quantity`, `Name`, `Set code`, `Collector number`, `Finish`, `Condition`,
`Language`, `Scryfall ID`, the grading columns, `Custom price` and `Date added`, so the plugin's own CSV export can be imported back.
The export names the exact printing of each card (`ScryfallId`), so a row imported back is not searched for, and the day
it was added (`DateAdded`), so it does not come back as added today.
A deck's export also says each card's board, the function you set by hand (the commander is one) and whether you own it
(`Board`, `Function`, `Owned`), and importing the file into a deck keeps them.
A language or a condition can be written as a code (`fr`, `NM`) or as its English name (`French`, `Near Mint`), which is how
other collection apps export them; one the plugin has no entry for is left empty. A custom price that is only
a dash is read as no price. A `List name` column (what other collection apps write) or a `List` column (the plugin's own export) says which list each card goes to when the file is imported from **+ New list**; a card with no list name goes to a list named after its set, and imported from one list's `…` menu everything goes into that list. A `Creation date` or `Date added` column written as `2026-05-27` or `2026-05-27T23:59:57` becomes the date the card was added (not for a card already in the list). Cards that Scryfall cannot resolve are reported, not silently dropped.

**An import adds to what is already there; it never replaces it.** When a row of the file matches a card you already have in that list, wantlist or deck, the file's quantity is added to that card's. To bring a list back in step with a newer export, empty it first (**Clear list** in its `…` menu), then import into it.

## Recognising a card from a photo (beta)

It is on by default on a new install; an install that existed before keeps what it had, which was off. Either way, **Settings → MTG Collection Tracker → Interface → Card recognition (beta)**
turns it on or off, on each device separately. Nothing is loaded or downloaded until you tap the photo button for the first time. It is available on phones and tablets, and on computers where a webcam is found (the setting is not shown otherwise).

While it is on, a photo button appears in *Add cards*. On a phone or tablet it opens the camera; on a computer it opens a small window
with the live webcam image, and *Take photo* grabs one frame. The webcam is on only while that window is open and goes off as
soon as you take the photo or close it. Photograph one card, laid flat on a plain, well-lit surface and filling most of the frame.

The plugin finds the card, compares its artwork with a compact index of about 52,000 artworks and, when that is not enough,
reads the card's name and the set code and number printed at its bottom left. It then shows up to three proposals: you
choose, and nothing is added without you.

While the search of *Add cards* is limited to a set (the `set:` chip that a list linked to a set puts there), the editions
of that set come first among the cards the picture or the name cannot tell apart. When that is what decides, the number
printed on your card is read too, and an edition of the same picture found there goes first. Old cards print no set code,
and the number cannot always be read: check the edition before you add it. Removing the chip turns this off.

- **The photo stays on your device.** It is processed in memory, never uploaded, and the plugin lets go of it as soon as it
  has been read. The plugin never writes it to a file. On a phone or tablet, the camera app may keep its own copy in your
  gallery, like any photo you take; the plugin cannot remove it. What goes to Scryfall is a search for the card it was
  recognised as (an artwork id, or a name, set code and number), never a picture.
- **First use.** The artwork index (about 10.6 MB; ids and numbers, no picture, no name) is downloaded once from
  `louis1190.github.io` into the plugin's folder. The same site can also offer a newer list of card names (English and
  French, about 0.5 MB): when it does, the plugin downloads it with the index, and again only when cards have been added,
  so that the title of a card newer than the plugin can be read. On a device that asks to save data and reports it, neither
  is downloaded: the plugin reads the card's name from the photo instead, with the list it was built with.
- **Size.** The plugin file grows from about 0.65 MB to about 6 MB: the text-reading engine
  ([Tesseract](https://github.com/tesseract-ocr/tesseract)), its English model and a list of card names (English and
  French) are included, so nothing else has to be installed. The engine and the model are the upstream files, unchanged
  (see `THIRD-PARTY-NOTICES.md`), stored in `main.js` compressed and as base64 text (a code scan lists the resulting
  `atob` call) and unpacked in memory the first time you tap the photo button; they are never written to a file.
  Obsidian Sync's Standard plan does not carry files over 5 MB, so if you use it, install the plugin on each device from
  the community list instead of through Sync.
- **Limits.** It can be wrong, which is why it proposes and never decides. Cards from before 2003 are harder; for an old card
  printed many times you get a list of printings to choose from. Reading a card's name needs WebAssembly SIMD: a device whose browser engine lacks it
  uses the artwork index only, and the plugin says so when that is not enough. Camera access
  has only been tried on Linux so far. **Something wrong?**
  [Report a problem](https://github.com/Louis1190/obsidian-mtg-collection-tracker/issues/new/choose). Please do not paste your
  `data.json`, a backup or a token: the page is public.

## Prices

| Where it shows | Source |
| --- | --- |
| Card value, TCGplayer column | Scryfall's own prices |
| Card Kingdom column | Card Kingdom's public pricelist |
| Mana Pool column | Mana Pool's public price list on a computer; on a phone or tablet, the daily MTGJSON price for Mana Pool published for this plugin on GitHub Pages (see below) |
| Price history, Cardmarket column, day-change arrows | A daily price history built from [MTGJSON](https://mtgjson.com) (Cardmarket, TCGplayer and Card Kingdom prices) and published for this plugin on GitHub Pages ([mtg-price-history](https://github.com/Louis1190/mtg-price-history)); if it cannot be reached, nothing else is asked and the chart stays empty. Reading these files needs a device that can unpack gzip in its browser engine (every current computer and Android; iPhone and iPad from iOS/iPadOS 16.4): on an older one the price history is simply empty |
| 7-day trend of every list and deck, *Your movers* (Home) | A summary made by the same daily job from the same [MTGJSON](https://mtgjson.com) data: each card's price today and 7 days before, TCGplayer's in dollars and Cardmarket's in euros, published in the releases of [mtg-price-history](https://github.com/Louis1190/mtg-price-history) on GitHub. If it cannot be had, or is several days old, no trend is shown and Home has no *Your movers* block. It needs the same gzip support as the price history |
| Market movers (Home) | The biggest rises and falls of the day, the week and the month, computed every day from the same [MTGJSON](https://mtgjson.com) price data (Cardmarket, TCGplayer and Card Kingdom) and published for this plugin on GitHub Pages; if they cannot be reached, nothing else is asked and the block says so |
| Showing one currency everywhere | [frankfurter.dev](https://frankfurter.dev) USD/EUR rate |

The price saved with each of your cards (it feeds the values you see) comes from Scryfall and refreshes on its own at the
interval you choose (*Settings → Price*, every 24 hours by default). Each of your devices fetches these prices itself:
synchronising your collection does not carry them over. The store columns of a card are fetched when you
open the card. Prices are indications taken from third parties, not offers to buy or sell, and can be out of date.

Card Kingdom and Mana Pool publish their whole catalogue as one file (65 MB and 49 MB once unpacked). A computer reads it whole. On a
phone or tablet, Card Kingdom is read as a stream so that it never sits in memory. Mana Pool's server does not allow that kind of reading, and
loading the file the usual way ran Obsidian out of memory, so a phone or tablet reads Mana Pool from small daily files instead (one per card, about 1-6 KB).
That price is **the lowest across all conditions, a day old**: the column says *Lowest* with the day under it (*Oct 15*). A computer shows Mana Pool's
live Near Mint price. A price more than ten times TCGplayer's (and at least $5) is left out of those files, because MTGJSON's Mana Pool prices occasionally contain
impossible values; the column then shows a dash.

## Your data

- The collection lives in one file, `data.json`, in the plugin's folder, **or** in a vault folder you choose
  (*Settings → Data storage*). That is how you sync it with Syncthing, iCloud or any other tool you already use for the vault.
- **GitHub storage (optional)**: the data can be kept in a folder of a **private** GitHub repository of your own, with a copy
  on each device so it works offline. You create the repository and a fine-grained access token limited to it
  (*Contents: Read and write*); the token stays in Obsidian's secret storage on the device and is never written to your
  data or your backups. Several devices can edit at the same time: changes are merged, and a card is never deleted by a
  device that has simply not seen it yet.
- Display choices (sort order, view mode, the collapsed navigation…) stay on the device and are not synced.
- **Backups**: *Settings → Backup* exports a complete JSON snapshot, and can write one automatically into a vault folder
  (`MTG Backups` by default, the last 7 kept; the automatic ones are written compact, on a single line, to save space, while the exported file stays indented and readable). To restore, *Choose a saved backup* lists the backups of that folder (the
  same on every device), and *Load backup file* takes a backup from anywhere else. You always see what a backup contains
  before anything is replaced. With synchronization on, what you restore is sent to your other devices like any other
  change; each device keeps its own settings (display, data folder, GitHub connection). Each device writes an automatic
  backup when the folder it sees holds none recent enough, so a device whose vault is not synchronized keeps its own.
- Small caches (set icons, rules text, format legalities, set lists, what a Commander deck's bracket is read from) are stored in the plugin's folder and can be deleted at any time. So are the files of the 7-day trend (about 1.5 MB at most: the list of card identifiers and one day of prices per currency shown, each replaced in place).

## Network use and privacy

The plugin talks to the internet to do its job, and **only** to these services. It has no analytics and no telemetry,
and it never sends your collection anywhere except to the GitHub repository you configure yourself. One related list does
leave your device: the cards of a deck in the *Commander* format go to Commander Spellbook, to find its combos (see the
table).

| Service | What for | When |
| --- | --- | --- |
| `api.scryfall.com`, and the images served by `*.scryfall.io` | Card search, card data, prices, format legalities, set and mana symbols, card images, and, when you scan a card, a search for the card it was recognised as, plus the small pictures of a few candidate printings | When you search, open or import cards (a name typed in another language that finds nothing is searched again in every language, and the English printing of each match is looked up to give its price); in the background, for each card you mark as being in another language, the name printed on it (one small request per card, then kept on your device; the same answer also says where the picture printed in that language is, used only if you choose to show printed pictures); in the background to keep the prices and legalities of your cards up to date; in the background, once for each double-faced card saved by an earlier version without its color or mana cost, to fill them in; for the bracket of a Commander deck, the names of the Game Changers, mass land denial cards, extra turn cards, and cards that copy or replay instants and sorceries (six searches, the same for everyone, kept on your device for a day; read only when such a deck is shown: in the list of decks, once open, or in its stats); for a list linked to a set, the list of every card of that set (one search of a few pages) when you open its missing cards, and in the background for a list that counts the variants (ticked by default when you choose a set for a list), or once a month for a set already read; and, while a card's detail window is open, for the few cards just before and after the one shown (their text, artwork and images, so they appear at once when you move to them); and when you scan a card (card recognition can be turned off in the settings); and on *Home*, when you show all your price alerts, the name and picture of a card that has an alert and that you no longer have |
| `backend.commanderspellbook.com` | The combos in a Commander deck, for its bracket. The request holds the names and numbers of the cards of the **mainboard of that one deck**, and which one is its commander: nothing else about you or your collection. [Commander Spellbook](https://commanderspellbook.com) is a free service run by others, with no account | When a deck in the *Commander* format is shown (the list of decks, the open deck, its *Deck stats*), once for each version of its cards and then at most once a week. While you edit a deck, only once you have stopped for a few seconds. Nothing is sent for decks of other formats, and none for the list of decks or the open deck when you have set its bracket yourself (its *Deck stats* still asks) |
| `api.cardkingdom.com` | Card Kingdom prices | The first time a card is opened in a session (read as a stream on a phone or tablet, to spare its memory) |
| `manapool.com` | Mana Pool prices (its whole price list) | The first time a card is opened in a session, **computers only** |
| `louis1190.github.io` | Price history and the Cardmarket price: one small file per card, named after the first three characters of its Scryfall id (1 of 4,096 files, ~10-40 KB, shared by about 27 cards). Nothing about you or your collection is in the request. A tiny file next to them, `site.json`, is read first (about once per session) and says where the price files are: normally right there, but it can name another `https` address if the files ever have to move, and the plugin then asks that address instead. The last address that worked is kept on your device. The same site also serves the market movers of Home: twelve small lists (about 8 KB each; one per period and vendor choice), the same for everyone, and, **on a phone or tablet only**, the Mana Pool price: a second set of small files with the same names (1 of 4,096, about 1-6 KB). For the 7-day trend of lists and decks, a tiny file, `summary.json`, names the day's summary files and says where they are (normally in GitHub's releases, see below; it can name another `https` address), how often to fetch them, or to stop; it is read only once a screen that shows the trend, or Home's *Your movers*, has been opened: the first time after Obsidian starts, then about every six hours while such screens are used (after a read that failed, again ten minutes later at the earliest). **Only if you link a list to a set** (from the moment you choose the set), `sets.json` (one file of about 20 KB, 5 KB compressed, the same for everyone: the number of cards of every set, taken from MTGJSON) is read to show how much of the set the list holds; a copy is kept in the plugin's folder and read again after a day. For card recognition, **only when you first tap the photo button** (nothing is requested before): `mtg-card-fingerprints/fp/` holds the artwork index, one small `index.json` and 9 files of about 1.3 MB (10.6 MB in all), downloaded once and kept in the plugin's folder. The same folder holds a list of card names (English and French, about 0.5 MB, made from MTGJSON), downloaded with them and again only when it changes. Nothing about you, your collection or your photos is in the request. If these files ever move to another address, `index.json` names it and the plugin asks there instead (it keeps that address in this device's own storage); this table will then name the new host. | When a card is opened (and, in the background, for the few cards next to it in the detail window), and when Home shows its market trends |
| `github.com`, which redirects to `release-assets.githubusercontent.com` | The 7-day trend of lists and decks: a list of card identifiers (about 0.8 MB, downloaded once, and again only when it is renewed) and one file of prices per currency (about 0.35 MB). Both are the same for everyone; nothing about you or your collection is in the request. They are kept in the plugin's folder | Only once a screen that shows the trend is open (*My Collection*, *My Decks*, or a list or deck inside them, and *Home* for its *Your movers* block), for the currency shown, and only when there is a new day of prices (normally once a day); never more than a few requests a day |
| `api.frankfurter.dev` | USD/EUR exchange rate | Once per session, when a price needs converting |
| `api.github.com` | Syncing your data with **your own** private repository | **Only if you turn GitHub storage on** |

Requests to Scryfall are rate-limited as their guidelines ask (card search and card data go out at most about twice a second; the image servers have no limit), and carry a `User-Agent` that names this plugin. On a device that asks to save data, the pictures of neighbouring cards are not fetched ahead.

### Links that open in your browser

A few buttons open a web page in your default browser, **only when you click them**. These are links, not requests: the plugin
itself sends nothing to these sites, and nothing is opened in the background.

| Where | Opens |
| --- | --- |
| *Source:* line under the price history (card details) | `mtgjson.com` |
| *Source:* footer under the market trends (Home) | `mtgjson.com` |
| Cardmarket column of *Store prices* | A search on `www.cardmarket.com` for the card's name (the name is part of the link) |
| *Combos from Commander Spellbook*, under the bracket of a Commander deck (*Deck stats*) | `commanderspellbook.com` (its front page; nothing about your deck is in the link) |
| TCGplayer, Card Kingdom and Mana Pool columns of *Store prices* | The product page link that Scryfall, Card Kingdom and Mana Pool give for that printing (`https://` only); on a phone or tablet, Mana Pool's link is built from the card's set and number (`manapool.com/card/<set>/<number>`) |

## Files outside your vault

Everything the plugin keeps lives inside your vault: its own folder (`data.json`, caches, safety copies and, if you use card recognition, its artwork index: `fp-*` files, 10.6 MB), the data folder you
may choose, the backup folder and the export folder. The exceptions are a few per-device preferences and the GitHub token,
which Obsidian keeps in its own storage on the device. The plugin reaches outside the vault in these cases only, each one
started by an action of yours:

- **Opening a file you pick.** *Load backup file* (settings), *Import* (CSV or text decklist) and *Load .svg file* use the
  system's file chooser; the plugin reads that one file and nothing else, and writes nothing.
- **Saving an export on desktop.** Exports (CSV, text, ZIP, backup) go through the browser's *Save as* dialog: you choose where the
  file goes.
- **Saving an export on a phone or tablet.** The export window writes into a vault folder (`MTG Exports` by default), and its
  **Share…** button hands that file to the system's share sheet or default app. On **Android**, **Device folder…** lets you pick
  a folder of the device with Obsidian's own folder picker and writes the file there; it never overwrites an existing file.
- **Taking a photo.** The photo button of *Add cards* opens the system's camera on a phone or tablet, or a small window with the live image of the webcam on a computer that has one; the plugin reads that one photo in memory and lets go of it once read. It never saves it; the camera app of a phone or tablet may keep its own copy.

## Clipboard and device storage

- **Clipboard.** The plugin only ever *writes* to it, when you click *Copy to clipboard* (or *Copy list* after an import).
  It never reads what you copied elsewhere.
- **Device storage.** A few per-device preferences (the view mode of each section, the last export folder…, only if the card index files ever move to another address, the address the plugin learned, for the 7-day trend, what its settings file last said and the day's count of downloads, which price alerts this device has already told you about, and when it last refreshed its prices) are kept in
  Obsidian's per-device local storage (its own `saveLocalStorage`, never the browser's directly), never in `data.json`, so they are neither synced nor backed up. If you turn GitHub storage on, its
  access token goes to Obsidian's secret storage when your version has one, otherwise to the same device storage.

## Building from source

```bash
npm ci
npm test            # unit tests (Vitest)
npm run build       # type check, then bundle to main.js
```

`styles.css` and `manifest.json` are used as they are.

## Credits and disclaimer

- Card data, images and symbols come from [Scryfall](https://scryfall.com). This plugin is not made by or affiliated with Scryfall.
- The combos behind a Commander deck's bracket come from [Commander Spellbook](https://commanderspellbook.com). This plugin
  is not affiliated with it.
- Magic: The Gathering is a trademark of Wizards of the Coast LLC. This plugin is unofficial Fan Content permitted under the
  [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). It is not approved or endorsed by Wizards.
  Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
- The price history is built from [MTGJSON](https://mtgjson.com) (MIT License, © Zach Halpern), which collects the prices of
  Cardmarket, TCGplayer and Card Kingdom. This plugin is not affiliated with MTGJSON.
- Card Kingdom, Mana Pool, TCGplayer, Cardmarket, PSA, BGS and CGC names and logos belong to their owners and are used only
  to say where a price or a grade comes from. This plugin is not affiliated with any of them.
- The small language flags are flat icons from a royalty-free icon set.
- Card recognition reads a card's name with [Tesseract.js](https://github.com/naptha/tesseract.js) and
  [Tesseract OCR](https://github.com/tesseract-ocr/tesseract), with the English model from
  [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (all Apache License 2.0), included in the plugin file; the card names it
  looks up in English and French come from [MTGJSON](https://mtgjson.com) (MIT License). The artwork index it downloads is computed from
  card pictures provided by Scryfall and contains no picture. The text-reading engine also compiles Leptonica, libjpeg, libpng, LibTIFF, libwebp,
  giflib, zlib and OpenLibm. **This software is based in part on the work of the Independent JPEG Group.** See
  [`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md).

## License

[MIT](LICENSE) © 2026 Louis
