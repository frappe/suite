import io

import openpyxl
from frappe.tests import UnitTestCase

from suite.sheets.content import readable_xlsx


def read(html: str) -> openpyxl.Workbook:
    return openpyxl.load_workbook(io.BytesIO(readable_xlsx.xlsx(html, 1000)))


class TestReadableXlsx(UnitTestCase):
    def test_tab_names_are_made_fit_for_excel_and_kept_apart(self):
        html = "".join(
            f"<table><caption>{name}</caption><tbody></tbody></table>"
            for name in ("Data", "data", "a/b:c", "x" * 40, "")
        )
        names = read(html).sheetnames
        self.assertEqual(names[:3], ["Data", "data (2)", "a b c"])
        self.assertEqual(names[3], "x" * 31)
        self.assertEqual(names[4], "Sheet")

    def test_numbers_come_back_as_numbers_and_the_rest_stays_text(self):
        html = (
            "<table><caption>T</caption><tbody><tr><th></th><th>A</th><th>B</th><th>C</th><th>D</th></tr>"
            "<tr><th>1</th><td>007</td><td>-3</td><td>1.5</td><td>2024-01-02</td></tr></tbody></table>"
        )
        row = [cell.value for cell in read(html)["T"][1]]
        self.assertEqual(row, ["007", -3, 1.5, "2024-01-02"])

    def test_a_gap_of_empty_cells_keeps_later_cells_in_their_column(self):
        html = (
            "<table><caption>T</caption><tbody><tr><th></th><th>B</th><th>AA</th></tr>"
            '<tr><th>5</th><td colspan="1">x</td><td>y</td></tr></tbody></table>'
        )
        sheet = read(html)["T"]
        self.assertEqual((sheet["B5"].value, sheet["AA5"].value), ("x", "y"))

    def test_text_a_file_cannot_hold_is_dropped_not_fatal(self):
        html = "<table><caption>T</caption><tbody><tr><th></th><th>A</th></tr><tr><th>1</th><td>a\x01b</td></tr></tbody></table>"
        self.assertEqual(read(html)["T"]["A1"].value, "ab")

    def test_no_copy_or_no_table_is_nothing_to_export(self):
        for html in (None, "", "<p>hi</p>"):
            with self.subTest(html), self.assertRaises(readable_xlsx.NothingToExport):
                readable_xlsx.xlsx(html, 1000)

    def test_a_copy_with_more_cells_than_allowed_is_too_large(self):
        row = "<tr><th>1</th>" + "<td>x</td>" * 6 + "</tr>"
        html = f"<table><caption>T</caption><tbody><tr><th></th><th>A</th></tr>{row}</tbody></table>"
        with self.assertRaises(readable_xlsx.TooLarge):
            readable_xlsx.xlsx(html, 5)
        self.assertTrue(readable_xlsx.xlsx(html, 6))
