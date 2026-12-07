from suite.content.http.tests.limits import LimitCase
from suite.slides.api import composite, media, recovery
from suite.slides.doctype.presentation import presentation
from suite.slides.http import routes


class TestSlidesLimits(LimitCase):
    def test_each_editor_route_turns_a_user_away_past_its_limit(self):
        self.assert_each_call_limited(
            {
                "agent_guide": (routes.agent_guide, 300),
                "unknown": (routes.unknown, 300),
                "recovery_names": (lambda: recovery.recovery_names([], []), 60),
                "media.add": (lambda: media.add("missing"), 300),
                "composite_manifest": (lambda: composite.composite_manifest("missing"), 300),
                "composite_group": (lambda: composite.composite_group("missing", ["missing"]), 300),
                "get_presentations": (presentation.get_presentations, 300),
                "get_templates": (presentation.get_templates, 300),
                "is_composite_presentation": (lambda: presentation.is_composite_presentation("missing"), 300),
                "get_public_presentation": (lambda: presentation.get_public_presentation("missing"), 300),
                "get_composite_presentation": (
                    lambda: presentation.get_composite_presentation("missing"),
                    300,
                ),
                "get_editor_access": (lambda: presentation.get_editor_access("missing"), 300),
                "create_presentation": (presentation.create_presentation, 30),
                "update_slide_attachments": (
                    lambda: presentation.update_slide_attachments("missing", {}),
                    120,
                ),
                "get_updated_json": (lambda: presentation.get_updated_json("missing", []), 120),
                "update_theme": (lambda: presentation.update_theme("missing", "missing"), 120),
                "apply_theme": (lambda: presentation.apply_theme("missing", "missing"), 120),
            }
        )
