# GuestLight: product and architecture

Last updated Dec 25, 2026. Source of truth for the design; keep it in sync when the design changes.

## Summary

Working name: **GuestLight**. It is a party karaoke app that plays YouTube karaoke videos from a song library the host curates. The host runs it on the karaoke machine's browser (**Stage**). Guests scan the QR code on screen with their phones (**Remote**), look up songs in the host's library, and add them to the **Now Playing** list, which plays itself and clears each song once sung.

The app never searches YouTube itself. Guests search and browse the curated library by singer, language, genre and more, and lookups are instant because the whole library is searched on the phone. For anything else, a guest finds the song in their own YouTube app and pastes or shares the link into GuestLight. Either way the app stays well inside YouTube's API limits. The host builds the library in a **Studio** screen, helped by an **AI curator** that suggests songs, finds the matching karaoke videos and fills in the tags.

One TypeScript PWA serves all three screens. Firebase's free tier holds the library and the live room; GitHub Pages hosts the static app; Google Drive keeps a backup of the library. At home-party scale the running cost is $0.

### Goals

- Zero install: the host opens a URL on the TV; guests scan a QR code.
- Guests can find a song in seconds by name, singer, language, genre or decade.
- The Now Playing list runs the party by itself: auto-play, auto-clear, live updates on every phone.
- Building a library of hundreds of songs takes an evening, not weeks, thanks to the AI curator.
- No in-app YouTube search, so the API quota is never the bottleneck. A pasted link needs no key and no quota: it is checked with YouTube's oEmbed address.
- Free to run, with no backend code beyond Firestore security rules.

### Non-goals

- In-app YouTube search for guests. Guests who want a song outside the library find it in their YouTube app and paste the link. (The host can search YouTube in Studio while curating; see "What Studio does today (Phase 5b-2)".)
- A solo or practice mode. Every session has a host Stage and guest phones.
- Sharing libraries or lists between hosts. Each host owns their own library.
- Hosting, downloading or modifying audio or video. That rules out vocal removal and key changes; the app relies on karaoke uploads that already show lyrics.

## Roles and screens

There are two roles: the **host**, who owns the system and its song library, and **guests**, who join a party from their phones. The same app shows one of three screens depending on the URL and who is signed in.

| Screen | Used by | Device | What it does |
| --- | --- | --- | --- |
| Stage (`/stage`) | Host | TV browser, laptop on HDMI, mini-PC, Android TV box | Plays the Now Playing list fullscreen, shows the join QR and Up Next |
| Remote (`/r/<code>`) | Guests, and the host's phone | Any phone | Looks up songs in the host's library or pastes a YouTube link, adds to Now Playing, shows place in line. The host's phone also gets skip, reorder and remove. |
| Studio (`/studio`) | Host | Laptop or phone | Builds the library: add videos, tag them, make lists, run the AI curator |

**Host ("Maya")** signs in with Google once. Her library follows her account to any TV, laptop or phone. Before a party she spends an evening in Studio asking the AI curator for "60 sing-along hits, mixed English and Tagalog, lots of duets" and approving what it finds. On party night she opens Stage and the QR is on screen in seconds.

**Guest ("Leo")** scans the QR, types his name and is in. No account, no app. He taps **By Singer > Queen** or **By Language > Tagalog**, picks a song and sees "You're 4th, about 14 min".

## Feature set

The MVP is a complete party loop: a curated library, lookups on phones, an auto-playing Now Playing list, and Studio with the AI curator to fill the library. Later items add polish without changing the data model.

### MVP

- **Host account and Stage.** Google sign-in, room with a 4-letter code, join QR on screen, fullscreen playback.
- **Guest join.** Scan, type a name, pick an emoji avatar. No account.
- **Library lookups on Remote.** Instant search plus browse By Singer, By Language, By Genre, By Decade, Duets, and the host's own lists.
- **Now Playing list.** Add from the library or by pasting a YouTube link, see your place and ETA, remove your own song. Auto-play, auto-clear, live updates. First come, first served by default, with an optional fair round-robin rotation by singer.
- **Host controls** from Stage or the host's phone: play next, reorder, skip, remove, pause, volume.
- **Studio.** Add a video by YouTube link, edit tags, make lists, bulk import and export.
- **AI curator.** Suggest songs from a plain-language request, find the karaoke video for each, auto-tag, flag gaps and duplicates.
- **Library backup** to the host's Google Drive.

### Later

- Co-curators: the host invites friends to help edit the library.
- Most-sung and "new this week" shelves from play counts.
- Reactions from phones shown in the Stage side rail.
- Autofill from a host list when Now Playing runs empty.
- Venue mode: a fixed room code that can be printed on table cards.

## Now Playing list

Now Playing is the party's single live list. It plays songs automatically, removes each one once it is played, and stays open for new songs all night.

- **Auto-play.** When the player reports `ENDED`, Stage removes that item, shows a 5-second "Next up: Leo, Bohemian Rhapsody" card and starts the next song. Skips and unplayable videos advance the same way.
- **Clears as it plays.** Played songs leave the list. The last 50 go to a **Recently sung** list, where any guest can tap "Sing again".
- **Always open.** Anyone can add while a song plays. A new room starts as first come, first served: songs play in the order they were added. The host can switch to round-robin rotation (Me tab, Turn order), which places a new song so nobody gets a second turn before everyone queued has had one, and back again. A switch applies to songs added afterwards; the list as it stands is not reshuffled.
- **Updates by itself.** Stage and every phone listen to the same room document, so the list, positions and ETAs refresh within about half a second.
- **Limits.** The host sets a maximum number of queued songs per guest (default 10).

## Song library and lookups

The host's library is the main song source; a pasted YouTube link is the other (see below). Each song is one YouTube karaoke video plus tags the host approved. Phones download the whole library once (about 250 bytes a song, so 2,000 songs is roughly 500 KB) and do every search and lookup locally, so lookups are instant and cost no API calls or database reads.

### Lookups guests see

| Lookup | Source field | Example |
| --- | --- | --- |
| Search | Title, singer, aliases, tags (fuzzy, accent-insensitive) | "bohem" finds Bohemian Rhapsody |
| By Singer | `artist` (normalized, with aliases) | Queen, Beyoncé (also matches "Beyonce") |
| By Language | `language` | English, Tagalog, Spanish, Korean |
| By Genre | `genres` | Pop, rock, ballad, OPM, K-pop, musicals |
| By Decade | `decade` | 1980s, 1990s, 2000s (listed newest first) |
| By Country | `country` | United Kingdom, Taiwan, Hong Kong, Macau. Taiwan, Hong Kong and Macau are separate from China |
| Duets and groups | `vocal` | Male, female, duet, group |
| Host's lists | `lists` | "Party starters", "Slow dance" |

Filters combine, for example Tagalog + 1990s + Duet. Every row has a one-tap **Add to Now Playing**.

### Adding a song by YouTube link

A guest who wants a song outside the library searches for it in their own YouTube app and pastes the link. The app never runs a YouTube search itself, and a pasted link needs **no API key and no quota**: Remote asks YouTube's oEmbed address (`youtube.com/oembed`), which browsers may call directly and which answers with the title and channel, or says the video does not exist (400 or 404) or may not be embedded (401).

1. In YouTube, the guest taps **Share > Copy link**.
2. In Remote's Find tab, they tap **Paste a YouTube link**. Remote reads the clipboard after the tap (and there is a box to paste into if the browser refuses) and accepts `youtube.com/watch`, `youtu.be`, `m.youtube.com` and Shorts links.
3. If the video is already in the library, the library song is added as usual.
4. Otherwise Remote asks oEmbed. A video that does not exist, is private, or cannot be embedded is refused with a plain message. Otherwise Remote shows the title and channel and the guest taps **Add to Now Playing**.
5. The song joins Now Playing like any other, marked **from link**.

There is deliberately **no check on the title's wording** (karaoke, lyrics and so on): it cannot be done reliably across languages, so the guest judges by the title shown.

What oEmbed cannot say is how long a video is or whether it is age-restricted. **Stage** finds out when the song plays: once the player reports the video's length, a link song longer than the host's limit is skipped (it may show for a second or two first), and a video that will not play is skipped as for any unplayable video. Until then a link song's length is unknown, so ETAs assume a typical song and the "TV looks offline" check assumes the host's limit.

**Host settings** (the Me tab on the host's phone): allow links (on by default) and the longest link song (10 minutes by default). Rooms made before these existed behave as if links are on with 10 minutes. There is no host approval step.

**Rules do not police a link's title.** Security rules cannot pick out the one item a guest added to the queue array, so a link song is an ordinary queue item. Remote trims the title and channel to size, the room document's size limit bounds the rest, the host can turn links off, and the room is shared only by people holding the join key.

**Growing the library:** every link song sung to the end is saved as a **Guest pick** under the host's own library (`libraries/{hostUid}/picks/{videoId}`: title, channel, length, last time sung, how many times). Studio's **Guest picks** tab lists them (read when the tab opens), with a preview. **Keep** asks YouTube for the video's facts with the host's own key and opens the usual Add form; **Dismiss** removes the pick. Only the host can read or write picks.

### Song record

```ts
interface Song {
  id: string;              // = YouTube videoId
  title: string; artist: string; artistKey: string; aliases?: string[];
  language: string; genres: string[]; decade?: string;
  country?: string;        // the singer's country; Taiwan, Hong Kong and Macau are separate from China
  artistImage?: string;    // singer headshot URL from Wikipedia (scripts/build-artist-images.mjs), for Browse
  vocal?: 'male' | 'female' | 'duet' | 'group';
  durationSec: number; channel: string;
  addedAt: number; addedBy: 'host' | 'ai';   // ai = proposed by the AI curator, approved by host
  status: 'live' | 'broken';                 // broken = stopped embedding; hidden from guests
  refreshedAt: number;                       // YouTube data re-checked at least every 30 days
}
interface SongList { id: string; name: string; songIds: string[] }
```

Tag values come from a fixed vocabulary (`taxonomy.json` in the repo) that the host can extend in Studio, so "Tagalog" never splits into "tagalog" and "Filipino" by accident.

## Curating in Studio

Studio is where the host builds the library. Every path ends in a review step: nothing reaches guests until the host approves it.

- **Add by link.** Paste a YouTube URL, or share it to GuestLight from the YouTube app on Android. Studio fetches title, channel, duration and embeddability (`videos.list`, 1 quota unit), refuses videos that cannot be embedded, and pre-fills the tags.
- **Preview.** A small player confirms it is the right karaoke version with on-screen lyrics.
- **Edit and bulk edit.** Tag many songs at once, merge duplicate singers, build lists by dragging.
- **Import and export.** CSV or JSON in and out, for spreadsheets or moving between hosts.
- **Health check.** Studio looks the library’s videos up again and marks the ones that no longer play as `broken`. Reports lists them and the AI curator finds replacements.

### What Studio does today (Phase 5b-1)

Studio is at `/studio`. The host signs in with Google, and the library is theirs: Studio reads `libraries/{uid}` exactly as stored (including songs past the 30-day limit, so they can be refreshed) and works on a draft copy. Nothing reaches guests until **Publish**.

- **Songs:** search (including broken songs), filter live or broken, edit one song's tags, bulk-edit a selection (language, add or remove a genre, voice, live or broken, add to a list, delete), merge spellings of a singer, and a report of possible duplicates.
- **Lists:** create, rename, delete, add songs by searching, reorder with up and down, remove.
- **Import and export:** JSON is the whole library (backup, moving between hosts, the first import of the 30 starter songs, which Studio offers while the library is empty). CSV is for retagging in a spreadsheet: it changes songs already in the library, matched by id, and **never adds songs**, because a spreadsheet cannot vouch for a YouTube video. A bad row is reported by position and skipped, and the good rows still go through. JSON import can merge into the library (new songs only) or replace it after a confirmation.
- **Tags:** free text underneath, nudged to one spelling per tag from a built-in list plus whatever the library already uses. There is no stored vocabulary yet.
- **Publishing:** one transaction writes the next version, rewrites only the chunks whose content changed, and deletes chunks a smaller library no longer needs. It refuses (`LibraryChangedError`) if another tab or device published since the draft was read, so two Studio windows cannot overwrite each other. The browser warns before closing a tab with unpublished changes.
- **Reaching guests:** a phone that has already joined keeps the songs it loaded. A guest taps **Refresh songs** in Me to get a newer version (1 read when nothing changed; the songs on screen stay while it works). Anyone who reloads or joins later gets the new library on their own. There is no automatic push to open phones.

Studio has its own small set of ports (`src/ui/studio/studioPorts.tsx`: auth, the library writer, ids, downloads, the starter file), wired in `src/composition-studio.ts`, which loads only when `/studio` opens. The code that writes libraries is therefore never in the Stage or Remote bundles.

### What Studio does today (Phase 5b-2)

Studio can now look videos up on YouTube. It is the only place that does, and it needs the host's own YouTube Data API key.

- **The key** is typed on the Settings tab. Studio checks it with one `videos.list` call before keeping it, and stores it only in this browser's IndexedDB (`guestlight-studio`), never in Firestore. It is never shown again after saving. A key typed in one browser is not known to another.
- **Add songs** tab, **Search or link:** paste a YouTube link (`videos.list`, 1 unit), or search YouTube (`search.list`, one of the 100 a day). A search result is always looked up again with `videos.list`, so every title, channel, length and embedding fact comes from YouTube's own record of the video, never from the search list.
- **What is refused:** a video that cannot be embedded, is age-restricted, is not public, is a live stream, has no length, or runs past 10 minutes. A pasted link shows the reason; a search leaves these out and says how many.
- **Before adding:** a first guess at title, singer and language from the video's title (`Artist - Title (Karaoke Version)` becomes Queen / Somebody To Love), a hint when the title does not say karaoke, a notice when the song is already in the library (same video, or same singer and title), and a preview. The host corrects the details and adds it to the draft, then publishes as usual. The Add form and the Edit form share one set of fields (title, singer, language, country, genres, decade, voice). Singer, language and country are drop-downs of what the library already uses (every singer in the library can be picked, and picking one brings their country and voice along, because the same singer has the same voice), genres are chips with an "Add a genre" drop-down, and "New…" in any of them opens a box for something not in the list yet.
- **Search count:** Studio counts the searches it makes today and stops offering Search at 100. The count resets at midnight Pacific time and is an estimate; YouTube's own "quota exceeded" answer is what really stops a search. Pasting a link still works when searches run out.
- **Preview player:** one player, created the first time a preview is asked for, and every later preview is loaded into it (`loadVideoById`). Closing pauses it. Nothing is drawn over the video.
- **Broken songs:** songs marked broken get their own section on the Reports tab. The host removes one, or replaces it: Studio searches for `singer title karaoke` (or takes a pasted link), and the chosen video takes the old song's place in the library and in every list, keeping its tags.

The YouTube adapter (`src/adapters/yt-data.ts`) and the key store are in the Studio chunk only. A test checks that the Data API address is in no Stage or Remote chunk.

## AI curator

The AI curator is an assistant inside Studio that turns a plain request into approved library entries. It proposes; the host decides. It never invents YouTube links: every video ID comes from a YouTube API response and is checked before it is shown.

### What it does

1. **Suggest songs.** "Add 40 crowd-pleasing 90s duets, half English, half Tagalog" returns a list of title, singer, language, decade, genre and vocal type, skipping songs already in the library.
2. **Find the video.** For each suggestion, Studio looks for a karaoke upload. It runs one YouTube search, which draws on the 100-a-day search allowance.
3. **Pick the best match.** The AI ranks candidates by title match, "karaoke" or "instrumental" wording, channel, duration close to the original, and embeddability.
4. **Auto-tag.** It fills language, genre, decade and vocal type, and normalizes the singer's name.
5. **Review inbox.** Results land in an inbox with a preview button per song. The host approves, edits or rejects, singly or in bulk.
6. **Songs by a singer.** The host names a singer. Studio runs one YouTube search for that singer's karaoke videos (up to 50 results, 1 of the 100 daily searches), and the AI says which song each video is, leaving out other singers and non-karaoke uploads. The new songs land in the inbox with their videos already found. The host can then search one by one for hits that are missing.
7. **Gap and tidy reports.** "You have 120 English pop songs but only 3 Tagalog duets", duplicate videos, inconsistent singer names, broken videos with suggested replacements.

### Which AI it uses

The curator sits behind one `Curator` interface, so the AI service can be swapped, and none is required to run a party. The host picks Gemini, Claude or ChatGPT on the Settings tab, each with its own key and model. Gemini is the default because it has a free tier; the other two are paid by use. An adapter for Chrome's built-in AI was planned and dropped: it accepts only English, Japanese, Spanish, German and French, and needs a capable desktop computer.

| Adapter | Cost | Where it runs | Notes |
| --- | --- | --- | --- |
| Gemini API with the host's own key from Google AI Studio | Free tier | Google's servers, called from the host's browser | Best quality. A free tier exists, with limits set per project that the host can check in AI Studio ([rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)). The key stays in the host's browser. |
| Claude API with the host's own key | Paid by use | Anthropic's servers, called from the host's browser | Default model `claude-opus-5-6`. The SDK must be told to allow browser use. |
| OpenAI API (ChatGPT) with the host's own key | Paid by use; a ChatGPT subscription does not cover it | OpenAI's servers, called from the host's browser | Default model `gpt-6.2-sol`. The SDK must be told to allow browser use. |
| None | Free | — | Manual curation with link paste and bulk edit. |

The AI is shown video titles, channels and lengths, never video IDs, and answers with a position in the list it was given. If it gives no usable answer, `core/matching.ts` picks by score, and leaves a song as not found when nothing clearly matches. Both prefer karaoke made with the original music video (原版MV, MTV, 本人映像) or released officially (official, 官方) over stock footage, after the right song and singer. The inbox is kept in the host's browser (plain IndexedDB), so a run that stops can resume without searching twice. The Gemini model defaults to `gemini-3.8-flash`; when it is too busy to answer, the curator carries on with `gemini-3.5-flash-lite` and says so. A busy model or a used-up limit does not stop a key being saved. The adapters share their instructions and answer checks (`adapters/curator-llm.ts`).

The AI returns structured JSON validated against a schema. Song suggestions are treated as hints, never as facts: only YouTube's own response decides whether a video exists, is embeddable and how long it is.

### What Studio does today (Phase 6b)

Studio's tabs are Songs, Add songs, Lists, Reports, Import / Export and Settings. **Add songs** holds the three ways of getting a song in: Search or link, AI curator and Guest picks. It reopens the one used last.

**AI curator** (under the Add songs tab) needs the host's YouTube key and one AI key, both typed on the Settings tab and kept in that browser only.

- **Describe what you want:** the AI suggests songs, and the ones already in the library (under any of their names) are left out. The host then presses **Find videos**, one search per song, with the karaoke word of the song's language (`KTV`, `カラオケ`, `노래방`, otherwise `karaoke`).
- **Songs by a singer:** the AI first says who was meant (陳奕迅 and Eason Chan are one singer), the host confirms, and one search of up to 50 videos fills the inbox.
- **Names:** songs are filed under the spelling the library already uses, or else the original script. Romanized and English names go in `aliases`, so guests find a song by either.
- **Inbox:** preview, choose another of the videos found, edit, approve or reject, singly or in bulk. Approved songs join the draft as `addedBy: 'ai'`, with `refreshedAt` set to when YouTube described the video, and with the country the library already has for that singer (over the AI's); guests see them after **Publish**. Video facts older than 30 days are dropped and searched for again.
- Leaving the tab stops a run. What was found is kept.
- **Fill in with AI:** the Add form (from a search, a link or a guest pick) can ask the chosen AI which song the video is, and fills in title, singer, language, country, genres, decade, voice and other names. Only the video's title, channel and length are sent. A singer already in the library keeps their spelling and country. Nothing is added until the host presses Add to library.
- **Preview:** the one preview player is docked so it stays in view while lists scroll: in a column on the right of wide (or short) screens, along the bottom otherwise. It names the song, the row playing is outlined, and for a search result it has Add, for a guest pick Keep, and for an inbox song it has Approve, Reject and Next, so a batch can be reviewed without going back to the list. Its buttons sit below the video; nothing covers it.

### What Studio does today (Phase 6c)

- **Reports tab** (counted in `core/reports.ts`, no AI or key needed): songs per language and voice; thin spots (a language with fewer than 10 songs, or fewer than 5 duets), each with a button that fills in the request on the AI curator; singers who look like one under two names (differing only in spacing, or one saved as the other's alias), with one tap to merge; possible duplicates, with preview and remove. Duplicates are found under aliases too. Merging keeps the old names as aliases.
- **Broken songs:** besides looking by hand, the host can press **Find a replacement with AI** on the Reports tab (1 search). The AI chooses among the videos found, or the titles decide without an AI key. Nothing changes until the host takes it.

### Singer photos

Browse on Remote shows a headshot for each singer (`Song.artistImage`). The **Singer photos** section of Studio's Reports tab lists the singers without one. Nothing is looked up while songs are added; the host presses **Find photos** there.

- **Lookup:** Wikipedia's public API, no key, sending only the singer's name. English always; Chinese, Japanese or Korean as well when the singer's names or language call for it. The `SingerPhotos` port has one adapter, `wikipedia-photos.ts`, in the Studio chunk only.
- **Matching** (`core/singerPhoto.ts`, from the rules of `scripts/build-artist-images.mjs`): disambiguation pages, pages without a photo, and albums, songs, tours and films are left out; a page must carry one of the singer's names or describe a musician.
- **Confirming:** each singer shows a photo, the page title, a description and a link, with Use this photo, Not this one and Skip, or a box for an `https` image address when nothing fits. All shown photos can be confirmed with one tap. Nothing is saved unconfirmed.
- **Saving:** the address goes on all of the singer's songs in the draft, so it reaches guests on Publish. Songs added later inherit it, a merge of singers shares it, and moving a song to another singer drops it. Skipped singers are remembered in that browser only; any singer's photo can be added or changed from the same section.
- **Known limit:** many Wikimedia photos require attribution, and guests are shown none.

## YouTube constraints

During a party the app never calls YouTube search. Playback uses the IFrame player, which draws no quota, and a guest's pasted link uses no quota (oEmbed needs no key). Heavier API use happens only in Studio, while the host curates. That matters because a project's default allowance is just 100 `search.list` calls a day, in a separate bucket from 10,000 daily units for other methods such as `videos.list` at 1 unit ([quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)).

### Curation quota budget

| Studio action | API call | Cost | Daily capacity on default quota |
| --- | --- | --- | --- |
| Add one song by link | `videos.list` | 1 unit | Thousands |
| Verify a batch of AI picks | `videos.list` | 1 unit per 50 IDs | Thousands |
| Find a karaoke video for an AI suggestion | `search.list` | 1 of 100 daily calls | 100 songs a day |

Each AI-suggested song costs one search, so the AI curator can add about 100 new songs a day, which is enough for most hosts. A host who needs more can paste their own YouTube API key in Studio; it stays in their browser.

The library and guests' cached copies all hold YouTube data such as titles and durations. Under the YouTube API Services Developer Policies, stored YouTube data must generally be refreshed or deleted at least every 30 calendar days. Each song records when it was last refreshed. When Studio opens and any song is older than 25 days, it asks the host to refresh. **Refresh now** (or **Check videos now** on the Reports tab, at any time) looks every song up with videos.list (1 unit per 50 songs, so 2,000 songs cost 40 units), updates lengths and channel names, and marks songs whose video is gone, private, age-restricted or not embeddable as broken. Titles, singers and tags are left alone, and a broken song is never made live again. The host then publishes. Guest picks older than 30 days are deleted when Studio opens. Nothing refreshes on its own: a host who does not open Studio keeps data past 30 days. Guest phones should also drop any cached library older than 30 days (not built yet).

### Playback rules

Playback uses only the official IFrame Player API. It costs no Data API quota.

- **Nothing over the video.** The rules forbid overlays or other visual elements in front of any part of the player ([Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality)). Singer name, QR, Up Next and reactions therefore live in a side rail or in the interstitial between songs.
  - **One exception, chosen by the owner.** In full screen the side rail is hidden so the video can fill the TV. Then a small box in the top-right corner (`fs-overlay`) shows the song and singer now on and only the next song under Up next (on one line, with "and N more" for the rest, and the current title cut off after two lines, so the box stays small), with a small icon in its corner to exit full screen and a Tap to resume button when the browser blocked autoplay. By default it has no QR and no room code (a code alone cannot get a guest in without the key). The host can switch on **Show the join QR code on the video** in Remote (`settings.videoQr`), and the box then grows to hold both, so latecomers can join without the video being interrupted. This covers more of the player, which raises the risk. It is 70% opaque. This is drawn over the video, which the policy above does not allow, so it carries a risk of YouTube objecting. It is kept small and is the only thing over the video. To remove it, delete `fs-overlay` in `Stage.tsx` and its styles.
- **Player size** must stay at least 200 x 200 px. This only matters for the phone's mini-preview.
- **Referer required.** Embeds must identify themselves through the HTTP Referer header, so the site must not set `Referrer-Policy: no-referrer`.
- **Autoplay** with sound needs one user gesture. Stage opens with a full-screen "Start the party" button that unlocks audio for the session. The player's `onAutoplayBlocked` event ([revision history](https://developers.google.com/youtube/iframe_api_revision_history)) drives a "tap to resume" fallback.
- **Unplayable videos.** Errors 101 and 150 (embedding disabled), age restriction and region blocks are auto-skipped. The next check in Studio marks songs whose video can no longer be embedded or played (region blocks are not detected), so they disappear from guests' lookups.
- **Ads** play in embeds for non-Premium viewers and cannot be blocked. If the Stage browser is signed in to a YouTube Premium account, ads disappear.

### What the browser cannot do with YouTube

The player is a cross-origin iframe, so the app never touches the audio stream. That rules out key or pitch shifting, vocal removal, real scoring against the track, and recording the mix. Tempo (`setPlaybackRate`) and volume (`setVolume`) are the only audio controls. The product relies on karaoke uploads that already show lyrics on screen.

## Architecture overview

One static bundle runs as Stage, Remote or Studio. Firestore holds the only shared state: the host's library and the live room. YouTube's Data API and the AI service are touched only from Studio, never during a party.

```mermaid
flowchart LR
  subgraph Clients["Browser clients (one PWA)"]
    Stage["Stage: host's TV<br/>player, QR, Up Next,<br/>plays and clears Now Playing"]
    Remote["Remote: guest phones<br/>search library locally,<br/>paste YouTube link"]
    Studio["Studio: host only<br/>add, tag, lists,<br/>AI curator, review inbox"]
  end
  Pages["GitHub Pages<br/>static PWA"]
  Firebase["Firebase Spark<br/>Auth + Firestore:<br/>host library, live room"]
  YouTube["YouTube<br/>IFrame Player (playback)<br/>Data API (curation, link checks, refresh)"]
  AI["AI curator engine<br/>Gemini, Claude or OpenAI API (host key)"]
  Drive["Host's Google Drive<br/>library backup"]
  Clients -->|app files| Pages
  Clients <-->|library, room, auth| Firebase
  Stage -->|playback| YouTube
  Remote -->|link check| YouTube
  Studio -->|curation| YouTube
  Studio <--> AI
  Studio <-->|backup| Drive
```

### Life of a song request (party night)

1. Leo joins. Remote downloads the host's library once (about 500 KB for 2,000 songs) and caches it on the phone by version.
2. He taps **By Singer > Queen**. Filtering runs on the phone: no network, no API, no database read.
3. He taps **Add**. Remote runs a Firestore transaction on `rooms/{code}` that inserts the song where the rotation puts it.
4. Every device's listener fires. Stage and all phones show the new list within about half a second.
5. The current song ends. Stage removes it from Now Playing, adds it to Recently sung, shows the 5-second "Next up" card and calls `loadVideoById`.

### Life of a curated song (Studio)

1. Maya asks the AI curator for "20 OPM love-song duets".
2. The AI returns titles, singers and tags. Studio drops songs already in the library.
3. Studio finds a karaoke video for each one with one YouTube search.
4. Studio verifies the picks with `videos.list` (embeddable, duration) and puts them in the review inbox.
5. Maya previews and approves. Studio writes the songs to the library and bumps its version; phones pick up the new version the next time they open the library.

## Client tech stack and app structure

The client is a TypeScript single-page PWA built with React and Vite, exported as static files. React brings the largest ecosystem of components, examples and developers. Its runtime is heavier than Svelte's, so the Stage screen is kept lean and Studio loads only for the host.

| Concern | Choice | Why |
| --- | --- | --- |
| Language | TypeScript (strict) | One typed model shared by Stage, Remote and Studio |
| UI | React + React Router (SPA), Zustand for app state | Familiar, well supported; routes `/stage`, `/r/:code`, `/studio` lazy-loaded per screen |
| Build | Vite + `@vitejs/plugin-legacy` for the Stage chunk | Older smart-TV engines (Tizen, webOS) need ES2017 output |
| PWA | `vite-plugin-pwa` (Workbox), web manifest | Installable; app shell loads offline; Android share-target: guests share YouTube links into Remote, the host into Studio |
| Realtime and data | Firebase JS SDK (modular): Auth, Firestore | Free tier, Google sign-in, offline cache built in |
| Library search | MiniSearch over the cached library | Fuzzy, prefix, accent-insensitive, field-weighted, all on the phone |
| Local storage | IndexedDB | Cached library by version, Studio's keys and AI inbox |
| AI curator | `@google/genai`, `@anthropic-ai/sdk`, `openai` | Three adapters behind the `Curator` interface; all optional, each SDK loaded only when used |
| Backup | Google Identity Services + Drive REST v3, `drive.appdata` scope | Host-only, hidden per-app folder |
| QR | `qrcode` generator | Join QR on Stage |
| Testing | Vitest, Playwright (TV and mobile viewports), Firebase Emulator Suite | Rotation, sync and rules tested offline |

### Code layout (ports and adapters)

The domain is pure TypeScript with no browser or Firebase imports. Outside services sit behind interfaces, so an AI provider or the database can be swapped without touching queue or library logic.

```text
src/
  core/                  # pure, unit-tested
    model.ts             # Room, QueueItem, Song, SongList, Taxonomy
    rotation.ts          # round-robin and first-come ordering
    commands.ts          # AddSong, Skip, Reorder -> validated room mutations
    library.ts           # facets, filters, artist normalization, dedupe
    matching.ts          # score YouTube candidates against a song suggestion
  ports/
    RoomSync.ts  LibraryStore.ts  Player.ts  YouTubeData.ts  Curator.ts  Backup.ts
  adapters/
    firestore-room.ts    # RoomSync over a snapshot listener + transactions
    firestore-library.ts # LibraryStore over chunked library documents
    yt-player.ts         # Player over the IFrame API
    yt-data.ts           # videos.list, search.list (Studio, guest links, refresh)
    curator-gemini.ts    # Curator over the Gemini API, host's key
    curator-claude.ts    # Curator over the Claude API, host's key
    curator-openai.ts    # Curator over the OpenAI API, host's key
    drive-backup.ts      # Backup over Drive appDataFolder
  ui/                    # React
    stage/  remote/  studio/   # screen components, one lazy chunk each
    hooks/               # useRoom, useLibrary, usePlayer: Zustand stores fed by the ports
```

Studio's code (YouTube Data API and AI adapters) loads as a separate chunk, so guest phones never download it.

### React specifics

- **State.** Firestore listeners and the library cache feed Zustand stores outside React. Components subscribe to slices (the Now Playing list, the current song), so a queue change doesn't re-render the whole screen.
- **YouTube player.** One `<StagePlayer>` component creates the IFrame player once in a `useEffect` and keeps it in a ref. Songs change with `loadVideoById`, never by re-mounting the iframe, which would lose the autoplay unlock.
- **Long lists.** The library browser virtualizes long lists (for example with TanStack Virtual), so a 2,000-song "By Language" list scrolls smoothly on cheap phones.
- **Size budget.** Stage and Remote stay under about 300 KB gzipped each, with no heavy UI kit. Firebase's Firestore and Auth SDKs are about 170 KB of that, so the original 150 KB target could not hold. If the TV still struggles, swap React for Preact through its compatibility layer (measured: about 58 KB smaller).

### Stage-specific behavior

- **Screen Wake Lock API** keeps the TV awake; re-requested on `visibilitychange`.
- **Fullscreen** on the first tap. Out of full screen: a 16:9 player and a side rail (QR, Up Next, End party) that never covers the video, with a Full screen button at the top of the rail. In full screen the player fills the screen and the rail is replaced by the small top-right box described under "Nothing over the video", with an Exit full screen button.
- **D-pad navigation** with arrow keys and Enter, for TV remotes.
- **No stall watchdog.** Stage never skips a video for being quiet: an ad is silent to Stage (YouTube sends no "playing" while it runs) and a real one lasted 7 minutes. A video that cannot play reports an error at once and is skipped; the host can always press Skip. A song the browser would not autoplay waits for "Tap to resume". Open `/stage?debug=1` to see what the player reported, in the side rail.

### Remote-specific behavior

- **Mobile-first, one-thumb layout** with four tabs: Find (search, A to Z list with a letter index, filters, and Paste a YouTube link), Browse (big buttons: Country with flags, then Voice, then Singer with photos, then Songs with YouTube thumbnails), Now Playing, Me. Songs are listed alphabetically by title. On Now Playing, tap an arrow to move a song one place and hold it for 3 seconds to send it to the top or the bottom.
- **Waiting for the host.** Stage shows the QR before the host presses Start the party (browsers need a tap to go fullscreen and play), so guests can join and queue early. Remote shows "Waiting for the host to start" until the host-only `started` flag is set.
- **Optimistic UI.** "Added" shows at once; the write reconciles on the next snapshot.
- **iOS Safari** has no install prompt, so Remote shows a one-time "Add to Home Screen" tip; joining by QR works the same as on Android. iOS has no share-target, so iPhone guests copy the link in YouTube and tap Paste.

## Realtime room and pairing

A party is one Firestore document, `rooms/{code}`, that Stage and every phone listen to. Stage is the only device that drives the player; phones change the Now Playing list through transactions that security rules check. Firestore suits this because its free Spark plan meters operations (50K reads, 20K writes a day) rather than capping connections; the Realtime Database's free tier stops at 100 simultaneous connections ([Firebase pricing](https://firebase.google.com/pricing.md.txt)).

### Room document

```ts
interface Room {
  code: string;              // "KQ7M", 20-letter alphabet without lookalikes (0/O, 1/I)
  hostUid: string;           // host's Google UID; also owner of the library
  libraryVersion: number;    // phones reload the library when this changes
  singers: Record<string, { name: string; avatar: string; joinedAt: number }>;
  queue: QueueItem[];        // Now Playing, in play order
  counts: Record<string, number>;  // queued songs per guest, checked by rules
  history: { songId: string; singerUid: string; endedAt: number }[]; // last 50
  now: null | { itemId: string; state: 'playing' | 'paused' | 'next-up';
                startedAt: Timestamp; offsetSec: number };
  control: null | { cmd: 'skip' | 'pause' | 'resume' | 'seek'; arg?: number; seq: number; by: string };
  settings: { rotation: 'fifo' | 'round-robin'; maxPerGuest: number; open: boolean }; // new rooms start as 'fifo'
  banned: string[];
  started: boolean;          // Stage's Start the party was pressed; phones say "waiting for the host" until then
  rev: number;               // rules require rev == old.rev + 1
  expiresAt: Timestamp;      // 12 h after last activity
}
interface QueueItem { id: string; songId: string; singerUid: string; addedAt: number;
  source: 'library' | 'link';
  meta?: { title: string; channel: string; durationSec: number } }  // link items only
// the join key from the QR is stored hashed in rooms/{code}/private/keys
```

Library items carry only the song ID; phones look up title, singer and duration in their cached library. Link items also carry title, channel and duration from YouTube, since they are not in the library.

### Keeping reads low

- **No progress ticks.** Stage writes only state changes. Phones compute the playhead from `startedAt + offsetSec`.
- **No heartbeat.** If a song should have ended more than 60 seconds ago and `now` has not moved, phones show "Stage is offline".
- **Commands, not remote control.** The host's phone writes `control`; Stage applies it and clears it in the same write that updates `now`.
- **Library loads once.** A guest reads the library (1 index document plus 1 to 3 chunk documents) only when `libraryVersion` differs from its cache.

Budget check: a 3-hour party with 15 phones and 45 songs costs about 250 writes and 4,000 reads, library loads included. The free tier covers about 12 such parties a day per deployment.

### Pairing and joining

1. **Host opens Stage** and signs in with Google (once per device). Stage claims a random code in `codes/{code}` with a transaction, creates the room and shows a QR for `https://<site>/r/KQ7M#k=<joinKey>`. The key is in the URL fragment, so it never reaches a server.
2. **Guest scans.** Remote signs in anonymously, asks for a name and avatar, and joins by presenting the key, which rules check.
3. **Typed code** works only if the host set the room to open.
4. **Host's phone.** When the host opens the same link signed in with Google, rules recognize `hostUid` and the phone gets host controls. No extra QR is needed.
5. **End party.** The host taps End. As a backstop, Stage deletes the host’s own expired rooms when it starts.

## Identity and storage

The host signs in with Google; guests are anonymous Firebase users and never see a sign-in screen. Data sits in four places, and the host owns all of it.

| Store | Where | What | Lifetime | Readable by |
| --- | --- | --- | --- | --- |
| Library | Firestore `libraries/{hostUid}` and its `chunks` | Songs, lists, taxonomy | Until the host deletes it | Guests in the host's room; written by the host only |
| Room | Firestore `rooms/{code}` | Now Playing, singers, history, settings | 12 h after last activity | Room members |
| Device cache | IndexedDB on each device | Cached library by version; in Studio, the AI inbox and API keys | Until browser data is cleared | That browser |
| Backup | Host's Google Drive `appDataFolder` | Dated JSON copies of the library, without channel names and lengths | The newest 10 | The host only |

### Library layout in Firestore

One document per song would cost one read per song for every guest, so 2,000 songs times 15 guests would be 30,000 reads a party. The library is instead packed into a few large documents:

- `libraries/{hostUid}`: the index. Holds `version`, `chunkCount`, `artistChunkCount`, the taxonomy, the host's lists and a few counts.
- `libraries/{hostUid}/chunks/{n}`: up to 500 songs each. A song is under 700 bytes, so a chunk is under 350 KB, well under Firestore's 1 MiB document limit. The index also records `songCount`, and a library may have at most 100 chunks.
- `libraries/{hostUid}/chunks/artists-{n}`: up to 1,000 singers each. They sit under `chunks`, so the same security rule covers them. The index records `artistCount`.

**Singers.** A singer is stored once, and songs point to singers by id:

```ts
interface Artist { id: string; name: string; aliases?: string[]; country?: string; image?: string }
interface StoredSong { id: string; title: string; artistIds: string[]; credit?: string; /* tags and YouTube data */ }
```

- The id does not change when the singer is renamed. A duet lists both ids and is still one song.
- `credit` keeps how a song names its singers when it says more, such as "Queen feat. David Bowie".
- After loading, `core/artists.ts` joins the singers to the songs in memory (`artist`, `country`, `artistImage`), so search and the screens work on one object per song. Changing a singer's country or photo changes it on all their songs.
- Studio's **Edit singer** changes a singer's name, other names, country and photo once for all their songs. The Add and Edit song forms can give a song more than one singer. The AI curator names each singer of a duet separately (`artist`, then `otherArtists`).
- A singer with no songs left is dropped. The JSON export holds `artists`, `songs` and `lists`.
- Libraries, cached copies and JSON files from before this are joined by singer name as they are read (the most common spelling, the first country and photo found). The next publish stores them the new way. Phones and TVs still running an older version of the app cannot read it until they reload.

A guest reads the index plus the chunks, once per library version. Studio edits rewrite only the chunks that changed, then bump `version` in the same batch.

**How a phone or Stage loads it (Phase 5a).** The library belongs to a host, so it is loaded with the host's uid: the room's `hostUid` on a phone (after it has joined), the signed-in host's own uid on Stage.
1. Read the index (1 read). If its `version` equals the copy cached in IndexedDB on this device, use the cache: no chunk reads.
2. Otherwise read the chunks, check that none is missing and the song count matches the index, cache the result and use it.
3. If Firestore cannot be reached, or a chunk is missing, use the cached copy if there is one.
4. If the host has no library document yet, or rules do not allow reading it yet (permission denied), use the bundled starter songs. This keeps the site working before a host has published a library.
5. Songs whose YouTube data is more than 30 days old are left out, whatever the source.

The cache is plain IndexedDB (one record per host), not Dexie. Search runs in memory on the phone over the loaded songs, as before.

**Who may read and write.** Any signed-in user may read a library by its id, because guests are anonymous and rules cannot tell which room a guest is in for a document outside the room. Nobody can list libraries or chunks. Only a listed host may write, and only their own library. The library holds public YouTube video IDs and tags, nothing personal.

**Seeding locally.** `npm run seed:library -- <hostUid>` writes the starter songs into the local emulator (never the live project). Putting a library into the live project is done from Studio's JSON import in Phase 5b.

### Identity flow

- **Host:** Google sign-in through Firebase Auth (`signInWithPopup`, or `signInWithRedirect` on iOS Safari). The same account works on the TV, laptop and phone.
- **Who may host:** signing in with Google is not enough to create a party. The owner lists each host by hand: a Firestore document `hosts/{uid}` with `enabled: true`, made in the Firebase console. Rules check it on every party creation. Clients cannot write or list `hosts`; a user may read only their own entry, so Stage can show "not allowed to host" and not retry codes. See `docs/firebase-setup.md`.
- **Guest:** `signInAnonymously()` on first visit, cached so a reload keeps the same singer.
- **A dead stored login is dropped.** Firebase remembers the signed-in user between visits. If it can no longer renew that login (the Auth emulator was restarted, or an account was deleted or disabled), the SDK can leave the user "signed in" while every request fails, and Firestore says "client is offline". At startup the auth adapter asks for a token and signs the user out if Firebase reports the login dead (`auth/invalid-refresh-token`, `user-token-expired`, `user-disabled`, `user-not-found`, `invalid-user-token`). A phone that is merely offline keeps its login. The app is not told someone is signed in until this check is done (at most 8 seconds).
- **Drive backup:** asked for separately in Studio, with the narrow `drive.appdata` scope. That gives a hidden per-app folder and no access to the host’s other files.
- **API keys** (YouTube and the AI's) are typed in Studio and stored only in that browser's IndexedDB. They are never written to Firestore or sent anywhere but the API they belong to.

### Backup and restore

The host connects Google Drive on Studio's Import / Export tab. After that, each **Publish** saves a dated copy of the library to the app’s hidden folder in the host’s Drive (`appDataFolder`), and **Back up now** saves one on demand. The newest 10 are kept. A failed backup never stops publishing.

**Restore** picks a copy and loads it as unpublished changes, which the host checks and publishes. A copy leaves out YouTube's channel names and video lengths, so it can be kept past 30 days; after a restore Studio asks for a refresh, which fills them in. The same copy loads through **Import / Export**, and a host without Drive can still download and import JSON.

Access uses Google Identity Services with the `drive.appdata` scope: the app reaches its hidden folder and nothing else. The host cannot browse the copies in Drive, and removing the app or its hidden data there deletes them. It lasts about an hour and is not saved, so a Google window may flash up on Publish. It needs `VITE_GOOGLE_CLIENT_ID`; without it the backup section is left out.

## Hosting, CI/CD and free-tier budget

The system runs on free tiers only: GitHub Pages and Actions, Firebase Spark, the YouTube Data API default quota, the Gemini API free tier (Claude and OpenAI are paid options), and the host's own Drive. There are no servers to patch; the only backend logic is Firestore security rules.

### Free-tier budget

| Service | Free allowance | Party-scale use | First limit to hit |
| --- | --- | --- | --- |
| GitHub Pages ([limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)) | 1 GB site; 100 GB/month soft bandwidth | App about 300 KB gzipped, cached by the service worker | Not a concern |
| Firestore, Spark plan ([pricing](https://firebase.google.com/pricing.md.txt)) | 1 GiB stored; 50K reads, 20K writes, 20K deletes a day | About 4,000 reads per 15-phone party | Reads, at about 12 parties a day per deployment |
| Firebase Auth | 50K monthly active users | One host account, anonymous guests | Not a concern |
| YouTube Data API ([quota](https://developers.google.com/youtube/v3/determine_quota_cost)) | 100 searches a day; 10,000 units a day for other calls | Studio only; guest links use no Data API quota | Searches: about 100 new AI-curated songs a day |
| Gemini API ([rate limits](https://ai.google.dev/gemini-api/docs/rate-limits)) | Free tier, limits per project | A few hundred requests per build session | Daily requests on a very large build |
| Google Drive | The host's own storage | Library snapshots of a few hundred KB | Not a concern |

Each host can also deploy their own copy (fork the repo, create a Firebase project, add keys), which gives every host their own free quotas.

### Pipelines

```text
.github/workflows/
  ci.yml       on PR:   typecheck, Vitest, Playwright against the Firebase emulator
  deploy.yml   on main: build, publish to Pages
```

- **Rules are deployed by hand**, by the owner, after reviewing them (`firebase deploy --only firestore:rules`). GitHub holds no database login.
- **Public config, locked down.** The Firebase web config is visible in the bundle by design. It is restricted by HTTP referrer to the site's domain, and Firebase App Check (reCAPTCHA Enterprise, off until a site key is set) makes scripted abuse harder.
- **Releases.** The service worker shows "New version, tap to refresh". Stage never reloads mid-song; it updates during a "Next up" card.

### Hosting caveat

GitHub Pages is not meant for commercial sites or software-as-a-service. That is fine for a personal or community project. If the product is ever sold, the same static build moves to Cloudflare Pages or Firebase Hosting with only the deploy step changed.

## Security and privacy

With no server code, Firestore security rules are the security boundary. The curated-only design shrinks the attack surface: guests can do one thing, add a song from the host's library to Now Playing.

| Threat | Control |
| --- | --- |
| Stranger guesses a room code | Joining needs the 8-character key from the QR, unless the host opened the room. Rules compare it with a hash stored in a host-only document. |
| Guest adds an unsuitable video by link | The host can turn links off or lower the length limit. Remote refuses videos YouTube says do not exist or cannot be embedded, and trims a link's title to size. Stage skips a link song that will not play or is longer than the limit, and the host can skip and ban from their phone. Rules cannot police the title inside the queue. |
| A stranger signs in with Google and creates parties | Rules require a `hosts/{uid}` document with `enabled: true` for a code claim, a room and its key hash. The owner adds and removes hosts in the console. Running parties are unaffected. |
| Guest floods Now Playing | A guest write may add at most 1 item, must bump `rev` by 1, and must keep `counts[uid]` at or under `maxPerGuest`. |
| Guest skips other people's songs | Only the host's UID may write `control`, with one exception: the singer of the song playing now may write a skip that names that song. Rules check the singer, the song and that nothing else changes. Reordering and removing waiting songs is open to every guest (guests are trusted). |
| Guest edits the library | Library documents are writable only by `hostUid`. |
| Leaked API keys | YouTube and AI keys live only in the host's browser. The Firebase web config is public by design and protected by referrer limits and App Check. |
| Unwanted guest | The host removes them and adds the UID to `banned`; rules reject further writes. |

### Privacy

- **Guests leave no trace.** A room holds display names, emoji avatars and song IDs. It expires 12 hours after its last use, and is deleted when the host ends it or next opens Stage. No emails or real names.
- **The host's data stays the host's.** The library sits under the host's UID; backups go to the host's own Drive with a scope that sees only the app's folder.
- **AI requests** send only song titles, singers and the host's request text, never guest data.
- **Privacy-enhanced embeds.** The player loads from `youtube-nocookie.com` through the IFrame API's `host` option.
- **No third-party analytics.**

## Risks and open questions

The main risks now sit in curation, not in the party: AI suggestions that are wrong, karaoke videos that stop embedding, and YouTube's data-storage rules.

### Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| AI suggests songs that don't exist or picks the wrong video | Bad entries in the library | AI never supplies video IDs; YouTube responses do. Every pick is verified and previewed in the review inbox before it goes live. |
| Karaoke videos get removed or stop embedding | Songs fail mid-party | Stage auto-skips them; Studio’s check marks them broken and the AI curator offers replacements. |
| Stored YouTube data goes past the 30-day refresh rule | Breach of YouTube's developer policies | Studio asks for a refresh after 25 days. There is no nightly job, so a host who stays away can go past 30 days. |
| Search allowance (100 a day) slows large AI builds | A 500-song build takes several days | Most hosts need well under 100 new songs a day; a host who needs more adds their own API key. |
| Gemini free-tier limits change | AI curator slows or stops | Manual curation always works, and the reports need no AI. |
| Ads interrupt songs | Worse than paid apps | "Next up" card absorbs the break; a YouTube Premium account signed in on Stage removes them. |
| Smart-TV browsers lack features | Stage sleeps or won't load | Legacy build; recommend a laptop, mini-PC or Android TV box with Chrome. |

### Parked

- **Channel pool.** Pre-load the uploads of the host's favorite karaoke channels (1 quota unit per 50 videos) so the AI curator can match songs without spending searches, and prefer consistent karaoke versions. Revisit if 100 searches a day proves too slow for library building.

## Build plan with Claude

Build in seven phases, each ending in something you can run. Claude Code writes and tests the code; you create the accounts, hold the keys and review each phase before the next. Phase 4 is the first real party test, and every later phase keeps that party working.

### How to work with Claude

- **Use Claude Code in the repo.** It can read the code, run the tests and the Firebase emulator, and fix what fails, which a chat window can't.
- **Give it the design.** Export this doc as Markdown to `docs/architecture.md`. Add a short `CLAUDE.md` at the repo root: what GuestLight is, the stack, the folder layout, "core/ stays free of React and Firebase", and how to run tests.
- **One phase per session.** Ask for a plan first, approve it, then let it build. End each session with tests passing and a commit.
- **Test against the emulator.** Claude works against the Firebase Emulator Suite, never your live project, so it can't break real data.
- **Keep secrets out of chat.** Keys live in `.env.local` (git-ignored) and GitHub secrets. Tell Claude the variable names, not the values.
- **Review the risky parts yourself:** `firestore.rules`, anything touching keys, and the YouTube player rules (nothing over the video).

### Phases

1. **Accounts and keys (you, about 1 hour).**
   - GitHub repo with Pages enabled (GitHub Actions as the source).
   - Firebase project on the Spark plan: turn on Google and Anonymous sign-in, create Firestore, register a web app.
   - In the same Google Cloud project: enable YouTube Data API v3 and create a browser key restricted to your Pages domain and `localhost`; set up the OAuth consent screen with the `drive.appdata` scope.
   - Gemini API key from Google AI Studio, for your own testing.
   - Install Node LTS and Claude Code.
   - Done when: every key is in `.env.local` and nothing is committed.
2. **Scaffold (Claude).**
   - Vite + React + TypeScript, React Router with `/stage`, `/r/:code`, `/studio`, `vite-plugin-pwa`, Zustand, Vitest, Playwright, Firebase emulator config.
   - `ci.yml` and `deploy.yml` from the Pipelines section.
   - Done when: a placeholder page is live on GitHub Pages and CI is green.
3. **Core logic (Claude, test-first).**
   - `core/`: model types, round-robin rotation, room commands, library filters and artist normalization, YouTube link parsing (watch, youtu.be, m., Shorts).
   - Done when: unit tests cover rotation fairness, limits per guest and every link format.
4. **Party MVP with a starter library (Claude, then you test).**
   - Room sync over Firestore, security rules with emulator tests, QR pairing and join key.
   - Stage: player, "Start the party" unlock, Next up card, auto-play and auto-clear, wake lock.
   - Remote: join, Find tab over a hard-coded 30-song JSON library, Now Playing with place and ETA, host controls on the host's phone.
   - Done when: a real test on your TV with three phones runs 10 songs without anyone touching the TV.
5. **Real library, lookups and guest links (Claude).**
   - Chunked library in Firestore with version bumps; Remote caches it in IndexedDB.
   - Lookups: search, By Singer, By Language, By Genre, By Decade, Duets, host lists.
   - Studio basics: add by link, tag, lists, CSV and JSON import and export, broken-song list.
   - Guest Paste a YouTube link flow, with the checks and host settings from the doc, and Guest picks in the Studio inbox.
   - Done when: you build a 100-song library by hand and a guest adds a song by link.
6. **AI curator (Claude).**
   - `Curator` port with Gemini, Claude and OpenAI adapters; JSON schema for suggestions.
   - Search per suggestion, verify with `videos.list`, review inbox with preview and bulk approve, gap and tidy reports.
   - Done when: "20 OPM love-song duets" lands 20 reviewable songs in the inbox, with no invented video IDs.
7. **Compliance, backup and hardening (Claude, you review).**
   - 30-day refresh from Studio. (Refresh from Stage and a nightly `refresh.yml` were dropped.)
   - Stage deletes the host’s expired rooms. (A nightly `prune.yml` was dropped, so GitHub needs no database login.)
   - A privacy page at `/privacy`. Its contact is the deployer’s own (`VITE_PRIVACY_CONTACT`).
   - Drive backup and restore.
   - App Check, referrer-restricted keys, size limits in rules, ban list.
   - Legacy build and a test pass on the TV browsers you own.
   - Done when: the launch checklist (`docs/launch-checklist.md`) passes, covering the YouTube minimum-functionality rules, quota alerts and a short privacy page.

### Starter prompt for each session

```text
Read docs/architecture.md and CLAUDE.md. We are on Phase N: <name>.
Propose a short plan (files, tests) and wait for my OK.
Then implement it, run the unit tests and the emulator tests, and fix failures.
Keep core/ free of React and Firebase. Don't touch .env.local or real Firebase data.
End with a summary of what changed and what I should test by hand.
```
