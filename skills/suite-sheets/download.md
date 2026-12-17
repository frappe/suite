# Download a spreadsheet as an .xlsx file

How to get a spreadsheet as an Excel file, to read it with your own tools, send it, or keep it. frappectl gets the file with your sign-in. The `$SITE`, `$AUTH` and `$AGENT` variables of the HTTP call are in the guide's [Over HTTP](agent-guide.md#over-http) section.

## What the file holds

The file is the one a tab's **Download** makes, built on the server from the spreadsheet as it is now:

- every sheet, in order, with its values and formulas. Each formula keeps its result, so a tool that does not calculate still reads it.
- number formats, fonts, colors, fills, borders and alignment.
- merges, column widths, row heights, and hidden rows and columns.
- frozen rows and columns, tab colors and hidden gridlines.
- conditional formats and charts.

The file is a copy. A change to the file does not change the spreadsheet. To bring an edited file back, import it: the import makes a new spreadsheet, as the guide's [Import an .xlsx or .csv file](agent-guide.md#import-an-xlsx-or-csv-file) says.

## Get the file

`frappectl file download` writes the file to the name you give:

```sh
frappectl -s <p> file download /api/suite/sheets/spreadsheets/<node>/xlsx -o prices.xlsx
```

A refusal exits 1 with the message and writes no file.

## Get the file over HTTP

`GET /api/suite/sheets/spreadsheets/<node>/xlsx` answers the file's bytes, not JSON. Its `Content-Disposition` names it `<title>.xlsx`:

```sh
status=$(curl -sS -H "$AUTH" -H "$AGENT" -o prices.xlsx -w '%{http_code}' \
  "$SITE/api/suite/sheets/spreadsheets/<node>/xlsx")
```

Keep the file only when `status` is `200`. Any other status answers a refusal as JSON, in the file you named: read its `errors[0]`, then delete the file.

## Keep the file in Drive, and over MCP

MCP can't carry a file's bytes. Ask the site to keep the file in Drive instead, and use its node:

- HTTP: `POST /api/suite/sheets/spreadsheets/<node>/xlsx` with `{}` or `{"parent": "<folder node>"}`.
- MCP: call `suite.sheets.http.routes.spreadsheet_xlsx_save` with `{"node": "<node>"}`, and `"parent"` when you name a folder.

The answer is the file's Drive node, as a Drive write answers it: its `name` is the node and its `title` is `<spreadsheet title>.xlsx`, or `<spreadsheet title> (2).xlsx` and so on when the folder has a file of that title. Each save makes a new file. Link it to the user as `$SITE/d/<name>`.

With no `parent`, the file goes in the spreadsheet's folder. A spreadsheet with no folder answers `SheetsRefused` with a message that starts with `NO_FOLDER`: send `parent`. The user must be able to add to the folder. A user who can only read the spreadsheet gets `DriveForbidden` or `DriveNotFound` there: send their home folder as `parent`, from `GET /api/suite/drive/roots` or `suite.drive.http.routes.roots_discover`.

Ask the user before you keep a file in a shared folder, unless they asked for it there. People who can see the folder can see the file.

## Limits and refusals

- One user makes up to 10 downloads and 10 saves a minute, each counted on its own. A call past that answers `RateLimitExceededError` until the minute ends.
- Only a spreadsheet on the new sync can be downloaded here. Another one answers `SheetsRefused` with a message that starts with `NEW_SYNC_ONLY`. Read it with the typed or values read instead.
- The file holds up to 200,000 cells with a value or a look. The cells also must fit in 1,000,000 places, counted as rows times columns from A1 to each sheet's last used cell, over every sheet. A few cells far apart can pass the first limit and fail the second. So does a file that needs more memory than the server gives one. A larger spreadsheet answers `SheetsRefused` with a message that starts with `TOO_LARGE`. It gets the same answer until it gets smaller: read it instead, or ask the user to download it from a tab.
- The file is built in up to 60 seconds. A slower one answers `SheetsRefused` with a message that starts with `TOO_SLOW`. A busy server can make a build slow, so send the call once more after a minute. When it is refused again, read the spreadsheet instead.
- `WriteBusy` means every calculation place of the server was taken, or the converter gave no answer. Send the same call again.

When a download is refused, no file is kept and no part of a file is sent.
