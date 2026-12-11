import re

import frappe
from frappe.utils import get_system_timezone

MONTH_FIRST_ZONES = re.compile(
    r"^(?:US/.+|America/(?:Adak|Anchorage|Atka|Boise|Chicago|Denver|Detroit|Fort_Wayne|Indiana/.+|"
    r"Indianapolis|Juneau|Kentucky/.+|Knox_IN|Los_Angeles|Louisville|Menominee|Metlakatla|New_York|Nome|"
    r"North_Dakota/.+|Phoenix|Puerto_Rico|Shiprock|Sitka|St_Thomas|Yakutat|"
    r"Calgary|Edmonton|Halifax|Moncton|Montreal|Regina|St_Johns|Toronto|Vancouver|Whitehorse|Winnipeg)|"
    r"Asia/(?:Chongqing|Harbin|Manila|Pyongyang|Seoul|Shanghai|Taipei|Tokyo|Ulaanbaatar|Urumqi)|"
    r"Pacific/(?:Guam|Honolulu|Johnston|Midway|Pago_Pago|Saipan|Samoa|Wake))$"
)
PLACE = re.compile(r"^(?:Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific)/")


def user_time_zone() -> str:
    """The time zone of the request's user, which decides a new spreadsheet's date order."""
    return frappe.db.get_value("User", frappe.session.user, "time_zone") or get_system_timezone()


def date_order(time_zone: str) -> str:
    """`dmy` or `mdy` for a time zone, as `dateOrderIn` (`frontend/src/apps/sheets/core/date-order.ts`) decides it."""
    return "dmy" if PLACE.match(time_zone) and not MONTH_FIRST_ZONES.match(time_zone) else "mdy"
