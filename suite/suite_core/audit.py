"""Record sensitive workflow outcomes without request payloads, credentials, or exception text."""

import logging

import frappe


def record(action: str, target: str | None, outcome: str) -> None:
    try:
        logger = frappe.logger("suite_admin", allow_site=True)
        logger.setLevel(logging.INFO)
        logger.info(
            {
                "actor": frappe.session.user,
                "action": action,
                "target": target,
                "outcome": outcome,
            }
        )
    except Exception:
        pass
