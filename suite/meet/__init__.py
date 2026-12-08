"""What other Suite modules may ask of Meet."""


def create_room(title: str) -> str:
    """Make an open Meet room owned by the session user and return its name."""
    from suite.meet.api.meeting import create

    return create(title=title)


def room_url(room: str) -> str:
    """The room's public link."""
    from suite.meet.links import meeting_url

    return meeting_url(room)
