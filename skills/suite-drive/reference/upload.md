# Import an Excel or CSV file as a spreadsheet

An `.xlsx` or `.csv` file in Drive turns into a Sheets spreadsheet. Upload it first, as [SKILL.md](../SKILL.md#upload-a-local-file) shows. Then name the file's node as `from_node`:

```sh
frappectl -s <profile> method call suite.drive.http.routes.node_create -f parent_node=<folder node> -f title=costs \
  -f kind=document -f content_doctype=Sheet -f from_node=<file node> -F deduplicate_title:=true
```

- Give the title without the file's extension, as a person importing it does.
- With `deduplicate_title`, a taken title gets a number after it. Without it, a taken title is refused.
- The answer is the new spreadsheet's row. Its `name` is the spreadsheet's node.
- Every worksheet becomes a sheet, with its values, formulas, number formats, merges and styles. Charts and conditional formats are left out.
- The file stays in the folder as it was. Trash it if the user wants only the spreadsheet.
- The new spreadsheet converts after the call answers. A read can answer "not converted yet" until then. Read again in a minute.
- The import takes a file of up to 40 MiB and 2,000,000 cells. It refuses a larger one with a message that says so.
- Only `.xlsx` and `.csv` are read. Save an old `.xls` file as `.xlsx` first.
- Writer has no import. Send a Markdown file's text to the suite-writer skill's create call.

## Refusals

- A file over the site's upload limit is refused by `file upload`, before it reaches Drive.
- "is not a private, unattached file you uploaded": the upload was not `--private`, or it is someone else's, or it is attached to a document. Upload it again with `--private`.
- "is a web link or has no content": the upload held only an address. Upload the file itself with `--private`.
- "You do not have the required access": the user may not add to the folder.
- "exceeds the Drive root quota": the Drive has no room for the file.
- When `from_node` is not an active file, the import is refused. A document as `from_node` is copied, or refused with "A Drive document copy keeps its content type".
