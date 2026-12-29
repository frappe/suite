# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Reactions kept as ordinary replies are asked about again once the cleanup has run."""

import shutil
import tempfile
import unittest
from unittest import mock

from suite.mail.patches import forget_kept_reactions
from suite.mail.store import Entity
from suite.store.data_store import DataStore

ACCOUNT = "test-kept-reactions"


class ForgetKeptReactions(unittest.TestCase):
    def test_an_account_whose_store_cannot_be_opened_does_not_stop_the_others(self):
        path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, path, ignore_errors=True)
        store = DataStore(base_path=path, namespace=ACCOUNT)
        store.set_many(Entity.EMAIL_REACTION, items={"misread": []})
        store.set_many(Entity.EMAIL, items={"misread": {"id": "misread"}})
        stores = {ACCOUNT: store}

        with (
            mock.patch.object(forget_kept_reactions, "get_data_store", side_effect=stores.__getitem__),
            mock.patch.object(forget_kept_reactions, "log_mail_error") as logged,
        ):
            forget_kept_reactions.forget_kept_reactions(["unreadable", ACCOUNT])

        self.assertEqual(store.get_many(Entity.EMAIL_REACTION, ["misread"]), {"misread": None})
        self.assertEqual(store.get_many(Entity.EMAIL, ["misread"]), {"misread": {"id": "misread"}})
        logged.assert_called_once()
