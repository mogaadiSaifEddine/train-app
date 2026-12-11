# Feedback: Quitari (قِطَاري) and Farhoum (فرحوم)

**Apps:** https://quitari.kieda.online/ · https://farhoum.kieda.online/
**Date:** 11 December 2026
**How we tested:** Chromium at phone size (390×844, Android user agent), GPS set to central Tunis, on a fast desktop connection. We tapped through both apps and read the page source. We could not hear audio, so Farhoum's voice features were not judged.

---

## Summary

Both apps solve real Tunisian problems, and they have personality. The genie and the station look are memorable, and the train data is impressive (149 stations, about 387 trains, the winter 2026–27 timetable, live SNCFT positions).

The main problems are **weight** and **too much on one screen**:

- **Quitari is a 24 MB HTML page.** Even on a fast connection it took 7–9 seconds to load. On Tunisian mobile data, many users will see a blank screen and leave.
- **The useful features are buried.** In Quitari, the map, trip search and crossing alert work well, but they sit below a disclaimer, a permissions screen, a clock, a radio and a Quran verse.
- **Farhoum hardly works without sound.** After the lamp, the screen shows the genie and six unlabelled buttons (1–6). The real menu is in the page but hidden behind the genie.

If you only do three things:

1. **Quitari:** take the timetables and track data out of the HTML and load them on demand, aiming for a first load under 1 MB.
2. **Quitari:** open straight onto the map or the trip planner. Move the clock, radio and weather elsewhere.
3. **Farhoum:** show the menu on screen and label buttons 1–6.

---

## Quitari (قِطَاري)

### What works well

- **The map in full-screen mode looks great.** It shows rail lines, station names, train icons and your GPS position.

  ![Full-screen map](screenshots/quitari-3-map-fullscreen.png)

- **The train card is excellent:** tap a train to see "Train 189, Erriadh → Tunis, now between Tunis and Jebel Jelloud". The genie driver is a lovely touch.

  ![Train card](screenshots/quitari-4-train-card.png)

- **Trip search works.** Tunis → Sousse Départ returned 07:25 → 10:10 (2h45) with the weather at both stations.
- **It's honest about data quality.** The warning that live SNCFT data looks like yesterday's at this time, and the "timetable estimate only" label, are good practice.
- **The one-time permissions screen** explains clearly why GPS, sound and notifications are needed.

### Problems, most important first

#### 1. The page is too heavy (critical)
- The HTML is about **24 MB**. Two inline scripts are about 8 MB and 5 MB, and that's most of it.
- **Fix:**
  - Move timetables, rail polylines and station tables into separate JSON files.
  - Fetch them only when needed (for example, only the lines near the user), and cache them in the service worker or IndexedDB.
  - Compress everything (gzip or brotli).
- **Target:** under 1 MB for the first screen.

#### 2. Too many steps before anything useful (high)
- The current path is: a French legal disclaimer, then the permissions screen, then a home screen showing a clock, traffic lights, temperature, a Quran verse and a radio.
- The map is about two screens down, and the whole page is about **10.5 phone screens tall**.
- **Fix:**
  - Replace the disclaimer with one short Arabic sentence and a "Read more" link to the full text.
  - Open directly on the planner or the map.

  ![Home screen](screenshots/quitari-1-home.png)

#### 3. Everything is on one long page (high)
- There are about 69 buttons on one scrolling page: planner, radio, world radio, weather, map, map tools, departures, arrivals, comparison tables, and 8 different "stop this alarm" dialogs.
- **Fix:** split it into 3–4 tabs with a bottom navigation bar:
  - **Trip** (planner)
  - **Live map**
  - **Crossing alert**
  - **Station board** (departures and arrivals)

  Radio, weather, the clock and the verse can move to Farhoum or into a "More" menu.

#### 4. Developer tools are mixed in with user features (medium)
- Buttons such as "load nearby tracks (Overpass)", "show discovered stations (segment alert)", "refresh comparison" and "test the alert" are aimed at developers, not travellers.
- **Fix:** move them into a hidden debug menu, for example one that appears after tapping the version number 5 times.

#### 5. The crossing alert needs to be very simple and very clear (high, because it's a safety feature)
- During the test, an alert ("train in 1 minute at Sayda Manoubia") appeared while I was planning a trip. Floating buttons covered part of the warning text.
- Start, test and stop controls are spread across the page.
- **Fix:**
  - Give the alert its own screen with one large status: **"Watching ✅"** or **"Not watching"**.
  - Provide one big start/stop button and one way to silence the alarm.
  - Never let floating buttons cover an alert.

  ![Trip result with alert](screenshots/quitari-5-trip-result.png)

#### 6. The map markers overlap (medium)
- Around Tunis station the labels "6", "10" and "243" sit on top of each other, so you can't read them.
- Tapping the number label did nothing. Only the train icon opens the card.
- **Fix:**
  - Cluster markers when zoomed out (for example with Leaflet.markercluster).
  - Make the label and the icon one tappable marker.
  - Make the tap target at least 44×44 px.

#### 7. The inline map is small, with a wall of buttons under it (medium)
- On the main page the map is only 328×230 px, followed by six large buttons.

  ![Inline map](screenshots/quitari-2-map-inline.png)

- **Fix:**
  - Let the map tab fill the screen.
  - Put layer options (satellite, stations, trains) in one small layers button on the map, as most map apps do.

#### 8. Station picker (medium)
- The list is 150 station names in Latin alphabetical order inside an Arabic interface.
- There are three "Sousse" entries (Arrivée, Bab Jedid, Départ) and two for Ghardimaou, which ordinary users won't understand.
- **Fix:**
  - Use a search box with Arabic and French names that matches as you type.
  - Group the parts of one city under a single name ("Sousse") and pick the right one automatically.
  - Show nearby stations first, using GPS.

#### 9. Trip results (low)
- Only one result was shown for Tunis → Sousse, for tomorrow morning.
- **Fix:**
  - Show the next 3–5 departures.
  - Let users pick a date or time.
  - Add a clear "Live" or "Timetable only" badge on each trip.

#### 10. Popups and sound (medium)
- The code uses the browser's `alert()` 13 times. On mobile these block the screen and look like errors.
- Audio starts automatically in several places.
- **Fix:** use in-app messages (toasts or cards), and play sound only after the user starts something.

#### 11. Small text and accessibility (medium)
- There are 44 places with font sizes under 12 px, which are hard to read outdoors in sunlight.
- Only 2 `aria-label`s, so screen readers will struggle.
- **Fix:**
  - Use 14 px or more for body text.
  - Add labels to icon buttons.
  - Check contrast, especially gold on dark blue.

#### 12. Mixed languages (medium)
- The UI is Arabic, but the disclaimer, download buttons, station names and train names are French.
- **Fix:** choose the language from the phone setting, offer a switch, and translate every label.

#### 13. Technical risks (medium)
- **Live data goes through public CORS proxies** (corsproxy.io, allorigins, codetabs). These can go down or be rate-limited at any time, and the alert depends on them. A small proxy of your own would be more reliable, for example a Cloudflare Worker like the ones Farhoum already uses.
- **`https://quitari.kieda.online/manifest.json` returns a 404** (the GitHub Pages "not found" page). The page embeds its own manifest, but remove or fix any reference to the external file.
- **Supabase:** the publishable key in the page is fine, as long as row-level security is on for every table.

---

## Farhoum (فرحوم)

### What works well

- **The lamp and genie idea is charming and memorable.**
- **It's built around voice.** It uses speech synthesis heavily and offers repeat, silence, voice speed, voice change, hourly time announcements, screen-reader mode and high contrast. That's a real strength for users who don't read easily.
- **It's the better of the two for accessibility** (14 `aria-label`s), and zoom is not blocked.

### Problems, most important first

#### 1. You can't see what the app does (critical)
- After the lamp, the screen shows the genie and six buttons labelled **1 to 6** with nothing else.
- Pressing "1" changed nothing visible; it probably speaks, which a user in a noisy place or with sound off won't hear.

  ![Farhoum after tapping](screenshots/farhoum-2-after-tap.png)

- **Fix:**
  - Label each button with an icon and a word (Weather, Restaurants, Trains, Radio, Quran, Map…).
  - Show a text line on screen for whatever the genie says.

#### 2. The menu is hidden (critical)
- Weather, restaurant menus, map, football results, help, voice settings and high contrast exist in the page but are positioned behind the genie image. Clicking "Météo 3 jours" failed in our test.
- **Fix:**
  - Put the menu in a visible place, such as a bottom sheet or a grid under the genie.
  - Make the genie smaller once the app is open.

#### 3. The first screen hides its own button (high)
- The title is faded behind the genie's hat.
- The main "Touchez l'écran" button is covered by the two download buttons.

  ![Farhoum landing](screenshots/farhoum-1-landing.png)

- **Fix:**
  - Show the download buttons only on desktop or after the first use, or move them into the menu.
  - Keep the title readable.

#### 4. Too many unrelated features (medium)
- Restaurants, groceries (Carrefour and Géant), weather, Quran, music, radio, football, trains and links to six sister apps.
- **Fix:** decide what Farhoum is, either "a talking assistant" or "the home screen for all kieda apps". Build the screen around that and show the 4–6 most-used actions first.

#### 5. Mixed languages (medium)
- The UI direction is Arabic (RTL), but the labels are French ("Mode marche : non", "Annonce horaire : oui", "Menus des restaurants"), with an "العربية" switch.
- **Fix:**
  - Default to the phone's language.
  - Use real toggle switches instead of ": oui / : non" text.

#### 6. Sound that starts by itself (low)
- Several elements autoplay. Unexpected sound in public makes people close the app.
- **Fix:** play only after the user taps, and remember their silence choice.

---

## Suggested order of work

| # | App | Change | Effort | Impact |
|---|-----|--------|--------|--------|
| 1 | Quitari | Load timetables and track data on demand; first load under 1 MB | Medium–large | Very high |
| 2 | Farhoum | Show the menu on screen; label buttons 1–6; show the genie's words as text | Small | Very high |
| 3 | Quitari | Open on the map or planner; short Arabic disclaimer | Small | High |
| 4 | Quitari | Tabs: Trip / Live map / Crossing alert / Station board | Medium | High |
| 5 | Quitari | Dedicated, simple crossing-alert screen | Medium | High (safety) |
| 6 | Both | One language at a time; translate all labels | Medium | High |
| 7 | Quitari | Station search with grouped cities; cluster map markers | Medium | Medium |
| 8 | Quitari | Hide developer tools; replace `alert()` with in-app messages | Small | Medium |
| 9 | Quitari | Own proxy for SNCFT data; fix manifest 404 | Small | Medium |
| 10 | Both | Larger text, labels on icon buttons, no autoplay | Small | Medium |

**One last suggestion:** watch 3–5 real people use each app (a student, a commuter, an older relative) without helping them. Note where they hesitate. That will confirm or correct everything above faster than anything else.
