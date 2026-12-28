from suite.mail.patches.set_provider_import_threads import set_defaults

FIELDS = ("account_export_read_threads",)


def execute() -> None:
    """Give an existing site the export read threads a new one gets from the field's default."""

    set_defaults(FIELDS)
