# Calendar alarm email

Stalwart renders `suite/templates/emails/event_reminder.html` for Calendar alarms using its own template syntax. Set the template on the CalendarAlarm singleton under Settings → Calendar & Contacts → Alarms in the Stalwart WebUI. The alarm template setting requires Enterprise Edition.

The message uses the same visual style as the Calendar invitation emails. The Outlook conditional table keeps the card width bounded in clients that ignore CSS max-width.
