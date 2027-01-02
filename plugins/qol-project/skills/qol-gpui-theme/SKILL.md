---
name: qol-gpui-theme
description: "Use when designing, building, reviewing or restyling any native gpui surface in qol - settings panel, launcher, alt-tab, cli-sessions, remove-app, qol-shot, toasts, gamepad diagram. Defines Bone and Amber V3: grounds for light, dark and unfocused, the text styles, keys and drawn icons, the spacing/height/radius/depth/motion ladders, one definition per state, the kit parts every window is built from, and the guard tests that fail the build on a mismatch. Companion to qol-plugin-gpui-surfaces, which owns wiring and placement rather than looks."
---

# Bone and Amber (V3)

The visual system every native qol surface is drawn in. `qol-plugin-gpui-surfaces`
says how a surface is wired, summoned and dismissed. This skill says what it looks
like once it is on screen.

Visual reference deck, every surface and every state drawn at real size:
`reference/bone-and-amber-deck.html` beside this file, also published at
https://claude.ai/code/artifact/0eeae966-f0e2-4a88-9c2f-2bcf7280f622

The deck is the picture. This file is the contract. When they disagree, this file
wins and the deck gets redrawn.

## The laws

1. **Square windows, rounded controls.** A surface has no corner radius. Everything
   inside it does. A rounded window on a desktop reads as a web page.
2. **No hard stops.** Separation is a translucent hairline or a wash, never a solid
   line and never a border that changes an element's size.
3. **Amber means two things: where you are, and what you chose.** It is never
   decoration, never a primary button, never a brand colour.
4. **One ladder each.** One spacing scale, one height ladder, one type scale, one
   radius scale. A value that is not on a ladder is a bug.
5. **Nothing is discoverable by hover alone.** If a control exists it is visible at
   rest. Hover may deepen it; hover may not reveal it.
6. **State is a ground, never a line.** The chosen item is the band, a warning is
   the attention ground, a failure is the invalid ground, and a status dot says
   which kind of message it is. Nothing is drawn on an edge: no coloured side
   line on any card, row, bar or toast, the settings card included.

## Scope

Tokens are surface-scoped. A gpui surface owns its whole palette; there is no
inherited page. Every colour in a surface resolves from the table below, in one of
three states: light, dark, and unfocused (a token swap over either theme).

## Surface tokens

| Token | Light | Dark | Job |
|---|---|---|---|
| `--pane` | `#fffefb` | `#16171a` | the surface itself |
| `--pane-2` | `#faf8f3` | `#1d1e22` | bands, wells, insets |
| `--pane-3` | `#efece4` | `#25262b` | pressed, recessed |
| `--edge` | `#e2ded4` | `#2a2b31` | the window's own outer edge |
| `--side` | `#f5f2eb` | `#101114` | navigation rail |
| `--sidetx` | `#57534a` | `#9a978f` | rail text |
| `--ink` | `#1a1815` | `#f3f2f0` | primary text |
| `--ink-2` | `#57534a` | `#b3b1ac` | secondary text |
| `--ink-3` | `#78736a` | `#8b8880` | captions, hints |
| `--acc` | `#b8860b` | `#e0ac3f` | the amber itself |
| `--acc-ink` | `#8a6208` | `#eec468` | amber text on a pane |
| `--acc-bg` | `#fdf5e3` | `#2a2214` | amber wash |
| `--accsolid` | `#201d18` | `#f2f0eb` | primary button fill (ink, not amber) |
| `--onsolid` | `#fbf9f4` | `#16171a` | text on that fill |
| `--pos` | `#2c8159` | `#4aa87a` | running, healthy |
| `--neg` | `#b5504a` | `#d98479` | failed, invalid |
| `--neg-ink` | `#b5432f` | `#ff6b6b` | failure text |
| `--wrn` | `#b35c09` | `#e8964a` | needs attention |
| `--wrn-ink` | `#9e5510` | `#eb9d55` | warning text |
| `--hair` | `rgba(60,48,26,.12)` | `rgba(255,250,240,.09)` | default hairline |
| `--hair2` | `rgba(60,48,26,.2)` | `rgba(255,250,240,.16)` | hairline on a control |
| `--sep` | `rgba(60,48,26,.085)` | `rgba(255,250,240,.075)` | list separator |
| `--fill` | `rgba(90,72,34,.055)` | `rgba(255,250,240,.052)` | hint bar and quiet strips |
| `--fill2` | `rgba(90,72,34,.095)` | `rgba(255,250,240,.09)` | resting control fill |
| `--accsoft` | `rgba(184,134,11,.34)` | `rgba(224,172,63,.38)` | focused border |
| `--acchalo` | `rgba(184,134,11,.22)` | `rgba(224,172,63,.22)` | focus halo |
| `--wash-sel` | `rgba(60,48,26,.055)` | `rgba(255,250,240,.07)` | current row |
| `--wash-wrn` | `rgba(179,92,9,.075)` | `rgba(232,150,74,.1)` | attention row |
| `--wash-neg` | `rgba(181,80,74,.055)` | `rgba(217,132,121,.09)` | invalid row |
| `--edge-neg` | `rgba(181,80,74,.32)` | `rgba(217,132,121,.3)` | invalid frame |
| `--halo-pos` / `--halo-wrn` / `--halo-neg` | `.16` / `.16` / `.14` alpha of each hue | `.2` / `.2` / `.18` | status dot halo |
| `--cast` | `rgba(60,48,26,.11)` | `rgba(0,0,0,.45)` | small shadow |
| `--float` | `0 2px 6px rgba(60,48,26,.1), 0 18px 44px -16px rgba(60,48,26,.34)` | `0 2px 6px rgba(0,0,0,.5), 0 18px 44px -14px rgba(0,0,0,.85)` | window elevation |

### Amber is the default accent, not a constant

The product ships a set of accent presets per theme (`*_ACCENT_PRESETS` in
`libs/theme/src/lib.rs`) and the user picks one, so the `--acc` values above
are the **default preset**, not a fixed colour. Every
accent-derived token is a function of whatever accent is active: `--acc-ink`,
`--acc-bg`, `--accsoft`, `--acchalo` and the focus ring. Nothing else in the
system is accent-derived; the semantic hues, the washes and the hairlines stay
put whichever accent is chosen, which is what keeps state readable in every preset.

A preset is only shippable if its derived tokens still clear the contrast
floors, so the floors are enforced per preset rather than once for amber. The
default preset is the key `amber` (`PROD_ACCENT_KEY`) and is amber in both
themes.

Gamepad diagram only, four face-button hues that are never the accent:
`--pad-a #2f7350 / #5cbf8e`, `--pad-b #b5504a / #e08d82`,
`--pad-x #3a639b / #7fb0e8`, `--pad-y #a8760f / #e0ac3f` (not in code yet; see
"Relationship to qol-theme and kit.rs").

### Unfocused window

A surface that lost focus swaps five tokens and nothing else, over either theme.
The accent goes grey, the halo goes to zero, and `--pos` greys with it so no colour
reads as live in a window the user is not in.

- light: `--acc #8e8e99`, `--acc-ink #5f5f69`, `--acc-bg rgba(22,22,26,.05)`,
  `--accsoft rgba(22,22,26,.16)`, `--acchalo transparent`, `--pos #8e8e99`
- dark: `--acc #7c7c86`, `--acc-ink #b4b4be`, `--acc-bg rgba(255,255,255,.06)`,
  `--accsoft rgba(255,255,255,.16)`, `--acchalo transparent`, `--pos #7c7c86`

This is the pattern for every state that spans themes: the state swaps tokens, the
theme supplies values. Never write a state twice, once per theme.

In code the swap is `Theme::quiet()` (grey accent, accent ink and running green,
from `LIGHT_QUIET_*` / `DARK_QUIET_*`) plus `Grounds::quiet()` (every ground's
focus halo to zero). The kit reads focus once per window: `SurfaceRoot` watches
activation and calls `kit::enter_window(WindowLook::Quiet)` while a shown panel
is not focused, and every other window root calls
`kit::enter_window(WindowLook::Live)` first thing in `render`. A window never
checks focus on its own. A panel that stands for other windows passes
`Surface::stays_live_while(held)`: while `held` returns true, the root stays live
after the panel loses focus. CLI Sessions holds while a listed session's terminal
has keyboard focus. Toasts and popups never take focus, so they never go
quiet, and a hidden panel reopens live.

## Ladders

- **Spacing** `--s-stack 2` label over its description, `--s-tight 4` between rows,
  `--s-snug 6` keycap inset and keycap-to-label gap, `--s-inset 8` row and chip inset
  and value-cell gap, `--s-cell 12` control inset and row label-to-value gap,
  `--padx 16` inner padding, `--gut 20` outer gutter. `--mark 3` is a bar width, not
  a spacing. In gpui code every rung is a `qol_theme::SPACE_*` constant, and gpui's
  rem helpers (`gap_2`, `px_3`, `py_1` ...) are banned in every window because they
  hide the number.
- **Height** `--h-el 28` inline element, `--h-ctl 36` control, `--h-rule 48` rule row,
  `--h-row 52` setting row, `--h-bar 40` hint bar, `--h-band 64` title band
  (sub-band 52). List entries are 32 / 40 / 48 depending on density.
- **Type** is the text styles of `qol_theme::TextStyle` (`libs/theme/src/text.rs`,
  `TextStyle::ALL`), each a face, size, weight and line height. Text is set with `.text(TextStyle::…)` and nothing
  else; every style ends on one line with an ellipsis, and `.wraps()` or
  `.line_clamp(n)` are the only ways out.

  | Style | Face | Size | Weight | Line | Job |
  |---|---|---|---|---|---|
  | Masthead | display | 34 | 600 | 1.0 | rail section head |
  | Heading | display | 20 | 600 | 1.15 | window and group heading, crumb trail |
  | Title | ui | 20 | 600 | 1.25 | notification card title |
  | Colophon | display | 11.5 | 600 | 1.2 | the line under a heading, accent ink |
  | Name | ui | 15 | 500 | 1.25 | setting label, rail item |
  | ListName | ui | 13.5 | 500 | 1.25 | list entry, toast and notice title, button |
  | Value | ui | 15 | 400 | 1.25 | value cell, window root |
  | Detail | ui | 12.5 | 400 | 1.25 | description, notice detail, chip |
  | Hint | ui | 12.5 | 400 | 1.0 | hint bar |
  | Key | mono | 12.5 | 400 | 1.0 | key chip |
  | Code | mono | 13.5 | 400 | 1.25 | paths, scores, typed search |
  | Label | ui | 11.5 | 600 | 1.2 | uppercase section label (`text::cased`) |
- **Radius** `--r1 4`, `--r2 6`, `--r3 9`, `--r4 11`. The surface itself is 0.
- **Depth** `qol_theme::depth`. See-through strengths are `Alpha` Trace 5, Wash 9,
  Tint 14, Halo 16, Edge 24, Veil 40, Strong 70 percent, applied with `translucent(rgb,
  alpha)`; a gradient end uses `clear(rgb)` or `solid(rgb)`. Two shadows,
  `SHADOW_FLOAT` (1/2 at Trace, 8/20 at Wash) for anything above the window and
  `SHADOW_RAISED` (1/2 and 6/16 at Wash) for a control, cast only by the Lift
  parts of the kit. A shade laid over a picture or a pane is `SHADE_RECESS`,
  `SHADE_WELL` or `SHADE_PICTURE`. Dimming is `OPACITY_DISABLED` 0.4
  or `OPACITY_REST` 0.6. A line is `LINE` 1 px; 1.5 px exists only inside the
  focus ring. A status dot is `STATUS_DOT` 7 px with a 3 px halo. Glows are gone.
- **Motion** `qol_theme::Motion`: `QUICK` 140, `SETTLE` 180, `TRAVEL` 260 and
  `FADE` 1000 ms on two curves (`Settle` ease-out quint, `Travel` ease-in-out),
  and `MOTION_LOOP` 1200 ms for everything that repeats. Timing:
  `STAY_BRIEF` 4 s, `STAY_LONG` 8 s, `STAY_ERROR` 10 s, a message's stay from
  the user's setting through `message_stay` (default `STAY_MESSAGE`, bounded by
  `STAY_MESSAGE_LEAST` and `STAY_MESSAGE_MOST`), `WAIT_BEFORE_BUSY` 300 ms,
  `SETTLE_INPUT` 140 ms.
- **Animations setting** (core > General > Animations: Follow system, Always on,
  Off; `animations` in `theme.json`) governs every motion, Busy included.
  `qol_gpui::motion::moving()` resolves it, asking the per-OS
  `platform::reduce_motion` only for Follow system. Ease through
  `qol_gpui::motion::animation`, `progress` or `ease`, never `Motion.curve`
  directly; held still, a transition lands on its end and a loop rests at phase 0.
  Time and input readouts (drain bars, hold fills, stick views) are values and
  keep moving.

A class or constant named for a size must set that size. Two of them once did not,
and both were shipped bugs.

## One definition per state

| State | Defined once as | Reused by | How you tell it apart |
|---|---|---|---|
| Current | the band ground through `kit.highlight(row, selected)`: the accent mixed `RAIL_FILL_MIX` (45%) over `accent_fill_base`, its words lit under the pointer | every list, menu, card and rail in every window, Alt Tab's selected card included | a filled band edge to edge, square, no bar; the accent turns to ink |
| Needs attention | the attention ground + a warning status dot | row, notice, toast | a warm ground and a dot, nothing on the edge |
| Invalid | the invalid ground + a danger status dot | row, notice, toast, the Remove App bar | a red-tinted ground and a dot, nothing on the edge |
| Focused | `kit.focus_ring(ground, ..)`: `FOCUS_RING_EDGE` 1.5 px of the ground's `mark` inside a `FOCUS_RING_HALO` 4 px halo of the ground's `halo` | field, key capture, combo, card, pad button | amber on the pane, ink on the band, same part |
| Hover | words and icons light to `ink` through `kit.pointable(element)` or `kit.lit(element)`; no box appears, changes or moves | everything that takes a click, in every window (see "Hover lights the words") | brighter words, never the only signal |
| Disabled | `OPACITY_DISABLED` 0.4 | any row | everything fades together |
| Resting | `OPACITY_REST` 0.6 | a section or card that is not current, a resting chevron | dimmed, never hidden |
| Window unfocused | `Theme::quiet()` + `Grounds::quiet()` through `kit::enter_window` | every window that takes focus | accent drops to grey, halo goes to zero |
| Running / failed | `--pos` / `--neg` + halo | status dot, notice, session row | semantic hue, never the user's accent |

`--ring` is `0 0 0 1.5px var(--acc), 0 0 0 4px var(--acchalo)` on the pane; in code
`Ground.halo` is the mark at `Alpha::Edge` on a surface ground and ink at
`Alpha::Halo` on the band.

The solid inner edge is not decoration. No alpha of amber over bone reaches 3:1
against the pane, so a translucent halo alone can never be a compliant focus
indicator. Solid `--acc` on `--pane` is 3.23:1 and clears WCAG 1.4.11 by a hair.
If you soften that ring, focus stops being visible and the surface fails.

Nothing else in a surface carries a halo. A control that always looks focused
teaches the user nothing.

## Grounds

Locked 2026-09-13 on sheet 17. Four laws:

1. **A ground is what a control sits on.** Pane, rail, band, menu, attention and
   invalid are grounds. A control never picks its own colours and never gets a
   patched palette; it reads roles from the ground it sits on.
2. **A ground mixed from the accent never carries the accent.** On the band the
   chosen colour is ink, so a switch that is on turns into an ink track with a
   cut-out knob instead of violet on violet.
3. **Wells are ink, not surfaces.** A chip, a track or a number well is a
   translucent ink wash, so it shows up on any ground instead of melting into one.
4. **Hover never touches a ground.** It lights the words and icons that sit on it
   (see "Hover lights the words"). A ground says what is chosen or wrong, never
   where the pointer is.

Every ground resolves the same seven roles: `ink`, `soft`, `faint`, `well`,
`edge`, `mark` and `on mark`.

| Ground | `bg` | `soft` | `mark` |
|---|---|---|---|
| pane | `system.surface_elevated` | `system.text_secondary` | `system.accent` |
| rail | `system.surface_rail` | `system.text_rail` | `system.accent` |
| menu | `system.surface_raised` | `system.text_secondary` | `system.accent` |
| attention | `mix(system.surface_elevated, system.warning, washes.wash_attention.alpha_milli)` | `system.text_secondary` | `system.warning` |
| invalid | `mix(system.surface_elevated, system.danger, washes.wash_invalid.alpha_milli)` | `system.text_secondary` | `system.danger` |
| band | `mix(system.accent_fill_base, system.accent, RAIL_FILL_MIX)` | `floored_mix(bg, ink, 820, 4.5)` | `ink` |

A surface ground (pane, rail, menu, attention, invalid) resolves `ink` as
`system.text_primary`, `faint` as `system.text_muted`, `well` as
`washes.fill_resting`, `edge` as `washes.hairline` and `on mark` as its own `bg`.

The band, the one ground mixed from the accent, resolves `ink` as
`system.text_primary`, `faint` as `floored_mix(bg, ink, 660, 3.0)`, `well` as
`css_rgba_milli(ink, 140)`, `edge` as `css_rgba_milli(ink, 240)`, `mark` as
`ink` and `on mark` as its own `bg`.

`floored_mix(bg, ink, permille, floor)` is `mix(bg, ink, p)` for the smallest `p`
starting at `permille` and rising in steps of 10 up to 1000 whose WCAG contrast
against `bg` reaches `floor`, or `ink` when none does. The floor only moves
`soft` and `faint` where the locked 820 and 660 fall short: dark green and dark
cyan. Violet, blue, magenta and
every light preset keep the locked values exactly. Ink and soft clear 4.5:1 and
faint clears 3:1 on every ground, in every accent preset of both themes.

Components read roles from the ground they sit on, so the same switch paints
itself correctly on the pane and on the band. The code home is `Grounds` in
`libs/theme/src/lib.rs`, carried on the `Kit` as `kit.grounds`; every ground also
carries `halo` for the focus ring. No window has a palette of its own: every
window reads grounds, `kit.washes`, and the semantic hues (`success`, `info`,
`warning`, `warning_ink`, `danger`, `danger_ink`, `accent_ink`). Only Alt Tab's
`PickerSurfacePalette` stays, because it carries the user's own card colour and
opacity, plus the two export palettes for the Cinnamon extension and the web.

## Component register

Every window is built from these kit parts (`libs/gpui/src/kit.rs`). Windows pick
which one and fill in the words; they never style one by hand.

| Part | Defined once as | Geometry |
|---|---|---|
| Window | `kit.window()` | square, pane ground, `LINE` edge hairline, `SHADOW_FLOAT` |
| Heading | `kit.heading(title, colophon)`, `kit.heading_title(style, title, colophon, live)` | Heading or Masthead over a Colophon in accent ink, `HEADER_HEIGHT` bar, faint when not live |
| Highlight | `kit.highlight(row, selected)` | the band ground when selected, words lit on hover |
| Notice | `kit.notice(NoticeTone, title, detail)` | Attention, Invalid, Done, Quiet; ground + status dot, ListName title, Detail on two lines, keys appended by the caller; a toast is a Notice in a floating window |
| Chip | `kit.chip(Chip, ground)` | `Chip::Key` / `KeyText` at `KEY_CHIP_HEIGHT` 20 (mono Key, faint, `Alpha::Edge` ink edge); `Count` / `Status` / `Tag` at `CHIP_HEIGHT` 22 on the ground's well, Detail in soft |
| Empty | `kit.empty(no(what), detail)`, `kit.nothing_matches(typed)`, `kit.could_not(&failure)` | centred Name over Detail, each on one line; the second is for a search that found nothing, the third for a list that failed to load |
| Hint | `Keymap::legend_bar`, `legend_in`, `legend_buttons`, `settings_hints` | a key chip and its label, drawn from the window's key table (see "Hints that are true"); every hint takes a `qol_gpui::Key` and a `qol_gpui::Word` (see "Hint words") |
| Hint keys | `kit.hint_keys(&[Key], Word)` | one label for several keys: their chips at gap `SPACE_SNUG`, then the label (`← → step`); the hint bar holds keys only, so a wheel or a mouse gesture is never drawn there |
| Hint readout | `kit.hint_readout()` holding `kit.readout_value(text)` and `Chip::Count` chips | the right end of the hint bar (`ml_auto`, gap `SPACE_GUTTER`) for facts about what the window shows, such as a picture's place in its folder and its zoom; a value is the Code style in pane `ink`. A readout states a fact and never a command, so it takes no key |
| Picture area | `qol_gpui::picture::picture_area(image, source, zoom, pan, see_through, room)` on `kit.picture_ground()` | the one way a window shows a user's own raster picture: the pane ground under a `SHADE_PICTURE` shade, so the picture sits on a ground darker than the window, letterboxed, centered and clipped to the area, with a checkerboard of `CHECKER_SQUARE` squares in the pane `well` under a `see_through` picture. `source` is the real pixel size, never the decoded size; `room` is the shared cell the area writes its bounds to, which zoom and pan read; `Zoom::Fit` never upscales and `ZOOM_STEPS` are the stops. `qol_gpui::pictures` draws spec pictures in ink and is a different part |
| Focus | `kit.focus_ring(ground, ..)` | see Focused above |
| Lift | `kit.floating(element)`, `kit.lifted(element)`, `kit.raised(element, strength)` | the only three casts: `floating` is `SHADOW_FLOAT` in the menu cast for a part above the window (`kit.window()` and `kit.menu(..)` already cast it), `lifted` is `SHADOW_FLOAT` in pane ink for a card inside the window, `raised` is `SHADOW_RAISED` for a control, faded by `strength` from 0 to 1 |
| Typed text | `qol_gpui::text_edit::TextFieldElement` with `.on(ground)`, or `.on_picture(ink, line_height)` over a user's picture; `.focused(bool)`, `.placeholder(text)`; drawn by `.render(on_press, shell)` | the one place text is typed: a `CARET_WIDTH` 2 px cursor in `Ground::cursor`, which is the ground's `mark` (amber on the pane, ink on the band) moved toward ink only as far as 3:1 needs, the selection wash, the placeholder in `faint`. A window that measures its text adds `text_edit::CARET_WIDTH`, never a number of its own |
| Busy | `qol_gpui::Busy` | eight drawn dots turning in `MOTION_LOOP`, shown only after `WAIT_BEFORE_BUSY` |
| Live | `kit.live_dot(id, tone, halo, live)` | the 7 px status dot pulsing in `MOTION_LOOP` |
| Scroll cue | `kit.scroll_cue(id, ScrollSource, ground)` | fade, chevron and bar at every edge with more; windowed lists keep one row between the chosen row and a faded edge. A list of rows is `SelectionScroll::scroller(id, frame, list, rows, ground)`, which draws this cue itself; the wheel scrolls it by the pixel and never moves the selection (rule `wheel-steps`, "Lists, focus and resizing" in `qol-langs:gpui-conventions`). Every `.overflow_y_scroll()` tracks a `SelectionScroll` handle and follows the chosen row with `SelectionScroll::follow` or `SelectionScroll::reveal`, and a full-height column of rows is a scroller: rows past the window scroll, never squeeze or run under the hint bar. `ScrollSource::Handle { handle, children }` reads a `ScrollHandle`; `ScrollSource::window(first, shown, total, seek)` reads a windowed list and moves it through `seek`. The bar is 3 px at rest and `SPACE_INSET` 8 px while the pointer is within `SPACE_PAD` of the right edge or holds the thumb, growing in `Motion::QUICK` and shrinking in `Motion::SETTLE`; a press on the track centres the thumb there, a press on the thumb drags it from where it was held, and the wheel scrolls through the bar. It is the only scroll bar: no window draws its own, and `qol_gpui::scroll_list::scroll_handle_by` moves a `ScrollHandle` by a clamped step (owner guard entry `scroll geometry` in `qol-arch-code`) |
| Icon | `qol_gpui::icon::icon(Icon, size, ink)` | drawn SVG for every symbol the shipped fonts lack: enter, tab, backspace, arrows, the mac modifiers, close, tick, more, prompt and the rest |
| Action circle | `Kit::action_circle(size, state)` inside `Kit::action_row` | `ACTION_CIRCLE_SIZE` 46, `HEIGHT_CONTROL` 36 or `HEIGHT_INLINE` 28, gap `ACTION_CIRCLE_GAP` 14; Resting, Primary, Armed, Disabled |
| Menu | `kit.menu(width)`, `kit.menu_row(id, name, key, selected)`, `kit.menu_rule()` | a floating column on the menu ground with a `LINE` strong hairline and the floating cast, padded `SPACE_TIGHT` and occluding the mouse; each row is `HEIGHT_INLINE` tall with a `ListName` name, an optional key name in soft ink and the band highlight when selected; the rule is a separator hairline inset by `SPACE_INSET`. The crumb trail's folded crumbs, Explorer's pin and folder menus and the launcher's options menu are built from these |

Keys have one namer: `qol_hotkeys::chord::caps` turns a chord into caps, lowercase
words joined by `+` on Linux and Windows (`win` on Windows) and glyphs with no
joiner on macOS; `qol_gpui::Key` is the typed key every hint and chip takes.
`Key::parse` reads a setting's key name (`Left`, `Ctrl+Left`, `Plus`) and
`Key::matches(&Keystroke)` tests a pressed key against it, so a window that lets
the user rebind keys matches through the `Key` and never compares key strings.

### Hint words

The word beside a key comes from one list, `qol_gpui::Word` in
`libs/gpui/src/word.rs`, so one action reads the same in every window. The parts
that draw a hint or a row's action word take a `Word`, so typed text does not
compile.

- One meaning has one word: moving anything with the arrows is `move`, setting a
  value with them is `change`, `choose` picks from a card, `remove` takes an entry
  away, `reorder` moves an entry in its list, `flip` turns a switch. Two keys in
  one bar never say the same word for two things. Look for the meaning in the
  list first; add a word only when the list lacks the meaning.
- Escape says one of three words: `back` for one step up (a cleared filter and a
  closed preview included), `close` for the window, `cancel` for stopping what
  runs or is being typed or carried. Which one is decided at the hint itself.
- A tool or a place joins a word: `Word::UNINSTALL.with("Homebrew")`,
  `Word::OPEN.within(&app)`.
- Text a plugin's own files declare goes through `HintLabel::from_plugin(text)`,
  which drops a trailing ellipsis and the first capital. It never holds a literal.
- Work that runs has no key and says what it does: `SettingsHint::busy("saving")`.

Enforced by the design guard rule `hint-word` (`qac lint`).

Incident (2026-12): 168 hand-typed hint words in 24 files. Escape alone had
twelve, such as `quit`, `clear`, `restore` and `keep it`.

### Hints that are true

A window shows a key hint only while that key does something. The hint and the key
press come from one row of one table, so they cannot disagree.

- A window's keys are a `&[Binding<Command, Moment>]` in its `keys.rs`. A row holds
  the keys, the command, the hint and `when` it applies. `Moment` is a small struct
  read from the view: what is selected, what runs, which page is open.
- `Command::enabled(self, &Moment)` repeats every guard of the handler. A handler
  that returns early for a state makes the command disabled in that state.
- The key handler asks `keymap.action(&event.keystroke, &moment)` and matches the
  command. The bar draws the same keymap with the same moment: `legend_bar` or
  `legend_in` for a window, `settings_hints` for a settings page,
  `legend_buttons` where each hint is a button.
- A word that depends on the state is `Hint::asks(|now| .., priority)`; `None` hides
  the hint. `Hint::pinned(word)` sits at the right end. `.toned(..)` colours save and
  discard.
- A key that works without a hint is a row with `hint: None`.
- A chord names its modifiers `Ctrl`, `Alt`, `Shift`, `Platform` (Super or Cmd) and
  `Secondary` (Ctrl or Cmd). `Super+W` is no key name, and `Keymap::fixed` stops a
  debug build on it, so test every chord of a table.
- A hint without a command is only for typing, dragging, the wheel and a held
  modifier (`Key::TYPE`, `DRAG`, `WHEEL`, `CTRL`, `SHIFT`).
- Questions and tile pages own their tables: `SettingsQuestion::on_key` and
  `hints`, `ChooseMoment::on_key` and `hints`.
- Test the states: for each one, a key whose hint is hidden gives no command.

Enforced by the design guard rule `live-hint` (`qac lint`).

Incident (2026-12): the Shortcuts page showed `⌫ remove` and `r run` with
"+ Add shortcut" selected, where both did nothing. 160 hints in 20 files were built
apart from the key handler.

### The hand means one click acts

If one click opens or does something, the mouse shows the hand. If one click only
selects, it keeps the arrow. The kit owns the hand, and nothing else sets it.

- `kit.pointable(element)` and `kit.highlight(row, selected)` light up and show the hand, and so does every kit
  button. `kit.pressable(element)` shows the
  hand alone, for an element whose light is drawn by a part inside it.
- `kit.lit(element)` and `kit.highlight_pick(row, selected)` light up and
  keep the arrow, for what one click only selects: an Explorer row, which a double
  click opens, or the row of a name clash, whose buttons choose.
- In settings, `SettingsRow::only_selects(true)` keeps the arrow on a row whose
  click does nothing but move the cursor there, such as a slider or a status. Read
  it from the same fact that gives the row its ↵ word, never from a second list.
- `kit.unpressable(element)` gives the arrow back to a part that is disabled.
- A text field shows the text pointer ("Text you can type in"), and a drag, a slider
  and a window edge keep their own shapes.

Enforced by the design guard rule `click-hand` (`qac lint`).

The user set it on 2026-12-27, about a file in Explorer: "Only single click to open
or interact with like buttons should have that hand pointer".

### Text you can type in

Where a click or a key puts text, the mouse shows the text pointer, over the whole
field and not only over the letters.

- One owner: `kit.typable(element)` in `libs/gpui/src/kit.rs`, around the frame of
  the field. The shared field puts it on the frame it is given, so a window calls it
  only for a place that has no text yet, such as the crumb trail or the picture under
  the text tool. A chip or a button inside the frame keeps its own pointer.
- Typed text is always the shared field, so the text cursor looks the same
  everywhere: `TextFieldElement` in a window, `SettingsTextField::live(field, row,
  kit, on_press)` in a settings row and `SettingsFilterField` for the settings
  search. Never an underscore or a drawn bar for a cursor.
- A number on a slider keeps the sideways arrows, because the mouse drags it.

Enforced by the design guard rule `type-pointer` (`qac lint`).

Incident (2026-12): of the places where text is typed, only the Explorer path and
the screenshot text tool showed the text pointer. Naming a linked device drew an
underscore as its cursor, and so did every text setting of a plugin.

### The mouse in typed text

The mouse works the same in every field of every window. A click puts the typing
cursor at the letter edge nearest to the mouse and drops the selection; left of the
text is the start, right of it is the end. A drag selects letter by letter, a double
click takes the word and a drag after it goes on by words, a triple click takes the
line, and a shift click moves the end of the selection to the mouse. A drag past the
edge of a scrolled field scrolls it.

- One owner: `TextFieldElement::render(on_press, shell)` in
  `libs/gpui/src/text_edit/`. `shell` gets the drawn text and returns the whole box,
  so the padding takes the mouse too. The owner finds the letter from the text as it
  was painted, scrolled part included, follows the drag outside the box, and stops the
  press from reaching the row below. `typed_line(text, on_press, shell)` is the same
  for a line that shows no cursor, such as the other lines of a screenshot text.
- `on_press` gets a `&TextPress`, whose content is private. The handler gives it whole
  to `TextField::press_text(press)` on the field the view owns and does nothing else
  with the mouse. It hears the press, every step of the drag and the release.
- What must happen once per press, such as giving the field the keys back when a list
  had them, asks `press.starts()`.
- `SettingsTextField::live`, `SettingsFilterField::new` and `CrumbTrail::editing`
  take the same handler, so a field without one does not compile.
- `TextField::place_caret(index)` is for code that places the cursor without the
  mouse, such as before the file ending when a name is changed.
- A button inside the box, such as the launcher's mode chip, stops its own mouse
  press, or pressing it would move the cursor.
- A settings row that is not being typed in yet starts on the first click with its
  whole text selected; the next press goes to the text.
- A text of several lines, such as in the screenshot editor, selects within one line.

Enforced by the design guard rules `type-caret` and `type-select` (`qac lint`).

Incident (2026-12): the Explorer path and the screenshot text tool each found the
clicked letter by hand, a click in every other field did nothing, and no field could
select text with the mouse.

### The keys in typed text

The same keys edit every text box: typing, backspace and delete, the arrows, home and
end, a word at a time, shift to select, select all, copy, cut, paste, undo and redo.

- One owner: `text_edit::apply_edit_key(field, keystroke, clipboard)`. It answers
  `EditKey::Changed` when the text changed, `Handled` when the key only moved,
  selected or copied, and `Ignored` when the key is not for text. A window reacts to
  the answer, such as by filtering its list again, and never to the key.
- The keys that a window needs for itself, such as enter, escape, tab, up and down,
  come first, through its keymap. Everything else goes to the owner.
- A number box takes the same keys through `number_slider::edit_key`, except that
  left, right, home and end change the number. It refuses a key or a paste that adds
  a character no number has, and stops at the highest value.
- The methods of `TextField` that edit are private to `qol-gpui`, so another crate
  cannot edit text key by key. `TextField::with_text` and `set_text` start a text.

Enforced by the design guard rule `type-keys` (`qac lint`).

Incident (2026-12): the launcher, Remove App, the settings text rows and the number
boxes each had keys of their own. Undo worked in some boxes only, a settings text took
nothing but letters and backspace, and only letters, digits and `-_.` could be typed
in the launcher.

### The keys in a list

The same keys move through every list: up and down go one row and stop at the first and
the last, page up and page down jump what the view shows less one row, home and end go
to the first and the last.

- One owner: `ListStep` in `libs/gpui/src/list_keys.rs`. A key table binds
  `list_keys::ALL` to one command, the handler reads `ListStep::of(keystroke)`, and
  `step.along(count, selected, page)` or `step.walk(rows, selected, page)` names the
  new row. `across(columns, ..)` does the same in a grid. The page comes from
  `scroll_list::page_of` or `SelectionScroll::page`.
- Beside a text that takes the typing, such as a search, home and end move the typing
  cursor: bind `list_keys::BESIDE_TEXT` and read `ListStep::beside_text`.
- No list wraps around. Where a list hangs under a text, such as the launcher's results
  or the suggestions of the Explorer path, up from the first row returns to the text.
- A settings number changes with home and end only while it is being typed in; a row that
  is only selected lets them move through the list.
- Arrows that move no list, such as a colour point or a grid of pictures, are listed with
  their reason in `bin/list-keys.cjs`.

Enforced by the design guard rule `list-keys` (`qac lint`).

Incident (2026-12): the launcher's options menu wrapped around while every other list
stopped, and page up and page down worked in the Explorer's list only.

### Escape takes one step back

Escape undoes the innermost thing and never keeps a change. Only Enter, a click or
leaving a field keeps one.

- A typed search is cleared before the window or page closes:
  `TextField::step_back()` clears it and answers true when there was text, and that
  Escape is used up. The launcher setting "Esc clears text before closing" may turn
  this off there. A search held as an `Option` closes with `take()`.
- A value shown while it is being picked goes back to the one it had when the picker
  opened. `ColorWheelPopup` shows the opened colour again and calls the leave callback
  of `WheelCallbacks`, which each window must give.
- The hint says `cancel` where Escape drops a value being picked, else `back` or
  `close` ("Hint words").

Enforced by the design guard rule `escape-back` (`qac lint`).

Incident (2026-12): Escape saved the colour under the wheel, closed Remove App with the
search still typed, and left settings empty after a search because the filter stayed on.

### Sizes and ages read one way

A size, an age and a time span read the same in every window. All of them come from
`qol_config::text`, which `qol_gpui` exports too.

- A size is `format_bytes(bytes)`: `612 B`, `4.2 KB`, `200 KB`, `1.5 MB`. Units step by
  1000.
- An age in a narrow column is `format_age(seconds)`: `now` under a minute, then
  `5 min`, `2 h`, `3 days`, `2 months`, `1 year`.
- An age in a sentence or a value is `format_ago(seconds)`: `just now`, `5 min ago`. At
  the start of a value it goes through `capitalised`.
- A time span, such as time left, is `format_duration(seconds)`: `45 s`, `9 min`,
  `4 h 12 min`.
- A number typed into a sentence takes the same form: `every 10 min`, `3 h after each
  startup`.
- An exact date, a clock time and the length of a video (`3:05`) are none of these and
  keep their form.

Enforced by the design guard rule `plain-units` (`qac lint`).

Incident (2026-12): five minutes read `5 min`, `5m` and `5 minutes` in three windows, and
a 200 KB item read `195 KB` in Clipboard and `200 kB` in Update Manager.

### A search that finds nothing says so

A list that a typed word empties is never blank. It says `Nothing matches “word”`, centred
where the rows were.

- One owner: `kit.nothing_matches(typed)` in `libs/gpui/src/kit.rs`. A window gives it
  the typed text and adds nothing: the hint bar already says what Escape does.
- A list that is empty before anything is typed says what is missing (see `An empty list
  says "No" plus what is missing`).
- It shows only once the search has an answer. While a list still loads, it stays as it is.
- A word too long for the list ends in an ellipsis.

Enforced by the design guard rule `no-match` (`qac lint`).

Incident (2026-12): settings, Explorer and the launcher went blank when a search found
nothing, and Remove App and the device list each said it in other words.

### An empty list says "No" plus what is missing

A list, page or picker with nothing in it says "No" plus what is missing: "No backups",
"No sessions running". It never says "yet", "Nothing here" or "This folder is empty", and the
line has no full stop.

- One owner: `no(what)` in `libs/runtime/src/absent.rs`. `what` is a plural noun, with a
  word on its state when that helps: `no("open windows")`.
- A whole list goes through `kit.empty(no("moves"), detail)`, which takes nothing else, so
  typed text does not compile. A row in a page takes `no(..)` as its label.
- How to fill the list goes on the second line: "Link one from the nearby list".
- A count of an editable list goes through `count_label(count, noun)` in
  `settings_panel/entry_form.rs`, with the noun the field's own `item_label`: `No folders`,
  `1 folder`, `3 folders`. Only an empty text box still shows `Empty`.
- A plugin's `empty_message` holds both in one text: `No presets saved`, or
  `No lights paired. Find lights to pair one.`
- A list that failed to load is a failure: `kit.could_not(&failure)` or
  `settings_failure(text, kit)`.

Enforced by the design guard rule `empty-list` and the contract lint rule `emptyList`
(`qac lint`).

Incident (2026-12): Explorer said "This folder is empty", its moves page "No moves yet",
Bluetooth "Nothing here yet" and a settings card "Nothing to choose from". Editable lists in
settings said "Empty", "none" or "0 items".

### A failure says "Could not"

Every failure a person reads is "Could not" plus what failed, then one sentence on why or
what to do: "Could not save the hotkey. Try again." It never shows the program's raw error
text.

- One owner: `could_not(what)` in `libs/runtime/src/could_not.rs`. `what` is a verb and its
  object: "open the folder", "restart Discord".
- `.caused_by(&error)` sends the raw error to the log and keeps "Try again."; `.logged(error)`
  does the same for an error that is only text.
- `.because("It no longer exists")` gives a reason written for people.
- Code below the window that knows such a reason returns `Refusal::new("..")` as its error,
  and `.caused_by` shows that text instead of "Try again."
- A window puts `.title()` and `.detail()` in a notice, a pop-up goes through
  `send_failure(&failure)`, and a one-line place takes the whole text with `.into()`.
- The command line, the doctor and the log keep the raw error.
- A key press that fails says so. The tray answers for every plugin: `action_executor::press`
  shows "Could not run "Mute"" with the reason when an action is refused, its plugin is not
  running or its program ends with an error. An answer that already starts with "Could not"
  is shown as it stands. Work a plugin finishes after it answered tells its own failure
  through `send_failure`. A new pop-up replaces the last one about the same thing, so a held
  key never fills the screen.

Enforced by the design guard rules `could-not` and `press-fails` (`qac lint`).

Incident (2026-12): Explorer said "Could not open settings", Updates "Couldn't check for
updates" and Plugins "Install failed", and several windows showed the raw error.

### Hover lights the words

Pointing at something that takes a click lights its words and icons, in every
window. No box appears behind them, and no fill, border or shadow changes. There
are no exceptions by kind: a list row, a settings row, a button, a chip, a card, a
crumb, a key hint and a link all answer the same way.

- One owner: `kit.lit(element)` in `libs/gpui/src/kit.rs`. `kit.pointable(element)`
  is the same light plus the hand, and `kit.highlight`, `kit.menu_row`,
  `kit.hint_press` and every kit button go through it. An element says that it can
  be pointed at and never says what happens then.
- The colours come from `Grounds::word_tones` in `libs/theme/src/blends.rs`: `soft`
  and `faint` of every ground light to `ink`, a coloured word moves half way to
  `ink`, and the words on a filled button go from `on_mark_soft` or `solid_soft` to
  their full colour. A new word colour is added there, or it will not light.
- It works on everything inside the element, however deep, because the patched gpui
  swaps the colours at paint (`Styled::relight`, `vendor/gpui/MODIFICATIONS.md`).
  Never draw a second, lit copy of a word. A drawing of your own asks
  `window.relit(color)` for its colour, as `qol_gpui::icon` does.
- Words that already rest in `ink` have nothing to light. A part whose only words
  are `ink` rests them in `soft`; a row with a name in `ink` lights what stands
  beside the name.
- It covers exactly the area the click covers. A click on a whole block lights the
  whole block, never only its header.
- Two clicks that do different things light up apart: a button inside a row lights
  only while the pointer is on the button.
- What does nothing on a click stays as it is, such as a launcher card that is not a
  result, the last crumb, a confirmation's backdrop, the dimmed rail behind a page
  card and the room around an open pile of toasts.
- Two things move with a settings row under the pointer and are not boxes: the open
  arrow steps and the chosen picture wakes (see "Choice values").

Enforced by the design guard rules `hover` and `click-lift` (`qac lint`), and by
`every_hover_lights_words_through_the_kit` in the monorepo.

The user set it on 2026-12-27. First about the path in Explorer: "Why not light up
the text instead of the entire container?" Then, when only bare words followed and
the settings list still drew a box: "what does the rule say? u suck at generalizing
thematic global qol ui rules". A rule about looks holds for every window from the
start; it never begins as a special case.

Incident (2026-12): 20 of 97 clickable parts never answered the pointer, among
them the launcher's result cards, the crumbs, the settings rail and the picture tiles.

Every colour has a name in `libs/theme/src`: a palette token, a ground role, a
wash, a shade of `depth.rs`, a hue of `hues.rs` (tile tones, fact and file
colours) or a mix of `blends.rs` (`Ground::spoken`, `mark_text`, `mark_key`,
`mark_toward_ink`, `Grounds::selected_text`, `SystemPalette::lit_card`,
`tinted_panel`). A window that needs a colour or a mix that has no name adds the
name there first.

The design guard (`qac lint`) holds four of these for every window, over the
whole file: `hidden-colour`, `text-field`, `kit-part` and `space-name`
("Enforcement: design guard" in `qol-arch-code`).

Two components that look alike are one component with a modifier. A second copy of
a recipe is the drift that produced every visual inconsistency this system was
built to end.

## Settings surfaces: one register, two hosts

The plugin contract panel and the qol core tools (`__core-shortcuts`,
`__core-hotkeys`, hosted as `CustomPanelView`) draw from the same register. A
component that exists for only one of them is a defect. This is the code truth for
that register; the table above is the general one.

A core tool reaches the panel chrome through `CustomSettingsBreadcrumbs`.
`settings_breadcrumbs` adds its words to the trail, and `settings_hints` returns
`CustomHints { left, right }`, where the panel adds `esc back` when
`right` is empty. The hint bar only lists keys: a tool that asks pushes a
`SettingsQuestion` card (see "Asking on a card"). The panel calls `settings_page_shown` every time it shows the
tool's page, so a tool that keeps a snapshot reloads it there instead of waiting
for its next poll. While a core tool reports a crumb its own deck is deeper than
its list, so the panel draws no accent edge on the tool's card and the tool's
`deck::render` draws every edge and mark. Both hosts build choose cards from the
same `tile_arts`, `choose_step` and `choose_hints`.

| Component | Symbol | Geometry |
|---|---|---|
| Page body | `components::settings_page()` | `flex_1 min_h_0 flex flex_col`, px `SPACE_PAD`, pb `SPACE_PAD`, gap `SPACE_TIGHT` |
| Group header | `SettingsGroupHeader` | `kit.heading_title(Heading, …, current)` with its activity spinner, pt `SPACE_PAD`, pb `SPACE_SNUG`, closed by the masthead rule |
| Rail masthead | `components::rail_caption` | h `HEIGHT_BAND`, px `SPACE_CELL`, `kit.heading_title(Masthead, …, focused)` |
| Crumb trail | `qol_gpui::crumb_trail::CrumbTrail` in `kit.crumb_row()` | see "The masthead, the colophon and the trail", point 5 |
| Setting row | `SettingsRow::setting` | h `HEIGHT_SETTING_ROW`, px `SPACE_INSET`, py `SPACE_TIGHT`, gap `SPACE_CELL`; `.separated(true)` draws the top hairline; `.opens(true)` ends it in the open part (see "Rows that open"); every row takes `.on_click(..)`, or `.readout()` when the keyboard cannot select it either |
| Open part | `SettingsRow::opens(true)`, `settings_block_header(.., opens, ..)` | the 8 x 14 arrow drawn by `pictures::chevron`, last in the row, `SPACE_CELL` after the value; only these two draw it |
| Launch part | `SettingsRow::launches(Some(Launch::file(name, app)))`, `Launch::link()` | last in the row, h `HEIGHT_INLINE`, gap `SPACE_INSET`, no well of its own: the file tag (its extension upper-cased, `Key` style, on a `KEY_CHIP_HEIGHT` chip, px `SPACE_SNUG`, rounded `RADIUS_TIGHT`, on the row ground's `well`) and the open part, the same 8 x 14 arrow `SettingsRow::opens` draws; only `SettingsRow::launches` draws it, and `settings_launch_description` draws a file row's description (see "Rows that launch") |
| Rule / add row | `SettingsRow::rule` / `::add` | h `HEIGHT_RULE_ROW`, same insets, rounded `RADIUS_CONTROL` |
| Carried row | `SettingsRow::lifted(lift)` over `settings_row_shade(lift, kit)` | a reorder card's picked-up entry: as `lift` runs from 0 to 1 the row rises `SPACE_INSET`, moves right by `SPACE_CELL` and takes the float shadow, over a shade on the pane well ground that fills the slot it will land in |
| Label group | `components::settings_label_group(label, Option<description>, row, kit)` | `flex_1 min_w_0 flex flex_col`, gap `SPACE_STACK`; `settings_label` + optional `settings_description` |
| Value group | `settings_value_group()` | gap `SPACE_INSET` |
| Toggle | `SettingsToggle` | 40 x 24 track (`HEIGHT_INLINE - 4`), knob inset `SPACE_STACK` |
| Choice value | `settings_tag` plus `SettingsWell` holding a `ChoiceArt` (`components/choice_value.rs`) | every select row, single or multi, and the display mode row: the value as a tag and the chosen picture in a `WELL_WIDTH` x `WELL_HEIGHT` well, drawn by `pictures::fitted_image`, or by `pictures::stacked_image` for two chosen pictures; no fill, border or chip. Its arrow is the row's open part (see "Choice values") |
| Text field | `SettingsTextField`, and `SettingsTextField::live(field, row, kit, on_press)` for the field being typed into | h `HEIGHT_CONTROL`, px `SPACE_CELL`, rounded `RADIUS_CONTROL`, min `TEXT_FIELD_MIN_WIDTH` 220, max `FIELD_MAX_WIDTH` 320; the live field is focused, grows with its text between the two widths and draws its caret, and every key reaches it through `text_edit::apply_edit_key`, which answers `EditKey::Changed`, `Handled` or `Ignored` |
| Key combination | `SettingsKeyCombination` | h `HEIGHT_INLINE`, px `SPACE_INSET`, rounded `RADIUS_CONTROL` |
| Modifier chip | `SettingsModifierChip` | `kit.chip(Chip::KeyText)` on its row ground: on is a `well` fill with `ink` text, off has no fill and `faint` text; the border is `ink` at the cursor, `soft` when on, else `edge` |
| Mono label | `components::settings_mono_label(text, row, kit)` | `flex_1 min_w_0`, truncated, the Code style, `soft` on the pane and `ink` on the band |
| Feedback bar | `SettingsFeedback` | `kit.notice(Attention or Invalid, message)` |
| Failure | `components::settings_failure(text, kit)` | an Invalid notice in place of the body |
| Count chip | `kit.chip(Chip::Count(n, label), row ground)` | the kit Chip |
| Key chip | `kit.chip(Chip::Key(key), ground)` | the kit Chip |
| Hint bar | `Kit::hint_bar()` | h `HEIGHT_HINT_BAR`, px `SPACE_PAD`, gap `SPACE_GUTTER`, border_t hairline, bg `washes.fill_hover`, the Hint style |
| Hint | `Kit::hint(key, word)`, called by the keymap's legend | gap `SPACE_SNUG`: key chip + label |
| Cards, band bar, filter field | `components::settings_card`, `floating_card`, `settings_band_bar`, `SettingsFilterField`, `settings_filter_overlay`, `rail_scrim_layer`, `rail_item_label`, `settings_swatch`, `settings_accent_dot`, `settings_error_line`, `settings_arrow` | recipes, so the views compose and never style |
| Slider | `number_slider::CompactSlider::render(CompactField::new(id, at, number), slider, change, cx)` | the one slider: a number field with a bolt thumb that drags, types and steps; it owns its drag, typed entry and key glow and reports only `SliderChange::Preview` and `Commit`; `CompactField::typing(false)` turns typing off for named stops. Inside qol-gpui the settings panel's row slider and a list item's slider draw the same `NumberSlider::compact` parts (`view/card_slider.rs`). Design guard rule `slider` |
| Buttons | `Kit::button_ghost` | px `SPACE_CELL`, py `SPACE_SNUG` |
| Device list | `SettingsDeviceEntry` with `DeviceLight`, `settings_device_kind`, `DEVICE_LIST_WIDTH` | a column `DEVICE_LIST_WIDTH` wide on the rail ground beside the page body, py `SPACE_INSET`, inner corners `RADIUS_CARD - LINE` while the plugin rail is open; a kind is the Label style in rail `faint`, h `DEVICE_KIND_HEIGHT`, pb `SPACE_TIGHT`; an entry is h `HEIGHT_RULE_ROW`, px `SPACE_PAD`, gap `SPACE_CELL`: a `pictures::fitted_image`, ListName over a Detail status in `soft` led by a status dot (`success` when live, `faint` when away, none when fixed); every entry is a `settings_rail_item`, and the chosen one is the band while the list has focus and `band_rest_fill` once the body has it; an away entry rests at `OPACITY_REST` |
| Row ground | `components::RowGround` | pane at rest, band when the row is selected with the body focused, never changed by the pointer |
| Settings tile | `components::SettingsTile` with `TileArt`, `tile_layout`, `settings_tile_rows` and `TILE_HEIGHT` | `TILE_HEIGHT`, px `SPACE_SNUG`, gap `layout.gap`, rounded `RADIUS_CARD`; art size, gap and name style per row count from `tile_layout`, grid gap from `tile_grid_gap`; tick at top `SPACE_CELL`, right `SPACE_INSET`; `settings_tile_rows` pads the first row by `SPACE_INSET`; `tile_arts` gives each option its own picture (see "Everything you pick has its own picture"); `choose_step` moves the highlight and stops at every edge; `choose_hints` is `↵ choose` with `←→ move`, or `←→↑↓ move` once the tiles wrap |
| Hint bar | `components::SettingsHintBar` with `SettingsHint` and `HintTone` | `kit().hint_bar()` with the left hints, a spacer and the right hints, and nothing else: it never carries a question; `hint_tone_color` gives `success` for `Save` and `danger` for `Discard`, each key chip edged in its hue at `Alpha::Veil`; `SettingsHint::busy(label)` draws `settings_action_spinner` at 12 px where the keycap would be, then its label; each key chip is a button that sends its key through `Kit::hint_press` |
| Question card | `components::SettingsQuestion` with `SettingsAnswer` and `QuestionKey` | a card one level deeper: `SettingsGroupHeader` with the question's title and colophon, then one `SettingsRow::setting` per answer, a label group over its detail and its verb as a tag at the row end; a `Save` answer's label is `success`, a `Discard` answer's `danger` and its row `destroys`; the running answer swaps its detail for its busy detail and its tag for `settings_action_spinner` at 12 px, and no other row takes a click; `hints()` gives `↵ <verb>`, `↑↓ move` and `esc back`, or the busy hint alone |
| Tile spinner | `components::settings_tile_spinner` | 44 px (`TILE_SPINNER_SIZE`) in `grounds.pane.faint` |
| Tick | `pictures::tick` | the locked 16 x 12 markup: a 6 x 11 box with 2 px right and bottom borders turned 45 degrees about its centre; drawn in a tile in `grounds.pane.mark` at rest and `grounds.band.ink` when highlighted |
| Deck | `deck::render` with `DeckFrame`, `deck::resting`, `deck::edge_alpha` and `deck::rail_opacity` | the front card's rest, each sliver's place and edge, and the rail's dimming are `deck::resting`, `deck::edge_alpha` and `deck::rail_opacity` (`libs/gpui/src/deck.rs`, held by its tests); the sliver mark is `HEIGHT_INLINE` tall, centred on the row that opened the next card; `DeckFrame.on_sliver` takes a click on sliver `i`, and every card, sliver and drawer calls `.occlude()` |

Rules for settings scope, of which R1 and R2 hold in every window:

- **R1** No gpui rem spacing helper (`gap_N`, `p_N`, `px_N`, `py_N`, `pt_N`, `pb_N`,
  `pl_N`, `pr_N`, `m_N`, `mx_N`, `my_N`, `mt_N`, `mb_N`, `ml_N`, `mr_N`, including
  the `p5` halves). Every spacing is `px(SPACE_*)`.
- **R2** No local spacing constant (a `const` whose name contains PAD, GAP, INSET,
  GUTTER, MARGIN or AIR and holds a number). Reference `SPACE_*` directly. Widths and
  sizes (`TOGGLE_TRACK_WIDTH`, `TEXT_FIELD_MIN_WIDTH`, `PANEL_*_WIDTH`,
  `CRUMB_MAX_WIDTH`, `RAIL_CARD_OVERLAP`) are geometry, not spacing, and stay.
- **R3** One recipe per component. Recipes live in `settings_panel/components/`
  (settings-only) or `kit.rs` (shared by every surface). Other settings-scope files
  compose recipes; they do not call `text_size`, `text_color`, `font_weight`,
  `font_family`, `bg`, `border`, `border_color`, `rounded`, `shadow` on their own.
- **R4** Colour in settings scope comes from the grounds (`kit.grounds.*`),
  `kit.washes.*`, a Kit recipe or a semantic hue (`kit.palette.success`, `info`,
  `warning`, `warning_ink`, `danger`, `danger_ink`, `accent_ink`). Any other
  `kit.palette.<field>` stays inside `kit.rs` and `components/`.
- **R5** Core tools and plugin panels render through the same components. A
  component that exists for only one of them is a defect.
- **R6** Focus has one owner. `SettingsPanelView` decides where keyboard focus
  lives from its own state: the rail while the source menu is open, the contract
  body while a plugin page is open, the custom body while a core tool is open.
  `focus_target()` resolves that decision to one `FocusHandle`;
  `Focusable::focus_handle` returns it, so the surface and the host focus it on
  open, replace and reveal without knowing which body is up; and
  `reconcile_focus` (called from every transition and from render) moves gpui
  focus onto that target whenever focus sits inside the panel but not on it.
  Nothing else in settings scope calls `window.focus`. A custom body publishes
  its `FocusHandle` on `CustomPanelView` and paints its selection from
  `is_focused`, which is the reconciled truth of the same decision.
  Incident: a core tool reopened from the launcher lost its selection to a
  second focus path.
- **R7** One progress cue. `qol_gpui::Busy` (eight drawn dots turning in
  `MOTION_LOOP`, shown only once `WAIT_BEFORE_BUSY` has passed) is the only
  motion for work that has not finished, with or without a caption. Text never pretends to be motion: a running phrase
  never ends in an ellipsis. In settings scope spinners are built only through
  `components::settings_query_spinner` (waiting on a plugin query),
  `components::settings_action_spinner` (an action the user started) and
  `components::settings_busy_message` (a whole body loading, same frame as
  `settings_failure`). A value cell waiting on a query
  shows the spinner alone, status rows included. A status value that is null
  shows an en dash, not loading. A toast for an operation still running is
  marked `Toast::live()` and sits on the menu ground. An answer that starts
  work spins on its own row of the question card, and the hint bar shows its
  busy hint, such as `SettingsHint::busy("saving")`. Incident: the PointZerver
  pairing code row spelled loading in text forever while every other row spun.

- **R8** Every heading in a settings surface is the masthead, and its colophon
  says what that group is for. See "The masthead, the colophon and the trail"
  below; it is locked copy and geometry, not a starting point.

### The masthead, the colophon and the trail

Locked 2026-09-12 after a run of canvas rounds. Do not redesign any line of this
without the user asking for it by name.

1. **One masthead, three sizes.** The rail section head, the page heading and
   every group head are the same component: a lowercase name in the display
   face (`qol_theme::font_display()`, Saira SemiCondensed SemiBold) over a
   colophon in accent ink. The rail sits in the Masthead style, a group in the
   Heading style. Nothing else may draw a heading.
2. **The colophon says what the thing is for.** Never a count, never "N
   settings", never "N fields". A count in a colophon has been rejected by the
   user more than once: it is a defect, not a fallback. Page and group
   colophons are lowercase (the component lowercases them) and come from the
   contract's `[section.*] description`, so a qol-owned contract section
   without a description is the bug. Fix the contract, never the renderer.
   The rail masthead is the one exception and carries identity instead of
   purpose: the core version, the installed plugin count.

   Every card also carries a colophon from contract copy, lowercase like the
   others. A select, list, live card or display layout card uses the field's
   `card_description`. The add card uses "a new {item_label}.", an entry card
   "a {item_label}." (`an` before a vowel), and a nested string list uses the
   `lists` `card_description` with `{entry}` replaced by the entry's crumb. At
   most `CARD_DESCRIPTION_MAX` characters (`libs/config/src/contract/`).
3. **The cursor is what amber marks.** `SettingsGroupHeader` is quiet by
   default, name and colophon both in the pane's `faint`, and a caller earns the ink
   name and the accent colophon by declaring the cursor with `.current(true)`:
   the body holds focus and this group holds the selection. Both halves are
   required, so no page accents a head from the keyboard while the cursor is in
   the rail, and a core tool page passes its own `body_focused`. One amber place
   per page, and a head that forgets to ask reads as quiet instead of as the
   cursor.
   The mouse is a cursor too. While it is used, the section under it is the lit
   one, whatever `.current(..)` says and even while the rail holds focus, and
   every other head goes quiet; the band stays on the selected row. A key press,
   or a mouse outside every section, gives the light back to the section of the
   selected row. The empty space under the last row counts as the last section.
   The rail's `core` and `plugins` captions are sections too: the mouse lights
   the one it is in, also beside a page a click opened, while the entries of the
   group without the selection stay dimmed. A rail covered by a page never lights.
   `settings_panel/section_pointer.rs` owns this for the rail and every settings
   page, so a page never asks where the mouse is. The user asked for it on
   2026-12-26, and for the rail on 2026-12-31.
   The masthead name carries `line_height(relative(1.15))`, which is what
   keeps a descender ("plugins") off the clip edge. The
   rail obeys the same law: while the cursor is in the body the rail carries
   no accent at all, so its colophons drop to `text_muted` and the selected
   item's fill drops from the band to `qol_theme::band_rest_fill`
   (`settings_rail_item`). The rail
   section the selection is not in also drops to `RAIL_SECTION_OPACITY`
   (`OPACITY_REST`), which is what makes the live section read as the live one.
4. **A masthead closes with a hairline, and nothing else in the body has
   one.** Every masthead ends in `components::masthead_rule`, a 1px
   `washes.hairline`: the full width of a group head `SPACE_SNUG` under its
   colophon, and absolute along the bottom edge of the rail caption band so
   `HEIGHT_BAND` still holds its text. Nothing else: rows are not
   underlined, no group is boxed, separation everywhere else is whitespace.
   The crumb band keeps its bottom hairline, which is window chrome, not a
   body rule. Row hairlines were tried and rejected by the user; do not
   bring them back. The masthead rule was asked for by name.

5. **The trail is lowercase names with slashes.** `qol_gpui::crumb_trail::CrumbTrail`
   in the Heading style: earlier crumbs in the pane's `faint` and truncated at
   `CRUMB_MAX_WIDTH`, the last crumb in `ink`, separators `/` at
   `SPACE_TIGHT` padding in `faint` at `Alpha::Veil`. A crumb takes a click, and
   lights, only when it leads somewhere, so never the last one; its word
   lights to the pane's `ink` and never changes the layout. A trail too wide for its
   band folds the crumbs after the first into one mark. The band holding it is
   `HEIGHT_SETTING_ROW` tall, not `HEIGHT_BAND`, and it carries the trail and
   nothing else: no count chip, no subtitle, no rule under it.
6. **No card carries a coloured edge** (law 6). The front card is lifted by its
   shadow alone and the band marks the row. Behind it, each sliver has a grey
   edge that fades steeply with depth (`deck::edge_alpha`), and every sliver
   keeps a `HEIGHT_INLINE` grey mark at `0.9` of its edge alpha, centred on the
   row that opened the next card.
7. **The page card slides over the rail.** Opening a source from the keyboard
   slides the card left by `RAIL_CARD_OVERLAP` while the rail dims under
   `kit::rail_scrim`. A mouse click on a rail item, or on the card while the rail
   holds keys, keeps the rail in view: no slide, no dim, no scrim, until the rail
   takes keys again.
   At depth `d` the rail opacity is `deck::rail_opacity(d)`: half at depth 1,
   and every deeper card takes about a third off it.
   Dim plus scrim is the cue; do not add a fake blur. Recheck backdrop-blur
   support in the workspace-selected GPUI source before replacing this treatment
   with native blur.
8. **One push, one pop, every depth.** `deck::slide` drives the card motion
   whether the rail is open or closed, at depth 0 and at any depth inside a
   deck. Lists, entries, Add, nested string lists and selects each open a card
   with that slide, and the trail gains one word per card. Cards stack at any
   depth, and clicking a sliver goes back to that level. A card that appears
   without that slide is a wiring bug. A transition animates only while it is
   in flight (`transition_in_flight` against its tracker): once it has run,
   every render draws the settled state, so a card that comes back when a page
   above it closes never replays its slide. Closing is a
   drawer: the page being closed stays mounted and slides off to the right
   through `deck::drawer` while the page underneath is rendered at the same
   time (`render_level` picks which level the body builds from), and the stack
   pops when the slide ends or on the next key.

Settings scope is `libs/gpui/src/settings_panel/**`,
`libs/gpui/src/gamepad/**`, `libs/gpui/src/kit.rs`,
`hint_bar.rs`, `deck.rs`, and `apps/tray/src/settings_surface/**`.

The guard tests live in `libs/theme/tests/theme.rs`: a window that picks its own size, weight, key name, symbol, corner,
colour, shadow, alpha, time or chip does not build.

- Ladders: `gpui_surfaces_do_not_use_rem_spacing_helpers`,
  `gpui_spacing_literals_stay_on_the_space_ladder`,
  `settings_surfaces_declare_no_local_spacing_constants`,
  `the_depth_ladders_hold_their_approved_values`,
  `text_styles_hold_their_approved_values`,
  `stays_and_waits_hold_their_approved_values`.
- Composition: `settings_surfaces_compose_shared_components`,
  `settings_surfaces_take_colour_from_the_settings_palette`,
  `every_chip_badge_and_pill_is_the_kit_chip`,
  `every_heading_notice_and_empty_list_is_a_kit_part`,
  `every_window_frame_is_kit_window`, `every_hover_lights_words_through_the_kit`.
- Text, keys, symbols: `every_text_takes_a_text_style`, `every_hint_takes_a_key`,
  `every_character_a_window_draws_is_in_the_shipped_fonts`.
- Windows and state: `every_window_is_square`, `no_surface_draws_a_coloured_side_line`,
  `every_window_says_whether_it_goes_quiet`,
  `a_quiet_window_greys_only_the_accent_and_the_running_green`,
  `every_scrolling_list_says_when_there_is_more`.
- Depth and motion: `every_shadow_alpha_opacity_and_line_comes_from_the_theme`,
  `every_animation_takes_a_theme_motion`.
- Focus and progress: `settings_surfaces_have_one_focus_owner`,
  `gpui_surfaces_draw_progress_with_the_spinner`,
  `settings_surfaces_build_spinners_through_components`.

## Behaviour that carries visual weight

- **Enter** edits one value in place; several values open an editor. The hint bar
  names it.
- **Escape** closes the innermost thing, never discards silently.
- **A click outside a menu** closes it, and the click still lands where it was aimed. In a
  settings panel a click on the body also takes the cursor from the rail, so the next
  Escape closes the innermost thing there, never the window.
- **A card blocks the mouse.** A gpui hitbox under a painted element still takes
  clicks, so every card, sliver and drawer calls `.occlude()`. Without it a
  sliver click also switched plugins through the rail item beneath.
- **A rail click from a card** asks first when the top form changed, and
  otherwise lands on the chosen source's page with no cards open.
- **Arrow keys** move the amber bar. The bar is the cursor and it never lives in two
  lists at once.
- **Clickable** shows at rest as a border, a fill, a row of a list, a crumb, a key hint
  or a link, and lights its words under the pointer (see "Hover lights the words").
- **Destructive** is red text on a red hairline, never a red fill, and always
  confirmed.
- **Primary** is `--accsolid` on `--onsolid`, one per window. Ink, not amber.
- **Elevation** is `--float`, and only something that actually floats casts it.
  In code that is `kit.floating(..)` or `kit.lifted(..)`, drawn from `SHADOW_FLOAT`. It was
  heavier and the user called the glow excessive; keep it a hint of lift.
- **A control never sizes itself to its content.** A menu chip, its menu and a
  text field sit between a default width and a maximum and truncate what does
  not fit. A choice value keeps its picture and arrow at fixed sizes. A long
  value can never squeeze the label that names it.
- **The panel re-reads the theme every frame.** `Render` takes both the palette
  and the `Kit` fresh, so changing the accent repaints the open surface at
  once. A cached `Kit` is how half a panel kept the old accent.
- **Separation** is a `--sep` hairline, suppressed beside any washed row so it never
  cuts a state in half.
- **Errors** never show a raw error string. No errno, no status code, no stack. They read
  "Could not" plus what failed (see `A failure says "Could not"`).
- **A group arrives with its head.** Scrolling to the first row of a group
  reveals that group's masthead too: `SelectionScroll::follow` takes the head
  as a lead item and scrolls up to it unless the row would leave the viewport.
  A page that stops scrolling with a head half cut off is a bug.
- **Live values** show the moment a query answers, a row never waits for the next
  poll tick, and the spinner appears only when the answer is late.
- **Busy** is the spinner, alone in a value cell and beside a caption everywhere
  else. Text never animates.

## Asking on a card

Picked over a one-line question in the hint bar, which was too easy to miss. A settings surface asks a question only as a `SettingsQuestion`
card pushed one level deeper with the usual slide: the trail gains the
question's title, the answers are rows, and the hint bar keeps listing keys.
qac's `footer-question` rule fails a question written into `CustomHints` or
`SettingsHintBar`, anywhere in the repo.

- `↵` answers the row under the cursor, `↑↓` moves, `esc` goes back to the card
  it was asked from with nothing done. A click on an answer row answers it.
- An answer that starts work, such as saving or restarting, spins on its own
  row while the other rows go quiet, and keys are held until it ends.
- The card closes with the card under it when the answer finishes that card,
  and alone when the answer goes back to it.

## Leaving a changed card

Locked 2026-09-13. There is no Save row, no autosave and no inline draft: a card
holds its changes while it is open, and leaving it is what decides them.

Esc on a changed form card pushes `SettingsQuestion::save_changes`: trail
"save changes", rows Save and Discard, the cursor on Save. `↵` saves and closes
both cards, `↓ ↵` discards, and `esc` goes back to editing. A required empty
field blocks the save with `SettingsQuestion::blocked`: trail "<field> is
empty", rows "Fill in the <field>", which goes back to that field, and Discard.

The contract panel's form cards and the Shortcuts and Hotkeys editors ask the
same way. The editors' crumb is fixed when the card opens, `secondary+↵` saves
at once or asks the blocked question, and while the save runs the Save row
spins. A failed save keeps the card and its question.

The Updates page asks the same way when a pull request build carries qol-tray:
↵ on a build keeps the picker open while that row spins, then the "restart
qol-tray" card offers Restart on the build, which restarts qol-tray, and Keep
the installed version, with the cursor on Keep.

## Picture choices

Locked on the pictures page. Every select opens a card of picture tiles, and
the markup is identical to the locked `pics.mjs` output. The core tools'
selects open the same card at depth 2 of the tools deck.

- The tile is 116 px tall with radius 9: an inset `hairline_strong` ring at
  rest, the band fill when highlighted with no ring.
- The art box and name style per row count come from `tile_layout`.
- The name is in `soft`, or `ink` when highlighted, clamped to two lines. The detail after " · " is 11.5 px in
  `faint`, or the band's `soft` when highlighted, truncated.
- The tick sits top right at 12 px, in the accent at rest and `ink` on the
  band.
- The waiting tile has a hairline ring, a 44 px spinner in the art box and the
  name in `faint`.
- Up to 6 options show 3 tiles per row, up to 8 show 4, and more show 5. Two
  rows are visible, then the card scrolls, and arrows move.
- The layout snaps to the ladder (`tile_layout`, `tile_grid_gap`), and the
  name and detail lines have no gap.

The band marks the highlight, and the tick marks the saved value. The tick is
left out while adding, for a field the saved entry did not have, and for a
hotkey action once its plugin changed. Every option has its own picture (see
the next section). Pictures are
drawn in ink by `qol_gpui::pictures` from the spec grammar in
`docs/plugin-contract.md`. A picture never shows a key the user binds, and a
system default is the picture of that kind of device. The Bone desktop picture draws
with the shipped light palette, whose edge and soft differ from the canvas
literal.

The pixel reference is the design lock snapshot at
`~/.claude/projects/-media-kmrh47-WD-SN850X-Git-qol-monorepo/design-locks/settings-choice-pictures-v14/`
(`nownext/pics.mjs` sha256
`3825c20e98c7b8639b242ac84a957efd3914a481e8edf55229718ae73d0a04e1`,
`nownext/choices.mjs` sha256
`341b3b614b116ff0b8c95ec4469546a4be67fa64fa4c97b84822a9ad6e1bd345`), and the
goldens in `libs/gpui/tests/fixtures/pictures` hold it in the repo.

### Everything you pick has its own picture

A tile, a found thing and a plugin each show a picture of what they are, never letters. Two
things of one kind show the same picture, and their names tell them apart. This holds for the hotkey picker, every choice in a
plugin's settings and every list a search fills.

- One owner: `tile_arts(names, pictures)` in `settings_panel/components/tile.rs`. It takes
  each option's picture as it is. Only a choice from a plugin outside qol that brings no
  picture gets letters.
- An action a key can run names its `picture` in `plugin.toml`, and a fixed choice its picture
  in `option_pictures`.
- A choice found by a query brings its own picture when the plugin knows what the thing is (a
  Bluetooth mouse shows a mouse). The field's `lookup_picture` is for all the others.
- A plugin is shown by its own mark, `mark:<name>`, the one its settings entry has.
- Pictures are drawn in `libs/gpui/src/pictures/`: a thing first and what happens to it
  second, from the shared parts in `parts.rs`. `PICTURE_NAMES` and `PICTURE_FAMILIES` in
  `libs/config/src/contract/pictures.rs` list them. A test holds that no two draw the same.
- A device is drawn as what it is, read from what the system says about it, never guessed
  from its name.
- Every picture is drawn on one shared sheet: the same thing has the same size and place in
  each, and a part that is added (a headset's microphone) never moves the rest.
- A row that only names a thing, such as a profile, shows no picture.

Enforced by the design guard rule `tile-letters` and the contract lint rules `ownPicture` and
`lookupPicture` (`qac lint`).

Incident (2026-12): most actions in the hotkey picker, every plugin in it and many
choices in settings showed one to three letters, such as `BM` and `DM` for brighter and dimmer.

### Rows that open

A row whose ↵ goes one level deeper (a page, a card, a picture card, an
editor or a device) ends in the open part, the 8 x 14 arrow, every time. The
row owns it, not its value: the row says `SettingsRow::opens(true)` and the kit
draws the arrow as its last part, after any value, chip or control, so a row's
parts read left to right and the arrow is always the step in. A block row (a
list or entry array drawn as a card) gets it from
`settings_block_header(.., opens, ..)`. Nothing else draws the arrow:
`SettingsChevron` is private to `settings_panel/components/`.

- The arrow and the ↵ verb come from one fact. A row model that names ↵
  `open` sets the row's `opens` in the same builder (`Row::opens()` on the
  core tool pages), the contract panel reads both from `row_opens(control)`,
  and a pages row opens when `enter_verb` is `open`. A row whose verb is a
  chip word (`review`, `backups`) but whose action goes deeper opens too: the
  Profiles row model sets `opens` from `Action::opens_a_level`, and opening
  actions are named `Open…` so the guard sees them.
- An entry row does not open while its card is reordering.
- An add row reads ↵ `add` and draws no arrow; it starts something rather than
  going into it.
- A row that opens something outside qol (a file in its default app, a web
  page) ends in the launch part, which draws the same arrow after the file
  tag (see "Rows that launch"). Its action is named `Launch…` or `Visit…`,
  never `Open…`, because the guard reads `Open…` as going deeper (the
  Profiles backup files are `LaunchBackup`, the GitHub sign-in row is
  `VisitGitHub`).
- At rest the arrow is `faint` at `CHOICE_CHEVRON_REST_OPACITY` on the pane
  and wakes to full on hover, stepping `CHOICE_CHEVRON_HOVER_STEP` right; on
  the band it is band `faint`.
- Enforced by the design guard rule `opening` (`qac lint`): a settings file
  that names ↵ `open` must give the row it opens `.opens(..)`, in the file
  itself when it builds `SettingsRow`s, else in a file beside it; and nothing
  outside the components calls `pictures::chevron`.

Incident (2026-11-02): three pages hinted ↵ open with no arrow, because the
arrow belonged to the value and each page drew it by hand or not at all.

### One list per page

A list that data fills gets a page of its own, opened by one row that names it
and says how many it holds ("Installed plugins", "24 plugins", the arrow), as
the Updates page does. A page that mixes such a list with settings moves its
settings every time the list grows, and the user cannot tell which rows are
theirs to set.

A list is a collection the code only knows at run time: saved devices, found
plugins, backups. A fixed set, such as the four corners of the screen, is not
a list, and its rows are ordinary settings.

- A page walks at most one collection. Two collections on one page fail even
  under one heading. One collection split into groups, or with a heading per
  item, is still one list.
- Beside the list stand only rows that do something and show no value, switch,
  slider or other state ("Find devices", "Remove all", an add row), and notices
  that come and go: an empty or error line, a health warning.
- A page with no list holds any settings rows.
- In `qol-config.toml` the list is a field with `inline = true`. Beside it pass
  a plain `type = "action"`, a `type = "page"` without `query` or `action`, a
  list whose `lead` has actions, a list with `hide_when_empty`, a status with
  `hide_values`, and `hidden` or `detached` fields. Move the list to its own
  page with a `[section.*]` that has `page = "<field>"`.
- Enforced by `qac lint`, which fails on every page as the code stands: rule
  `page-list` for pages built in Rust and the contract lint rule `pageList` for
  config files (`qol-project:qol-arch-code`, "Enforcement: settings page list").

Incident (2027-01-01): the Updates page had moved its plugin list to a page of
its own, while the Plugins page still showed its plugins and its sources on
one page, and nothing looked for the second case.

### Row endings

Picked in round 17, "Row endings, one meaning", variation 3 "A chevron means
it opens", then changed at the user's request so a row that acts names its
action. A settings row ends in a switch, a value, the arrow, or its action word. The arrow is the only mark, and it has one meaning: ↵
opens something, a page, a list or another app. A row that acts right here
(scan, pair, install, remove, check now) ends in its action word,
`settings_action_word(id, verb, busy, row, kit)`: the verb the hint bar names
for ↵, drawn as a tag, with the spinner beside it while the action runs.

- No run mark, no copy mark, no leave arrow, no red cross. A row that destroys
  keeps its red label (`settings_destroy_label_group`) and the red edge while
  it is selected.
- No row copies its value. A row that only shows a value does nothing on ↵
  and the hint bar shows no ↵ for it. A row that exists to copy something
  says so in its label ("Copy invitation") and is an action row.
- A status field (`type = "status"`) lists its normal values in
  `hide_values`, so its row shows only while something needs the user. It
  takes no ↵.
- A number with a `min` and a `max` is the one slider, `variant = "slider"`,
  on a field and on a list item's `row_controls` entry alike, so every bounded
  number drags, types and steps the same way. A hidden field is exempt. The
  contract lint rule `numberSlider` denies a bounded number without it.
- A slider never forks into a look of its own. Context changes it only through
  a flavor (`SliderFlavor` in `settings_panel/components/number_field.rs`):
  `level_query` and `level_value_from` on a slider light a live level inside
  its range fill, green, then yellow past 70 percent and red past 90. A new
  context gets a new flavor, never a new variant. The retired `wide_slider`
  and `level_slider` fail config validation, and the contract lint rule
  `retiredSlider` denies them.
- `qol_gpui::ActionMark` names the marks the kit draws. Reveal and copy belong
  to launcher and screenshot actions, never to a settings row.
- Enforced by the design guard rule `ending` (`qac lint`): no file in the
  settings scope, the components included, names `Icon::Enter`, `Icon::Copy`,
  `Icon::Reveal`, `pictures::open_outside`, `settings_action_mark` or
  `settings_copy_mark`. The design guard rule `settings-page` denies a core
  settings page that names a `RowAction::` or `Action::` variant and never calls
  `settings_action_word(`. The contract lint rule `statusQuiet` denies a status
  field without `hide_values`, and `a_status_row_shows_only_while_it_needs_the_user`
  in `libs/config/tests/contract_cards.rs` holds the tray's own pages to it.
- A row states its fact (a picked value, a status, a count) as a tag,
  `settings_tag(text, tone, row, kit)`, just left of its switch or its arrow.
  `settings_tagged_label_group(label, tags, description, row, kit)` puts the
  tags there. A pick whose value ships a picture draws it bare at 44 by 28
  between the tag and the arrow through `SettingsWell`; a pick without one
  shows only its tag, never letters. An editable
  text, colour or number keeps its value in its control.
- Enforced by the design guard rule `row-fact` (`qac lint`): outside the
  components, the panel's editable value cell and the display layout card, no
  file in the settings scope calls `settings_value_text`.

Incident (2026-11-11): a row that only reported a state ended in a copy mark,
and the user said "I am confused by the glyphs on the right end because they
represent different concepts and actions".

### Rows that launch

Picked in round 195, "Opens outside, with its file tag", variation 3 (the app
named in the description). A row whose ↵ opens something outside qol ends in
the launch part, and the launch part ends in the arrow: the arrow means ↵
opens something, in qol or outside it. The row says `SettingsRow::launches(Some(launch))` and
the kit draws the file tag chip, when the launch has one, then the arrow.

- A file: `Launch::file(file_name, app)`. The tag is the extension
  upper-cased (`JSON`); `app` is the name of the app the system opens it
  with, from `qol_apps::desktop_integration::default_app_name(path)` (one
  backend per OS), or `None` when the system cannot tell. Look the app up off the UI thread, once
  per extension: the Profiles backups route adds `opens_with` to each backup
  it lists.
- A file row's description is `settings_launch_description(launch, detail)`:
  the file name in `Key` style, then the detail, then `opens in <app>` when the
  app is known (`20261102-152119-conflict.json · Saved when both sides had
  changes · opens in Visual Studio Code`). The ↵ hint names the app too:
  `open in Visual Studio Code`.
- A web page: `Launch::link()`, the arrow alone; the row's description already
  names the address.
- The tag and the file name are `soft` on the pane and band `ink` on the
  band; the arrow follows "Rows that open".
- Enforced by the design guard rule `launching` (`qac lint`): a settings file
  that names a `Launch…` or `Visit…` action must give the row `.launches(..)`,
  in the file itself when it builds `SettingsRow`s, else in a file beside it.

### Action marks

Picked in round 203, "One mark per action, everywhere in qol": a mark means one
thing in every window, and nothing on a row is a button. A settings row ends as
"Row endings" says; the other marks belong to launcher, screenshot, menu and
window actions.

- `qol_gpui::action_mark::ActionMark` is the vocabulary: `ActionMark::ALL`,
  each mark's `name()`, its one `meaning()`, and `drawn_by()`, the drawing calls
  that make it. Read the meanings there; never restate them per window.
- Only the shared kit (`libs/gpui/`, its tests included) draws a mark. A plugin
  or the tray that needs one asks the kit for a part, so a new mark joins the
  pool instead of a local copy.
- Enforced by the owner guard entry `action marks` in the monorepo's
  `.qac/owners.json` (`qac lint`, see "Enforcement: owner guard" in
  `qol-arch-code`): outside `libs/gpui/` an edit may not add a call that draws
  a mark. The lock test in `libs/gpui/tests/owners.rs` fails when the entry's
  paths differ from what `ActionMark::ALL` draws with, so the rule is derived
  from the vocabulary.

Incident (2026-11-08): a survey of the core pages found button rows, several
spinner styles, one mark meaning four things and × drawn three ways.

### Choice values

Locked as designs G1, H2, H6 and J1 (snapshots in
`~/.claude/projects/-media-kmrh47-WD-SN850X-Git-qol-monorepo/design-locks/settings-select-row-g1/`
and `.../settings-last-dropdowns/`), with the row's right end since set by "Row
endings". A select row whose value opens a picture card never draws a chip,
because a boxed value with an arrow reads as a dropdown.

- The row states the chosen value as a tag and, when the value ships a picture,
  shows it in a `SettingsWell` before the open part. The well and the arrow
  never change size.
- The art is the option's tile art from its card; letters are never drawn on a
  row.
- `pictures::fitted_image` draws a picture whole. The shared sheet is scaled
  to fit the box and centred, never the strokes of one picture, so pictures in a
  column line up. Nothing is cropped or clipped, and lines at the default width
  render 1 px.
- At rest on the pane the art rests: strokes take the line colour (`soft`),
  fills fade, and the art sits dimmed and desaturated. Mask contents keep their
  colours. A colour choice is exempt: a `swatch` keeps its own colour at full
  strength at rest, because the colour is the value.
- The pointer wakes a pane row: the art shows its own colours at full strength
  and the arrow is full. On the band the art stays awake with `ink` as its line
  colour, and the arrow is band `faint`.
- A multi-select row is a choice value too. Its value lists the chosen names,
  the part of each label before ` · `, joined by `, `, or reads `none`. With
  nothing chosen the art is the `empty` tile, a dashed ring with no wash. One
  chosen option shows its own art. Two or more stack the first two, the second
  behind and faded, the box cut away under the first so the row ground shows
  through (`ChoiceArt::Stack`, `pictures::stacked_image`).
- ↵ on a multi-select opens the same picture card as a select. A tick marks
  every chosen tile, ↵ or a click ticks or unticks the highlighted tile and
  saves at once, and the card stays open until esc. The ↵ hint reads `tick` or
  `untick` for the highlighted tile, and the highlight opens on the first
  chosen tile.
- The Resolution and refresh row of the display Arrangement card is a choice
  value. Its value is the staged or current mode, such as `2560x1440 · 165 Hz`
  (no refresh rate when there is none), and its art is
  `display-mode:<width>x<height>`: a screen in the mode's own shape on a stand.
  ↵ opens a picture card of the selected display's modes under the sub header
  `Size and refresh for this display.`, ticked on the staged mode, else the
  current one; choosing a tile stages that mode and returns to the Arrangement
  card.
- No select opens a floating menu. A select pushes a choice card, and a list
  item's actions open in its item card.

## Relationship to qol-theme and kit.rs

The theme is real code, not a mood board. Where it differs from the token table
above, both sides are named here so the delta is visible instead of argued about.

`libs/theme/src/lib.rs` owns the palette as `SystemPalette`, built from
`LIGHT_REFERENCE` / `DARK_REFERENCE`. That is the SSOT for colour; never introduce
a colour literal in `libs/gpui`. The same file owns the ground table as `Grounds`:
the six grounds, each with its seven roles and its halo.
`libs/theme/src/css.rs` renders every token as generated CSS too (`qol-theme-css`): the text styles
as `--qol-text-*` and `.qol-text-*` classes, spacing, radii, motion, the alpha
ladder, opacities, the line, the status dot, both shadows and the focus ring,
plus IBM Plex Mono served from `libs/gpui/assets/fonts`.
`desktop_theme_preview(mode, accent_key)`, `web_theme_preview(theme_key)` and
`accent_swatch(mode, accent_key)` describe a theme for the theme and accent
pictures without building a live surface.

`SystemPalette` carries the solids and `WashPalette` the translucent tokens,
built as `CssRgba` pairs whose `packed()` yields the `0xRRGGBBAA` word gpui
wants. The accent-derived washes follow whichever accent is active.

Where the code differs from this file, the delta is a decision waiting to be
made, not a bug to fix silently, and closing it is proposed, not slipped into
an unrelated change. The open one: the gamepad face hues have no home in the
theme, and the diagram draws its face buttons in the semantic hues.

## Building a surface

1. Take the palette from `qol_theme::SystemPalette` through `Kit`. Never call `rgb()`
   with a literal in a surface.
2. Pick every size off a ladder. If nothing on the ladder fits, the ladder is wrong
   and changing it is the change, for every surface at once.
3. Draw the resting state first, then hover, focus, current, attention, invalid,
   disabled and window-unfocused. A surface that only has a resting state is a
   third of a surface.
4. Give every action a visible resting affordance and a keyboard route, and name
   that route in the hint bar.
5. Square the window, round everything in it.

## What gpui can and cannot do here

- `linear_gradient()` exists and is used. Conic gradients do not, so the colour
  wheel is an image rather than a gradient.
- There is no cascade and no pseudo-element. A state bar is a real child with a
  fixed width, not a `::before`.
- Borders participate in layout. Use an absolutely positioned inset frame for a
  selection ring so selecting a row cannot shift its contents.
- There is no CSS grid. Every layout in this system is flex, which it was designed
  for.
- A gpui repeat animation repaints the whole window every vsync, so no surface
  runs one. Busy and the live dot tick from the shared `ActivityAnimation`
  timer clock on `MOTION_LOOP`, which is the only running motion allowed.

## Verifying

- Read the deck beside the running surface, same theme, same size.
- Contrast: body text clears 4.5:1 and every focus indicator and state marker clears
  3:1, in both themes. Compute it, do not eyeball it.
- Colour-blind check: no state is signalled by hue alone. Every semantic colour is
  paired with a shape, a position or a word.
- Hit targets are at least 24px, counting the row rather than the glyph inside it.
- Grep the surface for colour literals and for sizes that are not on a ladder, and
  the settings scope for rem spacing helpers and off-ladder gaps and paddings. All
  should return nothing.

## Changing the theme

The theme is versioned. This is V3, agreed on the "Theme, now and after" canvas:
keys named once and drawn icons, the text styles, square windows, no coloured
side lines (law 6), the kit parts every window is built from, one motion
ladder, one Busy and one live dot, one hover, the depth ladder, the web page
generated from the same tokens, unfocused grounds, and a scroll cue in every
list, each held by a guard test with no recorded exceptions. The earlier
settings locks (grounds, cards at any depth, the save question, picture choices
and choice values) are on the canvas at
https://claude.ai/code/artifact/215304ee-6161-4de9-a6d1-c38f377d3b81.

A change to any token, ladder or state definition is a new version: update this
file first, then the deck, then the code, in that order. A change that lands in one
surface only is not a theme change, it is drift.
