# Jua — design system

This file is the design language for the entire Jua product. It is deliberately
**screen-agnostic**: it does not list features, menus or pages, because it has
to govern screens nobody has written down yet.

When you are asked to build any UI — a screen named here or one invented five
minutes ago — derive it from this document. If this file and a framework
convention disagree, this file wins. If you need something this file doesn't
cover, extend it by the nearest rule rather than importing a default from
elsewhere.

Jua (Kiswahili: *to know*) is a knowledge engine. Its promise is that **every
answer can be followed back to the document it came from**. Every design
decision below serves that.

---

## 0. How to design a screen that isn't specced

Follow this in order. Do not skip to code.

1. **Name the archetype** (§7). Nearly every screen is one of seven shapes.
   Pick one; don't invent an eighth.
2. **Apply the page frame** (§6). Mono eyebrow → serif title → muted lede.
   Identical on every screen in the product.
3. **Compose from the recipes** (§8). Don't design new components. If you
   genuinely need one, build it from the primitives in §3–§5 so it inherits the
   language automatically.
4. **Build all four states** (§9). Empty, loading, error, partial. A happy-path-
   only screen is not finished.
5. **Run the checklist** (§13) before you call it done.

If a screen resists all seven archetypes, that usually means it's two screens.
Split it rather than inventing a layout.

---

## 1. Tokens

The whole visual system. Never hard-code a colour, radius, duration or font
outside this block. If a value you want isn't here, add it here first.

```css
:root{
  /* surfaces, darkest to lightest */
  --ink:    #0A0C11;   /* page background */
  --ink-2:  #11141B;   /* panels, cards, inputs, table row hover */
  --ink-3:  #171B23;   /* hovered or focused surface */
  --ink-4:  #1E232D;   /* active nav, avatars, switch track */

  /* one accent. there is no second accent. */
  --acc:    #F5A524;
  --acc-2:  #FFC96B;   /* hover, and accent text on dark */

  /* status only — never decoration */
  --ok:     #4FB477;
  --err:    #E5484D;

  /* text */
  --bone:   #F4F1EA;   /* primary */
  --muted:  #838A95;   /* labels, captions, metadata */
  /* tertiary body is rgba(244,241,234,.80) inline — no token, by design */

  /* hairlines. borders are 1px, always. */
  --line:   rgba(244,241,234,0.11);
  --line-2: rgba(244,241,234,0.055);

  /* type */
  --serif:'Instrument Serif','Times New Roman',Times,serif;
  --sans: 'Inter Tight','Helvetica Neue',Helvetica,Arial,sans-serif;
  --mono: 'JetBrains Mono',ui-monospace,'SF Mono',Menlo,monospace;

  /* geometry */
  --r:      3px;       /* every radius in the product */
  --r-pill: 100px;     /* switches and pills only */

  /* motion */
  --ease:   cubic-bezier(.22,1,.36,1);
  --t-fast: .25s;
  --t:      .35s;
  --t-slow: .9s;
}
```

With Tailwind: map these in `tailwind.config` and use the mapped names.
`bg-ink-2` is correct. `bg-zinc-900`, `text-amber-500`, `rounded-xl` are not.

**Surface hierarchy rule.** `--ink` is the page. `--ink-2` is anything sitting
on it. `--ink-3` is that thing hovered. `--ink-4` is that thing active. Never
nest `--ink-2` inside `--ink-2` without a hairline between them — if you feel
the need for a third level of nesting, the screen is too dense.

---

## 2. The never list

These are not preferences. Breaking one makes the product look like a different
product.

- **No radius other than `3px`** (pills and switches excepted).
- **No second accent colour.** Green and red are status. Nothing else is coloured.
- **No blue.** Not links, not focus, not info states.
- **No gradients on surfaces**, no glassmorphism, no `backdrop-blur` except on a
  sticky top bar.
- **No box-shadows.** Depth comes from the four surface tokens.
- **No decorative stripes, accent bars, or single-side coloured borders.**
- **No icon libraries.** No lucide, heroicons, react-icons, font-awesome.
- **No illustrations, no 3D blobs, no stock imagery, no emoji as UI.**
- **No light theme.** Dark is the product.
- **No font weight above 500.** Emphasis comes from font family and size.
- **No centred body text.** Titles may centre; paragraphs and lists never do.

---

## 3. Typography

| Use | Font | Treatment |
|---|---|---|
| Page titles, answers, empty-state lines, any statement meant to land | `--serif` | 400 weight, `-.02em` tracking, `clamp()` sized |
| Body, UI, forms, tables, buttons | `--sans` | 300 body, 500 for emphasis and labels |
| Eyebrows, metadata, IDs, timestamps, file paths, hashes, counts, units | `--mono` | `.56–.64rem`, `.15em` tracking, uppercase, `--muted` |

The serif/mono contrast **is** the brand. A screen with neither looks like
somebody else's admin panel. If a layout has no serif on it at all, you have
probably skipped the page frame in §6.

Scale (use `clamp()`, never fixed px for headings):

```
page title     clamp(1.8rem, 4.2vw, 2.8rem)   serif 400
section title  clamp(1.15rem, 2.6vw, 1.6rem)  serif 400
card title     .95rem                          sans 500
body           .92–.96rem                      sans 300, line-height 1.6–1.75
small / lede   .84rem                          sans 300, --muted
mono label     .58–.64rem                      mono 400, .15em, uppercase
```

Line length: body copy caps at ~65ch. Answers and descriptions cap at ~54ch.

---

## 4. Space and layout

Base unit 4px. Use only: **4, 8, 12, 16, 24, 32, 48, 64, 96**. Nothing between.

```
page padding      clamp(1rem, 3vw, 2.5rem)
section gap       clamp(1.5rem, 4vw, 3rem)
card padding      clamp(1.1rem, 3vw, 1.8rem)
inline gap        8px or 12px
stack gap         12px inside a group, 24px between groups
```

Sidebar is `248px` on ≥900px; below that it becomes a bottom tab bar. Content
column never exceeds `1200px` on wide screens — let it breathe rather than
stretching a table to 2000px.

Touch targets are **44px minimum** on coarse pointers, regardless of how small
the visual element is.

---

## 5. The thread

The one motif. A 1px amber line tying something to its source, drawn with
`stroke-dasharray` / `stroke-dashoffset` over `--t-slow`.

It means exactly two things:

- **Connection** — this claim came from that document; this entity appears in
  those files; this step leads to that one.
- **Containment** — a dashed perimeter around anything representing the
  customer's boundary, data, or tenancy.

Rules:

- Never use it decoratively on a screen where nothing is being connected.
- Every drawn connection must be **clickable through to its evidence**. A line
  you can't follow is ornament, and ornament is the one thing this product
  can't afford.
- Don't invent a second motif. A new screen uses the thread or uses nothing.

---

## 6. The page frame

Every screen in the product opens identically:

```
[mono eyebrow — where you are]
[serif h2 — what this is]
[muted lede — one sentence, often a live count or status]
[content]
```

The lede is where live numbers belong ("1,284 documents indexed · last sync 4
minutes ago"). This one pattern does more for consistency than anything else in
this file — applied to a screen nobody specced, it will still look like Jua.

---

## 7. The seven archetypes

Every screen is one of these. Identify it before writing markup.

**A · Workspace** — a primary input and a large result area.
*Shape:* input bar → suggestion chips → result panel → actions footer.
*Rules:* the input is the focal point and stays reachable; the result panel is a
`.panel`; if the result cites anything, the thread is drawn.

**B · Collection** — many rows of one thing.
*Shape:* filter row → table in an `overflow-x:auto` wrapper → pagination.
*Rules:* mono uppercase headers, `--line` under the head, `--line-2` between
rows, row hover fills `--ink-2`. IDs, paths and timestamps in mono. Status as a
`tag`. Row click opens archetype D, never a modal.

**C · Gallery** — a grid of peer objects.
*Shape:* 1 / 2 / 3 columns at 0 / 680 / 1200px, gap 12px.
*Rules:* every card identical in structure — glyph, title, control, description,
mono status line. Cards stretch to equal height; descriptions flex to fill.

**D · Record** — one object in depth.
*Shape:* page frame → key/value block → related content → destructive actions last.
*Rules:* key/value rows are label left (`--muted`), value right (mono), separated
by `--line-2`. Back affordance always present.

**E · Configuration** — the user changes something.
*Shape:* grouped fields with a mono legend per group, save affordance pinned.
*Rules:* every field follows §8. Validate on blur, clear on correct. Destructive
settings sit in a final group with an `--err` hairline, never inline with
ordinary ones.

**F · Receipt** — proof of a state the user needs to trust.
*Shape:* status line with an indicator → key/value facts → a plain-language
sentence about what it means.
*Rules:* only facts, no controls. Where it concerns a boundary, wrap it in the
dashed thread. This is the archetype a customer screenshots for their security
team, so density and precision beat friendliness.

**G · Ledger** — accumulated quantities over time.
*Shape:* meter or summary figures → history table → limits stated plainly.
*Rules:* figures in serif at large size with mono unit labels beneath. History is
archetype B. Never a pie chart; a single bar or sparkline at most.

---

## 8. Component recipes

Build from these. Don't design variants.

**Button, primary** — `--acc` fill, `--ink` text, `--r`, `.9rem 1rem`, weight 500.
Hover `--acc-2`. Loading: inline 13px spinner, disabled, label becomes a present
participle ("Saving", "Signing in"). Spinners exist only inside buttons.

**Button, quiet** — no border, `--muted` text, hover `--bone`. For secondary and
footer actions.

**Button, destructive** — `--err` text on transparent, `--err` hairline border.
Filled red is reserved for confirmed destruction inside a modal.

**Input** — `--ink-2` fill, `--line` border, `--r`, `.85rem 1rem`, weight 300.
Focus: `--acc` border and `--ink-3` fill. No glow, no ring, no scale.

**Field** — mono label above → input → error div animating from `max-height:0`
on a `.bad` class. Valid gets `.good` with a 50%-opacity green border. Error
text names the problem and the fix in one line. Validate on blur, re-validate on
input once a field has already failed.

**Card** — `.panel` + 26px `--ink-4` glyph square, 500-weight title, optional
control pushed right, `.8rem` muted description that flexes, mono status line
last.

**Table** — see archetype B. Always inside a horizontal scroll wrapper.

**Tag** — mono `.56rem`, uppercase, `.2rem .45rem`, 10%-opacity background of its
own colour. Only `--ok`, `--acc`, `--err`, or `--muted`.

**Switch** — 34×19 pill, `--ink-4` track, `--muted` knob. On: 30%-opacity amber
track, `--acc` knob. Always paired with a text label that states the state.

**Nav item** — 14px icon box, `.9rem` label, optional mono count pushed right.
Hover `--ink-3`; active `--ink-4` with an amber icon box.

**Modal** — `--ink-2` panel, `--line` border, `--r`, max-width 480px, page behind
dimmed to `rgba(10,12,17,.7)` with no blur. Escape and backdrop close it unless
it is destructive. Never nest modals.

**Toast** — bottom-left, `--ink-2`, hairline border, mono eyebrow + one sentence,
auto-dismiss at 5s except on error.

**Skeleton** — `--ink-2` blocks at the real content's dimensions, pulsing opacity
between .5 and 1 over 1.4s. Never a shimmer sweep.

---

## 9. The four states

No screen ships with only the happy path.

1. **Empty** — a serif sentence saying what would be here and why it isn't, plus
   exactly one primary action. No illustration, no fake demo data. Empty states
   are where a product's voice is most visible, so write them properly.
2. **Loading** — skeletons at real dimensions. Never a centred spinner on a page.
3. **Error** — `--err` hairline box at 7% fill, plain sentence, retry action.
   Never a stack trace, never "something went wrong".
4. **Partial** — some rows done, some in progress, some failed. Real products
   live here. If your design only works when everything succeeded, it's wrong.

Also handle: **permission-denied** (say who can grant it) and **tier-gated**
(if a screen doesn't apply to this workspace, hide it — never render a fake or
empty version, which teaches the user the product is pretending).

---

## 10. Motion

- Everything uses `--ease`. No `ease-in-out`, no springs, no bounce.
- `--t-fast` for hover and colour. `--t` for layout and reveal. `--t-slow` only
  for a thread drawing itself.
- Animate `transform` and `opacity`. Not `width`, `height`, `top`, `left`.
- Stagger sequences by 80–120ms, and never more than four items.
- Motion must explain something — a thing arriving, connecting, or changing
  state. Motion that only decorates gets cut.
- Honour `prefers-reduced-motion`: reduce durations to ~0 and show end states.

---

## 11. Accessibility

- Body text ≥ 4.5:1 against its surface. `--muted` on `--ink-2` is the floor;
  don't go lighter for anything a user must read.
- Amber on dark is for accents and small text. Never white text on amber below
  14px; use `--ink` on amber instead.
- Visible `:focus-visible` on every interactive element: 1px `--acc` outline at
  2px offset. Never remove focus without replacing it.
- Never use colour alone for state — pair every `--ok` / `--err` with a word.
- Label every icon-only control.
- Respect `prefers-reduced-motion` (§10).

---

## 12. Copy

Plain sentences, sentence case, no exclamation marks. Say what happened and what
the user can do next.

Use: *tied to source*, *indexed*, *answerable*, *your tenancy*, *your account*.
Avoid: *AI-powered*, *magic*, *seamless*, *revolutionary*, *unlock*, *leverage*,
*effortless*, *supercharge*.

Numbers and units: figure in serif or sans, unit in mono beneath or beside.
Timestamps relative under 24h ("4 minutes ago"), absolute beyond it.

---

## 13. Checklist before shipping a screen

- [ ] Uses the page frame: mono eyebrow, serif title, muted lede
- [ ] Maps to one archetype in §7
- [ ] Every colour, radius, duration and font comes from §1
- [ ] Radius is 3px everywhere
- [ ] Nothing from the never list in §2
- [ ] There is at least one serif element and one mono element
- [ ] All four states exist (§9)
- [ ] Every connection drawn is clickable through to its evidence (§5)
- [ ] Focus visible on everything interactive; nothing conveyed by colour alone
- [ ] Works at 380px, and any table scrolls rather than the page
- [ ] `prefers-reduced-motion` respected
