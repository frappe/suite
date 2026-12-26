"""Room on the disk the site runs on, past the margin it needs to keep running."""

import math
import os
import shutil

FREE_DISK_MARGIN = 2 * 1024**3
FREE_FILES_MARGIN = 100_000


class NoRoomError(Exception):
    """The disk has too little free space for this. Trying again later may succeed."""


def has_room(path: str, needed: int) -> bool:
    """Whether ``needed`` more bytes, and a file, fit on the disk holding ``path`` and still leave
    the margin the site needs to keep running."""

    return shutil.disk_usage(path).free - needed >= FREE_DISK_MARGIN and get_files_room(path) >= 1


def get_files_room(path: str) -> float:
    """How many more files and folders the disk holding ``path`` can make past its margin: no
    limit on a file system that does not count them."""

    usage = os.statvfs(path)
    return usage.f_favail - FREE_FILES_MARGIN if usage.f_files else math.inf
