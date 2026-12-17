# Working on a presentation as an agent

This guide shows how an agent, or any script, finds, builds, edits, reads and shares a Slides presentation with no tab open. A write takes the presentation's slides as JSON, and a read gives the same JSON back.

Make slides from layouts. A layout slide names one of the template's layouts and gives its words. The slide takes the layout's places, fonts and colors. Raw slide JSON, under [Raw slides](#raw-slides), is for what no layout makes.

The steps use `frappectl`. [Over HTTP](#over-http) gives the same calls for an agent that has only HTTP.

## The loop

Sign in as the user the agent works for. Ask the user for a frappectl profile of the site, and pass it as `-s <p>` on every call. History and versions name that user, and the agent beside them.

```sh
frappectl -s <p> auth whoami
```

The answer names the `site` and the `user`. A GET, PATCH, PUT or DELETE call takes `-X` with that verb. `-f key=value` sends text, and `-F key:=<json>` sends a number, a list, an object, `true` or `false`.

**1. Find home.** `personal` is the user's own Drive. `organization` is the shared one, or `null`.

```sh
frappectl -s <p> method call -X GET suite.drive.http.routes.roots_discover
```

```json
{ "personal": { "node": "84kgnp5ehu", "title": "My Drive" }, "organization": null }
```

**2. Find a folder or a presentation.** List a folder, or search by title.

```sh
frappectl -s <p> method call -X GET suite.drive.http.routes.node_children -f node=<folder node>
frappectl -s <p> method call -X GET suite.drive.http.routes.view_list -f view=search -f term=plan
```

Both answer rows, shown here with the fields an agent needs. `name` is the node id that every other call takes. A folder has `"kind": "folder"`. A presentation has `"kind": "document"` and `"mime": "frappe/slides"`. While `next_cursor` is not null, send it as `cursor` for the next rows.

```json
{ "rows": [{ "name": "84n0kmpagb", "title": "Plans", "kind": "folder", "parent_node": "84kgnp5ehu", "mime": null }], "next_cursor": null }
```

**3. Create a presentation** in a folder. The user needs upload access to it.

- `title` is up to 140 characters.
- `slides` is a list of one or more slides, in the order that they show.
- `template` is optional. It names the template that the layouts come from, and it is `Light` when left out.

```sh
frappectl -s <p> method call suite.slides.http.routes.presentation_create -f parent=<folder node> -f title=Plan -f template=Light \
  -F 'slides:=[{"layout": 2, "texts": ["Plan for today"]}]'
```

**4. Read it.** The answer is the JSON that a write takes, with the `id` of every slide and every element. A layout slide reads as the elements that it made. A presentation with no slides answers `{"slides": []}`.

```sh
frappectl -s <p> method call -X GET suite.slides.http.routes.presentation_read -f node=<node>
```

```json
{ "slides": [{ "id": "ef848f885", "background": "#FFFFFFFF", "transition": "None", "transitionDuration": "0", "fadeUnmatchedElements": 0, "elements": [
  { "id": "b00910cca", "type": "text", "lineHeight": 1.5, "left": 480.16796875, "top": 270, "width": 794.3359375,
    "transform": "translate(-50%, -50%)", "transformOrigin": "center center", "zIndex": 1,
    "content": "<p style=\"text-align: center; line-height: 1.5;\"><span style=\"color: rgb(0, 0, 0); font-size: 60px; font-family: Inter; letter-spacing: 0px; opacity: 1;\"><strong>Plan for today</strong></span></p>" }
] }] }
```

**5. Replace the slides, or add some.** The user needs edit access to the presentation.

- `mode=replace` makes the slides these alone.
- `mode=append` adds them after the last slide and leaves the rest as they are.
- Both take one or more slides, as create does. A write cannot empty a presentation.

```sh
frappectl -s <p> method call suite.slides.http.routes.presentation_write -f node=<node> -f mode=replace \
  -F 'slides:=[{"layout": 3, "texts": ["Only this", "And what it means"]}]'

frappectl -s <p> method call suite.slides.http.routes.presentation_write -f node=<node> -f mode=append \
  -F 'slides:=[{"layout": 6, "texts": ["Next steps", ["Ship the editor", "Hire two people"]]}]'
```

The layouts come from the presentation's template, or from Light when that template is gone.

Create and each write answer the presentation as its row in step 2, and `rev`, the revision that the write made. The row is shown here with the fields an agent needs:

```json
{ "name": "l0e2q0u66a", "title": "Plan", "kind": "document", "parent_node": "84n0kmpagb", "mime": "frappe/slides",
  "content_docname": "q7k3m9d2vt", "rev": 2 }
```

To edit a presentation, read it, change the JSON, and write it back. Write the whole of it with `replace`, or one slide with step 6.

- Send back what the read answers, not the forms that you first wrote.
- Keep the ids and each `refId`. Magic Move pairs elements by them, and a connector holds on to an element by its id.

A read gives each item as the editor keeps it, so it can differ from what was written. All of it is safe to send back as it is:

- Every element has `zIndex`. It counts 1, 2, 3 and so on in each slide, from the bottom element up.
- A hex color reads as sent: `#fff` reads `#fff`. A named element color becomes hex: `red` reads `#ff0000ff`.
- A color inside text HTML reads as `rgb(...)`: `color: #1F2937` reads `color: rgb(31, 41, 55)`.
- A `circle` shape reads as `oval`.
- Text HTML reads as the editor writes it, with `line-height` on each paragraph, a `lineheight` on each `<li>`, and a `;` after each style.
- A table cell gains `colspan="1" rowspan="1"`.
- Every text, shape and table has `content`. An empty one is `<p style="line-height: 1.5;"></p>`.
- `editorMetadata.lineHeight` reads as `lineHeight`. An old shadow in pixels reads as the editor's shadow fields.
- A picture from layout 7 reads with `useTemplateDimensions`, which marks it as the layout's picture frame. It also reads with the frame's border and shadow.
- `borderStyle` is `none`, `solid`, `dashed` or `dotted`, with `borderWidth` and `borderColor`.
- `shadowColor` and `shadowOpacity`, `0` to `100`, color the shadow. `shadowBlur` softens it. `shadowOffset` and `shadowAngle`, in degrees, place it.
- Any element may take the border and shadow fields.
- A connector end that names an element not on its slide reads as `null`.
- A text has `transform` and `transformOrigin`. Leave them as they are.
- An element that got a new id, because its id was taken, has a `refId` that names the old id.
- A slide made from a layout reads with its template's own `transition`, `transitionDuration` and `fadeUnmatchedElements`. Those read `"None"`, the string `"0"`, and `0` where `false` would be.
- A field sent with the slide reads as it was sent.

**6. Change one slide.** Send the whole slide, in either form, with its id as `slide_id`.

- The slide keeps only what is sent. A field or element that is left out goes, and `"elements": []` empties the slide.
- A slide with neither `elements` nor `layout` is refused.
- `id` inside the slide is optional. When sent, it must be the same as `slide_id`.
- The presentation's other slides stay as they are.
- The answer is the presentation's row with `rev`, as in step 5.

From a layout, the slide gets the layout's elements, with new ids:

```sh
frappectl -s <p> method call suite.slides.http.routes.presentation_slide_write -f node=<node> -f slide_id=<slide id> \
  -F 'slide:={"layout": 2, "texts": ["Plan for tomorrow"]}'
```

As raw JSON, send the slide as the read gave it, changed. Its elements keep their ids, so Magic Move and connectors keep their pairs. Save the changed slide in a file, here `slide.json`:

```json
{
  "id": "ef848f885", "background": "#FFFFFFFF", "transition": "None", "transitionDuration": "0", "fadeUnmatchedElements": 0,
  "elements": [
    { "id": "b00910cca", "type": "text", "lineHeight": 1.5, "left": 480.16796875, "top": 270, "width": 794.3359375,
      "transform": "translate(-50%, -50%)", "transformOrigin": "center center", "zIndex": 1,
      "content": "<p style=\"text-align: center; line-height: 1.5;\"><span style=\"color: rgb(0, 0, 0); font-size: 60px; font-family: Inter; letter-spacing: 0px; opacity: 1;\"><strong>Plan for tomorrow</strong></span></p>" }
  ]
}
```

```sh
frappectl -s <p> method call suite.slides.http.routes.presentation_slide_write -f node=<node> -f slide_id=ef848f885 \
  -F "slide:=$(cat slide.json)"
```

To add an element, give it a `zIndex` above the others, or it may sit under them.

**7. Open it in a browser** at `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.

**8. Share it with a user.** The user needs manage access, which the person who made the presentation has.

1. Find the person. The answer's `rows` hold every person and group whose name or email contains that text.

   ```sh
   frappectl -s <p> method call -X GET suite.api.routes.people_get -f q=<their email>
   ```

2. Take `name` from the row whose `kind` is `user` and whose `email` is the same email. That is the user id, and it is not always the email.
3. Share with that id.

   ```sh
   frappectl -s <p> method call -X PUT suite.drive.http.routes.node_put_grant -f node=<node> -f principal=<user id> -F role:=40
   ```

When no row matches, ask the user.

`role` is a number: `10` read, `20` comment, `40` edit, `50` manage. `0` shuts the user out. On a folder, `30` lets the user add to it.

**9. Rename it, trash it, or list its versions.** These are Drive's calls, as for any item. Rename and trash need edit access. `state=Active` takes the presentation out of the trash. A version's `seq` names it, and `label` says what made it, such as "Before a replace from JSON".

```sh
frappectl -s <p> method call -X PATCH suite.drive.http.routes.node_patch -f node=<node> -f "title=Plan v2"
frappectl -s <p> method call -X PATCH suite.drive.http.routes.node_patch -f node=<node> -f state=Trashed
frappectl -s <p> method call -X GET suite.drive.http.routes.node_versions -f node=<node>
```

## Layouts

A layout slide is `layout`, the layout's number, with `texts` and `picture` when the layout holds them. `layout` counts from 1, in the order that the template holds its layouts. Light and Dark hold these:

| `layout` | `texts` |
| --- | --- |
| `1` | None. The slide is blank |
| `2` | A title, in the middle |
| `3` | A title and a subtitle, in the middle |
| `4` | A title, on the left |
| `5` | A title and a subtitle, on the left |
| `6` | A title, and a list of points |
| `7` | A title on the left half. `picture` fills the right half |

```json
{ "layout": 3, "texts": ["Plan for today", "What we ship this week"] }
```

```json
{ "layout": 6, "texts": ["Goals", ["Ship the editor", "Hire two people", "Plan the launch"]], "transition": "Fade" }
```

```json
{ "layout": 7, "texts": ["Our new office"], "picture": "<picture id>" }
```

- `texts` fill the layout's texts in order. Each is words, or a list of words for several lines. In a list, each one is a point.
- The words are plain text, in the layout's style. HTML in them shows as it is written.
- A text that is left out, `null` or `""` leaves its element out, so no placeholder words are written.
- `picture` is a picture's id, uploaded as in [Pictures and videos](#pictures-and-videos). With no `picture`, the layout's picture frame is left out.
- A layout slide takes a slide's fields, such as `background` or `transition`. They win over the layout's own.
- A call can mix layout slides and raw slides.
- A layout slide holds no `elements`. To change its elements, read it and write it back as raw JSON.

Another template's layouts are its slides in order. List the templates that the user can use, then read one by its `node` as in step 4:

```sh
frappectl -s <p> method call -X GET suite.slides.doctype.presentation.presentation.get_templates
```

The answer is a list, shown here with the fields an agent needs. Take `title` for the `template` field of create, and `node` for the read. Ignore `name`, `layouts` and the other keys.

```json
[{ "title": "Light", "node": "84q7a1b2c3" }, { "title": "Dark", "node": "84q7a1b2c4" }]
```

- A template's read gives layout 7's picture frame a placeholder path as `src`, and a write refuses that path. Do not send a template's slide back as it is. Use the layout form.
- A template is a presentation too. A user who can edit it can write to it as above. A slide made from a layout after that takes the layout as it is then.
- A read does not name the presentation's template.
- A presentation takes its layouts from the `template` that it was created on. One made in a browser takes them from the template picked there.

## Pictures and videos

A picture or video is named by its id. Upload the file to the presentation first. A file's bytes take HTTP, so this call uses `SITE`, `AUTH` and `AGENT` from [Over HTTP](#over-http).

1. Create the presentation.
2. Take `content_docname` from the answer. Do not send the presentation's node. A node answers "That presentation is not in Drive yet".
3. Send the file.

```sh
curl -X POST $SITE/api/method/suite.slides.api.media.add -H "$AUTH" -H "$AGENT" -F docname=<content_docname> -F file=@chart.png
```

```json
{ "message": { "file_url": "84r2c1b0dd", "file_name": "chart.webp" } }
```

- `file_url` is the id.
- The call takes `image/*` and `video/*` files, up to the site's file limit. The limit is 1 GB unless the site sets its own.
- A PNG or JPEG is stored as WebP.
- Uploads do not count toward the limits in [Limits](#limits).

For a picture on a slide that is not the last one:

1. Create the presentation with that slide as layout 7 and no `picture`.
2. Upload the picture.
3. Change that slide as in step 6 of the loop, with `layout: 7`, its `texts` and the `picture`. The slide keeps its place.

A refusal of an upload has Frappe's shape, not the one under [Refusals](#refusals). It has an `exception` to read, and no `errors`.

- An unknown `docname`, a missing file, and a file that is not a picture or video answer status 417. The file is checked by its type and by its bytes.
- A full Drive answers 413 with `DriveOverQuota` in the `exception`.
- A file over the size limit is refused before it reaches Suite. The answer is status 413 and an HTML page, with no `exception`.

A write may also name a picture or video that another presentation holds, when the user can read it. The write copies it into this presentation, and a read names the copy. A link, or a file kept elsewhere in Drive, is refused. Upload it to the presentation.

## Raw slides

Raw JSON gives the place and style of every element. Use it for what no layout makes, and to change a slide that a read gave back.

### Slides

A slide is 960 wide and 540 high. `left` and `top` place an element's top left corner from the slide's top left. `width` and `height` size it. All four are in those units. When a text has `"transform": "translate(-50%, -50%)"`, as a layout's texts do, its `left` and `top` are its center instead.

| Field | Value |
| --- | --- |
| `id` | Optional. 1 to 128 letters, digits, `-` or `_`. Leave it out for a new slide, and one is made |
| `background` | A hex color: `#RGB` or `#RRGGBB`, or with opacity `#RGBA` or `#RRGGBBAA`, such as `#FFFFFF80` |
| `transition` | `None`, `Fade`, `Slide In` or `Magic Move` |
| `transitionDuration` | Seconds, such as `1` |
| `fadeUnmatchedElements` | `true` or `false`. See the note under this table |
| `advanceAfter` | Seconds before the slideshow moves on by itself. Leave it out to wait for a click |
| `elements` | A list of elements. See the note under this table |

- With Magic Move, `fadeUnmatchedElements` fades out what has no pair on the next slide. Then it fades in what the next slide adds. Without it they cut.
- An element with a higher `zIndex` sits above. An element with no `zIndex` counts as `1`. When two have the same `zIndex`, the later one in the list sits higher.
- A raw slide holds no other field.

### Elements

Every element has a `type` and a place. It may have:

- `id`, with the same rule as a slide's.
- `refId`, which Magic Move pairs it by first.
- `opacity` from `0` to `100`, and `rotation` in degrees.

Colors are `#RRGGBB` or `#RRGGBBAA`.

Magic Move pairs elements in this order:

1. An element moves into the one on the next slide with the same `refId`. With no `refId`, it moves into the one with the same `id`. Set the same `refId` on two elements to pair them.
2. What is left pairs by content, the nearest first. Text pairs with the same words, a picture or video with the same file, and a shape with the same kind.
3. A table never pairs. Two elements of different types never pair.

**Text.** `lineHeight` is the space between lines, such as `1.5`. A text has no `height`, because it grows with its lines. `content` is HTML, made of these:

- Paragraphs `<p>`, and line breaks `<br>`.
- `<strong>`, `<em>`, `<u>` and `<s>`.
- Lists `<ul>` and `<ol>` with `<li>`.
- Links `<a href="https://…">`.
- `<span style="…">` for `color`, `font-size`, `font-family`, `font-weight`, `letter-spacing` and `text-transform`.
- A paragraph takes `style="text-align: center"`.

Links follow these rules:

- An `href` starts with `http:`, `https:`, `ftp:`, `ftps:`, `mailto:`, `tel:`, `callto:`, `sms:`, `cid:` or `xmpp:`. It can also have no scheme, such as `/plans` or `#goals`.
- A link with an empty `href`, or any other scheme, such as `javascript:` or `data:`, is refused. So is an attribute such as `onclick`.
- An `<a>` with no `href` is not refused. The link is dropped and its words are kept.
- A read gives each link `target="_blank"` and `rel="noopener noreferrer nofollow"`.

```json
{ "type": "text", "left": 80, "top": 60, "width": 800, "lineHeight": 1.5,
  "content": "<p style=\"text-align: center\"><span style=\"font-size: 36px; color: #1F2937\">Quarterly plan</span></p><ul><li><p>Ship the editor</p></li><li><p>Hire two people</p></li></ul>" }
```

**Shape.** `shapeType` is `rectangle`, `oval`, `diamond`, `triangle`, `pentagon` or `line`. A shape may hold text as `content`, with the same HTML as a text.

```json
{ "id": "card", "type": "shape", "shapeType": "rectangle", "left": 100, "top": 150, "width": 300, "height": 160,
  "fillColor": "#DBEAFE", "strokeColor": "#1D4ED8", "strokeWidth": 2, "strokeStyle": "solid", "borderRadius": 12,
  "content": "<p style=\"text-align: center\">Inside</p>" }
```

**Connector.** A connector is a `line` shape whose ends hold on to other elements by id.

- `anchor` is `left`, `right`, `top`, `bottom` or `auto`.
- `route` is `straight` or `elbow`.
- `markerStart` and `markerEnd` are `none`, `arrow`, `triangle`, `circle` or `diamond`.

```json
{ "type": "shape", "shapeType": "line", "left": 400, "top": 230, "width": 200, "height": 0,
  "strokeColor": "#1D4ED8", "strokeWidth": 2, "markerEnd": "arrow",
  "connector": { "route": "straight", "start": { "elementId": "card", "anchor": "right" }, "end": { "elementId": "other", "anchor": "left" } } }
```

**Table.** `content` is a table's HTML.

- A plain table is written in the form that the editor saves. Its columns share the element's whole `width`. When the width does not divide evenly, the first columns are a pixel wider.
- A plain table needs a `width` that is a whole number of 1 or more. Without one it is refused.
- Plain means bare `<table>`, `<thead>`, `<tbody>` and `<tfoot>` tags around bare `<tr>` rows. Each row holds `<th>` and `<td>` cells with no `colspan`, `rowspan` or `colwidth`.
- Any other table is kept as sent or refused.
- In the editor's form, the table's `style` holds its whole width, the sum of its columns' widths.
- In that form, `<colgroup>` holds one `<col>` for each column, with that column's width.
- Each cell's `colwidth` is its column's width. Each cell holds paragraphs.
- A table with no rows, a row with no cells, or rows that hold different numbers of cells is refused.
- A `<th>` cell is a heading cell.

Copy this form:

```json
{ "type": "table", "left": 80, "top": 120, "width": 400,
  "content": "<table style=\"width: 400px\"><colgroup><col style=\"width: 200px\"><col style=\"width: 200px\"></colgroup><tbody><tr><th colwidth=\"200\"><p>Goal</p></th><th colwidth=\"200\"><p>Owner</p></th></tr><tr><td colwidth=\"200\"><p>Ship</p></td><td colwidth=\"200\"><p>Aanya</p></td></tr></tbody></table>" }
```

**Picture.** `src` is the id of a picture, uploaded as in [Pictures and videos](#pictures-and-videos).

```json
{ "type": "image", "src": "<picture id>", "left": 80, "top": 120, "width": 400, "height": 300, "borderRadius": 8 }
```

**Video.** `src` is the id of a video, uploaded the same way. `poster` is the picture shown before the video plays. It is optional, and uploaded the same way.

```json
{ "type": "video", "src": "<video id>", "poster": "<picture id>", "left": 80, "top": 120, "width": 640, "height": 360,
  "autoplay": false, "loop": false }
```

## What a write does

- It lands as one change by the signed-in user, the same way a tab's edit does. Open tabs get it live.
- The automatic version follows it.
- A write keeps all of the slides or refuses all of them. It refuses what the editor would change or leave out.
- A write checks the names of fields, each element's `type`, the ids, the pictures, the background and the HTML.
- A write does not check the kind of every other value. `"left": true` is kept as sent. So is `"width": "x"` on anything but a plain table.
- Send each value in the kind that a read gives it. A wrong kind may be kept and draw wrong.
- `replace` removes every slide and writes the new ones. An edit that someone makes at that moment to a removed slide goes with it.
- `append` leaves every slide there is, with what others edit in it. It adds the new slides after the last one.
- An `append` sent again, as after a lost answer, adds its slides again. Read the presentation first to see whether the first one landed.
- An empty slide, `{}`, is refused. Send `{"elements": []}` for a blank slide.
- `append` with a slide as a read gives it, ids and all, adds a copy of it. The copy and its elements get ids of their own. Magic Move pairs the copy's elements with the ones that they copy.
- A one-slide write makes that slide hold only what the write sends. A field or element that it leaves out goes.
- After a one-slide write, the slide keeps its place. An element keeps its id when the slide already holds it. The write keeps no version.
- `replace` first keeps a version of the presentation as it stood, named "Before a replace from JSON". The version stays until someone deletes it.
- When no version can be kept, as when the Drive is full, the replace is refused. When the versions are only away for a moment, it answers as busy.
- An id that two slides or elements share, or that another item in this presentation holds, is given a new one.
- A connector that named a changed id may then lose its end, so give every item its own id. A renamed element keeps its Magic Move pair through its `refId`.
- A combined presentation, one that shows other presentations' slides, takes no write.
- One call takes up to 256 KB of JSON. Build a larger presentation by creating it with its first slides. Then add the rest with `append`.

## The agent mark

- frappectl marks every call with the agent's name. What the call changes is then stored as the user's, made through that agent.
- An automatic version names the agent when the agent wrote the most of it.
- Drive's answers carry the mark as `agent` on a version, an activity row and a comment. Through frappectl it reads `{ "via": "API", "name": "frappectl (<agent>)" }`. It is `null` for the user's own change.
- A call from a signed-in browser tab is always the user's own.
- Over HTTP, the mark comes from the `X-Frappe-Agent` header. Without the header, a call is the user's own.
- A call through Frappe's MCP server is always an agent's, with `"via": "MCP"`. The name comes from the OAuth app that the client registered. Without one, it comes from the client name in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, as in `{ "via": "MCP", "name": null }`.
- Over MCP, write with the `call_method` tool and a Suite method, such as `suite.slides.http.routes.presentation_write`. A write as a plain document is refused.
- Frappe's `call_method` tool serves a GET or a POST call. A PATCH, PUT or DELETE call, such as a share, does not work there.

## Limits

One user makes these calls a minute, each kind counted on its own:

- 30 creates, 30 slides writes and 30 one-slide writes.
- 60 reads.

A call past a limit is refused until the minute ends. Uploads do not count toward these.

## Refusals

Through frappectl, a refused call prints `error:` and the message only. Find the row whose meaning matches the message. Over HTTP, a refusal also answers its class and a status. Read `errors[0].type` and `errors[0].message`, and leave any other key:

```json
{ "errors": [{ "type": "SlidesRefused", "message": "A presentation can't keep these slides: a text's HTML holds what the editor can't keep" }] }
```

| Class | Status | Meaning |
| --- | --- | --- |
| `AuthenticationError` | 401 | The API key or secret is wrong. This answer has no `message` |
| `PermissionError` | 403 | A call has no `Authorization` header |
| `DriveError` | 400 | A field is missing or wrong, and the message names it. Nothing was written |
| `DriveNotFound` | 404 | The folder, presentation or slide does not exist for this user, or the item is not a presentation |
| `DriveForbidden` | 403 | The user may not add to the folder or edit the presentation, or the presentation is in the trash |
| `DriveLocked` | 401 | The item is behind a link password |
| `DriveLinkExpired` | 410 | The link that shares the item has expired |
| `DriveOverQuota` | 413 | The Drive has no room for a picture that the create or write copies. Nothing was made or written |
| `DriveStorageUnmeasured` | 413 | The site has not measured its storage yet. Nothing was made or written. Send the same call again later |
| `DriveConflict` | 409 | On create, the title is taken in the folder, or `parent` is not a folder |
| `SlidesRefused` | 422 | The slides break a rule of this guide, and the message names which. Nothing was written |
| `WriteRefused` | 409 | The presentation refuses the write. The same call gets the same answer until the presentation changes |
| `WriteBusy` | 429 | The presentation is busy. The slides are not at fault. Send the same call again |
| `RateLimitExceededError` | 429 | The user is past a limit in [Limits](#limits). Wait for the minute to end |

More on some rows:

- **`DriveError`.** Examples are an empty title, a title over 140 characters, and a `mode` other than `replace` or `append`. A `role` that is not one of the numbers is another.
- **`DriveNotFound`.** A presentation deleted during the write also answers this.
- **`DriveOverQuota`.** Slides with no pictures do not get this. Upload less, or free some space.
- **`DriveStorageUnmeasured`.** A picture that the create or write copies cannot be checked against the room yet.
- **`DriveConflict`.** Over HTTP, `free_title` names a title that is free.
- **`SlidesRefused`.** The same slides get the same answer, so change them. The message names the slide, the element when one is at fault, and the field or tag when it can. It answers when:
  - The slides are not a list of slides, or a slide is empty.
  - A slide or element holds a field or a `type` that the editor has no place for.
  - A background is not a hex color, or an id is not of the form under [Raw slides](#raw-slides).
  - A one-slide write names an `id` other than its `slide_id`, or sends neither `elements` nor `layout`.
  - A layout slide names a layout that the template does not hold, or more texts than the layout holds.
  - A layout slide names a picture that the layout has no frame for, or holds elements too.
  - `template` names no template that the user can use, or there is no template to take a layout from.
  - A text's HTML holds what the editor cannot keep, a link that the editor drops, or an attribute such as `onclick`.
  - A table holds no rows, a row holds no cells, or its rows hold different numbers of cells.
  - A plain table's `width` is not a whole number of 1 or more.
  - A picture is named by a link.
  - A picture names a file that is not there, that the user cannot read, or that no presentation holds.
  - The JSON is over 256 KB.
  - The converter ran out of time or failed on the slides.
- **`WriteRefused`.** It answers in each of these cases. A write to a presentation that is not converted yet asks for its conversion, so write again in a minute.
  - The presentation refuses with the reason that a tab's edit gets, such as `unconverted`, `doc_full` or `paused`.
  - No version could be kept before a replace.
  - The presentation is a combined one.
- **`WriteBusy`.** It answers in each of these cases. Over HTTP, wait `retry_ms` milliseconds when the answer has it.
  - A version is being restored into the presentation or was just restored.
  - The versions are away for a moment before a replace.
  - The presentation changed during a read or an append.
  - A read or an append found the presentation not converted yet.
  - A layout's template is not converted yet.
  - The converter gave no answer, because it was busy or was being updated.

## Over HTTP

Use HTTP for a picture or video upload, and when frappectl and MCP are both out of reach. Sign in with an API key of the user the agent works for:

```sh
SITE=https://suite.example.com
AUTH="Authorization: token $FRAPPE_API_KEY:$FRAPPE_API_SECRET"
AGENT='X-Frappe-Agent: <your own name>'
```

- `SITE` is the user's site. A guide read from the site itself already names it.
- Send both headers on every call. The agent header is the [agent mark](#the-agent-mark).
- Keep the key and the secret in the environment. Never ask for them in a chat, and never use one that was pasted there.
- When a secret was pasted, tell the user to make a new one with **Regenerate secret**.
- The user makes the key in Suite: Settings, Drive, External access, **Connect file apps**, then **Generate API key**.
- When that switch is missing, a Suite admin turns on **Let everyone connect file apps** first.

```sh
curl -X POST $SITE/api/suite/slides/presentations/<node>/slides -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' \
  -d '{"mode": "append", "slides": [{"layout": 6, "texts": ["Next steps", ["Ship the editor", "Hire two people"]]}]}'
```

Every path in this table starts with `$SITE/api/suite`. Send a body as JSON.

| Step | Verb | Path | Body or query |
| --- | --- | --- | --- |
| 1. Find home | GET | `/drive/roots` | None |
| 2. List a folder | GET | `/drive/nodes/<folder node>/children` | `?cursor=` |
| 2. Search by title | GET | `/drive/views/search` | `?term=` |
| 3. Create | POST | `/slides/presentations` | `{"parent", "title", "slides", "template"}` |
| 4. Read | GET | `/slides/presentations/<node>` | None |
| 5. Replace or add slides | POST | `/slides/presentations/<node>/slides` | `{"mode", "slides"}` |
| 6. Change one slide | POST | `/slides/presentations/<node>/slides/<slide id>` | `{"slide"}` |
| 8. Find a person | GET | `/people` | `?q=` |
| 8. Share | PUT | `/drive/nodes/<node>/grants/<user id>` | `{"role": 40}` |
| 9. Rename or trash | PATCH | `/drive/nodes/<node>` | `{"title"}` or `{"state": "Trashed"}` |
| 9. List versions | GET | `/drive/nodes/<node>/versions` | None |

- Every answer in this table wraps its result in `data`.
- A refusal answers `errors[0]`, with its class as `type` and a `message`.
- The template list is at `$SITE/api/method/suite.slides.doctype.presentation.presentation.get_templates`. It answers under `message`, as a picture upload does.
