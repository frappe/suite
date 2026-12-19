---
name: suite-slides
description: Create, read and edit Frappe Suite Slides presentations through frappectl. Use whenever asked to make a presentation or slides in Suite, add slides, change a slide, put a picture on a slide, read a presentation, or share one. Needs a site that runs Frappe Suite.
---

# Slides presentations in Suite

A presentation is a node in Drive. The node's `name` is the id that every call takes. A write takes the presentation's slides as JSON, and a read gives the same JSON back.

Read and change presentations with `frappectl`. Use only the methods this file names. A write as a plain Frappe document is refused.

## Connect

When you have Frappe's MCP tools and no `frappectl`, skip this section. Use [Without frappectl](#without-frappectl).

List the frappectl profiles with `frappectl auth list --json`. When the user named a site, take its profile. When only one profile exists, take that one. Otherwise ask the user which one. Pass the profile as `-s <profile>` on every call. Check it first:

```sh
frappectl -s <profile> auth whoami
```

The answer names the `site` and the `user` you act as. If there is no profile, stop. Ask the user to run `frappectl auth login <site>` in their own terminal. Never ask for a password or a key in the chat, because the sign-in happens there.

Call a method from the table in [Calls](#calls) like this:

```sh
frappectl -s <profile> method call suite.slides.http.routes.presentation_write -f node=<node> -f mode=append -F 'slides:=[{"layout": 2, "texts": ["Thank you"]}]'
```

- Keep the `-X` that a row shows before its method. A row with no `-X` is a POST, and needs none.
- A wrong verb answers "Not permitted". That is not an access problem.
- `-f key=value` sends text. `-F key:=<json>` sends a number, a list, an object, `true` or `false`.
- frappectl prints the result as JSON.
- A refused call prints `error:` and the message only.
- frappectl sends your agent name itself. Versions and activity then name you beside the user.

## Calls

Every method in this table starts with `suite.slides.http.routes.`, except those that show a full name.

| Task | Call | Fields |
| --- | --- | --- |
| Find home | `-X GET suite.drive.http.routes.roots_discover` | None |
| Create | `presentation_create` | `parent`, `title`, `slides`, `template` |
| Read | `-X GET presentation_read` | `node` |
| Add or replace slides | `presentation_write` | `node`, `mode`, `slides` |
| Change one slide | `presentation_slide_write` | `node`, `slide_id`, `slide` |
| List templates | `-X GET suite.slides.doctype.presentation.presentation.get_templates` | None |
| Find a person | `-X GET suite.api.routes.people_get` | `q` |
| Share | `-X PUT suite.drive.http.routes.node_put_grant` | `node`, `principal`, `role` |

- `parent` is a folder's node. Home answers the user's own Drive as `personal.node`.
- `slides` is a list of one or more slides, in the order that they show.
- `template` is optional. It is `Light` when left out.
- `mode` is `append` or `replace`.
- Create and each write answer the presentation's row and `rev`. The row's `name` is the presentation's node.
- A read answers `{"slides": [...]}`. Each slide and each element has an `id`.
- A text element holds its words as HTML in `content`. To tell the user what a presentation says, take each slide's texts in order and drop the tags.
- A share takes a user id as `principal` and a number as `role`. The suite-drive skill gives the steps.
- The suite-drive skill also lists, searches, moves, copies, renames and trashes.

[agent-guide.md](agent-guide.md) holds every field, layout, limit and refusal. Read it when a call needs more than this file gives. When you cannot open the file, run `frappectl -s <profile> skill show suite/suite-slides --file agent-guide.md`.

Comments go through the suite-drive skill's Comments section. Use the anchor `document`.

## Ask first

Ask the user before you share a presentation, unless they asked for that share. For a share, name who gets access and at which role.

Before you change a presentation, check that it is the one the user named: its owner and its folder. When it is not, or more than one presentation matches, ask.

Ask before a `replace` that drops slides the user did not name. A `replace` that sends every slide back, such as a reorder, needs no ask.

## Make slides from layouts

Build each slide from a layout. A layout slide names the layout's number and gives its words. The slide takes the layout's places, fonts and colors.

```json
{ "layout": 6, "texts": ["Goals", ["Ship the editor", "Hire two people"]] }
```

The Light and Dark templates hold these layouts:

| `layout` | `texts` |
| --- | --- |
| `1` | None. The slide is blank |
| `2` | A title, in the middle |
| `3` | A title and a subtitle, in the middle |
| `4` | A title, on the left |
| `5` | A title and a subtitle, on the left |
| `6` | A title, and a list of points |
| `7` | A title on the left half. `picture` fills the right half |

- `texts` fill the layout's texts in order. Each is plain words, or a list of words for points.
- A text that is left out, `null` or `""` leaves its element out.
- Another template's layouts are its slides in order. The guide's [Layouts](agent-guide.md#layouts) section shows how to read them.
- For what no layout makes, such as shapes, arrows or tables, write raw slide JSON. The guide's [Raw slides](agent-guide.md#raw-slides) section gives every field.

## Put a picture on a slide

1. Upload the file as a private file, and take `name` from the answer:

   ```sh
   frappectl -s <profile> file upload chart.png --private
   ```

2. Name it as layout 7's `picture` in the create or write, on any slide:

   ```sh
   frappectl -s <profile> method call suite.slides.http.routes.presentation_create -f parent=<folder node> -f title=Costs \
     -F 'slides:=[{"layout": 7, "texts": ["Costs"], "picture": "<name from step 1>"}]'
   ```

Layout 7's frame is about 480 by 540. It crops a picture of another shape to fill it. For a logo, or a picture that must show in full, use a raw [picture](agent-guide.md#elements) in the picture's own shape.

The call moves the file into the presentation. A raw picture names it as `src`. Step 2 takes only a private file that you uploaded and that is not attached to anything. When step 2 is refused, the uploaded file stays. Send step 2 again with the same `name`, or delete the file with `frappectl -s <profile> doc delete File <name>`.

## Edit a presentation

- To add slides, `append` them. They go after the last slide, and every slide already there stays.
- To put a slide in a given place, or to reorder slides, read the presentation, change the list and `replace` with all of it.
- The slides that you send back keep their ids. The list can mix slides read back as JSON with new layout slides.
- To change one slide, write that slide alone. It keeps only what you send. Read the presentation, change the slide's JSON and send the whole slide back.
- Keep the ids and each `refId`. Magic Move and connectors hold on to them.
- `replace` removes every slide and writes the new ones. It first keeps a version named "Before a replace from JSON".
- A one-slide write keeps no version.

## Traps

- An `append` sent twice adds its slides twice. After a lost answer, read the presentation before you send it again.
- A refusal about the slides names the slide, the element and the field at fault. It gets the same answer every time, so change the slides.
- A refusal that says the presentation is busy asks for the same call again in a moment.
- A create or write refuses an uploaded file that is not a picture or video with "A slide can show only pictures and videos".
- Do not guess at a refusal that the guide's [Refusals](agent-guide.md#refusals) table does not explain, because a guessed fix can change what the user did not ask for. Give the user the call and the message.
- Never work around a refusal about access. Give the user its message. The person who manages the item can give access.
- When the item is in the trash, the suite-drive skill can take it out.

## Without frappectl

Frappe's MCP `call_method` tool takes `{"method": "<method>", "args": {...}}`, and answers under `result`. `<method>` is the method's full name, without `-X` and its verb. `<site>` is the address of the site the MCP server names. It serves the GET and POST rows only, so a share does not work there. It cannot upload a file.

The guide's [agent mark](agent-guide.md#the-agent-mark) section says how an MCP call is named.

## Report

Tell the user what you did. Link each presentation's title to `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.

After a `replace`, tell the user that the old slides are in the version "Before a replace from JSON".
