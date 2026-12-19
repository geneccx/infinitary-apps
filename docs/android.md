# Infinitary on Android

The Android app is the second phone app beside the iPhone and iPad app (`docs/ios.md`), built from INF-10335's approved plan.
Like the iPhone app, it is a view of a computer, not a separate first mate or a place that runs work: it reads a computer through the published connection contract (`docs/contract.md`, `docs/connection.md`).
Its code lives in `android/`, which Phase 0 adds, and it reaches parity with the iPhone app in four phases, each ending at a gate the crew checks before the next phase starts.
Each iPhone check has an Android counterpart in `ANDROID_PARTS`.

Each piece of this work is either an app change, which every Infinitary user meets, or a repo rule, which changes only how this project is built, checked and released.
The Android app, the desktop's knowledge of an Android phone and the phone generators' Android outputs are app changes.
The written rules, the Android lane in CI and the Play release workflow are repo rules.

## The rules both phone apps keep

The captain's phone principles hold on both phone apps (`docs/principles.md`):

- The phone apps add no feature the desktop app lacks unless the captain approves it first; the approved exceptions below hold on both.
- The center crew animation changes on the desktop app, the iOS app and the Android app in the same change.
- VoiceOver, TalkBack and other accessibility work waits until the captain asks for it.
- A phone change edits both apps together, or its story explains why one needs no edit ([The two phone apps stay equal](principles.md#the-two-phone-apps-stay-equal-captain-2026-12-07)).

### Approved exceptions

Each feature the captain approved for the iPhone beyond the desktop has an Android form, built in Phase 3, except the sample, which Phase 1 builds so Play's reviewers can see the app without a computer:

| iPhone | Android |
| --- | --- |
| The Home Screen widget (`docs/ios.md`, "The Home Screen widget") | A home screen widget in Jetpack Glance that shows the same record: waiting and working totals, up to four waiting cards and up to three working tasks, with the same `infinitary://open/...` links. |
| Shortcuts: Message your first mate, Check what's waiting and Open a waiting card (`docs/ios.md`, "Shortcuts") | The same three actions as app shortcuts, with the same send limits and the same answers when the computer is out of reach. |
| The sample (`docs/ios.md`, "The sample") | The same sample cards and tasks on the first screen, before the phone joins a computer. |
| Swipe to decide (`docs/ios.md`, "Cards on the phone") | The same switch under Settings, Appearance, deck, throws, menu and 4-second hold, under the same safety rules ("Swipe to decide"). |

## Phases

| Phase | What it builds | Where people get it | Gate |
| --- | --- | --- | --- |
| 0 · Foundations | The desktop recognises an Android phone; the phone generators write the Android app's files; the Android lane in CI; these rules; an answer on issue #201 | Nowhere yet | A bare app builds, runs its logic tests and takes its pictures in CI |
| 1 · MVP | Joining by camera code, pasted link, `infinitary://join` and nearby computers; Home cards with answers, replies, threads and drafts; Tasks, Activity, Stop, Steer and Continue, and the project filter; the message box with photos; the crew scene; 11 languages, themes, color themes and text size; Settings basics; compact and wide layouts and a hardware keyboard; the sample | Google Play's internal track, then a closed test | Every Phase 1 journey passes, the emulator tiers' five shapes run their parts and the crew scene within their frame budgets ("The emulator tiers"), Play's pre-launch report shows no crash or ANR, and an install from the internal track joins a computer |
| 2 · Away from the computer | Card alerts through Firebase Cloud Messaging, sealed end to end; several computers; joining by address over SSH; Tailscale inside the app; panels, files on cards, take over and secrets approvals; Google in Settings; updating the computer | The closed test | Alerts arrive on an emulator held idle in Doze, and the relay sees only sealed bytes |
| 3 · Parity | The widget and app shortcuts; every Settings page; tablets, foldables and stylus; the Play listing in 12 languages | Google Play production, on the captain's ask | Every Android part passes on its assigned shapes at one version, the parity ledger is empty, and the phrase check passes |

Phase 2 and Phase 3 each start with a plan of their own, which the captain approves before its building starts.
The crew builds Phase 0 and Phase 1; outside contributors take later parts the crew lists as open for them (the captain's community answer on INF-10335).
Android 10 is the lowest version the app supports.

## Architecture

The app is native Kotlin with Jetpack Compose screens and Material 3 components (the captain's toolkit answer on INF-10335).

- **The kit.**
  The iPhone's `InfinitaryKit` is ported to plain Kotlin: the session (hello, replay and catch-up, frame parts, pings, silence watch, dial rounds and reach states), pinned TLS 1.3 with a client certificate, the push seal and the task rules.
  The phone's private key stays in Android Keystore, in StrongBox where the phone has it.
  The kit's tests replay the same fixtures the iPhone kit reads, so both phones read the computer alike.
- **Generated parts.**
  Each phone generator (`generate-phone-contract.ts`, `generate-phone-theme.ts`, `generate-phone-scene.ts`, `generate-phone-conversation.ts`, `generate-phone-cards.ts`, `generate-phone-settings.ts` and the phone's message files from `generate-messages.ts`) writes an Android output beside its iPhone one, and `pnpm check` holds both fresh.
  Words go to `strings.xml` with plurals in every catalog language, Arabic right to left.
- **Cards and panels.**
  Card and panel bodies run the generated card runtime in a sandboxed Android System WebView, with a page for the card shown and its neighbours, capped by the phone's memory class.
- **The crew scene** is described below.
- **The app icon.**
  `res/mipmap-anydpi/ic_launcher.xml` is an adaptive icon in two vector layers drawn from the design skill's `assets/app-icon.svg`: the navy tile with its glow behind, the rings and dots in front.
  The front layer is also the one Android tints for themed icons, so every part of it stays opaque.
  Every Android version the app supports draws adaptive icons in its own shape, so there is no PNG and no separate round icon.
  After the art changes, edit both layers to match; `AppIconTest` reads the icon the installed app names, as a launcher does, and holds it to the iPhone's.
- **The device system.**
  The desktop knows an Android phone as its own device system in the connection contract, through a named contract change that keeps older views reading a phone (`docs/contract.md`).

### Joining

A phone joins a computer five ways, each ending in the same join link: scanning the code under A phone in the computer's Devices with the camera (CameraX frames read by ZXing), pasting that link, opening an `infinitary://join` link, picking a computer that announces `_infinitary._tcp` on the network (Android's network service discovery), which then asks for its link, or joining by its address (below).
The join keeps the iPhone's order: a pinned `GET /connection` that must answer 426, then one `POST /pair` that is never retried, so a pairing the computer may already have taken is never sent twice.
Every request rides TLS 1.3 through OkHttp with the app's own trust manager, which accepts only the computer key pinned in the link, and its own key manager, which presents the phone's certificate.
The phone's P-256 key is made once in Android Keystore, in StrongBox where the phone has it and its trusted environment otherwise, and the phone names its system `android` when it joins.
The joined computers are saved in the app's no-backup folder, so a backup or a move to a new phone never carries one along.

### Several computers

One phone keeps every computer it joined and shows one at a time, as the iPhone does (`docs/ios.md`, "Several computers"), and a computer is named by its pin, so joining one again replaces its record.
`JoinedStore` keeps the list in one file, `kept.json`, written whole and renamed into place, with the shown computer first and the others in the order they last showed; a phone that joined one computer before reads its `joined.json` as that computer, shown, until the first save replaces it.
Your computer, from Settings, Ctrl+I or the reach line while out of reach, lists the computer shown with Leave, or Forget while it is out of reach, the other kept computers, and **Add another computer**, which opens the first screen's ways in (scan, paste, join by its address and nearby) with Cancel back to the computer shown; an `infinitary://join` link opened while a computer shows opens the same screen.
A press, or Enter on the focused row, closes the sheet and shows that computer: the phone never switches by itself.
Each time Your computer opens, the app comes to the front or the network changes, the phone sends each other kept computer the pinned `GET /connection` a join sends first, which opens no session, and marks the ones that answer 426 as Answers now and the rest as Not answering from here.
Each kept computer keeps its own session while the app runs, so its cards and card drafts wait for it while another shows, and its own tab, open record and message draft, kept by its pin; only the shown computer's connection stays open.
Leave and Forget act on the computer their question named; forgetting the shown one shows the computer shown most recently next, or the first screen when none is left.
A computer that removes the phone is forgotten alone: while another is kept, that one shows with a line saying the removed one removed this device; otherwise the removed screen shows as before.
A first mate moved to another computer (`docs/devices.md`, "Moving the first mate") is followed as the iPhone follows it (`PhoneHomeMove`): each welcome names its home's number, a phone keeps the highest it heard and refuses a welcome with a lower one, and the live frame `inf:home:moved` with a higher number puts the new home's addresses first, keeps the old ones behind them and the same pinned key, and ends the connection so the next dial reaches the new home.
`PhoneHomeMoveTest` checks that rule on `PhoneHomeMove` across every sequence of up to four welcomes and moves, and two of its examples check that the session refuses a lower welcome and follows a move.
The Settings button tells TalkBack the computer shown and its reach, as Your computer's row in Settings reads, such as Test Mac mini · Live.
The `homes` part (`HomesJourney`) joins the test home and a second real home (`tests/helpers/phoneSecondHome.ts`) by its pasted link, checks each shows only its own cards, follows the other computer's mark as its home goes offline and back with no switch, switches with Enter, keeps both through a relaunch and leaves each in turn to the first screen; `PhoneKeptMacsTest` checks the list's order across every sequence of up to five joins, shows and forgets of three computers, and `JoinedStoreTest` the saved list and the move from `joined.json`.

### Joining by its address

**Join by its address** on the first screen signs in to a computer over SSH, as the iPhone's does (`docs/ios.md`), for a computer the phone cannot scan or reach by its announcement.
The sheet takes an account and computer, such as `kun@studio`, and an optional port, 22 unless said; under them it lists the computers on this network announcing `_ssh._tcp` (Android's network service discovery, at most 32), each filling the whole address once the account is typed, and only on the person's yes it tries each other address of the phone's own private IPv4 network on its Wi-Fi or Ethernet, never cellular or a VPN (at most the 254 around it) on port 22 for an `SSH-` banner, 24 at a time.
The phone signs in through JSch (`com.github.mwiede:jsch`), a pure Java SSH client, with Bouncy Castle for its X25519 and Ed25519, which Android's Java does not name.
Its own SSH key is a second P-256 key in Android Keystore (`PhoneSshKeys`), in StrongBox where the phone has it, that signs there and never leaves it; JSch asks it for each signature, and its public line, `ecdsa-sha2-nistp256 … infinitary-phone`, is what the computer's `authorized_keys` holds.
A computer's key is trusted on first use: the first sign-in stops before anything is sent and shows its `SHA256:` fingerprint, and only the person's Trust keeps it, by address and port, in `TrustedHomes.json` in the no-backup folder; a kept key is never replaced, and any other key there stops the sign-in.
Signed in, the phone runs only the generated `PhoneSSHCommand` (`src/shared/phoneLink.ts`), which asks the open Infinitary there for a one-use phone link, and joins with that link, the typed address first at the link's port; the link is never shown.
When the computer does not let the key in and takes a password, the person types it once: the phone signs in with it only to run the generated command that appends its key line to `authorized_keys`, keeps none of it, and signs in with the key again; Copy this phone's key puts the same line on the clipboard instead.
Only the attempt on the sheet acts on its sign-in's answer, so Cancel or a new attempt makes an earlier answer change nothing.
The app targets Android 16 (API 36), where `INTERNET` covers the local network; targeting Android 17 (API 37) needs `ACCESS_LOCAL_NETWORK` declared and asked for at run time before the list, the sweep or a sign-in to a local address works, and its refusal then gets words of its own, as the iPhone's Local Network refusal has.
The `address` part (`AddressJourney`) signs in to the test home's own OpenSSH server, reached from the emulator at 10.0.2.2, through the sweep's yes, Not this one, Trust, a wrong password and the copied key; `SshJoinTest` runs every refusal against an SSH server in the test, `SshSweepTest` the network a sweep tries, and `AddressJoinStepsTest` checks the two rules above on every sequence of up to seven taps and answers.

### Tailscale in this app

The computer's page in Settings ends with **Tailscale in this app**, off by default, as the iPhone's does (`docs/ios.md`, "Tailscale in this app"; `TailscaleSection`, `PhoneTailscaleController` in the kit).
Turning it on joins the person's Tailscale network from inside Infinitary with an embedded Tailscale device (`android/tailscale`, `tsnet` in user space, BSD-3-Clause, with Tailscale's log upload compiled out), so a phone needs neither the Tailscale app nor Android's one VPN slot.
Sign-in opens Tailscale's own page in a Custom Tab, never a typed key, and names the device `infinitary-` plus the phone's name; its state lives in the app's no-backup folder, `InfinitaryTailscale`, so a backup or a new phone never carries the device along.
A person without an account sees that a free Tailscale account is needed with a link to `https://login.tailscale.com/start`, and an expired key shows **Sign in again**.
Tailscale's coordination server still learns device names, addresses, and when devices are online.
The device runs while the app is in front and stops 30 seconds after it leaves, unless a sign-in page is open over it.
The dropped-messages job ("Card alerts") also dials through it while it reads the kept computers with the app closed, and stops it when the reads end.
On an ABI the library is not built for (32-bit x86), the section says Tailscale is not available on this phone.

The app looks for computers on this network (`_infinitary._tcp`) while it is in front, as the iPhone does: the joining screen lists them, and a joined phone tries their addresses beside its saved ones, with the same pinned key, so a computer whose address changed is found without a new link.
Your computer names the address the connection in use was dialed at (`PhoneSession.reachedAddress`).
Coming back to the app, a kept connection must answer a ping sent after the return within the next ping's interval plus `REOPEN_ANSWER_MS`: anything already on its way only starts that wait again.
One that stays quiet is doubted, never cut at once: the phone dials a replacement and cuts the kept connection only once the replacement opened, unless the kept one is heard first.
OkHttp fails a socket whose pong is later than its next ping, though on a slow path the pong waits behind a long answer, so the phone's socket takes that deadline away (`OkHttpPhoneSocket`) and the session's own silence watch alone decides.
`PhoneSessionTest` holds the return's rule over every order of an earlier frame, a ping's answer and the replacement; `PhoneWeakLinkTest` holds the iPhone's weak link checks against a real test home through its relay, which slows, stalls and drops the path, and the check's plain JVM tests skip it.
A dial round dials saved and nearby addresses directly first; when Tailscale in this app is on, it asks for the device's loopback SOCKS5 port after a 1.5 s lead (`PhoneTailscaleRoutePolicy.TAILSCALE_LEAD_MS`), waiting for a starting device until the round's 10 seconds end, and dials the computer's Tailscale addresses (`100.64.0.0/10` or `.ts.net`) through it; the first to open wins.
The SOCKS5 port is shared by every app on the phone, so the device asks for the user `tsnet` and a password made for each start, which `PhoneSocks5Sockets` sends; TLS 1.3, the phone's client key and the computer's pinned key ride inside it unchanged.
When connected through it, the reach line reads **Live over Tailscale**.
A join by link that fails before any route answers its preflight, from a link carrying a Tailscale address while Tailscale in this app is not running, offers **Turn on Tailscale in this app** under the error, which turns it on, opens the sign-in when needed, and retries the unspent link once the device runs; a link whose preflight answered on any route is never sent again, through Tailscale or otherwise (`PhoneTailscaleJoin`).
Coming back from the sign-in page without signing in, while no computer is kept, turns it back off and forgets the link.

The phone tells the computer it shows whether it is on Tailscale (`PhoneTailscaleReporter`; `docs/devices.md`, "Who is on Tailscale"): whether Tailscale in this app runs, and whether the phone holds an address in `100.64.0.0/10` on a VPN tunnel interface (`tun*`), which only the Tailscale app gives it.
It sends `inf:devices:phone-tailscale`, a read, so a view-only phone sends it too, at each welcome of a computer whose welcome lists `phone-tailscale`, then again whenever its reading changes, looking every 15 seconds, and nothing while the device is still starting.
`PhoneTailscaleTest` and `TailscalePairingTest` in the kit hold the status mapping, the address rule, the dial round's lead, the report, and the never-twice join rule: every combination of the direct join's outcome, whether its preflight answered, whether Tailscale is on and running, the link's addresses and the Tailscale pairing's outcome, and, through the real transports, a link whose direct pairing reached the computer and then broke; the `tailscale` part (`TailscaleJourney`) joins the test home through a stand-in device (`PhoneTailscaleStandIn`) whose SOCKS5 port is real, and checks the offer, Live over Tailscale, the device list, the section's states and a direct route winning over Tailscale.

### The sample

The first screen says the app works with Infinitary on a computer, links the downloads page, and offers **Look around a sample**, which opens a made-up computer, as on the iPhone (`docs/ios.md`, "The sample").
`PhoneSampleHome` in the kit answers the same connection a joined computer answers, in this process, through a `PhoneSocket` that stands in for the pinned WebSocket; the app's own views draw its cards, tasks and Activity.
Its words are the catalog's `phoneSample*` messages in the phone's language, its data is the iPhone's three cards and four tasks, and it dials nothing and keeps nothing: no key in Android Keystore, no saved computer, no notification ask and nothing in the home screen widget, which keeps saying no computer is joined.
Answering a card takes it off the stack and moves its task to Done; a reply under a card joins its thread; a message to the first mate gets one fixed reply saying it stayed on the phone; a started task's Crewmate tab reads an empty session; any other ask is refused with a line saying the sample cannot do it.
A line under the bar says it is a sample with **Leave the sample**, Settings' Your computer row reads Sample computer · Sample, and Your computer shows only the sample with the same control, which has focus as the page opens from a keyboard, while Enter or Space on the sheet itself leaves after a tap has put the phone in touch mode; leaving, or joining a computer, returns to the first screen, and opening it again starts over.
The first screen itself holds focus as it opens, so a hardware keyboard's first Tab rings the downloads link, then the three ways in (scan, paste and join by its address) and the sample row.
Each way in and the sample row, here and under Add another computer, ends in a Settings row's arrow (`RowChevron`), which points the way a line reads: right, and left in a right-to-left language such as Arabic, as the iPhone's row chevron does; `PhoneScreensTest` reads each arrow's way from the drawn pixels in English and Arabic.
Play's reviewers open the sample from the first screen, since the app needs no sign-in.
The `sample` part (`SampleJourney`) drives it from the first screen, by keys, through a message, a card, Tasks, a refused move, a task's Crewmate tab, Activity, Settings and both ways out; it reads the downloads link's address without visiting the site.

### Home

Home is the row of cards: one card shown with its neighbours' edges beside it and a pager under it.
A computer whose first mate has not had its first turn shows the stage greeting on the empty Home stage, read from `inf:app:first-run` (`PhoneFirstRun`, `StageGreeting.kt`), as the iPhone does (`docs/first-launch.md`, "The stage greeting"): a starter's press, or Enter once Tab reaches it, puts its words in front of anything typed in the message box and focuses it, sending nothing.
Each card's body runs the generated card runtime in its own Android System WebView page, served from the app's assets with no network; the card shown keeps its page, and its neighbours keep theirs only on a phone whose memory class is 192 MB or more.
Those pages stay loaded while another tab shows on a compact window, as the iPhone keeps its card bodies, so each card comes back with what it drew (`CardBodyKeeper`); a page whose card leaves the stage or the row's window closes.
A sideways swipe anywhere on the card pages the row, except one that starts on the body's own sideways controls, as on the iPhone (`docs/ios.md`, INF-3110): a document-start script in the body's frame reports the rectangles of sliders, canvases, draggable elements, elements whose `touch-action` keeps sideways panning or whose cursor grabs, and sideways scrollers, which the trusted page passes on in the view's pixels (`CardBody`).
A drag that starts inside one of them and goes sideways stays the body's, so the control moves and the row stays; one that goes up or down still scrolls the card.
Chromium sets a range input to wherever a touch lands on it as the touch starts, while the iPhone's WebKit moves a slider only for a touch that starts on its thumb, so a touch that lands on a slider reaches the body only once its drag goes sideways or the finger lifts, and a drag up or down from it scrolls the card and leaves the slider's value (`CardBodyTouches`, INF-13060).
Android has no content world of its own for that script, so it runs beside the body's scripts, which can change only the rectangles and slider marks it reports.
The WebView at times keeps a stale list of an element's children in the page's or the body's accessibility tree once they are built, so words on screen never reach TalkBack or a journey's reads.
So the page passes `rebuildsAccessibility` with the mount, and as the body first reports drawn the page and the body's bridge (`rebuildAccessibility` on `initialize`) each set and restore `aria-hidden` on their root element, which makes Chromium rebuild that document's accessibility tree; nothing on screen changes.
A native watchdog removes a body that stops answering, as the iPhone's does (`PhoneCardWatchdog`, `docs/ios.md`): every two seconds it pings the body, and three looks in a row that heard nothing since the one before stop it.
It counts only while the card is at the front of the row, its page loaded and its view in a window on the screen, and only once the page has run something, the card's mount or an answer; until the body's bridge says ready, the page answers each ping for it.
WebView runs a body's frame on its page's thread and every page of the app on one renderer, so a body whose script loops stops its page answering, and so can another page's long script.
In the body's place the stopped card says it stopped responding, says its choices use the last saved answers when the body gave any, and offers Retry, which builds the body again from the card's draft; it stays stopped through a new look or a renderer Android ended until Retry or a new version of the card, as the iPhone keeps a body by its offer.
A stopped card keeps no page while another tab shows on a compact window, so its body is built again when Home comes back.
A choice or reply on a stopped card carries the body's last answers as a fallback reading with the gap `no-fresh-reading`, and a stopped body that gave none says the card is not ready and sends nothing until Retry.
While an accessibility service such as TalkBack is on, a body starts its WebView's accessibility before its page loads: Android System WebView 133 remembers which nodes it shows as leaves by their memory address and forgets them only when a node's children change in a WebView whose accessibility has started, so a body started later could take a closed body's answers and read as its title alone (`CardBody`; the Android check's `card-body-read` part).
A card keeps one 48 dp bar in place, as the iPhone does (INF-6136, `CardBar`): its kind, a review finding, the quick mark, its task's key, where its crewmate runs, a shared card's count of what came in from its link and the card menu ("Sharing a card as a link" below), Report's flag on a card the first mate or a crewmate wrote ("Reporting a model's words" below) and the minus that puts it aside, all centred on one line.
The task's key opens that task's record when the board holds the task, as the iPhone's does, and reads as words otherwise.
Under the bar, a card that declares its risk shows the seven dots in their levels' colors, and a press opens a sheet with each dimension's level and why (`CardRiskDots`).
Under the title, a card revised since it opened says when and how many parts changed, and a card made from the person's words says who asked and when, the words in a bubble folded past two lines, its label opening the card those words answered (`CardAskedLine`, the kit's `PhoneAsked`).
A merge card lists under its body the steps only the person can take, then the steps the crew starts after the merge, in one box (`CardSteps`, the kit's `PhoneCard.captainSteps` and `afterMerge`); a plan card lists them above its body, unless its body draws its own steps.
A card with a browser attached says, over its thread's latest line, the site and who drives it, read from its task's record, and Open browser says to do it on the computer, where the browser runs (`CardBrowserStrip`, the kit's `browserLine`).
The line reads that record again each time the board shows a change to its task and each time the computer comes in reach, so it shows whatever order the first reads answer in.
`CardBrowserLineTest` answers the first reads in every order and checks the line after each, then drops the connection and checks it again.
The title, body, sound, files, the thread's latest line, secret fields, reply row and choices scroll under the bar in the card's one scroller (`card-scroll`), in the iPhone's foot order with the choices last; on a phone on its side, a window shorter than 480 dp, or while the keyboard leaves the card less than twice the bar's height, the bar scrolls with them so the card's words and its reply's Send keep the room, and it comes back as the keyboard closes.
A card's choices sit at its foot in the iPhone's footer order, quiet ones such as the app's Decline first and the default last at the trailing edge, wrapping onto another line when they do not fit, and a label wider than the row wraps inside its button; a live note has only its one button, Done or Got it.
Until the card's body has drawn at its height, its choices, a note's button and a secret use's choices draw dimmed and take no press, as the iPhone's choices wait for the reveal (`docs/ios.md`, INF-1574).
The body stands as its 48 dp placeholder until then, so the foot moves down as it draws, and a press before it would go without the body's first answers.
A body that stopped answering keeps its choices live with its saved answers, as does a phone whose WebView cannot carry a body's messages.
While a required question in the body has no answer, the default is drawn muted, a faint hairline with muted words, and a press on it says to answer each required question first.
A decision whose body asks questions starts its choices' first line with the count of its answers, in the iPhone's words (`CardAnswersCount`): the questions still to answer, then the picks once every required one has one, with the changed answers and those left to their default after them.
The count keeps its whole line beside the choices, which go on to the next line when it leaves them no room, as the iPhone's choice row places them.
From one question a person can reach, the count is a stepper as on the iPhone (`docs/keyboard.md`, "Moving between a card's questions"): a tap on it goes to the next question with no answer, from two questions an arrow before it goes to the previous question and one after it to the next, each going round past either end, and the card's scroller brings the question to the middle of its view, or to its top when the question is taller, as it does for the body's own Enter or Shift+Enter.
A preview's staged settings, which a person cannot step to, show only the words.
A choice, a note's button, a reply and Put aside are shown at the tap, as on the iPhone: the card leaves the row before the computer answers, and a refusal brings it back with the computer's words in the change notice.
One tapped while the computer is out of reach comes back with the session's changes-off words, which say nothing will be sent later, as on the iPhone (`PhoneSession.shown`), never the join screen's.
A scroll still in progress takes the next press to stop itself, and a swipe that moves nothing leaves one behind for a frame or two: the card's fling at its edge, then the row's pager settling the leftover speed.
The minus hears a press its card or the row took that way as its own tap once the finger lifts where it pressed (`tapThroughScroll`), so a tap on it right after a swipe still puts the card aside or shows the refusal.
A change runs on the session's own scope, so a card that leaves at the tap still hears its outcome.
A card the computer opens again under its id, a new opening with a new lifecycle (`docs/card-evidence.md`), opens at its top, as the iPhone draws it anew: the pager keeps each page's place under the card's id and opening, so a revision in place, a refusal bringing a card back, a page paged back to, a new window, which a new look makes, and a turn, a fold or a resize, which keep the window, keep it.
The place is the part of the card at its view's top, the head, body or foot, and how far through that part, or the card's end while it rests there (`KeepCardPlace`, the kit's `PhoneCardScroll`).
A page made again stands its body at the body's last height until the body draws, and follows its place as the card's layout comes in until the card's own scroll or a field taking focus; a page whose window changed size follows the place it showed at the last size the same way, so on its side the phone shows the same part of the body at the top and turned back it shows the place the card was read at (the Android check's `cards-turn-place` part).
Critique on a ready plan card (#426) answers nothing, as on the Mac: its tap sends the choice with no intent (`PhoneSession.pressInPlace`), so the card stays on the row and the computer redraws it in place, and a refusal shows in the change notice.
Replies keep their drafts per card, and changes are off with the session's words while the computer is out of reach or lets the phone only read.
A card's field takes photos from the library through Android's Photo Picker, its Add photos button inside the field's leading end, within the pictures the computer takes; they wait as chips above the field, kept per card while the app runs, and open as the message box's do ("The message box and the Conversation").
On a phone with a camera, Add photos opens a menu of Choose photos and Take photo, which asks for the camera once and adds the photo it takes (`rememberTakePhoto`); a picture pasted into a card's reply or a task's steer joins its photos as one pasted into the message box does.
A reply longer than the computer takes (`PhoneLimits.reply`) says so under the field, and its Send waits.
A reply sends its words, photos and queued notes together, and a photo or note alone is a reply.
A footer choice or a note's button carries the field's photos and queued notes in its value beside its answers (`choice-attachments`), and a line over the buttons names what goes in the Mac's words, such as "1 picture and 1 note go with your choice"; the field lets them go once the computer accepts.
On a computer whose welcome leaves `choice-attachments` out, every button waits while a photo or note does, and the line says in the Mac's words to send it as a reply first (`PhoneChoiceCarry`, as the iPhone's).
A card with a thread shows its latest line at the face's foot, as the iPhone does (`ThreadCue`): who wrote last and the newest words on one line, then working while the author is at work, the lines new since the back last showed, or how many lines there are, and an arrow pointing the way a line reads, left in a right-to-left language such as Arabic, as the iPhone's `chevron.forward` does (`CardBackTest` reads it from the drawn pixels).
A press on it, or Ctrl+backslash, turns the card over to its back (`CardBack`): Card turns it over again, with a dot while the face was revised behind the thread, then the thread's count, Report's flag on a card a model wrote, the minus, the card's title, the thread, and the same field and choices at its foot, except Save secret and Bring into Secrets, which stay with their fields on the face.
Card starts with an arrow pointing toward the face it turns back to: left, and right in a right-to-left language such as Arabic, as the iPhone's `chevron.backward` does (`BackChevron`); `CardBackTest` reads its way from the drawn pixels in English and Arabic.
The back's foot keeps the answers count and its stepper, and a step from the back turns the card to its face, where the question is; Ctrl+J and Ctrl+Shift+J step only while the face shows, as on the iPhone.
Each line of the thread names who wrote it in their color and the time it came, or Sending… while the computer has not carried a reply yet, then its words, the app's own in the quiet color, as the iPhone's `PhoneThreadMessage` draws it.
A web address in its words is a link, a line another crewmate wrote names it under the words, and the settings a reply carried fold into one line, ending in its arrow as on the iPhone, that opens to each key and value (the kit's `PhoneLinkedWords` and `PhoneThreadSettings`).
A card its author ended carries the computer's own line saying so among its thread's lines by when it ended (`PhoneCard.messages`), so a line written after it reads under it; the line reads in the app's language from the fact saved beside it (`PhoneCard.endedLine`).
A live ask to keep a secret has a back from the start: its face holds no plain field beside the masked ones, and Chat leads its choices and turns it to its back with the caret in the back's field, as Chat opens the Mac's thread.
A caret in the reply field of the side turning away goes on to the other side's field, and so does a hardware keyboard's focus anywhere on that side; a touch turn with nothing focused leaves the keyboard down.
When the room between the back's head and foot is shorter than a floor of a few lines, as on a small phone under its last turn, the head goes above the card's top edge as on the iPhone, the thread takes its place, and the back scrolls as a whole to bring the head down.
While the back's own reply holds the keyboard, the head instead stays at the back's top, as the face's bar does, and the thread and foot scroll under it, so a tap on it can put the keyboard down; like the bar, it scrolls with them once the back shows less than twice its height.
A reply sent from either side turns the card to its back with the keyboard down.
The back's thread keeps the reader's place by the rule of `docs/card-threads.md`, "Keeping your place" (`ThreadPlace`): it opens at its foot and follows there, new lines taller than the view open at their first line, the reader's own reply goes to the foot, and once the reader scrolls up nothing else moves it, while the jump down over its foot counts the lines that came below.
Lines that come while the reader's own scroll is under way, a finger still dragging the thread up from its foot included, are counted too and the view stays under the finger; the scroll ends once the finger is up and the view has come to rest, in either order.
While the reply on a card's face or its back, or a text box in its body, holds the on-screen keyboard, the pager and the message box step aside, the box keeping its draft and photos, and the card grows down to the keyboard; they come back as the keyboard closes.
The card's scroller keeps the field wholly in view with 16 dp under it wherever its shown height holds both (`PhoneTyping.rest`), and a person's own scroll while typing stays where they put it; the reply sits above the card's choices, so it always has room to rest by that margin.
A reply holding the keyboard grows no taller than the card shows, scrolling its own lines past that.
While the reply holds the software keyboard with words or a photo in it, the card's choices and Got it draw quiet in their places and a tap on one only puts the keyboard down, as the iPhone's do (INF-5448), so a tap meant for send never decides the card.
While a field types in a card that runs past its scroller, the card runs 16 dp further at its end, so a field at the foot can rest with that margin too.
The body's focused text box comes from a script WebView starts in every frame of the card's page, as the iPhone's `CardFocus` reads it (`CardBody.FOCUS`); the trusted page adds where the frame sits and passes it to native code.
On a phone on its side the keyboard leaves Home about two lines, so while it is up there the status bar, the bar, the reach line and the focus row step aside too, as an iPhone on its side shows no status bar, the pager steps aside, the card drops the 8 dp above and under it, and the message box drops its update controls and grows to two lines at most; a swipe from the screen's edge shows the status bar for a moment.
Turning the phone makes the window again, and a reply that held the keyboard as it turned takes it back in the new window.
While a card's reply or the message box holds the software keyboard, a keyboard-down button sits inside the field just before send, on send's center line, as the iPhone's does (`PhoneHideKeyboard.swift`, INF-3106).
That button, a flick or pull down anywhere on the card's face or back, a tap on the head of either side and Back each put the keyboard down and keep the typed words; only a finger's drag counts, never the card following the caret, and a press held for text selection or a sideways swipe to the next card is no pull (`KeyboardDown.kt`).
The focus then returns to the workspace, so its keys keep working.
Android 16 can lose the keyboard of a field that takes the focus about three quarters of a second after the keyboard closed, and then ignores every further ask until it is told to hide it, so when a field's keyboard is down 0.7 s after the field took the focus, the app hides and shows it once; a keyboard the person closes after that stays closed (`KeyboardComesUp.kt`).
One closed before that look comes back once, so the keyboard journeys close a keyboard only once no field's look is still to come (`keyboardLooksToCome`).
A card that takes replies, from a computer that takes notes (`card-annotations`), takes notes on its body as the iPhone does (`CardNotes.kt`): Point at sits inside the face's field before Add photos and steps aside while the field types, and the back's field, whose body has turned away, has none, and words selected in the body offer Annotate right after Copy in their menu.
The field's hint keeps one line, so the empty field keeps one height however much room its controls leave.
Point at's next tap on a part, or Annotate, opens the note editor inside the card under that part, as wide as the field, with what it names, a comment that may stay empty, Cancel and Queue, and Point at turns off once it has picked.
The editor opens without the keyboard, as the iPhone's does.
A tap brings the keyboard, and the pager and the message box step aside for the comment as for the reply; the card keeps the whole editor in view above the keyboard with a margin under it, as it keeps a reply, or only the comment with its Cancel and Queue when it has no room for the whole editor, Return queues, Ctrl- or Meta-Return queues and sends, and Escape closes an editor whose comment is empty; on a phone on its side the editor sets a short excerpt, the comment and its buttons on one row.
Queued notes wait above the field on either side in the card's draft, under a count of notes not sent, each with Edit, which turns the card to its face, shows its part and opens its editor again, and Remove; as each note joins, the field with Point at comes into view under them, then the count, which wins when both cannot show.
The field sends them with its reply, and the sent line in the thread on the card's back names each note, whose press turns the card to its face, lights its part in the body and brings it to the middle of the card, or says the card no longer has it.
The phone lists `card-annotations` in its hello, so a sent line's notes come as notes, not folded into its words.
The shown card reads its thread once the computer is in reach, again each time it comes back.
A card is read once its body drew while it was shown at rest with the app in front, or once it rests on a phone whose WebView cannot draw a body; a card a press or a swipe passes before it draws was never read.
A body kept while another tab showed hands back what it drew as its page takes it, so it counts as drawn again at once.
A read card's sighting goes once the computer is in reach and counts at once, so the card leaves the new count before the computer's mark comes back; one the computer did not take leaves the card new with no notice and goes again the next time the computer comes back in reach (`PhoneSession.markSeen`), as on the iPhone (`docs/ios.md`, "Changes show at the tap").
The pager's count opens a menu of the row's cards by title, and a pick shows that card.
"N new" sits beside the pager, outside the chevrons' centred group so they never move under a finger, and counts the new cards besides the shown one (`PhoneNewWalk`).
Each press shows the first new card in the stack's order that it has not shown or left, and once it has shown them all it goes away, whether or not their sightings reached the computer, rather than going round again; before it goes, it comes back once to each card it passed before that card read; a card update that arrives later is new to it again.
The walk starts over, as the row's place does, when Home's row is built again, such as after another tab showed on a compact window.
When the shown card leaves the row, an unread card comes up first, else the card after it, else the one before it, by the Mac's rule (`PhoneCardDeparture`).
The row knows its shown card by the page its pager last measured, since the pager moves a card's page to its new place only at its next measure, so a row that shrinks and has its cards replaced before it draws again still brings the first new card up.
A closed card the computer opens again (`inf:cards:show-past`, heard as `past_card_shown`), or one a task record opens ("Tasks, Activity and the record"), is read with `inf:cards:past` into `PhoneSession.pastCards` and then shown, standing alone on Home, read-only, as the iPhone's past card does (`PastCard.kt`): the Past mark, how it ended and when, the answers and the words its closing choice sent, its thread as it closed, and its choices with no press, the one chosen drawn with an accent edge.
Each show turns one window once (`PhoneSession.answerShow`), so a past card that Hide let go stays hidden in a window opened after the last one closed.
Above its choices it shows what went with its closing choice from the card's field (`PastCarried`): "Sent with your choice:" with the words, each note naming its part with its comment, the pictures small and the files; the computer sends that `carried` only to a phone whose hello lists `choice-attachments`, as this one's does.
It has no reply field and is not marked seen; its minus is Hide, which gives the row back on the card it covered, and it also goes once another card is shown or the stack holds it again.
A window made again, as for a new appearance or language, keeps it, or keeps it hidden.
A message sent while it stands names it as `pastCardId`.
A card's pictures, project fonts, recordings, sound clips and proof logs come through the pinned connection by their minted names alone, as the iPhone's `CardAssets` reads them (`PhoneCardAssets`); any other address a body asks for loads nothing.
A press in a body that sends its frame to a web address goes nowhere and the body stays, as on the iPhone: Android's WebView never asks the app about a frame's navigation to a web address, so the page's policy lets it reach the app's answer to each request, which gives it no content, and Chromium shows no page for that (`PhoneCardPage`).
A frame sent to an address of another kind, such as a `data:` address, still leaves the body: the page's policy refuses it, Chromium's error page takes the body's place, and the watchdog (`PhoneCardWatchdog`) then stops the body, which no longer answers, and offers Retry.
Safe Browsing is off for a body's page, since it loads nothing from the web, and its warning page would otherwise take the body's place.
A read waits until the computer is in reach and asks again after a reconnect, so a card drawn before its pictures could be read still shows them.
A recording or clip arrives in 1 MB pieces up to 16 MB, any other file up to 8 MB, and a body keeps up to 32 MB of what it read, in memory only.
A body's `inf.data(src)` reaches native code only for a data file the body names; native code checks the minted name again and reads the computer's copy as text, up to 8 MB, each time it is asked (`inf:cards:data`, `docs/card-authoring.md`, "Data by reference").
A card's own script reads live what its crewmate declared, as on the iPhone (`docs/ui-plugins.md`, "A card's reads"): native code grants the card's `reads` and `sql` to its body only while the card is neither past nor ended, and never to a cover (the kit's `PhoneCardReads`).
The page's `ask` goes to the computer only on a read's channel (`PhonePanelRequest.cardReads`) through `PhoneSession.panelAsk`, and while the body grants any read it hears the session's pushes and reloads (`PhoneSession.hearReads`), so it redraws as the record changes.
A card its author ended keeps its offer, so its body stays, shown or beside the shown card: each read it no longer grants ends with `read_not_declared` and the body keeps what it drew; a past card's body is granted nothing.
A tap on a picture or a diagram opens it full screen in a web view with no script and no message listener: fitted, a pinch up to eight times fitted, a double-tap to its own size centred where tapped and back, and Done, a swipe down while fitted, Back or Escape to close; a diagram carries the bundled faces it names inside it.
A part that opens live, such as the architecture map, opens instead in a full-screen cover titled Card diagram (`CardDiagramCover`, INF-3881): in the card one finger on the map scrolls the card, and a tap on it or on its Full screen asks for the cover with where the map stands.
The cover is a second host of the same body, with no choices, draft or sound, opened at that place with its frame filling the cover; a drag moves the map, a pinch zooms and a tap chooses a box, and Done, Back or Escape hands the last place back to the card's map, which goes there.
The cover and its last place are kept in the activity's saved state, so turning the phone or a change to dark rebuilds the cover where its part stood instead of closing it.
The card's body under the cover is drawn again then too, and a place handed back before that body is ready waits for it: the card body keeps it until its page mounts, and the page until the body first draws (`cardHost.ts`), since the bridge finds the part only once the body is in.
A recording plays in its sheet with Android's media player from memory, writing nothing to disk.
What stands under the sheet's head scrolls when it is taller than the sheet, as an upright recording's controls are, so Play is always in reach.
Every viewer and sheet that closes with Done shares one head (`ViewerHead`): the title keeps clear of Done at any text size and in every language, and goes on its own line under Done when the two do not fit on one.
A sound clip plays in the strip under the body (Play, Pause or Replay, a seek slider and the time), pauses when the app leaves the screen, and stops when its card leaves the front or can no longer be answered.
A proof log opens in a sheet of its own, in the mono face and selectable, drawn in blocks of whole lines so a half-megabyte log scrolls.
Home says Out of reach and Catching up as the iPhone does, and gives one soft haptic when the computer accepts a footer choice, a note's button or a reply, or comes back after Out of reach; a choice made inside a card's body plays none.
A trip away keeps the connection for 30 seconds after the app's last window stops (`PhoneSession.AWAY_KEEP_MS`), about the background time iOS gives the iPhone app (`docs/ios.md`, INF-1528), so a short trip comes back in reach on the same connection with what changed meanwhile already read, and a longer one closes it and catches up on the return.
The app counts its windows' starts and stops (`PhoneOnScreen`), since Android can start a window made again, such as a relaunch over the shown one, before the old one stops; only the last stop sends the connection away.

#### Swipe to decide

With **Swipe to decide** on under Settings, Appearance (off by default, saved on this device alone in `PhoneSwipeToDecide`, never sent to the computer), Home draws the cards as a deck, as the iPhone does (`docs/ios.md`, "Cards on the phone"): up to two card edges peek 8 dp apart under the shown card's foot at 97% scale, and the chevrons, the count's menu and Ctrl+Shift+] and [ change cards (`CardDeck.kt`).
The kit holds the iPhone's typed parts in Kotlin (`PhoneSwipeToDecide.kt`): `PhoneSwipeDecision` resolves each side from the buttons the card offers, `PhoneSwipeHold` keeps a thrown choice for 4 seconds, `PhoneCardDeckOrder` picks the card that comes up after a throw, the card drawn under it, `PhoneSwipeFlights` cancels a throw that lands after Undo or a turn, and `PhoneSwipeWait` names why a card cannot take a press yet.
A sideways throw on the shown card leans it up to 8 degrees about its foot and decides past 40% of the card's width (160 dp at most) or after a flick of 800 dp a second with 10% travel; the bookmark tab behind the card names the choice on the edge the card moves away from.
Toward the main choice presses the card's default or a note's one button; the other way puts a note aside, presses a lone other choice that is not a danger one, or opens a menu of the other choices, danger ones first in red, the card's no last, whose rows wake 300 ms after the throw.
A throw alone never presses a danger choice, one that must happen on the computer, a Secrets approval, save or bring, or a default with a required question unanswered: on the main side the card moves 30% as far as the finger, its reason shows in a pill at the deck's top and the card returns, stepping to the unanswered question; on the other side the menu opens.
Before the card's body draws, a throw toward its choices or a note's one button resists with still loading in the pill, as their taps wait ("Home").
The card that comes up is the one drawn underneath when the throw began, and a card arriving while the menu is open waits behind it.
A thrown choice or a menu row waits 4 seconds with an Undo capsule in the count's place (the undo mark, the choice and a draining ring), which Undo or Ctrl+Z takes back; leaving the app, the next throw, a button's tap or turning the switch off sends it at once, and a changed or closed card or losing reach drops it unsent, the card coming back with a line saying why.
The card follows the finger in a right-to-left language: it moves by its physical offset, a throw to the right is toward the main choice only where the main choice sits on the right, and the bookmark and menu are placed by the screen's left and right, unlike the iPhone, whose card moves the other way there (INF-10796).
A drag that starts inside Android's edge Back gesture strip on either side stays the system's (`WindowInsets.systemGestures`), so a throw never takes Back.
With animations removed in the system's settings the card stays put and darkens while a chip names the choice or the reason, and each change is a cut.
While the deck moves it asks the display for the rate the crew scene's level allows (`View.requestedFrameRate` on Android 15 and later, "The crew scene"), at most 30 a second on the still level, and the Undo ring redraws no faster.
`PhoneSwipeToDecideTest` checks the resolver on real card shapes with bounded checks of both safety rules, `PhoneCardDeckOrderTest` a bounded check of the deck's order and of cancelled flights, `CardDeckTest` the switch and a throw held, taken back and sent in light, dark and Arabic, and the `cards-swipe` part (`CardsSwipeJourney`) the iPhone journey's steps on a phone and the tablet.

### Tasks, Activity and the record

The bar's strip is Material 3's connected button group: Home, Tasks and Activity, each an icon with its name read aloud.
On a compact window the strip switches the screen; on a wide one (`PhoneLayout.wide`) Home stays on the right and a sidebar on the left holds Tasks or Activity.
Tasks draws the kit's `PhoneTaskList` sections with their marks, words and wait lines, a search that also reads older closed work from the computer, and the tag row; Backlog and Done fold.
An urgent, high or low open or active task adds the Mac's priority mark between the status mark and the key (`TaskPriorityMark`, read by `PhoneTaskList.priority` as the Mac's `taskPriorityMarkOf` reads it), and its word ends the row's spoken label.
The board follows the computer's deltas (`PhoneBoard.applying`) and reads it whole again past a gap; a delta that arrives while a board read is out folds onto that read's answer, and only a gap it leaves there reads the board again, as on the iPhone (INF-14706); a catch-up whose replayed delta has such a gap keeps the board it showed, which the board's `StateFlow` passes over as unchanged, and changes it once when the read answers (INF-14775, `docs/ios.md`); closed rows are read only when Done is opened, a search runs or a closed task's key is pressed.
Pressing a row follows `PhoneBoard.opening`: a card waiting on the captain comes forward on Home, otherwise the task's record opens.
A row's Start sits on it as on the Mac (`PhoneRowMoves.rowStart`), and a long press, or the keyboard's context-menu key, offers the Mac's row moves (`PhoneRowMoves.longPress`), asking first where the Mac asks.
Start and Continue show at the tap and go back if the computer refuses them; every other move follows the board, and a refusal says why.
The record draws `PhoneRecord`'s bar, status, attention, facts and tabs: Info, Timeline, Cards, Files, Activity and Crewmate.
The open record reads itself again each second while the computer is in reach, and at once each time contact comes back (`PhoneSession.reachCount`), as the iPhone's record does on its contact: the words stay In reach through a quick reconnect, so a line saying the computer is out of reach goes as soon as it is back rather than at the next second.
Its top row is the Mac's status pill, then the pill's reason, the priority mark of an urgent, high or low open or active task named by its word, and the key.
Timeline draws the detail read's `time` (`PhoneTaskTime`) as the iPhone's does: one row per lane on one shared track with its total, and a press on a lane lists its stretches; a home that sends no `time` shows no Timeline tab.
Info folds the captain's words, why the task was filed and why it has no plan under the goal, shows its tags, and closes the crewmate, branch and policies in a More row.
Above More, under a rule, Info sets the iPhone's row of facts (`FactStrip`): the model with its level, the reasoning level, the change and its checks with their counts and time, a review's verdict, how the work lands and where it runs, then why that reasoning level was picked; the change opens its page, and the crew summary leaves the reasoning and the counts to this row.
Its bar offers Drop, Dismiss and the next step (Start, Try again, Continue, Start again, Show the card or Done), and the Crewmate tab shows the transcript, Stop and the Steer box with photos; a steer's sent pictures and files show under its words.
The record's own read names the computer as the board's rows do (`PhoneTask.read`'s `home`), so why a start could not begin, a failed or interrupted task's newest problem under what needs attention, and the Activity lines in the computer's own words name it where they say this computer, as the iPhone's do (`docs/i18n.md`, "On the phone").
Info's Now row carries its age, and Progress counts the done items against those not skipped, marks a skipped item as skipped, gives each done item its age and folds past eight items the finished ones before the last finished one under Show earlier, as `PhoneTaskFacts.foldPlan` reads it.
Activity shows the task's last eight rows, oldest first, with Show earlier for the rest; each row has its age and words, a row that came from another task links that task's key, and a row with events or actions folded under it counts them and opens them in time order on a press or Enter.
A tool's line in the Crewmate tab shows how many lines its result has with its first ones, and opens the whole result on a press or Enter through `inf:tasks:crewmate:result`, saying when the result was cut.
The phone lists `crewmate-transcript-tails` in its hello, as the iPhone does, so a home answers a moved transcript with only the lines after the revision the record holds; a tail that does not follow those lines is read again whole (`PhoneCrewRead`).
A steer shows at the end of the transcript marked Sending… as its draft clears (`PhoneIntentFold.crew`), until the transcript read carries it, as the iPhone's does.
The Crewmate tab opens at its end and follows it while the reader stays there, keeping the newest line in sight as the keyboard shortens the record, and stays where the reader scrolled otherwise; the other tabs open at their top.
Predictive back draws the record following the gesture and closes it when the gesture commits.
A press of a Back key, on the navigation bar or a keyboard, closes the record when the key is let go and leaves the app open, however long it was held.
Tasks above the record, its way back, starts with an arrow pointing toward the list it returns to: left, and right in a right-to-left language such as Arabic, as Card on a card's back and Settings' Back turn over (`BackChevron`); `PhoneScreensTest` reads its way from the drawn pixels in English and Arabic.
A record opened from Tasks takes the list's place, and the list comes back as it was, as the iPhone's does under its record: its open groups, its search's words and tag, and its place, which it also keeps while another tab shows (`PhoneWorkspace` keeps them in a `SaveableStateHolder`); only the search's button or Ctrl+Shift+F puts the keyboard in the search.
Cards lists every card the task showed, newest first, as the iPhone's record does: an open card's row shows it on Home, one put aside comes back first, and a closed one's row reads it again and opens it on Home as a past card ("Home").
Each Cards row names the card's kind, Note or Decision, and where it stands: On Home, Put aside, or for a closed card how it ended and when, in the app's language, worded from the fact the Mac saved beside its English (`endingSaid`, read by `PhoneTask.CardRow.read`), or in that English from an older Mac.
Files shows when the task's cards carry any, with their count (`PhoneTaskFiles.list`, as the Mac's `TaskFilesView` lists them): one group per card, newest first, under a link that shows that card on Home as its Cards row does; a group's files are its card's rows with Open, its pictures and recordings thumbnails that open the picture viewer or play, the viewer paging every picture of the list, and its sound clips rows whose Listen plays in a strip that stops when another tab shows.
Activity lists the computer's lines, newest at the bottom, follows new lines while the reader is at the bottom, and opens a line's summary or its task's record.
The project filter (`PhoneProjectFocus`) narrows Tasks, Activity and Home's cards to one project, lights that project's crew in the scene and dims the rest, is saved on the phone per computer, and says how many tasks wait elsewhere.
A card that arrives while the app is open raises the iPhone's new-card notice, which, like the phone's notifications, does not follow the computer's Notifications switch (`PhoneSession.notice`): a pill at the top of a compact window's Tasks and Activity, under the reach line and the focus row, with New card and the card's title.
Its tap, or Enter once Tab reaches it, opens the card on Home, letting a card the project filter holds back through until the focus changes, as a Tasks row's card does, and a swipe up or to the side dismisses it.
The first read after joining or a reload learns the cards without announcing them, a card put aside is not news, and a new card's notice stays until its card is read on Home, the pill is tapped or swiped, or the connection stops, and Home and a wide window count a new card beside the pager instead of showing its pill.
A task's record open over Tasks or Activity shows no pill either, since its back chevron sits where the pill would: the pill shows once the record closes, as the iPhone's record sheet covers its pill until it is put away.
A card whose author answered a reply typed under it comes back with Reply in the pill instead of New card, and shows on Home too while another card is on the stage, on a wide window at the top of the Home column beside the sidebar as on the iPad; it leaves by itself after five seconds unless TalkBack's touch exploration is on.

### Tablets and foldables

A tablet and a foldable take the iPad's and the iPhone Duo's layouts (`docs/ios.md`, "Native shell and component ownership"), and the window's room decides which, never the kind of device (`PhonePages`).
A window at least 600 by 480 dp is regular; a regular window wider than tall shows the sidebar beside Home, and any other window with no fold shows one column with the strip.
The app reads each fold from Jetpack WindowManager (`androidx.window`, `PhoneFolds.kt`): its bounds in the window and whether it is half folded.
Open like a book, a fold running down a regular window that leaves each page at least a compact phone's 320 dp makes the sidebar reach the fold, so Tasks and Activity fill the page left of the fold and Home the page right of it, with the message box at the foot of the sidebar's page; this holds where the inner screen is taller than wide, as on the emulator's 7.6 inch foldable and a Galaxy Z Fold.
Open on its side or half folded, in a regular window of any shape with a fold across it, the card stays on the page above the fold and the panel with the message box goes to the page below.
While Home types there, the message box rides the keyboard and the panel waits hidden; while a panel's own field types, the panel takes the page above the fold and Home waits hidden, so each keeps its state for when the keyboard goes.
With a card up, a flat foldable whose fold the layout heeds folds the panel away by default, a half folded one keeps it, and a tablet folds it only when the stage beside it cannot fit the card's 560 dp column; Fold panels and Show panels beside Settings change it, and the choice lasts across cards and starts.
Maximize card on the card's bar gives the card the whole window and hides the message box, and Restore brings them back; a task's record opens in the panel's place wherever a panel shares the window, and Tasks above it, or Ctrl+[, goes back.
Split at the fold under Settings → Appearance turns the fold's pages off, as on the iPhone ("Settings").
One layout places every pose (`PhonePagesBox`), and the activity handles a turn, a fold and a resize itself (`android:configChanges`), so the card, its scroll, the drafts, typed text, a held keyboard and playback stay through each.
The app fills the display edge to edge, sets no fixed orientation or aspect ratio and is resizable, so it runs in split screen and a free-form window, which Google Play's large-screen rules ask of every app from April 2027.
`PhonePagesTest` checks the layout's rules over every window size, fold, pose and choice up to its bound, and the `fold` part drives the foldable closed, open and half folded ("The emulator tiers").

### The message box and the Conversation

The message box floats over Home with the last two rounds above it, the older one dimmed and fading once the newest round is complete: a completed reply, or any card round; while a card is on the stage only the newest round shows, as on the iPhone.
As on the iPhone (`docs/ios.md`, "Talk and tasks"), a round is a message, the captain's press of a card's own button or a line typed under a card: the session reads the newest two from the computer's paged conversation (`inf:conversation:thread`, limit 2) on reach, when the cards, a card's thread or the last turn change, and when the project focus moves, and takes each message's reply line from the last turn (`PhoneSession.stripRounds`, `PhoneConversation.strip`); a computer that refuses the read gets the last turn's two messages.
A round's bubble reads as the iPhone's and the Mac's (`docs/composer.md`, "The last turn"): a message that sent only pictures reads "A picture", and one that sent only files names its first file.
A card round is one row, clear of the first mate's 24 dp mark column: the card mark and title, 8 dp, then Chose “…” or the typed words in the bubble, which keeps up to 55% of the row; while the first mate works on a newest card round that was no message, its ember mark stands in that column with no words.
Home's stage draws above the message box, so a round's touch area, which Android widens to 48 dp, never takes the bottom of the card pager's own.
On a phone on its side the message box draws no rounds, as an iPhone on its side shows none, so the card keeps the little height there is.
While a stylus is in use, the message box moves to the top of Home's column with room for four lines, as the iPad's does for Apple Pencil (`docs/ios.md`, "Native shell and component ownership"; `PhoneStylus.kt`): a stylus touching or held over the window moves it, and a finger on a field, or a hardware key that focuses one, puts it back at the foot.
A field a stylus took for writing keeps the box where it is until the writing ends, and the box moves in one column and beside a tablet's sidebar, never while the layout heeds a fold or a card is maximized (`PhonePages.composerOnTop`).
On Android 14 and later every text field takes handwriting, the message box, a card's reply and fields, the steer box and the Tasks search among them; a stylus stroke over Home's stage no longer puts the keyboard down, so a stroke that starts writing keeps its field (`KeyboardDown.kt`).
It sends the words and up to the picture budget's photos, from the system Photo Picker or pasted, as JPEG of at most 2,048 px with 12 MB a set (`PhonePictureBudget.SET_BYTES`) rather than the iPhone's 25 MB: a message goes as one frame, and OkHttp closes the socket rather than send more than 16 MiB (`PhoneSocket.MOST_BYTES`), so a longer message is refused before it is sent and stays in the box.
The app asks for Android's large heap, since encoding such a frame holds several copies of it at once; dictation is the keyboard's own.
While the box is empty, Send's place holds Call for a computer whose build offers calls, and the call reads and behaves as the iPhone's (`docs/live-voice.md`, "From a phone"; `PhoneCallViews.kt`, `PhoneCallSound.kt`): the app asks for the microphone at the first call, and ends a call when it leaves the screen, but not when Android makes the window again for a turn on its side.
On a phone on its side the call's row stands beside the words rather than under them.
A paste, from the box's menu, Ctrl+V or the keyboard's own clipboard, adds each copied picture that carries no words as one more photo, weighed by the same budget, and pastes the rest as words, as the iPhone's box does; a picture dropped on the box or sent by the keyboard joins the photos the same way, and a computer that lets the phone only read takes words alone.
The words and photos stay while Tasks or Activity is shown and when Android makes the window again, for a turn on its side, a new appearance or a new language: the words and an Edit's mark in its saved state and the photos retained in memory (`MessageDraft`), since a photo can pass what saved state holds, so only the process ending lets them go.
A photo waiting in the message box, a card's field or a task's steer box opens full screen on a tap, as a waiting picture does on the Mac (`docs/composer.md`, "Pictures waiting to be sent"): the picture viewer, titled Pictures not sent yet, opens at that photo and pages the box's others, and Done keeps every one (`PhotoChips`).
Only the cross on the photo's corner removes it there, a control of its own named Remove photo, whose 48 dp touch area runs past the photo's end rather than over it.
The viewer's Remove from message takes the shown photo out of that box and shows the next one, or the one before at the end, and closes when none is left.
It stays open on its photo when Android makes the window again for a turn, since the message box's photos stay too (`MessageDraft`).
There is no larger look on the way, since touch has no hover; from a hardware keyboard the photo and its cross are each a Tab stop, the focused photo is ringed, Enter or Space opens it, and Escape closes the viewer with the focus back on the photo that opened it, or on the one shown when that one was removed.
A message is shown at the tap and comes back into the box when the computer refuses it.
The newest message may be taken back for its first minute by the Mac's rules, as on the iPhone (`docs/ios.md`, "Talk and tasks"; `docs/task-capture.md`, "Taking back a message"), once the computer lists `take-back-message` and while changes are on (`PhoneSession.canTakeBack`, `PhoneTakeBack` in the kit).
While it may, a revert icon with no words of its own stands just left of its bubble in a 44 by 32 dp touch area, labeled Revert your last message, and a long press on the bubble, or the context-menu key or Shift+F10 on its round, offers Revert your last message and Edit your last message; both leave when the minute ends, and never stand on the older round, a card round or a message still sending.
Revert sends `inf:conversation:take-back` and the round reads Reverted at the tap (`PhoneIntent.Kind.TakeBack`, folded over the last turn by `PhoneIntentFold.lastTurn`), settling on the last turn the phone then reads again, since no push follows; a refusal takes it back and says why.
Edit puts the message's words in the box, in front of anything typed and with the cursor after them, marked Replaces your last message with a cross that drops the mark and keeps the words, so the next send goes as a new message; an emptied box drops the mark too, and a mark already shown stays past the minute until that message is no longer the newest or is taken back (`PhoneTakeBack.replaces`).
The send carries `replaces` (`PhoneSession.replace`), so the computer takes the old message back as it keeps the new one, and the strip shows the old one Reverted under the new one at the tap.
A message taken back reads Reverted before its faint bubble, its words struck, on the strip and in the Conversation, where a replacement folds the words it replaced under Edited.
A message names the computer's card shown on Home as `visibleCardId`, a hint and never its topic, as the iPhone's does (`docs/ios.md`, "Talk and tasks"; `PhoneMessageHint`); a panel's own card names nothing.
While a task's record shows beside Home on a wide window, the message names that task as `taskId` instead, the task a related key opened in the record included, and no card goes.
On a computer that lets the phone only read, the box sends plain words to a home that hears messages while reading, and stays closed otherwise.
Pressing the rounds opens the Conversation sheet: Everything reads the computer's pages of 30 rounds oldest first, with day and time marks, and Cards lists the cards waiting on the captain and those they answered.
A card's tile opens it on Home as the iPhone's does (`docs/ios.md`, "Talk and tasks"; `ConversationKept.openOnHome`): one on the stage comes forward and one put aside comes back first, while one no longer live, answered or ended, is read again with `inf:cards:past` and stands alone as a past card; one the computer no longer keeps opens nothing.
The sheet steps away while the card shows, and once Home showed it and shows it no more, as when it is hidden, put aside, answered or swiped past, the Conversation comes back on the view it was left on; leaving Home for another tab lets it go, and a press on the rounds opens it afresh on Everything.
While it is open it reads its newest page again each time the session reads a newest page for the message area unlike the one it held (`PhoneSession.conversationRevision`, the iPhone's `conversationRevision`), so a card answered meanwhile shows there.
A computer from before the Conversation answers no read, so the last turn stands in and the sheet says so.
The pictures and files the captain sent show under their words in the Conversation, a card's thread and a steer (`SentRows`, `docs/composer.md`, "Pictures you sent" and "Files you sent"): each picture is read small with `inf:pictures:sent` once its row draws, and again each time contact comes back In reach (`PhoneSession.reachCount`) for a picture whose read failed; a read a reconnect cuts off is asked again on the next reach, as a card's own files are, even when the reach line never left In reach; a press opens the picture viewer titled Pictures you sent, which reads each picture in full only while it is open and pages the pictures read when it opened, so one read later joins the next time it opens; a copy that is gone draws a dashed tile that says so once the viewer closes, and a paste is a row named Pasted text with its size, never its words.

### Reporting a model's words

Google Play's policy for apps whose AI writes content asks for a way to report offensive output without leaving the app, and Report is it (`docs/sharing.md`, "A report of a model's words").
Report's flag (`CardReportButton`, tagged `card-report`) sits on the bar of every card the first mate or a crewmate wrote, past cards included, and never on the app's own cards.
A long press on the strip's reply, or the context-menu key or Shift+F10 on its round, offers Report this reply, beside Revert and Edit while the newest message can still be taken back; a tap on the reply still opens the Conversation, which has no Report.
The sheet (`ReportSheet`) asks why with no reason picked, lists what is sent and what never is, and keeps Send report off until a reason is picked.
One line under it says why Send waits: the computer is out of reach, needs an update because its welcome lacks `output-report` or it answers reads only, or cannot send because its organization turned Diagnostics off or it has no address.
The kit holds the rules (`PhoneOutputReport.kt`, `PhoneSession.reportPreview` and `report`): the preview names who wrote the words and the kind of model, and the send carries the target, the reason and the device kind (`PhoneLayout.device`: `android_tablet` from 600 dp, `android_phone` below).
A send that did not go through says so and Send works again; a sent one takes Send away, turns the head's Cancel into Done and adds the line pointing to `/feedback`.
The sample shows Report too, and its Send sends nothing and says so.

### Sharing a card as a link

The phone shares a card as the Mac's Share panel does (`docs/card-links.md`, "Sharing from the app"), and every step is one request to the computer, which seals and sends the copy; the phone never holds the share service's keys.
The card menu (`CardShareControls`, `card-menu`) sits on the bar of every card, open or past, before its size and Report, while the computer's welcome lists `card-links` and its sharing is not turned off.
Opening it asks the computer how the card stands (`PhoneSession.cardShareState`): while it reads it says so, then it offers Share… (`card-share`) and, while the card has a link, Copy link (`card-copy-link`), or one line saying the card cannot be shared or sharing is closed.
The Share sheet (`ShareSheet`, `share-sheet`) draws the finished page in a card host page of its own (`SharePreview`, `share-preview`), with the words to hide, the private details found, pictures to leave out, the name, what never leaves, the link's days and the allowance, in the panel's order.
Every choice but the name builds the page again at once; the name builds it once its field is left.
Words selected in the page reach the sheet as the page reports them (`preview-selection`), and Hide selected words hides them.
Create link opens Android's own share sheet with the link, where the Mac leaves the author to copy it; End link, Update link and Copy link then stand in its place.

Once a card was shared and the computer lists `card-link-input`, its bar counts the votes and notes that came in (`card-link-input`), which opens From the link (`LinkInputSheet`, `link-input-sheet`): each vote with who cast it, each note with its place, writer and words, Use in my reply and Remove, then what sits on an earlier version.
Names are what people typed, marked as not checked, and every word is drawn as plain text.
Use in my reply puts the quote after the card's own unsent reply, or, on a past card, after what the message box holds (`MessageDraft.quote`).
The shared card's body is mounted with `votes`, and `CardBody.votes` hands it the card's input each time the count's revision changes, so the body draws each option's count with nothing picked.
The revision is the computer's clock in milliseconds, so the kit reads it as a `Long`.
With each count the page asks the author's vote drawing to rebuild the rows it drew (`rebuildAccessibility` on its `state`), since the WebView keeps a radio's name from its label as first read and TalkBack would miss the count.
The kit holds the words and rules (`PhoneCardLinks.kt`), and the session keeps the computer's links and counts by their pushes (`inf:card-links`, `inf:card-link-input`).
The controls are buttons on the bar that Tab and the arrow keys reach and Enter or Space presses, as Report's flag is; no key opens them.

### Files on a card

A card draws its latest version's files for the captain (`docs/card-authoring.md`, "Files for the captain") as the iPhone does (`docs/ios.md`, "Files on a card"; `CardFileRows`): the micro label, the name in mono and its size, folding at five files into three rows and a counting row with Show all and Show fewer, and no Save all; a reference's `kind` is the desktop's, which the phone ignores (`card-file-kind`).
A past card draws them too.
Open reads the file a piece of 1 MB at a time through `inf:cards:file`, with a progress bar and Cancel, and a folded list keeps the row of a file still opening; each piece and the whole file are checked against the card's size and sha256, and a mismatch, a refusal or Cancel removes everything written, the row saying why in the refusal's own words (`PhoneCardFileFetch`, `PhoneCardFileOpening`).
The copy waits in a folder of its own inside `card-files` in the app's private cache (`PhoneCardFileStore`) and is shown through the app's FileProvider with a read grant, in the app that views its type or, where none does, the share sheet (`CardFileViewer`).
The viewer is started for a result, so its return removes the copy.
The share sheet's close sends the app no signal it can trust, since it starts through launchers that answer, pause and refocus the app before it shows, so its copy stays until the next open or until the rows go, and the rows are free again at once.
A card revised, answered or removed while its viewer shows finishes the viewer and removes the copy, the share sheet staying until the person closes it, and each start of the app removes the whole folder.

### Panels

The captain's panels show on a fourth tab, Panels, by the iPhone's rules (`docs/ios.md`, "Panels"): the same panels in the same order, the computer's own panels with Tasks and Activity left out, the header row with its title in capitals, owner word (a project's panel's project), status mark with Allow for a project's panel asking for more, header buttons and fold kept per computer, a self-deciding panel counted once it says it shows, the tab leaving with its last panel, and a panel's own cards on Home after the computer's (`PanelsModel`, `PanelsColumn`; the kit's `PhonePanels`, `PhonePanelCards`).
Each panel is one System WebView (`PanelPage`) holding the trusted parent page that runs only the generated `PanelHost.generated.js`, which frames the panel's own code in a sandboxed frame at its own host.
A System WebView frame at a custom scheme runs no module script, so Android serves each host the iPhone names `app-frame://<host>/` at `https://<host>.appassets.androidplatform.net/` instead, through the WebView's request interception and never the network; the page is told that site and maps the panel's addresses, its import map, pins and frame policy there.
Every other address answers not found, the WebView reads no file and no content address, and only the panel's own frame may navigate, to its own host.
The parent page reaches native code only through a web message listener (`WebViewCompat.addWebMessageListener`) limited to the page's own origin and its main frame, never a JavaScript interface, and native code passes an ask to the computer only on the channels `PhonePanelGate` allows: the iPhone's `PhonePanelRequest` list, an ask that names a panel naming this one, `inf:plugins:settings:change` only for a panel handed a setting, and task moves only for a panel that moves tasks; the channels native code asks for itself, `inf:plugins:kept-file` among them, are refused to the page.
A phone whose System WebView cannot carry web messages draws no panel, so the tab never shows there, as it draws no card body.
Every WebView of the app shares one renderer process, and every page's client claims its end (`WebRenderer`), so a renderer Android ends never ends the app: a panel's page is drawn afresh as a page that stopped answering is, and card bodies and pictures are drawn afresh at once.
While an accessibility service such as TalkBack is on, a panel's page starts its WebView's accessibility before it loads, as a card body does ("Home"): a page first read only once drawn, as a card's page often is after a night mode change makes it again, could otherwise take a closed page's answers and read as its frame's title alone while the panel stands drawn (`PanelPage`).
A panel as tall as its drawing counts toward the GPU's limit on the frost as a card body does ("Floating surfaces").
A panel's taps point at the phone's own things as on the iPhone, so `openSettings` opens About for `general`, Appearance, Integrations while the computer's Google row shows, the computer's page for `devices`, and the computer's own Projects, Intelligence (`subscriptions`), Runbooks, Usage and Automation, by the desktop's section ids (`PhoneSettingsPlace`).
An item opens an automation's own page in Automation or a project's in Projects, and any other item, a kept job's included, is ignored; one of the computer's pages opened before Settings read it waits for its answer.
Any other section, such as Secrets or a plugin's, a page whose row is hidden, or one of the computer's pages on the sample, opens nothing and answers false.

### Files a panel shows

A panel's `files.show` opens a kept file as the iPhone's does (`docs/ios.md`, "Files a panel shows"): native code reads it through `inf:plugins:kept-file` a piece of 1 MB at a time, the first piece naming the file the panel asked for, each piece and the whole file checked against its size and sha256 (`PhonePanelKeptFile`, `PhoneCardFileOpening.startKept`).
The strip under the panel, or under its card on Home, shows Waiting for and the computer's name with Cancel, then the file's row with how much arrived, a progress bar and Cancel, and a refusal or mismatch in the computer's own words; the copy is kept, shown and removed as a card's file's is ("Files on a card").

### Settings

Settings opens from the bar's leading button and shows one of two sides under a switch at its top, as the iPhone's does (INF-14041; `docs/ios.md`, "Native shell and component ownership").
**First mate** opens first: the computer's row, titled with its name, saying its reach and how many other computers the phone keeps, then the computer's own Projects, Intelligence, Runbooks, Usage and Automation once it has answered them ("Settings pages in the computer's words"), and Integrations once the computer in use answered its connections.
**This phone** holds Notifications ("Card alerts"), saying On or Off, Appearance, Secrets approvals while the computer offers it, and About, with the app's version.
No row carries an icon save the computer's.
Each Settings row that opens another page, here, on Your computer and on the computer's own pages, ends in an arrow pointing the way a line reads, toward the side it opens: right, and left in a right-to-left language such as Arabic, as the iPhone's row chevron does (`PhoneIcons.rowChevron`); `PhoneSettingsScreensTest` reads each arrow's way from the drawn pixels in English and Arabic.
Back on a page starts with an arrow pointing toward the list it returns to: left, and right in a right-to-left language, as the iPhone's turned-over row chevron does (`PhoneIcons.backChevron`); `PhoneSettingsScreensTest` reads its way from the drawn pixels in English and Arabic.
The computer's page holds your computers with Leave and Forget and Add another computer ("Several computers"), then what this phone can do there, then that computer's own update, then Tailscale in this app; a phone in reach whose changes the computer turned off reads only cards, Activity and tasks, and says which side to update.
Once joined, the phone's own words name the computer by its name, as the iPhone's do (`docs/ios.md`, "The computer by its name"): the computer's own cards are named as `PhoneCard.read` reads them, and a choice its card marks for the computer alone says "Do this on" and the computer's name.
About ends with **Privacy policy** (`phoneSettingsPrivacy`), which opens the published policy (`PhoneContract.privacyPolicyPage`) in the phone's browser, as the iPhone's About does; Google Play's Privacy policy declaration asks for that link inside the app as well as on the listing.
A panel's link to the desktop's General opens About, and one to Devices opens the computer's page (`PhoneSettingsPlace`).
Appearance offers Device, Dark, Light, the built-in color themes and the computer's own themes, set on this phone only.
Above them it shows Group crew animation, this phone's own choice ("Grouping the crew").
On a device that has reported a fold, Appearance ends with Split at the fold, this device's own switch, saved on the phone and never sent to the computer: it starts on, and off the layout heeds no fold, so an open foldable lays out as a tablet of its shape does ("Tablets and foldables").
Text size follows the system font scale into cards through `text-scale`, and the language is Android's per-app language on Android 13 and later and the phone's language before that.
Appearance's Language row names the language the app speaks in that language's own name (`English`, `日本語`, `العربية`), as the iPhone's does, and opens the app's own language page in Android's Settings, or the phone's languages before Android 13.
The name is the catalog language Android picked the app's words from, so a phone language the catalog lacks reads `English` (`docs/android-build.md`, "Words").
Under Language, Swipe to decide is this device's own switch, off by default and never sent to the computer ("Swipe to decide").
Once the device has seen a stylus, Appearance ends with Move the message box for a stylus, this device's own switch, on from the start and never sent to the computer; off, the message box stays at the foot whatever the stylus does ("The message box and the Conversation").

#### Settings pages in the computer's words

Projects, Intelligence, Runbooks, Usage and Automation are the computer's own pages, as on the iPhone (`docs/ios.md`, "Settings pages in the computer's words"): each row's line is the page's state, and each page draws what the computer's own script, `SettingsWords.generated.js`, builds from the computer's raw answers (`PhoneSettings`, `SettingsPages.kt`).
The phone asks what the computer's own Settings asks, over the channels a paired view may ask, and hands the answers to the script as they came; no rule, verdict or sentence of these pages is written in Kotlin.
`SettingsScript` runs the script in Android's JavaScriptSandbox (`androidx.javascriptengine`), a process of its own with no page, network or timer, where the system's WebView offers it and can run a script past the binder's transaction limit, which the 1.1 MB script is; both are checked when the script first runs.
Where either is missing it runs the same script in a web view of its own that loads nothing, reaches no network and reads no file.
A sandbox or renderer that dies is started again for the next page, and the page that met its death is built once more there.
The script speaks the app's language (`catalog_language`), set before the first page and again after the person picks another.
Settings reads all five as it opens, and a page the computer refuses stays off the list; out of reach each keeps its last reading.
The open page reads again when the computer comes into reach and once the computer's words about accounts, allowance, projects or runbooks settle (`PhoneSession.settingsRevision`), and Usage on new work too; Intelligence also reads every ten seconds and Automation every thirty.
On a phone the computer lets only read, and out of reach, every page shows with its switches and buttons off.
Signing in, and making, changing or deleting, stay on the computer, and each page's last line says where.
Intelligence and Usage only show; Automation's rows, each its name ending in the row's arrow over its schedule and next run, with its one button at those lines' end as on the iPhone, offer Pause, Resume and Turn on… with the computer's review, and Pause all asks first; Projects opens a project to where its changes go, whether merging asks first, its decision cards, its rigor and its cost limit; Runbooks has the computer's switch for each, and Apply beside a project runbook's waiting change, as on the iPhone.
Every row, button, switch and choice is a keyboard stop: the arrows and Tab move among them, Enter or Space presses one, the left and right arrows step a choice, its options stacked one a line at a large text size or not, an automation's Right reaches its button, and Escape or Back goes back one page.
`PhoneSettingsTest` checks, on a real session over a stand-in computer, that a phone that may only read or is out of reach sends no change from any page, and that each page keeps its last reading out of reach; the settings-pages journey drives the pages on a home that holds accounts, rules, usage, projects and runbooks (`tests/helpers/phoneSettings.ts`), on a phone and the tablet.

#### Google in Settings

Settings → Integrations has the computer's Google row, the iPhone's (`docs/ios.md`, "Google in Settings"): who is signed in there, the person's own client set up from its file, Google's notice before anything is asked, Sign in, the client's states with Google Cloud's steps, and Sign out (`PhoneGoogle`, `GoogleSection.kt`).
The sign-in runs on the computer and its keys stay there.
On `inf:app:sign-in-page` the phone listens on the same port of its own loopback address (`PhoneSignInReturnListener`) and opens the page in a Custom Tab, the phone's own browser over the app, since Google refuses its sign-in in an app's own web view; a phone with no browser that offers Custom Tabs opens it in the browser it has.
The listener passes only GET, as its path, to `inf:integrations:sign-in-return` and answers the browser with the page the computer said; when it cannot listen, or the return could not reach the computer, the row asks for the address the browser ended on.
The browser sends the app away, so while a sign-in waits the session keeps its connection past its away wait (`holdsWhileAway`), until the computer stops waiting for the browser after 15 minutes (`SIGN_IN_WAIT_MS`, carried as `PhoneGoogleWords.signInWaitMs`); the row stops waiting then too, since a computer that restarted never says the sign-in ended.
The row belongs to the joined session in `PhoneHome`, not to a window, so a waiting sign-in outlives a rotation or theme change that makes the window again.
Back from Google Cloud the app's next resume asks the computer to check Google again, as the iPhone's scene does.
Each of the computer's Google accounts is its own row, with the iPhone's Add another Google account, offer for another account and Sign out confirm (`docs/ios.md`, "Google in Settings"), and the phone lists `google-accounts` in its hello.

#### Updating the computer

The computer's page in Settings shows Infinitary on the computer, with where its update stands, Update as the main button, Check for updates beside it where the computer answers one, and Update later; the line under the message box shows the same words while the versions differ, an update moves or the last one failed, as on the iPhone (`docs/ios.md`, "Updating the computer"; `PhoneHomeUpdate`, `HomeUpdateControls.kt`).
Update checks first where the computer answers a check, then asks in a dialog whose open lines carry only counts, the computers that follow and that it cannot be undone, with the names closed under What stops in a box at most 200dp tall; a phone that only reads still sends Update, Update later and Check for updates.
While the computer saves work, the line counts the running tasks it waits for, and the row keeps their names closed under Running tasks in the same box (`HomeUpdateNames`).

### Card alerts

A new card or reply on a kept computer reaches the phone as an alert while the app is closed, sealed end to end as the iPhone's card pushes are (`docs/phone-push.md`, "An Android phone"; `docs/ios.md`, "Card pushes").
The app carries `firebase-messaging` alone, with no Analytics: its public Firebase config is in `res/values/firebase.xml`, as the google-services plugin would write it, so Firebase starts with no network call, and FCM starts only once the person turns alerts on (`firebase_messaging_auto_init_enabled` is off).
The config's API key is restricted to the app's package with the committed debug keystore's certificate (`android/app/debug.keystore`) and each certificate Play App Signing lists ("The one-time Play setup", step 7), and to the Firebase Installations and FCM registration APIs; a build signed under any other certificate gets no FCM token.

- **The ask.**
  The first welcome from a computer that takes alerts shows one sentence, naming Google as the relay's way to the phone; Turn on then asks Android's own question on Android 13 and later, once.
  Not now stays until Settings' Turn on.
- **The registration.**
  `PhonePushes` keeps one FCM token and the relay's grant for every kept computer, and a sealing key of its own for each; each welcome hands that computer `inf:devices:push` with `service: "fcm"` only when its hello lists `phone-push-fcm`, and null while alerts are off.
  A new token asks the relay for a grant, which arrives through FCM, and each kept computer gets a renew letter; leaving or forgetting a computer writes it a stop letter, and forgetting the last gives up the token.
  The keys, token and grant are kept in one file in the no-backup folder, sealed under an AES key Android Keystore makes and never lets out (`CardAlertStore`).
- **An alert.**
  `CardAlertService` opens each data message with each kept computer's key and posts the card's title and words on the one Cards channel, naming the computer under the title while the phone keeps more than one; a card push no kept key opens posts "A card is ready", and nothing makes a network call.
  Nothing is posted while the app is in front with that computer in reach, since Home shows the card; a tap shows that computer and opens the card.
  The cards that came while the app was away reach Home's row in the same frame as the tap, so the row turns to the card only once the pager has placed them, and it rests on that card wherever they moved it (`TurnToShown`).
  A withdrawal cancels the alerts of the pushes it names, and each welcome, and each change to the shown computer's cards, cancels its alerts for cards seen or gone.
- **Dropped messages.**
  FCM keeps at most 100 messages for a phone it cannot reach and then drops them all, card pushes and withdrawals alike, and the relay keeps each withdrawal a day, so they count toward that limit; `onDeletedMessages` schedules a job that reads each kept computer afresh once a network is there, cancels its alerts for cards no longer due, and posts one for each due card that shows none.
- **Without Google Play services.**
  The app works, alerts stay off, and Settings says they need Google Play services.
  Alerts through UnifiedPush, for phones without Google Play services, are a later part open to contributors.

Settings' Notifications says whether alerts are on for the computer shown, offers Turn on or Android's own notification settings for the app, and names a computer whose hello lacks `phone-push-fcm` for an update.
The `push` part (`PushJourney`) joins the test home, turns alerts on, reads the kept record back through a fresh `CardAlertStore`, hands the app the stand-in relay's FCM messages as FCM's service would, sees no alert while Home shows that computer, sees a withdrawal cancel only the seen card's alert, opens the other alert's card and relaunches with no second ask; every other journey leaves alerts out (`CardAlerts.isolated`), as the iPhone's isolated checks do, and the benchmarks' join answers Not now; `PhonePushesTest` checks opening, withdrawing, the registration, letters and the resync against the computer's own sealed fixtures.

#### The Phase 2 gate

The gate is the `push-doze` part (`PushDozeJourney`), which proves what the stand-in relay cannot: an alert reaches a phone held idle, through Infinitary's live relay and Firebase.
The journey joins a test home whose phone sender keeps the relay's own address (the runner sets `INFINITARY_LIVE_PUSH_RELAY`, which leaves out the stand-in relay's address), turns alerts on with no stand-in (`CardAlerts.isolated` off), and waits for the home to keep the phone's registration.
With the app in the background it runs `dumpsys battery unplug` and `dumpsys deviceidle force-idle`, has the computer send a card, and expects an alert holding the card's title within 30 seconds; then it marks the card seen, steps Doze's maintenance windows while it waits, and expects the withdrawal to remove the alert within 70 seconds.
When the app's own socket to the test home is refused while idle, the shell user posts the card with `scripts/android-doze-post.sh`, which the runner pushes to the emulator.
A debuggable build writes each message FCM hands `CardAlertService` to `fcm-raw.jsonl` in the no-backup folder (`RawFcm`; a release build writes nothing), and the journey fails unless every message holds only `sealed` or `grant` beside `v` set to `1`, and none holds the card's words.
Its `@After` runs `dumpsys deviceidle unforce` and `dumpsys battery reset`.
The part is marked `live` in `scripts/android-test-plan.ts`: no request that names no part, and no affected request, deals it, so it runs only when a request names it (`parts: push-doze` on the Android check, a manual request that never runs on a pull request), because it sends through the live relay and Firebase on a Google APIs image.
The gate passes once three such runs pass with no retries and the Phase 2 journeys pass.

### The home screen widget

Infinitary's home screen widget shows what Home shows, as the iPhone's does (`docs/ios.md`, "The Home Screen widget"): the computer shown and the time its facts were true, how many tasks wait and how many crew work now, up to four waiting cards and up to three working tasks.
It is drawn with Jetpack Glance 1.2 (`InfinitaryWidget`), in three sizes Android picks by the room the launcher gives it: small, two cells by two, with the count and the first waiting card in Home's order; medium, with two cards beside the count or the first mate beside two working tasks; and large, with three cards, three working tasks and the message box.
At Android's largest text sizes, 130% and above, each size draws fewer rows so every word it draws stays whole and the time stays: small shows the count without a card, medium one card of one line, and large one card and, while cards wait, one working task, with the computer and the time on a line of their own under the count.
With no card waiting it shows the first mate at rest with a dot for each working task, and before a join, with only the sample open or after Leave, it says to open Infinitary and join a computer.
It draws in the phone's Theme and the computer's color theme, in light and dark as Android switches them, from the colors the record keeps; a record with none draws in the app's own palette.
The widget picker shows a preview drawn from the sample's words on Android 15 and later (`setWidgetPreviews`), published once a version; earlier versions show the app's icon there.

The record is the iPhone's `PhoneGlance`, ported to the kit with its version, limits, links and two slots: `app`, which the app writes, and `push`, written from the computer's sealed card pushes and withdrawals (`docs/phone-push.md`, "What the widget is told").
The widget draws the app's record and takes the push record only when it names the same computer and its facts are newer (`PhoneGlance.shown`).
`PhoneGlanceStore` keeps each slot as one file in the no-backup folder, `glance-app.sealed` and `glance-push.sealed`, sealed with AES-GCM under a key Android Keystore makes and never lets out (`KeystoreSeal`, alias `infinitary-glance`, as the card alerts' record uses it under its own alias), and writes each whole before it takes its place; a file the key no longer opens reads as none and is deleted.
While a joined computer shows and its board is read, each change of what the record holds writes the app slot and redraws the widget (`PhoneGlanceWriter`); a widget whose Glance session is still open reads the record again on each write, since Glance only recomposes an open session, and going to the background writes it once more; a record equal to the last written asks for no redraw.
Each write is stamped with the last time the computer was heard, never later than the write.
Leaving or forgetting the computer shown, showing none at launch and the computer removing the phone write a record that names no computer and empty the push slot; forgetting a computer that is not shown empties only what names it.
A card push or withdrawal that carries the computer's facts writes the push slot when its computer is the one shown and its facts are newer (`PhoneGlanceSlots.keepPushed`), and redraws the widget, so it stays current while the app is closed.
On its own the widget reads the record again every 30 minutes (`updatePeriodMillis`), the shortest Android allows, and never more often.

Each tap sends the app an explicit intent with a link that carries ids only (`PhoneGlanceLink`): `infinitary://open/card/<id>?computer=<pin>` opens that card on Home as an alert's tap does, `infinitary://open/task/<id>?computer=<pin>` shows its computer and opens that task's record in Tasks, `infinitary://open/message` opens Home with the message box ready to type, and `infinitary://open/home` opens Home.
A link that names a computer the phone does not keep opens nothing of its own: a card stays where it was and a task opens Home.
The small widget is one tap target, its first waiting card or Home; the medium and large sizes link each row.
The app's activity is exported, so another app can send it such a link too; it opens nothing more than a tap would, since a link carries ids only and opens only on a kept computer.
Titles must not show on a locked phone, so the widget is a home screen widget only, and on Android 16 and later it also declares `not_keyguard`, which keeps it off the lock screen's widget area.

Glance draws at most ten children in a row or column and leaves the rest out without a word, so the large size nests its rows in columns of their own; it takes no tint on a background picture, so the message box's outline is a box in the line color around a box in the widget's color; and it has no canvas, so the first mate is three tinted bitmaps.
`PhoneGlanceTest` covers the record's shape and version, its limits, what it holds of the recorded board and in what order, which slot the widget draws, that the push slot keeps only newer facts of the computer shown, and the links; `PhoneGlanceRulesTest` runs every case up to a small bound of which slot the widget draws, which push the slot keeps, and that each card and task link reads back as its ids; `PhonePushesTest` covers the facts a sealed push and withdrawal carry; `PhoneGlanceWriterTest` covers the sealed file, a key that no longer opens it, the stamp, one redraw for the same facts, and what Leave and forgetting another computer write.
`WidgetPicturesTest` draws each size in light, dark, Arabic and 200% text, the first mate at rest, the join line and the picker's preview.
The `widget` part (`WidgetJourney`) reads Android's record of the provider, places the widget through the emulator's own launcher, sees it say to join before a join and with the sample open, reads a waiting card's title and the waiting total from it once joined, opens that card with a tap, sees a new card reach it with no refresh, opens the card, task and message links, refuses a card link naming an unknown computer, checks that the sealed file holds no title, and sees Leave empty it.
The launcher places the widget at its small size, so the journey opens the task and message links the medium and large sizes carry rather than tapping their rows.

### App shortcuts

A press and hold on the app's icon offers three app shortcuts, the iPhone's Shortcuts in Android's form (`docs/ios.md`, "Shortcuts"): Message your first mate, Check what's waiting and Open a waiting card, declared in `res/xml/shortcuts.xml` with the same words.
An app shortcut opens an activity, so Message and Check open `ShortcutActivity`, a small panel in the app's look over a dimmed screen, in a task of its own that stays out of Recents, so the app in use stays under it and comes back when it closes.
A tap outside the panel, Back or Escape closes it, and Ctrl or Meta with Enter sends, as in the message box; a long answer scrolls inside it.
The panel holds the connection only while it shows, so one left with Home, another app or the screen turning off lets it go as the app's own window does.
Android starts each app shortcut on a cleared task, so every start opens a fresh panel: Check tries the computer again and Open reads the record again, and a Message panel still sending is closed with its answer unshown: a message already handed to the computer still goes, once, and one still waiting for the computer to come in reach is not sent.

Message asks for the words, then sends them once through the message box's own send to the computer shown, through the kept session; with no window of the app showing, Tailscale and the connection start for it as Home's do, and while a window shows, that window keeps them.
`PhoneShortcut.send` waits at most 15 seconds: it says Sent only after the computer accepted the message, then closes after a moment; that nothing was sent when the computer stayed out of reach or contact went before the message left; the computer's own reason when it turned the message away; and to check before sending again when the answer was lost or came too late.
It never queues or retries, and the limit ends only the wait, never a send already made.
Check tries the computer for up to 8 seconds; once its board is read it writes the widget's record (`PhoneGlanceWriter`) and answers from it, and otherwise it answers from the kept record, saying the computer is out of reach and the time of its facts (`PhoneShortcut.said`).
Open a waiting card opens the record's first card through the widget's card link, as a widget tap does; with no card waiting it opens Home and says so in a panel over it, as the iPhone answers in a dialog.
With no computer joined, as with the sample open or after Leave, each says to open Infinitary and join a computer, and opens nothing.
None answers a card or changes work beyond the one message, and none runs on a locked phone: Android starts app shortcuts only from an unlocked launcher, and the panel does not show over the lock screen.

Beside the three, the record's waiting cards are offered as dynamic shortcuts in Home's order (`CardShortcuts`), each opening its card through the widget's link; they follow each change of the record's waiting cards, so after Leave none is offered.
A write with the same cards asks nothing of Android, which allows an app out of the foreground about ten shortcut updates a day; an update that limit refuses, which Android answers with false, is asked again at the next write.
A card shortcut placed on the home screen cannot be taken off it by the app, so once its card no longer waits it takes the words Open a waiting card and then turns off, and a card's title stays outside the app only until Android takes that retitle; it turns on again if the card waits again.
Android's App Functions are left out.

`PhoneShortcutTest` ports the iPhone's `PhoneShortcutTests`: the live and kept answers, the join line, the words for each end of a send, where Open leads and the cards offered.
`PhoneShortcutSendRulesTest` runs every order of the computer coming in reach, the answer arriving, being lost or never coming, and the 15-second limit, over a set of moments around the limit on virtual time, and checks that each send answers by the limit, sends at most once, says Sent only when accepted, and says nothing was sent only when nothing left.
The pictures draw Message asking, sending, its answer and words it cannot send, and Check while it tries the computer and its answer from the record.
The `shortcuts` part (`ShortcutsJourney`) reads Android's record of the three shortcuts, starts each from the emulator's own launcher before a join and sees the join line, then once joined sends a message that is kept once, loses its answer, holds it past the limit, and sends with the computer away, checks live and from the record, opens the first card and another through its card shortcut, sees a placed card shortcut turn off once its card closes, opens Home with no card waiting, and sees Leave take the card shortcuts away.

### Secrets approvals

The phone approves secret uses as the iPhone does (`docs/secrets.md`, "Remote decisions"; `docs/ios.md`, "Settings").
Its approval key is a P-256 key in Android Keystore, made for this one purpose, in StrongBox where the phone has it and its trusted environment otherwise, with a small record of the device's id and the key's alias in the app's private preferences, which no backup carries; one key serves every computer (`ApprovalStore.kt`).
Each signature needs the person now: a Class 3 fingerprint or face, or the screen lock, through androidx.biometric's prompt, one prompt per decision.
Android 10 cannot tie the screen lock to one signature, so there the key signs only within a few seconds of the screen lock's own question, asked for that decision.
A phone with no screen lock keeps no key and says to set one; removing the screen lock makes Android drop the key, and turning approvals on again offers a new one.
Settings → This phone → Secrets approvals holds, while the computer's Secrets are set up and open, the Approves secret uses switch, the eight-digit code to compare with the computer's card, or that this phone can allow uses; turning it off is the computer's, so the phone says where.
The enrollment card's Confirm stays the computer's: the phone says to do it there and sends nothing (`PhoneSecrets.onComputer`).
On a use's card the phone keeps Only this time, Not now and Allow for this task, signs every row its press did not read unticked in `infinitary-secrets-decision/2`, and a cancelled prompt leaves the use waiting with a line saying nothing was confirmed.
An ask to keep a secret draws one masked field per secret on the card's face, and a bring card one tick row per secret, sending only the pass and the ticked ids; a bring that hands kept keys to its program is signed as an Only this time is (`PhoneSecretAsk.kt`, `PhoneSecretBring.kt`).
The phone lists `secrets-ask` and `secrets-bring` in its hello, so the computer keeps Save and Bring into Secrets on its cards.
The `cards-secret` part (`CardsSecretJourney`) keeps a secret from a stale and then a fresh ask, after Chat turns the ask to its back with the caret in the back's field and a reply shows in the back's thread, `cards-secret-bring` (`CardsSecretBringJourney`) ticks and brings one row and ends a `.env` read without bringing, and `secrets-approvals` (`SecretsApprovalsJourney`) turns approvals on, compares the code, allows one use with the emulator's screen lock PIN, refuses one, cancels the prompt and allows three rows with one press, all against the test home's real Secrets; the kit's `ApprovalTest` checks the Kotlin `PhoneDecision` bytes against the iPhone's signed fixtures.

### Take over

Out of reach, Your computer offers Take over with each computer that keeps a copy of the record, as the welcome lists them, read live over that computer's own `/phone` link pinned to its key (`inf:standby:offer`), as on the iPhone (`docs/devices.md`, "Taking over from a phone"; `TakeOverSection.kt`, `PhoneTakeOver.kt`).
Take over asks once in place, then the fingerprint, face or screen lock, and sends `inf:standby:take-over`; the phone then finds the home on that computer with no new code.
The `take-over` part (`TakeOverJourney`) starts a standby with `tests/helpers/phoneTakeOver.ts`, stops the home, takes over and checks the phone is live at the new home while the old one and a second new one are refused; the journey runner forwards each port the standby lists in `standby-state` while the class runs.

### Reaching a computer at another address

The phone checks the computer a move goes to, as every other device does (`docs/ios.md`, "Moving the first mate"): its hello lists `home-move-reach-phone`, so the old home asks it `inf:devices:reach` by `inf:view:ask` and the phone answers by `inf:view:answer` (`PhoneMoveReach`).
Each address is dialed at once, as one TLS 1.3 handshake pinned to the pin the ask carries, for 5 seconds (`PinnedTransport.dial`), and through the phone's Tailscale device too for a tailnet address while it is on.
Another key reads as `other-key`, a refused or dropped connection as `refused` and no answer as `no-answer`.
Out of reach, the computer's row on Your computer offers Reach <name> at another address under the out-of-reach line (`ReachAnother.kt`): the link opens a field, Cancel and Try it, where a host alone takes port 47623.
Try it dials that address once and keeps it first in the saved addresses only where the computer answered with its own key, then dials again at once; another key, no answer or text that names no address keeps nothing, and the line above the field says which.
Once in reach there, the phone gives the computer the address by `inf:devices:added-address:add` when its welcome lists `home-added-addresses`.
The `move-reach` part (`MoveReachJourney`) has the test home's computers a move could go to listen; the journey runner forwards each port `reach-listens` names and tells the home with `reach-forwarded-<port>`, since the first ask dials them at once.

### Keyboard

| Keys | Does |
| --- | --- |
| Ctrl+1, Ctrl+2, Ctrl+3 | Home, Tasks, Activity |
| Ctrl+4 | Panels, while the computer has one to show |
| Ctrl+Shift+F | Search Tasks |
| Ctrl+Shift+C on Home's crew scene | Browse the crew: Tab selects each crewmate in turn, Space opens its summary, Escape stops |
| Ctrl+Shift+P | The project filter, on its checked row: the arrows move and Enter picks |
| Ctrl+Alt+Shift+P | Show all projects, while a project is focused |
| Ctrl+Shift+] and Ctrl+Shift+[ | The next and previous card on Home, going round past either end; held, each turns one card |
| Ctrl+Alt+Shift+] | The next new card on Home, as "N new" does |
| Ctrl+Shift+M | Put the shown card aside, or hide the card a panel shows; on a compact window, close a record over Home or Tasks |
| Ctrl+Shift+K | Put the on-screen keyboard down, keeping the words |
| Ctrl+, | Settings; inside Settings, back to its list |
| Up and Down arrows on the Settings list | Move among its rows, starting on the first row of the side shown: Your computer on First mate, the first row on This phone |
| Ctrl+I | Your computer: the arrows move among the kept computers and Enter shows one |
| Ctrl+J, Ctrl+Shift+J | The shown card's next or previous question, with focus on it so its keys answer it |
| Ctrl+Enter | Send the message box or the Steer box |
| Ctrl+Alt+C | Call the first mate while the message box shows; during a call, end it from anywhere |
| Ctrl+Alt+U | Mute or unmute yourself during a call |
| Ctrl+backslash | Turn the shown card over to its thread, or back to its face |
| Ctrl+Z on Home | Undo a choice Swipe to decide holds |
| Ctrl+C in the Crewmate tab | Stop |
| Context-menu key on a row | Open record, Pin and the row's moves |
| Arrow keys on the theme tiles | Pick a theme |
| Left and right arrows on a Settings page's choice | Step the choice, such as Usage's period or a project's rigor |
| Arrow keys, + and -, 0 on the crew scene | Pan, zoom, and back to the opening size |
| Ctrl+[ | Back: from a task's record to Tasks, from a record over Home, and from a Settings page to its list |
| Escape | Close the record or the sheet on top; with a record's drop question open, Cancel |

The Meta key works in place of Ctrl, except for Stop, and every control is reached with Tab and pressed with Enter or Space.
One table holds each command's keys and words (`PhoneKeyCommand`, `PhoneKeyCommands.kt`): the workspace matches presses against it, and the activity gives Android's own shortcut list, which Meta+/ or a keyboard's shortcut key opens, the same rows in the app's language (`onProvideKeyboardShortcuts`).
A command never takes a key a text field needs: the new chords all hold Ctrl with Shift or Alt, which no field types, and Ctrl+Z stays the field's own undo while a field holds the focus.
Tab leaves a field of several lines, such as a card's reply on its face or back, a note's comment, the message box or the Steer box, for the next control rather than typing a tab, and Shift+Tab leaves it for the one before (`TabLeavesField.kt`).
The shortcuts keep working after the control holding the focus goes away, such as the Tasks search after Close search or Escape: Compose then focuses nothing, so the workspace takes the focus back (`PhoneWorkspace.kt`), while an open record keeps its own.
A tap in a card's body gives its page the focus, and on a touch screen a body drawn again, as when one of a run card's rows leaves, hands it to no field: Compose would otherwise search down from the page it is removing and focus the reply field, opening the keyboard with nothing pressed (`focusLeavesPageOnPress`).
A press on a field still takes the focus, and a hardware keyboard's arrow keys, which leave touch mode first, still move it out of the page.

#### How Android's keys compare

Each command the iPhone binds has the Android row above, with Ctrl or Meta for Command, and each row of `docs/keyboard.md` compares as below.

| `docs/keyboard.md` and the iPhone | Android | Why they differ |
| --- | --- | --- |
| ⌘1 to ⌘4 press a card's choices on the Mac | Ctrl+1 to Ctrl+4 pick the tabs | The iPhone binds ⌘1 to ⌘4 to its tabs, and the phones keep the same keys for the same thing |
| Show all projects, chosen by name on the Mac and from the View menu on the iPhone, with no key | Ctrl+Alt+Shift+P | Android has no menu bar to list it, so it takes Focus on a project's chord with Alt, as the next new card's chord adds Alt to Next |
| ⇧⌘M on the iPhone's Tasks record sheet and crew record | Ctrl+Shift+M closes a record over a compact window's Home or Tasks | The same |
| The iPhone's Appearance takes the up and down arrows between its rows | Android's own focus search moves among Appearance's rows with the arrows | Compose moves focus by the arrows already, so no key of the app's own is needed |
| ⌘K, ⌘L, ⇧⌘L, F6, ⇧⌘U, ⌥⇧⌘M, ⇧⌘A, ⌘F and ⌘G, ⌘S, ⌥⌘P, ⌘+ ⌘- ⌘0, the cursor and visual modes, and every command chosen by name | None | The iPhone has none of these either: the phones have no command search, window parts, side views, card list, find field, cursor, ambient music or zoom of their own, and Android adds no feature the iPhone lacks ("The rules both phone apps keep") |
| A panel's own commands (`docs/keyboard.md`, "A panel's commands") | None | A phone's panel is the computer's page read on the phone, and neither phone runs a panel's commands |
| Two-key shortcuts and key changes | None | Neither phone keeps a keymap of its own; each phone's keys are fixed |


### The crew scene

The crew scene draws on its own `SurfaceView` with its own render thread and `Choreographer` clock, so a slow scene frame never stalls a swipe or a tap on the Compose screens.
Its painters port the iPhone's (`PhoneCharacter`, `PhoneCrewPainter`, `Character*`, `PhoneScene*`) and keep replaying the desktop's traces from `generate-phone-scene.ts`.
A GLES 3.0 pen ports the iPhone's GPU pen and its shaders, and an `android.graphics.Canvas` pen is its reference; the two agree on at least 99.5% of pixels within 4/255, as on the iPhone.
The scene asks for its frame rate with `Surface.setFrameRate`, reports its work to an ADPF performance hint session on Android 12 and later, and reads the thermal headroom on Android 11 and later, or the thermal status on Android 10 and on a phone that gives no headroom forecast.
Home shows the scene under the whole window while no card is on its stage, as the iPhone does; `SceneRenderer` owns the thread, `CrewSceneHost` keeps it for as long as Home lives, and `SceneRendererThreadTest` holds that a stalled main thread never stops it.
The first second after the surface arrives is never judged late, while the pen builds its programs, and neither is the first frame after the scene rested.
The first mate's state reaches accessibility as the iPhone's does: idle or working once the computer has said which, and Activity unknown until it has, such as on an older computer that sends no scene state.
While a call with the first mate is on, the first mate holds its listening pose, and its ember burns while its turn runs, as on the desktop and the iPhone (`CharacterState.of`).
Each crewmate and program the last frame drew is a part a person can press, this computer's and another's: a tap finds the one the frame on screen drew under the finger as it landed, and while an accessibility service listens each also stands as a button named by its key and title and read with its state (`crew-task-<id>`), refreshed ten times a second; with none listening, no control is laid out per crewmate.
A press opens the crewmate's summary in a sheet, as the iPhone's `PhoneCrewSummary` (`CrewSummary`): the board row at once, then the task record's own read polled each second and at once each time contact comes back (`PhoneSession.reachCount`), in the desktop's words, with a program's parts counted; a key in it shows that task in the same sheet, and Open task opens the task's record over Home, or in the sidebar on a wide window.
While a summary is open the scene stands still, its brackets on the crewmate, and the scene lights that crewmate's project.
With more than one group on the scene each computer's name sits under its formation, Activity unknown under one out of reach, and a press on the name lists that computer's crew.
A pinch, or a mouse wheel about the pointer, shows more of the scene and stops at the opening size; a right-click on the empty scene goes back to it, as 0 does, and Ctrl+Shift+C browses the crew from the keyboard, as Shift-Command-C does on the iPhone ("Keyboard").
As on the iPhone, the first character a person sees after joining greets them, the scene a person's own presses uncover by emptying the stage fidgets once, and every shown character plays the emotes the computer's first mate plays.
The level it settles at is kept in the app's preferences for the next start and handed to the computer's diagnostics where sharing is on (`docs/sharing.md`).

The scene steps through four quality levels by measured frame time and heat, never by a list of phone models.
A level changes softness and smoothness, never the crew's formation, paths or state colors.

| Level | Frame rate | How it draws |
| --- | --- | --- |
| Full | up to 120 Hz | Every effect, as on the iPhone |
| Light | 60 Hz | Glow blurred at half size |
| Lean | 30 Hz | Glow from pre-drawn sprites, no blur passes; Battery Saver caps the scene here |
| Still | one frame | One settled frame, when animations are removed, the scene is hidden or the app is in the background |

Animations are removed when the system's animator duration scale setting reads 0, which the scene reads itself rather than through `ValueAnimator`: Android keeps the process's own copy of that scale at its old value when the process reached the window manager before the setting changed and opened its first window after, and the scene would then stand still with animations on.

It steps down after 3 late frames in 2 seconds, or when the thermal headroom passes 0.75.
It steps up after 20 seconds with no late frame and headroom under 0.5, and each phone starts at the last level it held steady.
A level that held 20 seconds is settled before that moment's step up can move it, so a phone that drops back from each try at the level above still settles at its own.
A frame is late against the level's interval or the display's own current one, whichever is longer, so a fast display held at 60 Hz does not step Full down.
The levels a phone is meant to hold are in "The emulator tiers"; the thresholds above are the app's own, and the tiers measure them without tuning them.

### Grouping the crew

Settings → Appearance holds Group crew animation, this phone's own choice of By computer, By project or No grouping (`docs/crew-orbits.md`, "Grouping the crew"; INF-14053's plan), kept in the app's preferences beside its Theme (`PhoneCrewGrouping`, owned by `PhoneAppearance`) and never sent to the computer, as on the iPhone (`docs/ios.md`, "Grouping the crew").
Three pills sit under its name with the line "Set on this {device} only.
Your computer and your other devices keep their own choice.", one Tab stop whose left and right arrows move the choice.
The row shows while the computer lists `crew-grouping` and has two projects of the person's own, a second computer runs work, or the choice is other than By computer.
A phone with no saved choice takes the computer's current choice once: it reads it at each reach and from the preferences push, and saves the first it hears as its own (`PhoneCrewGrouping.seed`), so later readings change nothing it draws; it lists `crew-grouping-none`, so it hears No grouping as it is.
The crew stage seats each crewmate as the desktop's rule does (`PhoneCrewGroups`, replayed in `PhoneCrewGroupsTest`): with No grouping, every crewmate in reach on the first mate's unnamed ring and an away computer's crew in that computer's group.

### Floating surfaces

The iPhone draws Liquid Glass on four surfaces: the top strip, the floating message box, the notices (a change taken back and a new card) and sheets.
On Android those four are frosted, blurred and tinted, on Android 12 and later while the scene holds Full or Light; everywhere else, and whenever Android turns window blur off, they draw the solid panel the iPhone draws before iOS 26 (the captain's glass answer on INF-10335).
The strip, the message box and the notices blur the screen under them with Haze; a sheet blurs what lies behind its window with Android's window blur.
A view cannot blur a `SurfaceView`'s pixels, so over the crew scene the scene's own pen blurs and tints the region under each floating surface, which then draws only its border.
The frost draws the screen under it in an offscreen layer, where Android's GL renderer ends the app when it draws a WebView there itself through a scratch surface it cannot get: none when the WebView's part inside that layer is empty or taller than the GPU's largest texture.
So every WebView reaches the frost from a layer of its own, which the frost copies: a card body from its card's rounded corners, a panel's page from the hardware layer `PanelPage` gives it.
A WebView taller than the GPU's largest texture fits no layer, so Home and Panels draw the solid panel while they keep a card body or a panel's page that tall (`PhoneGpu`).
Both looks are pictured in the checks.
A sheet that opens half way goes whole once the software keyboard comes up for a field in it (`PhoneSheet`), since the keyboard would otherwise cover its lower half; it stays whole when the keyboard leaves.
Back on a sheet goes to the sheet's own back, such as a page's Back to Settings, before it slides the sheet away: Material's sheet would close itself on Android 13 and later ahead of the software keyboard and the page, so `PhoneSheet` turns that off and hides the sheet itself.
From the sheet itself a hardware keyboard's up or down arrow enters the sheet at its first stop, and a focused control that leaves, as a page's rows do when another page opens, hands the focus back to the sheet.
A scroll by TalkBack or another accessibility service moves only Settings' page, never the sheet: Material hands a scroll past the top on to the sheet, which would drag it down, even off the screen.
The app keeps Infinitary's own tokens, fonts and color themes and does not use Dynamic Color; the design skill's `components/devices/PhoneView.prompt.md` gains an Android section before the first screen is built.

## Quality without a phone of our own

The crew owns no Android phone, so the app's quality rests on emulators and Google Play's free pre-launch report (the captain's devices answer on INF-10335).
No paid cloud phone lab runs; adding one waits for a new answer from the captain.

1. **Logic tests** run on the JVM and replay the iPhone kit's fixtures and the Android outputs of the phone generators, on every Android change.
2. **Screen pictures** are taken with Roborazzi in light and dark, in Arabic, at 200% font size, and at compact, wide and folded sizes, on every Android change; they are the before and after pictures each changed view needs (`docs/testing.md`, "Capturing pictures of a change").
3. **Emulator journeys** drive whole flows with Compose UI tests against a disposable desktop home launched through `tests/e2e/launch.ts`, on request, dealt into jobs by the parts a change reaches.
4. **Emulator tiers** stand in for a low, mid, high, foldable and tablet phone by memory, screen size and refresh rate, run the tablet's journeys and fold the foldable, and hold the crew scene to a frame budget; an emulator draws with neither a real phone's graphics driver nor its heat, so a pass catches regressions, not every phone's behavior ("The emulator tiers").
5. **Play's pre-launch report** installs every uploaded build on Google's own phones and reports crashes, ANRs, accessibility warnings and screenshots.
6. **The closed test** brings people from issue #201 onto the app from Phase 1, and Android vitals report their crash and ANR rates.

## The emulator tiers

A request runs the journeys on one default 320 by 640 emulator, the `compact` shape, and on five more shapes made by `scripts/android-emulator.ts` from `ANDROID_SHAPE_SPECS` in `scripts/android-devices.ts`:

| Shape | Memory | Screen | Meant to hold on a phone |
| --- | --- | --- | --- |
| `phone-low` | 4 GB | 720 by 1600 at 280 dpi | Lean or better |
| `phone-mid` | 6 GB | 1080 by 2400 at 420 dpi | Light or better |
| `phone-high` | 8 GB | 1440 by 3120 at 560 dpi | Full |
| `foldable` | 8 GB | avdmanager's `7.6in Foldable`, 2208 by 1840 open | Full |
| `tablet` | 8 GB | avdmanager's `pixel_tablet`, 2560 by 1600 | Full |

The foldable's definition is the one the hosted image's avdmanager lists; it has no `pixel_fold`.
Each shape's AVD lives in `ANDROID_AVD_HOME` so the emulator action starts it rather than making a default one beside it.
Each shape sets `hw.ramSize` and `hw.lcd.vsync`, and the phones their screen by hand; `scene-tier` checks the guest's memory and width class against the shape before it judges the scene, so a mislabeled emulator fails instead of passing a level it never earned.

`ANDROID_PARTS` gives a row a `devices` list and a `why` for each entry, as `PHONE_PARTS` does.
The tablet runs the parts whose iPhone parts also run on an iPad, except any `TABLET_WAITING` in `scripts/android-test-plan.ts` names with what stops it (`tests/android-devices.test.ts` compares the lists).
A wide screen has a sidebar picker and a card row narrower than half the screen, so the shared journeys read the tab, the window's orientation and the card page the stage shows through `tabRes`, `isWide` and `shownOf`, the widest card page on screen, rather than the phone's strip or a share of the screen's width.
A tablet's natural pose is wide and on its side it is compact, so a part that checks both layouts, such as `talk-tasks`, turns it.
`scene-tier` runs on all five, `fold` and `fold-control` on the foldable only, and none of them on `compact`.
A shape's parts go to jobs of their own, since a job boots one emulator, and `scripts/android-part-times.json` records each part's time per shape, falling back to the `compact` time for a part not yet recorded on a shape.
The journeys job's name does not change; the shape is in the matrix and the job summary.

`FoldControlJourney` folds, half folds and unfolds the foldable, and `FoldJourney` reads Home's layout in each pose, half folded turned on its side among them.
The journey asks `scripts/android-device-control.ts`, which the runner forwards to the emulator, to run `adb emu fold`, `adb emu posture 2` and `adb emu unfold` on the host, and waits for the system's committed device state to change.
The emulator numbers the foldable's device states from 1 while the Google APIs image maps postures from 0 as a Pixel foldable does, so the open emulator would read as closed and report no fold; before the foldable's journeys `scripts/android-journeys.ts` renumbers the states from 0 as root and restarts the framework (`foldStatesFromZero`).
The foldable's postures are 1 closed, 2 half-opened and 3 opened; the emulator also lists 4 flipped and 5 tent, which the app does not treat differently.

### What a pass proves

`SceneTierJourney` joins, opens the 24-crewmate drift scene and watches the crew scene for 60 seconds, reading the `CrewScene` log: a window of frame counts and frame work every 5 seconds and each level the governor keeps.
The scene draws on Home's empty stage from the join until the drift card takes the stage, for as long as the test home and the runner take to raise it, and stops while the card holds the stage, so the journey judges only the windows logged after it presses the card's Got it and leaves out the first two of those, the scene's start back on the stage.
The journey watches with no accessibility service listening, as on a phone with none turned on, and fails if one listens during the minute.
UiAutomator is itself an accessibility service, and while one listens the stage lays out a control per crewmate ten times a second ("The crew scene"), each a frame of the whole window that the emulator draws in software beside the scene; with it on, the scene drew a quarter to a half fewer frames, each with up to twice the work, and on a busy runner a few slow seconds took phone-high past its budget (INF-15026).
So for the minute the journey's UiAutomation lets go of accessibility (`UiAutomation.FLAG_DONT_USE_ACCESSIBILITY`), and UiAutomator's next call takes it back.
An emulator draws in software (SwiftShader) with two cores: a frame's work takes 40 to 550 ms where a phone's GPU takes a few, the scene starts at Light and steps down to Lean within four seconds on every shape, and the display reads 45 Hz where the shape asks for 90 and 60 Hz where it asks for 120.
So a pass proves that:

- the emulator is the memory and width class its shape names;
- the scene runs for a minute on a screen of that size, steps down and settles at Lean or better with no crash;
- the scene moves once animations are back on, in a process that read the animator scale while they were off, as the journey's own process does before it turns them on;
- the work of a frame stays within the shape's `workP95BudgetUs`, 1.5 seconds, about three times the slowest window measured after the scene's start back on the stage with no accessibility service listening (0.5 seconds at the worst), so a change that makes a frame much dearer fails while a few slow seconds of the shared runner pass.

A pass does not prove that a phone holds Full, Light or Lean, that a real GPU or its driver draws the scene correctly, how hot a phone gets, or a 90 or 120 Hz display.
Those rest on the pen agreement tests, the scene levels' own JVM tests and Play's pre-launch report, and the Full, Light and Lean targets above wait for a real phone's reading from the closed test.

### Phase 1's emulator tier gate

The gate in "Phases" is met by a request that ran every shape: [android run 49552709902](https://github.com/infinitary-labs/infinitary-apps/actions/runs/49552709902), whose 16 emulator jobs all passed.

## CI and releases

The Android lane is `android.yml` on GitHub's free `ubuntu-24.04` runners: it runs on request and from releases, never on pull requests, as `phone.yml` does.
It takes no time from the phone Macs, and Android jobs never go to their queues.
`android/**` stays out of the desktop's branch check and `main`'s full check, as `ios/**` does.
The swept batch runs the logic tests and pictures when a batch member changes `android/` or a phone generator; journeys stay on request.
How a task requests it and how its journeys are chosen is `docs/testing.md`'s, "The Android check on request".

## Releases on Google Play

`.github/workflows/android-release.yml` is dispatched from merged `main` with a numeric Android `version`, such as `0.1.0`; a dispatch from a branch is refused before anything is built.
Every job runs on GitHub's free `ubuntu-24.04` runners and checks out the commit the dispatch recorded; none takes a Mac.
The version code is the workflow's run number, so every upload has a new one, and Play refuses a version code it already holds.
A rerun of an upload is refused, as `ios-release.yml` refuses one, by the bundle job itself before it lays out the upload key, since rerunning failed jobs keeps the first attempt's request checks.
An upload whose outcome is unknown is never sent again: Play Console's internal track shows what it holds, and a new request uploads under a new version code.
`scripts/android-release.ts` runs each step.

An upload runs four jobs in order, each only after the one before passed:

1. **Android checks.**
   The whole Android lane, `android.yml`, at the recorded commit, with every emulator journey part.
2. **The bundle.**
   `:app:bundleRelease` builds the release app bundle with R8 in full mode and resource shrinking, and with the Baseline Profiles the libraries ship, such as Compose's, and the app's own once it writes one.
   The build signs it with the upload key, and a check refuses a bundle that `jarsigner` does not verify, or one without a Baseline Profile or the R8 mapping Play needs to read its crash reports.
   Gradle Play Publisher then uploads it to Play's internal track through the service account.
   The signed bundle is kept as the run's artifact for 14 days; it holds no secret.
3. **The internal track.**
   The job reads Play's internal track back and passes only when it holds the build's version code in a completed release.
   Play offers no API for the pre-launch report, so the run's summary says where to read it: Play Console, Test and release, Pre-launch report, about an hour after the upload.
4. **The tag.**
   The build's source commit is tagged `android-v<version>`, apart from the desktop's `v<version>` and the iPhone's `phone-v<version>`, as "The phone's tag" in `docs/ios.md` says; it is the only job whose token may write.

Play App Signing holds the key the installed app is signed with, so the upload key only proves that an upload came from this project, and Google can replace a lost one.
The upload key and the service account's key are kept in Infinitary's Secrets and copied to the `android-release` environment, which only `main` may use; only the bundle, internal track and move jobs name it, and the bundle job reads `main`'s Gradle cache without writing one.

A move sends a build the internal track already holds to the closed test (Play's `alpha` track) or to production: dispatch with `move` and `build`, the upload run's number.
Each move asks the captain first, as TestFlight's external groups and the App Store do.
The move job captures and validates the localized listing before it publishes the supported assets and moves the build.
Play reviews the build before testers or people get it.
Foldable pictures are staged separately in Play Console ("The listing").
The closed test's testers are the people from issue #201, as a Google Group the crew makes and adds to the closed track in Play Console in the task's browser, after the captain signs in and on their yes.

A view-breaking desktop release waits for the Android build as well as the iPhone's (`docs/alpha.md`, "The phone goes first").

### The one-time Play setup

The crew does the setup after merge; the captain gives only the sign-ins and the consents each step names.

1. The captain signs in to Play Console and Google Cloud in the task's browser.
2. In Play Console, the crew creates the app **Infinitary** with the package `com.getinfinitary.app`, and accepts Play App Signing on the captain's yes.
3. The crew makes the upload key, a PKCS #12 keystore whose one key has the alias `upload` and the same password as the store, inside an `infinitary-secrets-axi bring` run, which keeps the keystore and its password in Infinitary's Secrets without any agent seeing them.
4. In Google Cloud, the crew makes a service account and keeps its JSON key in Secrets the same way, then invites it in Play Console's Users and permissions for this app only, allowed to release to testing tracks and production and to manage the store presence, since a move publishes the listing.
5. On the repository, the crew creates the `android-release` environment through GitHub's API, allows deployments only from `main`, and sets `ANDROID_UPLOAD_KEYSTORE` (the keystore in base64), `ANDROID_UPLOAD_KEY_PASSWORD` and `PLAY_SERVICE_ACCOUNT_JSON` from Secrets with `infinitary-secrets-axi inject`.
6. Play takes a new app's first bundle only from Play Console: the crew dispatches with `hand_upload`, which builds, checks and keeps the signed bundle without sending it, and uploads that bundle to the internal track in the task's browser.
   Every later upload goes through the workflow.
7. Once Play App Signing holds the app's signing key, the crew downloads its certificates from Play Console's App signing page and adds each one's SHA-1, beside the debug certificate's, to the Firebase Android API key's Android app restriction in Google Cloud's Credentials page, so builds Play signs get FCM tokens ("Card alerts").
   A quantum-ready signing key brings more than one: the deployment certificate, which the Digital Asset Links snippet names, and the hybrid key's classical and post-quantum certificates.

### The listing

`packaging/play-store/` keeps the store listing in the layout Gradle Play Publisher reads: each catalog language's title, short description and full description, and the icon and feature graphic.
`packaging/play-store/README.md` says where each part comes from.
`android-play-pictures.yml` builds the app once and takes 15 pictures of its built-in sample in each of the 12 languages: eight phone, three foldable and four 10-inch tablet.
The picture jobs use free hosted Ubuntu and Google's Play emulator profiles; they need no joined computer, Play sign-in or release signing key.
The release does not commit the pictures: the workflow keeps the complete listing as `play-store-listing`, with review captions from the catalog beside the PNGs.
An Android workflow request with `parts: play-listing` previews those same assets without touching Play.
The crew checks each PNG before requesting the move.
A move refuses missing or over-limit text, incomplete picture sets and foldable sets without a 1:1 inner, 4:3 inner landscape and 10:16 outer portrait image in every language.
The Android Publisher API does not have a foldable screenshot type.
The crew stages the reviewed foldable pictures in Play Console and checks the slots before a production move; the job publishes the supported assets only.
Once a production move is live in Play, `GOOGLE_PLAY_PAGE` in `src/shared/sitePages.ts` gets the listing's address, so the desktop's Get the app step and `infinitary link --phone` name Google Play beside the App Store.

## The parity ledger

The ledger is empty.
Every part in `PHONE_PARTS` names its Android counterpart through `ANDROID_PARTS`'s `iphone` field; `weak-link` uses a kit test instead of driving a screen.
A new iPhone part adds its Android check in the same change.
The parity test refuses a phase-only row or a missing counterpart.

The native phrase check compares generated catalog IDs used by production Swift and Kotlin and native metadata, not the full catalog bundled by both.
Each one-sided ID has a reason in `tests/fixtures/phone-phrase-exceptions.json`.
Platform-specific words name the difference; outstanding shared work names its owner.
The check refuses unlisted differences and stale exceptions.
It does not measure feature or runtime translation parity.

The approved exceptions have no part in `PHONE_PARTS` beyond `sample` and `cards-swipe`, each with its journey: the widget and app shortcuts are checked by their own tests, as `PhoneGlanceTests` and `PhoneShortcutTests` check them on the iPhone; on Android the widget has `PhoneGlanceTest` and the `widget` part ("The home screen widget"), and the app shortcuts have `PhoneShortcutTest`, `PhoneShortcutSendRulesTest` and the `shortcuts` part ("App shortcuts").
