import os
import tarfile
import zipfile

import frappe
from frappe import _


def compress_directory(source_dir: str, output_path: str) -> None:
    """Compress a directory into .zip, .tgz, or .tar.gz format based on output file extension."""

    if output_path.endswith(".zip"):
        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zip_file:
            for root, _dirs, files in os.walk(source_dir):
                for file in files:
                    file_path = os.path.join(root, file)
                    relative_path = os.path.relpath(file_path, source_dir)
                    zip_file.write(file_path, relative_path)

    elif output_path.endswith(".tgz") or output_path.endswith(".tar.gz"):
        with tarfile.open(output_path, "w:gz") as tar_file:
            tar_file.add(source_dir, arcname=".")

    else:
        frappe.throw(_("Unsupported output file format. Supported formats are .zip, .tgz, and .tar.gz."))
