# PCL Messenger push notifications

Staff get a Windows, Mac or Android notification for a new Messenger message even when the ERP tab is in the background or closed.

## How it works

1. In the Messenger, **Sounds and alerts → Desktop notifications** asks the browser for permission. If it is allowed, the page registers `staff-sw.js` (the service worker) and subscribes with the server's VAPID public key. The subscription (push-service address and two keys) is saved in `erp_private.push_subscriptions` against the staff member. Nothing is asked at sign-in: browsers block or hide permission prompts that do not follow a click.
2. A colleague sends a message. A database trigger queues one row in `erp_private.push_outbox` for each person who can see the conversation, has a subscription, and is not the writer. System lines (calls, follow-ups) are not pushed.
3. After the message is committed, `staff-workspace-v12` sends the queue in the background (`push-dispatch.mjs`, `web-push.mjs`). The message is encrypted for each browser (RFC 8291) and signed with the VAPID key (RFC 8292). The sender's browser never asks for a push and never sees anyone's subscription.
4. The browser wakes `staff-sw.js`, which shows the notification. If the ERP is the focused, visible window, it shows nothing and the page plays its own tone and pop-up instead.
5. Clicking the notification focuses an open ERP tab and opens that chat, or opens the ERP at `?chat=<id>`, which opens the chat after sign-in.

## The rules

| The person is… | Result |
| --- | --- |
| Reading the Messenger (open and visible) | No push. The page reports this every 30 seconds (`messenger_focus`, lapses after 75 seconds). In-app tone and pop-up as before. |
| In the ERP, Messenger closed | No system notification (the service worker sees the ERP in front). In-app pop-up and tone as before. |
| In another tab or app | System notification. |
| Browser closed | Delivered when the browser next runs (TTL 24 hours; only the newest per chat is kept). Queue rows older than 1 hour are dropped, not sent late. |
| Do Not Disturb, or a muted chat | No push. A mention in a muted chat still notifies. Mutes and Do Not Disturb are copied to the server whenever they change. |
| iPhone or iPad in Safari | Not supported by Apple in a tab. Add PCL Nexus to the Home Screen first. |

Sounds: the in-app tones (soft chime for calls, crisp pop for messages) play only while the ERP is open. A system notification uses the operating system's own sound.

Shared computers: signing out turns push off for that browser. The next person who signs in and has desktop notifications on takes the browser over. A 30-minute idle sign-out keeps the subscription so a person who stepped away is still told about messages.

Cleanup: a subscription the push service reports as gone (404 or 410) is deleted at once; one that fails 20 times in a row is deleted. Each person keeps at most ten browsers.

## Setting it up (once per Supabase project)

Push stays off until three Edge Function secrets are set. Generate a key pair and set them:

```
node scripts/generate-vapid-keys.mjs yfjiculexbzpkvtapudk mailto:<firm admin address>
# prints: supabase secrets set --project-ref yfjiculexbzpkvtapudk VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=...
```

Run the printed command (or add the three values in the Supabase dashboard under Edge Functions → Secrets). Never commit the private key. Use a different pair for production. Changing the keys later makes each browser subscribe again at its next sign-in.

Then apply migration `20261229090000_messenger_web_push.sql` and deploy `staff-workspace-v12` as usual.
