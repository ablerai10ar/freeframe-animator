# Animation

A 2D animation app: draw frame by frame, or let the app make the in-between frames. No account and no internet needed.

<!-- build -->
## How to run

Double-click `index.html`. It opens in your web browser (Chrome, Edge or Firefox).

To share it online for free, upload this folder to GitHub Pages, Netlify or Cloudflare Pages.
<!-- /build -->

## Desktop app (Windows)

The same app can also run as a normal desktop program, with a menu bar, a real **Save** that writes to your project file (no more Downloads folder), **Save As** (Ctrl+Shift+S), and a "save changes?" question when you close. `.ffa` files open in it when you double-click them.

<!-- build -->
It uses Electron, so it needs [Node.js](https://nodejs.org) once to set up. In this folder run:

```
npm install --save-dev electron electron-builder
npm start
```

`npm start` opens the app. To make a Windows installer and a portable `.exe` (in the `release` folder):

```
npm run dist
```

On a Mac, `npm run dist:mac` makes a `.dmg`; on Linux, `npm run dist:linux` makes an AppImage and a `.deb`. Each has to be built on that system.

If downloading Electron from GitHub keeps failing, use the npmmirror copy (the download is still checked against Electron's official checksums). In PowerShell:

```
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/"
node node_modules\electron\install.js
```

Windows may warn that the installer is from an unknown publisher, because it isn't code-signed. Click **More info → Run anyway**.

The browser version and the desktop app share the same files: everything you change in `app.js` shows up in both.
<!-- /build -->

### Safe saving, backups and recent files (desktop app)

- A project is written to a temporary file first and then put in place, so a crash or a full disk while saving never leaves a half-written `.ffa`.
- Each time a project file is replaced, the old version is copied to a backups folder; the last 10 versions of each project are kept. **File → Open Backups Folder** shows them: open one like any project.
- **File → Open Recent** lists the last 10 projects (also in the Windows taskbar jump list).
- If the app crashes or hangs, it offers to reload; your work up to the last autosave (a few seconds before) then comes back.

<!-- build -->
### Checking that everything works

```
npm test
```

starts the desktop app with its own empty settings (your work and preferences aren't touched), runs 83 checks inside it and prints PASS or FAIL for each: drawing and undo, the timeline keys, symbols, history, scenes, saving and opening, every export format, document settings, moving several frames, gap-closing fill and paint-behind, grouping and joining vector shapes, the turned view, the Zoom tool and exact selection values, bevel and effects between keys, a button in an exported web page, SVG import, tracing and lip sync, SVG export matching the picture, sharp enlarged masks, find and replace, pasting layers into another project, templates, workspaces, names for every control, the manual, the samples (button, shape tween, mask, bones), motion tweens and the camera, dragging the onion-skin range, the timeline's frame marks and frame and time boxes, masks over several layers, the Library tab and the Document section, the Pencil modes, Ink bottle, lock fill, magic wand and polygon lasso, Free transform (scale, distort, envelope) and Gradient transform, Width, Warp, Deco and the 3D tools, editable text with an input box in the web page, the colour, Transform, Info, Frame picker and Brush library panels, classic tweens, edit multiple frames, frame views and onion outlines, publishing and Test movie, transforms on several frames, painting inside a selection, lining up copies, simple buttons, round hit areas, SVG gradients and text, brush tips and textures, curved joins with real holes, SVG masks and tweens, lip sync from speech, SVG effect filters, Lottie shapes, AIFF and AU sound, SVG clips and masks, the timeline from the keyboard, the talking sample, the manual's pictures, packing unused drawings and undo steps in big projects, Simple mode, My animations, the quick brush panel and frame menu, finger-tap undo and redo, the brush and eraser showing only their size circle, the timeline marks for keyframes, blank keyframes and filled and empty frames, see-through layers and Layer properties, the double-tap frame menu, dragging keyframes and blank keyframes, the onion skin on the frame strip, the web version waiting to update until the work is stored, the Lasso and Select tools (freehand, polygon, magnetic, oval, wand, adding and cutting out, handles, growing, feathering, filling, new layers, finding the layer, picking vector lines, the buttons beside a selection with distort and warp), one tap and double tap on tools, the timeline menu and Timeline settings, blank keyframes that own their frames, the Settings sheet and the Simple | Full switch, the Back button, palm rejection, showing packed drawings without unpacking, a 1,500-frame timeline's speed, the tour and safe saving. It quits with exit code 0 when everything passed. Run it before making a new installer. The checks are in `tests/selftest.js`.
<!-- /build -->

## Android and iOS apps

The same app also runs on Android and iOS tablets and phones.

<!-- build -->
It is wrapped with [Capacitor](https://capacitorjs.com). The project files are in `android/` and `ios/`.
<!-- /build -->

**On a touch screen:**
- Draw with a finger or a stylus (pen pressure works with a stylus that reports it).
- **Two fingers** on the canvas: pinch to zoom, drag to move the view. If the first finger had already started a line, that bit is taken back.
- Press and hold for the menus that a right-click opens on a computer.
- Buttons, fields and tools are bigger, so they're easier to tap.
- On a phone (a screen narrower than 900 px), the Properties panel starts hidden: the **⟨ Properties** tab on the right edge slides it over the canvas. The tools start as one column.
- **Exports:** on Android, videos and pictures go to your gallery (the *Animation* album); everything else goes to *Documents/Animation*. On iPhone and iPad they go to the app's folder in *Files*. When it is done, the app plays what you made, with **Share…** to send it to Drive, a messenger or another app.
- **Save** puts the project in *Documents/Animation* under the animation's name; saving again replaces it. **Open** and **Import** use the device's file picker.
- **Backups:** see *Keeping your animations safe* below.
- Keyboard shortcuts work with a keyboard attached.
- **Back button** (Android): closes the open menu, sheet, panel or dialog first; with nothing open the app goes to the background (like Home), so the work in progress stays.
- **With a stylus:** after the stylus has drawn once, a finger moves the view instead of drawing, so a resting hand leaves no marks. Preferences → *Finger on the canvas* sets this: *Draws, until a stylus is used* (the default), *Always draws*, or *Moves the view*.
- **Preferences** in the Android and iOS apps also have *Keep the screen on while the app is open* (on at first) and *Screen turns*: both ways, landscape only or portrait only. *Theme* can be *Same as the device*.
- **Memory:** phones and tablets have much less memory than a computer, so drawings are packed sooner there (above 150 MB, or 80 MB on devices with 3 GB or less). Playing the animation and the frame pictures show packed drawings without unpacking them, so memory stays level while you play. Measured in a phone-sized window with 450 drawings (3 layers × 150 frames): playback at about 23 of 24 frames a second, memory steady at 112 MB, tapping a frame about 4 ms. A real phone is slower than the computer this was measured on.
- Every dialog fits a phone screen (one column, scrolling where needed).

Tablets work best. On a phone everything is there, but it is a small space for animating.

<!-- build -->
**Building the Android app** (Windows, Mac or Linux) needs Java 21 and the Android SDK (platform 37, build tools 37, platform-tools). Tell Gradle where the SDK is in `android/local.properties` (`sdk.dir=...`), then run:

```
npm run android:apk
```

That copies the web files into `mobile-www/`, updates the Android project and builds a test version, `android/app/build/outputs/apk/debug/app-debug.apk`.

`npm run android:release` builds the **release** version: smaller (about 2.3 MB), optimised, not debuggable, and signed with your release key. It makes `android/app/build/outputs/apk/release/app-release.apk` (install it on a device like any APK) and `android/app/build/outputs/bundle/release/app-release.aab` (the file Google Play asks for). Copies are in `release/` as `Animation-1.0.0-android.apk` and `Animation-1.0.0-android-play.aab`.

**The release key** is a `.jks` file kept outside the project; `android/keystore.properties` (which the build reads) says where it is and holds its password. **Back up both files somewhere safe.** Every update of the app must be signed with the same key, or Android refuses to install it over the old one (and Google Play refuses the update). Never share them or put them in a public repository; `android/.gitignore` keeps them out. To publish on Google Play you also need a Google Play developer account.
<!-- /build -->

<!-- build -->
**On iPhone and iPad without a Mac: the web app.** The app can be installed straight from Safari:
1. Put the `mobile-www/` folder (made by `npm run mobile:sync` or `node tools/mobile-www.js`) on any web host with an https address: GitHub Pages, Netlify, Cloudflare Pages or your own site.
2. On the iPhone or iPad, open that address in **Safari**, tap **Share** (the square with an arrow), then **Add to Home Screen**.
3. The app now has its own icon and opens full screen, like an app. After the first start it works offline too: the app keeps its files on the device. When it is online it always opens the newest version, and while it stays open it checks for a new one every 5 minutes (and when you come back to it). It switches over by itself once your work is autosaved and you have stopped for 20 seconds, or the app is in the background, never mid-stroke, during playback or with a dialog open. Your work comes back at the same frame and layer, and a message says it was updated.

It is online at **https://ablerai10ar.github.io/freeframe-animator/** (GitHub Pages, from the repository *ablerai10ar/freeframe-animator*, which holds only the web app; its local copy is the `freeframe-web` folder next to this one). To publish a new version: run `node tools/mobile-www.js`, copy the contents of `mobile-www/` into `freeframe-web/` (keep its `.git` folder and `.nojekyll`; take the parts between the `build` marks out of its `README.md`), then in `freeframe-web` run `git add -A`, `git commit -m "New version"` and `git push`. Copies that are open or installed switch to the new version by themselves within about 5 minutes (GitHub Pages can take a minute or two to publish it first).
<!-- /build -->

Your work is kept on the device by the autosave. **Save** and **Export** download the file; Safari asks where to put it (*Files*, iCloud Drive…). This also works on Android (Chrome: **Install app**) and on computers. Safari may clear a web app's stored data if it isn't opened for several weeks, so save your projects as files.

<!-- build -->
**Building the iOS app** needs a Mac with Xcode. On the Mac, in this folder: `npm install`, then `npx cap sync ios` and `npx cap open ios`. In Xcode, pick your team (an Apple ID is enough to try it on your own iPhone or iPad), then Run. For the App Store you need an Apple developer account.

To change the logo, edit the shapes or colours in `tools/logo.js`, run `npm run logo`, then `python tools/mobile-icons.py` for the Android, iOS and web app icons and start screens. `npm run mobile:sync` copies the web files into both projects after changes to the app.

## Files

| File | What it does |
|---|---|
| `index.html` | The page layout: menus, toolbar, canvas, timeline |
| `styles.css` | Colors and layout |
| `app.js` | The app: drawing tools, layers, timeline, playback, undo, saving |
| `gif.js` | A small built-in GIF encoder used when exporting an animated GIF |
| `privacy.html` | The privacy policy, shown in the app and on the web |
| `video.js` | Video export: H.264 encoding plus a small built-in MP4 writer, with a WebM fallback |
| `desktop/main.js` | Desktop app: the window, menus, saving and opening files |
| `desktop/icon.png` | The desktop app icon |
| `icons/logo.svg`, `icons/logo-full.svg`, `icons/logo-full-dark.svg` | The logo: the icon, and the icon with the name for light and dark backgrounds (also as `.png`) |
| `tools/logo.js` | Draws the logo files: `npm run logo` |
| `desktop/preload.js` | The few desktop features the page is allowed to use |
| `package.json` | Desktop app settings: how to start it, test it and build the installer |
| `tests/selftest.js` | The checks `npm test` runs inside the app |
| `docs/manual/` | The pictures in this manual |
| `android/`, `ios/` | The Android and iOS app projects (Capacitor) |
| `capacitor.config.json` | The mobile apps' name, id and web folder |
| `tools/mobile-www.js` | Copies the web files into `mobile-www/` for the mobile apps and the installable web app |
| `manifest.webmanifest`, `sw.js`, `icons/` | Make the web app installable (Add to Home Screen) and work offline |
| `tools/mobile-icons.py` | Makes the mobile app icons and start screens |
| `tools/shots.js` | Takes those pictures from the real app: `npm run shots` (run it again after the look changes) |
<!-- /build -->

## Keeping your animations safe

- **Search and folders:** on *My animations*, type in the search box to show only the animations whose name contains it. To put an animation in a folder, open its ••• menu and pick *Move to folder…*, then an existing folder, *New folder…* or *No folder*. Each folder shows as a button above the tiles; tap one to see only its animations, or *All* for every one. A new animation made while a folder is open starts in that folder.
- **Full screen and which way the screen turns:** on Android the app opens full screen: the phone's status bar and buttons are hidden (swipe in from the top or bottom edge to see them for a moment). *••• → Screen…* (on *My animations* or in the editor) picks *Turns with the phone*, *Landscape* or *Portrait*, and turns full screen off or on; the same choices are in *Preferences*. On a computer, *Screen…* makes the window fill the screen.
- **Loop part:** the *Loop* button in the bar under the frames plays only part of the animation, again and again. Tap it, then set *From frame* and *To frame* (or tap *This frame* beside either), and *Play the loop*. The loop shows as an amber bar over its frames in the strip, and the button shows its frames (for example *9–15*). Switch *Loop only these frames* off to play everything again. Tap the button again, or anywhere else, to close its panel.
- **Pinch to zoom:** two fingers on the canvas zoom in and out round the spot between them, and move the view as they move. In Simple mode there is room round the drawing, so any part of it, edges and corners too, can be brought under your fingers and zoomed into. Pinching works on the grey round the drawing as well, and one finger dragged there moves the view.
- **Seconds on the strip:** every whole second is marked over the frames as *1s*, *2s*… at the animation's speed.
- **Left-handed:** *Preferences → You draw with your: Left hand* puts the Simple mode tools on the right edge and opens side panels on the left, away from the drawing hand. (On a phone held upright the tools are in one bar above the canvas either way. The full interface keeps its layout.)

*My animations* are kept in the app's own storage. That storage goes when you uninstall the app or clear its data, so keep a copy somewhere else too.

- **Back up all animations:** on *My animations*, ••• → *Back up all animations* puts every animation in one ZIP file, with its drawings and sounds. On a phone the share sheet opens, so you can put it in Drive or send it to yourself.
- **Restore from a backup:** ••• → *Restore from a backup…* takes those ZIP files, and single `.ffa` projects (you can pick several). Nothing is replaced: animations that are here already are skipped, and one that has changed since is added beside it as "(from backup)".
- **Automatic copies (Android):** each time you go to *My animations*, the ones that changed are copied to *Documents/Animation/Backups*. These files stay when the app is uninstalled; after installing it again, bring them back with *Restore from a backup…*. Preferences can turn this off. Deleting an animation in the app leaves its backup copy.

## Free

Animation is free on computers, phones and tablets, and on the web: every tool and every feature, with no ads, no watermark, nothing to buy and no account. Layers are unlimited, the camera, bones and automatic lip sync are included, and exports go up to 4K.

Your animations move between devices with *Back up all animations* on one and *Restore from a backup…* on the other.

## Reporting a problem, and privacy

**Report a problem…** (in the ? menu, or ••• on *My animations*) shows what would be in the report: your words, the device, the project's size and the last error messages, never your drawings. Nothing is sent until you choose how. **Privacy** shows the privacy policy: the app collects nothing.

## Features

- **Tools:** brush, eraser, line, rectangle, ellipse, fill bucket, color picker, move, select, text
- **Sound:** import MP3/WAV/OGG/M4A, place it on the timeline, hear it while playing and scrubbing, included in video export
- **Motion tweens:** the app draws the in-between frames for movement, scaling, rotation and fading, with easing (see below)
- **Brush options:** color, 12 quick swatches, size, opacity, filled or outlined shapes, smoothing for steadier lines, pen pressure on drawing tablets (can be switched off)
- **Colours:** type or paste a hex code (like `#ff8800` or `f80`, then Enter) next to the colour box. **Recent** shows the last 12 colours you drew with. **Your colours** keeps colours you add with **+ Add**; right-click one to remove it. Both are kept in this browser or on this computer.
- **Brush mode** (paint layers): *Normal*; *Paint behind* paints only where nothing is drawn yet, so it goes under your lines; *Paint inside* paints only over what is already drawn, so you can shade a shape without going outside it. On vector layers, *Paint behind* puts new lines under the others.
- **Fill gaps:** the Fill tool can close small, medium or large gaps (about 4, 8 or 16 pixels) in an outline, so the fill stays inside a shape that isn't quite closed.
- **Line ends and corners:** round, flat or square ends, and round, sharp or cut-off corners, for the line, rectangle and polygon tools and for vector lines
- **Layers:** add, delete, reorder, show/hide, lock, rename (double-click the name), and guide and mask layers (see below)
- **Timeline:** keyframes, held frames and blank keyframes (F5/F6/F7); click a cell to jump; drag across the frame numbers to scrub
- **Onion skin:** frames before in blue, frames after in green
- **Playback:** play/pause, adjustable FPS, loop on/off
- **Undo / redo:** up to 40 steps
- **Autosave:** your work is kept in the browser as you go and can be restored after a crash or a closed tab
- **Files:** save/open projects as `.ffa`; export as MP4 or WebM video (up to 4K), animated GIF, WebP or PNG, a web page that plays the animation, PNG frames in a ZIP, a sprite sheet, or one frame as PNG

## Simple mode

A clean screen with just what you need to draw and animate. The **Simple | Full** switch changes the layout: it is in the full interface's top bar and at the top of Simple mode's **Settings**; ☰ → **Full interface** works too. It starts by itself on phones and in the Android and iOS apps (on tablets too), and the app remembers which one you used last.

![Simple mode: the tool rail on the left, the canvas, the frame strip along the bottom and the layers sheet](docs/manual/simple.png)

- **My animations** (the home screen): every animation you make is kept on the device as a picture tile, newest first. The tiles play a short preview. Tap a tile to open it, **New animation** to start one (Wide, Tall, Square or Small, at 8, 12 or 24 frames a second), and ⋯ (or press and hold) to rename, duplicate or delete. ☰ → *My animations* and the **Back** button (Android) bring you back here; your work is kept as you go, so there is nothing to save. ⋯ at the top opens a file, the samples or the Full interface.

![My animations: the home screen with a New animation tile and two animations](docs/manual/home.png)

- **Tool rail** (left): brush, pencil, eraser, fill, lasso, move, text, shapes (line, rectangle, ellipse, polygon or star) and pick colour. Tap the **brush, pencil or eraser a second time** for the quick panel: ready-made brushes with a picture of each, size, opacity, smoothing and simulated pressure, with a preview; *More settings…* opens everything. Tap fill or text a second time for all their settings.

![The quick brush panel](docs/manual/brushpanel.png)
 The **colour circle** opens a palette with your recent colours and a full colour picker; the **slider** sets the size.
- **Frame bar** (bottom): a picture of every frame. Tap one to go there. On a phone the pictures have a row of their own above the buttons. Frames that hold the same picture are narrow, and frames outside the part that plays are dimmed. A tap on a button does the usual thing; **press and hold it (or right-click) for its choices**, or tap **•••** for all of them:
  - **▶ Play:** from the start or from this frame, play again and again, hear the sound, play only a part.
  - **+ Add:** an empty frame after or before this one or at the end, several at once (2, 5, 10, 24 or any number), paste copied frames, or bring in pictures or a video.
  - **Copy:** one or several copies of this frame, copy it to paste somewhere else, or repeat the whole animation.
  - **Bin:** this frame, only its drawing (the frame stays), or every frame before or after it.
  - **fps:** any speed from 1 to 60 frames a second, how long the animation then is, and **how many frames each picture stays**: for this picture, the picked ones or all of them. For example, at 12 fps with 2 frames each you draw 6 pictures a second.
- **Pick several frames:** tap the **list with ticks**, then tap the frames you want, also with gaps between them. Press and hold a frame to pick everything up to it. With a mouse, **Ctrl+click** and **Shift+click** do the same. The bar then has: pick all or none, copy, paste, duplicate, move left, move right, delete, and ••• for reverse, deleting only the drawings, how long they stay, playing or exporting just that part, several copies, and picking the others, every second one, or up to the start or end. **✕**, Esc or Back ends it.
- **Press and hold a frame** (or right-click it) for its own menu. Frames are added, moved, copied and deleted on every layer at once, so the layers stay in step; *Only the drawing* works on the current layer. Each of these is one step for Undo. Locked layers are left alone.
- **Top bar:** ☰ menu (My animations, New animation, Open, Save, Import, Export, Settings, all settings, Help, Full interface), the frame number, Undo and Redo, onion skin, **Layers**, **Settings** and **Export**.
- **Settings** (the sliders button): the everyday settings in plain words. *This animation*: name, speed (frames a second, with how long it plays), size, background and *Play again from the start*. *Drawing*: brush size, see-through (opacity) and steady lines (smoothing). *Onion skin*: on or off, and how many frames before and after. **All settings…** opens the full Properties panel over the canvas; its **⟩** button (or F4) closes it again.
- **Layers sheet:** a picture of each layer; tap to pick one, the eye to hide it, the lock to lock it. Add, move up, move down or delete layers at the top. Press and hold a layer to rename, duplicate, hide, lock or delete it.
- Menus and sheets open with a short, soft animation, buttons give a small press when tapped, and long presses don't select text on the page.
- **Gestures:** pinch with two fingers to zoom, drag with two to move; a quick tap on the drawing area with **two fingers undoes** (anything: a line, a new frame, a moved layer…), with **three redoes**. A short message says what was undone or redone ("Undo: Brush"). The tap counts when the fingers lift within about half a second and stay almost still; it never zooms or moves the view.
- Everything else (tweens, symbols, masks, bones, the camera…) is in the Full interface; your work is the same in both.

## Panels: tools, timeline and properties

![The app window: tools on the left, the stage, the Properties panel on the right and the timeline below](docs/manual/overview.png)

The tools (left), the timeline (bottom) and the properties dock (right) can each be resized and hidden:
- **Resize:** drag the edge next to the stage: the right edge of the tools, the top edge of the timeline, the left edge of the properties dock. Double-click that edge to go back to the normal size. The tools rearrange into more columns as the strip gets wider, and the timeline can shrink right down to just its buttons.
- **Hide:** use the **Tools / Timeline / Properties** buttons at the top, or the keys: **Shift+F2** tools, **F2** timeline, **F4** properties, **Shift+F4** all of them at once (for a full-window stage). A hidden panel leaves a small tab on its edge; click it to bring the panel back. In the desktop app they're also in the **View** menu.
- **Tabs:** the dock on the right has four tabs. **Properties** shows the Document (name, length, frame rate, size and stage colour, which you can change right there; *Document settings…* has the options), then whatever you are working on (a symbol copy, a tween, a vector line, a selection, a sound…), then the tool settings: Colour, Brush and eraser, Shapes and line ends, Fill, and New vector lines. **Library**, **Scenes** and **History** are the other tabs.
- **Fold:** click a section's title to fold it down to just its title. **Fold** folds every section at once.
- **Library tab:** a preview of the picked symbol at the top, the number of items and a search box, then the list with each symbol's type (graphic, movie clip or button). Click **Name** or **Type** to sort (again to reverse). Click a symbol to pick it, double-click to edit it, drag it onto the stage to place a copy where you drop it, right-click for more (place, edit, rename, copy, paste, delete). The buttons at the bottom convert the drawing to a symbol (F8), place, edit, rename and delete the picked symbol.

Sizes, folded panels, and hidden panels are remembered for next time.

**Workspaces** (in **View ▾**) switch the whole layout at once:
- Built in: **Standard**, **Drawing: big stage** (properties hidden, short timeline), **Timing: tall timeline**, and **Stage only**.
- **Save this layout as a workspace…** keeps the current panel sizes, hidden and folded panels under a name of your own. **Delete a workspace…** removes one of yours.

![The Properties panel with a symbol copy picked](docs/manual/properties.png)

![The Library panel](docs/manual/library.png)

## Layer folders

**+ Folder** groups layers, for example all the parts of one character.

- If the current layer is a plain layer, the new folder is made around it. A layer inside a folder is shown indented under the folder row.
- **Hide** or **lock** a folder to hide or lock everything in it. Click **▾ / ▸** to open or close the folder in the timeline.
- **▲ ▼** move a layer within its folder. At the top or bottom of a folder, the layer steps out of it, and a layer next to an open folder steps into it. With a folder selected, ▲ ▼ move the whole folder and everything in it.
- **+ Layer** with a layer inside a folder selected adds the new layer to that folder.
- **− Layer** on a folder deletes just the folder. The layers that were in it are kept.

## Guide and mask layers

Click the small icon next to a layer's name to switch between its three types:

| Icon | Type | What it does |
|---|---|---|
| ▭ | Normal | A regular layer |
| ◺ | Guide | Shown while you work but left out of every export. Use it for sketches, reference pictures and layout lines. |
| ◐ | Mask | The layers under it show only where the mask has paint, like looking through a window. Its own drawing isn't exported. Masked layers are indented with ↳ under it. |

- **Making a mask** locks it and the layer under it, so you see the mask straight away.
- **Locked mask:** the stage shows the masked result. **Unlocked mask:** you see everything normally (the masked layers whole, and the mask's own drawing on top) so you can draw and move things. Lock the mask again to see the result. Exports always use the mask.
- **Several masked layers:** the layer just under a mask is always masked. Right-click the next layer down → **Masked by the mask above** to add it too (and the next, and so on); click it again to take a layer out.
- Hiding the mask layer turns the masking off.
- Masks can be animated like any layer: keyframes, held frames and tweens all work.

## Text

Pick **Text** (T), click the canvas and type. **Enter** puts the text down, **Shift+Enter** starts a new line, and **Esc** cancels. The text **stays editable**:
- **Click** a text with the Text tool to change its words or its settings; empty it to delete it. **Drag** it to move it. A dashed box shows each text while the Text tool is on.
- The **Text** panel has the font, size, bold, italic, alignment (left, centre, right) and the **kind**:
  - *Static text:* plain text.
  - *Dynamic text:* text with a **name**, for code to change later (it looks like static text for now).
  - *Input text:* in an exported **web page**, it becomes a real text box viewers can type in. The page can read it by its name: `AnimationPage.text('name')`.
- The colour and opacity come from the brush settings.
- Text lives on vector layers. On a vector layer it goes on that layer; on a paint layer, a **Text** layer is made just above it (the text lasts to the end of the animation; add keyframes to change it).
- Text is kept in saved projects, exported as real text in SVG, and found by **Find and replace** (*Text in names* searches text too).

## Exporting

![The Export dialog with Lottie picked](docs/manual/export.png)

Click **Export…** (Ctrl+Shift+E) and choose a format, then click **Export**. The dialog remembers your choices for next time.

| Format | What you get |
|---|---|
| Video | An MP4 (H.264) that plays almost everywhere, or a WebM. See *Video export* below. |
| Animated GIF | Plays everywhere, but has at most 256 colours and no soft see-through edges. |
| Animated WebP | Full colour and soft transparency in a small file. Plays in all current browsers. |
| Animated PNG (APNG) | Lossless full colour and soft transparency; bigger files than WebP. Saved as `.png`. |
| Web page (HTML) | One `.html` file with the pictures and the sound inside. Open it in any browser or put it on a website; click it (or press Space) to pause and play. |
| Animated SVG | One `.svg` file that plays in any browser and stays sharp at any size. Vector lines (with their colours, gradients, holes, line ends and corners), text, symbol copies (with their movement), motion and shape tweens, masks (as SVG masks), and copies with effects (blur, colour changes, shadow, glow, tint and blend modes as SVG filters) stay vectors. Painted drawing, bevels, 3D-turned copies, and tapered, dashed or chalk lines go in as pictures. |
| Lottie (JSON) | A `.json` file for apps and websites that use Lottie (lottie-web, Lottie for Android and iOS). Vector drawings are real shapes (fills, gradients, holes, strokes); symbol copies and motion tweens keep one drawing that moves, turns, scales and fades; shape tweens are their in-between shapes; masks are track mattes. Painted drawing, text, copies with effects, and tapered, dashed or chalk lines go in as pictures, only for the layers that have them. |
| SVG frames (ZIP) | One SVG per frame, made the same way as the animated SVG. |
| PNG frames (ZIP) | One PNG per frame (`frame-0001.png`…), for video editors. |
| Sprite sheet | All frames in a grid in `spritesheet.png`, plus `spritesheet.json` with each frame's position, size and the FPS, for game engines. Very long animations are made smaller so the sheet fits in one image. |
| One frame as PNG | A single picture of the frame you choose. |

**Publish** (several files at once):
- **Publish settings…** (Ctrl+Shift+F12, or File menu in the desktop app): tick the kinds of file to make (video, GIF, WebP, APNG, web page, SVG, Lottie, PNG frames, sprite sheet) and set the size, background, quality and loop once for all of them. **Save as…** keeps the settings as a named **profile** you can pick again; **Delete** removes one. **OK** keeps the settings.
- **Publish** (Shift+F12, or the Publish button in the dialog) makes all of them from every scene. In the browser they come as one ZIP; the desktop app asks once for a folder and saves them all there.

**Test movie** (Ctrl+Shift+Enter): plays the animation in a window exactly as the exported web page would, with buttons, stops, input text and sound working, so you can try it without saving anything.

Settings:
- **What:** the whole animation, one layer on its own (seen through the camera, so it lines up with the rest in a video editor), or one symbol on its own timeline.
- **Size:** 25% to 400% of the canvas, or a width in pixels (the height follows). Above 100%, vector lines, masked layers and symbol copies with effects are drawn sharp at the bigger size (effects such as blur and shadow grow with it, so they look the same). Painted drawing is enlarged from the canvas and can look soft; for sharp results, make the canvas itself bigger.
- **Frames:** export only part of the timeline (from … to), or click **All**. Sound follows the frames you pick.
- **Background:** the background colour, or **Transparent** (not for video).
- **Crop to the drawing:** cuts off the empty space around everything drawn in those frames. Useful with one layer or one symbol.
- **Quality**, and for video the **Video format**, **Bit rate** and how many times it plays. **Loop forever** sets whether GIF, WebP, APNG, SVG and the web page repeat (Lottie players choose for themselves).

Frames that look exactly like the frame before are joined into one longer frame in GIF, WebP, APNG and the web page, so held drawings don't make the file bigger. Guide layers are never exported. Sound is added only when exporting the whole animation.

Tweens can also use **Custom curve (draw it)**. A small graph appears in the Motion tween panel: drag its two round handles to shape the movement. Left to right is time, bottom to top is how far it has moved. Dragging a handle above the box makes it overshoot, below the box makes it pull back first. The **Smooth**, **Slow start**, **Slow end** and **Overshoot** buttons set a ready-made curve.


While something is exported, a box shows how far it is; **Cancel** stops it. On phones and in Simple mode the finished video, GIF or picture is then shown and plays, with **Share…**.

## Video export

Click **Export…**, choose **Video**, pick the size (up to 4K, 3840×2160), the frames, how many times it plays and the quality, then click **Export**. In the browser the video is saved to your Downloads folder; the desktop app asks where to save it.

- MP4 (H.264) plays on Windows, Mac, phones, YouTube, Instagram, TikTok and video editors.
- In Chrome and Edge, export is frame-exact and usually faster than the animation itself.
- **Video format:** *Automatic* makes an MP4 when the browser can. Choose *WebM* to always get a WebM, or type a **Bit rate** in Mbit/s instead of using the quality setting (about 8–20 for 1080p, 35–60 for 4K).
- If the device can't make an MP4 that big, or its encoder breaks off, a smaller MP4 is made (1920, 1280, 960 or 640 pixels on the longest side) and the message says so. If it can't make MP4 at all, or can't add the sound, it saves a `.webm` instead. The Android app has its own sound encoder for MP4. A WebM is recorded in real time, so a 10-second animation takes about 10 seconds to export. The export window says which format you'll get before you start.
- Sounds are included automatically (muted sounds are left out).

## Sound

1. Go to the frame where the sound should start and click **+ Sound** (or drop a sound file on the stage). Pick an MP3, WAV, OGG, Opus, FLAC, M4A/AAC, AIFF/AIFC or AU/SND file. WAV files with µ-law, A-law or IMA ADPCM sound (from voice recorders and phones) work too. Formats the browser itself can't play (AIFF, AU, ADPCM) are read by the app and kept in the project as WAV.
2. If the sound is longer than your animation, the app offers to add empty frames so it all fits.
3. The sound appears as a green bar with its waveform under your layers. **Drag the bar** left or right to change where it starts, or type the frame in the **Sound** panel.
4. Press **Space** to play. Picture and sound stay in sync.

Good to know:
- Stepping through frames (the , and . keys, clicking frames, dragging across the frame numbers) plays a tiny piece of the sound for that frame. That's handy for timing movements to beats or mouth shapes to words.
- The **Sound** panel (click a sound in the timeline) has volume (0–200%), mute, **Listen** and **Remove sound**. You can also press **Delete** to remove the selected sound.
- **Hear sound** (next to + Sound) turns sound off while you work. Exports still include it.
- You can add several sounds (music, voice and effects). They play together.
- Inserting or deleting frames before a sound moves the sound with them.
- The sound files are stored inside your `.ffa` project, so the project file grows by the size of the sounds.
- GIFs can't have sound.
- **Trim a sound** in the Sound panel: **Cut from start** skips part of the beginning of the file, and **Cut from end** drops part of the end. The timeline bar, playback and video all use the trimmed sound, and the original file is kept, so you can change the trim at any time.

## Keyframes and held frames

A drawing can stay on screen for several frames, so you can animate "on twos" or "on threes" without redrawing.

Timeline actions work on the **selected frames** and change only the layers they are on.

- **Pick frames:** click a frame; Shift+click or drag to pick a block, across several layers too. Right-click frames for the frame menu.
- **+ Frame (F5)** adds as many frames as are selected, on the selected layers. Click an empty frame after a layer's last drawing and press F5 to make that layer last until there.
- **+ Keyframe (F6)** makes a copy of the drawing before it that you can change on its own. It takes the frames from there to the next keyframe. On a keyframe, the next frame gets the new one. With several frames selected, each held span in them gets one.
- **+ Blank (F7)** starts an empty part: ○, and all the frames up to the next keyframe belong to it. Draw on any of them and the drawing fills them all (in Simple mode each picture stays a frame of its own). Press F7 again further on for the next one. It works past the end of the animation too: click a frame where there are no frames yet and press F7 (or F6 for a keyframe). What the layer showed last goes on up to it and the animation becomes that long; no frames have to be added first.
- **The length of a keyframe:** the right-hand end of a keyframe's (or blank keyframe's) last frame is a handle. Drag it right for more frames or left for fewer, with a mouse, a pen or a finger; what comes after it on that layer moves along, and other layers stay as they are. The handle lights up under a mouse or a hovering pen, and is wider for a pen or a finger.
- **Where a keyframe starts:** the left-hand end of its first frame is a handle too. Drag it left and the keyframe begins earlier, taking frames from the one before it; drag it right and those frames go back. Nothing after it moves and the animation keeps its length. The keyframe before always keeps at least one frame.
- **Frame groups:** frames grouped into a loop (right-click several frames, *Group into a loop that repeats*) carry a **Loop** tag on their first frame. Right-click the group for *Split the group here*, which cuts it in two at the current frame with the second part carrying on in step, and *Ungroup into frames*, which turns it back into ordinary drawings, one for every frame it was shown on. In Simple mode both are in the menu you get by holding a frame.
- **One layer in the frame strip (Simple mode):** the small button at the start of the frame strip chooses what the strip shows: the whole picture of every frame, or only the frames of one layer, with frames that have nothing on that layer shown empty.
- **Delete** (or Backspace) deletes what is selected: a selection, vector lines, a symbol copy or a sound. With nothing selected, or on a frame in the timeline, it deletes only the drawing: its keyframe stays as a blank keyframe with the same frames, ready to draw on again. The red **Delete drawing** button in the timeline toolbar (in Simple mode, in the top bar) does the same.
- **Shift+F6** removes a keyframe and **Shift+F7** a blank keyframe: its frames go on with what is before it.
- **Only F5 and Shift+F5 change how many frames there are.** Adding or removing keyframes never does; on the last frame, press F5 first.
- **Shift+F5** removes the selected frames; later frames on those layers move left.
- **Move frames:** drag a selected block to a new place. Hold Alt when you let go to copy it instead.
- **Copy, cut, paste, clear frames:** Ctrl+Alt+C, Ctrl+Alt+X, Ctrl+Alt+V (pastes at the clicked frame, starting on the clicked layer), Alt+Backspace. Tweens inside the copied frames come along.
- **Reverse frames** and **Convert to keyframes** are in the frame menu. Ctrl+Alt+A selects every frame.

In the timeline:
- A filled dot is a keyframe, a grey bar shows the frames holding it, a small box marks the last held frame, and a hollow dot is a blank keyframe.
- Motion tweens are purple and shape tweens green, with a line running through them; a small diamond marks a key inside a motion tween.
- The red playhead runs through every layer; the ruler has a tick per frame and a longer one every 5 frames, and every 5th column is shaded.
- Frames past the end of the animation are shown faded, and empty frames inside it, also after a layer's last drawing, are one plain run: ○ on its first frame and ▯ on its last.
- Next to FPS, the transport shows the current frame, the length and the time in seconds.

## Document settings

Click **Document…** (Ctrl+J) to change the stage size, background colour and frame rate of a project you have already started:
- **Frame rate:** with *Keep the same length in seconds* on, every keyframe, tween, symbol key, bone pose, camera key, label and sound moves to match. For example, 48 frames at 24 fps become 24 frames at 12 fps, still 2 seconds long. This applies to every scene and symbol. With fewer frames, keys that land on the same frame are merged (the later one is kept). With it off, the same frames just play faster or slower.
- **Stage size:** either *keep drawings their size* and choose where they sit (centre, a corner or a side), or *scale drawings to fit*. Scaling resizes drawings, vector lines and their widths, symbols, bones, the camera and guides, and centres them.
- Ctrl+Z brings the old settings back. Undo steps from before the change are cleared.

## Timeline extras

![The timeline with a mask layer over a masked layer, shape tweens in green and the onion-skin range around the playhead](docs/manual/timeline.png)

- **Frame labels:** right-click a frame → *Add frame label…*. Labels appear in a row at the top of the timeline, and the transport shows the label you are in. Start the text with `//` to make it a comment instead. Double-click a label to change it, and leave the text empty to remove it. Labels move when you insert or remove frames on every layer.
- **Play range:** select some frames, then right-click → *Play only these frames*. Playback (and Loop) then stays inside those frames, which are shaded blue in the ruler. Right-click → *Play every frame* clears it. Exports always use every frame.
- **Timeline zoom:** the ⇤⇥ and ⇠⇢ buttons, or Ctrl+mouse wheel over the frames, make frames narrower or wider. The setting is remembered.
- **The timeline toolbar:** over the layer column, buttons for a new layer, vector layer and folder, delete, and move up or down. Then the **current frame**, the **time** and the **frame rate**: type in the frame or time box (for example *37*, or *1.5* seconds) to go there. Then playback (first, previous, play, next, last, loop), the frame buttons (insert frame, keyframe and blank keyframe, remove frame, motion tween, shape tween), onion skin and its settings, add sound and hear sound, and at the right the frame width and the stage zoom. Every button says what it does when you point at it.
- **Layer column:** each layer shows its type, name, colour, and a dot under the eye (shown; ✕ when hidden) and the lock (unlocked; a lock when locked). Click the eye, lock or ▢ heading at the top to show or hide, lock or unlock, or outline every layer at once.
- **How frames look:** a filled dot is a keyframe with a drawing, a hollow circle an empty keyframe (every new layer starts with one), a small rectangle the end of a span. Frames inside a layer are lighter; frames after its end are darker.
- **Onion skin range:** with *Onion skin* on, a grey band over the frame numbers shows which frames are drawn faintly. Drag its blue handle (left) to show more or fewer frames before, and its green handle (right) for frames after, up to 30 each. Double-click a handle to go back to 1.
- **Onion skin settings:** the ⚙ next to *Onion skin* sets the same numbers, their colours, the strength, whether frames further away fade, and whether to show only the current layer.
- **Classic tweens on symbol copies:** between two keys of a symbol copy, a tinted band with a line shows that the copy glides from one key to the next. Right-click a frame between them → **Remove classic tween** to make the copy hold still and jump at the next key instead, or **Create classic tween** to glide again.
- **Frame view** (▤ in the timeline toolbar): *Tiny*, *Small*, *Normal*, *Medium* or *Large* frames; *Short rows* for many layers; *Preview* puts a small picture of each keyframe's drawing in its frame (with taller rows).
- **Edit multiple frames** (the stacked-frames button next to onion skin): every frame inside the onion band is shown fully instead of faintly, and dragging a drawing with the Move tool moves the drawings on all of those frames. Drag the band's ends to choose the frames.
- **Onion skin outlines:** in the onion skin settings, *Outlines only* shows the frames before and after as coloured edges instead of faded copies.
- **Seconds on the ruler:** *1s*, *2s*… mark each second above the frame numbers (at the project's frame rate).
- **Go to a frame or time:** click the frame and time readout (for example *29 / 60 · 1.17 s*) and type a frame number, or a time such as *2.5s*.
- **Layer menu:** right-click a layer for these options:
  - rename, duplicate (a folder is duplicated with everything in it), delete
  - change the layer's colour
  - show the layer as outlines
  - hide or lock the other layers
- **Several frames at once:** select frames in the timeline (drag, or click and Shift+click, across one or more layers), then drag on the stage with the Move tool (V). Every drawing in the selection moves together, which is handy for shifting a whole walk cycle. Locked layers and symbol layers are left alone, and one Ctrl+Z undoes the whole move.
- **Outline view:** the coloured square at the end of a layer row switches that layer to outlines in its colour, so you can see what is behind it. This only affects what you see while working. Exports are not changed.

Drawing on any held frame changes the keyframe it belongs to, so the change shows on every frame of the hold. Press F6 first if you want just that frame to be different.

## Motion tweens

1. Draw something on a frame (for example a ball on frame 1).
2. Click **+ Tween** (or press **T**), choose how many frames it lasts and the easing, then click **Create**.
3. You land on the tween's last frame with the **Move** tool. Then:
   - drag the drawing to move it (hold Shift to keep it straight)
   - drag a corner square to scale it
   - drag the round handle above it to rotate it (hold Shift to snap to 15°)
   - or type exact X, Y, Scale, Rotate and Opacity values in the **Motion tween** panel
4. Press Space to play it.

Good to know:
- Tween frames show as a purple band in the timeline. The dashed purple line on the canvas is the motion path.
- You can also change the **first** frame the same way, so the tween starts from a different position or size.
- Painting on the first frame changes the drawing on every frame of the tween. You can't paint on the frames in between, because they're generated.
- **Convert to frames** turns every tween frame into a normal drawing you can paint on. **Remove tween** keeps only the first drawing.
- Inserting a frame inside a tween makes it one frame longer, and deleting one makes it shorter. Deleting its first frame deletes the tween.
- On a normal frame, the Move tool slides the whole drawing.

### Tween keys in the middle

A tween can have as many keys as you like, so a drawing can follow a curved or zig-zag path:
- Go to a frame in the middle of the tween and move, scale or rotate the drawing (or type a value in the panel). A key is added on that frame.
- Or press **F6** on an in-between frame to add a key exactly where the drawing already is.
- Keys show as points on the dashed motion path. **Remove key** in the Motion tween panel deletes the key on the current frame.
- Each stretch between two keys has its own easing: the **Easing** setting in the panel changes the stretch the current frame is in.
- **Shift+,** / **Shift+.** jump between tween keys as well as keyframes. Inserting or deleting frames moves the keys with them.

## Vector layers

Click **+ Vector** to add a vector layer (✒ in the layer list). Lines drawn on it stay editable instead of turning into pixels:
- **Brush**, **Line**, **Rectangle** and **Ellipse** each make one line. Pen pressure is kept.
- **Eraser** removes every line it touches. *Eraser on vector layers* can instead take away only the lines (the fill stays) or only the fills (the outline stays).
- **Fill** colours the inside of the closed shape you click.
- **Points** tool (**A**): click a line to pick it, then drag it to move it, or drag its square points to reshape it. **Alt+click** the line to add a point, **Alt+click** a point to remove it, **Delete** removes the line.
- **Gradient fills:** in **Color and brush**, set **Fill** to **Linear gradient** or **Radial gradient** and choose a **Second colour** (and, for a linear gradient, an **Angle**: 0° runs left to right, 90° top to bottom). The blend goes from the main colour to the second colour. Filled rectangles and ellipses, and the **Fill** tool on a closed vector line, then use it. For a shape you've already filled, pick it with the Points tool and change **Fill type**, **Second colour** and **Angle** in the Vector line panel. Gradients move, bend and morph with their shape. (Fills on paint layers stay one colour.)
- **Line styles and tapered ends:** in **Color and brush**, choose a **Line style** (Solid, Dashed, Dotted, or Chalk for a grainy pencil look) and **Taper start / Taper end** (how much of the line narrows to a point, up to half its length). New lines on vector layers get them. To change a line you've already drawn, pick it with the Points tool and set **Style** and **Taper start % / Taper end %** in the Vector line panel. Tapers change smoothly during a shape tween.
- **Curve handles:** **Ctrl+drag** a point to pull out a handle, or pick a point and click **Curve point**. Drag either round end of the handle to bend the line; the other end mirrors it (hold **Shift** to keep it level or upright). **Alt+drag** one end of a handle to bend only that side of the point (for a sharp kink with curves on both sides); after that each end moves on its own. **Join handles** lines the two sides up again. **Corner point** takes the handle away. On a smooth line, the first handle turns the whole line into handle points; the curve keeps exactly the same shape, but its points now sit on the line.
- The **Vector line** panel changes the picked line's colour, width, outline, fill, smooth curve and whether it is closed. **Back** and **Forward** change its drawing order.
- The **Move** tool slides the whole drawing; **F6** copies it to a new keyframe with its lines intact.
- Text, Select and paste need a normal layer.

## Shape tweens

A shape tween morphs one vector drawing into another:
1. On a vector layer, draw a shape on a keyframe (for example a square on frame 1).
2. Add frames after it (**F5**), then make a keyframe further on (**F6**) and change the drawing there: reshape it with the Points tool, or erase it and draw something else.
3. Go back to the first keyframe (or any frame before the second one) and click **+ Shape tween**.

The frames in between turn green and morph from the first drawing into the second, colours and widths included.
- Lines are paired in the order they were drawn: the first line morphs into the first line, and so on. A line without a partner shrinks away or grows in. Use **Back** / **Forward** in the Vector line panel to change the pairing.
- The **Shape tween** panel sets the easing. **Convert to frames** gives every frame its own vector drawing you can reshape. **Remove shape tween** makes the frames hold the first drawing again.
- Inserting a frame inside a shape tween, or at its end, makes it longer.

### Shape hints

If a morph twists or flips the wrong way, add hints to say which point becomes which:
1. On a shape tween frame, click **+ Hint** in the Shape tween panel. A yellow lettered dot (**a**, **b**, …) appears on the first drawing.
2. Drag the yellow dot onto a point of a line, for example a corner.
3. Go to the keyframe the tween morphs into and drag the green dot with the same letter onto the point it should become.

Each hint belongs to the line it sits on, so put both dots of a hint on lines that are paired (see the drawing order above). Alt+click a dot to remove it; **Remove hints** removes them all.

## Bones

Bones join symbol copies into a chain you can pose, like an arm or a leg:
1. Draw each part on its own layer and turn it into a symbol (**F8**). For an arm: an upper arm and a forearm.
2. Pick the **Bone** tool (**K**). Drag from the shoulder end of the upper arm to the elbow end of the forearm. A yellow bone appears: the forearm now hangs from the upper arm and turns around the elbow. Keep going (forearm to hand, and so on) to make a longer chain.
3. Go to another frame and drag any part of the chain. The joints turn so the point you grabbed follows the pointer, and every part that turned gets a key on that frame. Play it to see the pose change smoothly.

Good to know:
- Dragging the first part of a chain moves the whole chain.
- **Shift**+drag turns only the part you grabbed. **Alt**+drag starts a new bone from a part that already has bones.
- **Lock this joint** (in the Symbol copy panel) keeps a part from turning while you pose; locked joints show red.
- **Limit turning** (in the Symbol copy panel) only lets a part turn between two angles (**From °** and **To °**) while you pose. That stops an elbow or knee from bending backwards.
- **Remove bone** takes a part off its chain, so it moves on its own again.

### Bones inside a drawing

A single drawing on a vector layer can have its own bones, so it bends instead of moving as one stiff piece (good for arms, tails, hair or a bending tube):
1. Draw on a vector layer and give it frames (**F5**) for as long as it should animate.
2. With the **Bone** tool (**K**), drag across the drawing to make the first bone. Its start (the yellow dot) is the root.
3. **Alt+drag** from any joint (round dot) to add the next bone. Bones can branch.
4. Go to a frame and drag a joint: the bones turn so the joint follows the pointer, and the drawing bends with them. That makes a **pose key** on the frame. Drag the root to move the whole drawing. Hold **Shift** to turn only the grabbed bone.
5. Pose other frames; the frames in between move smoothly from pose to pose. The **Bones in this drawing** panel sets the easing to the next pose and removes a pose key.

To stop a bone bending too far (an elbow or knee bending backwards), grab its end joint so it turns blue, then tick **Limit turning** in the panel and set **From °** and **To °**. The angles count from how the bone was drawn. Joints with limits show pink.

Each point of the drawing follows the bones nearest to it, so the drawing bends smoothly around each joint. While a drawing has bones you can't draw on that layer or tween it; **Remove bones** gives you back the drawing as it was when you added the first bone.
- Bones are built on **Follows** (parenting): a part with a bone follows the part before it.

## Pen, polygon, star and rounded rectangles

- **Pen (P):** click to place corner points, or press and drag to pull out a curve (Shift keeps the handle at 45° steps).
  - Click the first point again to close the shape. A closed shape is filled when *Filled shapes* is on.
  - Press Enter or double-click to end an open line.
  - Backspace takes away the last point, and Esc drops the line.
  - On a vector layer the result is an editable line (reshape it with Points). On a paint layer it is painted in.
- **Polygon (Y):** drag from the centre out to a corner. Shift turns it in 15° steps.
  - Set the number of sides in the Color and brush panel. Tick *Star* for a star; *Star depth* sets how far its inner corners go in.
- **Rounded rectangles:** set *Corner radius* in the Color and brush panel, then use Rectangle (R). On a vector layer the corners are real curves you can reshape.

## Pencil, Ink bottle and more ways to select

- **Pencil (Shift+N):** lines of one even width. Its **Pencil mode** (Properties → Brush and eraser):
  - *Straighten* turns what you draw into straight pieces, a nearly straight stroke into a straight line, and a closed stroke that looks like a rectangle or an ellipse into exactly that.
  - *Smooth* evens out the curves.
  - *Ink* keeps the line just as you drew it.
- **Ink bottle (U):** click a vector shape to give it an outline (or change its outline) in the current colour, size and line style. On a paint layer, click a painted area to draw an outline round it.
- **Lock fill** (Properties → Fill): gradient fills span the whole stage instead of each shape, so several shapes filled with it look like one piece.
- **Paint inside a selection:** make a selection with the Select or Lasso tool, then pick the Brush, Pencil, Eraser or Deco tool (by its button or key). Strokes stay inside the selection (shown with an orange dashed line) until you pick another tool or change layer or frame.
- **Select and Lasso:** see *Selecting: Select and Lasso* below.

## Moving things with the arrow keys

- **The arrow keys move what you have selected** by 1 pixel, and **Shift+arrow keys** by 10: a selection, picked vector lines or a picked point, a symbol copy, a tween's key, or a sound (left and right, by frames). With nothing selected they move the drawing on this frame; with several frames selected in the timeline, the drawings on all of them.
- They never change the frame: only **,** and **.** (and Home and End) do.
- Presses close together are one undo step. What you push off the stage comes back if you go the other way before doing something else.

## One tap and double tap

- **One tap (or click) on a tool** picks it, and puts open tool settings away. **A double tap** opens the settings of that tool: the Properties panel with only the sections that belong to it. *All properties* shows every section again. On a wide screen a Properties panel you opened yourself stays open.
- **Double-tap a frame** (in the timeline, or a picture in Simple mode's frame strip) for what you can do there: insert or remove frames and keyframes, copy, cut and paste, tweens, a label, a sound, *Layer settings…* and *Timeline settings…*.
- **Double-tap the ruler** or the empty part of the timeline for the **Timeline settings**: speed, length, playing again from the start, frame size, short rows, pictures in the frames, and the onion skin. **Double-tap a sound** for its settings.

## Selecting: Select and Lasso

**Select (S)** picks with a box, an oval or the magic wand; **Lasso (L)** draws round what you want. Press the same key again for the next kind. All the settings are in Properties → **Selection**; in Simple mode the lasso button shows a bar with the main ones.

- **Box** and **Oval:** drag. Press Shift *while* dragging for a square or circle, Alt to draw from the middle.
- **Wand:** click a colour. *Tolerance* sets how near a colour must be; untick *Only the area clicked* to select that colour everywhere.
- **Lasso:** draw round it; letting go closes the line. *Smoothing* evens out a shaky hand.
- **Polygon:** click corner after corner (Shift: straight or 45°). The first corner, a double-click or Enter closes it; Backspace takes the last corner back; Esc gives up.
- **Magnetic:** trace roughly along an edge and the line clings to it. *Edge reach* is how far from the pointer it looks, *Edge strength* how clear an edge must be.
- **New, Add, Cut out, Overlap:** what the next area does to the selection. Or hold **Shift** to add, **Alt** to cut out, **Shift+Alt** to keep the overlap.
- **Feather** softens the edges, *Smooth edges* off gives hard pixel-art edges, *Fit the box to the drawing* makes the box hug what is drawn, *Look at all layers* lets the wand and the magnetic lasso see the whole picture.
- **Find the layer for me:** when there is nothing to select on this layer but there is on another, it goes to that layer. Turn it off to always stay on the layer you picked.
- **Move and change it:** drag inside to move (Shift: straight), a corner or side to scale with the opposite side staying put (*Keep proportions*, *Scale from the centre*, or hold Shift and Alt for the opposite), the round handle to turn (Shift: 15° steps). Arrow keys nudge by 1 pixel, with Shift by 10. *Crisp pixels* keeps hard pixels when scaling.
- **The buttons beside a selection:** *Delete*, **Transform** (move, scale, turn), **Distort** (drag each corner on its own, or a side to slant it), **Warp** (bend it with a grid of 3 × 3 to 5 × 5 points; *Warp points* in the settings), *Done*, *Copy*, *Duplicate*, *Flip*, *Fill* and *More*. Distort and Warp work on painted drawings and on vector lines.
- **Change the area:** *Invert* (Ctrl+Shift+I), *Again* (bring the last area back), and *Grow, Shrink, Smooth, Feather* and *Border* by the pixels in *By*.
- **Edit:** flip, *Reset*, copy, cut, paste, *Duplicate* (Ctrl+Shift+D, or Ctrl+Alt+drag), *Fill* with the current colour, *Outline* along the edge, and *Copy* or *Cut to new layer*.
- **Ctrl+Z** takes back one change to the selection at a time, then the selection itself. Enter or Esc puts it down.
- **On vector layers** the same tools pick whole lines (a click picks one; *Pick lines* says whether the area must touch or fully hold them) and the box moves, scales and turns them.

## Colour, Swatches, Transform, Info, Frame picker and the Brush library

- **Colour** (Properties → Colour): the colour box and hex code, plus **H**, **S** and **B** sliders (hue, saturation, brightness). The swatches, *Recent* and *Your colours* sit below.
- **Swatches:** **Import palette…** adds colours from a `.gpl` palette (GIMP, Krita, Inkscape), a `.json` list or any text with hex codes; **Export palette…** saves *Your colours* as a `.gpl`.
- **Gradients with more colours** (Properties → Fill, with a linear or radial gradient): the bar shows the gradient. Click it to add a colour, drag a marker to move it, double-click a marker or drag it off the bar to remove it, and set the picked marker's colour with *Marker colour*.
- **Picture fill** (Fill → *Picture (bitmap fill)*): choose a picture; filled shapes and the Fill tool then fill with it, repeated like tiles. It is kept in the project and exported (in SVG as a pattern).
- **Transform** (Properties, with the Points, Select, Move or Free transform tool): width and height %, *Keep the shape*, rotation and skew for exactly what you have picked: picked vector lines, every line on the frame, a painted drawing, a selection or a symbol copy. **Apply**, **Apply to a copy** (vector lines and symbol copies), and ⇋ ⇵ to flip.
- **Info** (Properties): the pointer's X and Y, the colour under the pointer and its opacity, and the size of what is picked.
- **Frame picker…** (Symbol copy panel): thumbnails of every frame of the symbol; click one and the copy shows that frame from the current frame on.
- **Pen pressure and Object drawing** are two buttons in the top bar, each showing On or Off. *Pen pressure* is the same switch as in Properties. *Object drawing* on makes each stroke of the brush, pencil, line and shape tools its own object, on a layer of objects (made for you the first time); off, strokes are paint again. In Simple mode both are switches in the quick brush panel.
- **Select and move (V)** is one tool, shown as **Move** in the toolbar (it was two: Object and Move). It picks whole objects: click one, Shift+click for more, or drag a box round several. It looks on every layer and picks symbol copies too. Drag to move; the box's handles resize and turn; Delete removes. Its panel has *Transform / warp…* (Free transform: scale, turn, distort, bend), *Duplicate*, *Convert to symbol…* (only the picked objects become the symbol; the rest of the drawing stays) and *Delete*.
  - On a paint layer, or on a motion tween, there are no separate objects, so it picks the whole drawing you click and moves that: a dashed box shows what is picked. Nothing moves unless you press on a drawing; a click on empty space lets go of it.
  - **J** turns Object drawing on or off (the switch is also at the top of the window and in the brush panel of Simple mode).
- **Symbols out of the Library:** drag a row of the list, or the preview picture, onto the stage and a copy lands where you let go. With a finger, drag sideways (up and down scrolls the list).
- **Pressure** (Properties → Brush and eraser, or the quick brush panel): a pen's own pressure sets the width of the line when *Pen pressure* is on, exactly as the pen reports it. A mouse and a finger have no pressure, so their lines have one even width, the brush size, from start to end. *Simulated pressure* (off unless you switch it on) imitates it for them: thinner where you move fast and running out at both ends; a tap is a full dot. Curves are drawn smoothly through the points, and the brush is as you left it the next time.
- **Soft edge** blurs the edge of the tip, like an airbrush (paint layers).
- **Brush tip and texture** (Properties → Brush and eraser, paint layers): *Tip roundness* below 100% makes a flat tip, like a calligraphy nib, turned by *Tip angle*. *Texture* paints through a paper texture: grain (charcoal, pastel), canvas weave, spray, or dry bristles that follow the line and run out of paint. The eraser uses the texture too.
- **Brush library** (Properties → Brush and eraser): 19 ready-made brushes (ink pen, brush pen, fine liner, pencil sketch, marker, highlighter, airbrush, soft shading, charcoal, dry brush, chalk, spray, oil on canvas, calligraphy, flat nib, swell, dashed, dotted, wavy), each with a preview. Click one to use it. **+ Save** keeps the current settings as a brush of your own; right-click one of yours to remove it.

## Free transform and Gradient transform

- **Free transform (Q):** works on the picked vector lines (or all lines on the frame when none are picked), on a painted drawing, and on symbol copies (like the Move tool). Its **mode** is in the Free transform panel:
  - *Scale and rotate:* drag a corner to scale from the opposite corner (Shift keeps the shape), a side to stretch, just outside a corner to rotate (Shift: 15° steps), inside to move.
  - *Distort:* drag each corner on its own, like a picture on a stretched sheet.
  - *Envelope:* nine points (corners, side middles and centre): drag any of them to bend the drawing.

  Painted drawings are warped smoothly through a fine mesh; vector lines keep their curves.

  **On several frames at once:** select frames in the timeline (or turn on *Edit multiple frames*) and the change is made to the drawings on all those frames of the layer, measured from the current frame's box, as one undo step.
- **Gradient transform (F):** click a vector shape with a gradient fill. Drag the round handle to move the gradient, the square one to turn it and make it longer or shorter (Shift: 15° steps). For radial gradients the square sets the radius. **Fit to the shape** puts it back.

## Width, Warp, Deco and the 3D tools

- **Width (W):** press on a vector line and drag sideways to make it thicker or thinner at that spot; the width changes smoothly towards the neighbouring points. Pressing between points of a straight piece adds a point there.
- **Warp (D):** click a drawing (painted or vector) to put pins on it. Drag a pin and the drawing bends round it, while the other pins hold their places. Alt+click a pin to remove it; *Remove the pins* clears them.
- **Deco (X):** choose a pattern in the Deco panel:
  - *Symmetry brush:* paint, and every stroke is repeated round the middle of the stage (*Copies*), mirrored too if you like.
  - *Grid fill:* click to fill the stage (or the vector shape you click inside) with squares, dots or diamonds at the spacing you set.
  - *Vine fill:* click to grow a branching vine with leaves from that spot; the stem uses the current colour, the leaves the *Leaf colour*.
- **3D rotation:** drag a symbol copy left-right to turn it round its up-down line, up-down to tip it (Shift: 15° steps). It sets *Tilt X* and *Tilt Y* in a key.
- **3D move (M):** drag a symbol copy to move it; Shift+drag up or down to bring it nearer (bigger) or send it further away (smaller).

## Picking and transforming vector lines

With the Points tool (A) on a vector layer:
- **Pick several lines:** Shift+click lines, drag a box around them on empty space, or press Ctrl+A for every line on the frame.
- **Transform box:** with two or more lines picked, a box appears around them (for one line, click *Transform box* in the Vector line panel).
  - Drag inside it to move the lines.
  - Drag a corner to scale. Shift keeps the shape; Alt scales from the centre.
  - Drag an edge to stretch, or hold Ctrl while dragging an edge to slant (skew).
  - Drag the round handle to rotate. Shift turns in 15° steps.
- **Flip and turn:** the panel's ⇋ Flip, ⇵ Flip and ↻ 90° buttons work on everything picked.
- **Change several at once:** colour, width, fill, style, width profile, line ends, corners and the other panel settings change every picked line. Delete removes them all.
- **Group (Ctrl+G) and ungroup (Ctrl+Shift+G):** grouped lines are picked together when you click any of them, so they move, scale and turn as one. Ungroup to reshape one of them again.
- **Join shapes** (closed lines only):
  - **Union** merges the picked shapes into one.
  - **Subtract** cuts the shapes in front out of the one at the back.
  - **Intersect** keeps only where they all overlap.

  The result takes the back shape's colours and keeps its outline. Its edges are smooth curves fitted to within about a pixel, with straight sides and sharp corners kept as they are. A hole (a circle cut out of a square) is a real hole with its own outline. Results in several pieces are grouped.
- **Width profile:** *Thick middle*, *Thin middle*, *Thick start*, *Thick end* or *Wavy*. Set it for new lines in the Color and brush panel, or for picked lines in the Vector line panel.

## Importing pictures and video

Click **Import** (Ctrl+R), or drop files onto the stage. Everything goes in at the current frame.

**One picture** (PNG, JPG, GIF, WebP, SVG). You choose how it comes in:
- **Onto this layer:** it appears as a selection you can move and scale. Press Enter to put it down.
- **On a new layer:** the same, on a new layer above the current one.
- **As a reference layer:** a faded, locked layer under the current one, to trace over.
- **Into the Library:** as a symbol you can place many times.
- **As vector lines** (SVG files only): a new vector layer with the file's shapes, lines, curves and colours, ready to reshape with the Points tool.
  - Rectangles (with rounded corners), circles, ellipses, lines, polylines, polygons and paths come in, with their transforms, fill and line colours, line widths, opacity, line ends and corners.
  - Holes (a ring, the inside of a letter O) stay open; a shape made of several parts is grouped.
  - Linear and radial gradients come in with all their colours and their direction. Text comes in as editable text.
  - Clipping paths and masks cut the shapes: only what shows comes in, with the cut edges as smooth curves and lines split where they cross the edge. A mask counts where its shapes are painted (not black), without the shades in between. Embedded pictures and `<use>` copies are left out.
  - Nothing in the file runs: scripts, event handlers and outside links are removed first.
- **Traced into vector lines** (other pictures): the picture becomes filled vector shapes. You choose:
  - **Colours:** how many colours (2–24). Fewer colours give simpler shapes.
  - **Edges:** *smooth curves*, *sharp corners* or *exact*.
  - **Leave out spots under** a number of pixels.

  To trace a drawing already on a frame, right-click the frame → *Trace into vector lines…*. The result goes on a new vector layer above, and the original stays as it is.

**Several pictures** are sorted by name, with numbers in number order (walk_2 before walk_10). They can come in three ways:
- one per frame on a new layer, as an animation
- as a reference sequence
- each as a symbol in the Library

**A video** (MP4, WebM, MOV) becomes one picture per frame at the project's frame rate, up to 600 frames:
- **As a reference layer:** for rotoscoping, i.e. tracing over live footage.
- **As frames on a new layer:** they are exported, and you can paint on them.
- Tick *Bring in its sound too* to add the video's sound at the same frame.

Reference layers have a picture mark in the timeline. They show while you work and are never exported. Right-click one and choose *Reference opacity…* to make it stronger or fainter. To trace on it, unlock it, or draw on the layer above.

Pictures bigger than the stage are shrunk to fit. An SVG file brought in any way except *As vector lines* comes in as a picture.

## Moving along a path, and swapping symbols

- **Path:** draw a line or curve on a vector layer (Pen, Line or Brush). Then pick the symbol copy and choose that layer under *Path* in the Symbol copy panel.
  - The copy's centre rides along the layer's first line, from its first key to its last. Each key's *Move to next key* ease shapes how fast it goes.
  - The path layer becomes a guide layer: you see it while you work, but it isn't exported.
  - **Turn to face the way it moves** rotates the copy with the curve. **Go the other way** runs the path backwards.
  - Edit the line with the Points tool and the motion follows. Scale, rotation and opacity keys still work as usual.
- **Symbol:** choose another symbol to put in the copy's place. Its keys, path and effects stay.

## 3D tilt and symbol types

**Tilt X ° / Tilt Y °** (Symbol copy panel) turn a copy like a card in 3D, around its turning point. Tilt X tips the top towards you or away; Tilt Y swings a side towards you.
- Tilts are keyed like position and rotation, so they animate between keys and show up in the graph editor.
- **Perspective** sets how deep it looks: None (flat), Soft, Normal or Strong.
- Presets *Flip over (3D)* and *Swing in (3D)* use it.

**Type** (Symbol copy panel) applies to the symbol, so it changes every copy of it:
- **Graphic** (the default) follows the timeline, using the *Play* and *Start at symbol frame* options.
- **Movie clip** (🎬 in the Library) plays on its own, looping from where its copy starts. While you work it rests on its first frame; it plays when you play the animation and in exports.
- **Button** (🔘 in the Library): inside the symbol, frame 1 is *up* (how it normally looks), 2 *over* (the pointer is on it), 3 *down* (pressed) and 4 *hit* (the area that can be clicked; it isn't shown). Without a hit frame, the up frame is the clickable area. On the stage and in videos and GIFs a button shows its up frame.
  - **On click** chooses what it does: *Play*, *Stop*, *Go to a frame and play*, *Go to a frame and stop* (type a frame label or a frame number), or *Open a web address*.
  - Buttons work in an exported **web page**, where only the shape of the hit frame can be clicked (a round button is round, not its box).
  - **View → Enable simple buttons** (Ctrl+Alt+B): buttons on the stage react while you work or play: they show their over and down frames and do their action when clicked (go to a frame, play, stop, open a web address). Turn it off to pick and move buttons again.

## Interactive web pages

A web page export becomes interactive when the animation has buttons or stops:
- **Stops:** right-click a frame → *Stop here (web page)*. The page stops when it gets there, until a button plays it again. A stop shows ⏹ in the label row. A stop on frame 1 makes the page wait for a click from the start, like a menu.
- **Buttons** light up and change when you point at them or press them, and do their action on click. They work with a mouse or touch.
- Space still pauses and plays. Sound follows jumps.
- Stops only apply to the web page; playing in the app ignores them.
- The page keeps a picture of each frame for every button state, so pages with many buttons on long, changing animations get bigger. The clickable area is the box around the hit frame.

## Lip sync

![The Lip sync dialog with six mouth shapes from speech sounds](docs/manual/lipsync.png)

Draw the mouth shapes on separate frames inside a symbol (for example 1 closed, 2 a little open, 3 wide open), place a copy of it and add the voice as a sound. Then click **Lip sync…** in the Symbol copy panel, choose the sound and which symbol frame is which shape, and click **Apply**.

**Mouth shapes** picks how:
- **3, from loudness:** closed, a little open or wide open, from how loud each frame is.
- **6, from speech sounds:** closed (M, B, P and silence), wide open (A, I), E, O (round), U and W (small and round), and F, V, S, T (teeth showing). Hissing sounds give F/V; for vowels, the app finds the voice's two main resonances, which tell how open the mouth is and how spread or round the lips are. It works for low and high voices. Clear speech works best; music or noise under the voice confuses it.

The dialog remembers each symbol's frame numbers.
- The app works out the mouth shape for each frame and adds keys where it changes. Each key shows one symbol frame (*Show one frame only*).
- **Keep each shape at least** smooths out changes shorter than that many frames, so the mouth doesn't flicker.
- **Remove lip sync** takes the mouth choices off the keys again. It can all be undone.
- The added keys keep the copy where it is at that frame. If the copy also moves, its motion between keys becomes even (no ease).

## Graph editor and motion presets

**Graph editor…** (Symbol copy panel) shows X, Y, Scale, Rotation and Opacity as curves over time. Each has its own tab.
- Drag a key up or down to change its value, or sideways to move it to another frame. Double-click to add a key; *Delete key* removes the picked one.
- Click the stretch between two keys and choose its curve under *Curve to the next key*. Each property has its own curve, so X can bounce while Opacity fades evenly.
  - *Custom curve* adds two orange handles you drag to shape the curve.
  - *Same as the key* uses the key's *Move to next key* ease.
- The stage updates as you drag, and Ctrl+Z / Ctrl+Y work while the editor is open.

**Motion preset** (Symbol copy panel): pick one and press **Apply** to add its keys from the current frame, starting from where the copy is now. Frames are added if needed.
- Built-in presets: fade in/out, zoom in/out, slide in/out, drop and bounce, pop, spin, pulse and shake.
- **Save as preset…** keeps this copy's keys, curves included, to use on other copies. Saved presets are kept in this browser or app; *Delete preset* removes one.

## Effects and blend modes on symbol copies

Pick a symbol copy and open **Effects** in the Symbol copy panel:
- **Blend:** how the copy mixes with what is under it. Options include Multiply (darker), Screen (lighter), Overlay, Add, Darken, Lighten, Difference, Hue, Colour and others.
- **Blur, Brightness, Contrast, Saturation and Hue.**
- **Drop shadow** (offset, blur, opacity, colour) and **Glow** (size, strength, colour).
- **Bevel:** a light edge on the side facing the light and a shaded edge on the other side, so the copy looks raised. Set the depth, softness, light angle (45° is the top left), strength and both colours.
- **Animate: effects change between keys:** tick it and each key keeps its own effects. Go to a key, or to any frame to add one, and change the effects; they change smoothly between keys, with each key's ease. An effect that is on at only one key fades in or out.
- **Remove effects** takes them all off. Every change can be undone.
- Without *Animate*, effects apply to the whole copy on every frame. Effects are kept in saved projects and exports. A dot on the *Effects* heading shows a copy has some.

## Rulers, guides, grid and snapping

The **View ▾** button in the top bar turns these on and off. Your choices are remembered.
- **Rulers** (Ctrl+Shift+R) show stage pixels along the top and left. A red mark follows the pointer.
- **Guides:** drag from a ruler onto the stage to add one.
  - With Move, Points or Select, drag a guide to move it, or drag it off the stage to remove it.
  - Guides are saved with the project. *Lock guides* stops them moving; Ctrl+; shows or hides them.
- **Grid** (Ctrl+'): *Grid size…* sets the spacing.
- **Snapping:** when on, Line, Rectangle, Ellipse, Polygon, Pen and Points snap to the grid (Ctrl+Shift+') and the guides (Ctrl+Shift+;). An orange cross shows where it snapped.
  - *Snap to line points* also snaps to the points of vector lines on the frame.
  - *Snap to lines* snaps to the nearest place anywhere along a vector line, not only its points.
  - *Snap to symbol copies* snaps to the edges and middles of the symbol copies on the frame. Moving a symbol copy with the Move tool snaps its centre too.
  - Snapping to the grid or guides only works while they are shown.
- **Hand (H):** drag to move the view. With any tool you can hold Space and drag, or drag with the middle mouse button. A quick tap of Space still plays and pauses.
- **Zoom (Z):** click to zoom in, Alt+click to zoom out, or drag a box to fill the window with it. Ctrl+wheel now zooms towards the pointer.
- **Turn the view:** ⟲ and ⟳ next to the zoom buttons (Alt+, and Alt+.) turn it 15° at a time; Shift+drag with the Hand tool turns it freely (Alt for single degrees). Click the angle, or press Alt+0, to set it straight. Only the view turns: drawing works as normal, and the drawing and exports stay straight. The rulers are hidden while the view is turned.

## Align, space evenly and exact sizes

With the Points tool, pick vector lines and use the *Arrange* buttons in the Vector line panel:
- **Line up** left, centre, right, top, middle or bottom edges. One line lines up against the stage; for several, tick *To stage* to do the same.
- **Space ↔ / Space ↕** spaces three or more lines evenly.
- **X, Y, Width, Height** show the picked lines' box. Type a new value to move or resize them; *Keep shape* resizes both ways together.
- **Rotate by ° and Slant by °:** type an angle and press Enter.

With the Select tool, the **Selection panel** has the same for a painted selection: **X, Y, Width, Height** and **Rotate °** (changing the width or height keeps the top-left corner where it is), and six buttons that line it up with the stage's edges or centre.

For a **symbol copy**, the six line-up buttons are at the top of the Symbol copy panel. They set a key on the current frame. Untick **Line up with the stage** to line up several copies with each other instead: select their frames across the symbol layers in the timeline (click one, Shift+click another), then click a button. It is one undo step.

## Start screen and templates

The start screen opens when the app starts (untick *Show this when the app starts* to skip it) and when you click **New**:
- **Kinds of project** across the top: *Animation*, *Social*, *Game*, *Education*, *Ads*, *Web*, *Your templates* and *Advanced*. Each has ready-made sizes, for example Full HD, HD, 4K and Standard for animation; square post, story and landscape for social; banner sizes such as 300×250 and 728×90 for ads.
- Click a size, check or change it under **Details** (width, height, frame rate, background), then click **Create**. Double-clicking a size creates it straight away. *Advanced* is for any size you type.
- **Samples** along the bottom open one of the five sample animations.
- **Open a project…** and, in the desktop app, **Recent files** on the left.
- **Your templates:** click **Save current as template…** to keep the project that is open now, with its layers, drawings, symbols and settings, as a starting point. Pick it under *Your templates* to start a new project with all of that; **Delete template** removes it. Templates are kept in this browser or app, up to about 5 MB in all. In the desktop app, **File → Save as Template…** does the same.
- **Esc** or **×** closes it and keeps the project that is open.

## Copy layers and symbols between projects

- Right-click a layer → **Copy layers** (Ctrl+Alt+Shift+C). To copy several, select frames across those layers in the timeline first; copying a folder copies the layers in it.
- Open or start another project (or stay in this one), then right-click a layer → **Paste layers** (Ctrl+Alt+Shift+V). The layers go in above the current layer, with all their frames. The symbols they use come too; if the project already has a symbol with the same name, the pasted one is renamed (for example *Hero 2*).
- In the **Library**, right-click a symbol → **Copy symbol**, then **Paste symbol** in another project's Library.
- What you copy is kept for other windows and tabs too (unless it is very big). Drawings from a project of another size start at the top left.

## Find and replace

**Ctrl+F** (Edit → Find and Replace… in the desktop app):
- **A colour:** every vector line and fill of that colour becomes the new one, in every scene and symbol or in this layer only. With *Painted drawing too*, pixels of nearly that colour in painted drawings change as well, keeping their see-through edges.
- **Text in names:** layer names, symbol names and frame labels.
- **Find** counts what would change; **Replace all** changes it as one step you can undo. Text drawn with the Text tool is painted, so it can't be searched.

## Screen readers

Every button, field and list has a name a screen reader can say: buttons that only show a symbol (▶, ⟲, the eye) take their name from their tooltip, colour swatches say their colour, and each dialog is named by its heading. The status line at the bottom is announced when it changes. The canvas is drawn for the mouse and pen.

The **timeline grid** works from the keyboard: press Tab until it is outlined, then:
- **,** and **.** go to the previous/next frame. With the timeline focused, **Alt+Left/Right** do too, **Alt+Up/Down** go to the layer above/below, **Home/End** to the first/last frame.
- **Alt+Shift+arrows** pick a block of frames (for copying, moving or tweening).
- **F5, F6, F7** add frames, keyframes and blank keyframes as usual; **the Menu key** (or Shift+F10) opens the frame menu.
- After each move a screen reader says where you are, for example *Sky, frame 5 of 24: drawing held from keyframe 1. Locked, selected*: the layer, the frame, what is on it (keyframe, blank keyframe, held drawing, motion or shape tween, symbol copy key), and whether the layer is locked or hidden and the frame picked or labelled.

This has been checked with the browser's accessibility tree, not yet with a real screen reader (NVDA, Narrator, VoiceOver).

## Scenes

A project can have several **scenes**: separate timelines that play one after another, like the shots of a film. The **Scenes** panel on the right lists them.

- Click a scene to work on it; double-click to rename it.
- **+ Scene** adds an empty scene after this one. **Duplicate** copies this scene with its drawings, camera, labels and sounds. **Delete** removes it (you are asked first, and this can't be undone). ▲ ▼ change the order.
- Each scene has its own layers, frames, camera, sounds, frame labels and undo history. The Library, the canvas size, the FPS, the background and the guides are shared by all scenes.
- With **Play through all scenes** on, playing goes on into the next scene when one ends; with **Loop** on, it goes back to the first scene after the last. A play range keeps playing inside this scene.
- Shift+Page Up / Shift+Page Down go to the previous / next scene.
- **Export** shows the whole animation (all scenes in order, with each scene's sound) or one scene on its own. The frame numbers in the Export dialog count through all the scenes.
- The first scene is saved where older versions of the app look for the timeline, so an older version opens a project with scenes and shows just the first scene.

## Big projects

The timeline stays quick with long animations and many layers:
- Playing or stepping through frames only moves the playhead; the timeline is rebuilt only when something in it changes.
- Only the frames near the visible part of the timeline are built; scrolling builds the rest as you go.

Measured on a 20-layer, 1,500-frame project: updating the screen for each frame went from about 65 ms to about 5 ms, and the timeline rebuild after an edit from about 214 ms to about 24 ms.

**Memory.** Each painted keyframe takes about 2 MB while it is open (at 960×540). When a project's drawings need more than 400 MB, the ones you haven't looked at for a while are packed: only the drawn part is kept, in a short form. They come back by themselves, exactly as they were, the moment they're shown, edited, exported or saved. The frames around the playhead are never packed, and nothing is packed while the animation plays. On a 300-keyframe test project, memory for drawings went from 622 MB to about 60 MB.

Undo steps are packed the same way a moment after you make them: each stroke, fill or move used to keep two full-size copies (about 4 MB); 20 strokes now keep about 5 MB instead of 81 MB. Undo and redo bring the drawing back exactly. Drawings that only an undo step still keeps (after clearing, removing or replacing frames) are packed too when memory is over the limit.

## Help: tour, manual and samples

The **?** button (and the desktop app's Help menu) has:
- **Getting-started tour:** 8 short steps that point out the tools, canvas, timeline, panels and export. It starts by itself the first time the app is used. Arrow keys move through it, Esc closes it.
- **Manual (F1):** this guide inside the app, with a list of chapters on the left and a search box: type a word and only the chapters that mention it stay, with every match marked.
- **Keyboard shortcuts…**
- **Samples** to play and take apart:
  - *Bouncing ball:* a symbol with motion keys and easing over a vector background.
  - *Button menu (interactive web page):* a Play button on a menu frame that stops. Export it as a web page and click the button.
  - *Shape morph and mask reveal:* a square that turns into a star with a shape tween, and stripes revealed through a growing circle on a mask layer.
  - *Waving arm (bones):* a vector arm bent by three bones with pose keys.
  - *Talking face (sound and lip sync):* a face that speaks a made-up voice. The Mouth symbol has six mouth drawings, and Lip sync (6 shapes, from speech sounds) picked one for each frame.

## History and preferences

**History** (a panel on the right) lists every step you can undo. Click a step to go straight back to it; the steps after it turn grey, and clicking one of those redoes up to there. Doing something new clears the grey steps, as with Undo.

**Preferences** (the sliders button, or Ctrl+,) has:
- **Theme:** dark or light.
- **Interface size:** 90% to 130%. The panels, timeline and dialogs get bigger or smaller; the canvas keeps its own zoom.
- **Larger text** for the panels.
- **Undo steps:** how many steps are kept (10–500, normally 40). More steps use more memory with big drawings.
- **Autosave after you stop for** 1 to 30 seconds.
- **New canvas:** the size, FPS and background that **New** starts with.
- **Keyboard shortcuts…**

Preferences are kept in this browser (or in the desktop app) and are not part of a project file.

### Your own keyboard shortcuts

In **Keyboard shortcuts…** click the key next to a command and press the new keys (for example Ctrl+Shift+K). Delete or Backspace removes a shortcut and Esc cancels. If the keys already belonged to another command, they move to the new one, and the old command is left without a key. Use the search box to find a command, and **Reset all** to go back to the keys below. Tool buttons show their current key in their tooltip. Space (pan and play) can't be changed. The desktop app's menus still show the usual keys.

## Keyboard shortcuts

These are the keys you start with. Preferences → Keyboard shortcuts can change most of them.

| Key | Action |
|---|---|
| W, D, X, J, M, Q, F, N, U, Z, H, B, E, L, P, R, O, Y, G, I, V, S, A, K, T, C | Width, Warp, Deco, 3D rotation, 3D move, Free transform, Gradient transform, Pencil, Ink bottle, Zoom, Hand, Brush, Eraser, Line, Pen, Rect, Ellipse, Polygon, Fill, Picker, Move, Select, Points, Bone, Text, Camera |
| Ctrl+R | Import pictures or a video |
| Ctrl+Shift+R / Ctrl+' / Ctrl+; | Rulers / grid / guides |
| Ctrl+Shift+' / Ctrl+Shift+; | Snap to grid / snap to guides |
| H, or hold Space and drag | Move the view |
| Ctrl+A (Points tool) | Pick every vector line on the frame |
| Enter / Backspace / Esc (Pen) | End the line / remove the last point / drop the line |
| Shift+T | Create a motion tween from the current frame |
| F8 | Convert the drawing on this frame to a symbol |
| F2 / Shift+F2 | Hide or show the timeline / the tools |
| F4 / Shift+F4 | Hide or show the properties panels / every panel |
| Esc | Leave symbol editing (when no selection is active) |
| `[` / `]` | Smaller / bigger brush |
| Shift while drawing a shape | Square / circle / 45° line |
| Space (tap) or Enter | Play / pause |
| Ctrl+Enter | Play from the first frame |
| Ctrl+Shift+Enter | Test movie |
| Shift+F12 / Ctrl+Shift+F12 | Publish / Publish settings |
| `,` `.` | Previous / next frame |
| Arrow keys | Move what is selected, or the drawing, by 1 pixel |
| Shift+arrow keys | The same by 10 pixels |
| Shift+`,` / Shift+`.` | Previous / next keyframe |
| Home / End | First / last frame |
| F5 (or Insert) | Insert frames on the selected layers (holds the drawings) |
| F6 (or Ctrl+D) | Insert keyframe |
| F7 | Insert blank keyframe |
| Shift+F6 | Remove keyframe |
| Shift+F7 | Remove blank keyframe |
| Delete | Delete what is selected, or the drawing on this frame (its keyframe stays, blank) |
| Shift+F5 (or Shift+Delete) | Remove selected frames |
| Ctrl+Alt+C / X / V | Copy / cut / paste frames |
| Alt+Backspace | Clear frames |
| Ctrl+Alt+A | Select all frames |
| Right-click frames | Frame menu (tweens, frames, keyframes, reverse, labels, play range) |
| Right-click a layer | Layer menu (rename, duplicate, colour, outlines, hide or lock others) |
| Ctrl+wheel over the timeline | Narrower / wider frames |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+S | Save project |
| Ctrl+Shift+E | Export… (video, GIF, WebP, APNG, web page, pictures) |
| Ctrl+, | Preferences |
| Ctrl+J | Document settings (size, background, frame rate) |
| Shift+Page Up / Shift+Page Down | Previous / next scene |
| `+` `-` `0`, Ctrl+wheel | Zoom in / out / fit |
| Alt+, Alt+. Alt+0 | Turn the view left / right / straight |

## Autosave

The app keeps your latest work inside your browser automatically: 2 seconds after you stop changing things (at least every 20 seconds while you keep working), and when you switch away from or close the tab. The top-right corner shows the state: **✓ Autosave on**, **Unsaved changes…**, **Autosaving…** or **Autosaved 14:32**.

If the browser crashes, the computer restarts or you close the tab, open the app again and it asks **Restore your work?**
- **Restore** brings everything back (drawings, layers, tweens, sounds, frame rate and the frame you were on). Undo history isn't kept.
- **Start fresh** deletes the autosaved copy.

Good to know:
- Autosave keeps **one** project: whatever is on screen. Opening a file or starting a new project replaces it.
- It lives in the browser you use, on this computer. Clearing your browsing data deletes it, and a different browser won't see it. **Save** still gives you a `.ffa` file you can back up or move, so use it for anything you care about.
- If the app is open in two tabs, only the first one autosaves. The other says "Autosave is on in another tab", so they can't overwrite each other.
- If the browser blocks storage (some private windows do), the corner says **Autosave off**.

## Good to know

- **Save to a file for safekeeping.** Projects are saved as downloads (`animation.ffa` in your Downloads folder). Autosave covers crashes, but it isn't a backup. The browser warns you before you close a tab with work not saved to a file.
- The fill bucket only looks at the **current layer**. Draw your outlines and fill on the same layer, or the fill will spread across the whole frame.
- GIFs are limited to 256 colors. Very colorful frames are reduced to the closest colors.
- Long, large animations (for example 200+ frames at 1920×1080) can use a lot of memory when exporting a GIF.

## Ideas for next versions

1. Gradients with more than two colours, and gradient lines
2. Code-signing the Windows installer, so Windows doesn't warn about an unknown publisher
3. More export formats (SVG frames, Lottie)
